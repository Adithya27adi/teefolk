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
import {
  createLikeButton,
  fetchLikeSummary,
  getLikeState,
  isSupabaseConfigured,
  recordSiteVisit,
} from './likes.js';
import { submitCustomerFeedback } from './feedback.js';

let lucideLoadingPromise = null;
function ensureLucideLoaded() {
  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
    return Promise.resolve();
  }
  if (lucideLoadingPromise) return lucideLoadingPromise;
  lucideLoadingPromise = new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://unpkg.com/lucide@0.460.0/dist/umd/lucide.min.js';
    script.async = true;
    script.onload = () => {
      if (window.lucide && typeof window.lucide.createIcons === 'function') {
        window.lucide.createIcons();
      }
      resolve();
    };
    script.onerror = () => resolve();
    document.head.appendChild(script);
  });
  return lucideLoadingPromise;
}

function refreshIcons() {
  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  } else {
    requestAnimationFrame(() => setTimeout(ensureLucideLoaded, 0));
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
    tag: slides[0]?.tag || tagEl?.textContent || '',
    heading: slides[0]?.heading || '',
    headingHtml: headingEl?.innerHTML || '',
    desc: slides[0]?.description || descEl?.textContent || '',
    ctaLabel: slides[0]?.button_text || ctaLabelEl?.textContent || 'Explore Designs',
    ctaLink: ctaEl?.getAttribute('href') || 'collections.html',
  };

  let currentIdx = 0;
  let autoTimer = null;

  const extractAssetKey = (url) => {
    const clean = String(url || '').trim();
    const match = clean.match(/\/image\/upload\/(?:[^/]+\/)?(v\d+\/.+)$/i);
    return match ? match[1] : clean;
  };

  const initialCard = slidesContainer.querySelector('.arc-card');
  const initialImg = initialCard?.querySelector('img');
  const firstKey = extractAssetKey(slides[0]?.image_url);
  const existingKey = initialImg?.dataset.heroKey || extractAssetKey(initialImg?.getAttribute('src') || '');
  const canReuseInitial = Boolean(initialCard && initialImg && firstKey && existingKey === firstKey);

  if (!canReuseInitial) {
    slidesContainer.replaceChildren();
  } else {
    Array.from(slidesContainer.children).forEach((child) => {
      if (child !== initialCard) child.remove();
    });
  }

  slidesContainer.dataset.count = String(slides.length);
  const cardEls = slides.map((slide, idx) => {
    if (idx === 0 && canReuseInitial) {
      attachImageFallback(initialImg, TEEFOLK_CONFIG.images.heroImage);
      return initialCard;
    }

    const card = document.createElement('div');
    card.className = 'arc-card';
    card.dataset.pos = 'hidden';

    const media = document.createElement('div');
    media.className = 'arc-card__media';

    const img = document.createElement('img');
    img.src = getOptimizedImageUrl(
      slide.image_url,
      idx === 0 ? TEEFOLK_CONFIG.images.heroWidth : 480,
      TEEFOLK_CONFIG.images.heroImage
    );
    const heroSrcSet = getResponsiveSrcSet(slide.image_url, [480, 720, 960]);
    if (heroSrcSet) {
      img.srcset = heroSrcSet;
      img.sizes = '(max-width: 768px) 75vw, 420px';
    }
    img.alt = slide.heading || `TEEFOLK Showcase ${idx + 1}`;
    img.width = 1000;
    img.height = 1200;
    img.loading = idx === 0 ? 'eager' : 'lazy';
    img.decoding = 'async';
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

  // Warm adjacent side-peek cards only after the primary hero image finishes loading
  const warmSidePeeks = () => {
    if (slides.length <= 1) return;
    [1, slides.length - 1].forEach((peekIdx) => {
      const peekImg = cardEls[peekIdx]?.querySelector('img');
      if (peekImg && peekImg.loading === 'lazy') {
        peekImg.loading = 'eager';
      }
    });
  };
  const primaryHeroImg = cardEls[0]?.querySelector('img');
  if (primaryHeroImg && !primaryHeroImg.complete) {
    primaryHeroImg.addEventListener('load', warmSidePeeks, { once: true });
    primaryHeroImg.addEventListener('error', warmSidePeeks, { once: true });
    setTimeout(warmSidePeeks, 1800);
  } else {
    setTimeout(warmSidePeeks, 120);
  }

  const isSafeLink = (url) => {
    if (!url) return false;
    const cleaned = url.trim();
    if (/^(javascript|data|vbscript):/i.test(cleaned)) return false;
    return /^(https?:\/\/|(\.?\/)?[a-z0-9_.-]+\.html([?#].*)?$|^#[a-z0-9_-]+$)/i.test(cleaned);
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

      if (idx === currentIdx || idx === prevIdx || idx === nextIdx) {
        const cardImg = card.querySelector('img');
        if (cardImg && cardImg.loading === 'lazy') cardImg.loading = 'eager';
      }
    });

    if (dotsEl) {
      const dots = dotsEl.querySelectorAll('.hero__dot');
      const activeDotIdx = dots.length > 0 ? currentIdx % dots.length : 0;
      dots.forEach((dot, idx) => {
        const active = idx === activeDotIdx;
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
      const resolvedHeading = slide.heading || defaults.heading;
      if (resolvedHeading) {
        const words = resolvedHeading.trim().split(/\s+/);
        headingEl.replaceChildren();
        if (words.length >= 3) {
          const midIdx = Math.floor(words.length / 2);
          words.forEach((word, i) => {
            if (i > 0) headingEl.appendChild(document.createTextNode(' '));
            if (i === midIdx) {
              const span = document.createElement('span');
              span.className = 'hero__accent';
              span.textContent = word;
              headingEl.appendChild(span);
            } else {
              headingEl.appendChild(document.createTextNode(word));
            }
          });
        } else if (words.length === 2) {
          headingEl.appendChild(document.createTextNode(`${words[0]} `));
          const span = document.createElement('span');
          span.className = 'hero__accent';
          span.textContent = words[1];
          headingEl.appendChild(span);
        } else {
          const single = words[0] || '';
          const splitAt = Math.ceil(single.length / 2);
          headingEl.appendChild(document.createTextNode(single.slice(0, splitAt)));
          const span = document.createElement('span');
          span.className = 'hero__accent';
          span.textContent = single.slice(splitAt);
          headingEl.appendChild(span);
        }
      } else {
        headingEl.innerHTML = defaults.headingHtml;
      }
    }
    if (descEl) descEl.textContent = slide.description || defaults.desc;
    if (ctaLabelEl) ctaLabelEl.textContent = slide.button_text || defaults.ctaLabel;
    if (ctaEl) {
      const targetHref = isSafeLink(slide.button_link) ? slide.button_link.trim() : defaults.ctaLink;
      ctaEl.setAttribute('href', targetHref);
    }
  };

  const startAuto = () => {
    if (slides.length <= 1 || autoTimer) return;
    autoTimer = setInterval(() => applySlide(currentIdx + 1), 3000);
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
      const dotCount = Math.min(slides.length, 3);
      for (let idx = 0; idx < dotCount; idx += 1) {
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
      }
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

/**
 * Sorts active products by live like count descending (ties broken by product_id).
 * Excludes products with 0 likes.
 */
function getRankedLovedProducts(products) {
  return products
    .filter((p) => getLikeState(p.product_id).count > 0)
    .sort((a, b) => {
      const diff = getLikeState(b.product_id).count - getLikeState(a.product_id).count;
      if (diff !== 0) return diff;
      return a.product_id.localeCompare(b.product_id);
    });
}

function initFeedbackForm() {
  const form = document.querySelector('[data-feedback-form]');
  if (!form) return;

  const textarea = form.querySelector('[data-feedback-input]');
  const whatsappInput = form.querySelector('[data-feedback-whatsapp]');
  const fileInput = form.querySelector('[data-feedback-file]');
  const fileNameEl = form.querySelector('[data-feedback-file-name]');
  const previewWrap = form.querySelector('[data-feedback-preview]');
  const previewImg = form.querySelector('[data-feedback-preview-img]');
  const removeBtn = form.querySelector('[data-feedback-remove]');
  const submitBtn = form.querySelector('[data-feedback-submit]');
  const statusEl = form.querySelector('[data-feedback-status]');

  const defaultUploadText = fileNameEl?.textContent || 'Attach image';
  let selectedFile = null;

  const clearImage = () => {
    selectedFile = null;
    if (fileInput) fileInput.value = '';
    if (fileNameEl) fileNameEl.textContent = defaultUploadText;
    if (previewImg) previewImg.src = '';
    if (previewWrap) previewWrap.hidden = true;
  };

  if (fileInput) {
    fileInput.addEventListener('change', () => {
      const file = fileInput.files?.[0];
      if (!file) {
        clearImage();
        return;
      }
      selectedFile = file;
      if (fileNameEl) fileNameEl.textContent = file.name;
      if (previewImg && previewWrap) {
        const reader = new FileReader();
        reader.onload = () => {
          previewImg.src = String(reader.result || '');
          previewWrap.hidden = false;
        };
        reader.readAsDataURL(file);
      }
    });
  }

  if (removeBtn) {
    removeBtn.addEventListener('click', clearImage);
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!textarea || !submitBtn || !statusEl) return;

    statusEl.hidden = true;
    statusEl.className = 'feedback-status';

    submitBtn.disabled = true;
    const origLabel = submitBtn.textContent;
    submitBtn.textContent = selectedFile ? 'Uploading...' : 'Sending...';

    const result = await submitCustomerFeedback({
      feedback: textarea.value,
      whatsappNumber: whatsappInput ? whatsappInput.value : '',
      imageFile: selectedFile,
    });

    submitBtn.disabled = false;
    submitBtn.textContent = origLabel;

    statusEl.hidden = false;
    statusEl.textContent = result.message;
    statusEl.className = `feedback-status ${result.ok ? 'feedback-status--success' : 'feedback-status--error'}`;

    if (result.ok) {
      textarea.value = '';
      if (whatsappInput) whatsappInput.value = '';
      clearImage();
    }
  });
}

/* --------------------------------------------------------------------------
 * Page: Homepage (`index.html`)
 * -------------------------------------------------------------------------- */
async function initHomePage() {
  const featuredContainer = document.querySelector('[data-featured-collections]');
  const recentContainer = document.querySelector('[data-recent-designs]');
  const lovedContainer = document.querySelector('[data-loved-designs]');
  const lovedCta = document.querySelector('[data-loved-cta]');
  const allCategoriesContainer = document.querySelector('[data-all-categories]');

  renderSkeletonGrid(featuredContainer, 3, 'category');
  renderSkeletonGrid(recentContainer, 4, 'product');
  renderSkeletonGrid(lovedContainer, 4, 'product');

  const { categories, products, heroSlides, warning } = await loadCatalogue();
  // Fetch Supabase like counts asynchronously without delaying product display
  fetchLikeSummary();

  renderStatusWarning(warning);
  initHeroCarousel(heroSlides);
  initFeedbackForm();

  const counts = countProductsByCategory(products);

  if (featuredContainer) {
    featuredContainer.replaceChildren();
    const featured = categories;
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

  const renderTopLoved = () => {
    if (!lovedContainer) return;
    lovedContainer.replaceChildren();
    const ranked = getRankedLovedProducts(products);
    const topFive = ranked.slice(0, 5);

    if (topFive.length === 0) {
      if (lovedCta) lovedCta.hidden = true;
      renderStateBox(lovedContainer, {
        title: 'No Votes Yet',
        message: isSupabaseConfigured()
          ? 'Tap the heart on any design to vote for your favourites.'
          : 'Customer favourites will appear here once Supabase is connected in assets/js/config.js.',
      });
    } else {
      if (lovedCta) lovedCta.hidden = false;
      topFive.forEach((prod) => {
        lovedContainer.appendChild(createProductCard(prod));
      });
    }
    refreshIcons();
  };

  renderTopLoved();
  window.addEventListener('teefolk:likes-updated', renderTopLoved);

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
  fetchLikeSummary();
  renderStatusWarning(warning);

  const counts = countProductsByCategory(products);

  if (countEl) {
    countEl.textContent = `${categories.length} Active ${categories.length === 1 ? 'Category' : 'Categories'}`;
  }

  if (grid) {
    grid.replaceChildren();
    if (categories.length === 0) {
      renderStateBox(grid, {
        title: 'No Active Categories',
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
  fetchLikeSummary();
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

  const { products, coupons = [], warning } = await loadCatalogue();
  fetchLikeSummary();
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

  // Hydrate Gallery (supports 2+ images from image_1, image_2, and extra_images)
  const mainImg = document.querySelector('[data-gallery-main]');
  const thumbsWrap = document.querySelector('.gallery__thumbs');
  const placeholder = TEEFOLK_CONFIG.images.productPlaceholder;

  const rawImages = [
    product.image_1,
    product.image_2,
    ...(Array.isArray(product.extra_images) ? product.extra_images : []),
  ].filter(Boolean);
  const images = [...new Set(rawImages)];
  if (images.length === 0) images.push(placeholder);
  if (images.length === 1) images.push(images[0]);

  if (thumbsWrap) {
    thumbsWrap.replaceChildren();
    images.forEach((raw, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `gallery__thumb${idx === 0 ? ' is-active' : ''}`;
      btn.dataset.galleryThumb = String(idx);
      btn.setAttribute('aria-label', `View image ${idx + 1}`);
      btn.setAttribute('aria-pressed', String(idx === 0));

      const tImg = document.createElement('img');
      tImg.src = getOptimizedImageUrl(raw, TEEFOLK_CONFIG.images.thumbWidth, placeholder);
      tImg.alt = `${product.product_name} thumbnail ${idx + 1}`;
      tImg.width = 240;
      tImg.height = 300;
      attachImageFallback(tImg, placeholder);

      btn.appendChild(tImg);
      btn.addEventListener('click', () => setActiveImage(idx));
      thumbsWrap.appendChild(btn);
    });
  }

  let activeImgIdx = 0;

  const setActiveImage = (index) => {
    const total = images.length;
    activeImgIdx = ((index % total) + total) % total;
    const chosenRaw = images[activeImgIdx] || placeholder;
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
      mainImg.alt = `${product.product_name} — View ${activeImgIdx + 1}`;
      attachImageFallback(mainImg, placeholder);
      mainImg.onload = () => {
        mainImg.style.opacity = '1';
      };
    }

    if (thumbsWrap) {
      thumbsWrap.querySelectorAll('.gallery__thumb').forEach((btn, idx) => {
        const isActive = idx === activeImgIdx;
        btn.classList.toggle('is-active', isActive);
        btn.setAttribute('aria-pressed', String(isActive));
      });
    }
  };

  const galleryStage = mainImg?.closest('.gallery__stage');
  if (galleryStage && images.length > 1) {
    let touchStartX = 0;
    let touchStartY = 0;
    galleryStage.addEventListener('touchstart', (e) => {
      touchStartX = e.changedTouches[0].screenX;
      touchStartY = e.changedTouches[0].screenY;
    }, { passive: true });
    galleryStage.addEventListener('touchend', (e) => {
      const dx = e.changedTouches[0].screenX - touchStartX;
      const dy = e.changedTouches[0].screenY - touchStartY;
      if (Math.abs(dx) > 35 && Math.abs(dx) > Math.abs(dy)) {
        setActiveImage(dx < 0 ? activeImgIdx + 1 : activeImgIdx - 1);
      }
    }, { passive: true });
  }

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

  const likeSlot = document.querySelector('[data-product-like-slot]');
  if (likeSlot) {
    likeSlot.replaceChildren(createLikeButton(product, { variant: 'detail' }));
  }

  const descEl = document.querySelector('[data-product-desc]');
  if (descEl) {
    if (product.description) {
      descEl.textContent = product.description;
      descEl.hidden = false;
    } else {
      descEl.hidden = true;
    }
  }

  // Variant Selection (Quality + Dynamic Price, Color, Size) & WhatsApp CTA
  const priceEl = document.querySelector('[data-product-price]');
  const variantGroupsEl = document.querySelector('[data-variant-groups]');
  const qualityGroupEl = document.querySelector('[data-quality-group]');
  const qualityOptionsEl = document.querySelector('[data-quality-options]');
  const colorGroupEl = document.querySelector('[data-color-group]');
  const colorOptionsEl = document.querySelector('[data-color-options]');
  const sizeGroupEl = document.querySelector('[data-size-group]');
  const sizeOptionsEl = document.querySelector('[data-size-options]');

  const waBtn = document.querySelector('[data-buy-whatsapp]');
  const waNote = document.querySelector('[data-whatsapp-note]');

  // Default to the lowest-priced quality so the detail price always matches the product card
  let defaultQualityIdx = 0;
  if (Array.isArray(product.qualityOptions) && product.qualityOptions.length > 1) {
    let lowest = Infinity;
    product.qualityOptions.forEach((opt, idx) => {
      if (typeof opt.price === 'number' && opt.price > 0 && opt.price < lowest) {
        lowest = opt.price;
        defaultQualityIdx = idx;
      }
    });
  }

  const defaultQuality = product.qualityOptions?.[defaultQualityIdx];
  const selection = {
    quality: defaultQuality?.label || '',
    price: defaultQuality?.price ?? product.minPrice ?? null,
    actualPrice: defaultQuality?.actualPrice ?? product.minActualPrice ?? null,
    appliedCouponCode: '',
    appliedCoupon: null,
    color: product.colors?.[0] || '',
    size: product.sizes?.[0] || '',
  };

  const couponBoxEl = document.querySelector('[data-coupon-box]');
  const couponInputEl = document.querySelector('[data-coupon-input]');
  const couponApplyBtn = document.querySelector('[data-coupon-apply]');
  const couponRemoveBtn = document.querySelector('[data-coupon-remove]');
  const couponMsgEl = document.querySelector('[data-coupon-msg]');

  const resolveCouponForCurrentQuality = (code) => {
    const clean = String(code || '').trim().toUpperCase();
    if (!clean) return { status: 'empty', match: null, allowedQualities: [] };
    const codeMatches = coupons.filter((c) => c.code === clean);
    if (!codeMatches.length) return { status: 'invalid', match: null, allowedQualities: [] };

    const selectedQuality = String(selection.quality || '').trim().toLowerCase();
    const exactMatch = codeMatches.find(
      (c) => c.target_quality && c.target_quality !== 'ALL' && c.target_quality.toLowerCase() === selectedQuality
    );
    const allMatch = codeMatches.find((c) => !c.target_quality || c.target_quality === 'ALL');
    const match = exactMatch || allMatch || null;

    if (!match) {
      return {
        status: 'wrong_quality',
        match: null,
        allowedQualities: codeMatches.map((c) => c.target_quality).filter(Boolean),
      };
    }
    return { status: 'valid', match, allowedQualities: [] };
  };

  const getEffectivePrices = () => {
    const basePrice = selection.price;
    const baseActual = selection.actualPrice;
    const coupon = selection.appliedCoupon;
    if (typeof basePrice !== 'number' || basePrice <= 0 || !coupon) {
      return { finalPrice: basePrice, strikePrice: baseActual };
    }
    const finalPrice =
      coupon.pricing_mode === 'flat_discount'
        ? Math.max(1, basePrice - coupon.amount)
        : Math.min(basePrice, coupon.amount);
    const strikePrice =
      finalPrice < basePrice
        ? Math.max(baseActual || 0, basePrice)
        : baseActual;
    return { finalPrice, strikePrice };
  };

  const updatePriceAndWhatsApp = () => {
    if (selection.appliedCouponCode) {
      const check = resolveCouponForCurrentQuality(selection.appliedCouponCode);
      if (check.status === 'valid') {
        selection.appliedCoupon = check.match;
        const { finalPrice } = getEffectivePrices();
        const saved = typeof selection.price === 'number' ? Math.max(0, selection.price - finalPrice) : 0;
        if (couponMsgEl) {
          couponMsgEl.textContent =
            saved > 0
              ? `${check.match.code} applied — ₹${saved} off (Final: ₹${finalPrice})`
              : `${check.match.code} applied (Final: ₹${finalPrice})`;
          couponMsgEl.classList.remove('is-error');
          couponMsgEl.hidden = false;
        }
      } else {
        selection.appliedCoupon = null;
        if (couponMsgEl && check.status === 'wrong_quality') {
          couponMsgEl.textContent = `${selection.appliedCouponCode} is only valid for ${check.allowedQualities.join(' / ')}.`;
          couponMsgEl.classList.add('is-error');
          couponMsgEl.hidden = false;
        }
      }
    }

    const { finalPrice, strikePrice } = getEffectivePrices();

    if (couponBoxEl) {
      couponBoxEl.hidden = !(coupons.length > 0 && typeof selection.price === 'number' && selection.price > 0);
    }

    if (priceEl) {
      if (typeof finalPrice === 'number' && finalPrice > 0) {
        priceEl.replaceChildren();
        const offerSpan = document.createElement('span');
        offerSpan.textContent = `₹${finalPrice}`;
        priceEl.appendChild(offerSpan);

        if (typeof strikePrice === 'number' && strikePrice > finalPrice) {
          const actualSpan = document.createElement('del');
          actualSpan.className = 'price-actual';
          actualSpan.textContent = `₹${strikePrice}`;
          priceEl.appendChild(actualSpan);
        }
        priceEl.hidden = false;
      } else {
        priceEl.hidden = true;
      }
    }

    if (!waBtn) return;

    const waUrl = buildWhatsAppEnquiryUrl({
      productName: product.product_name,
      productId: product.product_id,
      categoryName: product.category_name,
      quality: selection.quality,
      price: finalPrice,
      couponCode: selection.appliedCoupon?.code || '',
      color: selection.color,
      size: selection.size,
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
    }
  };

  const STREETWEAR_COLORS = {
    black: '#0c0c0e',
    'jet black': '#08080a',
    white: '#f6f6f6',
    'off-white': '#ede8dc',
    'off white': '#ede8dc',
    cream: '#f3ebd8',
    ivory: '#f7f3e8',
    beige: '#d6c7ae',
    sand: '#c9b79c',
    charcoal: '#32343a',
    grey: '#7a7d85',
    gray: '#7a7d85',
    ash: '#a3a5ab',
    red: '#c82828',
    crimson: '#9e1c20',
    maroon: '#61161e',
    burgundy: '#5c1624',
    navy: '#182642',
    blue: '#25529e',
    olive: '#4f5d38',
    sage: '#7d8c73',
    green: '#1f5c3a',
    brown: '#5b3c28',
    coffee: '#4b3324',
    lavender: '#b4a7d6',
    purple: '#5b2e82',
    yellow: '#e2b535',
    orange: '#d45d24',
  };

  const resolveSwatchColor = (name) => {
    const key = String(name || '').trim().toLowerCase();
    if (STREETWEAR_COLORS[key]) return STREETWEAR_COLORS[key];
    if (typeof CSS !== 'undefined' && CSS.supports && CSS.supports('color', key)) {
      return key;
    }
    return null;
  };

  const renderVariantButtons = (container, items, getLabel, onSelect, initialIdx = 0, isColor = false) => {
    if (!container || !items || items.length === 0) return false;
    container.replaceChildren();

    items.forEach((item, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isInitial = idx === initialIdx;
      btn.className = `variant-btn${isColor ? ' variant-btn--color' : ''}${isInitial ? ' is-active' : ''}`;
      btn.setAttribute('aria-pressed', String(isInitial));

      const label = getLabel(item);
      if (isColor) {
        const swatchHex = resolveSwatchColor(label);
        if (swatchHex) {
          const dot = document.createElement('span');
          dot.className = 'color-swatch';
          dot.style.backgroundColor = swatchHex;
          dot.setAttribute('aria-hidden', 'true');
          btn.appendChild(dot);
        }
      }

      const textNode = document.createElement('span');
      textNode.textContent = label;
      btn.appendChild(textNode);

      btn.addEventListener('click', () => {
        container.querySelectorAll('.variant-btn').forEach((b) => {
          const isSelected = b === btn;
          b.classList.toggle('is-active', isSelected);
          b.setAttribute('aria-pressed', String(isSelected));
        });
        onSelect(item);
        updatePriceAndWhatsApp();
      });

      container.appendChild(btn);
    });

    return true;
  };

  const hasQuality = renderVariantButtons(
    qualityOptionsEl,
    product.qualityOptions,
    (opt) => opt.label,
    (opt) => {
      selection.quality = opt.label;
      selection.price = opt.price;
      selection.actualPrice = opt.actualPrice;
    },
    defaultQualityIdx
  );
  if (qualityGroupEl) qualityGroupEl.hidden = !hasQuality;

  const hasColor = renderVariantButtons(
    colorOptionsEl,
    product.colors,
    (c) => c,
    (c) => {
      selection.color = c;
    },
    0,
    true
  );
  if (colorGroupEl) colorGroupEl.hidden = !hasColor;

  const hasSize = renderVariantButtons(
    sizeOptionsEl,
    product.sizes,
    (s) => s,
    (s) => {
      selection.size = s;
    }
  );
  if (sizeGroupEl) sizeGroupEl.hidden = !hasSize;

  if (variantGroupsEl) {
    variantGroupsEl.hidden = !(hasQuality || hasColor || hasSize);
  }

  if (waBtn && !buildWhatsAppEnquiryUrl({
    productName: product.product_name,
    productId: product.product_id,
    categoryName: product.category_name,
  })) {
    waBtn.addEventListener('click', (e) => {
      e.preventDefault();
      alert('WhatsApp business number is not configured yet. Update `contact.whatsappNumber` in assets/js/config.js.');
    });
  }

  const applyCouponCode = () => {
    if (!couponInputEl || !couponMsgEl) return;
    const rawCode = couponInputEl.value.trim().toUpperCase();
    if (!rawCode) {
      couponMsgEl.textContent = 'Enter a coupon code.';
      couponMsgEl.classList.add('is-error');
      couponMsgEl.hidden = false;
      return;
    }

    const check = resolveCouponForCurrentQuality(rawCode);
    if (check.status !== 'valid') {
      selection.appliedCouponCode = '';
      selection.appliedCoupon = null;
      couponMsgEl.textContent =
        check.status === 'wrong_quality'
          ? `Coupon "${rawCode}" is only valid for ${check.allowedQualities.join(' / ')}.`
          : `Coupon "${rawCode}" is invalid or expired.`;
      couponMsgEl.classList.add('is-error');
      couponMsgEl.hidden = false;
      if (couponRemoveBtn) couponRemoveBtn.hidden = true;
      updatePriceAndWhatsApp();
      return;
    }

    selection.appliedCouponCode = check.match.code;
    selection.appliedCoupon = check.match;
    couponInputEl.value = check.match.code;
    if (couponApplyBtn) couponApplyBtn.hidden = true;
    if (couponRemoveBtn) couponRemoveBtn.hidden = false;
    updatePriceAndWhatsApp();
  };

  couponApplyBtn?.addEventListener('click', applyCouponCode);
  couponInputEl?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      applyCouponCode();
    }
  });
  couponRemoveBtn?.addEventListener('click', () => {
    selection.appliedCouponCode = '';
    selection.appliedCoupon = null;
    if (couponInputEl) couponInputEl.value = '';
    if (couponMsgEl) couponMsgEl.hidden = true;
    if (couponApplyBtn) couponApplyBtn.hidden = false;
    if (couponRemoveBtn) couponRemoveBtn.hidden = true;
    updatePriceAndWhatsApp();
  });

  updatePriceAndWhatsApp();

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
 * Page: All Loved Products (`loved.html`)
 * -------------------------------------------------------------------------- */
async function initLovedPage() {
  const grid = document.querySelector('[data-loved-all-grid]');
  const pillsContainer = document.querySelector('[data-loved-pills]');
  const searchInput = document.querySelector('[data-loved-search]');
  const countEl = document.querySelector('[data-loved-count]');
  const loadMoreWrap = document.querySelector('[data-loved-load-more-wrap]');
  const loadMoreBtn = document.querySelector('[data-loved-load-more]');

  renderSkeletonGrid(grid, 8, 'product');

  const { categories, products, warning } = await loadCatalogue();
  fetchLikeSummary();
  renderStatusWarning(warning);

  const PAGE_SIZE = 12;
  let visibleLimit = PAGE_SIZE;
  let activeSlug = '';
  let searchQuery = '';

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
        visibleLimit = PAGE_SIZE;
        renderPills();
        renderList();
      });
      return btn;
    };

    pillsContainer.appendChild(makePill('All', ''));
    categories.forEach((cat) => {
      pillsContainer.appendChild(makePill(cat.category_name, cat.slug));
    });
  };

  const renderList = () => {
    if (!grid) return;
    const ranked = getRankedLovedProducts(products);
    const filtered = filterProducts(ranked, {
      query: searchQuery,
      categorySlug: activeSlug,
    });

    if (countEl) {
      countEl.textContent = `${filtered.length} Loved ${filtered.length === 1 ? 'Design' : 'Designs'}`;
    }

    grid.replaceChildren();
    if (filtered.length === 0) {
      if (loadMoreWrap) loadMoreWrap.hidden = true;
      renderStateBox(grid, {
        title: ranked.length === 0 ? 'No Loved Designs Yet' : 'No Matching Designs',
        message: ranked.length === 0
          ? (isSupabaseConfigured()
            ? 'Be the first to tap the heart on any design in the catalogue.'
            : 'Customer favourites will appear here once Supabase is connected in assets/js/config.js.')
          : 'Try clearing your search or selecting another category.',
        actionLabel: 'Explore All Designs',
        actionHref: 'category.html',
      });
      return;
    }

    const slice = filtered.slice(0, visibleLimit);
    slice.forEach((prod) => {
      grid.appendChild(createProductCard(prod));
    });

    if (loadMoreWrap) {
      loadMoreWrap.hidden = filtered.length <= visibleLimit;
    }

    refreshIcons();
  };

  if (searchInput) {
    searchInput.addEventListener(
      'input',
      debounce((e) => {
        searchQuery = e.target.value;
        visibleLimit = PAGE_SIZE;
        renderList();
      }, 150)
    );
  }

  if (loadMoreBtn) {
    loadMoreBtn.addEventListener('click', () => {
      visibleLimit += PAGE_SIZE;
      renderList();
    });
  }

  renderPills();
  renderList();
  window.addEventListener('teefolk:likes-updated', renderList);
}

/* --------------------------------------------------------------------------
 * Floating Scroll Offer Banner (dynamic from OFFER sheet or config default)
 * -------------------------------------------------------------------------- */
function initFloatingOffer(offer) {
  if (!offer || !offer.active || !offer.message) return;

  const bar = document.createElement('aside');
  bar.className = 'offer-float';
  bar.setAttribute('aria-label', offer.title || 'Launching Offer');

  const linesWrap = document.createElement('div');
  linesWrap.className = 'offer-float__lines';

  const title = document.createElement('span');
  title.className = 'offer-float__title';
  title.textContent = offer.title || 'Launching Offer';
  linesWrap.appendChild(title);

  // Split message into compact lines at '·' or '.' so it stays narrow
  const parts = String(offer.message)
    .split(/\s*[·.]\s*/)
    .map((s) => s.trim())
    .filter(Boolean);

  parts.forEach((part) => {
    const line = document.createElement('span');
    line.className = 'offer-float__text';

    const priceMatch = part.match(/(₹\s*\d[\d,]*)/);
    if (priceMatch) {
      const labelText = part.replace(priceMatch[0], '').trim();
      const labelSpan = document.createElement('span');
      labelSpan.textContent = labelText;

      const priceSpan = document.createElement('span');
      priceSpan.className = 'offer-float__price';
      priceSpan.textContent = priceMatch[0].replace(/\s+/g, '');

      line.append(labelSpan, priceSpan);
    } else {
      line.textContent = part;
    }

    linesWrap.appendChild(line);
  });

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'offer-float__close';
  closeBtn.setAttribute('aria-label', 'Close offer');

  const closeIcon = document.createElement('i');
  closeIcon.setAttribute('data-lucide', 'x');
  closeIcon.setAttribute('aria-hidden', 'true');
  closeBtn.appendChild(closeIcon);

  let dismissed = false;
  closeBtn.addEventListener('click', () => {
    dismissed = true;
    bar.classList.remove('is-visible');
    setTimeout(() => bar.remove(), 220);
  });

  bar.append(linesWrap, closeBtn);
  document.body.appendChild(bar);
  refreshIcons();

  const onScroll = () => {
    if (dismissed) return;
    bar.classList.toggle('is-visible', window.scrollY > 200);
  };

  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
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
  else if (page === 'loved') initLovedPage();

  if (page !== '404') {
    loadCatalogue().then(({ offer }) => initFloatingOffer(offer));
    setTimeout(() => recordSiteVisit(), 1800);
  }
});

