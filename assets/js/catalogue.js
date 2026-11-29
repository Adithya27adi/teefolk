/**
 * TEEFOLK — Catalogue Data Loader, CSV Parser & Caching Layer
 * ---------------------------------------------------------------------------
 * Reads published public CSV tabs (CATEGORIES & PRODUCTS) from Google Sheets,
 * validates rows, ignores inactive items, caches results with TTL, and falls
 * back gracefully to `data/fallback-products.json` if Sheets is unavailable.
 */

import { TEEFOLK_CONFIG } from './config.js';

let inMemoryCatalogue = null;
let inFlightCataloguePromise = null;

/**
 * Normalizes boolean-like values from Google Sheets ("TRUE", "true", "1", "yes").
 * @param {unknown} value
 * @returns {boolean}
 */
function parseActiveFlag(value) {
  if (typeof value === 'boolean') return value;
  const normalized = String(value ?? '').trim().toLowerCase();
  return normalized === 'true' || normalized === '1' || normalized === 'yes';
}

/**
 * Generates a URL-safe slug when one is missing from the sheet.
 * @param {string} text
 * @returns {string}
 */
function slugify(text) {
  return String(text || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * RFC-4180 compliant CSV parser handling quoted fields, commas, and newlines.
 * @param {string} csvText
 * @returns {Record<string, string>[]}
 */
export function parseCsv(csvText) {
  if (!csvText || typeof csvText !== 'string') return [];

  // Strip UTF-8 BOM if present
  const cleanText = csvText.replace(/^\uFEFF/, '');
  const rows = [];
  let currentRow = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < cleanText.length; i += 1) {
    const char = cleanText[i];
    const nextChar = cleanText[i + 1];

    if (inQuotes) {
      if (char === '"' && nextChar === '"') {
        currentCell += '"';
        i += 1;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        currentCell += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      currentRow.push(currentCell.trim());
      currentCell = '';
    } else if (char === '\r' && nextChar === '\n') {
      currentRow.push(currentCell.trim());
      rows.push(currentRow);
      currentRow = [];
      currentCell = '';
      i += 1;
    } else if (char === '\n' || char === '\r') {
      currentRow.push(currentCell.trim());
      rows.push(currentRow);
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += char;
    }
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell.trim());
    rows.push(currentRow);
  }

  if (rows.length < 2) return [];

  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const records = [];

  for (let r = 1; r < rows.length; r += 1) {
    const row = rows[r];
    if (row.length === 1 && row[0] === '') continue;

    const record = {};
    headers.forEach((header, idx) => {
      if (header) {
        record[header] = row[idx] !== undefined ? row[idx].trim() : '';
      }
    });
    records.push(record);
  }

  return records;
}

/**
 * Validates and normalizes raw category objects.
 * Ignores inactive categories or rows missing required identifiers.
 * @param {Record<string, unknown>[]} rawCategories
 */
function normalizeCategories(rawCategories) {
  if (!Array.isArray(rawCategories)) return [];

  const seenIds = new Set();
  const categories = [];

  for (const row of rawCategories) {
    const categoryId = String(row.category_id ?? '').trim();
    const categoryName = String(row.category_name ?? '').trim();
    const active = parseActiveFlag(row.active);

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

/**
 * Parses comma-separated list values such as "Black, Off-White, Charcoal".
 * @param {unknown} raw
 * @returns {string[]}
 */
function parseCsvList(raw) {
  return String(raw ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

/**
 * Parses "240 GSM Drop Shoulder:1199/799, 180 GSM Regular:899/599"
 * (or single-price "240 GSM Drop Shoulder:799") into structured options.
 * @param {unknown} raw
 * @returns {{ label: string, price: number | null, actualPrice: number | null }[]}
 */
function parseQualityPrices(raw) {
  const entries = parseCsvList(raw);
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
      parsed.push({
        label,
        price: nums[0],
        actualPrice: null,
      });
    } else {
      parsed.push({ label, price: null, actualPrice: null });
    }
  }

  return parsed;
}

/**
 * Validates and normalizes raw product objects.
 * Ignores inactive products, products missing ID/name, or products whose
 * category is missing or inactive.
 * @param {Record<string, unknown>[]} rawProducts
 * @param {Map<string, object>} categoryMap
 */
function normalizeProducts(rawProducts, categoryMap) {
  if (!Array.isArray(rawProducts)) return [];

  const seenIds = new Set();
  const products = [];

  for (const row of rawProducts) {
    const productId = String(row.product_id ?? '').trim();
    const productName = String(row.product_name ?? '').trim();
    const categoryId = String(row.category_id ?? '').trim();
    const active = parseActiveFlag(row.active);

    if (!active || !productId || !productName || seenIds.has(productId)) {
      continue;
    }

    const category = categoryMap.get(categoryId);
    if (!category) {
      // Skip products belonging to inactive or unknown categories
      continue;
    }

    seenIds.add(productId);
    const image1 = String(row.image_1 ?? '').trim();
    const image2 = String(row.image_2 ?? '').trim();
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
      image_2: image2 || image1, // Graceful fallback if second image is empty
      qualityOptions,
      colors: parseCsvList(row.colors),
      sizes: parseCsvList(row.sizes),
      minPrice: minOption ? minOption.price : null,
      minActualPrice: minOption ? minOption.actualPrice : null,
      hasMultiplePrices: new Set(numericPrices).size > 1,
      active: true,
    });
  }

  return products;
}

/**
 * Validates and normalizes optional Hero carousel slides from the `HERO` tab.
 * Required columns: `image_url`, `active`
 * Optional columns: `tag`, `heading`, `description`, `button_text`, `button_link`
 * @param {Record<string, unknown>[]} rawSlides
 */
function normalizeHeroSlides(rawSlides) {
  if (!Array.isArray(rawSlides)) return [];

  const slides = [];
  for (const row of rawSlides) {
    const active = parseActiveFlag(row.active);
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

/**
 * Validates and normalizes the optional `OFFER` sheet tab (`title`, `message`, `active`).
 * Falls back to `TEEFOLK_CONFIG.defaultOffer` when `offerCsvUrl` is not configured.
 * @param {Record<string, unknown>[]} rawOffers
 */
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

  // Sheet exists and has rows, but none are active -> hide offer
  return { active: false, title: '', message: '' };
}

/**
 * Fetches text/JSON with a timeout to prevent hanging on slow networks.
 * @param {string} url
 * @param {number} timeoutMs
 */
async function fetchWithTimeout(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, { signal: controller.signal });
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
 * Loads catalogue from Google Sheets CSVs; falls back to local JSON on error
 * or when CSV URLs are not yet configured.
 *
 * @param {{ forceRefresh?: boolean }} [options]
 * @returns {Promise<{
 *   categories: Array,
 *   products: Array,
 *   source: 'sheets' | 'cache' | 'fallback',
 *   warning: string | null
 * }>}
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

      const { categoriesCsvUrl, productsCsvUrl, heroCsvUrl, offerCsvUrl, requestTimeoutMs } = TEEFOLK_CONFIG.sheets;
      const hasSheetsConfig = Boolean(categoriesCsvUrl && productsCsvUrl);

      if (hasSheetsConfig) {
        try {
          const requests = [
            fetchWithTimeout(categoriesCsvUrl, requestTimeoutMs),
            fetchWithTimeout(productsCsvUrl, requestTimeoutMs),
            heroCsvUrl ? fetchWithTimeout(heroCsvUrl, requestTimeoutMs).catch(() => null) : Promise.resolve(null),
            offerCsvUrl ? fetchWithTimeout(offerCsvUrl, requestTimeoutMs).catch(() => null) : Promise.resolve(null),
          ];

          const [catRes, prodRes, heroRes, offerRes] = await Promise.all(requests);
          const [catText, prodText, heroText, offerText] = await Promise.all([
            catRes.text(),
            prodRes.text(),
            heroRes ? heroRes.text() : Promise.resolve(''),
            offerRes ? offerRes.text() : Promise.resolve(''),
          ]);

          const categories = normalizeCategories(parseCsv(catText));
          const categoryMap = new Map(categories.map((c) => [c.category_id, c]));
          const products = normalizeProducts(parseCsv(prodText), categoryMap);
          const heroSlides = heroText ? normalizeHeroSlides(parseCsv(heroText)) : [];
          const parsedOffer = offerText ? normalizeOffer(parseCsv(offerText)) : null;
          const offer = parsedOffer || TEEFOLK_CONFIG.defaultOffer;

          const result = {
            categories,
            products,
            heroSlides,
            offer,
            source: 'sheets',
            warning: null,
          };

          writeCache({ categories, products, heroSlides, offer });
          inMemoryCatalogue = result;
          return result;
        } catch (error) {
          console.warn('[TEEFOLK] Google Sheets fetch failed, loading local fallback:', error);
        }
      }

      // Fallback to local JSON catalogue
      try {
        const fallbackRes = await fetchWithTimeout(
          TEEFOLK_CONFIG.site.fallbackCatalogueUrl,
          requestTimeoutMs
        );
        const json = await fallbackRes.json();
        const categories = normalizeCategories(json.categories);
        const categoryMap = new Map(categories.map((c) => [c.category_id, c]));
        const products = normalizeProducts(json.products, categoryMap);

        const warning = hasSheetsConfig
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

