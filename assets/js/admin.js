import { TEEFOLK_CONFIG } from './config.js';
import { invalidateCatalogueCache } from './catalogue.js';
import { getOptimizedImageUrl } from './cloudinary.js';
import { fetchLikeSummary } from './likes.js?v=4';
import {
  getStoredSession,
  getValidSession,
  clearSession,
  signInAdmin,
  signOutAdmin,
  adminRestFetch,
} from './supabase-auth.js';

const state = {
  activeTab: 'dashboard',
  products: [],
  categories: [],
  coupons: [],
  variantAvailability: [],
  heroSlides: [],
  offer: null,
  feedback: [],
  likesMap: new Map(),
  growthStats: null,
};

function $(id) {
  return document.getElementById(id);
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

let toastTimer = null;
function showToast(message, isError = false) {
  const toast = $('adminToast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.toggle('admin-toast--error', Boolean(isError));
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.hidden = true;
  }, 3600);
}

function openModal(modalId) {
  const modal = $(modalId);
  if (modal) modal.hidden = false;
}

function closeModal(modalId) {
  const modal = $(modalId);
  if (modal) modal.hidden = true;
}

/* ---------- Cloudinary Unsigned Upload ---------- */

async function uploadImageToCloudinary(file) {
  const cfg = TEEFOLK_CONFIG.cloudinaryUpload || {};
  const cloudName = String(cfg.cloudName || '').trim();
  const uploadPreset = String(cfg.uploadPreset || '').trim();
  const folder = String(cfg.folder || 'teefolk').trim();

  if (!cloudName || !uploadPreset) {
    throw new Error(
      'Cloudinary upload is not configured. Set cloudinaryUpload.cloudName and cloudinaryUpload.uploadPreset in assets/js/config.js, or paste an image URL directly.'
    );
  }

  const formData = new FormData();
  formData.append('file', file);
  formData.append('upload_preset', uploadPreset);
  if (folder) formData.append('folder', folder);

  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`,
    { method: 'POST', body: formData }
  );

  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.secure_url) {
    throw new Error(payload?.error?.message || 'Cloudinary image upload failed.');
  }
  return payload.secure_url;
}

/* ---------- Data Loading ---------- */

async function loadAllAdminData() {
  const [categories, products, coupons, variantRows, heroSlides, offers, feedback, likesResult, growthRows] = await Promise.all([
    adminRestFetch('categories?select=*&order=sort_order.asc,category_name.asc'),
    adminRestFetch('products?select=*&order=sort_order.asc,created_at.desc'),
    adminRestFetch('coupons?select=*&order=created_at.desc').catch(() => []),
    adminRestFetch('variant_availability?select=*').catch(() => []),
    adminRestFetch('hero_slides?select=*&order=sort_order.asc,created_at.asc').catch(() => []),
    adminRestFetch('site_offers?select=*&order=updated_at.desc&limit=1').catch(() => []),
    adminRestFetch('customer_feedback?select=*&order=created_at.desc&limit=100').catch(() => []),
    fetchLikeSummary(true).catch(() => ({ ok: false, map: new Map() })),
    adminRestFetch('rpc/get_admin_growth_stats', { method: 'POST' }).catch(() => null),
  ]);

  state.categories = Array.isArray(categories) ? categories : [];
  state.products = Array.isArray(products) ? products : [];
  state.coupons = Array.isArray(coupons) ? coupons : [];
  state.variantAvailability = Array.isArray(variantRows) ? variantRows : [];
  state.heroSlides = Array.isArray(heroSlides) ? heroSlides : [];
  state.offer = Array.isArray(offers) && offers.length > 0 ? offers[0] : null;
  state.feedback = Array.isArray(feedback) ? feedback : [];
  state.likesMap = likesResult?.map instanceof Map ? likesResult.map : new Map();
  state.growthStats = Array.isArray(growthRows) && growthRows.length > 0 ? growthRows[0] : growthRows;

  renderAll();
}

/* ---------- Rendering ---------- */

function renderAll() {
  renderDashboard();
  renderCategorySelectOptions();
  renderProductsTable();
  renderCategoriesTable();
  renderUniversalVariants();
  renderCouponsTable();
  renderHeroAndOffer();
  renderFeedbackTable();
}

function getCategoryName(categoryId) {
  const match = state.categories.find((cat) => cat.category_id === categoryId);
  return match ? match.category_name : categoryId || '—';
}

function getProductLikesCount(productId) {
  return state.likesMap.get(productId)?.count || 0;
}

function parseQualityString(raw) {
  if (!raw || typeof raw !== 'string') return [];
  return raw
    .split(/[\n;|]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const colonIdx = part.indexOf(':');
      if (colonIdx === -1) return null;
      const label = part.slice(0, colonIdx).trim();
      const priceChunk = part.slice(colonIdx + 1).trim();
      const slashParts = priceChunk.split('/').map((s) => s.replace(/[^\d.]/g, '').trim());
      return {
        label,
        actualPrice: slashParts.length > 1 ? slashParts[0] : '',
        offerPrice: slashParts.length > 1 ? slashParts[1] : slashParts[0] || '',
      };
    })
    .filter(Boolean);
}

function getProductPriceLabel(product) {
  const tiers = parseQualityString(product.quality_prices);
  if (!tiers.length) return '—';
  const prices = tiers.map((t) => Number(t.offerPrice || t.actualPrice || 0)).filter((n) => n > 0);
  if (!prices.length) return '—';
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  return min === max ? `₹${min}` : `₹${min} – ₹${max}`;
}

function renderDashboard() {
  const total = state.products.length;
  const active = state.products.filter((p) => p.active !== false).length;
  const inactive = total - active;

  let fallbackTotalLikes = 0;
  state.likesMap.forEach((v) => {
    fallbackTotalLikes += Number(v?.count || 0);
  });

  const stats = state.growthStats;
  $('kpiVisitorsToday').textContent = stats && stats.visitors_today != null ? String(stats.visitors_today) : '—';
  $('kpiTotalVisitors').textContent = stats && stats.total_visitors != null ? String(stats.total_visitors) : '—';
  $('kpiLikesToday').textContent = stats && stats.likes_today != null ? String(stats.likes_today) : '—';
  $('kpiTotalLikes').textContent = stats && stats.total_likes != null ? String(stats.total_likes) : String(fallbackTotalLikes);

  $('kpiTotalProducts').textContent = String(total);
  $('kpiActiveProducts').textContent = String(active);
  $('kpiInactiveProducts').textContent = String(inactive);
  $('kpiTotalCategories').textContent = String(state.categories.length);

  const mostLiked = [...state.products]
    .sort((a, b) => getProductLikesCount(b.product_id) - getProductLikesCount(a.product_id))
    .slice(0, 5);

  const recent = [...state.products]
    .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))
    .slice(0, 5);

  $('dashMostLiked').innerHTML = mostLiked.length
    ? mostLiked
      .map((p) => {
        const thumb = getOptimizedImageUrl(p.image_1, 120, '');
        const count = getProductLikesCount(p.product_id);
        return `
            <div class="mini-row">
              <div class="mini-row__left">
                ${thumb ? `<img class="mini-row__thumb" src="${escapeHtml(thumb)}" alt="" />` : '<div class="mini-row__thumb"></div>'}
                <div>
                  <div style="font-weight:500;">${escapeHtml(p.product_name)}</div>
                  <div class="admin-topbar__sub">${escapeHtml(getCategoryName(p.category_id))}</div>
                </div>
              </div>
              <span class="status-pill status-pill--active">${count} likes</span>
            </div>
          `;
      })
      .join('')
    : '<p class="admin-topbar__sub">No products yet.</p>';

  $('dashRecentProducts').innerHTML = recent.length
    ? recent
      .map((p) => {
        const thumb = getOptimizedImageUrl(p.image_1, 120, '');
        const statusClass = p.active !== false ? 'status-pill--active' : 'status-pill--inactive';
        return `
            <div class="mini-row">
              <div class="mini-row__left">
                ${thumb ? `<img class="mini-row__thumb" src="${escapeHtml(thumb)}" alt="" />` : '<div class="mini-row__thumb"></div>'}
                <div>
                  <div style="font-weight:500;">${escapeHtml(p.product_name)}</div>
                  <div class="admin-topbar__sub">${escapeHtml(getProductPriceLabel(p))}</div>
                </div>
              </div>
              <span class="status-pill ${statusClass}">${p.active !== false ? 'Active' : 'Inactive'}</span>
            </div>
          `;
      })
      .join('')
    : '<p class="admin-topbar__sub">No products added yet.</p>';
}

function renderCategorySelectOptions() {
  const filterSelect = $('productCategoryFilter');
  const modalSelect = $('prodCategory');
  const currentFilter = filterSelect.value || 'all';

  filterSelect.innerHTML =
    '<option value="all">All Categories</option>' +
    state.categories
      .map((cat) => `<option value="${escapeHtml(cat.category_id)}">${escapeHtml(cat.category_name)}</option>`)
      .join('');
  filterSelect.value = currentFilter;

  modalSelect.innerHTML = state.categories.length
    ? state.categories
      .map((cat) => `<option value="${escapeHtml(cat.category_id)}">${escapeHtml(cat.category_name)}</option>`)
      .join('')
    : '<option value="">Create a category first</option>';
}

function renderProductsTable() {
  const query = ($('productSearchInput').value || '').trim().toLowerCase();
  const catFilter = $('productCategoryFilter').value || 'all';
  const statusFilter = $('productStatusFilter').value || 'all';

  const filtered = state.products.filter((p) => {
    if (catFilter !== 'all' && p.category_id !== catFilter) return false;
    if (statusFilter === 'active' && p.active === false) return false;
    if (statusFilter === 'inactive' && p.active !== false) return false;
    if (query) {
      const hay = `${p.product_id} ${p.product_name} ${p.description || ''}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  $('productCountMeta').textContent = `Showing ${filtered.length} of ${state.products.length} products`;

  const tbody = $('productsTableBody');
  if (!filtered.length) {
    tbody.innerHTML =
      '<tr><td colspan="8" style="text-align:center; padding:28px; color:var(--text-muted);">No matching products found.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered
    .map((p) => {
      const thumb = getOptimizedImageUrl(p.image_1, 120, '');
      const isActive = p.active !== false;
      const inStock = p.in_stock !== false;
      const sortOrder = p.sort_order ?? 100;
      return `
        <tr>
          <td>
            <div style="display:flex; align-items:center; gap:10px;">
              ${thumb ? `<img class="admin-table__thumb" src="${escapeHtml(thumb)}" alt="" />` : '<div class="admin-table__thumb"></div>'}
              <div>
                <div style="font-weight:500;">${escapeHtml(p.product_name)}</div>
                <div class="admin-topbar__sub">${escapeHtml(p.product_id)}</div>
              </div>
            </div>
          </td>
          <td>${escapeHtml(getCategoryName(p.category_id))}</td>
          <td>${escapeHtml(String(sortOrder))}</td>
          <td>${escapeHtml(getProductPriceLabel(p))}</td>
          <td>
            <span class="status-pill ${inStock ? 'status-pill--active' : 'status-pill--inactive'}">
              ${inStock ? 'In Stock' : 'Out of Stock'}
            </span>
          </td>
          <td>
            <span class="status-pill ${isActive ? 'status-pill--active' : 'status-pill--inactive'}">
              ${isActive ? 'Active' : 'Inactive'}
            </span>
          </td>
          <td>${getProductLikesCount(p.product_id)}</td>
          <td>
            <div class="row-actions" style="justify-content:flex-end;">
              <button type="button" class="btn btn--ghost btn--sm" data-action="edit-product" data-id="${escapeHtml(p.product_id)}">Edit</button>
              <button type="button" class="btn btn--ghost btn--sm" data-action="toggle-product" data-id="${escapeHtml(p.product_id)}">
                ${isActive ? 'Deactivate' : 'Activate'}
              </button>
              <button type="button" class="btn btn--ghost btn--sm" data-action="delete-product" data-id="${escapeHtml(p.product_id)}">Delete</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');
}

function renderCategoriesTable() {
  const tbody = $('categoriesTableBody');
  if (!state.categories.length) {
    tbody.innerHTML =
      '<tr><td colspan="6" style="text-align:center; padding:28px; color:var(--text-muted);">No categories yet.</td></tr>';
    return;
  }

  tbody.innerHTML = state.categories
    .map((cat) => {
      const count = state.products.filter((p) => p.category_id === cat.category_id).length;
      const thumb = getOptimizedImageUrl(cat.image_url, 120, '');
      const isActive = cat.active !== false;
      return `
        <tr>
          <td>
            <div style="display:flex; align-items:center; gap:10px;">
              ${thumb ? `<img class="admin-table__thumb" src="${escapeHtml(thumb)}" alt="" />` : '<div class="admin-table__thumb"></div>'}
              <div>
                <div style="font-weight:500;">${escapeHtml(cat.category_name)}</div>
                <div class="admin-topbar__sub">${escapeHtml(cat.category_id)}</div>
              </div>
            </div>
          </td>
          <td>${escapeHtml(cat.slug || '—')}</td>
          <td>${Number(cat.sort_order || 0)}</td>
          <td>${count}</td>
          <td>
            <span class="status-pill ${isActive ? 'status-pill--active' : 'status-pill--inactive'}">
              ${isActive ? 'Active' : 'Inactive'}
            </span>
          </td>
          <td>
            <div class="row-actions" style="justify-content:flex-end;">
              <button type="button" class="btn btn--ghost btn--sm" data-action="edit-category" data-id="${escapeHtml(cat.category_id)}">Edit</button>
              <button type="button" class="btn btn--ghost btn--sm" data-action="toggle-category" data-id="${escapeHtml(cat.category_id)}">
                ${isActive ? 'Deactivate' : 'Activate'}
              </button>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');
}

function renderUniversalVariants() {
  const colorsEl = $('universalColorsList');
  const sizesEl = $('universalSizesList');
  if (!colorsEl || !sizesEl) return;

  const statusMap = new Map();
  state.variantAvailability.forEach((row) => {
    if (!row?.variant_type || !row?.variant_value) return;
    statusMap.set(`${row.variant_type}:${String(row.variant_value).trim().toLowerCase()}`, row.in_stock !== false);
  });

  const collectCounts = (type) => {
    const map = new Map();
    state.products.forEach((p) => {
      const raw = type === 'color' ? p.colors : p.sizes;
      String(raw || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .forEach((val) => {
          const key = val.toLowerCase();
          const existing = map.get(key);
          if (existing) existing.count += 1;
          else map.set(key, { label: val, count: 1 });
        });
    });
    state.variantAvailability
      .filter((r) => r.variant_type === type && r.variant_value)
      .forEach((r) => {
        const key = String(r.variant_value).trim().toLowerCase();
        if (!map.has(key)) map.set(key, { label: String(r.variant_value).trim(), count: 0 });
      });
    return Array.from(map.entries()).map(([key, info]) => ({
      key,
      label: info.label,
      count: info.count,
      inStock: statusMap.has(`${type}:${key}`) ? statusMap.get(`${type}:${key}`) : true,
    }));
  };

  const renderList = (el, type, items, emptyText) => {
    if (!items.length) {
      el.innerHTML = `<p class="admin-topbar__sub">${emptyText}</p>`;
      return;
    }
    el.innerHTML = items
      .map(
        (item) => `
        <div class="mini-row">
          <div>
            <div style="font-weight:500;">${escapeHtml(item.label)}</div>
            <div class="admin-topbar__sub">Used in ${item.count} product${item.count === 1 ? '' : 's'}</div>
          </div>
          <div style="display:flex; align-items:center; gap:8px;">
            <span class="status-pill ${item.inStock ? 'status-pill--active' : 'status-pill--inactive'}">
              ${item.inStock ? 'In Stock' : 'Out of Stock'}
            </span>
            <button
              type="button"
              class="btn btn--ghost btn--sm"
              data-action="toggle-variant"
              data-variant-type="${type}"
              data-variant-value="${escapeHtml(item.label)}"
              data-next-stock="${item.inStock ? 'false' : 'true'}"
            >
              ${item.inStock ? 'Mark Out of Stock' : 'Mark In Stock'}
            </button>
          </div>
        </div>
      `
      )
      .join('');
  };

  renderList(colorsEl, 'color', collectCounts('color'), 'No colors found in products yet.');
  renderList(sizesEl, 'size', collectCounts('size'), 'No sizes found in products yet.');
}

function renderCouponsTable() {
  const tbody = $('couponsTableBody');
  if (!tbody) return;
  if (!state.coupons.length) {
    tbody.innerHTML =
      '<tr><td colspan="5" style="text-align:center; padding:28px; color:var(--text-muted);">No coupons created yet.</td></tr>';
    return;
  }

  tbody.innerHTML = state.coupons
    .map((c) => {
      const isActive = c.active !== false;
      const targetLabel = !c.target_quality || c.target_quality === 'ALL' ? 'All Qualities' : c.target_quality;
      const ruleText =
        c.pricing_mode === 'flat_discount'
          ? `Flat ₹${Number(c.amount || 0)} Off`
          : `Final Price: ₹${Number(c.amount || 0)}`;
      return `
        <tr>
          <td style="font-family:var(--font-mono); font-weight:600;">${escapeHtml(c.code)}</td>
          <td>${escapeHtml(targetLabel)}</td>
          <td>${escapeHtml(ruleText)}</td>
          <td>
            <span class="status-pill ${isActive ? 'status-pill--active' : 'status-pill--inactive'}">
              ${isActive ? 'Active' : 'Inactive'}
            </span>
          </td>
          <td>
            <div class="row-actions" style="justify-content:flex-end;">
              <button type="button" class="btn btn--ghost btn--sm" data-action="edit-coupon" data-id="${escapeHtml(c.id)}">Edit</button>
              <button type="button" class="btn btn--ghost btn--sm" data-action="toggle-coupon" data-id="${escapeHtml(c.id)}">
                ${isActive ? 'Deactivate' : 'Activate'}
              </button>
              <button type="button" class="btn btn--ghost btn--sm" data-action="delete-coupon" data-id="${escapeHtml(c.id)}">Delete</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');
}

function renderHeroAndOffer() {
  if (state.offer) {
    $('offerTitle').value = state.offer.title || '';
    $('offerMessage').value = state.offer.message || '';
    $('offerActive').checked = state.offer.active !== false;
  }

  const tbody = $('heroSlidesTableBody');
  if (!state.heroSlides.length) {
    tbody.innerHTML =
      '<tr><td colspan="5" style="text-align:center; padding:24px; color:var(--text-muted);">No hero slides configured.</td></tr>';
    return;
  }

  tbody.innerHTML = state.heroSlides
    .map((slide) => {
      const thumb = getOptimizedImageUrl(slide.image_url, 160, '');
      const isActive = slide.active !== false;
      return `
        <tr>
          <td>
            <div style="display:flex; align-items:center; gap:10px;">
              ${thumb ? `<img class="admin-table__thumb" src="${escapeHtml(thumb)}" alt="" />` : '<div class="admin-table__thumb"></div>'}
              <div style="font-weight:500;">${escapeHtml(slide.heading || slide.tag || 'Slide')}</div>
            </div>
          </td>
          <td>${escapeHtml(slide.description || '—')}</td>
          <td>${Number(slide.sort_order || 0)}</td>
          <td>
            <span class="status-pill ${isActive ? 'status-pill--active' : 'status-pill--inactive'}">
              ${isActive ? 'Active' : 'Inactive'}
            </span>
          </td>
          <td>
            <div class="row-actions" style="justify-content:flex-end;">
              <button type="button" class="btn btn--ghost btn--sm" data-action="edit-hero" data-id="${escapeHtml(slide.id)}">Edit</button>
              <button type="button" class="btn btn--ghost btn--sm" data-action="delete-hero" data-id="${escapeHtml(slide.id)}">Delete</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');
}

function renderFeedbackTable() {
  const tbody = $('feedbackTableBody');
  if (!state.feedback.length) {
    tbody.innerHTML =
      '<tr><td colspan="5" style="text-align:center; padding:28px; color:var(--text-muted);">No customer feedback submissions yet.</td></tr>';
    return;
  }

  tbody.innerHTML = state.feedback
    .map((item) => {
      const dateStr = item.created_at ? new Date(item.created_at).toLocaleDateString() : '—';
      return `
        <tr>
          <td>
            <div style="font-weight:500;">${escapeHtml(item.category || 'General')}</div>
            <div class="admin-topbar__sub">${escapeHtml(item.whatsapp_number || 'No WhatsApp')}</div>
          </td>
          <td style="max-width:340px;">${escapeHtml(item.feedback || '')}</td>
          <td>
            ${item.image_url
          ? `<a href="${escapeHtml(item.image_url)}" target="_blank" rel="noopener" class="btn btn--ghost btn--sm">View Image ↗</a>`
          : '—'
        }
          </td>
          <td>${escapeHtml(dateStr)}</td>
          <td>
            <div class="row-actions" style="justify-content:flex-end;">
              <button type="button" class="btn btn--ghost btn--sm" data-action="delete-feedback" data-id="${escapeHtml(item.id)}">Delete</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');
}

/* ---------- Product Modal Helpers (Quality Rows & Multi-Image Slots) ---------- */

function addQualityRow(row = { label: '', actualPrice: '', offerPrice: '' }) {
  const container = $('qualityRowsContainer');
  const div = document.createElement('div');
  div.className = 'quality-row';
  div.innerHTML = `
    <input type="text" class="admin-input js-q-label" placeholder="Quality (e.g. 240 GSM Oversized)" value="${escapeHtml(row.label)}" />
    <input type="number" class="admin-input js-q-actual" placeholder="Actual ₹" min="0" step="1" value="${escapeHtml(row.actualPrice)}" />
    <input type="number" class="admin-input js-q-offer" placeholder="Offer ₹" min="0" step="1" value="${escapeHtml(row.offerPrice)}" />
    <button type="button" class="btn btn--ghost btn--sm js-remove-row">✕</button>
  `;
  div.querySelector('.js-remove-row').addEventListener('click', () => div.remove());
  container.appendChild(div);
}

function serializeQualityRows() {
  const rows = Array.from($('qualityRowsContainer').querySelectorAll('.quality-row'));
  return rows
    .map((row) => {
      const label = row.querySelector('.js-q-label').value.trim();
      const actual = row.querySelector('.js-q-actual').value.trim();
      const offer = row.querySelector('.js-q-offer').value.trim();
      if (!label || !offer) return '';
      return actual ? `${label}:${actual}/${offer}` : `${label}:${offer}`;
    })
    .filter(Boolean)
    .join('; ');
}

function addImageSlot(url = '', indexLabel = '') {
  const container = $('imageSlotsContainer');
  const slot = document.createElement('div');
  slot.className = 'image-slot';
  const previewSrc = url ? getOptimizedImageUrl(url, 320, url) : '';
  slot.innerHTML = `
    <img class="image-slot__preview js-img-preview" src="${escapeHtml(previewSrc)}" alt="${escapeHtml(indexLabel)}" style="${previewSrc ? '' : 'display:none;'}" />
    <input type="url" class="admin-input js-img-url" placeholder="https://res.cloudinary.com/..." value="${escapeHtml(url)}" />
    <div class="image-slot__actions">
      <label class="btn btn--ghost btn--sm" style="cursor:pointer;">
        Upload
        <input type="file" accept="image/*" class="js-img-file" hidden />
      </label>
      <button type="button" class="btn btn--ghost btn--sm js-remove-img">Remove</button>
    </div>
  `;

  const urlInput = slot.querySelector('.js-img-url');
  const preview = slot.querySelector('.js-img-preview');
  const fileInput = slot.querySelector('.js-img-file');

  urlInput.addEventListener('input', () => {
    const val = urlInput.value.trim();
    if (val) {
      preview.src = getOptimizedImageUrl(val, 320, val);
      preview.style.display = 'block';
    } else {
      preview.style.display = 'none';
    }
  });

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      showToast('Uploading image to Cloudinary...');
      const uploadedUrl = await uploadImageToCloudinary(file);
      urlInput.value = uploadedUrl;
      preview.src = getOptimizedImageUrl(uploadedUrl, 320, uploadedUrl);
      preview.style.display = 'block';
      showToast('Image uploaded successfully.');
    } catch (err) {
      showToast(err.message || 'Image upload failed.', true);
    } finally {
      fileInput.value = '';
    }
  });

  slot.querySelector('.js-remove-img').addEventListener('click', () => {
    if ($('imageSlotsContainer').children.length > 1) {
      slot.remove();
    } else {
      urlInput.value = '';
      preview.style.display = 'none';
    }
  });

  container.appendChild(slot);
}

function collectImageSlots() {
  const urls = Array.from($('imageSlotsContainer').querySelectorAll('.js-img-url'))
    .map((input) => input.value.trim())
    .filter(Boolean);
  return {
    image_1: urls[0] || '',
    image_2: urls[1] || '',
    extra_images: urls.slice(2),
  };
}

function openProductModal(product = null) {
  $('productForm').reset();
  $('qualityRowsContainer').innerHTML = '';
  $('imageSlotsContainer').innerHTML = '';

  if (product) {
    $('productModalTitle').textContent = `Edit Product — ${product.product_name}`;
    $('prodEditingId').value = product.product_id;
    $('prodId').value = product.product_id;
    $('prodId').disabled = true;
    $('prodName').value = product.product_name || '';
    $('prodCategory').value = product.category_id || '';
    $('prodSortOrder').value = product.sort_order ?? 100;
    $('prodDescription').value = product.description || '';
    $('prodColors').value = product.colors || '';
    $('prodSizes').value = product.sizes || '';
    $('prodActive').checked = product.active !== false;
    $('prodInStock').checked = product.in_stock !== false;

    const parsedQualities = parseQualityString(product.quality_prices);
    if (parsedQualities.length) {
      parsedQualities.forEach((q) => addQualityRow(q));
    } else {
      addQualityRow();
    }

    const allImages = [
      product.image_1,
      product.image_2,
      ...(Array.isArray(product.extra_images) ? product.extra_images : []),
    ].filter(Boolean);
    if (allImages.length) {
      allImages.forEach((url, idx) => addImageSlot(url, `Image ${idx + 1}`));
    } else {
      addImageSlot('', 'Primary Image');
      addImageSlot('', 'Secondary Image');
    }
  } else {
    $('productModalTitle').textContent = 'Add Product';
    $('prodEditingId').value = '';
    $('prodId').disabled = false;
    $('prodId').value = getNextProductId();
    $('prodSortOrder').value = 100;
    $('prodActive').checked = true;
    $('prodInStock').checked = true;
    addQualityRow({ label: '240 GSM Oversized', actualPrice: '599', offerPrice: '399' });
    addQualityRow({ label: '180 GSM Regular Fit', actualPrice: '499', offerPrice: '299' });
    addImageSlot('', 'Primary Image');
    addImageSlot('', 'Secondary Image');
  }

  openModal('productModal');
}

function getNextProductId() {
  let maxNum = 0;
  let padWidth = 3;
  state.products.forEach((p) => {
    const match = String(p.product_id || '').trim().match(/^tf(\d+)$/i);
    if (match) {
      const num = Number(match[1]);
      if (Number.isFinite(num) && num >= maxNum) {
        maxNum = num;
        padWidth = Math.max(3, match[1].length);
      }
    }
  });
  return `TF${String(maxNum + 1).padStart(padWidth, '0')}`;
}

function openCategoryModal(category = null) {
  $('categoryForm').reset();
  const preview = $('catCoverPreview');
  if (category) {
    $('categoryModalTitle').textContent = `Edit Category — ${category.category_name}`;
    $('catEditingId').value = category.category_id;
    $('catId').value = category.category_id;
    $('catId').disabled = true;
    $('catName').value = category.category_name || '';
    $('catSlug').value = category.slug || '';
    $('catDescription').value = category.description || '';
    $('catCoverImage').value = category.image_url || '';
    $('catDisplayOrder').value = category.sort_order ?? 10;
    $('catActive').checked = category.active !== false;
    if (category.image_url) {
      preview.src = getOptimizedImageUrl(category.image_url, 320, category.image_url);
      preview.style.display = 'block';
    } else {
      preview.style.display = 'none';
    }
  } else {
    $('categoryModalTitle').textContent = 'Add Category';
    $('catEditingId').value = '';
    $('catId').disabled = false;
    $('catDisplayOrder').value = state.categories.length + 1;
    $('catActive').checked = true;
    preview.style.display = 'none';
  }
  openModal('categoryModal');
}

function getUniqueProductQualities() {
  const seen = new Set();
  const labels = [];
  state.products.forEach((p) => {
    parseQualityString(p.quality_prices).forEach((q) => {
      const key = q.label.toLowerCase();
      if (q.label && !seen.has(key)) {
        seen.add(key);
        labels.push(q.label);
      }
    });
  });
  return labels;
}

function openCouponModal(coupon = null) {
  $('couponForm').reset();

  const qualitySelect = $('couponQuality');
  const qualities = getUniqueProductQualities();
  const currentQuality = coupon?.target_quality || 'ALL';
  if (currentQuality !== 'ALL' && !qualities.some((q) => q.toLowerCase() === currentQuality.toLowerCase())) {
    qualities.push(currentQuality);
  }
  qualitySelect.innerHTML =
    '<option value="ALL">All Qualities</option>' +
    qualities.map((q) => `<option value="${escapeHtml(q)}">${escapeHtml(q)}</option>`).join('');

  if (coupon) {
    $('couponModalTitle').textContent = `Edit Coupon — ${coupon.code}`;
    $('couponEditingId').value = coupon.id;
    $('couponCode').value = coupon.code || '';
    qualitySelect.value = currentQuality;
    $('couponMode').value = coupon.pricing_mode || 'fixed_price';
    $('couponAmount').value = coupon.amount ?? '';
    $('couponActive').checked = coupon.active !== false;
  } else {
    $('couponModalTitle').textContent = 'Add Coupon';
    $('couponEditingId').value = '';
    qualitySelect.value = 'ALL';
    $('couponMode').value = 'fixed_price';
    $('couponActive').checked = true;
  }
  openModal('couponModal');
}

function openHeroModal(slide = null) {
  $('heroForm').reset();
  if (slide) {
    $('heroModalTitle').textContent = 'Edit Hero Slide';
    $('heroEditingId').value = slide.id;
    $('heroHeading').value = slide.heading || '';
    $('heroTag').value = slide.tag || '';
    $('heroDescription').value = slide.description || '';
    $('heroImageUrl').value = slide.image_url || '';
    $('heroButtonText').value = slide.button_text || '';
    $('heroButtonLink').value = slide.button_link || '';
    $('heroDisplayOrder').value = slide.sort_order ?? 1;
    $('heroActive').checked = slide.active !== false;
  } else {
    $('heroModalTitle').textContent = 'Add Hero Slide';
    $('heroEditingId').value = '';
    $('heroDisplayOrder').value = state.heroSlides.length + 1;
    $('heroActive').checked = true;
  }
  openModal('heroModal');
}

/* ---------- Tab Switching ---------- */

const TAB_META = {
  dashboard: {
    title: 'Dashboard',
    sub: 'Overview of your live TEEFOLK catalogue.',
    actionLabel: '+ Add Product',
  },
  products: {
    title: 'Products',
    sub: 'Create, edit, price, and organize products.',
    actionLabel: '+ Add Product',
  },
  categories: {
    title: 'Categories',
    sub: 'Manage storefront collections and visibility.',
    actionLabel: '+ Add Category',
  },
  variants: {
    title: 'Colors & Sizes',
    sub: 'Toggle color and size stock across every product on the website.',
    actionLabel: 'Refresh Data',
  },
  coupons: {
    title: 'Coupons',
    sub: 'Create promo codes and set coupon prices.',
    actionLabel: '+ Add Coupon',
  },
  hero: {
    title: 'Hero & Offer',
    sub: 'Update homepage hero slides and announcement banner.',
    actionLabel: '+ Add Hero Slide',
  },
  feedback: {
    title: 'Customer Feedback',
    sub: 'Review design requests submitted by visitors.',
    actionLabel: 'Refresh Data',
  },
};

function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll('.admin-nav__btn').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.tab === tabName);
  });
  document.querySelectorAll('.admin-tab-panel').forEach((panel) => {
    panel.hidden = panel.id !== `tab-${tabName}`;
  });
  const meta = TAB_META[tabName] || TAB_META.dashboard;
  $('adminViewTitle').textContent = meta.title;
  $('adminViewSub').textContent = meta.sub;
  $('adminPrimaryActionBtn').textContent = meta.actionLabel;
}

/* ---------- Event Wiring ---------- */

function wireEvents() {
  $('adminLoginForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const errorEl = $('loginError');
    const submitBtn = $('loginSubmitBtn');
    errorEl.hidden = true;
    submitBtn.disabled = true;
    submitBtn.textContent = 'Signing in...';

    try {
      const session = await signInAdmin(
        $('loginEmail').value.trim(),
        $('loginPassword').value
      );
      $('adminUserEmail').textContent = session.user?.email || '';
      $('adminAuthScreen').hidden = true;
      $('adminShell').hidden = false;
      await loadAllAdminData();
      showToast('Signed in to TEEFOLK Admin.');
    } catch (err) {
      errorEl.textContent = err.message || 'Sign in failed.';
      errorEl.hidden = false;
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Sign In to Admin';
    }
  });

  $('adminSignOutBtn').addEventListener('click', async () => {
    await signOutAdmin();
    $('adminShell').hidden = true;
    $('adminAuthScreen').hidden = false;
    showToast('Signed out.');
  });

  document.querySelectorAll('.admin-nav__btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  $('adminRefreshBtn').addEventListener('click', async () => {
    try {
      await loadAllAdminData();
      showToast('Catalogue synced with Supabase.');
    } catch (err) {
      showToast(err.message || 'Refresh failed.', true);
    }
  });

  $('adminPrimaryActionBtn').addEventListener('click', () => {
    if (state.activeTab === 'categories') openCategoryModal();
    else if (state.activeTab === 'coupons') openCouponModal();
    else if (state.activeTab === 'hero') openHeroModal();
    else if (state.activeTab === 'feedback' || state.activeTab === 'variants') loadAllAdminData();
    else openProductModal();
  });

  $('addHeroSlideBtn').addEventListener('click', () => openHeroModal());
  $('addQualityRowBtn').addEventListener('click', () => addQualityRow());
  $('addImageSlotBtn').addEventListener('click', () => addImageSlot('', 'Additional Image'));

  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
  });

  $('catName').addEventListener('input', () => {
    if (!$('catEditingId').value && !$('catId').dataset.touched) {
      $('catId').value = slugify($('catName').value);
    }
    if (!$('catEditingId').value && !$('catSlug').dataset.touched) {
      $('catSlug').value = slugify($('catName').value);
    }
  });
  $('catId').addEventListener('input', () => {
    $('catId').dataset.touched = '1';
  });
  $('catSlug').addEventListener('input', () => {
    $('catSlug').dataset.touched = '1';
  });

  $('catCoverUploadInput').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      showToast('Uploading category cover...');
      const url = await uploadImageToCloudinary(file);
      $('catCoverImage').value = url;
      $('catCoverPreview').src = getOptimizedImageUrl(url, 320, url);
      $('catCoverPreview').style.display = 'block';
      showToast('Category cover uploaded.');
    } catch (err) {
      showToast(err.message || 'Upload failed.', true);
    } finally {
      e.target.value = '';
    }
  });

  $('heroUploadInput').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      showToast('Uploading hero image...');
      const url = await uploadImageToCloudinary(file);
      $('heroImageUrl').value = url;
      showToast('Hero image uploaded.');
    } catch (err) {
      showToast(err.message || 'Upload failed.', true);
    } finally {
      e.target.value = '';
    }
  });

  ['productSearchInput', 'productCategoryFilter', 'productStatusFilter'].forEach((id) => {
    $(id).addEventListener('input', renderProductsTable);
    $(id).addEventListener('change', renderProductsTable);
  });

  /* Product Form Submit */
  $('productForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const editingId = $('prodEditingId').value.trim();
    const rawId = String($('prodId').value || '')
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '');
    const id = editingId || rawId;
    if (!id) {
      showToast('Product ID is required.', true);
      return;
    }

    const images = collectImageSlots();
    const payload = {
      product_id: id,
      product_name: $('prodName').value.trim(),
      category_id: $('prodCategory').value,
      sort_order: Number($('prodSortOrder').value ?? 100),
      description: $('prodDescription').value.trim(),
      quality_prices: serializeQualityRows(),
      colors: $('prodColors').value.trim(),
      sizes: $('prodSizes').value.trim(),
      active: $('prodActive').checked,
      in_stock: $('prodInStock').checked,
      image_1: images.image_1,
      image_2: images.image_2,
      extra_images: images.extra_images,
      updated_at: new Date().toISOString(),
    };

    try {
      if (editingId) {
        await adminRestFetch(`products?product_id=eq.${encodeURIComponent(editingId)}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await adminRestFetch('products', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      invalidateCatalogueCache();
      closeModal('productModal');
      await loadAllAdminData();
      showToast(editingId ? 'Product updated.' : 'Product created.');
    } catch (err) {
      showToast(err.message || 'Failed to save product.', true);
    }
  });

  /* Category Form Submit */
  $('categoryForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const editingId = $('catEditingId').value.trim();
    const id = editingId || slugify($('catId').value);
    const slug = slugify($('catSlug').value) || id;
    if (!id) {
      showToast('Category ID is required.', true);
      return;
    }

    const payload = {
      category_id: id,
      category_name: $('catName').value.trim(),
      slug,
      description: $('catDescription').value.trim(),
      image_url: $('catCoverImage').value.trim(),
      sort_order: Number($('catDisplayOrder').value || 10),
      active: $('catActive').checked,
      updated_at: new Date().toISOString(),
    };

    try {
      if (editingId) {
        await adminRestFetch(`categories?category_id=eq.${encodeURIComponent(editingId)}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await adminRestFetch('categories', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      invalidateCatalogueCache();
      closeModal('categoryModal');
      await loadAllAdminData();
      showToast(editingId ? 'Category updated.' : 'Category created.');
    } catch (err) {
      showToast(err.message || 'Failed to save category.', true);
    }
  });

  /* Coupon Form Submit */
  $('couponForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const editingId = $('couponEditingId').value.trim();
    const code = $('couponCode').value.trim().toUpperCase().replace(/\s+/g, '');
    const amount = Number($('couponAmount').value || 0);
    if (!code || amount <= 0) {
      showToast('Valid coupon code and amount are required.', true);
      return;
    }

    const payload = {
      code,
      target_quality: $('couponQuality').value || 'ALL',
      pricing_mode: $('couponMode').value === 'flat_discount' ? 'flat_discount' : 'fixed_price',
      amount: Math.round(amount),
      active: $('couponActive').checked,
    };

    try {
      if (editingId) {
        await adminRestFetch(`coupons?id=eq.${encodeURIComponent(editingId)}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await adminRestFetch('coupons', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      invalidateCatalogueCache();
      closeModal('couponModal');
      await loadAllAdminData();
      showToast(editingId ? 'Coupon updated.' : 'Coupon created.');
    } catch (err) {
      showToast(err.message || 'Failed to save coupon.', true);
    }
  });

  /* Offer Form Submit */
  $('offerForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const payload = {
      title: $('offerTitle').value.trim() || 'Launching Offer',
      message: $('offerMessage').value.trim(),
      active: $('offerActive').checked,
      updated_at: new Date().toISOString(),
    };

    try {
      if (state.offer?.id) {
        await adminRestFetch(`site_offers?id=eq.${encodeURIComponent(state.offer.id)}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await adminRestFetch('site_offers', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      invalidateCatalogueCache();
      await loadAllAdminData();
      showToast('Announcement offer saved.');
    } catch (err) {
      showToast(err.message || 'Failed to save offer.', true);
    }
  });

  /* Hero Slide Form Submit */
  $('heroForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const editingId = $('heroEditingId').value.trim();
    const payload = {
      heading: $('heroHeading').value.trim(),
      tag: $('heroTag').value.trim(),
      description: $('heroDescription').value.trim(),
      image_url: $('heroImageUrl').value.trim(),
      button_text: $('heroButtonText').value.trim(),
      button_link: $('heroButtonLink').value.trim(),
      sort_order: Number($('heroDisplayOrder').value || 1),
      active: $('heroActive').checked,
    };

    try {
      if (editingId) {
        await adminRestFetch(`hero_slides?id=eq.${encodeURIComponent(editingId)}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await adminRestFetch('hero_slides', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      invalidateCatalogueCache();
      closeModal('heroModal');
      await loadAllAdminData();
      showToast(editingId ? 'Hero slide updated.' : 'Hero slide added.');
    } catch (err) {
      showToast(err.message || 'Failed to save hero slide.', true);
    }
  });

  /* Delegated Table Actions */
  document.addEventListener('click', async (event) => {
    const btn = event.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    const id = btn.dataset.id;

    try {
      if (action === 'edit-product') {
        const product = state.products.find((p) => p.product_id === id);
        if (product) openProductModal(product);
      } else if (action === 'toggle-product') {
        const product = state.products.find((p) => p.product_id === id);
        if (!product) return;
        await adminRestFetch(`products?product_id=eq.${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ active: product.active === false, updated_at: new Date().toISOString() }),
        });
        invalidateCatalogueCache();
        await loadAllAdminData();
        showToast('Product visibility updated.');
      } else if (action === 'delete-product') {
        if (!window.confirm(`Delete product "${id}" permanently?`)) return;
        await adminRestFetch(`products?product_id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' });
        invalidateCatalogueCache();
        await loadAllAdminData();
        showToast('Product deleted.');
      } else if (action === 'edit-category') {
        const cat = state.categories.find((c) => c.category_id === id);
        if (cat) openCategoryModal(cat);
      } else if (action === 'toggle-category') {
        const cat = state.categories.find((c) => c.category_id === id);
        if (!cat) return;
        await adminRestFetch(`categories?category_id=eq.${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ active: cat.active === false, updated_at: new Date().toISOString() }),
        });
        invalidateCatalogueCache();
        await loadAllAdminData();
        showToast('Category visibility updated.');
      } else if (action === 'toggle-variant') {
        const vType = btn.dataset.variantType;
        const vVal = btn.dataset.variantValue;
        const nextStock = btn.dataset.nextStock === 'true';
        await adminRestFetch('variant_availability?on_conflict=variant_type,variant_value', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates' },
          body: JSON.stringify({
            variant_type: vType,
            variant_value: vVal,
            in_stock: nextStock,
            updated_at: new Date().toISOString(),
          }),
        });
        invalidateCatalogueCache();
        await loadAllAdminData();
        showToast(`${vVal} marked ${nextStock ? 'In Stock' : 'Out of Stock'} across all products.`);
      } else if (action === 'edit-coupon') {
        const coupon = state.coupons.find((c) => String(c.id) === String(id));
        if (coupon) openCouponModal(coupon);
      } else if (action === 'toggle-coupon') {
        const coupon = state.coupons.find((c) => String(c.id) === String(id));
        if (!coupon) return;
        await adminRestFetch(`coupons?id=eq.${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ active: coupon.active === false }),
        });
        invalidateCatalogueCache();
        await loadAllAdminData();
        showToast('Coupon visibility updated.');
      } else if (action === 'delete-coupon') {
        if (!window.confirm('Delete this coupon permanently?')) return;
        await adminRestFetch(`coupons?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' });
        invalidateCatalogueCache();
        await loadAllAdminData();
        showToast('Coupon deleted.');
      } else if (action === 'edit-hero') {
        const slide = state.heroSlides.find((s) => String(s.id) === String(id));
        if (slide) openHeroModal(slide);
      } else if (action === 'delete-hero') {
        if (!window.confirm('Delete this hero slide?')) return;
        await adminRestFetch(`hero_slides?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' });
        invalidateCatalogueCache();
        await loadAllAdminData();
        showToast('Hero slide deleted.');
      } else if (action === 'delete-feedback') {
        if (!window.confirm('Delete this feedback entry?')) return;
        await adminRestFetch(`customer_feedback?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' });
        await loadAllAdminData();
        showToast('Feedback deleted.');
      }
    } catch (err) {
      showToast(err.message || 'Action failed.', true);
    }
  });
}

/* ---------- Boot ---------- */

async function bootAdmin() {
  wireEvents();
  const session = await getValidSession();
  if (!session?.access_token) {
    $('adminAuthScreen').hidden = false;
    $('adminShell').hidden = true;
    return;
  }

  try {
    await adminRestFetch('admin_users?select=user_id&limit=1');
    $('adminUserEmail').textContent = session.user?.email || '';
    $('adminAuthScreen').hidden = true;
    $('adminShell').hidden = false;
    await loadAllAdminData();
  } catch {
    clearSession();
    $('adminAuthScreen').hidden = false;
    $('adminShell').hidden = true;
  }
}

bootAdmin();
