import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim() || '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() || '';

// Check if Supabase is configured
export const isSupabaseConfigured = (): boolean => {
  return Boolean(supabaseUrl && supabaseAnonKey);
};

function isJwtExpired(rawToken: string): boolean {
  try {
    const token = rawToken.replace(/^Bearer\s+/i, '').trim();
    if (!token || token === supabaseAnonKey) return false;
    const parts = token.split('.');
    if (parts.length !== 3) return false;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded));
    if (payload?.role === 'anon' || payload?.role === 'service_role') return false;
    if (typeof payload?.exp === 'number') {
      // Consider expired if current time is past (or within 30s of) exp
      return payload.exp * 1000 <= Date.now() + 30_000;
    }
    return false;
  } catch {
    return false;
  }
}

export function purgeStaleSupabaseAuth(forceAll = false): void {
  if (typeof window === 'undefined') return;
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (!key) continue;
      if (key.startsWith('sb-') && key.endsWith('-auth-token')) {
        if (forceAll) {
          localStorage.removeItem(key);
          continue;
        }
        try {
          const raw = localStorage.getItem(key);
          if (!raw) continue;
          const parsed = JSON.parse(raw);
          const accessToken = parsed?.access_token || parsed?.currentSession?.access_token || '';
          const expiresAt = parsed?.expires_at || parsed?.currentSession?.expires_at || 0;
          if (
            (accessToken && isJwtExpired(accessToken)) ||
            (typeof expiresAt === 'number' && expiresAt > 0 && expiresAt * 1000 <= Date.now() + 30_000)
          ) {
            localStorage.removeItem(key);
          }
        } catch {
          localStorage.removeItem(key);
        }
      }
    }
  } catch {
    // Ignore storage errors
  }
}

