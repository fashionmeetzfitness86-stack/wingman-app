/**
 * adminEmails.ts — single source of truth for admin email resolution.
 * -----------------------------------------------------------------
 * NEVER hardcode personal email addresses here.
 *
 * Resolution order (first non-empty result wins):
 *   1. ADMIN_EMAILS env var  — comma-separated, set in Netlify Dashboard
 *   2. DB roles              — platform_settings.user_roles_v1 (async only)
 *
 * The synchronous helpers (getAdminEmails / isAdminEmail) use env var only.
 * Call isAdminEmailWithFallback() where you can await and want DB fallback.
 *
 * Falls back to an empty set if NEITHER source is available — fail closed.
 */

import { getSupabaseAdmin } from './supabaseAdmin';

// ─── Sync: env var only ───────────────────────────────────────────────────────

export function getAdminEmails(): string[] {
  return (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export function isAdminEmail(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  return getAdminEmails().includes(normalized);
}

// ─── Async: env var → DB roles fallback ──────────────────────────────────────

/**
 * Check if an email is admin using env var first, DB roles as fallback.
 *
 * Use this in any function where availability of `ADMIN_EMAILS` cannot be
 * guaranteed (e.g. new deployments, environment misconfiguration).
 */
export async function isAdminEmailWithFallback(email: string): Promise<boolean> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;

  // 1. Fast path — env var configured
  const envAdmins = getAdminEmails();
  if (envAdmins.length > 0) {
    return envAdmins.includes(normalized);
  }

  // 2. Fallback — read admin roles from DB (platform_settings.user_roles_v1)
  try {
    const supabase = getSupabaseAdmin();
    if (!supabase) return false;

    const { data } = await supabase
      .from('platform_settings')
      .select('value')
      .eq('key', 'user_roles_v1')
      .maybeSingle();

    if (!data?.value) return false;
    const rolesMap = data.value as Record<string, { role: string }>;
    const userRole = rolesMap[normalized]?.role;
    return userRole === 'Admin';
  } catch {
    // If DB is also unavailable, fail closed — no admin access
    return false;
  }
}
