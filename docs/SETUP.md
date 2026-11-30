# Setup notes (keep for later packaging)

Everything needed to rebuild, host, and later wrap this POS as an installable Android / iOS app.

## 1. Current architecture
- **Frontend:** plain HTML/CSS/JS, no build step. Hosted on GitHub Pages from `main` branch root
  (repo `platinum00001/pos` → https://platinum00001.github.io/pos/). All paths are relative, so it also works from any subpath,
  a local web server (`python3 -m http.server`), or inside a Capacitor WebView.
- **Routes:** `/` launcher · `/pos/` register · `/kiosk/` self-order · `/admin/` backend.
- **Config:** `shared/config.js` (brand, Supabase URL + publishable key, tax, discount, staff PIN, `squareEnabled`, kiosk options).
  Per-device overrides are stored in `localStorage` key `pos.settings` (Backend → Settings).
- **Data:** Supabase project `james-sites` (`oiousqgzqcjanikglkxl`, us-east-1), `public.pos_*` tables, migrations in
  `supabase/migrations/`. Offline fallback: `localStorage` (`pos.menuCache`, `pos.orders`, `pos.held`) + bundled `menu.json`.
- **Payments:** Supabase Edge Function `supabase/functions/square-terminal-checkout` (Square Orders API + Terminal API).
  Not deployed yet; needs `SQUARE_ACCESS_TOKEN`, `SQUARE_DEVICE_ID`, `SQUARE_LOCATION_ID` (+ optional `SQUARE_ENV`).
- **PWA:** `manifest.json` (fullscreen, landscape, icons in `icons/`), `sw.js` (network-first, offline shell cache).
  Bump `VERSION` in `sw.js` when you want to force-refresh cached files.

## 2. Re-creating the backend from scratch
1. New Supabase project (or reuse one) → SQL editor → run the files in `supabase/migrations/` in order.
2. Seed the menu: open `/admin/`, PIN `7171`, *Load bundled menu.json*, *Save menu to Supabase*.
3. Put the project URL and **publishable/anon** key in `shared/config.js`. Never the service-role key.
4. Change the manager PIN in Backend → Settings.

## 3. Installable PWA (today, no app store)
- **Android tablet (Chrome):** open the site → ⋮ → *Install app* / *Add to Home screen*. For a locked counter tablet use Android
  *Screen pinning* (Settings → Security → App pinning) or a kiosk launcher (e.g. Fully Kiosk Browser) pointed at `/pos/` or `/kiosk/`.
- **iPad (Safari):** Share → *Add to Home Screen*. For a guest kiosk use *Guided Access* (Settings → Accessibility).
- **Windows/Chromebook:** Chrome/Edge → *Install*.

## 4. Packaging as a native Android / iOS app (Capacitor)
Capacitor wraps the same web files in a native shell; nothing in the app needs to change.
```bash
# on a dev machine with Node 20+, Android Studio and (for iOS) Xcode on a Mac
git clone https://github.com/platinum00001/pos.git && cd pos
npm init -y
npm i @capacitor/core @capacitor/cli @capacitor/android @capacitor/ios
mkdir -p www && cp -r index.html manifest.json menu.json sw.js shared pos kiosk admin icons www/
npx cap init "Syren POS" com.syrenharbour.pos --web-dir=www
npx cap add android && npx cap add ios
npx cap sync
npx cap open android   # build/run APK or AAB from Android Studio
npx cap open ios       # build/run from Xcode (needs Apple Developer account to ship)
```
Notes:
- Lock orientation to landscape: Android `AndroidManifest.xml` → `android:screenOrientation="sensorLandscape"` on the activity;
  iOS target → *Deployment Info* → landscape only.
- Supabase calls are plain HTTPS; no extra plugins needed. The service worker is ignored in the native WebView (fine).
- Alternative that always loads the live site: set `server.url` to `https://platinum00001.github.io/pos/` in `capacitor.config.json`
  (simpler updates, but needs internet to launch).
- Android sideload: build an APK (*Build → Build APK(s)*), then `adb install app-release.apk`. Play Store needs an AAB and a developer account.

## 5. Card payments in a native app
- **Square Terminal (current design):** works the same from web, PWA, or native app because the Terminal is a separate device
  reached via the Edge Function. Recommended.
- **Square Mobile Payments SDK** (tap on the phone/tablet itself or a Square Reader over Bluetooth): requires a native app
  (Android/iOS SDK, there is no web version), a Square application ID + OAuth/access token, location ID, and a Capacitor plugin
  bridging `startPayment`. Square approval rules apply (Mobile Payments SDK is GA since Feb 2025). Use this only if you want to
  drop the separate Terminal. Docs: https://developer.squareup.com/docs/mobile-payments-sdk
- **Square POS API app-switch** (open the Square Point of Sale app with an amount): fallback option, less itemized.

## 6. Running on Toast hardware (research, Nov 2026)
Summary: Toast devices (Flex, Go, Elo) run a locked Android with the **Toast Guardian** MDM. The supported way to run your own
app is to have Toast switch your account to **Self-Managed Devices**; a plain website can also be opened in the device's
Chrome browser. See the parent report for full sources. Key points:
- Toast *Self-Managed Devices* (SMD): Toast relaxes Guardian so you can install your own APKs and use Developer Options.
  Eligible: Toast Go 2, Go 3 (not PTS/international/FreedomPay units), Elo V3/V4, Toast Flex 3, Flex 14", Flex 22".
  You request it from Toast Customer Care/your CSM and accept PCI responsibility; apps you install can void the hardware warranty
  for failures they cause. https://support.toasttab.com/en/article/Self-Managed-Devices-Overview
- No Google Play Services on Toast devices, so apps that need GMS may not work (this PWA / a Capacitor build doesn't need GMS).
- The built-in browser on Toast POS devices can't be hidden and is used for Toast Web; staff report using Chrome shortcuts to web apps,
  but the device returns to the Toast app periodically and Toast-managed secure networks may only allow toasttab.com traffic.
- Toast API access for an own-restaurant app: "custom integration" (approved by Toast) or self-service Standard API access (read-only).

## 7. Using it on Toast tablets via the built-in Chrome (chosen option)
The app is plain HTML/CSS/JS with no build step, written to run on older Chromium (ES2017 syntax only: no `?.`, `??`,
object spread, or optional catch; no CSS `inset`; a fallback for missing flexbox `gap` on Chrome < 84). It needs no Google
Play Services, no install prompt, and no special permissions: only HTTPS access to `platinum00001.github.io` and
`oiousqgzqcjanikglkxl.supabase.co`.

**Open it**
1. On the Toast device open the built-in **Chrome** browser (Toast keeps it on the device for Toast Web).
2. Go straight to the screen you want so staff skip the launcher:
   - Register: `https://platinum00001.github.io/pos/pos/`
   - Kiosk: `https://platinum00001.github.io/pos/kiosk/`
   - Backend: `https://platinum00001.github.io/pos/admin/`
   Or open `https://platinum00001.github.io/pos/`, pick a screen, and tick *Remember my choice*.
3. Turn the tablet to landscape. If Chrome's address bar takes up room, use ⋮ → *Add to Home screen* (if Toast allows it) so it
   opens without browser chrome. Otherwise just keep the tab open.

**Pin a shortcut**
- Chrome new-tab page → *Add shortcut* → name "POS", URL above. Or bookmark it (☆) and turn on *Show bookmarks* on new tabs.
- If ⋮ → *Add to Home screen* / *Install app* is offered, use it; the app has a manifest and icons. If it isn't offered (common on
  Toast's locked builds), the shortcut/bookmark works the same.

**Keep it open in the background**
- Toast devices are reported to jump back to the Toast app about every 5 minutes. The POS state survives this: the current
  ticket, held orders, and settings live in the browser's localStorage, and sent/paid orders are already in Supabase. Switch
  back to Chrome with the recent-apps button and the tab is where you left it (a reload, if Chrome does one, keeps held orders
  and the menu cache; an unsent, unheld ticket is lost, so tap **Hold** or **Send** before leaving the screen).
- Don't close the tab; leave Chrome in recent apps. The service worker caches the app so a reload works even if Wi-Fi drops.
- Offline: menu comes from cache, orders are kept on the tablet (marked "this device only" in Backend → Orders) and are **not**
  auto-uploaded later in this prototype.

**Caveats**
- On a **Toast-managed secure network** Toast says devices "can only run toasttab.com traffic", so github.io/supabase.co may be
  blocked. If the page won't load, use a separate Wi-Fi/VLAN for this, or ask Toast/your network provider to allow those two hosts.
- Toast says payments may pause if unsupported apps are on the terminal; a website in Chrome is not an installed app, but don't
  install APKs on a Toast-managed device.
- The Toast built-in card reader cannot be used by this app. Card payments go through a Square Terminal (see README).
- Chrome version: check it at `chrome://version` on the device. Anything Chrome 61+ should work; Chrome 80+ is ideal.

## 8. Printing (receipts and kitchen tickets)

**What works now (PDF share + system print, Toast-Chrome friendly)**

The app builds a real PDF for each ticket, sized for 80 mm thermal paper (72 mm printable area). The same file also prints fine on letter paper (it sits in the top-left). There are two documents:

- **Customer receipt** — logo (Syren theme only), store name, address, ticket number, time, dine-in/takeout, items and modifiers, subtotal, discount, tax, tip, total, and payment method (cash/change, card, Square).
- **Kitchen ticket** — large ticket number, table/name, dine-in or takeout, items with modifiers and `** notes **`, no prices, large type.

**When the prompt appears**

- After **Cash**, **Charge Square** (including the “mark paid” stub), or **Send** to kitchen, a Print / Share prompt is shown (per-device, on by default).
- Buttons: *Print / Share receipt*, *Print / Share kitchen ticket*, *Print (system dialog)*, *Download PDF*, *Skip* (after payment this is *Skip — New order*; on the kiosk it is *Done*).
- **Print** on the ticket and **Reprint** (current ticket, or the last sent/paid ticket if the ticket is empty) open the same prompt.
- The kiosk thank-you screen offers receipt share/download after *Place order*.
- Backend → Settings (this device only):
  - *Prompt to print / share after payment*
  - *Prompt to print / share on Send*
  - *Default document* (receipt or kitchen ticket — this is the highlighted button, and what system print / download use)
  - *Auto-print kitchen chit on Send* and *Auto-print receipt when paid* — these only fire when the matching prompt is turned **off**, so two dialogs don’t stack
  - *Kiosk: also auto-print an order slip* after placing an order (in addition to the thank-you share buttons)

**Share, print, and download — what each button does**

1. **Print / Share receipt** or **Print / Share kitchen ticket** (tap required — the share sheet cannot open by itself):
   - If the browser supports sharing files (`navigator.canShare({ files })`), the native share sheet opens with the PDF. Pick a printer app, AirPrint, email, Messages, etc.
   - If share isn’t available, or sharing fails (except when you cancel the sheet), the **system print dialog** opens (`window.print()` of a print-styled 80 mm layout).
   - If that also fails, the PDF is **downloaded**.
2. **Print (system dialog)** always opens the browser/OS print dialog for the default document.
3. **Download PDF** saves the default document (receipt or kitchen ticket, per Settings) as a `.pdf` you can open and share later.

**Device-side setup (do this once on each phone or tablet)**

Phone, tablet, and the POS computer must be on the **same Wi-Fi** as the printer (guest networks that isolate devices will not work).

- **Android (personal phone or tablet):**
  1. Install your printer’s **Print Service** plugin or brand app from the Play Store, then enable it under Settings → Connected devices → Connection preferences → Printing (wording varies by phone). Common options:
     - **Mopria Print Service** or the built-in **Default Print Service** — works with most IPP/Mopria/Wi-Fi printers.
     - **Epson** — Epson iPrint and/or *Epson Print Enabler* / TM Print Assistant / ePOS Print Service (for TM thermal printers).
     - **Star** — Star Print Service / Star Quick PRNT (TSP/mC-Print).
     - **Brother** — Brother iPrint&Scan / Print Service Plugin.
  2. Open the plugin or app, wait until it finds the printer, and print a test page.
  3. In the POS: after Pay or Send, tap **Print / Share receipt** (or kitchen ticket). In the share sheet, choose the printer app, Mopria, or *Print*. You can also use **Print (system dialog)** and pick the same printer, or **Download PDF** and open it in the brand app.

- **iOS (iPhone / iPad):**
  1. For AirPrint printers: after Pay or Send, tap **Print / Share**, then *Print*, and pick the printer. *Print (system dialog)* also works in Safari.
  2. If the printer is not AirPrint (some Epson/Star/Brother thermal models), install the brand app (Epson iPrint, Star Quick PRNT, Brother iPrint&Scan). Use **Print / Share** or **Download PDF** and open/share the file in that app.
  3. Add the POS to the Home Screen (Share → *Add to Home Screen*) if you want it fullscreen; share still works from there.

- **Toast tablet / Toast Chrome:**
  Toast Guardian usually **blocks installing** Play Store print-service plugins, and Toast’s own receipt/kitchen printers stay paired to the Toast app — Chrome cannot use them. The share sheet may also be missing or limited in Toast’s locked browser.
  Fallbacks that still work: **Print (system dialog)** if Android’s default print service already sees a network IPP/Mopria printer, and **Download PDF** (then open the file on a phone that *can* reach the printer, or email/AirDrop it). For reliable silent kitchen printing on Toast hardware, use a Square Terminal receipt or a later CloudPRNT / Server Direct Print queue (below).

Browsers cannot print silently in the background. Someone taps a button each time (Chrome kiosk-printing flags exist on desktop Chrome only, not Android).

**Later options**

- **ESC/POS network printers (Epson TM-m30/T88, Star TSP143IV etc.):** silent, instant printing.
  - *Epson ePOS-Print / Server Direct Print* and *Star WebPRNT / CloudPRNT*: the printer itself accepts XML/HTTP jobs. WebPRNT/ePOS
    from the browser need the printer on the same LAN with HTTPS + CORS set up on the printer; **CloudPRNT / Server Direct Print**
    is easier: the printer polls a URL. Plan: a Supabase Edge Function `print-queue` that returns pending jobs from a `pos_print_jobs`
    table (written on Send/Pay) in Star/Epson format; the printer polls it every few seconds. No device app needed, works with Toast Chrome.
  - Raw ESC/POS on TCP 9100 needs a native app or a small local bridge (Raspberry Pi/PC running a print relay); not possible from Chrome.
- **Native app (Capacitor):** use an ESC/POS plugin (Bluetooth/USB/TCP) for silent printing; see section 4.
- **Square Terminal receipts:** when Charge Square is enabled, the Terminal shows its receipt screen (email/SMS receipt, and the
  Terminal's built-in printer prints a paper receipt) because the Edge Function sends `skip_receipt_screen: false`; with an itemized
  Square order (`show_itemized_cart`) the receipt lists the items. Kitchen tickets can also come from Square if you later route orders
  to a Square KDS / kitchen printer configured in Square Dashboard (requires the order to be created in Square with fulfillment details).

## 9. Themes, brand assets and item photos

**Theme loading.** An inline script in each page's `<head>` chooses the theme. It checks `?theme=`, then `pos.settings.theme` in localStorage, then `POS_DEFAULT_THEME`, then falls back to `syren`. It adds `theme-<name>` to `<html>` and loads `css/theme-<name>.css`. Both theme files are precached by `sw.js`; bump `VERSION` there when you change them. Item photos are not precached. They load lazily and are cached at runtime in `pos-img-v1` (cache-first).

**Brand palette (Syren theme):** navy `#0a1520` / `#0f1d2b` / `#16293b`, brass `#c9a45c` / `#e3c78c`, ivory `#fbf8f2`, cream `#f7f1e6`, rope `#8a5a35`, coffee `#3b2416`, berry `#a3313b`. Fonts: Playfair Display (display, serif) and Inter (UI, sans), both from Google Fonts.

**Brand files:**
- `assets/brand/`: logo (160/320 WebP, 320 PNG for receipts) and a 512 medallion.
- `icons/`: icon-192/512, maskable-192/512, apple-touch-icon, favicon.ico/32/64.

The logo was recreated from the coffee-cup logo photo. Master files are in the "POS Bot" Google Drive folder, under Brand.

**Item photo recipe (to keep new photos matching):**
1. Generate a square (1:1) image. Use two style references: a real Syren photo on the steel bar (for example the fried chicken sandwich) and a crop of the bar/window background.
2. Use this prompt: *"Professional restaurant food photograph: {dish, its listed components, and the plate/bowl/basket}, sitting on a brushed stainless-steel bar counter in a bright waterfront restaurant. Match the reference photos exactly in setting and light: softly blurred background (shallow depth of field) with large daylight windows, a dark wood bar rail and an overhead hanging glass rack; natural soft window daylight, gentle reflections on the steel counter; 3/4 eye-level angle about 30 degrees; the dish centered and filling the middle 55 percent of the square frame. Appetizing, realistic, high detail, no text, no logos, no people, no hands."*
   For drinks, say "bar drink photograph", use an angle of about 20°, and add "no bottles".
3. Export a 512×512 WebP at quality 80 or lower, under 80 KB. Name it after the item id (`assets/items/<id>.webp`) and keep a 1024 px JPG master in Drive.
4. Set the item's Photo field in Backend and save to Supabase.

Real photos always beat generated ones. Drop a real photo in with the same crop and size whenever you have one.

## 10. Square card payments from any browser (Pay by card, Apple Pay / Google Pay, card on file, Square app hand-off)

**How it works.** Charge → **Pay by card** opens Square's Web Payments SDK card form (an iframe hosted by Square) plus Apple Pay /
Google Pay buttons where the device supports them. The browser turns the card into a one-time token; our code never sees the card
number. The token goes to the Supabase Edge Function **`square-payment`**, which (1) creates an itemized Square Order (ad-hoc line
items with modifiers, discount, 7% meals tax), (2) calls CreatePayment with the token, `order_id`, tip and idempotency key
`<POS order id>-<attempt>`, (3) writes `square_payment_id`, `square_order_id`, `payment_status`, `card_brand`, `card_last4`,
`receipt_url`, `paid_at` onto `pos_orders`. Declines come back with a plain-English reason (e.g. "Security code (CVV) didn't match")
and the order stays open for another try. After approval the usual Print / Share prompt appears.
Other Charge options: **Card on file**, **Square app (Reader)** and **Square Terminal** (§ README). Cash is unchanged.
Kiosk: optional **Pay now by card** (card form + wallets only, no saved cards).

Nothing is live until the values below are set; until then the card options are greyed out with "Needs Square keys".
Test the screens any time with **`?sqmock=1`** on the POS or kiosk URL (TEST MODE badge, nothing is charged; `?sqmock=0` turns it off).

### 10.1 Values James needs to get (Square Developer Dashboard)
1. Sign in at https://developer.squareup.com/apps with the Square account that owns Syren Harbour → **Create app** (name it "Syren POS").
2. Top of the app page: toggle **Sandbox / Production**. Do sandbox first, then repeat for production.
3. **Credentials** page:
   - **Application ID** (`sandbox-sq0idb-…` in sandbox, `sq0idp-…` in production) → public, goes in config as `squareAppId`.
   - **Access token** (sandbox token shown there; production: *Show* under Production access token) → SECRET → Supabase secret `SQUARE_ACCESS_TOKEN`.
4. **Locations** page (left menu): copy the Location ID for *Syren Harbour – 71 Water Street* (`L…`) → config `squareLocationId`
   **and** Supabase secret `SQUARE_LOCATION_ID`. (Sandbox has its own "Default Test Account" location ID.)
5. Sandbox testing needs the sandbox test seller: Dashboard → **Sandbox test accounts** → open it once so the location exists.
   Test cards: https://developer.squareup.com/docs/devtools/sandbox/payments (e.g. Visa 4111 1111 1111 1111, any future date, CVV 111, ZIP 12345;
   declines: CVV 911 → CVV_FAILURE, ZIP 99999 → ADDRESS_VERIFICATION_FAILURE, card 4000 0000 0000 0002 → GENERIC_DECLINE; full list on that page).

### 10.2 Turn it on
```bash
# secrets (Supabase dashboard → Project james-sites → Edge Functions → Secrets, or CLI):
supabase secrets set SQUARE_ACCESS_TOKEN=EAAA... SQUARE_LOCATION_ID=L... SQUARE_ENV=sandbox --project-ref oiousqgzqcjanikglkxl
supabase functions deploy square-payment --no-verify-jwt --project-ref oiousqgzqcjanikglkxl   # already deployed; redeploy after edits
```
Then in `shared/config.js` (all devices) or Backend → Settings → *Square card payments* (one device):
`cardEnabled: true`, `squareEnv: "sandbox"`, `squareAppId: "sandbox-sq0idb-…"`, `squareLocationId: "L…"`.
Backend → Settings → **Test Square connection** should say *Connected · sandbox · location L…*.
Going live = production Application ID + production token + production Location ID, `SQUARE_ENV=production`, `squareEnv: "production"`.
The browser env and `SQUARE_ENV` must match (a sandbox token can't charge a production card token and vice versa).

The `square-payment` function runs with `verify_jwt` off (the site uses the new `sb_publishable_` key, which isn't a JWT). It protects itself:
amounts must equal the saved `pos_orders.total`, an order with a Square payment can't be charged twice, and every customer /
card-on-file action requires the **manager PIN** (checked server-side against `pos_settings`, same PIN as Backend).

### 10.3 Card on file
Charge → **Card on file** (or "Customer / saved cards" inside Pay by card): find the customer by full phone or email in Square
Customers, or add them. Saved cards show as "Charge Visa •••• 1111 12/29". To save a new card, tick **Save this card for next time
(customer agrees)** before paying: the card is tokenized with intent `CHARGE_AND_STORE` and stored on the Square customer after the
payment succeeds. Only ask with the customer's OK (Square's rules require their consent). Apple Pay / Google Pay can't be saved.

### 10.4 Apple Pay domain verification (one-time, needed for the Apple Pay button)
Apple verifies the **domain**, and our site is a project page at `platinum00001.github.io/pos/`, so the file must sit at the
**domain root**: `https://platinum00001.github.io/.well-known/apple-developer-merchantid-domain-association`.
1. Square Developer Dashboard → your app → **Apple Pay** (sandbox and production each) → **Add domain** → `platinum00001.github.io`
   → download the verification file.
2. Create (or use) the GitHub repo **`platinum00001/platinum00001.github.io`** (the user site). Add the file at
   `.well-known/apple-developer-merchantid-domain-association` (no extension) **and** an empty `.nojekyll` file at the repo root
   (otherwise GitHub Pages hides dot-folders). Enable Pages on `main`.
3. Back in the dashboard click **Verify**. Apple Pay then shows in Safari on iPhone/iPad/Mac with a card in Wallet.
   (If you later move to a custom domain, e.g. `pos.syrenharbour.com`, verify that domain instead.)
Google Pay needs no domain step (it appears in Chrome/Android when the customer has a card saved in Google Pay).
Safari's **camera card scan** works inside the Square card field on iPhone/iPad automatically (tap the card number field → *Scan Card*).

### 10.5 Square app (Reader) hand-off — Square Point of Sale API
For an Android phone/tablet or iPhone/iPad that has the **Square Point of Sale** app installed and signed in to Syren Harbour, with a
Square Reader paired to that app (~$59 contactless + chip reader). Charge → **Square app (Reader)** saves the open ticket on the
device, opens Square POS with the amount (cents, USD), note "Syren POS order #P-…", `state`/`REQUEST_METADATA` = the POS order id;
after the customer taps, Square returns to the callback URL and the POS marks the order paid (tender `square_app`, transaction id in
`square_checkout_id`) and shows the Print / Share prompt. Cancel or errors bring the ticket back on screen, still open.
Setup:
1. Developer Dashboard → your app → toggle **Production** (the POS API is production-only) → **Point of Sale API**.
2. Under **Web** → *Web callback URLs* add exactly: `https://platinum00001.github.io/pos/pos/?square_cb=1`
   (if you change `squareAppCallbackUrl` in config, register that instead). Save.
3. Config / Backend → Settings: `squareAppEnabled: true`, `squareAppId: "sq0idp-…"` (production Application ID),
   optional `squareLocationId` (the request then fails if the app is signed in to another location).
Notes: the Toast tablet can't run the Square app (no Google Play). Tips entered inside the Square app are recorded in Square but not
copied back to our POS (the callback doesn't include amounts). Tender types offered: card + card on file (`squareAppTenders` to change).

### 10.6 Fees (Square US, Free plan, checked Nov 2026 — confirm on squareup.com/pricing)
- Pay by card / Apple Pay / Google Pay through the Web Payments SDK = **Online API: 2.9% + 30¢**.
- Card on file and manually keyed cards = **3.5% + 15¢**.
- Square Terminal or Square Reader (via the Square app) tap / dip / swipe = **2.6% + 15¢** (cheapest; use for in-person when you can).
Card-not-present payments also carry more chargeback risk than a tap.
