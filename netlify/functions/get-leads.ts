/**
 * get-leads.ts
 * ─────────────────────────────────────────────────────────────
 * Returns all passcode-gate leads AND registered user profiles
 * from Supabase so the admin dashboard sees every user regardless
 * of which device they signed up on.
 *
 * Auth: caller sends a Bearer token; server validates against
 *       ADMIN_EMAILS env var (set in Netlify Dashboard).
 *
 * Env: ADMIN_EMAILS, SUPABASE_URL, SUPABASE_SERVICE_KEY
 */

import { getSupabaseAdmin } from './_shared/supabaseAdmin';
import { jsonResponse, preflight } from './_shared/cors';
import { isAdminEmailWithFallback } from './_shared/adminEmails';

export default async (req: Request) => {
  if (req.method === 'OPTIONS') return preflight(req);
  if (req.method !== 'GET') return jsonResponse(req, { error: 'Method not allowed' }, 405);

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return jsonResponse(req, { error: 'Server not configured' }, 503);
  }

  // ── Authenticate the caller ───────────────────────────────────
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return jsonResponse(req, { error: 'Unauthorized' }, 401);

  const { data: userData, error: userErr } = await supabase.auth.getUser(token);
  const email = userData?.user?.email?.toLowerCase();
  if (userErr || !email) return jsonResponse(req, { error: 'Unauthorized' }, 401);

  // ── Validate caller is an admin (env var → DB roles fallback) ──────
  const isAdmin = await isAdminEmailWithFallback(email);
  if (!isAdmin) {
    return jsonResponse(req, { error: 'Forbidden' }, 403);
  }

  // Fetch passcode leads, registered user profiles, and roles map in parallel
  const [leadsRes, profilesRes, rolesRes] = await Promise.all([
    supabase
      .from('passcode_leads')
      .select('*')
      .order('captured_at', { ascending: false })
      .limit(1000),
    supabase
      .from('user_profiles')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(1000),
    supabase
      .from('platform_settings')
      .select('value')
      .eq('key', 'user_roles_v1')
      .maybeSingle()
  ]);

  return jsonResponse(req, {
    leads: leadsRes.data || [],
    profiles: profilesRes.error ? [] : (profilesRes.data || []),
    roles: rolesRes.data?.value || {}
  });
};
