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
