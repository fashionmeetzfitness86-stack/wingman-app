/**
 * stripe-webhook.ts
 * ─────────────────────────────────────────────────────────────
 * Stripe webhook handler. Handles:
 *   - checkout.session.completed  → persist confirmed booking + confirm capacity hold
 *   - checkout.session.expired    → release capacity hold so spot opens back up
 *
 * Requires env vars:
 *   STRIPE_API_KEY (or STRIPE_SECRET_KEY / STRIPE_KEY)
 *   STRIPE_WEBHOOK_SECRET  — from Stripe dashboard > Webhooks > signing secret
 *
 * Setup in Stripe Dashboard:
 *   Endpoint URL: https://your-site.netlify.app/.netlify/functions/stripe-webhook
 *   Events to send:
 *     checkout.session.completed
 *     checkout.session.expired
 *
 * On success: logs the confirmed session and stores a compact
 * confirmation record that the client can poll on return.
 * On expiry: releases the pre-payment capacity hold so the spot
 * becomes available for other users immediately.
 */

import Stripe from 'stripe';
import { getSupabaseAdmin } from './_shared/supabaseAdmin';

const getStripeKey = (): string => {
  const key =
    process.env.STRIPE_API_KEY ||
    process.env.STRIPE_SECRET_KEY ||
    process.env.STRIPE_KEY;
  if (!key) throw new Error('No Stripe API key configured');
  return key;
};

export default async (req: Request) => {
  // Only accept POST
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405 });
  }

  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!webhookSecret) {
    // SECURITY: never process unverified Stripe events in production.
    // Configure STRIPE_WEBHOOK_SECRET in Netlify environment variables.
    console.error('[Wingman] STRIPE_WEBHOOK_SECRET not set — rejecting webhook (unsafe to process without signature verification)');
    return new Response(JSON.stringify({ error: 'Webhook not configured' }), { status: 400 });
  }

  let event: Stripe.Event;

  try {
    const stripe = new Stripe(getStripeKey(), { apiVersion: '2026-02-25.clover' as any });
    const rawBody = await req.text();
    const signature = req.headers.get('stripe-signature') ?? '';
    try {
      event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
    } catch (err: any) {
      console.error('[Wingman] Webhook signature verification failed:', err.message);
      return new Response(JSON.stringify({ error: 'Webhook signature invalid' }), { status: 400 });
    }
  } catch (err: any) {
    console.error('[Wingman] stripe-webhook parse error:', err.message);
    return new Response(JSON.stringify({ error: 'Bad request' }), { status: 400 });
  }

  // ── Handle checkout.session.completed ─────────────────────────────────────
  if (event.type === 'checkout.session.completed') {
    const session = event.data.object as Stripe.Checkout.Session;

    // Payment must be paid (not just open)
    if (session.payment_status !== 'paid') {
      console.log(`[Wingman] Session ${session.id} not yet paid — ignoring`);
      return new Response(JSON.stringify({ received: true }), { status: 200 });
    }

    // Extract the cart context we embedded at checkout time.
    // create-checkout stores it under `cart_context` (snake_case) — must match.
    const rawCartContext = session.metadata?.cart_context || '';
    const cartContext = rawCartContext
      ? (() => {
          try { return JSON.parse(rawCartContext); }
          catch { return null; }
        })()
      : null;

    console.log('[Wingman] checkout.session.completed', {
      sessionId:      session.id,
      amountTotal:    session.amount_total,
      customerEmail:  session.customer_details?.email,
      cartContext,
    });

    // ── Persist the confirmed booking ─────────────────────────────────────────
    // The client polls verify-session on redirect; this webhook is the durable
    // source of truth so a booking survives even if the browser closes before
    // the redirect lands. Upsert on stripe_session_id makes retries idempotent.
    const supabase = getSupabaseAdmin();
    if (supabase) {
      const { error } = await supabase
        .from('confirmed_bookings')
        .upsert(
          {
            stripe_session_id:  session.id,
            user_id:            session.metadata?.userId || null,
            customer_email:     session.customer_details?.email || null,
            amount_total_cents: session.amount_total ?? 0,
            currency:           session.currency || 'usd',
            cart_context:       cartContext,
            confirmed_at:       new Date().toISOString(),
          },
          { onConflict: 'stripe_session_id' }
        );
      if (error) {
        // Returning 500 makes Stripe retry the webhook, which is what we want
        // if the DB write failed transiently.
        console.error('[Wingman] Failed to persist confirmed booking:', error.message);
        return new Response(JSON.stringify({ error: 'persist_failed' }), { status: 500 });
      }
      console.log('[Wingman] Booking persisted for session:', session.id);

      // ── Confirm capacity hold ───────────────────────────────────────────────
      // Marks the pre-payment hold as 'confirmed' so it counts against the
      // event's total capacity permanently. This is a best-effort call —
      // we don't fail the webhook if the RPC is unavailable.
      const holdId = session.metadata?.capacity_hold_id;
      if (holdId) {
        const { error: holdErr } = await supabase.rpc('confirm_capacity_hold', {
          p_stripe_session_id: session.id,
        });
        if (holdErr) {
          console.warn('[Wingman] confirm_capacity_hold failed (non-fatal):', holdErr.message);
        } else {
          console.log('[Wingman] Capacity hold confirmed for session:', session.id);
        }
      }
    } else {
      console.warn('[Wingman] Supabase admin not configured — booking NOT persisted:', session.id);
    }
  }

  // ── Handle checkout.session.expired ───────────────────────────────────────
  // When a Stripe checkout session expires (user abandoned, payment failed),
  // release the capacity hold so the spot opens back up for other users.
  if (event.type === 'checkout.session.expired') {
    const session = event.data.object as Stripe.Checkout.Session;
    console.log('[Wingman] checkout.session.expired', { sessionId: session.id });

    const holdIdString = session.metadata?.capacity_hold_id;
    if (holdIdString) {
      const supabase = getSupabaseAdmin();
      if (supabase) {
        const holdIds = holdIdString.split(',').map(id => id.trim()).filter(Boolean);
        for (const holdId of holdIds) {
          const { error } = await supabase.rpc('release_capacity_hold', {
            p_hold_id: holdId,
          });
          if (error) {
            console.warn('[Wingman] release_capacity_hold failed for hold:', holdId, error.message);
          } else {
            console.log('[Wingman] Capacity hold released for expired session:', session.id, 'hold:', holdId);
          }
        }
      }
    }
  }

  // Acknowledge all other event types
  return new Response(JSON.stringify({ received: true }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};

// Netlify function config — use raw body for Stripe signature verification
export const config = {
  path: '/.netlify/functions/stripe-webhook',
};
