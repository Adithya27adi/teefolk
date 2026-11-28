/**
 * TEEFOLK — Application Entrypoint & Page Controllers
 * ---------------------------------------------------------------------------
 * Handles shared navigation, mobile drawer, contact links, Lucide icon
 * rendering, and page-specific dynamic rendering.
 */

import { TEEFOLK_CONFIG } from './config.js';
import { loadCatalogue } from './catalogue.js';
import {
  attachImageFallback,
  getOptimizedImageUrl,
  getResponsiveSrcSet,
} from './cloudinary.js';
import { debounce, filterProducts } from './filters.js';
import {
  createCategoryCard,
  createProductCard,
  renderSkeletonGrid,
  renderStateBox,
} from './products.js';
import {
  buildGeneralWhatsAppUrl,
  buildWhatsAppEnquiryUrl,
} from './whatsapp.js';

function refreshIcons() {
  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  }
}

function initNavigation() {
  const menuBtn = document.querySelector('[data-mobile-menu-toggle]');
  const drawer = document.querySelector('[data-mobile-drawer]');

  if (menuBtn && drawer) {
    const toggleDrawer = (forceState) => {
      const isOpen = typeof forceState === 'boolean'
        ? forceState
        : !drawer.classList.contains('is-open');

      drawer.classList.toggle('is-open', isOpen);
      drawer.setAttribute('aria-hidden', String(!isOpen));
      menuBtn.setAttribute('aria-expanded', String(isOpen));
      document.body.style.overflow = isOpen ? 'hidden' : '';
    };

    menuBtn.addEventListener('click', () => toggleDrawer());

    drawer.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => toggleDrawer(false));
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && drawer.classList.contains('is-open')) {
        toggleDrawer(false);
        menuBtn.focus();
      }
    });
  }

  // Hydrate WhatsApp & Instagram links across header drawer, footer, and About page
  const waUrl = buildGeneralWhatsAppUrl();
  const igUrl = TEEFOLK_CONFIG.contact.instagramUrl?.trim();

  document.querySelectorAll('[data-whatsapp-contact]').forEach((el) => {
    if (waUrl) {
      el.href = waUrl;
      el.target = '_blank';
      el.rel = 'noopener noreferrer';
    } else {
      el.href = '#';
      el.setAttribute('aria-disabled', 'true');
      el.title = 'WhatsApp number not yet configured in assets/js/config.js';
      el.addEventListener('click', (e) => {
        e.preventDefault();
        alert('WhatsApp contact is not configured yet. Please add your WhatsApp number in assets/js/config.js.');
      });
    }
  });

  document.querySelectorAll('[data-instagram-contact]').forEach((el) => {
    if (igUrl) {
      el.href = igUrl;
      el.target = '_blank';
      el.rel = 'noopener noreferrer';
    } else {
      el.href = '#';
      el.setAttribute('aria-disabled', 'true');
      el.title = 'Instagram URL not yet configured in assets/js/config.js';
      el.addEventListener('click', (e) => {
        e.preventDefault();
        alert('Instagram link is not configured yet. Please add your Instagram URL in assets/js/config.js.');
      });
    }
  });
}

function renderStatusWarning(warning) {
  const slot = document.querySelector('[data-status-banner]');
  if (!slot) return;

  if (!warning) {
    slot.hidden = true;
    slot.textContent = '';
    return;
  }

  slot.hidden = false;
  slot.className = 'status-banner status-banner--warn';
  slot.textContent = warning;
}

function countProductsByCategory(products) {
  const counts = new Map();
  for (const p of products) {
    counts.set(p.category_id, (counts.get(p.category_id) || 0) + 1);
  }
  return counts;
}

