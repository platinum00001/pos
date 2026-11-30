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
      if (pin === want) { pin = ""; paintPin(); unlock(); }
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
  function unlock() { $("#lock").hidden = true; $("#app").hidden = false; }
  paintPin();
  $("#btnLock").onclick = lock;

  // ---------- Menu ----------
  await POS.loadMenu();
  $("#menuSrc").innerHTML = `<span class="status-dot ${POS.menuSource === "supabase" ? "" : "off"}"></span>Menu: ${esc(POS.menuSource)}`;
  const M = POS.menu;
  const cats = M.categories.filter(c => c.active !== false);
  S.cat = cats[0] && cats[0].id;
  function renderCats() {
    $("#cats").innerHTML = cats.map(c => `<button class="cat ${c.id === S.cat ? "on" : ""}" style="--c:${esc(c.color)}" data-c="${esc(c.id)}">${esc(c.name)}</button>`).join("");
    $("#cats").querySelectorAll(".cat").forEach(b => b.onclick = () => { S.cat = b.dataset.c; renderCats(); renderTiles(); });
  }
  function renderTiles() {
    const cat = cats.find(c => c.id === S.cat);
    const items = M.items.filter(i => i.category_id === S.cat && i.active !== false);
    $("#tiles").innerHTML = items.map(i => {
      const hasMods = POS.groupsForItem(i.id).length;
      const p = i.open_price ? "Open $" : money(POS.itemPrice(i, S.level));
      const hh = S.level === "happy_hour" && i.happy_hour_price != null ? `<span class="hh">HH</span>` : "";
      return `<button class="tile" style="background:${esc(cat.color)}" data-i="${esc(i.id)}">${hasMods ? `<span class="mods">⚙︎</span>` : ""}<span>${esc(i.name)}</span><span class="price">${p}${hh}</span></button>`;
    }).join("") || `<div class="empty">No items in this category</div>`;
    $("#tiles").querySelectorAll(".tile").forEach(b => b.onclick = () => addItem(M.items.find(i => i.id === b.dataset.i)));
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
    if (!o._created && !S.lines.some(l => l.saved)) { /* not saved yet: fine, print uses local data */ }
    const m = POS.modal(`<h2>Print · Ticket ${esc(o.ticket)}</h2><div class="t-pay" style="grid-template-columns:1fr 1fr;padding:0">
      <button class="btn" data-p="check" style="min-height:80px">🧾 Guest check</button><button class="btn" data-p="kitchen" style="min-height:80px">👨‍🍳 Kitchen chit (all items)</button></div>
      <p class="muted" style="font-size:13px">Uses the tablet's print dialog (Android print service / network printer). See docs/SETUP.md for thermal printers.</p>
      <div class="modal-actions"><button class="btn" data-a="c">Close</button></div>`);
    m.querySelector("[data-a=c]").onclick = m.close;
    m.querySelector("[data-p=check]").onclick = () => { m.close(); POS.printHtml(receiptHtml(o, S.lines, `<div style="text-align:center">-- not paid --</div>`)); };
    m.querySelector("[data-p=kitchen]").onclick = () => { m.close(); POS.printHtml(POS.kitchenChitHtml(o, S.lines)); };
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
    if (!S.order) S.order = { id: POS.uuid(), ticket: POS.nextTicket("P"), source: "pos", staff: "staff", _created: false };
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
    if (POS.cfg().printKitchenOnSend) POS.printHtml(POS.kitchenChitHtml(o, fresh));
  };

  const receiptHtml = POS.receiptHtml;
  function paidScreen(o, lines, tenderLine) {
    const m = POS.modal(`<h2>✅ Paid · Ticket ${esc(o.ticket)}</h2>${receiptHtml(o, lines, tenderLine)}<div class="modal-actions"><button class="btn" data-a="p">Print</button><button class="btn primary" data-a="n">New order</button></div>`, { sticky: true });
    m.querySelector("[data-a=p]").onclick = () => POS.printHtml(receiptHtml(o, lines, tenderLine));
    if (POS.cfg().autoPrintReceipt) POS.printHtml(receiptHtml(o, lines, tenderLine));
    m.querySelector("[data-a=n]").onclick = () => { m.close(); resetTicket(); };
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
      paidScreen(o, lines, `<div class="r"><span>Cash</span><span>${money(tendered)}</span></div><div class="r"><span>Change</span><span>${money(tendered - o.total)}</span></div>`);
    };
  };

  // Charge Square (Terminal API via Supabase Edge Function)
  $("#btnCharge").onclick = async () => {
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
    const markPaid = async (tender, tip, extraLine) => {
      await POS.finalizeOrder(o, { status: "paid", tender, tip: tip || 0, square_checkout_id: checkoutId });
      done(); paidScreen(o, lines, extraLine || `<div class="r"><span>${esc(tender)}</span><span>${money(o.total)}</span></div>`);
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
          if (s.status === "COMPLETED") return markPaid("square", (s.tip_cents || 0) / 100, `<div class="r"><span>Square card</span><span>${money(o.total)}</span></div>${s.tip_cents ? `<div class="r"><span>Tip</span><span>${money(s.tip_cents / 100)}</span></div>` : ""}`);
          if (s.status === "CANCELED") { body.innerHTML = `<p>❌ Payment was cancelled on the Terminal (${esc(s.cancel_reason || "")}). The order is still open.</p>`; checkoutId = null; return; }
        } catch (e) { console.warn(e); }
        polling = setTimeout(poll, 2000);
      };
      polling = setTimeout(poll, 2000);
    } catch (e) {
      body.innerHTML = `<p>⚠️ Square error: ${esc(e.message)}</p><p class="muted">The order is saved as pending payment.</p>`;
    }
  };

  $("#btnRecent").onclick = () => {
    const all = LS.get("pos.orders", []).filter(o => o.source !== "kiosk").slice(0, 30);
    const m = POS.modal(`<h2>Recent orders (this device)</h2>${all.length ? all.map(o => `<div class="list-row"><div><b>${esc(o.ticket)}</b> <span class="pill">${esc(o.status)}</span><div class="muted">${esc(o.tender || "")} ${o.synced ? "· synced" : "· local only"}</div></div><b>${money(o.total)}</b></div>`).join("") : `<p class="muted">No orders yet.</p>`}<p class="muted">Full history (POS + kiosk) is in Backend › Orders.</p><div class="modal-actions"><button class="btn" data-a="c">Close</button></div>`, { cls: "wide" });
    m.querySelector("[data-a=c]").onclick = m.close;
  };

  renderCats(); renderTiles(); renderTicket();
})();
