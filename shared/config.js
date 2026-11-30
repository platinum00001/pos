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
  kioskHiddenCategories: ["open-items", "bar"],
  kioskIdleSeconds: 90,
  printKitchenOnSend: false, // print a kitchen chit (new items only) every time Send is tapped
  autoPrintReceipt: false,   // open the print dialog for the receipt as soon as an order is paid
  kioskPrintSlip: false,     // kiosk prints an order-number slip after "Place order"
  theme: "syren",            // default look: "syren" (Syren Harbour brand) or "classic" (original). Per device: Backend > Settings, launcher toggle, ?theme=
  showPhotos: true           // show item photos on POS/kiosk tiles (per device toggle in Backend > Settings)
};