function initHeroCarousel(heroSlides) {
  const slides = Array.isArray(heroSlides) ? heroSlides : [];
  if (slides.length === 0) return;

  const arcStage = document.querySelector('[data-hero-arc]');
  const slidesContainer = document.querySelector('[data-hero-slides]');
  const tagEl = document.querySelector('[data-hero-tag]');
  const headingEl = document.querySelector('[data-hero-heading]');
  const descEl = document.querySelector('[data-hero-desc]');
  const ctaEl = document.querySelector('[data-hero-cta]');
  const ctaLabelEl = document.querySelector('[data-hero-cta-label]');
  const controlsEl = document.querySelector('[data-hero-controls]');
  const dotsEl = document.querySelector('[data-hero-dots]');
  const counterEl = document.querySelector('[data-hero-counter]');
  const prevBtn = document.querySelector('[data-hero-prev]');
  const nextBtn = document.querySelector('[data-hero-next]');

  if (!arcStage || !slidesContainer) return;

  const defaults = {
    tag: tagEl?.textContent || '',
    headingHtml: headingEl?.innerHTML || '',
    desc: descEl?.textContent || '',
    ctaLabel: ctaLabelEl?.textContent || 'Explore Collections',
    ctaLink: ctaEl?.getAttribute('href') || 'collections.html',
  };

  let currentIdx = 0;
  let autoTimer = null;

  slidesContainer.replaceChildren();
  slidesContainer.dataset.count = String(slides.length);
  const cardEls = slides.map((slide, idx) => {
    const card = document.createElement('div');
    card.className = 'arc-card';
    card.dataset.pos = 'hidden';

    const media = document.createElement('div');
    media.className = 'arc-card__media';

    const img = document.createElement('img');
    img.src = getOptimizedImageUrl(
      slide.image_url,
      TEEFOLK_CONFIG.images.heroWidth,
      TEEFOLK_CONFIG.images.heroImage
    );
    img.alt = slide.heading || `TEEFOLK Showcase ${idx + 1}`;
    img.width = 1000;
    img.height = 1200;
    img.loading = idx < 3 ? 'eager' : 'lazy';
    img.decoding = idx === 0 ? 'sync' : 'async';
    if (idx === 0) img.setAttribute('fetchpriority', 'high');
    attachImageFallback(img, TEEFOLK_CONFIG.images.heroImage);

    media.appendChild(img);
    card.appendChild(media);

    // Clicking a side card brings it to center smoothly
    card.addEventListener('click', () => {
      if (card.dataset.pos === 'prev') {
        applySlide(currentIdx - 1);
        restartAuto();
      } else if (card.dataset.pos === 'next') {
        applySlide(currentIdx + 1);
        restartAuto();
      }
    });

    slidesContainer.appendChild(card);
    return card;
  });

  const isSafeLink = (url) => {
    if (!url) return false;
    return /^(https?:\/\/|[a-z0-9_.-]+\.html(\?.*)?$)/i.test(url.trim());
  };

  const applySlide = (index) => {
    const total = slides.length;
    currentIdx = ((index % total) + total) % total;
    const prevIdx = (currentIdx - 1 + total) % total;
    const nextIdx = (currentIdx + 1) % total;

    cardEls.forEach((card, idx) => {
      if (idx === currentIdx) card.dataset.pos = 'center';
      else if (total > 1 && idx === prevIdx) card.dataset.pos = 'prev';
      else if (total > 2 && idx === nextIdx) card.dataset.pos = 'next';
      else card.dataset.pos = 'hidden';
    });

    if (dotsEl) {
      dotsEl.querySelectorAll('.hero__dot').forEach((dot, idx) => {
        const active = idx === currentIdx;
        dot.classList.toggle('is-active', active);
        dot.setAttribute('aria-selected', String(active));
      });
    }

    if (counterEl && total > 1) {
      counterEl.textContent = `${String(currentIdx + 1).padStart(2, '0')} / ${String(total).padStart(2, '0')}`;
    }

    const slide = slides[currentIdx];
    if (tagEl) tagEl.textContent = slide.tag || defaults.tag;
    if (headingEl) {
      if (slide.heading) headingEl.textContent = slide.heading;
      else headingEl.innerHTML = defaults.headingHtml;
    }
    if (descEl) descEl.textContent = slide.description || defaults.desc;
    if (ctaLabelEl) ctaLabelEl.textContent = slide.button_text || defaults.ctaLabel;
    if (ctaEl) {
      ctaEl.href = isSafeLink(slide.button_link) ? slide.button_link : defaults.ctaLink;
    }
  };

  const startAuto = () => {
    if (slides.length <= 1 || autoTimer) return;
    autoTimer = setInterval(() => applySlide(currentIdx + 1), 3800);
  };
  const stopAuto = () => {
    if (autoTimer) {
      clearInterval(autoTimer);
      autoTimer = null;
    }
  };
  const restartAuto = () => {
    stopAuto();
    startAuto();
  };

  if (slides.length > 1) {
    if (prevBtn) prevBtn.hidden = false;
    if (nextBtn) nextBtn.hidden = false;
    if (controlsEl) controlsEl.hidden = false;

    if (dotsEl) {
      dotsEl.replaceChildren();
      slides.forEach((_, idx) => {
        const dot = document.createElement('button');
        dot.type = 'button';
        dot.className = `hero__dot${idx === 0 ? ' is-active' : ''}`;
        dot.setAttribute('role', 'tab');
        dot.setAttribute('aria-selected', String(idx === 0));
        dot.setAttribute('aria-label', `Show slide ${idx + 1}`);
        dot.addEventListener('click', () => {
          applySlide(idx);
          restartAuto();
        });
        dotsEl.appendChild(dot);
      });
    }

    prevBtn?.addEventListener('click', () => {
      applySlide(currentIdx - 1);
      restartAuto();
    });
    nextBtn?.addEventListener('click', () => {
      applySlide(currentIdx + 1);
      restartAuto();
    });

    // Touch swipe support for mobile
    let touchStartX = 0;
    arcStage.addEventListener('touchstart', (e) => {
      touchStartX = e.changedTouches[0].screenX;
    }, { passive: true });
    arcStage.addEventListener('touchend', (e) => {
      const diff = e.changedTouches[0].screenX - touchStartX;
      if (Math.abs(diff) > 40) {
        applySlide(diff < 0 ? currentIdx + 1 : currentIdx - 1);
        restartAuto();
      }
    }, { passive: true });

    arcStage.addEventListener('mouseenter', stopAuto);
    arcStage.addEventListener('mouseleave', startAuto);
    arcStage.addEventListener('focusin', stopAuto);
    arcStage.addEventListener('focusout', startAuto);
    startAuto();
  }

  applySlide(0);
}

