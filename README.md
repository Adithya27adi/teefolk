# TEEFOLK — Streetwear Design Catalogue

A lightweight, mobile-first, dark editorial streetwear design catalogue built with **HTML5**, **Vanilla JavaScript (ES6+)**, **Custom CSS**, **Google Sheets (public CSV)**, **Cloudinary**, and **GitHub Pages**.

No build step, no backend server, no frameworks, and no shopping cart or checkout.

---

## 1. Project Folder Structure

```text
teefolk/
├── index.html                        # Homepage (Hero, Featured Collections, Recent Designs, Categories, Brand Intro)
├── collections.html                  # Dynamic list of all active collections
├── category.html                     # Category / All Designs grid with search & category filtering
├── product.html                      # Product detail view (2-image gallery, specs, Buy on WhatsApp, related designs)
├── about.html                        # Brand identity & direct WhatsApp / Instagram links
├── 404.html                          # Editorial 404 + static route redirector (/category/<slug>, /product/<id>)
├── robots.txt                        # Search engine crawl rules
├── sitemap.xml                       # Static sitemap (update domain before publishing)
├── README.md                         # Setup, maintenance, and deployment guide
├── data/
│   └── fallback-products.json        # Local fallback catalogue used if Google Sheets is not configured or unreachable
└── assets/
    ├── css/
    │   ├── style.css                 # Design tokens, dark editorial palette, typography, base layout
    │   ├── components.css            # Navbar, hero, cards, gallery, toolbar, states, footer
    │   └── responsive.css            # Mobile-first breakpoints & reduced-motion support
    ├── js/
    │   ├── config.js                 # Central config (Google Sheets CSV URLs, WhatsApp number, Instagram URL, cache TTL)
    │   ├── catalogue.js              # CSV parser, data validation, localStorage caching, JSON fallback
    │   ├── cloudinary.js             # Responsive Cloudinary URL optimizer (f_auto, q_auto, width limits) & fallbacks
    │   ├── whatsapp.js               # Central URL-encoded wa.me enquiry generator
    │   ├── filters.js                # Search and category filtering helpers
    │   ├── products.js               # Safe DOM renderers for cards, skeletons, and empty/error states
    │   └── app.js                    # Shared navigation, drawer, footer hydration & page controllers
    └── images/
        ├── logo.svg                  # TEEFOLK wordmark
        ├── favicon.svg               # Browser tab icon
        └── placeholders/
            ├── hero-editorial.svg    # Default hero artwork
            ├── category-placeholder.svg
            └── product-placeholder.svg
```

---

## 2. Setting Up Google Sheets

1. Create a new Google Spreadsheet (keep editing access restricted **only to you**).
2. Create two tabs with the **exact** column headers in Row 1:

### Tab 1: `CATEGORIES`
| category_id | category_name | slug | description | image_url | active |
| :--- | :--- | :--- | :--- | :--- | :--- |
| CAT001 | Gothic | gothic | Distressed monochrome typography... | https://res.cloudinary.com/... | TRUE |
| CAT002 | Mythology | mythology | Reimagined folklore... | https://res.cloudinary.com/... | TRUE |

### Tab 2: `PRODUCTS`
| product_id | product_name | category_id | description | image_1 | image_2 | active |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| TEE001 | Dark Warrior | CAT001 | 240 GSM heavyweight boxy fit tee... | https://res.cloudinary.com/... | https://res.cloudinary.com/... | TRUE |

3. **Publish each tab as a read-only CSV:**
   - In Google Sheets, go to **File → Share → Publish to web**.
   - Under *Link*, select the **CATEGORIES** tab and change *Web page* to **Comma-separated values (.csv)**.
   - Click **Publish** and copy the generated `.csv` URL.
   - Repeat for the **PRODUCTS** tab and copy its `.csv` URL.
4. Open [`assets/js/config.js`](assets/js/config.js) and paste the two URLs into:
   - `sheets.categoriesCsvUrl`
   - `sheets.productsCsvUrl`
5. Also add your WhatsApp number (digits with country code, e.g. `9198XXXXXXXX`, no `+` or spaces) and Instagram URL in `contact.whatsappNumber` and `contact.instagramUrl` inside [`assets/js/config.js`](assets/js/config.js).

> **Security Note:** Never share your Google Sheet *Edit* link, and never put private API keys or credentials in any JavaScript file. Published CSV URLs are public, read-only views of your catalogue.

---

## 3. Uploading Product Images to Cloudinary

1. Log in to your Cloudinary account and open **Media Library**.
2. Upload **two images** per design (front/back or flatlay/model).
3. Copy the **Delivery URL** for each image (it should look like `https://res.cloudinary.com/<cloud-name>/image/upload/v123456/teefolk/tee001-1.jpg`).
4. Paste the two URLs into `image_1` and `image_2` in your `PRODUCTS` sheet.
5. **Automatic optimization:** [`assets/js/cloudinary.js`](assets/js/cloudinary.js) automatically injects `f_auto,q_auto,w_<size>,c_limit` into Cloudinary `/image/upload/` URLs:
   - Product grid cards load `w_640` thumbnails (plus `400w` / `640w` `srcset`).
   - Category cover cards load `w_800` thumbnails.
   - Product detail pages load `w_1200` high-resolution previews.
   - Gallery thumbnails load `w_240`.

---