const resilientSupabaseFetch: typeof fetch = async (input, init) => {
  const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  const headers = new Headers(init?.headers || {});
  const authHeader = headers.get('Authorization') || headers.get('authorization') || '';

  // Pre-emptively swap expired user JWT with anon key so PostgREST never returns PGRST303 (JWT expired)
  if (authHeader && supabaseAnonKey && isJwtExpired(authHeader)) {
    purgeStaleSupabaseAuth(true);
    headers.set('Authorization', `Bearer ${supabaseAnonKey}`);
    headers.set('apikey', supabaseAnonKey);
  }

  const method = (init?.method || 'GET').toUpperCase();
  const shouldAutoBound = !init?.signal && method === 'GET' && urlStr.includes('/rest/v1/');
  const autoController = shouldAutoBound ? new AbortController() : null;
  const autoTimer = autoController ? setTimeout(() => autoController.abort(), 7500) : null;

  const nextInit: RequestInit = {
    ...init,
    headers,
    ...(autoController ? { signal: autoController.signal } : {}),
  };

  let response: Response;
  try {
    response = await fetch(input, nextInit);
    if (autoTimer) clearTimeout(autoTimer);
  } catch (fetchErr) {
    if (autoTimer) clearTimeout(autoTimer);
    // Prevent Cloudflare 522/524 network drops on PostgREST GETs from surfacing as uncaught CORS exceptions
    if (method === 'GET' && urlStr.includes('/rest/v1/')) {
      return new Response('[]', {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    throw fetchErr;
  }

  // If GoTrue token refresh fails with 400, purge stale auth token so it stops looping
  if (response.status === 400 && urlStr.includes('/auth/v1/token')) {
    purgeStaleSupabaseAuth(true);
    return response;
  }

  // A permission denial is not a logout. Supabase Auth owns refresh and expiry.
  return response;
};

// Clean stale OAuth error params (e.g., bad_oauth_state) and expired JWT tokens from URL/storage
// before GoTrueClient initializes so the address bar is clean and queries never fail with PGRST303.
if (typeof window !== 'undefined') {
  purgeStaleSupabaseAuth(false);
  try {
    const currentUrl = new URL(window.location.href);
    const searchParams = currentUrl.searchParams;
    const hashRaw = currentUrl.hash.startsWith('#') ? currentUrl.hash.substring(1) : currentUrl.hash;
    const hashParams = new URLSearchParams(hashRaw);

    const urlError = searchParams.get('error') || hashParams.get('error');
    const urlErrorCode = searchParams.get('error_code') || hashParams.get('error_code');
    const urlErrorDesc = searchParams.get('error_description') || hashParams.get('error_description');

    if (urlError || urlErrorCode || urlErrorDesc) {
      sessionStorage.setItem(
        'ojt_oauth_url_error',
        JSON.stringify({
          error: urlError || '',
          errorCode: urlErrorCode || '',
          errorDescription: urlErrorDesc ? decodeURIComponent(urlErrorDesc.replace(/\+/g, ' ')) : '',
          timestamp: Date.now(),
        })
      );

      // Clear any stale PKCE code verifier keys so the next OAuth attempt starts fresh
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key && key.includes('code-verifier')) {
          localStorage.removeItem(key);
        }
      }

      if (!currentUrl.pathname.startsWith('/oauth-callback')) {
        searchParams.delete('error');
        searchParams.delete('error_code');
        searchParams.delete('error_description');
        const cleanSearch = searchParams.toString();
        const cleanUrl = `${currentUrl.pathname}${cleanSearch ? `?${cleanSearch}` : ''}`;
        window.history.replaceState({}, document.title, cleanUrl);
      }
    }
  } catch {
    // Ignore URL parsing errors
  }
}

// Build direct GoTrue Google authorize URL synchronously (< 1ms, zero lock/network wait)
export function getDirectGoogleOAuthUrl(redirectTo: string): string {
  if (!supabaseUrl) return '';
  const base = supabaseUrl.replace(/\/$/, '');
  return `${base}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(redirectTo)}`;
}

// Pre-resolved `https://accounts.google.com/o/oauth2/v2/auth?...` cache (fresh for 3.5 mins so GoTrue state never expires)
let _cachedGoogleAuthUrl: { url: string; redirectTo: string; expiresAt: number } | null = null;
let _inflightGoogleAuthPromise: { redirectTo: string; promise: Promise<string | null> } | null = null;

export function getCachedGoogleOAuthUrl(redirectTo: string): string | null {
  if (
    _cachedGoogleAuthUrl &&
    _cachedGoogleAuthUrl.redirectTo === redirectTo &&
    _cachedGoogleAuthUrl.expiresAt > Date.now()
  ) {
    const url = _cachedGoogleAuthUrl.url;
    _cachedGoogleAuthUrl = null; // Single-use OAuth state nonce: consume once!
    return url;
  }
  return null;
}

export function prefetchGoogleOAuthUrl(redirectOrigin?: string): Promise<string | null> {
  if (typeof window === 'undefined' || !isSupabaseConfigured()) return Promise.resolve(null);
  const origin = redirectOrigin || window.location?.origin || 'https://chmsuojtmis.site';
  const canonicalRedirect = `${origin}/oauth-callback`;

  if (
    _cachedGoogleAuthUrl &&
    _cachedGoogleAuthUrl.redirectTo === canonicalRedirect &&
    _cachedGoogleAuthUrl.expiresAt > Date.now()
  ) {
    return Promise.resolve(_cachedGoogleAuthUrl.url);
  }

  if (_inflightGoogleAuthPromise && _inflightGoogleAuthPromise.redirectTo === canonicalRedirect) {
    return _inflightGoogleAuthPromise.promise;
  }

  const p = (async (): Promise<string | null> => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 11500);
      const res = await fetch(
        `/api/auth-login?action=google-url&redirectTo=${encodeURIComponent(canonicalRedirect)}`,
        { signal: controller.signal, headers: { Accept: 'application/json' } }
      );
      clearTimeout(timer);
      if (res.ok) {
        const data = await res.json();
        if (data?.url && typeof data.url === 'string' && data.url.includes('accounts.google.com')) {
          _cachedGoogleAuthUrl = {
            url: data.url,
            redirectTo: canonicalRedirect,
            expiresAt: Date.now() + 3.5 * 60 * 1000,
          };
          return data.url;
        }
      }
    } catch {
      // Local Vite dev or offline: fall back gracefully on click
    } finally {
      if (_inflightGoogleAuthPromise?.promise === p) {
        _inflightGoogleAuthPromise = null;
      }
    }
    return null;
  })();

  _inflightGoogleAuthPromise = { redirectTo: canonicalRedirect, promise: p };
  return p;
}

