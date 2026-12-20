/**
 * TEEFOLK — Customer Likes Service (Supabase RPC + Anonymous Visitor ID)
 * ---------------------------------------------------------------------------
 * - Generates a persistent anonymous `visitor_id` in localStorage.
 * - Fetches all product like counts in a single RPC request (`get_like_summary`).
 * - Toggles likes via `toggle_product_like` and syncs every button on the page.
 */

import { TEEFOLK_CONFIG } from './config.js';

/** @type {Map<string, { count: number, liked: boolean }>} */
const likeStateMap = new Map();
const pendingProducts = new Set();
let summaryPromise = null;
let summaryLoaded = false;

/**
 * Checks if Supabase URL and public anon key are configured.
 * @returns {boolean}
 */
export function isSupabaseConfigured() {
  const { url, anonKey } = TEEFOLK_CONFIG.supabase || {};
  return Boolean(url && url.trim() && anonKey && anonKey.trim());
}

function getSupabaseHeaders() {
  const key = TEEFOLK_CONFIG.supabase.anonKey.trim();
  const headers = {
    'Content-Type': 'application/json',
    apikey: key,
  };
  // Legacy JWT anon keys also use Authorization Bearer; sb_publishable_ keys only need apikey
  if (key.startsWith('eyJ')) {
    headers.Authorization = `Bearer ${key}`;
  }
  return headers;
}

function getBaseRestUrl() {
  return TEEFOLK_CONFIG.supabase.url.trim().replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');
}

/**
 * Returns a persistent anonymous visitor ID stored in localStorage.
 * @returns {string}
 */
