# SpotOn-style POS · Kiosk · Backend

A touch-first restaurant POS that emulates the SpotOn register layout, built as a static web app
(GitHub Pages) with Supabase for menu + orders, and a ready-to-turn-on Square Terminal tap-to-pay bridge.
Seed menu = **Syren Harbour** (71 Water Street) SpotOn menu, standard prices.

**Live:** https://platinum00001.github.io/pos/

| Screen | URL | Who |
|---|---|---|
| Launcher (dropdown + big buttons, can remember the choice) | https://platinum00001.github.io/pos/ | anyone |
| **POS** register (staff PIN lock) | https://platinum00001.github.io/pos/pos/ | staff |
| **Kiosk** customer self-order | https://platinum00001.github.io/pos/kiosk/ | guests |
| **Backend** menu admin + orders + settings (manager PIN) | https://platinum00001.github.io/pos/admin/ | manager |

If the launcher auto-opens a remembered screen, add `?launcher` to the URL to get back to it.

## What it does
- **POS:** category column, color-coded item tiles, modifier popups (required/optional, min/max, price add-ons, item notes),
  ticket with qty +/−, modify, notes, remove; Dine-in/Takeout; **Standard / Happy Hour** price levels; open-price items
  (Open Food/Beer/Wine/Liquor/N/A Bev/Retail prompt for a price); 10% Community discount; 7% MA meals tax; **Hold / Recall**,
  **Send** (saves the ticket as *sent*), **Cash** (quick-cash buttons + change), **Charge Square**; **Print / Share** (and **Reprint**)
  for a customer receipt or kitchen ticket as a PDF — share sheet, system print dialog, or download — sized for 80 mm thermal paper
  (also fine on letter). A prompt appears after Pay and after Send (per-device Settings); Lock button.
- **Kiosk:** welcome screen, big tiles, same categories/modifiers (Bar + Open Items hidden), cart, Eat here/Take out + name,
  **Place order** → saved with `source = kiosk`, status *sent*, "pay at counter", with a receipt share/download on the thank-you screen; resets after 90 s idle.
- **Backend:** add/edit/delete categories (name, color, order, visible), items (price, happy-hour price, open price, active, sort,
  attached modifier groups), modifier groups and options; **Save menu to Supabase**; download/import `menu.json`;
  **Orders** list (POS + kiosk, filter by source, paid totals); device **Settings**; change manager PIN.
- **Installable PWA:** manifest + service worker (offline app shell and menu). In Chrome/Edge use *Install app*; on iPad use
  Share → *Add to Home Screen*. Opens fullscreen, landscape. If Supabase is unreachable the menu comes from the last cached
  copy or the bundled `menu.json`, and orders are kept on the device.

## Themes: Syren Harbour (branded) and Classic

There are two looks, kept in separate files so you can update either one without touching the other:

| Theme | File | What it is |
|---|---|---|
| **Syren Harbour** (default) | `css/theme-syren.css` | Navy, brass, ivory and a little berry. Playfair Display + Inter fonts, the Syren logo in the header, launcher, kiosk and receipts. All brand assets are referenced only from this file. |
| **Classic** | `css/theme-classic.css` | The original SpotOn-style look (dark slate with bright category colors). It loads no brand assets and no web fonts. |

Shared layout lives in `shared/styles.css` and the page CSS. Each theme file only adds rules scoped to `html.theme-syren` or `html.theme-classic`.

**Switching themes (per device, saved in localStorage `pos.settings.theme`):**
- **Backend → Settings → Theme (this device)**, then **Save device settings**. The page reloads in the new look.
- On the **launcher**, use the one-tap toggle **Look on this device: Syren Harbour | Classic**.
- In the URL, add `?theme=classic` or `?theme=syren` (for example `https://platinum00001.github.io/pos/pos/?theme=classic`). The choice is remembered on that device.
- To change the default for every device, edit `theme:` in `shared/config.js`. The inline script in each page's `<head>` also honors `window.POS_DEFAULT_THEME`.

**Item photos.** Photos show in both themes. To turn them off on one device, uncheck **Backend → Settings → Show item photos on tiles**; tiles then show text only. Open-price items always show a small line icon instead of a photo. A tile whose photo fails to load falls back to plain text.

**Adding or changing a photo.** In Backend → Menu, each item has a **Photo** field. Enter `assets/items/<id>.webp` or any `https://` image URL, then click **Save menu to Supabase**. Photos are stored in `pos_items.image`. To add a new image file, commit a square WebP (about 512 px, under 80 KB) to `assets/items/`. See the recipe in `docs/SETUP.md`, section 9.

The PWA icons and favicon (`icons/`) use the Syren mark in both themes, because a web manifest can't change per theme.

## Toast tablets (built-in Chrome)
Plain HTML/CSS/JS (ES2017, no build), older-Chromium fallbacks, no Play Services or install prompt needed. Open
`https://platinum00001.github.io/pos/pos/` (or `/kiosk/`) in Chrome on the Toast device and add a shortcut/bookmark.
See `docs/SETUP.md` §7 for tips (stay-open behaviour, Toast secure-network caveat) and §8 for printers.

