-- ─── 0003_capacity_enforcement.sql ────────────────────────────────────────────
-- Adds server-side atomic capacity enforcement to prevent overbooking.
-- Run this in the Supabase SQL editor or via supabase db push.
-- ─────────────────────────────────────────────────────────────────────────────

-- ── Capacity holds table ──────────────────────────────────────────────────────
-- A hold is created BEFORE the Stripe session so capacity is reserved.
-- It is either confirmed (on checkout.session.completed) or released
-- (on checkout.session.expired or manual cancel).

CREATE TABLE IF NOT EXISTS capacity_holds (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  instance_id       TEXT NOT NULL,
  quantity          INT NOT NULL CHECK (quantity > 0),
  stripe_session_id TEXT,                           -- set when Stripe session is created
  user_id           TEXT,
  status            TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'confirmed', 'released')),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at        TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '2 hours'),
  confirmed_at      TIMESTAMPTZ,
  released_at       TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS capacity_holds_instance_id_idx ON capacity_holds (instance_id, status);
CREATE INDEX IF NOT EXISTS capacity_holds_stripe_session_idx ON capacity_holds (stripe_session_id);
CREATE INDEX IF NOT EXISTS capacity_holds_expires_at_idx ON capacity_holds (expires_at);

-- ── Event capacity table ──────────────────────────────────────────────────────
-- Tracks total vs. available capacity per event instance.
-- Populated when events are created by admin.

CREATE TABLE IF NOT EXISTS event_capacity (
  instance_id       TEXT PRIMARY KEY,
  total_capacity    INT NOT NULL CHECK (total_capacity >= 0),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── Atomic capacity check-and-reserve RPC ────────────────────────────────────
-- Returns the hold_id on success or raises an exception on failure.
-- Uses FOR UPDATE to prevent concurrent over-reservation.

CREATE OR REPLACE FUNCTION check_and_reserve_capacity(
  p_instance_id TEXT,
  p_quantity     INT,
  p_user_id      TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
AS $$
DECLARE
  v_total_capacity   INT;
  v_active_holds     INT;
  v_confirmed_qty    INT;
  v_available        INT;
  v_hold_id          UUID;
BEGIN
  -- Lock the capacity row for this instance (prevents concurrent reservations)
  SELECT total_capacity INTO v_total_capacity
  FROM event_capacity
  WHERE instance_id = p_instance_id
  FOR UPDATE;

  -- If no capacity record exists, allow the booking (capacity not enforced)
  IF NOT FOUND THEN
    INSERT INTO capacity_holds (instance_id, quantity, user_id, status)
    VALUES (p_instance_id, p_quantity, p_user_id, 'pending')
    RETURNING id INTO v_hold_id;
    RETURN v_hold_id;
  END IF;

  -- Count active holds (pending, not expired)
  SELECT COALESCE(SUM(quantity), 0) INTO v_active_holds
  FROM capacity_holds
  WHERE instance_id = p_instance_id
    AND status = 'pending'
    AND expires_at > NOW();

  -- Count confirmed bookings
  SELECT COALESCE(SUM(quantity), 0) INTO v_confirmed_qty
  FROM capacity_holds
  WHERE instance_id = p_instance_id
    AND status = 'confirmed';

  v_available := v_total_capacity - v_active_holds - v_confirmed_qty;

  IF v_available < p_quantity THEN
    RAISE EXCEPTION 'insufficient_capacity: only % spot(s) remaining for %', v_available, p_instance_id;
  END IF;

  INSERT INTO capacity_holds (instance_id, quantity, user_id, status)
  VALUES (p_instance_id, p_quantity, p_user_id, 'pending')
  RETURNING id INTO v_hold_id;

  RETURN v_hold_id;
END;
$$;

-- ── Release hold RPC ──────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION release_capacity_hold(
  p_hold_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE capacity_holds
  SET status = 'released', released_at = NOW()
  WHERE id = p_hold_id AND status = 'pending';
END;
$$;

-- ── Confirm hold RPC ──────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION confirm_capacity_hold(
  p_stripe_session_id TEXT
)
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE capacity_holds
  SET status = 'confirmed', confirmed_at = NOW()
  WHERE stripe_session_id = p_stripe_session_id AND status = 'pending';
END;
$$;

-- ── Auto-release expired holds via cleanup function ───────────────────────────
-- Call this periodically (e.g. via a cron job or Supabase Edge Function).

CREATE OR REPLACE FUNCTION cleanup_expired_holds()
RETURNS INT
LANGUAGE plpgsql
AS $$
DECLARE
  v_count INT;
BEGIN
  UPDATE capacity_holds
  SET status = 'released', released_at = NOW()
  WHERE status = 'pending' AND expires_at < NOW();
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
