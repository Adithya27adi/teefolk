/**
 * TEEFOLK — Supabase Catalogue Data Loader & Caching Layer
 * ---------------------------------------------------------------------------
 * Reads active categories, products, hero slides, and site offers directly
 * from Supabase REST endpoints in a single parallel batch.
 * Caches results in localStorage and falls back to `data/fallback-products.json`
 * if Supabase is temporarily unreachable.
 */

import { TEEFOLK_CONFIG } from './config.js';

let inMemoryCatalogue = null;
let inFlightCataloguePromise = null;

function parseActiveFlag(value) {
  if (typeof value === 'boolean') return value;
  const normalized = String(value ?? '').trim().toLowerCase();
  return normalized === 'true' || normalized === '1' || normalized === 'yes';
}

function slugify(text) {
  return String(text || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function parseCsvList(raw) {
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item ?? '').trim()).filter(Boolean);
  }
  return String(raw ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseQualityPrices(raw) {
  const entries = Array.isArray(raw)
    ? raw.map((item) => String(item ?? '').trim()).filter(Boolean)
    : String(raw ?? '')
        .split(/[,;\n|]+/)
        .map((item) => item.trim())
        .filter(Boolean);
  const parsed = [];

  for (const entry of entries) {
    const colonIdx = entry.lastIndexOf(':');
    if (colonIdx === -1) {
      parsed.push({ label: entry, price: null, actualPrice: null });
      continue;
    }

    const label = entry.slice(0, colonIdx).trim();
    const pricePart = entry.slice(colonIdx + 1).trim();
    const nums = pricePart
      .split('/')
      .map((part) => Number(part.replace(/[^\d.]/g, '')))
      .filter((n) => Number.isFinite(n) && n > 0);

    if (!label) continue;

    if (nums.length >= 2) {
      const offer = Math.min(nums[0], nums[1]);
      const actual = Math.max(nums[0], nums[1]);
      parsed.push({
        label,
        price: offer,
        actualPrice: actual > offer ? actual : null,
      });
    } else if (nums.length === 1) {
      parsed.push({ label, price: nums[0], actualPrice: null });
    } else {
      parsed.push({ label, price: null, actualPrice: null });
    }
  }

  return parsed;
}

function normalizeCategories(rawCategories) {
  if (!Array.isArray(rawCategories)) return [];

  const seenIds = new Set();
  const categories = [];

  for (const row of rawCategories) {
    const categoryId = String(row.category_id ?? '').trim();
    const categoryName = String(row.category_name ?? '').trim();
    const active = row.active === undefined ? true : parseActiveFlag(row.active);

    if (!active || !categoryId || !categoryName || seenIds.has(categoryId)) {
      continue;
    }

    seenIds.add(categoryId);
    const slug = slugify(row.slug || categoryName) || categoryId.toLowerCase();

    categories.push({
      category_id: categoryId,
      category_name: categoryName,
      slug,
      description: String(row.description ?? '').trim(),
      image_url: String(row.image_url ?? '').trim(),
      active: true,
    });
  }

  return categories;
}

function normalizeProducts(rawProducts, categoryMap, hiddenColors = new Set(), hiddenSizes = new Set()) {
  if (!Array.isArray(rawProducts)) return [];

  const seenIds = new Set();
  const products = [];

  for (const row of rawProducts) {
    const productId = String(row.product_id ?? '').trim();
    const productName = String(row.product_name ?? '').trim();
    const categoryId = String(row.category_id ?? '').trim();
    const active = row.active === undefined ? true : parseActiveFlag(row.active);

    if (!active || !productId || !productName || seenIds.has(productId)) {
      continue;
    }

    const category = categoryMap.get(categoryId);
    if (!category) {
      continue;
    }

    seenIds.add(productId);
    const image1 = String(row.image_1 ?? '').trim();
    const image2 = String(row.image_2 ?? '').trim();
    const extraImages = Array.isArray(row.extra_images)
      ? row.extra_images.map((u) => String(u ?? '').trim()).filter(Boolean)
      : [];

    const qualityOptions = parseQualityPrices(row.quality_prices);
    const numericPrices = qualityOptions
      .map((q) => q.price)
      .filter((p) => typeof p === 'number' && p > 0);
    const minOption = qualityOptions
      .filter((q) => typeof q.price === 'number' && q.price > 0)
      .sort((a, b) => a.price - b.price)[0];

    products.push({
      product_id: productId,
      product_name: productName,
      category_id: categoryId,
      category_name: category.category_name,
      category_slug: category.slug,
      description: String(row.description ?? '').trim(),
      image_1: image1,
      image_2: image2 || image1,
      extra_images: extraImages,
      qualityOptions,
      colors: parseCsvList(row.colors).filter((c) => !hiddenColors.has(c.toLowerCase())),
      sizes: parseCsvList(row.sizes).filter((s) => !hiddenSizes.has(s.toLowerCase())),
      minPrice: minOption ? minOption.price : null,
      minActualPrice: minOption ? minOption.actualPrice : null,
      hasMultiplePrices: new Set(numericPrices).size > 1,
      in_stock: row.in_stock === undefined ? true : parseActiveFlag(row.in_stock),
      sort_order: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : 100,
      active: true,
    });
  }

  return products;
}

function normalizeHeroSlides(rawSlides) {
  if (!Array.isArray(rawSlides)) return [];

  const slides = [];
  for (const row of rawSlides) {
    const active = row.active === undefined ? true : parseActiveFlag(row.active);
    const imageUrl = String(row.image_url ?? '').trim();
    if (!active || !imageUrl) continue;

    slides.push({
      image_url: imageUrl,
      tag: String(row.tag ?? '').trim(),
      heading: String(row.heading ?? '').trim(),
      description: String(row.description ?? '').trim(),
      button_text: String(row.button_text ?? '').trim(),
      button_link: String(row.button_link ?? '').trim(),
    });
  }
  return slides;
}

function normalizeOffer(rawOffers) {
  if (!Array.isArray(rawOffers) || rawOffers.length === 0) {
    return null;
  }

  for (const row of rawOffers) {
    if (!parseActiveFlag(row.active)) continue;
    const message = String(row.message ?? '').trim();
    if (!message) continue;

    return {
      active: true,
      title: String(row.title ?? '').trim() || 'Launching Offer',
      message,
    };
  }

  return { active: false, title: '', message: '' };
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} while fetching ${url}`);
    }
    return response;
  } finally {
    clearTimeout(timer);
  }
}

function readCache() {
  try {
    const raw = localStorage.getItem(TEEFOLK_CONFIG.cache.storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.timestamp !== 'number' || !parsed.data) return null;
    if (Date.now() - parsed.timestamp > TEEFOLK_CONFIG.cache.ttlMs) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

function writeCache(data) {
  try {
    localStorage.setItem(
      TEEFOLK_CONFIG.cache.storageKey,
      JSON.stringify({ timestamp: Date.now(), data })
    );
  } catch {
    // Ignore storage quota or private-browsing errors
  }
}

/**
 * Clears cached catalogue data (called after Admin updates or manual refresh).
 */
export function invalidateCatalogueCache() {
  inMemoryCatalogue = null;
  try {
    localStorage.removeItem(TEEFOLK_CONFIG.cache.storageKey);
  } catch {
    // Ignore storage errors
  }
}

function getSupabaseRestBase() {
  const { url } = TEEFOLK_CONFIG.supabase || {};
  return String(url || '').trim().replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');
}

function getSupabaseAnonHeaders() {
  const key = String(TEEFOLK_CONFIG.supabase?.anonKey || '').trim();
  const headers = { apikey: key };
  if (key.startsWith('eyJ')) {
    headers.Authorization = `Bearer ${key}`;
  }
  return headers;
}

/**
 * Loads catalogue from Supabase REST APIs in a single parallel batch;
 * caches in localStorage and falls back to `data/fallback-products.json`
 * if Supabase is unreachable.
 *
 * @param {{ forceRefresh?: boolean }} [options]
 */
export async function loadCatalogue(options = {}) {
  const urlParams = new URLSearchParams(window.location.search);
  const forceRefresh = Boolean(options.forceRefresh || urlParams.get('refresh') === '1');

  if (!forceRefresh && inMemoryCatalogue) {
    return inMemoryCatalogue;
  }

  if (!forceRefresh && inFlightCataloguePromise) {
    return inFlightCataloguePromise;
  }

  inFlightCataloguePromise = (async () => {
    try {
      if (!forceRefresh) {
        const cached = readCache();
        if (cached) {
          inMemoryCatalogue = { ...cached, source: 'cache', warning: null };
          return inMemoryCatalogue;
        }
      }

      const baseUrl = getSupabaseRestBase();
      const anonKey = String(TEEFOLK_CONFIG.supabase?.anonKey || '').trim();
      const timeoutMs = TEEFOLK_CONFIG.supabase?.requestTimeoutMs || 8000;
      const hasSupabase = Boolean(baseUrl && anonKey);

      if (hasSupabase) {
        try {
          const headers = getSupabaseAnonHeaders();
          const [catRes, prodRes, heroRes, offerRes, couponRes, variantRes] = await Promise.all([
            fetchWithTimeout(
              `${baseUrl}/rest/v1/categories?select=category_id,category_name,slug,description,image_url,active,sort_order&active=eq.true&order=sort_order.asc,category_name.asc`,
              { headers },
              timeoutMs
            ),
            fetchWithTimeout(
              `${baseUrl}/rest/v1/products?select=product_id,product_name,category_id,description,image_1,image_2,extra_images,quality_prices,colors,sizes,in_stock,sort_order,active,created_at&active=eq.true&order=sort_order.asc,created_at.desc`,
              { headers },
              timeoutMs
            ),
            fetchWithTimeout(
              `${baseUrl}/rest/v1/hero_slides?select=image_url,tag,heading,description,button_text,button_link,sort_order,active&active=eq.true&order=sort_order.asc`,
              { headers },
              timeoutMs
            ).catch(() => null),
            fetchWithTimeout(
              `${baseUrl}/rest/v1/site_offers?select=title,message,active&active=eq.true&limit=1`,
              { headers },
              timeoutMs
            ).catch(() => null),
            fetchWithTimeout(
              `${baseUrl}/rest/v1/coupons?select=code,target_quality,pricing_mode,amount,active&active=eq.true`,
              { headers },
              timeoutMs
            ).catch(() => null),
            fetchWithTimeout(
              `${baseUrl}/rest/v1/variant_availability?select=variant_type,variant_value,in_stock&in_stock=eq.false`,
              { headers },
              timeoutMs
            ).catch(() => null),
          ]);

          const [rawCategories, rawProducts, rawHero, rawOffers, rawCoupons, rawVariants] = await Promise.all([
            catRes.json(),
            prodRes.json(),
            heroRes ? heroRes.json() : Promise.resolve([]),
            offerRes ? offerRes.json() : Promise.resolve([]),
            couponRes && couponRes.ok ? couponRes.json() : Promise.resolve([]),
            variantRes && variantRes.ok ? variantRes.json() : Promise.resolve([]),
          ]);

          const hiddenColors = new Set();
          const hiddenSizes = new Set();
          if (Array.isArray(rawVariants)) {
            rawVariants.forEach((v) => {
              if (!v || v.in_stock !== false || !v.variant_value) return;
              const val = String(v.variant_value).trim().toLowerCase();
              if (v.variant_type === 'color') hiddenColors.add(val);
              else if (v.variant_type === 'size') hiddenSizes.add(val);
            });
          }

          const categories = normalizeCategories(rawCategories);
          const categoryMap = new Map(categories.map((c) => [c.category_id, c]));
          const products = normalizeProducts(rawProducts, categoryMap, hiddenColors, hiddenSizes);
          const heroSlides = normalizeHeroSlides(rawHero);
          const parsedOffer = normalizeOffer(rawOffers);
          const offer = parsedOffer || TEEFOLK_CONFIG.defaultOffer;
          const coupons = Array.isArray(rawCoupons)
            ? rawCoupons
                .filter((c) => c && c.active !== false && c.code && Number(c.amount) > 0)
                .map((c) => ({
                  code: String(c.code).trim().toUpperCase(),
                  target_quality: String(c.target_quality || 'ALL').trim(),
                  pricing_mode: c.pricing_mode === 'flat_discount' ? 'flat_discount' : 'fixed_price',
                  amount: Number(c.amount),
                }))
            : [];

          const result = {
            categories,
            products,
            heroSlides,
            offer,
            coupons,
            source: 'supabase',
            warning: null,
          };

          writeCache({ categories, products, heroSlides, offer, coupons });
          inMemoryCatalogue = result;
          return result;
        } catch (error) {
          console.warn('[TEEFOLK] Supabase catalogue fetch failed, loading local fallback:', error);
        }
      }

      // Fallback to local JSON catalogue
      try {
        const fallbackRes = await fetchWithTimeout(
          TEEFOLK_CONFIG.site.fallbackCatalogueUrl,
          {},
          timeoutMs
        );
        const json = await fallbackRes.json();
        const categories = normalizeCategories(json.categories);
        const categoryMap = new Map(categories.map((c) => [c.category_id, c]));
        const products = normalizeProducts(json.products, categoryMap);

        const warning = hasSupabase
          ? 'Live catalogue is temporarily unreachable. Showing archived local catalogue.'
          : null;

        const result = {
          categories,
          products,
          heroSlides: [],
          offer: TEEFOLK_CONFIG.defaultOffer,
          source: 'fallback',
          warning,
        };

        inMemoryCatalogue = result;
        return result;
      } catch (fallbackError) {
        console.error('[TEEFOLK] Failed to load fallback catalogue:', fallbackError);
        return {
          categories: [],
          products: [],
          heroSlides: [],
          offer: TEEFOLK_CONFIG.defaultOffer,
          source: 'fallback',
          warning: 'Unable to load catalogue data right now. Please try refreshing the page.',
        };
      }
    } finally {
      inFlightCataloguePromise = null;
    }
  })();

  return inFlightCataloguePromise;
}