## Change the PINs
- **Staff POS PIN (default `7171`)**: Backend → Settings → *Staff POS PIN* (saved on that tablet), or change `staffPin`
  in `shared/config.js` for every device.
- **Manager PIN for Backend (default `7171`)**: Backend → Settings → *Change manager PIN* (stored hashed in Supabase).
  Change it right away; anyone who knows it can edit the menu and read orders.

## Edit the menu
Backend → enter manager PIN → **Menu** / **Modifier groups** tabs → edit → **Save menu to Supabase**. POS and Kiosk pick it
up on their next load (refresh the page). To change the seed shipped with the site, edit `menu.json` (or use *Download menu.json*
and commit it). Brand name/tagline/tax/discount defaults live in `shared/config.js`.

## Data (Supabase)
Project **james-sites** (`oiousqgzqcjanikglkxl`), tables in `public` prefixed `pos_` so nothing else is touched:
`pos_categories, pos_items, pos_modifier_groups, pos_modifiers, pos_item_modifier_groups, pos_orders, pos_order_items, pos_settings`.
SQL is in `supabase/migrations/`. RLS: the public key can **read the menu** and **insert orders** only. Menu saves, order
status/payment updates, the orders list and PIN changes go through `SECURITY DEFINER` functions (`pos_admin_save_menu`,
`pos_finalize_order`, `pos_admin_list_orders`, `pos_change_manager_pin`) that check the manager PIN where needed.
Only the public publishable key is in the repo. **This is a staff prototype**: anyone with the URL could insert junk orders.

## Square card payments (Pay by card, Apple/Google Pay, card on file, Square app)
Charge opens a chooser: **Pay by card** (Square's secure card form + Apple Pay / Google Pay), **Card on file**, **Square app (Reader)** and **Square Terminal**.
All card options stay off until the Square keys are set. Setup, values to collect and fees: `docs/SETUP.md` §10. Preview the screens with `?sqmock=1`.

## Turn on Square tap-to-pay (Square Terminal)
Until this is done, **Charge Square** saves the order as *pending payment* and shows a "not connected" screen with a
*Mark paid (card)* button.
1. **Square Developer app:** go to https://developer.squareup.com/apps → *Create app*. Open it → *Credentials* → switch to
   **Production** → copy the **Production access token** (or build OAuth later). Find your **Location ID** under *Locations*.
2. **Pair the Square Terminal:** create a device code (Devices API):
   ```bash
   curl https://connect.squareup.com/v2/devices/codes -X POST \
     -H "Authorization: Bearer $SQUARE_ACCESS_TOKEN" -H "Square-Version: 2025-01-23" -H "Content-Type: application/json" \
     -d '{"idempotency_key":"pair-1","device_code":{"product_type":"TERMINAL_API","location_id":"YOUR_LOCATION_ID","name":"Counter"}}'
   ```
   On the Terminal: *Settings → Device → Pair for Terminal API* (sign out of the Square POS app first) and type the `code`.
   Then `GET /v2/devices/codes/{id}` and copy `device_id` once status is `PAIRED`.
3. **Set secrets and deploy the Edge Function** (Supabase CLI, logged in):
   ```bash
   supabase link --project-ref oiousqgzqcjanikglkxl
   supabase secrets set SQUARE_ACCESS_TOKEN=EAAA... SQUARE_DEVICE_ID=... SQUARE_LOCATION_ID=... SQUARE_ENV=production
   supabase functions deploy square-terminal-checkout
   ```
   (Use `SQUARE_ENV=sandbox` and sandbox credentials to test first; sandbox has test device IDs.)
4. **Enable it in the app:** set `squareEnabled: true` in `shared/config.js` (all devices) or tick *Square Terminal enabled*
   in Backend → Settings (one device). Now **Charge Square** creates an itemized Square order, pushes it to the Terminal
   (tip on screen), polls until `COMPLETED`, and marks the POS order paid. Cancel on the POS cancels the Terminal checkout.

Never commit the Square token or the Supabase service-role key; they only live in Supabase secrets.

## Placeholders to confirm (not captured from SpotOn)
| What | Placeholder |
|---|---|
| French Fries Add (wings, wraps) | +$3.00 |
| Protein Add On: Grilled Chicken / Jerk Chicken / Shrimp | +$6 / +$6 / +$8 |
| Sandwiches Add Ons: Cheese / Bacon / Avocado / Fried Egg | +$1 / +$2 / +$2 / +$2 (option names guessed) |
| Wings Sauce Choice options | Buffalo, BBQ, Jerk, Garlic Parm, Plain ($0, names guessed) |
| Liquor Mixers options | Coke, Diet Coke, Sprite, Ginger Ale, Tonic, Soda, Cranberry, OJ, Pineapple ($0, guessed) |
| Happy Hour prices | Well/Schnapps $4, Hennessy/Baileys/Pineapple Upside Down $9 (= $1 off, guessed) |
| Tax rate | 7% (MA 6.25% + 0.75% local meals tax) — confirm for the town |

## Files
`index.html` launcher · `pos/` register · `kiosk/` self-order · `admin/` backend · `shared/` config, core logic, styles ·
`menu.json` seed · `manifest.json`, `sw.js`, `icons/` PWA · `supabase/` migrations + Edge Function · `docs/SETUP.md` native-app packaging notes.
