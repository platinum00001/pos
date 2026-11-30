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
2. Seed the menu: open `/admin/`, PIN `1234`, *Load bundled menu.json*, *Save menu to Supabase*.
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
**What works now (browser print, Toast-Chrome friendly)**
- POS ticket → **Print** → *Guest check* (unpaid check) or *Kitchen chit* (all items, big ticket number, modifiers, `** notes **`).
- After payment: **Print** on the Paid screen prints the receipt.
- Backend → Settings (per device): *Auto-print kitchen chit on Send* (prints only the newly sent items), *Auto-print receipt when
  paid*, *Kiosk: print order slip*.
- Printing uses `window.print()` with a print-only layout sized for 80 mm (72 mm printable) thermal paper; on letter paper it
  just prints in the top-left. Chrome shows the Android print dialog, so the printer must be reachable by Android's print service:
  - Network (Wi-Fi/Ethernet) printers that support IPP/Mopria work with the built-in *Default Print Service*.
  - Epson TM / Star thermal printers: install the vendor's Android print-service plugin (Epson "TM Print Assistant"/ePOS Print
    Service, Star "Star Print Service"). **On Toast-managed devices you can't install these**, so either use a printer the default
    service already sees, print from a separate Android tablet/phone, or use the Square/Terminal receipt path below.
  - Browsers can't print silently; staff tap *Print* in the dialog each time (Chrome kiosk-printing flags exist on desktop Chrome
    only, not Android).
- Toast's own receipt/kitchen printers are paired to the Toast app and are not available to Chrome.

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