export function getVisitorId() {
  const key = TEEFOLK_CONFIG.supabase?.visitorStorageKey || 'teefolk_visitor_id';
  try {
    const existing = localStorage.getItem(key);
    if (existing && existing.trim()) return existing.trim();

    const generated = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `tf-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

    localStorage.setItem(key, generated);
    return generated;
  } catch {
    return `tf-session-${Date.now()}`;
  }
}

/**
 * Returns the current known like state for a product (`{ count, liked }`).
 * Never invents fake counts; defaults to `{ count: 0, liked: false }`.
 * @param {string} productId
 */
export function getLikeState(productId) {
  return likeStateMap.get(String(productId || '').trim()) || { count: 0, liked: false };
}

/**
 * Fetches aggregated like counts and the current visitor's liked status
 * in a single efficient call.
 * @param {boolean} [forceRefresh]
 * @returns {Promise<{ ok: boolean, map: Map<string, { count: number, liked: boolean }> }>}
 */
export async function fetchLikeSummary(forceRefresh = false) {
  if (!isSupabaseConfigured()) {
    return { ok: false, map: likeStateMap };
  }

  if (summaryLoaded && !forceRefresh) {
    return { ok: true, map: likeStateMap };
  }

  if (summaryPromise && !forceRefresh) {
    return summaryPromise;
  }

  summaryPromise = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const response = await fetch(`${getBaseRestUrl()}/rest/v1/rpc/get_like_summary`, {
        method: 'POST',
        headers: getSupabaseHeaders(),
        body: JSON.stringify({ p_visitor_id: getVisitorId() }),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`Supabase RPC error: ${response.status}`);
      }

      const rows = await response.json();
      likeStateMap.clear();

      if (Array.isArray(rows)) {
        for (const row of rows) {
          const id = String(row.product_id || '').trim();
          if (!id) continue;
          likeStateMap.set(id, {
            count: Number(row.like_count) || 0,
            liked: Boolean(row.liked_by_visitor),
          });
        }
      }

      summaryLoaded = true;
      syncAllLikeButtons();
      window.dispatchEvent(new CustomEvent('teefolk:likes-updated'));
      return { ok: true, map: likeStateMap };
    } catch (error) {
      console.warn('[TEEFOLK] Unable to load like counts from Supabase:', error);
      return { ok: false, map: likeStateMap };
    } finally {
      clearTimeout(timer);
      summaryPromise = null;
    }
  })();

  return summaryPromise;
}

/**
 * Updates a single like button element to reflect current state.
 * @param {HTMLElement} btn
 * @param {string} productId
 */
export function syncLikeButtonEl(btn, productId) {
  if (!btn || !productId) return;
  const { count, liked } = getLikeState(productId);

  btn.classList.toggle('is-liked', liked);
  btn.setAttribute('aria-pressed', String(liked));

  const countEl = btn.querySelector('[data-like-count]');
  if (countEl) {
    countEl.textContent = String(count);
  }
}

/**
 * Syncs every `[data-like-btn]` on the current page.
 */
export function syncAllLikeButtons() {
  document.querySelectorAll('[data-like-btn]').forEach((btn) => {
    const productId = btn.dataset.productId;
    if (productId) {
      syncLikeButtonEl(btn, productId);
    }
  });
}

/**
 * Toggles a like for the given product via Supabase RPC and updates all UI instances.
 * @param {string} productId
 * @param {HTMLElement} [triggerBtn]
 */
export async function toggleProductLike(productId, triggerBtn) {
  const cleanId = String(productId || '').trim();
  if (!cleanId) return;

  if (!isSupabaseConfigured()) {
    alert('Likes are not connected yet. Please add your Supabase URL and public anon key in assets/js/config.js.');
    return;
  }

  if (pendingProducts.has(cleanId)) return;
  pendingProducts.add(cleanId);

  // Optimistic subtle animation & busy state
  document.querySelectorAll(`[data-like-btn][data-product-id="${CSS.escape(cleanId)}"]`).forEach((b) => {
    b.disabled = true;
  });

  try {
    const response = await fetch(`${getBaseRestUrl()}/rest/v1/rpc/toggle_product_like`, {
      method: 'POST',
      headers: getSupabaseHeaders(),
      body: JSON.stringify({
        p_product_id: cleanId,
        p_visitor_id: getVisitorId(),
      }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(`Supabase toggle error ${response.status}: ${errText}`);
    }

    const rows = await response.json();
    const updated = Array.isArray(rows) ? rows[0] : rows;

    if (updated) {
      likeStateMap.set(cleanId, {
        count: Number(updated.like_count) || 0,
        liked: Boolean(updated.liked_by_visitor),
      });
    }

    syncAllLikeButtons();

    if (triggerBtn) {
      triggerBtn.classList.remove('is-popping');
      // Force reflow so rapid re-likes replay the subtle pop animation
      void triggerBtn.offsetWidth;
      triggerBtn.classList.add('is-popping');
    }

    window.dispatchEvent(new CustomEvent('teefolk:likes-updated', { detail: { productId: cleanId } }));
  } catch (error) {
    console.warn('[TEEFOLK] Like toggle failed:', error);
    alert('Could not update your like right now. Please check your connection and try again.');
  } finally {
    pendingProducts.delete(cleanId);
    document.querySelectorAll(`[data-like-btn][data-product-id="${CSS.escape(cleanId)}"]`).forEach((b) => {
      b.disabled = false;
    });
  }
}

/**
 * Builds a reusable, accessible heart like button element.
 * Prevents parent `<a>` card navigation when clicked.
 *
 * @param {object} product
 * @param {{ variant?: 'card' | 'detail' }} [options]
 * @returns {HTMLButtonElement}
 */
export function createLikeButton(product, options = {}) {
  const variant = options.variant || 'card';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = variant === 'detail' ? 'like-btn like-btn--detail' : 'like-btn';
  btn.dataset.likeBtn = '';
  btn.dataset.productId = product.product_id;
  btn.setAttribute('aria-label', `Like ${product.product_name}`);

  btn.innerHTML = `
    <svg class="like-btn__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>
    </svg>
    <span class="like-btn__count" data-like-count>0</span>
  `;

  syncLikeButtonEl(btn, product.product_id);

  btn.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    toggleProductLike(product.product_id, btn);
  });

  return btn;
}

/**
 * Records a lightweight, deduplicated daily visit ping in Supabase without blocking page load.
 */
export function recordSiteVisit() {
  if (!isSupabaseConfigured()) return;
  try {
    const today = new Date().toISOString().slice(0, 10);
    const pingKey = `teefolk_visit_pinged_${today}`;
    if (sessionStorage.getItem(pingKey)) return;
    sessionStorage.setItem(pingKey, '1');

    fetch(`${getBaseRestUrl()}/rest/v1/rpc/record_site_visit`, {
      method: 'POST',
      headers: getSupabaseHeaders(),
      body: JSON.stringify({ p_visitor_id: getVisitorId() }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Never block storefront UX on analytics
  }
}

