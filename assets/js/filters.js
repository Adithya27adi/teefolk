/**
 * TEEFOLK — Search & Filtering Helpers
 * ---------------------------------------------------------------------------
 */

/**
 * Filters products by search query (matching product name, ID, category, or
 * description) and optional category slug.
 *
 * @param {Array} products
 * @param {{ query?: string, categorySlug?: string }} criteria
 * @returns {Array}
 */
export function filterProducts(products, { query = '', categorySlug = '' } = {}) {
  const normalizedQuery = String(query).trim().toLowerCase();
  const normalizedSlug = String(categorySlug).trim().toLowerCase();

  const filtered = products.filter((product) => {
    if (normalizedSlug && normalizedSlug !== 'all' && product.category_slug !== normalizedSlug) {
      return false;
    }

    if (!normalizedQuery) {
      return true;
    }

    const haystack = [
      product.product_name,
      product.product_id,
      product.category_name,
      product.description,
    ]
      .join(' ')
      .toLowerCase();

    return haystack.includes(normalizedQuery);
  });

  if (normalizedSlug && normalizedSlug !== 'all') {
    filtered.sort((a, b) => (a.sort_order ?? 100) - (b.sort_order ?? 100));
  }

  return filtered;
}

/**
 * Debounces an input callback so rapid typing stays smooth on mobile devices.
 * @param {Function} fn
 * @param {number} delayMs
 */
export function debounce(fn, delayMs = 150) {
  let timerId = null;
  return (...args) => {
    clearTimeout(timerId);
    timerId = setTimeout(() => fn(...args), delayMs);
  };
}