/* --------------------------------------------------------------------------
 * Page: Homepage (`index.html`)
 * -------------------------------------------------------------------------- */
async function initHomePage() {
  const featuredContainer = document.querySelector('[data-featured-collections]');
  const recentContainer = document.querySelector('[data-recent-designs]');
  const allCategoriesContainer = document.querySelector('[data-all-categories]');

  renderSkeletonGrid(featuredContainer, 3, 'category');
  renderSkeletonGrid(recentContainer, 4, 'product');

  const { categories, products, heroSlides, warning } = await loadCatalogue();
  renderStatusWarning(warning);
  initHeroCarousel(heroSlides);

  const counts = countProductsByCategory(products);

  if (featuredContainer) {
    featuredContainer.replaceChildren();
    const featured = categories.slice(0, 3);
    if (featured.length === 0) {
      renderStateBox(featuredContainer, {
        title: 'No Collections Yet',
        message: 'Active collections will appear here once added to your catalogue.',
      });
    } else {
      featured.forEach((cat) => {
        featuredContainer.appendChild(createCategoryCard(cat, counts.get(cat.category_id) || 0));
      });
    }
  }

  if (recentContainer) {
    recentContainer.replaceChildren();
    const recent = products.slice(0, 8);
    if (recent.length === 0) {
      renderStateBox(recentContainer, {
        title: 'No Designs Available',
        message: 'Active designs will appear here once published.',
      });
    } else {
      recent.forEach((prod) => {
        recentContainer.appendChild(createProductCard(prod));
      });
    }
  }

  if (allCategoriesContainer) {
    allCategoriesContainer.replaceChildren();
    categories.forEach((cat) => {
      const pill = document.createElement('a');
      pill.className = 'filter-pill';
      pill.href = `category.html?slug=${encodeURIComponent(cat.slug)}`;
      pill.textContent = cat.category_name;
      allCategoriesContainer.appendChild(pill);
    });
  }

  refreshIcons();
}

