/* Square card payments for the web POS (ES2017-safe: no ?. / ?? / object spread).
 *  1) POS.squarePay.open(...)      Web Payments SDK card form + Apple Pay / Google Pay, optional card on file.
 *                                  The browser only ever handles Square's one-time token; raw card data stays inside Square's iframe.
 *  2) POS.squareApp.charge(...)    Hand-off to the Square Point of Sale app (Android intent: / iOS square-commerce-v1://) + callback parsing.
 * Config (shared/config.js or Backend > Settings): cardEnabled, squareAppId, squareLocationId, squareEnv, squarePaymentFunction,
 *   cardOnFileEnabled, kioskCardEnabled, cardTipPresets, squareAppEnabled, squareAppCallbackUrl.
 * Test mode (no Square, no network): add ?sqmock=1 to the page URL (stays on for the browser tab) or set squareMock:true.
 */
(function () {
  const P = window.POS; if (!P) return;
  const esc = P.esc, money = P.money;

  // ---------------- shared helpers ----------------
  function mockOn() {
    try {
      if (/[?&]sqmock=1/.test(location.search)) sessionStorage.setItem("pos.sqmock", "1");
      if (/[?&]sqmock=0/.test(location.search)) sessionStorage.removeItem("pos.sqmock");
      return P.cfg().squareMock === true || sessionStorage.getItem("pos.sqmock") === "1";
    } catch (e) { return P.cfg().squareMock === true; }
  }
  function cardReady() { const c = P.cfg(); return mockOn() || !!(c.cardEnabled && c.squareAppId && c.squareLocationId); }
  function cents(n) { return Math.round((Number(n) || 0) * 100); }
  function lineItems(lines) {
    return lines.map(function (l) {
      return { name: l.name, quantity: l.qty, base_cents: cents(l.basePrice),
        modifiers: (l.modifiers || []).map(function (m) { return { name: m.name, price_cents: cents(m.price) }; }), note: l.notes || undefined };
    });
  }
  function delay(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  // ---------------- Edge Function call (or mock) ----------------
  const MOCK_CUST = [{ id: "MOCK_CUST_1", name: "Test Customer", email: "test@example.com", phone: "+15085550100",
    cards: [{ id: "ccof:mock-visa", brand: "VISA", last4: "1111", exp: "12/29" }] }];
  async function mockCall(b) {
    await delay(700);
    if (b.action === "status") return { configured: true, env: "mock" };
    if (b.action === "customer_search") {
      const q = String(b.query || "").toLowerCase().replace(/\D/g, "") || String(b.query || "").toLowerCase();
      return { customers: MOCK_CUST.filter(function (c) { return c.email === String(b.query).toLowerCase().trim() || c.phone.replace(/\D/g, "").slice(-10) === q.slice(-10); }) };
    }
    if (b.action === "customer_create") { const c = { id: "MOCK_CUST_" + Date.now(), name: (b.given_name || "New customer"), email: b.email || "", phone: b.phone || "", cards: [] }; MOCK_CUST.push(c); return { customer: c }; }
    if (b.action === "cards") { const c = MOCK_CUST.find(function (x) { return x.id === b.customer_id; }); return { cards: c ? c.cards : [] }; }
    if (b.action === "pay") {
      const outcome = String(b.source_id).replace("mock:", "");
      if (outcome === "decline") { const e = new Error("Card declined by the bank. Try another card."); e.code = "GENERIC_DECLINE"; e.declined = true; throw e; }
      if (outcome === "cvv") { const e2 = new Error("Security code (CVV) didn't match. Check it and try again."); e2.code = "CVV_FAILURE"; e2.declined = true; throw e2; }
      const isCof = /^ccof:/.test(b.source_id);
      const brand = isCof ? "VISA" : outcome === "applepay" ? "APPLE_PAY" : outcome === "googlepay" ? "GOOGLE_PAY" : "VISA";
      let saved = null;
      if (b.save_card && b.customer_id) { const c = MOCK_CUST.find(function (x) { return x.id === b.customer_id; }); saved = { id: "ccof:mock-" + Date.now(), brand: "VISA", last4: "4242", exp: "08/30" }; if (c) c.cards.push(saved); }
      return { ok: true, payment_id: "MOCK_PAY_" + Date.now(), status: "COMPLETED", square_order_id: "MOCK_ORDER", amount_cents: b.amount_cents, tip_cents: b.tip_cents,
        card: { brand: brand, last4: isCof ? "1111" : outcome === "approve" ? "4242" : "" }, receipt_url: null, saved_card: saved, env: "mock" };
    }
    return {};
  }
  async function call(body) {
    if (mockOn()) return mockCall(body);
    const c = P.cfg();
    const r = await fetch(c.supabaseUrl + "/functions/v1/" + (c.squarePaymentFunction || "square-payment"), {
      method: "POST", headers: { apikey: c.supabaseKey, Authorization: "Bearer " + c.supabaseKey, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(function () { return {}; });
    if (!r.ok) {
      const e = new Error(j.message || j.error || ("Payment service error " + r.status));
      e.code = j.code || j.error; e.status = r.status; e.declined = j.error === "declined" || j.error === "payment_error";
      throw e;
    }
    return j;
  }

  // ---------------- Web Payments SDK loader ----------------
  let sdkPromise = null;
  function loadSdk() {
    if (window.Square) return Promise.resolve(window.Square);
    if (sdkPromise) return sdkPromise;
    const prod = P.cfg().squareEnv === "production";
    sdkPromise = new Promise(function (res, rej) {
      const s = document.createElement("script");
      s.src = prod ? "https://web.squarecdn.com/v1/square.js" : "https://sandbox.web.squarecdn.com/v1/square.js";
      s.onload = function () { window.Square ? res(window.Square) : rej(new Error("Square SDK didn't load")); };
      s.onerror = function () { sdkPromise = null; rej(new Error("Couldn't load Square's card form (check the internet connection)")); };
      document.head.appendChild(s);
    });
    return sdkPromise;
  }
  function cssVar(n, d) { const v = getComputedStyle(document.documentElement).getPropertyValue(n).trim(); return v || d; }
  function brandName(b) {
    const m = { VISA: "Visa", MASTERCARD: "Mastercard", AMERICAN_EXPRESS: "Amex", DISCOVER: "Discover", DISCOVER_DINERS: "Diners", JCB: "JCB",
      CHINA_UNIONPAY: "UnionPay", SQUARE_GIFT_CARD: "Gift card", APPLE_PAY: "Apple Pay", GOOGLE_PAY: "Google Pay", WALLET: "Wallet", CARD: "Card" };
    return m[b] || (b ? String(b).charAt(0) + String(b).slice(1).toLowerCase().replace(/_/g, " ") : "Card");
  }
  function cardLabel(card) { return brandName(card && card.brand) + (card && card.last4 ? " •••• " + card.last4 : ""); }

  // ---------------- Pay by card modal ----------------
  /** opts: { order, lines, mode:"pos"|"kiosk", pin, startWithCustomer } -> Promise<result|null> */
  function open(opts) {
    return new Promise(function (resolve) {
      const c = P.cfg(), order = opts.order, kiosk = opts.mode === "kiosk";
      const mock = mockOn();
      const cof = !kiosk && c.cardOnFileEnabled !== false;
      const presets = (c.cardTipPresets || [0, 15, 18, 20]).map(Number);
      const tipsOn = c.cardTips !== false && presets.length > 1;
      const S = { tip: 0, tipPct: 0, customer: null, attempt: 1, busy: false, pin: opts.pin || P._mgrPin || "", card: null, google: null, apple: null, req: null, done: false };
      const envBadge = mock ? '<span class="pill sq-test">TEST MODE · no real charge</span>' : c.squareEnv !== "production" ? '<span class="pill sq-test">SANDBOX</span>' : "";
      const m = P.modal('<h2>Pay by card ' + envBadge + '</h2>' +
        '<div class="pay-total sq-total"></div><div class="sq-sub muted"></div>' +
        (tipsOn ? '<div class="sq-tips">' + presets.map(function (p) { return '<button class="btn small" data-tip="' + p + '">' + (p ? p + "%" : "No tip") + "</button>"; }).join("") + '<button class="btn small" data-tip="custom">Custom</button></div>' : "") +
        (cof ? '<div class="sq-cust"><button class="btn small ghost" data-a="cust">👤 Customer / saved cards</button><div class="sq-cust-body" hidden></div></div>' : "") +
        '<div class="sq-wallets"><div id="sq-apple" class="sq-apple" hidden role="button" aria-label="Pay with Apple Pay"></div><div id="sq-google" class="sq-google" hidden></div></div>' +
        '<div class="sq-or" hidden><span>or enter card</span></div>' +
        '<div id="sq-card" class="sq-card"><div class="spinner"></div><p class="muted" style="text-align:center">Loading secure card form…</p></div>' +
        (cof ? '<label class="sq-save" hidden><input type="checkbox" id="sqSave"> Save this card for next time <span class="muted">(customer agrees)</span></label>' : "") +
        '<div class="sq-err" role="alert" hidden></div>' +
        '<p class="muted sq-fine">Card details go straight to Square (encrypted). This POS never sees the card number. ' + (kiosk ? "" : "Safari / Chrome can scan the card with the camera on phones.") + "</p>" +
        '<div class="modal-actions"><button class="btn ghost" data-a="c">Cancel</button><button class="btn green" data-a="pay" disabled>Pay</button></div>',
        { sticky: true, cls: "sq-modal" });
      const q = function (s) { return m.querySelector(s); };
      const payBtn = q("[data-a=pay]"), errBox = q(".sq-err");
      const totalCents = function () { return cents(order.total) + S.tip; };
      function paint() {
        q(".sq-total").textContent = money(totalCents() / 100);
        q(".sq-sub").textContent = S.tip ? "Order " + money(order.total) + " + tip " + money(S.tip / 100) : "Ticket " + order.ticket;
        payBtn.textContent = "Pay " + money(totalCents() / 100);
        m.querySelectorAll("[data-tip]").forEach(function (b) { b.classList.toggle("on", b.dataset.tip === String(S.tipPct)); });
        const sv = q(".sq-save"); if (sv) sv.hidden = !S.customer;
        if (S.req) { try { S.req.update({ total: { amount: (totalCents() / 100).toFixed(2), label: "Total" } }); } catch (e) { console.warn(e); } }
      }
      function err(msg) { errBox.hidden = !msg; errBox.innerHTML = msg ? "⚠️ " + esc(msg) : ""; }
      function busy(on, label) {
        S.busy = on; payBtn.disabled = on || (!S.card && !mock); payBtn.textContent = on ? (label || "Processing…") : "Pay " + money(totalCents() / 100);
        q("[data-a=c]").disabled = on;
      }
      function finish(res) { if (S.done) return; S.done = true; try { if (S.card) S.card.destroy(); } catch (e) { } m.close(); resolve(res); }
      q("[data-a=c]").onclick = function () { if (!S.busy) finish(null); };
      m.querySelectorAll("[data-tip]").forEach(function (b) {
        b.onclick = async function () {
          if (b.dataset.tip === "custom") { const v = await P.keypad("Tip amount", { okLabel: "Set tip" }); if (v == null) return; S.tip = cents(v); S.tipPct = "custom"; }
          else { S.tipPct = Number(b.dataset.tip); S.tip = Math.round(cents(order.subtotal - (order.discount || 0)) * S.tipPct / 100); }
          paint();
        };
      });

      async function pinRetry(fn) {
        try { return await fn(); }
        catch (e) {
          if (e.status !== 401 && e.code !== "pin_required") throw e;
          const p = await P.keypad("Manager PIN (saved cards)", { mode: "pin" });
          if (!p) throw new Error("Manager PIN needed for saved cards.");
          S.pin = p; P._mgrPin = p;
          return fn();
        }
      }

      async function pay(sourceId, kind) {
        if (S.busy) return;
        err(""); busy(true, kind === "cof" ? "Charging saved card…" : "Charging…");
        const saveEl = q("#sqSave");
        const body = { action: "pay", order_id: order.id, ticket: order.ticket, attempt: S.attempt++, source_id: sourceId, amount_cents: cents(order.total), tip_cents: S.tip,
          line_items: lineItems(opts.lines), discount_cents: cents(order.discount), tax_cents: cents(order.tax), tax_rate: Number(c.taxRate) || 0,
          customer_id: S.customer ? S.customer.id : undefined, buyer_email: S.customer && S.customer.email ? S.customer.email : undefined,
          save_card: kind === "card" && !!(saveEl && saveEl.checked && S.customer), pin: S.pin || undefined };
        try {
          const r = await pinRetry(function () { body.pin = S.pin || undefined; return call(body); });
          busy(false);
          if (r.saved_card) P.toast("Card saved for " + (S.customer ? S.customer.name : "customer"));
          if (r.save_error) P.toast("Paid, but the card couldn't be saved: " + r.save_error, 4000);
          finish({ payment_id: r.payment_id, status: r.status, square_order_id: r.square_order_id, tip: (r.tip_cents || 0) / 100, card: r.card, label: cardLabel(r.card),
            receipt_url: r.receipt_url, saved_card: r.saved_card, customer: S.customer, tender: kind === "cof" ? "card_on_file" : kind === "wallet" ? "square_wallet" : "square_card", env: r.env });
        } catch (e) {
          busy(false);
          err(e.declined ? e.message + (e.code ? " (" + e.code + ")" : "") : e.code === "not_configured" ? "Square isn't connected yet (keys not set). Use Cash or the Square Terminal." : e.message);
          if (e.code === "amount_mismatch" || e.code === "already_paid") payBtn.disabled = true;
        }
      }
      payBtn.onclick = async function () {
        if (mock) { const sel = q("#sqMockOutcome"); return pay("mock:" + (sel ? sel.value : "approve"), "card"); }
        if (!S.card) return;
        err("");
        const saveEl = q("#sqSave"), store = !!(saveEl && saveEl.checked && S.customer);
        const cust = S.customer || {};
        const parts = String(cust.name || "").split(" ");
        let tr;
        busy(true, "Checking card…");
        try {
          tr = await S.card.tokenize({ amount: (totalCents() / 100).toFixed(2), currencyCode: "USD", intent: store ? "CHARGE_AND_STORE" : "CHARGE",
            customerInitiated: true, sellerKeyedIn: !kiosk,
            billingContact: { givenName: parts[0] || undefined, familyName: parts.slice(1).join(" ") || undefined, email: cust.email || undefined, phone: cust.phone || undefined, countryCode: "US" } });
        } catch (e) { busy(false); err(e.message || "Card check failed"); return; }
        busy(false);
        if (!tr || tr.status !== "OK") { err((tr && tr.errors && tr.errors[0] && tr.errors[0].message) || "Check the card details and try again."); return; }
        pay(tr.token, "card");
      };

      // ----- customer / card on file -----
      function custHtml() {
        if (S.customer) {
          const cards = S.customer.cards || [];
          return '<div class="sq-chip"><b>' + esc(S.customer.name) + '</b> <span class="muted">' + esc(S.customer.phone || S.customer.email || "") + '</span> <button class="btn small ghost" data-a="unpick">Change</button></div>' +
            (cards.length ? '<div class="sq-cards">' + cards.map(function (cd) { return '<button class="btn small orange" data-card="' + esc(cd.id) + '">Charge ' + esc(cardLabel(cd)) + (cd.exp ? ' <span class="muted">' + esc(cd.exp) + "</span>" : "") + "</button>"; }).join("") + "</div>"
              : '<p class="muted">No saved cards. Tick “Save this card” below to keep the one used today.</p>');
        }
        return '<div class="sq-find"><input class="notes" id="sqQ" inputmode="email" placeholder="Phone or email"><button class="btn small primary" data-a="find">Find</button></div>' +
          '<div class="sq-results"></div>' +
          '<details class="sq-new"><summary>New customer</summary><div class="sq-find"><input class="notes" id="sqNn" placeholder="Name"><input class="notes" id="sqNp" inputmode="tel" placeholder="Phone"><input class="notes" id="sqNe" inputmode="email" placeholder="Email"><button class="btn small green" data-a="create">Add</button></div></details>';
      }
      function pick(cu) { S.customer = cu; renderCust(); paint(); }
      function renderCust() {
        const box = q(".sq-cust-body"); if (!box) return;
        box.innerHTML = custHtml();
        const f = box.querySelector("[data-a=find]");
        if (f) f.onclick = async function () {
          const v = box.querySelector("#sqQ").value.trim(); if (v.length < 3) return;
          const res = box.querySelector(".sq-results"); res.innerHTML = '<div class="spinner"></div>'; err("");
          try {
            const r = await pinRetry(function () { return call({ action: "customer_search", query: v, pin: S.pin || undefined }); });
            const list = r.customers || [];
            res.innerHTML = list.length ? list.map(function (cu, i) { return '<div class="list-row"><div><b>' + esc(cu.name) + '</b><div class="muted">' + esc(cu.phone || "") + " " + esc(cu.email || "") + " · " + (cu.cards || []).length + ' saved card(s)</div></div><button class="btn small primary" data-pick="' + i + '">Select</button></div>'; }).join("") : '<p class="muted">No customer found. Add them under “New customer”.</p>';
            res.querySelectorAll("[data-pick]").forEach(function (b) { b.onclick = function () { pick(list[+b.dataset.pick]); }; });
          } catch (e) { res.innerHTML = ""; err(e.message); }
        };
        const cr = box.querySelector("[data-a=create]");
        if (cr) cr.onclick = async function () {
          const nm = box.querySelector("#sqNn").value.trim(), ph = box.querySelector("#sqNp").value.trim(), em = box.querySelector("#sqNe").value.trim();
          if (!nm || (!ph && !em)) { err("Enter a name and a phone or email."); return; }
          const parts = nm.split(" ");
          cr.disabled = true; err("");
          try { const r = await pinRetry(function () { return call({ action: "customer_create", given_name: parts[0], family_name: parts.slice(1).join(" "), phone: ph, email: em, pin: S.pin || undefined }); }); pick(r.customer); }
          catch (e) { cr.disabled = false; err(e.message); }
        };
        const un = box.querySelector("[data-a=unpick]"); if (un) un.onclick = function () { S.customer = null; const sv = q("#sqSave"); if (sv) sv.checked = false; renderCust(); paint(); };
        box.querySelectorAll("[data-card]").forEach(function (b) {
          b.onclick = function () { if (confirm("Charge " + money(totalCents() / 100) + " to " + b.textContent.replace(/^Charge /, "") + "?")) pay(b.dataset.card, "cof"); };
        });
      }
      const cb = q("[data-a=cust]");
      if (cb) cb.onclick = function () { const box = q(".sq-cust-body"); box.hidden = !box.hidden; if (!box.hidden) { renderCust(); const i = box.querySelector("#sqQ"); if (i) i.focus(); } };
      if (cof && opts.startWithCustomer && cb) cb.onclick();
      paint();

      // ----- mount card form / wallets -----
      if (mock) {
        q("#sq-card").innerHTML = '<div class="sq-mock"><b>Test card form</b><p class="muted">Simulates Square’s secure card field. Nothing is charged.</p>' +
          '<select class="notes" id="sqMockOutcome"><option value="approve">Approve · Visa •••• 4242</option><option value="decline">Decline (GENERIC_DECLINE)</option><option value="cvv">Wrong CVV (CVV_FAILURE)</option></select></div>';
        const ap = q("#sq-apple"), gp = q("#sq-google");
        ap.hidden = false; ap.classList.add("sq-mock-wallet"); ap.textContent = " Pay";
        gp.hidden = false; gp.innerHTML = '<button class="sq-gpay-mock">G Pay</button>';
        ap.onclick = function () { pay("mock:applepay", "wallet"); };
        gp.querySelector("button").onclick = function () { pay("mock:googlepay", "wallet"); };
        q(".sq-or").hidden = false; payBtn.disabled = false;
        return;
      }
      if (!cardReady()) { q("#sq-card").innerHTML = '<p>🔌 <b>Card payments aren’t switched on yet.</b></p><p class="muted">Add the Square Application ID and Location ID in Backend › Settings and set the Square secrets (see docs/SETUP.md). Use Cash or the Square Terminal for now.</p>'; return; }
      loadSdk().then(async function (Sq) {
        if (S.done) return;
        const payments = Sq.payments(c.squareAppId, c.squareLocationId);
        const text = cssVar("--text", "#eef3f8"), bg = cssVar("--bg", "#0f1720"), line = cssVar("--line", "#2c3a4a"), mut = cssVar("--muted", "#8fa1b3"), acc = cssVar("--accent", "#ff6b35");
        S.card = await payments.card({ style: {
          input: { backgroundColor: bg, color: text, fontSize: "16px" }, "input::placeholder": { color: mut },
          ".input-container": { borderColor: line, borderRadius: "12px" }, ".input-container.is-focus": { borderColor: acc },
          ".message-text": { color: mut }, ".message-icon": { color: mut } } });
        q("#sq-card").innerHTML = "";
        await S.card.attach("#sq-card");
        if (S.done) { try { S.card.destroy(); } catch (e) { } return; }
        payBtn.disabled = false;
        S.req = payments.paymentRequest({ countryCode: "US", currencyCode: "USD", total: { amount: (totalCents() / 100).toFixed(2), label: "Total" } });
        try {
          S.google = await payments.googlePay(S.req);
          q("#sq-google").hidden = false;
          await S.google.attach("#sq-google", { buttonColor: "black", buttonSizeMode: "fill", buttonType: "long" });
          q("#sq-google").addEventListener("click", async function (ev) {
            ev.preventDefault(); if (S.busy) return;
            const t = await S.google.tokenize(); if (t.status === "OK") pay(t.token, "wallet"); else if (t.status !== "Cancel") err("Google Pay didn’t complete.");
          });
          q(".sq-or").hidden = false;
        } catch (e) { q("#sq-google").hidden = true; console.info("Google Pay unavailable:", e && e.message); }
        try {
          S.apple = await payments.applePay(S.req);
          const ap = q("#sq-apple"); ap.hidden = false; q(".sq-or").hidden = false;
          ap.onclick = async function () { if (S.busy) return; const t = await S.apple.tokenize(); if (t.status === "OK") pay(t.token, "wallet"); else if (t.status !== "Cancel") err("Apple Pay didn’t complete."); };
        } catch (e) { console.info("Apple Pay unavailable:", e && e.message); }
      }).catch(function (e) { q("#sq-card").innerHTML = '<p>⚠️ ' + esc(e.message || "Square card form failed to load") + '</p><p class="muted">Check the Application ID / Location ID and that squareEnv matches (sandbox vs production).</p>'; });
    });
  }

  // ---------------- Square Point of Sale app hand-off ----------------
  const PENDING = "pos.sqAppPending";
  function platform() {
    const ua = navigator.userAgent || "";
    if (/Android/i.test(ua)) return "android";
    if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "ios";
    return "other";
  }
  function appReady() { const c = P.cfg(); return !!(c.squareAppEnabled && c.squareAppId); }
  function callbackUrl() { const c = P.cfg(); return c.squareAppCallbackUrl || (location.origin + location.pathname + "?square_cb=1"); }
  function handoffUrl(order, platformName) {
    const c = P.cfg(), amount = cents(order.total), note = "Syren POS order #" + order.ticket, cb = callbackUrl();
    if (platformName === "android") {
      const kv = function (k, v) { return k + "=" + encodeURIComponent(v) + ";"; };
      return "intent:#Intent;action=com.squareup.pos.action.CHARGE;package=com.squareup;" +
        kv("S.browser_fallback_url", cb + (cb.indexOf("?") >= 0 ? "&" : "?") + "square_missing=1&state=" + order.id) +
        kv("S.com.squareup.pos.WEB_CALLBACK_URI", cb) + kv("S.com.squareup.pos.CLIENT_ID", c.squareAppId) +
        "S.com.squareup.pos.API_VERSION=v2.0;i.com.squareup.pos.TOTAL_AMOUNT=" + amount + ";S.com.squareup.pos.CURRENCY_CODE=USD;" +
        kv("S.com.squareup.pos.TENDER_TYPES", c.squareAppTenders || "com.squareup.pos.TENDER_CARD,com.squareup.pos.TENDER_CARD_ON_FILE") +
        kv("S.com.squareup.pos.NOTE", note) + kv("S.com.squareup.pos.REQUEST_METADATA", order.id) +
        (c.squareLocationId ? kv("S.com.squareup.pos.LOCATION_ID", c.squareLocationId) : "") +
        "l.com.squareup.pos.AUTO_RETURN_TIMEOUT_MS=4000;end";
    }
    const data = { amount_money: { amount: String(amount), currency_code: "USD" }, callback_url: cb, client_id: c.squareAppId, version: "1.3",
      notes: note, state: order.id, options: { supported_tender_types: ["CREDIT_CARD", "CARD_ON_FILE", "SQUARE_GIFT_CARD"], auto_return: true, skip_receipt: false, clear_default_fees: true } };
    if (c.squareLocationId) data.location_id = c.squareLocationId;
    return "square-commerce-v1://payment/create?data=" + encodeURIComponent(JSON.stringify(data));
  }
  /** Saves the pending order (so it survives the app switch) and opens Square POS. */
  function charge(order, lines) {
    const pf = platform();
    if (pf === "other") return { error: "The Square app hand-off works on an Android phone/tablet or iPhone/iPad with the Square Point of Sale app installed and signed in." };
    P.LS.set(PENDING, { at: Date.now(), order: order, lines: lines });
    location.href = handoffUrl(order, pf);
    return { ok: true, platform: pf };
  }
  const ANDROID_ERR = { TRANSACTION_CANCELED: "Payment was canceled in the Square app.", USER_NOT_LOGGED_IN: "Sign in to the Square Point of Sale app first.",
    UNAUTHORIZED_CLIENT_ID: "Square app rejected the Application ID (check it and the registered callback URL).", ILLEGAL_LOCATION_ID: "The Square app is signed in to a different location.",
    TRANSACTION_ALREADY_IN_PROGRESS: "Finish the open sale in the Square app first.", NO_NETWORK: "The Square app has no internet connection.", USER_NOT_ACTIVATED: "This Square account isn't activated for card processing." };
  const IOS_ERR = { payment_canceled: "Payment was canceled in the Square app.", not_logged_in: "Sign in to the Square Point of Sale app first.", user_id_mismatch: "The Square app is signed in to a different location.",
    could_not_perform: "Finish the open sale in the Square app first.", no_network_connection: "The Square app has no internet connection.", user_not_active: "This Square account isn't activated for card processing.", data_invalid: "Square app said the request was invalid (check Application ID / callback URL)." };
  /** Parses a Square POS callback from the current URL. Returns null if this isn't a callback. */
  function parseCallback(search) {
    const sp = new URLSearchParams(search || location.search);
    const pre = "com.squareup.pos.";
    if (sp.get("square_missing")) return { ok: false, state: sp.get("state"), code: "APP_NOT_INSTALLED", message: "The Square Point of Sale app isn't installed on this device." };
    if (sp.has(pre + "CLIENT_TRANSACTION_ID") || sp.has(pre + "ERROR_CODE") || sp.has(pre + "SERVER_TRANSACTION_ID")) {
      const code = (sp.get(pre + "ERROR_CODE") || "").replace(pre, "");
      return { ok: !code, platform: "android", state: sp.get(pre + "REQUEST_METADATA"), transaction_id: sp.get(pre + "SERVER_TRANSACTION_ID") || "",
        client_transaction_id: sp.get(pre + "CLIENT_TRANSACTION_ID") || "", code: code, message: code ? (ANDROID_ERR[code] || sp.get(pre + "ERROR_DESCRIPTION") || code) : "" };
    }
    if (sp.has("data")) {
      let d = {}; try { d = JSON.parse(sp.get("data")); } catch (e) { return { ok: false, code: "bad_callback", message: "Couldn't read the Square app's response." }; }
      const ok = d.status === "ok";
      return { ok: ok, platform: "ios", state: d.state, transaction_id: d.transaction_id || "", client_transaction_id: d.client_transaction_id || "", code: d.error_code || "",
        message: ok ? "" : (IOS_ERR[d.error_code] || d.error_code || "Square app payment failed.") };
    }
    if (sp.get("square_cb")) return { ok: false, code: "NO_RESULT", message: "The Square app didn't return a result." };
    return null;
  }
  function takePending(state) {
    const p = P.LS.get(PENDING, null);
    if (!p || !p.order || (state && p.order.id !== state)) return null;
    P.LS.del ? P.LS.del(PENDING) : P.LS.set(PENDING, null);
    return p;
  }
  function peekPending() { return P.LS.get(PENDING, null); }
  function cleanUrl() { try { history.replaceState(null, "", location.pathname); } catch (e) { } }

  mockOn(); // remember ?sqmock=1 for this browser tab right away
  P.squarePay = { open: open, call: call, ready: cardReady, mock: mockOn, cardLabel: cardLabel, brandName: brandName };
  P.squareApp = { ready: appReady, platform: platform, charge: charge, handoffUrl: handoffUrl, parseCallback: parseCallback, takePending: takePending, peekPending: peekPending, cleanUrl: cleanUrl, callbackUrl: callbackUrl };
})();
