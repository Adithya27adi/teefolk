/**
 * TEEFOLK — Reusable Card & State Renderers
 * ---------------------------------------------------------------------------
 * Builds DOM elements safely using `createElement` and `textContent` so
 * catalogue text from Google Sheets can never inject arbitrary HTML.
 */

import { TEEFOLK_CONFIG } from './config.js';
import {
  attachImageFallback,
  getOptimizedImageUrl,
  getResponsiveSrcSet,
} from './cloudinary.js';
import { createLikeButton } from './likes.js';

/**
 * Creates a category card element linking to `category.html?slug=<slug>`.
 * @param {object} category
 * @param {number} [productCount]
 * @returns {HTMLAnchorElement}
 */
export function createCategoryCard(category, productCount) {
  const card = document.createElement('a');
  card.className = 'category-card';
  card.href = `category.html?slug=${encodeURIComponent(category.slug)}`;

  const media = document.createElement('div');
  media.className = 'category-card__media';

  const img = document.createElement('img');
  const placeholder = TEEFOLK_CONFIG.images.categoryPlaceholder;
  const src = getOptimizedImageUrl(
    category.image_url,
    TEEFOLK_CONFIG.images.categoryWidth,
    placeholder
  );
  const srcSet = getResponsiveSrcSet(category.image_url, [480, 800]);

  img.src = src;
  if (srcSet) {
    img.srcset = srcSet;
    img.sizes = '(max-width: 639px) 100vw, (max-width: 1023px) 50vw, 33vw';
  }
  img.alt = `${category.category_name} streetwear collection`;
  img.width = 800;
  img.height = 600;
  img.loading = 'lazy';
  img.decoding = 'async';
  attachImageFallback(img, placeholder);

  media.appendChild(img);

  const body = document.createElement('div');
  body.className = 'category-card__body';

  const info = document.createElement('div');
  const title = document.createElement('h3');
  title.className = 'category-card__title';
  title.textContent = category.category_name;
  info.appendChild(title);

  if (typeof productCount === 'number') {
    const meta = document.createElement('p');
    meta.className = 'category-card__meta';
    meta.textContent = `${productCount} ${productCount === 1 ? 'Design' : 'Designs'}`;
    info.appendChild(meta);
  }

  const icon = document.createElement('i');
  icon.setAttribute('data-lucide', 'arrow-up-right');
  icon.setAttribute('aria-hidden', 'true');

  body.append(info, icon);
  card.append(media, body);
  return card;
}

/**
 * Creates a product card element linking to `product.html?id=<product_id>`.
 * @param {object} product
 * @returns {HTMLAnchorElement}
 */
export function createProductCard(product) {
  const card = document.createElement('a');
  card.className = 'product-card';
  card.href = `product.html?id=${encodeURIComponent(product.product_id)}`;

  const media = document.createElement('div');
  media.className = 'product-card__media';

  const img = document.createElement('img');
  img.className = 'product-card__img';
  const placeholder = TEEFOLK_CONFIG.images.productPlaceholder;
  const src = getOptimizedImageUrl(
    product.image_1,
    TEEFOLK_CONFIG.images.cardWidth,
    placeholder
  );
  const srcSet = getResponsiveSrcSet(product.image_1, [400, 640]);

  img.src = src;
  if (srcSet) {
    img.srcset = srcSet;
    img.sizes = '(max-width: 767px) 50vw, (max-width: 1023px) 33vw, 25vw';
  }
  img.alt = `${product.product_name} — ${product.category_name} design by TEEFOLK`;
  img.width = 640;
  img.height = 800;
  img.loading = 'lazy';
  img.decoding = 'async';
  attachImageFallback(img, placeholder);

  const likeBtn = createLikeButton(product, { variant: 'card' });

  media.append(img, likeBtn);

  if (product.in_stock === false) {
    const stockBadge = document.createElement('span');
    stockBadge.className = 'product-card__badge';
    stockBadge.textContent = 'Out of Stock';
    media.appendChild(stockBadge);
  }

  const body = document.createElement('div');
  body.className = 'product-card__body';

  const info = document.createElement('div');
  info.className = 'product-card__info';

  const cat = document.createElement('span');
  cat.className = 'product-card__cat';
  cat.textContent = product.category_name;

  const title = document.createElement('h3');
  title.className = 'product-card__title';
  title.textContent = product.product_name;

  info.append(cat, title);
  body.appendChild(info);

  if (typeof product.minPrice === 'number' && product.minPrice > 0) {
    const priceCol = document.createElement('div');
    priceCol.className = 'product-card__price-col';

    if (product.hasMultiplePrices) {
      const fromLabel = document.createElement('span');
      fromLabel.className = 'product-card__from';
      fromLabel.textContent = 'From';
      priceCol.appendChild(fromLabel);
    }

    const priceRow = document.createElement('p');
    priceRow.className = 'product-card__price';

    const offerSpan = document.createElement('span');
    offerSpan.textContent = `₹${product.minPrice}`;
    priceRow.appendChild(offerSpan);

    if (typeof product.minActualPrice === 'number' && product.minActualPrice > product.minPrice) {
      const actualSpan = document.createElement('del');
      actualSpan.className = 'price-actual';
      actualSpan.textContent = `₹${product.minActualPrice}`;
      priceRow.appendChild(actualSpan);
    }

    priceCol.appendChild(priceRow);
    body.appendChild(priceCol);
  }

  card.append(media, body);
  return card;
}

/**
 * Renders loading skeleton cards into a grid container.
 * @param {HTMLElement} container
 * @param {number} count
 * @param {'product' | 'category'} type
 */
export function renderSkeletonGrid(container, count = 4, type = 'product') {
  if (!container) return;
  container.replaceChildren();

  for (let i = 0; i < count; i += 1) {
    const card = document.createElement('div');
    card.className = type === 'category' ? 'category-card' : 'product-card';
    card.setAttribute('aria-hidden', 'true');

    const media = document.createElement('div');
    media.className = `${type}-card__media skeleton`;

    const body = document.createElement('div');
    body.className = `${type}-card__body`;
    body.style.minHeight = '64px';

    card.append(media, body);
    container.appendChild(card);
  }
}

/**
 * Renders a clean empty or error state box inside a container.
 * @param {HTMLElement} container
 * @param {{ title: string, message: string, actionLabel?: string, actionHref?: string }} opts
 */
export function renderStateBox(container, { title, message, actionLabel, actionHref }) {
  if (!container) return;
  container.replaceChildren();

  const box = document.createElement('div');
  box.className = 'state-box';

  const h = document.createElement('h3');
  h.className = 'state-box__title';
  h.textContent = title;

  const p = document.createElement('p');
  p.className = 'state-box__text';
  p.textContent = message;

  box.append(h, p);

  if (actionLabel && actionHref) {
    const btn = document.createElement('a');
    btn.className = 'btn btn--outline';
    btn.href = actionHref;
    btn.textContent = actionLabel;
    box.appendChild(btn);
  }

  container.appendChild(box);
}

