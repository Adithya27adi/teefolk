/**
 * TEEFOLK — Supabase Admin Authentication & Authorized REST Helper
 * ---------------------------------------------------------------------------
 * Uses Supabase Auth REST APIs + `admin_users` verification.
 * Persists session in localStorage and auto-refreshes expired JWTs via refresh_token.
 * Never exposes `service_role` keys in frontend code.
 */

import { TEEFOLK_CONFIG } from './config.js';

const SESSION_KEY = 'teefolk_admin_session_v1';
let refreshPromise = null;

function getBaseUrl() {
  return String(TEEFOLK_CONFIG.supabase?.url || '')
    .trim()
    .replace(/\/rest\/v1\/?$/i, '')
    .replace(/\/+$/, '');
}

function getAnonKey() {
  return String(TEEFOLK_CONFIG.supabase?.anonKey || '').trim();
}

export function getStoredSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY) || sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.access_token || !parsed.user) return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveSession(session) {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function clearSession() {
  try {
    localStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}

function isTokenExpiringSoon(session) {
  if (!session?.expires_at) return false;
  return Date.now() / 1000 >= session.expires_at - 60;
}

/**
 * Exchanges the stored refresh_token for a fresh access_token.
 * Deduplicates concurrent refresh calls.
 */
export async function refreshAdminSession() {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    const current = getStoredSession();
    if (!current?.refresh_token) {
      clearSession();
      return null;
    }

    const baseUrl = getBaseUrl();
    const anonKey = getAnonKey();
    if (!baseUrl || !anonKey) return null;

    const res = await fetch(`${baseUrl}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: anonKey,
      },
      body: JSON.stringify({ refresh_token: current.refresh_token }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token || !data.user) {
      clearSession();
      return null;
    }

    const updated = {
      access_token: data.access_token,
      refresh_token: data.refresh_token || current.refresh_token,
      expires_at: data.expires_at || Math.floor(Date.now() / 1000) + (data.expires_in || 3600),
      user: data.user,
    };
    saveSession(updated);
    return updated;
  })();

  try {
    return await refreshPromise;
  } finally {
    refreshPromise = null;
  }
}

export async function getValidSession() {
  const session = getStoredSession();
  if (!session) return null;
  if (isTokenExpiringSoon(session)) {
    return refreshAdminSession();
  }
  return session;
}

/**
 * Verifies that the authenticated user exists in `public.admin_users`.
 * @param {string} accessToken
 * @param {string} userId
 * @returns {Promise<boolean>}
 */
async function verifyIsAdmin(accessToken, userId) {
  const res = await fetch(
    `${getBaseUrl()}/rest/v1/admin_users?user_id=eq.${encodeURIComponent(userId)}&select=user_id`,
    {
      headers: {
        apikey: getAnonKey(),
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );
  if (!res.ok) return false;
  const rows = await res.json();
  return Array.isArray(rows) && rows.length > 0;
}

/**
 * Signs in with email + password via Supabase Auth and verifies admin role.
 * @param {string} email
 * @param {string} password
 */
export async function signInAdmin(email, password) {
  const baseUrl = getBaseUrl();
  const anonKey = getAnonKey();
  if (!baseUrl || !anonKey) {
    throw new Error('Supabase URL and publishable key must be configured in assets/js/config.js.');
  }

  const res = await fetch(`${baseUrl}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: anonKey,
    },
    body: JSON.stringify({
      email: String(email || '').trim(),
      password: String(password || ''),
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token || !data.user) {
    throw new Error(data.error_description || data.msg || 'Invalid email or password.');
  }

  const isAdmin = await verifyIsAdmin(data.access_token, data.user.id);
  if (!isAdmin) {
    await fetch(`${baseUrl}/auth/v1/logout`, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${data.access_token}`,
      },
    }).catch(() => {});
    throw new Error('Access denied: this account is not listed in admin_users.');
  }

  const session = {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: data.expires_at || Math.floor(Date.now() / 1000) + (data.expires_in || 3600),
    user: data.user,
  };

  saveSession(session);
  return session;
}

export async function signOutAdmin() {
  const session = getStoredSession();
  clearSession();
  if (!session) return;

  await fetch(`${getBaseUrl()}/auth/v1/logout`, {
    method: 'POST',
    headers: {
      apikey: getAnonKey(),
      Authorization: `Bearer ${session.access_token}`,
    },
  }).catch(() => {});
}

/**
 * Performs an authenticated Supabase REST API request as the signed-in admin.
 * Automatically refreshes expired JWTs once before failing.
 * @param {string} pathAndQuery
 * @param {RequestInit} [options]
 */
export async function adminRestFetch(pathAndQuery, options = {}) {
  let session = await getValidSession();
  if (!session) {
    throw new Error('Your admin session expired. Please sign in again.');
  }

  const send = (token) =>
    fetch(`${getBaseUrl()}/rest/v1/${pathAndQuery}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        apikey: getAnonKey(),
        Authorization: `Bearer ${token}`,
        ...(options.headers || {}),
      },
    });

  let res = await send(session.access_token);

  if (res.status === 401) {
    const refreshed = await refreshAdminSession();
    if (refreshed?.access_token) {
      session = refreshed;
      res = await send(session.access_token);
    }
  }

  if (res.status === 401 || res.status === 403) {
    clearSession();
    throw new Error('Session expired or unauthorized. Please sign in again.');
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(errText || `Request failed (${res.status})`);
  }

  const contentType = res.headers.get('content-type') || '';
  if (res.status === 204 || !contentType.includes('application/json')) {
    return null;
  }
  return res.json();
}
