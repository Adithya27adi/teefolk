/**
 * TEEFOLK — Central Configuration
 * ---------------------------------------------------------------------------
 * Maintain all external URLs and business contact details in this file only.
 * Never place private Google API keys, OAuth tokens, or edit links here.
 */

export const TEEFOLK_CONFIG = {
  site: {
    brandName: 'TEEFOLK',
    tagline: 'Art Beyond Ordinary',
    // Set your final custom domain once configured (e.g. 'https://teefolk.in')
    publicBaseUrl: 'https://teefolk.in',
    fallbackCatalogueUrl: './data/fallback-products.json',
  },

  /**
   * Google Sheets Public Read-Only CSV Sources
   * -------------------------------------------------------------------------
   * How to get these URLs:
   * 1. Open your Google Sheet -> File -> Share -> Publish to web.
   * 2. Select the "CATEGORIES" tab, choose "Comma-separated values (.csv)",
   *    click Publish, and paste the generated URL into `categoriesCsvUrl`.
   * 3. Repeat for the "PRODUCTS" tab and paste into `productsCsvUrl`.
   *
   * Leave as empty strings ('') to use the local fallback JSON catalogue.
   */
  sheets: {
    categoriesCsvUrl: 'https://docs.google.com/spreadsheets/d/e/2PACX-1vQ7oVi7XJHV6NR-y2iDdyevYgSoAQ8L8aMG-azPe1wb0FQB9sR0axJvO-LL_SnwVHKiw2-RryOXUZ8x/pub?gid=0&single=true&output=csv',
    productsCsvUrl: 'https://docs.google.com/spreadsheets/d/e/2PACX-1vQ7oVi7XJHV6NR-y2iDdyevYgSoAQ8L8aMG-azPe1wb0FQB9sR0axJvO-LL_SnwVHKiw2-RryOXUZ8x/pub?gid=555650706&single=true&output=csv',
    // Optional 3rd tab ("HERO") CSV URL for homepage hero carousel slides
    heroCsvUrl: 'https://docs.google.com/spreadsheets/d/e/2PACX-1vQ7oVi7XJHV6NR-y2iDdyevYgSoAQ8L8aMG-azPe1wb0FQB9sR0axJvO-LL_SnwVHKiw2-RryOXUZ8x/pub?gid=271019859&single=true&output=csv',
    // Optional 4th tab ("OFFER") CSV URL for the floating offer banner
    offerCsvUrl: 'https://docs.google.com/spreadsheets/d/e/2PACX-1vQ7oVi7XJHV6NR-y2iDdyevYgSoAQ8L8aMG-azPe1wb0FQB9sR0axJvO-LL_SnwVHKiw2-RryOXUZ8x/pub?gid=144894717&single=true&output=csv',
    requestTimeoutMs: 8000,
  },

  /**
   * Supabase Configuration (Catalogue, Likes, Feedback & Admin Auth)
   * -------------------------------------------------------------------------
   * Paste your Supabase Project URL and Public `anon` / publishable key here.
   * NEVER paste your `service_role` secret key in frontend JavaScript.
   */
  supabase: {
    url: 'https://upfotglabhpvxgoxxnlo.supabase.co',
    anonKey: 'sb_publishable_kYEEQlpIyiNVhtUzb-V5Fg_1p7PA2bV',
    visitorStorageKey: 'teefolk_visitor_id',
    requestTimeoutMs: 8000,
  },

  /**
   * Cloudinary Upload Configuration (Used by Admin Panel Only)
   * -------------------------------------------------------------------------
   * Create an UNSIGNED upload preset in Cloudinary Settings -> Upload:
   * - Restrict allowed formats to jpg, png, webp
   * - Restrict max file size (e.g. 10 MB)
   * - Set folder to 'teefolk'
   * NEVER place your Cloudinary API Secret in frontend JavaScript.
   */
  cloudinaryUpload: {
    cloudName: 'dwqq1jtzm',
    uploadPreset: 'teefolk_unsigned',
    folder: 'teefolk',
  },

  /**
   * Default Floating Offer (used until an OFFER Google Sheet tab is connected)
   */
  defaultOffer: {
    active: true,
    title: 'Launching Offer',
    message: '180 GSM Regular Tee ₹299 · 240 GSM Drop Shoulder ₹399',
  },

  /**
   * Business Contact Placeholders
   * -------------------------------------------------------------------------
   * IMPORTANT: Supply your real business details before going live.
   * - whatsappNumber: Digits only with country code, no '+' or spaces.
   *   Example for India (+91 98XXXXXXXX): '9198XXXXXXXX'
   * - instagramUrl: Full profile URL, e.g. 'https://instagram.com/yourhandle'
   */
  contact: {
    whatsappNumber: '919886289293',
    instagramUrl: 'https://www.instagram.com/teefolk.in?cnvx=MnBzc3B2Zzd2b2Vp',
  },

  /**
   * Caching Behaviour
   * -------------------------------------------------------------------------
   * Caches parsed catalogue data in localStorage for `ttlMs` milliseconds
   * to keep browsing fast and reduce repeated Google Sheets requests.
   * Append `?refresh=1` to any page URL to bypass cache immediately.
   */
  cache: {
    storageKey: 'teefolk_supabase_catalogue_v1',
    ttlMs: 2 * 60 * 1000, // 2 minutes
  },

  /**
   * Cloudinary Image Optimization Settings
   * -------------------------------------------------------------------------
   * Automatically injects `f_auto,q_auto,w_<size>` into Cloudinary `/upload/`
   * URLs so product grids never download huge original artwork files.
   */
  images: {
    cardWidth: 480,
    categoryWidth: 640,
    detailWidth: 1000,
    thumbWidth: 200,
    heroWidth: 1600,
    productPlaceholder: './assets/images/placeholders/product-placeholder.svg',
    categoryPlaceholder: './assets/images/placeholders/category-placeholder.svg',
    heroImage: './assets/images/placeholders/hero-editorial.svg',
  },
};

