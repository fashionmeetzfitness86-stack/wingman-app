// Safe localStorage persistence.
//
// The browser caps localStorage at ~5MB per origin. Admin-uploaded cover
// images are stored as base64 `data:` URLs inside the cached collections
// (events, venues, users, wingmen, bookings), and once a few accumulate the
// quota is exceeded — which previously threw mid-checkout and blocked payment.
//
// Strategy: try to persist the value as-is (images included). Only when the
// write fails do we strip the heavy base64 blobs and retry, so images keep
// working normally until storage is genuinely under pressure. Seed images are
// all remote https URLs, so stripping only ever drops admin base64 uploads —
// never breaks the default UI.

// Replace any large base64 data: URL with '' anywhere in the structure.
// Small data URIs (tiny inline SVG icons, etc.) are left alone.
const MAX_INLINE = 2048;

function stripDataUrls(value: any): any {
  if (typeof value === 'string') {
    return value.startsWith('data:') && value.length > MAX_INLINE ? '' : value;
  }
  if (Array.isArray(value)) return value.map(stripDataUrls);
  if (value && typeof value === 'object') {
    const out: any = {};
    for (const k in value) out[k] = stripDataUrls(value[k]);
    return out;
  }
  return value;
}

// Persist `value` under `key`. Best-effort: a quota failure never throws.
// Returns 'full' if written with images, 'stripped' if images were dropped to
// fit, or 'dropped' if it could not be stored at all.
export function safePersist(key: string, value: unknown): 'full' | 'stripped' | 'dropped' {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return 'full';
  } catch {
    try {
      localStorage.setItem(key, JSON.stringify(stripDataUrls(value)));
      if (typeof console !== 'undefined') {
        console.warn(`[Wingman] localStorage quota hit — stored "${key}" without image data.`);
      }
      return 'stripped';
    } catch {
      try { localStorage.removeItem(key); } catch {}
      if (typeof console !== 'undefined') {
        console.warn(`[Wingman] localStorage full — could not persist "${key}".`);
      }
      return 'dropped';
    }
  }
}
