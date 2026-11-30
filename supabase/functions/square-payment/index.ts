// Supabase Edge Function: square-payment
// Card payments from any browser with Square as the payment backend (Web Payments SDK token -> Orders API + Payments API).
// Raw card data never reaches this function: the browser sends only a one-time Square token (source_id) or a saved card id.
//
// Secrets (`supabase secrets set ...`, never commit them):
//   SQUARE_ACCESS_TOKEN  - Square access token (sandbox token while testing, production token to go live)
//   SQUARE_LOCATION_ID   - Square location id (Syren Harbour, 71 Water Street)
//   SQUARE_ENV           - "sandbox" or "production" (must match the token and the browser's squareEnv)
// Provided automatically by Supabase: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (used to mark pos_orders paid + check the manager PIN)
//
// POST JSON actions:
//   { action:"status" }                                   -> { configured, env, location_id }
//   { action:"pay", order_id, ticket, attempt, source_id, amount_cents, tip_cents, line_items:[{name,quantity,base_cents,modifiers:[{name,price_cents}],note}],
//     discount_cents, tax_cents, tax_rate, customer_id?, save_card?, buyer_email?, pin? (required for card-on-file) }
//                                                         -> { ok, payment_id, status, square_order_id, amount_cents, tip_cents, card:{brand,last4}, receipt_url, saved_card? }
//   { action:"customer_search", query, pin }              -> { customers:[{id,name,email,phone,cards:[{id,brand,last4,exp}]}] }
//   { action:"customer_create", given_name, family_name?, email?, phone?, pin } -> { customer }
//   { action:"cards", customer_id, pin }                  -> { cards }
//   { action:"card_disable", card_id, pin }               -> { ok }
// Declines come back as HTTP 402 { error:"declined", code, message } with a staff/customer friendly message.

const SQUARE_VERSION = "2025-01-23";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

function env() {
  const token = Deno.env.get("SQUARE_ACCESS_TOKEN");
  const locationId = Deno.env.get("SQUARE_LOCATION_ID");
  const sqEnv = (Deno.env.get("SQUARE_ENV") || "sandbox").toLowerCase() === "production" ? "production" : "sandbox";
  const base = sqEnv === "production" ? "https://connect.squareup.com" : "https://connect.squareupsandbox.com";
  return { token, locationId, sqEnv, base };
}

