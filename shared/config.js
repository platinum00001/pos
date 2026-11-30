// Site-wide defaults. Per-device overrides are saved from Backend > Settings (localStorage).
// Only the PUBLIC publishable/anon key belongs here. Never put a service-role key or Square token in this file.
window.POS_CONFIG = {
  brand: "Syren Harbour",
  tagline: "71 Water Street · Woods Hole, MA",
  supabaseUrl: "https://oiousqgzqcjanikglkxl.supabase.co",
  supabaseKey: "sb_publishable_IJHa5taHcttV2DSZq45fWQ_bVbRDbA2",
  taxRate: 0.07,             // MA meals tax 7% (6.25% state + 0.75% local option) - adjust per town
  discountPct: 10,           // "Community" discount button
  discountLabel: "Community",
  staffPin: "7171",          // POS lock-screen PIN (change in Backend > Settings or here)
  squareEnabled: false,      // flip to true after deploying the square-terminal-checkout Edge Function
  squareFunctionName: "square-terminal-checkout",
  // ---- Square card payments from any browser (Web Payments SDK + Edge Function "square-payment"). See docs/SETUP.md §10.
  // Application ID + Location ID are PUBLIC values (safe here). The access token is a Supabase secret, never in this file.
  cardEnabled: false,        // flip to true once SQUARE_ACCESS_TOKEN / SQUARE_LOCATION_ID / SQUARE_ENV secrets are set
  squareEnv: "sandbox",      // "sandbox" while testing, "production" to take real cards (must match SQUARE_ENV + the app ID)
  squareAppId: "",           // Square Developer Dashboard > your app > Credentials > Application ID (sandbox-sq0idb-... or sq0idp-...)
  squareLocationId: "",      // Square Developer Dashboard > your app > Locations (Syren Harbour location ID, e.g. L...)
  squarePaymentFunction: "square-payment",
  cardOnFileEnabled: true,   // "Card on file" + "Save this card" (needs manager PIN; customer must agree)
  cardTips: true, cardTipPresets: [0, 15, 18, 20],
  kioskCardEnabled: false,   // kiosk: "Pay now by card" (card form + Apple/Google Pay; no saved cards on the kiosk)
  // ---- Square Point of Sale app hand-off ("Square app (Reader)") for Android / iPhone / iPad with the Square POS app + a Square Reader
  squareAppEnabled: false,   // needs squareAppId (production app ID) + the callback URL registered under Point of Sale API in the dashboard
  squareAppCallbackUrl: "",  // blank = this page + "?square_cb=1" -> https://platinum00001.github.io/pos/pos/?square_cb=1
  kioskHiddenCategories: ["open-items", "bar"],
  windowItemIds: [ // takeout-window quick picks; same items/prices, also editable via Backend > Menu (Window checkbox)
    "coffee", "clam-chowder-cup", "beef-empanadas", "chicken-empanadas",
    "jerk-chicken-egg-rolls", "popcorn-chicken", "popcorn-shrimp", "cheese-sticks",
    "french-fries", "yucca-fries", "fried-chicken-sandwich", "grilled-chicken-cesar-wrap"
  ],
  kioskIdleSeconds: 90,
  printKitchenOnSend: false, // print a kitchen chit (new items only) every time Send is tapped (ignored when promptOnSend is on)
  autoPrintReceipt: false,   // open the print dialog for the receipt as soon as an order is paid (ignored when promptOnPay is on)
  kioskPrintSlip: false,     // kiosk prints an order-number slip after "Place order"
  promptOnPay: true,         // after payment, show Print / Share (receipt, kitchen ticket, system print, download, skip)
  promptOnSend: true,        // after Send to kitchen, show the same Print / Share prompt
  printDefaultDoc: "receipt",// "receipt" or "kitchen" — highlighted action + what system-print / download use
  theme: "syren",            // default look: "syren" (Syren Harbour brand) or "classic" (original). Per device: Backend > Settings, launcher toggle, ?theme=
  showPhotos: true           // show item photos on POS/kiosk tiles (per device toggle in Backend > Settings)
};