/* --------------------------------------------------------------------------
 * Page: Collections (`collections.html`)
 * -------------------------------------------------------------------------- */
async function initCollectionsPage() {
  const grid = document.querySelector('[data-collections-grid]');
  const countEl = document.querySelector('[data-collections-count]');

  renderSkeletonGrid(grid, 6, 'category');

  const { categories, products, warning } = await loadCatalogue();
  renderStatusWarning(warning);

  const counts = countProductsByCategory(products);

  if (countEl) {
    countEl.textContent = `${categories.length} Active ${categories.length === 1 ? 'Collection' : 'Collections'}`;
  }

  if (grid) {
    grid.replaceChildren();
    if (categories.length === 0) {
      renderStateBox(grid, {
        title: 'No Active Collections',
        message: 'Check back soon or verify active categories in your Google Sheet.',
        actionLabel: 'Back to Home',
        actionHref: 'index.html',
      });
    } else {
      categories.forEach((cat) => {
        grid.appendChild(createCategoryCard(cat, counts.get(cat.category_id) || 0));
      });
    }
  }

  refreshIcons();
}

/* --------------------------------------------------------------------------
 * Page: Category & All Designs (`category.html`)
 * -------------------------------------------------------------------------- */
async function initCategoryPage() {
  const params = new URLSearchParams(window.location.search);
  const initialSlug = (params.get('slug') || '').trim().toLowerCase();

  const titleEl = document.querySelector('[data-category-title]');
  const descEl = document.querySelector('[data-category-desc]');
  const breadcrumbEl = document.querySelector('[data-category-breadcrumb]');
  const pillsContainer = document.querySelector('[data-category-pills]');
  const searchInput = document.querySelector('[data-search-input]');
  const countEl = document.querySelector('[data-results-count]');
  const grid = document.querySelector('[data-products-grid]');

  renderSkeletonGrid(grid, 8, 'product');

  const { categories, products, warning } = await loadCatalogue();
  renderStatusWarning(warning);

  let activeSlug = initialSlug;
  let searchQuery = params.get('q') || '';
  if (searchInput && searchQuery) {
    searchInput.value = searchQuery;
  }

  const updateCategoryHeader = () => {
    const matchedCategory = categories.find((c) => c.slug === activeSlug);

    if (matchedCategory) {
      document.title = `${matchedCategory.category_name} — TEEFOLK`;
      if (titleEl) titleEl.textContent = matchedCategory.category_name;
      if (descEl) {
        descEl.textContent = matchedCategory.description || '';
        descEl.hidden = !matchedCategory.description;
      }
      if (breadcrumbEl) breadcrumbEl.textContent = matchedCategory.category_name;
    } else {
      document.title = 'All Designs — TEEFOLK';
      if (titleEl) titleEl.textContent = activeSlug ? 'Collection Not Found' : 'All Designs';
      if (descEl) {
        descEl.textContent = activeSlug
          ? 'This collection may have been archived. Browse all active designs below.'
          : 'Explore every active graphic tee design across all TEEFOLK collections.';
        descEl.hidden = false;
      }
      if (breadcrumbEl) breadcrumbEl.textContent = 'All Designs';
      if (activeSlug) activeSlug = '';
    }
  };

  const renderPills = () => {
    if (!pillsContainer) return;
    pillsContainer.replaceChildren();

    const makePill = (label, slug) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `filter-pill${activeSlug === slug ? ' is-active' : ''}`;
      btn.textContent = label;
      btn.addEventListener('click', () => {
        activeSlug = slug;
        const url = new URL(window.location.href);
        if (slug) {
          url.searchParams.set('slug', slug);
        } else {
          url.searchParams.delete('slug');
        }
        window.history.replaceState({}, '', url);
        updateCategoryHeader();
        renderPills();
        renderFilteredProducts();
      });
      return btn;
    };

    pillsContainer.appendChild(makePill('All', ''));
    categories.forEach((cat) => {
      pillsContainer.appendChild(makePill(cat.category_name, cat.slug));
    });
  };

  const renderFilteredProducts = () => {
    const filtered = filterProducts(products, {
      query: searchQuery,
      categorySlug: activeSlug,
    });

    if (countEl) {
      countEl.textContent = `${filtered.length} ${filtered.length === 1 ? 'Design' : 'Designs'}`;
    }

    if (!grid) return;
    grid.replaceChildren();

    if (filtered.length === 0) {
      renderStateBox(grid, {
        title: 'No Matching Designs',
        message: searchQuery
          ? `No designs matched "${searchQuery}". Try another keyword or clear your search.`
          : 'There are currently no active designs in this collection.',
        actionLabel: 'View All Collections',
        actionHref: 'collections.html',
      });
      return;
    }

    filtered.forEach((prod) => {
      grid.appendChild(createProductCard(prod));
    });
    refreshIcons();
  };

  if (searchInput) {
    searchInput.addEventListener(
      'input',
      debounce((event) => {
        searchQuery = event.target.value;
        renderFilteredProducts();
      }, 150)
    );
  }

  updateCategoryHeader();
  renderPills();
  renderFilteredProducts();
}