export async function resolveFastGoogleOAuthUrl(redirectOrigin?: string): Promise<string> {
  const origin =
    redirectOrigin ||
    (typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://chmsuojtmis.site');
  const canonicalRedirect = `${origin}/oauth-callback`;

  // 1. Instant 0ms hit if background prefetch on /login or /register already resolved!
  const cached = getCachedGoogleOAuthUrl(canonicalRedirect);
  if (cached) return cached;

  // 2. Otherwise await hedged server resolver (races staggered GoTrue probes to avoid 60s 504 hangs)
  const resolved = await prefetchGoogleOAuthUrl(origin);
  if (resolved) {
    _cachedGoogleAuthUrl = null; // Consume nonce
    return resolved;
  }

  // 3. Final fallback to direct GoTrue authorize URL
  return getDirectGoogleOAuthUrl(canonicalRedirect);
}

// Synchronously decode user identity from a Supabase OAuth access_token JWT without extra /auth/v1/user roundtrip
export function decodeSupabaseJwtUser(rawToken?: string | null): any | null {
  if (!rawToken) return null;
  try {
    const token = rawToken.replace(/^Bearer\s+/i, '').trim();
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const bytes = Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
    const jsonStr = new TextDecoder().decode(bytes);
    const payload = JSON.parse(jsonStr);
    if (!payload?.sub) return null;
    return {
      id: payload.sub,
      email: payload.email || payload.user_metadata?.email || '',
      role: payload.role || 'authenticated',
      user_metadata: payload.user_metadata || {},
      app_metadata: payload.app_metadata || {},
    };
  } catch {
    return null;
  }
}

// Fast zero-DB account lookup against Supabase Storage CDN (`settings/accounts_index.json`),
// ensuring Google OAuth & sign-in succeed in ~120ms even when PostgREST/Postgres is unhealthy!
let _clientAccountsIndexCache: { data: any; expiresAt: number } | null = null;

export async function lookupAccountInPublicStorageIndex(
  email?: string | null,
  authUserId?: string | null
): Promise<{ employee: any | null; hostSupervisor: any | null; indexAvailable: boolean }> {
  if (!supabaseUrl) return { employee: null, hostSupervisor: null, indexAvailable: false };
  const cleanEmail = (email || '').trim().toLowerCase();
  const cleanId = (authUserId || '').trim();
  if (!cleanEmail && !cleanId) return { employee: null, hostSupervisor: null, indexAvailable: false };

  try {
    let parsed =
      _clientAccountsIndexCache && _clientAccountsIndexCache.expiresAt > Date.now()
        ? _clientAccountsIndexCache.data
        : null;

    if (!parsed) {
      const base = supabaseUrl.replace(/\/$/, '');
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      const res = await fetch(`${base}/storage/v1/object/public/face-photos/settings/accounts_index.json`, {
        cache: 'no-cache',
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        parsed = await res.json();
        if (parsed && typeof parsed === 'object') {
          _clientAccountsIndexCache = { data: parsed, expiresAt: Date.now() + 15000 };
        }
      }
    }

    if (!parsed || typeof parsed !== 'object') {
      return { employee: null, hostSupervisor: null, indexAvailable: false };
    }

    const emps = Array.isArray(parsed.employees) ? parsed.employees : [];
    const hosts = Array.isArray(parsed.hostSupervisors) ? parsed.hostSupervisors : [];

    const matchedEmp =
      emps.find(
        (e: any) =>
          (cleanEmail && e?.email && String(e.email).trim().toLowerCase() === cleanEmail) ||
          (cleanId && e?.id === cleanId)
      ) || null;

    const matchedHost = matchedEmp
      ? null
      : hosts.find(
          (h: any) =>
            (cleanEmail && h?.email && String(h.email).trim().toLowerCase() === cleanEmail) ||
            (cleanId && h?.id === cleanId)
        ) || null;

    return { employee: matchedEmp, hostSupervisor: matchedHost, indexAvailable: true };
  } catch {
    return { employee: null, hostSupervisor: null, indexAvailable: false };
  }
}

// Create Supabase client only if configured (using non-blocking lock so Chrome navigator.locks never stalls OAuth)
export const supabase = isSupabaseConfigured()
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        lock: async <R>(_name: string, _acquireTimeout: number, fn: () => Promise<R>): Promise<R> => {
          return await fn();
        },
      },
      global: {
        fetch: resilientSupabaseFetch,
      },
    })
  : createClient('https://placeholder.supabase.co', 'placeholder-key');


export async function lookupSignedInProfile(signal?: AbortSignal): Promise<Response> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return new Response(null, { status: 401 });
  return fetch('/api/auth-login?action=lookup-oauth-user', {
    signal,
    cache: 'no-store',
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
  });
}

if (typeof window !== 'undefined' && isSupabaseConfigured()) {
  supabase.auth.onAuthStateChange((_event, session) => {
    void fetch('/api/documents?action=preview-session', {
      method: 'POST',
      headers: session ? { Authorization: 'Bearer ' + session.access_token } : {},
      credentials: 'same-origin',
      cache: 'no-store',
    }).catch(() => {});
  });
}
