-- ─── 0004_token_ledger.sql ────────────────────────────────────────────────────
-- Adds server-side token balance tracking to prevent localStorage tampering.
-- Tokens are only valid when stored here — localStorage balance is display-only.
-- ─────────────────────────────────────────────────────────────────────────────

-- Add token_balance column to user_profiles
ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS token_balance INT NOT NULL DEFAULT 0
    CHECK (token_balance >= 0);

-- ── Token transactions ledger ─────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS token_transactions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         TEXT NOT NULL,
  user_email      TEXT NOT NULL,
  amount          INT NOT NULL,        -- positive = credit, negative = debit
  balance_after   INT NOT NULL,
  reason          TEXT NOT NULL,       -- 'purchase', 'redemption', 'refund', 'admin_grant'
  reference_id    TEXT,               -- cart item ID, booking ID, etc.
  idempotency_key TEXT UNIQUE,        -- prevents duplicate redemptions
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS token_txn_user_id_idx ON token_transactions (user_id);
CREATE INDEX IF NOT EXISTS token_txn_idempotency_idx ON token_transactions (idempotency_key);

-- ── Atomic token redemption RPC ───────────────────────────────────────────────
-- Atomically deducts tokens and records the transaction.
-- Returns the new balance on success.
-- Raises an exception if balance is insufficient or the key is duplicate.

CREATE OR REPLACE FUNCTION redeem_tokens(
  p_user_id         TEXT,
  p_user_email      TEXT,
  p_amount          INT,              -- must be positive (tokens to deduct)
  p_reason          TEXT DEFAULT 'redemption',
  p_reference_id    TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS INT                          -- returns new balance
LANGUAGE plpgsql
AS $$
DECLARE
  v_current_balance INT;
  v_new_balance     INT;
BEGIN
  IF p_amount <= 0 THEN
    RAISE EXCEPTION 'amount must be positive';
  END IF;

  -- Idempotency: if this key was already redeemed, return the recorded balance
  IF p_idempotency_key IS NOT NULL THEN
    SELECT balance_after INTO v_new_balance
    FROM token_transactions
    WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN v_new_balance; -- already processed
    END IF;
  END IF;

  -- Lock the user's profile row
  SELECT token_balance INTO v_current_balance
  FROM user_profiles
  WHERE id = p_user_id OR email = p_user_email
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'user_not_found';
  END IF;

  IF v_current_balance < p_amount THEN
    RAISE EXCEPTION 'insufficient_tokens: has %, needs %', v_current_balance, p_amount;
  END IF;

  v_new_balance := v_current_balance - p_amount;

  -- Update balance
  UPDATE user_profiles
  SET token_balance = v_new_balance
  WHERE id = p_user_id OR email = p_user_email;

  -- Record transaction
  INSERT INTO token_transactions (
    user_id, user_email, amount, balance_after, reason, reference_id, idempotency_key
  ) VALUES (
    p_user_id, p_user_email, -p_amount, v_new_balance, p_reason, p_reference_id, p_idempotency_key
  );

  RETURN v_new_balance;
END;
$$;
