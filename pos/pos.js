/* SpotOn-style staff register */
(async function () {
  const { money, esc, LS } = POS;
  const $ = s => document.querySelector(s);
  const S = { lines: [], sel: -1, cat: null, orderType: "dine_in", level: "standard", discount: false, order: null };

  // ---------- PIN lock ----------
  let pin = "";
  const pad = $("#pinPad");
  [1,2,3,4,5,6,7,8,9,"C",0,"⌫"].forEach(k => { const b = document.createElement("button"); b.textContent = k; b.onclick = () => pinKey(String(k)); pad.appendChild(b); });
  function paintPin() { const n = Math.max(4, String(POS.cfg().staffPin).length); $("#pinDots").innerHTML = Array.from({ length: n }, (_, i) => `<i class="${i < pin.length ? "f" : ""}"></i>`).join(""); }
  function pinKey(k) {
    $("#pinErr").textContent = "";
    if (k === "⌫") pin = pin.slice(0, -1); else if (k === "C") pin = ""; else pin += k;
    paintPin();
    const want = String(POS.cfg().staffPin || "7171");
    if (pin.length >= want.length) {
      if (pin === want) { POS._mgrPin = POS._mgrPin || pin; pin = ""; paintPin(); unlock(); }
      else { pin = ""; paintPin(); const e = $("#pinErr"); e.textContent = "Wrong PIN — try again"; e.classList.remove("shake"); void e.offsetWidth; e.classList.add("shake"); if (navigator.vibrate) try { navigator.vibrate(120); } catch (x) {} }
    }
  }
  document.addEventListener("keydown", e => { if (!$("#lock").hidden && /^[0-9]$/.test(e.key)) pinKey(e.key); if (!$("#lock").hidden && e.key === "Backspace") pinKey("⌫"); });
  function lock() { closeSheet(); $("#lock").hidden = false; $("#app").hidden = true; }
  // ---------- Phone: ticket bottom sheet ----------
  function openSheet() { $(".ticket").classList.add("open"); }
  function closeSheet() { $(".ticket").classList.remove("open"); }
  $("#ticketBar").onclick = openSheet;
  $("#ticketClose").onclick = closeSheet;
  function unlock() { $("#lock").hidden = true; $("#app").hidden = false; if (afterUnlock) { const f = afterUnlock; afterUnlock = null; setTimeout(f, 50); } }
  let afterUnlock = null;
  paintPin();
  $("#btnLock").onclick = lock;

  // ---------- Menu ----------
  await POS.loadMenu();
  $("#menuSrc").innerHTML = `<span class="status-dot ${POS.menuSource === "supabase" ? "" : "off"}"></span>Menu: ${esc(POS.menuSource)}`;
  const M = POS.menu;
  const cats = M.categories.filter(c => c.active !== false);
  S.cat = cats[0] && cats[0].id;
  function renderCats() {
    $("#cats").innerHTML = cats.map(c => `<button class="cat ${c.id === S.cat ? "on" : ""}" style="--cat:${esc(c.color)}" data-cat="${esc(c.id)}" data-c="${esc(c.id)}">${esc(c.name)}</button>`).join("");
    $("#cats").querySelectorAll(".cat").forEach(b => b.onclick = () => { S.cat = b.dataset.c; renderCats(); renderTiles(); });
  }
  function renderTiles() {
    const cat = cats.find(c => c.id === S.cat);
    const items = POS.itemsInCategory(M.items, S.cat);
    $("#tiles").innerHTML = items.map(i => {
      const hasMods = POS.groupsForItem(i.id).length;
      const p = i.open_price ? "Open price" : money(POS.itemPrice(i, S.level));
      const hh = S.level === "happy_hour" && i.happy_hour_price != null ? `<span class="hh">HH</span>` : "";
      return POS.tileHtml(i, cat, p + hh, hasMods ? `<span class="mods">options</span>` : "");
    }).join("") || `<div class="empty">No items in this category</div>`;
    POS.bindTiles($("#tiles"), addItem);
  }

  async function addItem(item) {
    let base = POS.itemPrice(item, S.level);
    if (item.open_price) {
      const v = await POS.keypad(`${item.name} — enter price`, { okLabel: "Add" });
      if (v == null || v <= 0) return;
      base = v;
    }
    const groups = POS.groupsForItem(item.id);
    let mods = [], notes = "";
    if (groups.length) {
      const r = await POS.pickModifiers(item, groups, { basePrice: base });
      if (!r) return;
      mods = r.modifiers; notes = r.notes;
    }
    // merge identical simple lines
    const same = S.lines.findIndex(l => !l.saved && l.itemId === item.id && !l.notes && !notes && !l.open && !item.open_price && JSON.stringify(l.modifiers) === JSON.stringify(mods) && l.basePrice === base);
    if (same >= 0) { S.lines[same].qty++; S.sel = same; }
    else { S.lines.push({ itemId: item.id, name: item.name, basePrice: base, qty: 1, modifiers: mods, notes, open: !!item.open_price, saved: false }); S.sel = S.lines.length - 1; }
    renderTicket();
  }

  // ---------- Ticket ----------
  function renderTicket() {
    $("#ticketNo").textContent = S.order ? "Ticket " + S.order.ticket : "New order";
    $("#ticketType").textContent = S.orderType === "dine_in" ? "Dine-in" : "Takeout";
    const L = $("#lines");
    if (!S.lines.length) L.innerHTML = `<div class="empty">Tap items to start an order</div>`;
    else L.innerHTML = S.lines.map((l, i) => `
      <div class="line ${i === S.sel ? "sel" : ""}" data-i="${i}">
        <div class="row">
          <div class="qty">${l.saved ? `<b>${l.qty}×</b>` : `<button data-a="dec">−</button><b>${l.qty}</b><button data-a="inc">+</button>`}</div>
          <div class="nm">${esc(l.name)}${l.saved ? `<span class="sent">SENT</span>` : ""}</div>
          <div class="amt">${money(POS.lineTotal(l))}</div>
          ${l.saved ? "" : `<button class="rm" data-a="rm">✕</button>`}
        </div>
        ${l.modifiers.map(m => `<div class="sub">+ ${esc(m.name)}${m.price ? " " + money(m.price) : ""}</div>`).join("")}
        ${l.notes ? `<div class="sub note">“${esc(l.notes)}”</div>` : ""}
      </div>`).join("");
    L.querySelectorAll(".line").forEach(row => {
      const i = +row.dataset.i;
      row.onclick = e => {
        const a = e.target.dataset && e.target.dataset.a;
        const l = S.lines[i];
        if (a === "inc") l.qty++;
        else if (a === "dec") { l.qty--; if (l.qty < 1) { S.lines.splice(i, 1); S.sel = -1; } }
        else if (a === "rm") { S.lines.splice(i, 1); S.sel = -1; }
        else S.sel = i === S.sel ? -1 : i;
        renderTicket();
      };
    });
    const t = POS.totals(S.lines, S.discount);
    const c = POS.cfg();
    $("#totals").innerHTML = `<div><span>Subtotal</span><span>${money(t.subtotal)}</span></div>
      ${S.discount ? `<div class="disc"><span>${esc(c.discountLabel)} ${c.discountPct}% off</span><span>−${money(t.discount)}</span></div>` : ""}
      <div><span>Tax (${(c.taxRate * 100).toFixed(2).replace(/\.?0+$/, "")}%)</span><span>${money(t.tax)}</span></div>
      <div class="tot"><span>Total</span><span>${money(t.total)}</span></div>`;
    const selLine = S.lines[S.sel];
    $("#btnNote").disabled = !selLine || selLine.saved;
    $("#btnMods").disabled = !selLine || selLine.saved || !POS.groupsForItem(selLine.itemId).length;
    $("#btnDisc").classList.toggle("on", S.discount);
    $("#btnDisc").textContent = S.discount ? `${c.discountLabel} ${c.discountPct}% ✓` : `Discount ${c.discountPct}%`;
    const empty = !S.lines.length;
    ["#btnHold", "#btnSend", "#btnCash", "#btnCharge"].forEach(s => $(s).disabled = empty);
    $("#heldCount").textContent = LS.get("pos.held", []).length;
    const n = S.lines.reduce((a, l) => a + l.qty, 0);
    $("#ticketBar").hidden = empty;
    $("#tbCount").textContent = n + (n === 1 ? " item" : " items");
    $("#tbTotal").textContent = money(t.total);
    if (empty) closeSheet();
  }

  $("#btnNote").onclick = () => {
    const l = S.lines[S.sel]; if (!l) return;
    const m = POS.modal(`<h2>Note for ${esc(l.name)}</h2><input class="notes" style="width:100%" value="${esc(l.notes)}" placeholder="e.g. allergy, no onions"><div class="modal-actions"><button class="btn ghost" data-a="c">Cancel</button><button class="btn primary" data-a="ok">Save</button></div>`);
    const inp = m.querySelector("input"); inp.focus();
    m.querySelector("[data-a=c]").onclick = m.close;
    m.querySelector("[data-a=ok]").onclick = () => { l.notes = inp.value.trim(); m.close(); renderTicket(); };
  };
  $("#btnMods").onclick = async () => {
    const l = S.lines[S.sel]; if (!l) return;
    const item = M.items.find(i => i.id === l.itemId);
    const r = await POS.pickModifiers(item, POS.groupsForItem(l.itemId), { basePrice: l.basePrice, current: l.modifiers, currentNotes: l.notes, okLabel: "Update" });
    if (r) { l.modifiers = r.modifiers; l.notes = r.notes; renderTicket(); }
  };
  $("#btnPrint").onclick = () => {
    if (!S.lines.length) { POS.toast("Ticket is empty"); return; }
    const o = syncOrder(S.order ? S.order.status : "open");
    const last = POS.lastTicket && POS.lastTicket();
    const rows = last && last.order && last.order.id === o.id ? (last.tenderRows || []) : [];
    POS.printSharePrompt({ order: o, lines: S.lines, unpaid: o.status !== "paid", tenderRows: rows }, "reprint");
  };
  $("#btnReprint").onclick = () => {
    if (S.lines.length && S.order) { $("#btnPrint").onclick(); return; }
    const last = POS.lastTicket && POS.lastTicket();
    if (!last || !last.order) { POS.toast("No previous ticket to reprint"); return; }
    POS.printSharePrompt({ order: last.order, lines: last.lines, tenderRows: last.tenderRows || [], unpaid: last.unpaid }, "reprint");
  };
  $("#btnDisc").onclick = () => { S.discount = !S.discount; renderTicket(); };
  $("#btnClear").onclick = () => {
    if (!S.lines.length) return;
    if (S.lines.some(l => l.saved) && !confirm("This ticket was already sent. Clear it from the screen? (It stays in the order history as sent.)")) return;
    if (!S.lines.some(l => l.saved) && !confirm("Clear this order?")) return;
    resetTicket();
  };
  function resetTicket() { S.lines = []; S.sel = -1; S.discount = false; S.order = null; renderTicket(); }

  function segs(id, key, after) {
    $(id).querySelectorAll("button").forEach(b => b.onclick = () => {
      S[key] = b.dataset.v; $(id).querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); after && after();
    });
  }
  segs("#orderType", "orderType", renderTicket);
  segs("#priceLevel", "level", renderTiles);

  // ---------- Orders ----------
  function syncOrder(status, extra) {
    const t = POS.totals(S.lines, S.discount);
    if (!S.order) S.order = { id: POS.uuid(), ticket: POS.nextTicket("P"), source: "pos", staff: "staff", _created: false, created_at: new Date().toISOString() };
    Object.assign(S.order, { order_type: S.orderType, status, price_level: S.level, subtotal: t.subtotal, discount: t.discount, tax: t.tax, total: t.total }, extra || {});
    return S.order;
  }
  async function persist(status, extra) {
    const o = syncOrder(status, extra);
    const r = await POS.saveOrder(o, S.lines);
    if (!r.synced) POS.toast("Saved on this device (offline) — will show in Backend > Orders on this device");
    renderTicket();
    return o;
  }

  $("#btnHold").onclick = async () => {
    const held = LS.get("pos.held", []);
    if (S.order && S.order._created) await POS.finalizeOrder(S.order, { status: "held" });
    held.unshift({ at: Date.now(), lines: S.lines, orderType: S.orderType, level: S.level, discount: S.discount, order: S.order, label: S.order ? S.order.ticket : "Held " + new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) });
    LS.set("pos.held", held);
    POS.toast("Order held");
    resetTicket();
  };
  $("#btnHeld").onclick = () => {
    const held = LS.get("pos.held", []);
    const m = POS.modal(`<h2>Held orders</h2>${held.length ? held.map((h, i) => {
      const t = POS.totals(h.lines, h.discount);
      return `<div class="list-row"><div><b>${esc(h.label)}</b><div class="muted">${h.lines.reduce((s, l) => s + l.qty, 0)} items · ${h.orderType === "dine_in" ? "Dine-in" : "Takeout"} · ${new Date(h.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</div></div><b>${money(t.total)}</b><button class="btn primary" data-i="${i}">Recall</button></div>`;
    }).join("") : `<p class="muted">No held orders.</p>`}<div class="modal-actions"><button class="btn" data-a="c">Close</button></div>`, { cls: "wide" });
    m.querySelector("[data-a=c]").onclick = m.close;
    m.querySelectorAll("[data-i]").forEach(b => b.onclick = () => {
      if (S.lines.length && !confirm("Replace the current ticket?")) return;
      const h = held.splice(+b.dataset.i, 1)[0]; LS.set("pos.held", held);
      Object.assign(S, { lines: h.lines, orderType: h.orderType, level: h.level, discount: h.discount, order: h.order, sel: -1 });
      document.querySelectorAll("#orderType button").forEach(x => x.classList.toggle("on", x.dataset.v === S.orderType));
      document.querySelectorAll("#priceLevel button").forEach(x => x.classList.toggle("on", x.dataset.v === S.level));
      m.close(); renderTiles(); renderTicket();
    });
  };
  $("#btnSend").onclick = async () => {
    if (!S.lines.some(l => !l.saved)) { POS.toast("Nothing new to send"); return; }
    const fresh = S.lines.filter(l => !l.saved).map(l => Object.assign({}, l));
    const o = await persist("sent");
    POS.toast(`Sent to kitchen · Ticket ${o.ticket}`);
    POS.maybePrintShare({ order: o, lines: fresh, title: "KITCHEN" }, "send");
  };

  const receiptHtml = POS.receiptHtml;
  function paidScreen(o, lines, tenderRows) {
    tenderRows = tenderRows || [];
    o.paid_at = o.paid_at || new Date().toISOString();
    const after = () => { resetTicket(); };
    if (POS.cfg().promptOnPay !== false) {
      POS.maybePrintShare({ order: o, lines: lines, tenderRows: tenderRows }, "paid", after);
      return;
    }
    const tenderLine = POS.tenderHtml(tenderRows);
    const m = POS.modal(`<h2>✅ Paid · Ticket ${esc(o.ticket)}</h2>${receiptHtml(o, lines, tenderLine)}<div class="modal-actions"><button class="btn" data-a="p">Print</button><button class="btn primary" data-a="n">New order</button></div>`, { sticky: true });
    m.querySelector("[data-a=p]").onclick = () => POS.printHtml(receiptHtml(o, lines, tenderLine));
    if (POS.cfg().autoPrintReceipt) POS.printHtml(receiptHtml(o, lines, tenderLine));
    m.querySelector("[data-a=n]").onclick = () => { m.close(); after(); };
  }

  // Cash
  $("#btnCash").onclick = () => {
    const t = POS.totals(S.lines, S.discount);
    let tendered = 0;
    const quick = [t.total, Math.ceil(t.total / 5) * 5, Math.ceil(t.total / 10) * 10, Math.ceil(t.total / 20) * 20, 50, 100].filter((v, i, a) => v >= t.total && a.indexOf(v) === i).slice(0, 4);
    const m = POS.modal(`<h2>Cash</h2><div class="pay-total">${money(t.total)}</div>
      <div class="quick">${quick.map(q => `<button class="btn" data-q="${q}">${q === t.total ? "Exact" : money(q)}</button>`).join("")}</div>
      <button class="btn" data-a="other" style="width:100%">Other amount…</button>
      <div class="change" id="chg"></div>
      <div class="modal-actions"><button class="btn ghost" data-a="c">Cancel</button><button class="btn green" data-a="ok" disabled>Complete</button></div>`, { sticky: true });
    const ok = m.querySelector("[data-a=ok]");
    const set = v => { tendered = v; m.querySelector("#chg").textContent = v >= t.total ? `Tendered ${money(v)} · Change ${money(v - t.total)}` : `Tendered ${money(v)} — not enough`; ok.disabled = v < t.total; };
    m.querySelectorAll("[data-q]").forEach(b => b.onclick = () => set(+b.dataset.q));
    m.querySelector("[data-a=other]").onclick = async () => { const v = await POS.keypad("Cash tendered"); if (v != null) set(v); };
    m.querySelector("[data-a=c]").onclick = m.close;
    ok.onclick = async () => {
      ok.disabled = true;
      const lines = S.lines.map(l => Object.assign({}, l));
      const o = await persist("paid", { tender: "cash" });
      if (o._created) await POS.finalizeOrder(o, { status: "paid", tender: "cash" });
      m.close();
      paidScreen(o, lines, [{ label: "Cash", amount: tendered }, { label: "Change", amount: tendered - o.total }]);
    };
  };

  // Charge: choose Card (Web Payments SDK), Card on file, Square app (Reader) hand-off, or Square Terminal
  $("#btnCharge").onclick = () => {
    const t = POS.totals(S.lines, S.discount);
    const c = POS.cfg();
    const cardOk = POS.squarePay && POS.squarePay.ready();
    const appOk = POS.squareApp && POS.squareApp.ready();
    const pf = POS.squareApp ? POS.squareApp.platform() : "other";
    const note = (on, msg) => on ? "" : `<small class="muted">${msg}</small>`;
    const m = POS.modal(`<h2>Charge</h2><div class="pay-total">${money(t.total)}</div>
      <div class="charge-opts">
        <button class="btn green" data-k="card" ${cardOk ? "" : "disabled"}>💳 Pay by card<small>Type or scan card · Apple Pay · Google Pay</small>${note(cardOk, "Needs Square keys — Backend › Settings")}</button>
        ${c.cardOnFileEnabled !== false ? `<button class="btn" data-k="cof" ${cardOk ? "" : "disabled"}>👤 Card on file<small>Find customer · charge a saved card</small>${note(cardOk, "Needs Square keys")}</button>` : ""}
        ${`<button class="btn" data-k="app" ${appOk && pf !== "other" ? "" : "disabled"}>📱 Square app (Reader)<small>Opens Square Point of Sale on this ${pf === "ios" ? "iPhone/iPad" : "device"}</small>${note(appOk && pf !== "other", appOk ? "Android or iOS with the Square app only" : "Needs Square Application ID — Backend › Settings")}</button>`}
        <button class="btn orange" data-k="term">📟 Square Terminal<small>Customer taps on the Terminal</small>${note(c.squareEnabled, "Terminal not paired yet")}</button>
      </div>
      <div class="modal-actions"><button class="btn ghost" data-a="c">Cancel</button></div>`, { cls: "charge-modal" });
    m.querySelector("[data-a=c]").onclick = m.close;
    m.querySelectorAll("[data-k]").forEach(b => b.onclick = () => {
      m.close();
      const k = b.dataset.k;
      if (k === "card" || k === "cof") chargeCard(k === "cof");
      else if (k === "app") chargeApp();
      else chargeTerminal();
    });
  };

  // Pay by card / card on file (Square Web Payments SDK -> Edge Function square-payment)
  async function chargeCard(startWithCustomer) {
    const lines = S.lines.map(l => Object.assign({}, l));
    const o = await persist("pending_payment");
    const r = await POS.squarePay.open({ order: o, lines, mode: "pos", startWithCustomer, pin: POS._mgrPin });
    if (!r) { POS.toast("Card payment cancelled — order still open"); return; }
    o.tip = r.tip || 0; o.paid_at = new Date().toISOString();
    Object.assign(o, { square_payment_id: r.payment_id, card_brand: r.card && r.card.brand, card_last4: r.card && r.card.last4 });
    await POS.finalizeOrder(o, { status: "paid", tender: r.tender, tip: o.tip, paid_at: o.paid_at });
    const rows = [];
    if (o.tip) rows.push({ label: "Tip", amount: o.tip });
    rows.push({ label: r.label + (r.env === "mock" ? " (TEST)" : r.env === "sandbox" ? " (SANDBOX)" : ""), amount: POS.round2(o.total + o.tip) });
    if (r.payment_id) rows.push({ label: "Square ref " + String(r.payment_id).slice(-8), amount: null });
    POS.toast("Approved · " + r.label);
    paidScreen(o, lines, rows);
  }

  // Square Point of Sale app hand-off (Reader paired to the Square app). The page is left and re-opened by Square's callback.
  async function chargeApp() {
    const lines = S.lines.map(l => Object.assign({}, l));
    const o = await persist("pending_payment");
    const r = POS.squareApp.charge(Object.assign({}, o), lines);
    if (r.error) { alert(r.error); return; }
    POS.toast("Opening Square…", 4000);
  }
  async function handleSquareAppReturn() {
    const cb = POS.squareApp && POS.squareApp.parseCallback();
    if (!cb) return;
    POS.squareApp.cleanUrl();
    const pend = POS.squareApp.peekPending();
    if (!pend || !pend.order || (cb.state && pend.order.id !== cb.state)) { if (!cb.ok) POS.toast(cb.message || "Square app returned no result", 4000); return; }
    const o = pend.order, lines = pend.lines || [];
    if (!cb.ok) {
      POS.squareApp.takePending();
      Object.assign(S, { lines: lines, order: o, sel: -1 }); renderTicket();
      afterUnlock = () => POS.modal(`<h2>Square app: not paid</h2><p>⚠️ ${esc(cb.message)}${cb.code ? ` <span class="muted">(${esc(cb.code)})</span>` : ""}</p><p class="muted">Ticket ${esc(o.ticket)} is back on screen and still open.</p><div class="modal-actions"><button class="btn primary" onclick="this.closest('.modal-back').remove()">OK</button></div>`);
      if ($("#lock").hidden) unlock();
      return;
    }
    POS.squareApp.takePending();
    const txn = cb.transaction_id || ("client:" + cb.client_transaction_id);
    o.paid_at = new Date().toISOString();
    await POS.finalizeOrder(o, { status: "paid", tender: "square_app", square_checkout_id: txn, paid_at: o.paid_at });
    const rows = [{ label: "Square card (Reader)", amount: o.total }, { label: "Square txn " + String(txn).slice(-10), amount: null }];
    afterUnlock = () => { POS.toast("Paid in Square app · Ticket " + o.ticket); S.order = o; S.lines = lines; paidScreen(o, lines, rows); };
    if ($("#lock").hidden) unlock();
  }

  // Square Terminal (Terminal API via Supabase Edge Function)
  async function chargeTerminal() {
    const lines = S.lines.map(l => Object.assign({}, l));
    const o = await persist("pending_payment");
    const amountCents = Math.round(o.total * 100);
    const m = POS.modal(`<h2>Charge Square</h2><div class="pay-total">${money(o.total)}</div><div id="sqBody"><div class="spinner"></div><p class="muted" style="text-align:center">Sending to Square Terminal…</p></div>
      <div class="modal-actions" id="sqAct"><button class="btn ghost" data-a="c">Cancel</button></div>`, { sticky: true });
    const body = m.querySelector("#sqBody"), act = m.querySelector("#sqAct");
    let polling = null, checkoutId = null, closed = false;
    const done = () => { closed = true; clearTimeout(polling); m.close(); };
    act.querySelector("[data-a=c]").onclick = async () => {
      if (checkoutId) { try { await POS.squareCall({ action: "cancel", checkout_id: checkoutId }); } catch (e) { } }
      done(); POS.toast("Charge cancelled — order still open");
    };
    const markPaid = async (tender, tip, extraRows) => {
      o.tip = tip || 0;
      o.paid_at = new Date().toISOString();
      await POS.finalizeOrder(o, { status: "paid", tender, tip: o.tip, square_checkout_id: checkoutId, paid_at: o.paid_at });
      const rows = extraRows && extraRows.length ? extraRows : [{ label: tender === "card_manual" ? "Card" : String(tender), amount: o.total }];
      done(); paidScreen(o, lines, rows);
    };
    try {
      const r = await POS.squareCall({
        action: "create", order_id: o.id, ticket: o.ticket, amount_cents: amountCents,
        line_items: lines.map(l => ({ name: l.name + (l.modifiers.length ? " (" + l.modifiers.map(x => x.name).join(", ") + ")" : ""), quantity: l.qty, unit_cents: Math.round(POS.lineUnit(l) * 100), note: l.notes || undefined })),
        discount_cents: Math.round(o.discount * 100), tax_cents: Math.round(o.tax * 100)
      });
      if (r.stub) {
        body.innerHTML = `<p>🔌 <b>Square Terminal isn't connected yet.</b></p><p class="muted">${esc(r.message)}</p><p class="muted">Order <b>${esc(o.ticket)}</b> is saved as <i>pending payment</i>. If you took the card on a separate Square reader, mark it paid below.</p>`;
        act.insertAdjacentHTML("beforeend", `<button class="btn orange" data-a="mp">Mark paid (card)</button>`);
        act.querySelector("[data-a=mp]").onclick = () => markPaid("card_manual");
        return;
      }
      checkoutId = r.checkout_id;
      body.innerHTML = `<div class="spinner"></div><p style="text-align:center"><b>Customer: tap, insert or swipe on the Square Terminal</b></p><p class="muted" style="text-align:center" id="sqStatus">Status: ${esc(r.status || "PENDING")}</p>`;
      const poll = async () => {
        if (closed) return;
        try {
          const s = await POS.squareCall({ action: "get", checkout_id: checkoutId });
          const st = m.querySelector("#sqStatus"); if (st) st.textContent = "Status: " + s.status;
          if (s.status === "COMPLETED") {
            const tipAmt = (s.tip_cents || 0) / 100;
            const rows = [{ label: "Square card", amount: o.total }];
            return markPaid("square", tipAmt, rows);
          }
          if (s.status === "CANCELED") { body.innerHTML = `<p>❌ Payment was cancelled on the Terminal (${esc(s.cancel_reason || "")}). The order is still open.</p>`; checkoutId = null; return; }
        } catch (e) { console.warn(e); }
        polling = setTimeout(poll, 2000);
      };
      polling = setTimeout(poll, 2000);
    } catch (e) {
      body.innerHTML = `<p>⚠️ Square error: ${esc(e.message)}</p><p class="muted">The order is saved as pending payment.</p>`;
    }
   }

  $("#btnRecent").onclick = () => {
    const all = LS.get("pos.orders", []).filter(o => o.source !== "kiosk").slice(0, 30);
    const m = POS.modal(`<h2>Recent orders (this device)</h2>${all.length ? all.map(o => `<div class="list-row"><div><b>${esc(o.ticket)}</b> <span class="pill">${esc(o.status)}</span><div class="muted">${esc(o.tender || "")} ${o.synced ? "· synced" : "· local only"}</div></div><b>${money(o.total)}</b></div>`).join("") : `<p class="muted">No orders yet.</p>`}<p class="muted">Full history (POS + kiosk) is in Backend › Orders.</p><div class="modal-actions"><button class="btn" data-a="c">Close</button></div>`, { cls: "wide" });
    m.querySelector("[data-a=c]").onclick = m.close;
  };

  renderCats(); renderTiles(); renderTicket();
  handleSquareAppReturn();
})();