/* --------------------------------------------------------------------------
 * Page: Product Detail (`product.html`)
 * -------------------------------------------------------------------------- */
async function initProductPage() {
  const params = new URLSearchParams(window.location.search);
  const productId = (params.get('id') || '').trim();

  const detailContainer = document.querySelector('[data-product-detail]');
  const relatedSection = document.querySelector('[data-related-section]');
  const relatedGrid = document.querySelector('[data-related-grid]');
  const breadcrumbCat = document.querySelector('[data-product-breadcrumb-cat]');
  const breadcrumbName = document.querySelector('[data-product-breadcrumb-name]');

  const { products, warning } = await loadCatalogue();
  renderStatusWarning(warning);

  const product = products.find(
    (p) => p.product_id.toLowerCase() === productId.toLowerCase()
  );

  if (!product) {
    document.title = 'Design Not Found — TEEFOLK';
    if (detailContainer) {
      renderStateBox(detailContainer, {
        title: 'Design Not Found',
        message: 'This design may have been archived or the product ID is invalid.',
        actionLabel: 'Browse All Designs',
        actionHref: 'category.html',
      });
    }
    if (relatedSection) relatedSection.hidden = true;
    return;
  }

  document.title = `${product.product_name} (${product.product_id}) — TEEFOLK`;

  if (breadcrumbCat) {
    breadcrumbCat.textContent = product.category_name;
    breadcrumbCat.href = `category.html?slug=${encodeURIComponent(product.category_slug)}`;
  }
  if (breadcrumbName) {
    breadcrumbName.textContent = product.product_id;
  }

  // Hydrate Gallery
  const mainImg = document.querySelector('[data-gallery-main]');
  const thumbBtns = document.querySelectorAll('[data-gallery-thumb]');
  const placeholder = TEEFOLK_CONFIG.images.productPlaceholder;

  const images = [product.image_1 || placeholder, product.image_2 || product.image_1 || placeholder];

  const setActiveImage = (index) => {
    const chosenRaw = images[index] || placeholder;
    if (mainImg) {
      mainImg.style.opacity = '0.65';
      mainImg.src = getOptimizedImageUrl(chosenRaw, TEEFOLK_CONFIG.images.detailWidth, placeholder);
      const srcSet = getResponsiveSrcSet(chosenRaw, [640, 960, 1200]);
      if (srcSet) {
        mainImg.srcset = srcSet;
        mainImg.sizes = '(max-width: 1023px) 100vw, 50vw';
      } else {
        mainImg.removeAttribute('srcset');
      }
      mainImg.alt = `${product.product_name} — View ${index + 1}`;
      attachImageFallback(mainImg, placeholder);
      mainImg.onload = () => {
        mainImg.style.opacity = '1';
      };
    }

    thumbBtns.forEach((btn, idx) => {
      const isActive = idx === index;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    });
  };

  thumbBtns.forEach((btn, idx) => {
    const thumbImg = btn.querySelector('img');
    const raw = images[idx] || placeholder;
    if (thumbImg) {
      thumbImg.src = getOptimizedImageUrl(raw, TEEFOLK_CONFIG.images.thumbWidth, placeholder);
      thumbImg.alt = `${product.product_name} thumbnail ${idx + 1}`;
      attachImageFallback(thumbImg, placeholder);
    }
    btn.addEventListener('click', () => setActiveImage(idx));
  });

  setActiveImage(0);

  // Hydrate Product Info (update all matching tags and spec rows)
  const setText = (selector, value) => {
    document.querySelectorAll(selector).forEach((el) => {
      el.textContent = value;
    });
  };

  setText('[data-product-id]', product.product_id);
  setText('[data-product-category]', product.category_name);
  setText('[data-product-title]', product.product_name);

  const descEl = document.querySelector('[data-product-desc]');
  if (descEl) {
    if (product.description) {
      descEl.textContent = product.description;
      descEl.hidden = false;
    } else {
      descEl.hidden = true;
    }
  }

  // WhatsApp Enquiry CTA
  const waBtn = document.querySelector('[data-buy-whatsapp]');
  const waNote = document.querySelector('[data-whatsapp-note]');
  if (waBtn) {
    const waUrl = buildWhatsAppEnquiryUrl({
      productName: product.product_name,
      productId: product.product_id,
      categoryName: product.category_name,
      productUrl: window.location.href,
    });

    if (waUrl) {
      waBtn.href = waUrl;
      waBtn.target = '_blank';
      waBtn.rel = 'noopener noreferrer';
      if (waNote) {
        waNote.textContent = 'Tap to message us on WhatsApp with this t-shirt already selected.';
      }
    } else {
      waBtn.href = '#';
      waBtn.setAttribute('aria-disabled', 'true');
      if (waNote) {
        waNote.textContent = 'WhatsApp number placeholder: set `contact.whatsappNumber` in assets/js/config.js to activate direct enquiry.';
      }
      waBtn.addEventListener('click', (e) => {
        e.preventDefault();
        alert('WhatsApp business number is not configured yet. Update `contact.whatsappNumber` in assets/js/config.js.');
      });
    }
  }

  // Related Designs from the same category
  const related = products
    .filter((p) => p.category_id === product.category_id && p.product_id !== product.product_id)
    .slice(0, 4);

  if (relatedSection && relatedGrid) {
    if (related.length === 0) {
      relatedSection.hidden = true;
    } else {
      relatedSection.hidden = false;
      relatedGrid.replaceChildren();
      related.forEach((item) => {
        relatedGrid.appendChild(createProductCard(item));
      });
    }
  }

  refreshIcons();
}

/* --------------------------------------------------------------------------
 * Bootstrapping
 * -------------------------------------------------------------------------- */
document.addEventListener('DOMContentLoaded', () => {
  initNavigation();
  refreshIcons();

  const page = document.body.dataset.page;
  if (page === 'home') initHomePage();
  else if (page === 'collections') initCollectionsPage();
  else if (page === 'category') initCategoryPage();
  else if (page === 'product') initProductPage();
});

