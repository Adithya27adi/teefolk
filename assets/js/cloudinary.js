/**
 * TEEFOLK — Cloudinary Image Optimization Helper
 * ---------------------------------------------------------------------------
 * Transforms Cloudinary upload URLs to deliver responsive WebP/AVIF (`f_auto`),
 * automatic quality (`q_auto`), and appropriate width (`w_<px>`) so large
 * original artwork files are never downloaded into catalogue grids.
 */

import { TEEFOLK_CONFIG } from './config.js';

const CLOUDINARY_UPLOAD_SEGMENT = '/image/upload/';

/**
 * Checks whether a URL is a Cloudinary delivery URL.
 * @param {string} url
 * @returns {boolean}
 */
export function isCloudinaryUrl(url) {
  return typeof url === 'string' && url.includes('res.cloudinary.com') && url.includes(CLOUDINARY_UPLOAD_SEGMENT);
}

/**
 * Returns an optimized image URL for the requested target width.
 * Non-Cloudinary URLs (such as local placeholders) are returned untouched.
 *
 * @param {string} rawUrl
 * @param {number} width
 * @param {string} [fallbackUrl]
 * @returns {string}
 */
export function getOptimizedImageUrl(rawUrl, width, fallbackUrl = TEEFOLK_CONFIG.images.productPlaceholder) {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!trimmed) {
    return fallbackUrl;
  }

  if (!isCloudinaryUrl(trimmed)) {
    return trimmed;
  }

  const [prefix, suffix] = trimmed.split(CLOUDINARY_UPLOAD_SEGMENT);
  if (!suffix) {
    return trimmed;
  }

  // Avoid duplicating transforms if the URL already starts with f_auto or w_
  const firstSegment = suffix.split('/')[0] || '';
  if (firstSegment.includes('f_auto') || firstSegment.includes('w_')) {
    return trimmed;
  }

  let quality = 'q_auto';
  if (width <= 640) quality = 'q_auto:eco';
  else if (width >= 1200) quality = 'q_auto:best';

  const transforms = `f_auto,${quality},w_${width},c_limit`;
  return `${prefix}${CLOUDINARY_UPLOAD_SEGMENT}${transforms}/${suffix}`;
}

/**
 * Builds a responsive `srcset` string for Cloudinary URLs.
 * Returns empty string for non-Cloudinary URLs.
 *
 * @param {string} rawUrl
 * @param {number[]} widths
 * @returns {string}
 */
export function getResponsiveSrcSet(rawUrl, widths = [400, 640, 960]) {
  if (!isCloudinaryUrl(rawUrl)) {
    return '';
  }

  return widths
    .map((w) => `${getOptimizedImageUrl(rawUrl, w)} ${w}w`)
    .join(', ');
}

/**
 * Attaches a broken-image fallback handler to an <img> element.
 * Prevents infinite error loops by clearing `onerror` after fallback.
 *
 * @param {HTMLImageElement} imgEl
 * @param {string} [fallbackUrl]
 */
export function attachImageFallback(imgEl, fallbackUrl = TEEFOLK_CONFIG.images.productPlaceholder) {
  if (!imgEl) return;
  imgEl.addEventListener(
    'error',
    () => {
      if (imgEl.dataset.fallbackApplied === 'true') return;
      imgEl.dataset.fallbackApplied = 'true';
      imgEl.removeAttribute('srcset');
      imgEl.src = fallbackUrl;
    },
    { once: true }
  );
}

