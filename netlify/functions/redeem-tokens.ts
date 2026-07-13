/**
 * redeem-tokens.ts
 * ─────────────────────────────────────────────────────────────
 * Server-side token redemption for store/experience purchases.
 *
 * SECURITY:
 *   - Requires a valid Supabase Bearer token
 *   - Token balance is read and decremented server-side (user_profiles.token_balance)
 *   - Uses an atomic DB RPC to prevent race conditions and double-spend
 *   - Idempotency key prevents duplicate redemptions on retry
 *
 * Env: SUPABASE_URL, SUPABASE_SERVICE_KEY
 */

import { getSupabaseAdmin } from './_shared/supabaseAdmin';
import { jsonResponse, preflight } from './_shared/cors';

interface RedeemBody {
  cartItemId: string;
  itemName: string;
  tokenCost: number;        // tokens to deduct
  idempotencyKey: string;  // unique per checkout attempt (e.g. `redeem-${userId}-${cartItemId}-${ts}`)
}

export default async (req: Request) => {
  if (req.method === 'OPTIONS') return preflight(req);
  if (req.method !== 'POST') return jsonResponse(req, { error: 'Method not allowed' }, 405);

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return jsonResponse(req, { error: 'Server not configured' }, 503);
  }

  // ── Require authenticated Supabase session ────────────────────────────────
  const authToken = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!authToken) {
    return jsonResponse(req, { error: 'Authentication required' }, 401);
  }

  const { data: authData, error: authError } = await supabase.auth.getUser(authToken);
  if (authError || !authData?.user?.email) {
    return jsonResponse(req, { error: 'Unauthorized: invalid session' }, 401);
  }

  const userId = authData.user.id;
  const userEmail = authData.user.email.toLowerCase();

  // ── Parse and validate request body ──────────────────────────────────────
  let body: RedeemBody;
  try {
    body = await req.json();
  } catch {
    return jsonResponse(req, { error: 'Invalid request body' }, 400);
  }

  const { cartItemId, itemName, tokenCost, idempotencyKey } = body;

  if (!cartItemId || !itemName || !idempotencyKey) {
    return jsonResponse(req, { error: 'cartItemId, itemName, and idempotencyKey are required' }, 400);
  }

  if (!Number.isInteger(tokenCost) || tokenCost <= 0 || tokenCost > 10000) {
    return jsonResponse(req, { error: 'Invalid token cost' }, 400);
  }

  // ── Atomic token deduction via DB RPC ─────────────────────────────────────
  // The RPC handles: idempotency, balance check, deduction, and ledger insert
  // atomically in a single transaction.
  const { data: newBalance, error: rpcError } = await supabase.rpc('redeem_tokens', {
    p_user_id:         userId,
    p_user_email:      userEmail,
    p_amount:          tokenCost,
    p_reason:          'redemption',
    p_reference_id:    cartItemId,
    p_idempotency_key: idempotencyKey,
  });

  if (rpcError) {
    const msg = rpcError.message || '';
    if (msg.includes('insufficient_tokens')) {
      return jsonResponse(req, { error: 'Insufficient token balance', code: 'INSUFFICIENT_TOKENS' }, 402);
    }
    if (msg.includes('user_not_found')) {
      return jsonResponse(req, { error: 'User profile not found' }, 404);
    }
    console.error('[Wingman] redeem-tokens RPC error:', rpcError.message);
    return jsonResponse(req, { error: 'Token redemption failed' }, 500);
  }

  return jsonResponse(req, {
    ok: true,
    newBalance,
    cartItemId,
    itemName,
    tokensDeducted: tokenCost,
  });
};
