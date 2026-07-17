/**
 * register-auth-user.ts
 * ─────────────────────────────────────────────────────────────
 * Creates the Supabase Auth account for a new signup, already
 * email-confirmed, so the user can log in immediately and on any
 * future visit. Access control is handled separately by the admin
 * Approvals gate (user_profiles.approval_status), NOT by email
 * confirmation — the project's built-in confirmation mailer is
 * unreliable and was leaving every new user unable to sign in.
 *
 * The client calls this at the end of onboarding, then signs in
 * with the same credentials to establish a session.
 *
 * Env: SUPABASE_URL, SUPABASE_SERVICE_KEY (service role — server only)
 */

import { getSupabaseAdmin } from './_shared/supabaseAdmin';
import { jsonResponse, preflight } from './_shared/cors';

export default async (req: Request) => {
  if (req.method === 'OPTIONS') return preflight(req);
  if (req.method !== 'POST') return jsonResponse(req, { error: 'Method not allowed' }, 405);

  const supabase = getSupabaseAdmin();
  if (!supabase) return jsonResponse(req, { error: 'Server not configured' }, 503);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return jsonResponse(req, { error: 'Invalid request body' }, 400);
  }

  const email = String(body.email ?? '').trim().toLowerCase();
  const password = String(body.password ?? '');
  const { firstName, lastName, phone, hometown, gender } = body as Record<string, string>;

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return jsonResponse(req, { error: 'A valid email is required' }, 400);
  }
  if (password.length < 6) {
    return jsonResponse(req, { error: 'Password must be at least 6 characters' }, 400);
  }

  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true, // skip the confirmation email — approval gate is the real control
    user_metadata: { firstName, lastName, phone, hometown, gender },
  });

  if (error) {
    const msg = error.message?.toLowerCase() ?? '';
    if (msg.includes('already') || msg.includes('registered') || msg.includes('exists')) {
      return jsonResponse(req, { error: 'already_registered' }, 409);
    }
    console.error('[Wingman] register-auth-user failed:', error.message);
    return jsonResponse(req, { error: error.message || 'Could not create account' }, 500);
  }

  return jsonResponse(req, { ok: true, userId: data.user?.id }, 200);
};
