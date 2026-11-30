// Supabase Edge Function: square-terminal-checkout
// Pushes a POS ticket to a paired Square Terminal (Terminal API) and reports status.
//
// Secrets (set with `supabase secrets set ...`, never commit them):
//   SQUARE_ACCESS_TOKEN  - Square access token (production or sandbox)
//   SQUARE_DEVICE_ID     - Terminal device_id from the Devices API pairing step
//   SQUARE_LOCATION_ID   - Square location id
//   SQUARE_ENV           - "production" (default) or "sandbox"
//
// Request body (POST JSON):
//   { action: "create", order_id, ticket, amount_cents, line_items:[{name,quantity,unit_cents,note}], discount_cents, tax_cents }
//   { action: "get",    checkout_id }
//   { action: "cancel", checkout_id }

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
  const deviceId = Deno.env.get("SQUARE_DEVICE_ID");
  const locationId = Deno.env.get("SQUARE_LOCATION_ID");
  const base = (Deno.env.get("SQUARE_ENV") || "production") === "sandbox"
    ? "https://connect.squareupsandbox.com" : "https://connect.squareup.com";
  return { token, deviceId, locationId, base };
}

async function square(path: string, method: string, body?: unknown) {
  const { token, base } = env();
  const r = await fetch(base + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Square-Version": SQUARE_VERSION, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = (data?.errors || []).map((e: any) => `${e.code}: ${e.detail}`).join("; ") || `Square HTTP ${r.status}`;
    throw new Error(msg);
  }
  return data;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const { token, deviceId, locationId } = env();
  if (!token || !deviceId || !locationId) {
    return json({ error: "not_configured", message: "Set SQUARE_ACCESS_TOKEN, SQUARE_DEVICE_ID and SQUARE_LOCATION_ID secrets first." }, 503);
  }

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }

  try {
    if (body.action === "get") {
      const { checkout } = await square(`/v2/terminals/checkouts/${encodeURIComponent(body.checkout_id)}`, "GET");
      return json({
        checkout_id: checkout.id, status: checkout.status, cancel_reason: checkout.cancel_reason,
        payment_ids: checkout.payment_ids || [], tip_cents: checkout.tip_money?.amount ?? 0,
      });
    }
    if (body.action === "cancel") {
      const { checkout } = await square(`/v2/terminals/checkouts/${encodeURIComponent(body.checkout_id)}/cancel`, "POST");
      return json({ checkout_id: checkout.id, status: checkout.status });
    }
    if (body.action !== "create") return json({ error: "Unknown action" }, 400);

    const amount = Math.round(Number(body.amount_cents));
    if (!Number.isFinite(amount) || amount <= 0) return json({ error: "amount_cents must be > 0" }, 400);

    // 1) Itemized Square order (Orders API) so the sale shows line items in Square Dashboard.
    //    Discount and tax are sent as fixed ad-hoc lines/discounts so the Square total matches the POS total exactly.
    const lineItems = (body.line_items || []).map((l: any) => ({
      name: String(l.name).slice(0, 500),
      quantity: String(l.quantity || 1),
      base_price_money: { amount: Math.round(l.unit_cents), currency: "USD" },
      note: l.note ? String(l.note).slice(0, 2000) : undefined,
    }));
    if (body.tax_cents > 0) lineItems.push({ name: "Meals tax", quantity: "1", base_price_money: { amount: Math.round(body.tax_cents), currency: "USD" } });
    const orderReq: any = {
      idempotency_key: `ord-${body.order_id}`,
      order: {
        location_id: locationId,
        reference_id: String(body.ticket || body.order_id).slice(0, 40),
        line_items: lineItems,
        discounts: body.discount_cents > 0
          ? [{ name: "Discount", type: "FIXED_AMOUNT", amount_money: { amount: Math.round(body.discount_cents), currency: "USD" }, scope: "ORDER" }]
          : undefined,
      },
    };
    let squareOrderId: string | undefined;
    let total = amount;
    try {
      const { order } = await square("/v2/orders", "POST", orderReq);
      squareOrderId = order.id;
      total = order.total_money?.amount ?? amount;
    } catch (e) {
      console.warn("Order creation failed, charging amount only:", (e as Error).message);
    }

    // 2) Terminal checkout - pushes the amount to the paired Square Terminal.
    const checkoutReq: any = {
      idempotency_key: `chk-${body.order_id}-${Date.now()}`,
      checkout: {
        amount_money: { amount: total, currency: "USD" },
        device_options: { device_id: deviceId, skip_receipt_screen: false, show_itemized_cart: !!squareOrderId, tip_settings: { allow_tipping: true } },
        reference_id: String(body.ticket || body.order_id).slice(0, 40),
        note: `POS ticket ${body.ticket || ""}`.trim(),
        ...(squareOrderId ? { order_id: squareOrderId } : {}),
      },
    };
    const { checkout } = await square("/v2/terminals/checkouts", "POST", checkoutReq);
    return json({ checkout_id: checkout.id, status: checkout.status, square_order_id: squareOrderId, amount_cents: total, pos_amount_cents: amount });
  } catch (e) {
    return json({ error: (e as Error).message }, 502);
  }
});