class SquareError extends Error {
  status: number; errors: any[];
  constructor(status: number, errors: any[]) {
    super((errors || []).map((e: any) => `${e.code}: ${e.detail}`).join("; ") || `Square HTTP ${status}`);
    this.status = status; this.errors = errors || [];
  }
}
async function square(path: string, method: string, body?: unknown) {
  const { token, base } = env();
  const r = await fetch(base + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Square-Version": SQUARE_VERSION, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new SquareError(r.status, data?.errors || []);
  return data;
}

// ---- Supabase (service role, server side only) ----
const SB_URL = Deno.env.get("SUPABASE_URL") || "";
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
async function sb(path: string, method = "GET", body?: unknown, extra: Record<string, string> = {}) {
  // Never throws: a database hiccup must not turn a completed card payment into an error response.
  if (!SB_URL || !SB_KEY) return null;
  try {
    const r = await fetch(`${SB_URL}/rest/v1/${path}`, {
      method,
      headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json", ...extra },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!r.ok) { console.warn("supabase", path, r.status, await r.text().catch(() => "")); return null; }
    const t = await r.text();
    return t ? JSON.parse(t) : true;
  } catch (e) { console.warn("supabase", path, (e as Error).message); return null; }
}
async function pinOk(pin: unknown) {
  if (!pin) return false;
  const r = await sb("rpc/pos_check_manager_pin", "POST", { p_pin: String(pin) });
  return r === true;
}

// ---- Friendly decline messages ----
const DECLINES: Record<string, string> = {
  GENERIC_DECLINE: "Card declined by the bank. Try another card.",
  CARD_DECLINED: "Card declined. Try another card.",
  INSUFFICIENT_FUNDS: "Card declined: insufficient funds.",
  CVV_FAILURE: "Security code (CVV) didn't match. Check it and try again.",
  ADDRESS_VERIFICATION_FAILURE: "ZIP / postal code didn't match the card. Check it and try again.",
  INVALID_POSTAL_CODE: "ZIP / postal code is invalid.",
  INVALID_EXPIRATION: "Expiration date is invalid.",
  CARD_EXPIRED: "This card is expired.",
  INVALID_CARD: "Card number is invalid.",
  INVALID_CARD_DATA: "Card details are invalid. Re-enter the card.",
  CARD_NOT_SUPPORTED: "This card type isn't supported. Try another card.",
  TRANSACTION_LIMIT: "Card declined: over the card's transaction limit.",
  VOICE_FAILURE: "Card declined: the bank needs a call. Try another card.",
  PAN_FAILURE: "Card number was rejected. Try another card.",
  EXPIRATION_FAILURE: "Expiration date was rejected.",
  CARD_DECLINED_VERIFICATION_REQUIRED: "Card needs verification. Try again or use another card.",
  CARD_DECLINED_CALL_ISSUER: "Card declined: the customer should call their bank.",
  CARD_TOKEN_EXPIRED: "Card entry timed out. Re-enter the card.",
  CARD_TOKEN_USED: "That card entry was already used. Re-enter the card.",
  ALLOWABLE_PIN_TRIES_EXCEEDED: "Too many PIN tries on this card.",
  GIFT_CARD_AVAILABLE_AMOUNT: "Gift card balance is too low.",
  BAD_EXPIRATION: "Expiration date is invalid.",
  TEMPORARY_ERROR: "Square had a temporary problem. Try again.",
};
function declineInfo(e: SquareError) {
  const err = e.errors.find((x: any) => DECLINES[x.code]) || e.errors[0] || {};
  const code = err.code || "PAYMENT_FAILED";
  return { code, message: DECLINES[code] || err.detail || "Payment failed. Try another card." };
}

const money = (cents: number) => ({ amount: Math.round(cents), currency: "USD" });
const digits = (s: string) => String(s || "").replace(/\D/g, "");
function e164(s: string) { const d = digits(s); if (d.length === 10) return "+1" + d; if (d.length === 11 && d[0] === "1") return "+" + d; return d ? "+" + d : ""; }
function hash(s: string) { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); }
const cardOut = (c: any) => ({ id: c.id, brand: c.card_brand, last4: c.last_4, exp: c.exp_month && c.exp_year ? `${String(c.exp_month).padStart(2, "0")}/${String(c.exp_year).slice(-2)}` : "" });
const custOut = (c: any) => ({ id: c.id, name: [c.given_name, c.family_name].filter(Boolean).join(" ") || c.company_name || c.email_address || c.phone_number || "Customer", email: c.email_address || "", phone: c.phone_number || "" });
async function listCards(customerId: string) {
  const d = await square(`/v2/cards?customer_id=${encodeURIComponent(customerId)}`, "GET");
  return (d.cards || []).filter((c: any) => c.enabled !== false).map(cardOut);
}

// Build the itemized Square order. Tax as an ad-hoc % tax (shows as tax in Square reports); if Square's rounding
// differs from the POS total, fall back to a fixed "Meals tax" service charge so the totals match to the cent.
async function createOrder(b: any, locationId: string, expectedCents: number) {
  const lineItems = (b.line_items || []).map((l: any) => ({
    name: String(l.name || "Item").slice(0, 500),
    quantity: String(Math.max(1, Math.round(Number(l.quantity) || 1))),
    base_price_money: money(Number(l.base_cents) || 0),
    modifiers: (l.modifiers || []).length ? l.modifiers.map((m: any) => ({ name: String(m.name).slice(0, 255), base_price_money: money(Number(m.price_cents) || 0) })) : undefined,
    note: l.note ? String(l.note).slice(0, 2000) : undefined,
  }));
  const base: any = {
    location_id: locationId,
    reference_id: String(b.ticket || b.order_id).slice(0, 40),
    source: { name: "Syren POS (web)" },
    line_items: lineItems,
    customer_id: b.customer_id || undefined,
    discounts: b.discount_cents > 0 ? [{ uid: "disc", name: "Discount", type: "FIXED_AMOUNT", amount_money: money(b.discount_cents), scope: "ORDER" }] : undefined,
  };
  const variants: any[] = [];
  const rate = Number(b.tax_rate) || 0;
  if (b.tax_cents > 0 && rate > 0) variants.push({ ...base, taxes: [{ uid: "tax", name: "Meals tax", percentage: (rate * 100).toFixed(4).replace(/\.?0+$/, ""), scope: "ORDER" }] });
  variants.push({ ...base, service_charges: b.tax_cents > 0 ? [{ uid: "tax", name: "Meals tax", amount_money: money(b.tax_cents), calculation_phase: "TOTAL_PHASE", taxable: false }] : undefined });
  let last: any = null;
  for (const order of variants) {
    const key = `o-${b.order_id}-${hash(JSON.stringify(order))}`.slice(0, 192);
    const { order: o } = await square("/v2/orders", "POST", { idempotency_key: key, order });
    last = o;
    if ((o.total_money?.amount ?? -1) === expectedCents) return o;
    console.warn("Square order total", o.total_money?.amount, "!= POS total", expectedCents, "- trying fallback");
  }
  return last;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  let b: any;
  try { b = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }

  const { token, locationId, sqEnv } = env();
  if (b.action === "status") return json({ configured: !!(token && locationId), env: sqEnv, location_id: locationId || null });
  if (!token || !locationId) {
    return json({ error: "not_configured", message: "Square isn't connected yet: set SQUARE_ACCESS_TOKEN, SQUARE_LOCATION_ID and SQUARE_ENV as Supabase secrets." }, 503);
  }

  try {
    // ---------- Customers / cards on file (staff only: manager PIN checked server side) ----------
    if (["customer_search", "customer_create", "cards", "card_disable"].includes(b.action)) {
      if (!(await pinOk(b.pin))) return json({ error: "pin_required", message: "Manager PIN needed for saved cards." }, 401);
      if (b.action === "customer_search") {
        const q = String(b.query || "").trim();
        if (q.length < 3) return json({ customers: [] });
        let filter: any;
        if (q.includes("@")) filter = { email_address: { exact: q.toLowerCase() } };
        else if (digits(q).length >= 7) filter = { phone_number: { exact: e164(q) } };
        else return json({ error: "Search by full phone number or email." }, 400);
        let d = await square("/v2/customers/search", "POST", { limit: 10, query: { filter } });
        if (!(d.customers || []).length && filter.phone_number) d = await square("/v2/customers/search", "POST", { limit: 10, query: { filter: { phone_number: { fuzzy: digits(q).slice(-10) } } } });
        if (!(d.customers || []).length && filter.email_address) d = await square("/v2/customers/search", "POST", { limit: 10, query: { filter: { email_address: { fuzzy: q } } } });
        const customers = [];
        for (const c of (d.customers || []).slice(0, 5)) customers.push({ ...custOut(c), cards: await listCards(c.id) });
        return json({ customers });
      }
      if (b.action === "customer_create") {
        const given = String(b.given_name || "").trim();
        if (!given && !b.email && !b.phone) return json({ error: "Enter a name and a phone or email." }, 400);
        const { customer } = await square("/v2/customers", "POST", {
          idempotency_key: crypto.randomUUID(), given_name: given || undefined, family_name: String(b.family_name || "").trim() || undefined,
          email_address: b.email ? String(b.email).trim() : undefined, phone_number: b.phone ? e164(b.phone) : undefined,
          reference_id: "syren-pos", note: "Created from Syren POS",
        });
        return json({ customer: { ...custOut(customer), cards: [] } });
      }
      if (b.action === "cards") return json({ cards: await listCards(String(b.customer_id)) });
      if (b.action === "card_disable") { await square(`/v2/cards/${encodeURIComponent(String(b.card_id))}/disable`, "POST"); return json({ ok: true }); }
    }

    if (b.action !== "pay") return json({ error: "Unknown action" }, 400);

    // ---------- Pay ----------
    const amount = Math.round(Number(b.amount_cents));
    const tip = Math.max(0, Math.round(Number(b.tip_cents) || 0));
    if (!Number.isFinite(amount) || amount <= 0) return json({ error: "amount_cents must be > 0" }, 400);
    if (!b.source_id || !b.order_id) return json({ error: "source_id and order_id are required" }, 400);
    const cardOnFile = /^ccof:/.test(String(b.source_id));
    if (cardOnFile || b.save_card) {
      if (!b.customer_id) return json({ error: "Pick a customer first." }, 400);
      if (!(await pinOk(b.pin))) return json({ error: "pin_required", message: "Manager PIN needed for saved cards." }, 401);
    }
    // The order must match what the POS saved (when the row exists): protects against tampered amounts.
    const rows = await sb(`pos_orders?id=eq.${encodeURIComponent(b.order_id)}&select=id,total,status,square_payment_id`);
    const row = Array.isArray(rows) ? rows[0] : null;
    if (row) {
      if (row.status === "paid" && row.square_payment_id) return json({ error: "already_paid", message: "This order is already paid." }, 409);
      if (Math.round(Number(row.total) * 100) !== amount) return json({ error: "amount_mismatch", message: "Order total changed. Close and charge again." }, 409);
    }

    const order = await createOrder(b, locationId, amount);
    const orderTotal = order.total_money?.amount ?? amount;
    const attempt = Math.max(1, Math.round(Number(b.attempt) || 1));
    const { payment } = await square("/v2/payments", "POST", {
      idempotency_key: `${b.order_id}-${attempt}`.slice(0, 45),
      source_id: String(b.source_id),
      amount_money: money(orderTotal),
      tip_money: tip ? money(tip) : undefined,
      order_id: order.id,
      location_id: locationId,
      customer_id: b.customer_id || undefined,
      reference_id: String(b.ticket || b.order_id).slice(0, 40),
      note: `Syren POS ticket ${b.ticket || ""}`.trim().slice(0, 500),
      buyer_email_address: b.buyer_email || undefined,
      autocomplete: true,
    });
    const card = payment.card_details?.card || {};
    const ok = payment.status === "COMPLETED" || payment.status === "APPROVED";

    let saved_card = null, save_error = null;
    if (ok && b.save_card && !cardOnFile) {
      try {
        const { card: c } = await square("/v2/cards", "POST", { idempotency_key: `card-${payment.id}`.slice(0, 45), source_id: payment.id, card: { customer_id: b.customer_id } });
        saved_card = cardOut(c);
      } catch (e) { save_error = (e as Error).message; console.warn("save card", save_error); }
    }

    if (ok) {
      await sb(`pos_orders?id=eq.${encodeURIComponent(b.order_id)}`, "PATCH", {
        status: "paid", tender: cardOnFile ? "card_on_file" : "square_card", tip: tip / 100,
        square_payment_id: payment.id, square_order_id: order.id, payment_status: payment.status,
        card_brand: card.card_brand || payment.source_type || null, card_last4: card.last_4 || null,
        square_customer_id: b.customer_id || null, receipt_url: payment.receipt_url || null, paid_at: new Date().toISOString(),
      }, { Prefer: "return=minimal" });
    }
    return json({
      ok, payment_id: payment.id, status: payment.status, square_order_id: order.id, amount_cents: orderTotal, tip_cents: tip,
      total_charged_cents: payment.total_money?.amount ?? orderTotal + tip,
      card: { brand: card.card_brand || payment.wallet_details?.brand || payment.source_type, last4: card.last_4 || "" },
      receipt_url: payment.receipt_url || null, saved_card, save_error, env: sqEnv,
    }, ok ? 200 : 402);
  } catch (e) {
    if (e instanceof SquareError) {
      if (e.status === 400 || e.status === 402) {
        const d = declineInfo(e);
        if (b.action === "pay" && b.order_id) await sb(`pos_orders?id=eq.${encodeURIComponent(b.order_id)}`, "PATCH", { payment_status: "FAILED:" + d.code }, { Prefer: "return=minimal" });
        return json({ error: DECLINES[d.code] ? "declined" : "payment_error", ...d }, 402);
      }
      if (e.status === 401) return json({ error: "square_auth", message: "Square rejected the access token (check SQUARE_ACCESS_TOKEN and SQUARE_ENV)." }, 502);
      return json({ error: "square_error", message: e.message }, 502);
    }
    return json({ error: "server_error", message: (e as Error).message }, 500);
  }
});