## 4. Managing Products, Categories & Hero Slides (Custom Admin Panel)

The live catalogue is powered by **Supabase** (`categories`, `products`, `hero_slides`, `site_offers`) and managed through the dedicated Admin Panel at **`admin.html`**.

- **Add / Edit / Delete products:** Open `admin.html`, sign in with your authorized Supabase admin account, and use the **Products** tab (supports multiple Cloudinary images, quality/offer pricing tiers, colors, sizes, stock status, and active toggles).
- **Manage categories:** Use the **Categories** tab to create, edit, or activate/deactivate collections. Active categories appear automatically in the storefront navigation and filters.
- **Deactivate items:** Toggle **Active** off instead of deleting if you want to preserve product IDs and existing customer likes.
- **Immediate refresh:** Storefront pages cache the Supabase catalogue for 2 minutes in `localStorage`. Saving changes in `admin.html` invalidates the local cache; visitors can also append `?refresh=1` to any URL.

---

## 4b. Setting Up Supabase & Admin Authentication

1. Open **Supabase → SQL Editor → New Query**, paste the contents of [`supabase/schema.sql`](supabase/schema.sql), and click **Run**.
   - This creates `admin_users`, `categories`, `products`, `hero_slides`, `site_offers`, `product_likes`, `customer_feedback`, RLS policies (`is_admin()`), `get_like_summary` / `toggle_product_like` RPCs, and explicit `GRANT` permissions.
2. Create an administrator user in **Supabase → Authentication → Users → Add user** (Email + Password), copy their **User UID**, and run in SQL Editor:
   ```sql
   INSERT INTO public.admin_users (user_id, email)
   VALUES ('<PASTE_USER_UID_HERE>', 'admin@teefolk.in');
   ```
3. Verify `supabase.url` and `supabase.anonKey` (publishable key only — never `service_role`) in [`assets/js/config.js`](assets/js/config.js).
4. For direct image uploads in `admin.html`, create an **Unsigned Upload Preset** in **Cloudinary → Settings → Upload → Upload presets** (restricted to images/folder `teefolk`) and set `cloudinaryUpload.cloudName` and `cloudinaryUpload.uploadPreset` in [`assets/js/config.js`](assets/js/config.js).

---

## 5. GitHub Pages Deployment

1. Create a new GitHub repository (e.g. `teefolk-catalogue`) and push all files in this folder to the `main` branch.
2. In your GitHub repository, go to **Settings → Pages**.
3. Under **Build and deployment → Source**, choose **Deploy from a branch**.
4. Select branch **`main`** and folder **`/ (root)`**, then click **Save**.
5. Wait 1–2 minutes; GitHub will publish your site at `https://<your-username>.github.io/<repo-name>/`.

---

## 6. Custom Domain & DNS Configuration

Before finalizing DNS records, confirm whether you want to use a **root/apex domain** (e.g. `teefolk.in`) or a **`www` subdomain** (e.g. `www.teefolk.in`).

1. In GitHub **Settings → Pages → Custom domain**, enter your chosen domain and click **Save** (this creates a `CNAME` file in your repo).
2. At your domain registrar's DNS panel, configure **one** of the following:
   - **Option A — Root/Apex domain (e.g. `teefolk.in`):**
     Add four `A` records pointing `@` to GitHub Pages IP addresses:
     - `185.199.108.153`
     - `185.199.109.153`
     - `185.199.110.153`
     - `185.199.111.153`
     *(Optional)* Add a `CNAME` record for `www` pointing to `<your-username>.github.io`.
   - **Option B — `www` subdomain (e.g. `www.teefolk.in`):**
     Add a `CNAME` record for `www` pointing to `<your-username>.github.io`.
3. Once DNS propagates, return to **Settings → Pages** and check **Enforce HTTPS**.
4. Update `site.publicBaseUrl` in [`assets/js/config.js`](assets/js/config.js), [`sitemap.xml`](sitemap.xml), and [`robots.txt`](robots.txt) with your live HTTPS domain.

---

## 7. Testing Checklist

- [ ] **Local / Staging:** Serve over HTTP (e.g. `python -m http.server 8080`) and verify all 5 pages load with zero console errors.
- [ ] **Responsive Layouts:** Test on small Android (360px), large Android (412px), iPhone (390px), Tablet (768px), and Desktop (1280px+).
- [ ] **Navigation:** Verify mobile drawer opens/closes cleanly, `Escape` closes it, and active page links are highlighted.
- [ ] **Google Sheets & Fallback:** Verify live CSV loads when configured, and verify `data/fallback-products.json` loads with a graceful banner if CSV URLs fail.
- [ ] **Inactive Filtering:** Set one category and one product to `FALSE` in the sheet and confirm neither appears on the site.
- [ ] **Search & Filtering:** Test searching by design name and by product ID (e.g. `TEE001`), and verify the empty state renders when no results match.
- [ ] **Product Gallery:** Open a product detail page, switch between Image 1 and Image 2, and confirm both load cleanly.
- [ ] **WhatsApp Enquiry:** Click **Buy on WhatsApp** and verify the pre-filled message includes Product Name, Product ID, Category, and the exact Product URL.
- [ ] **Direct URLs & 404:** Test direct refresh on `category.html?slug=gothic`, `product.html?id=TEE001`, `/category/gothic`, and an invalid path `/does-not-exist`.

