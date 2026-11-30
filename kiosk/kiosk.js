/* Customer self-order kiosk: no staff functions. Orders saved with source=kiosk. */
(async function () {
  const { money, esc } = POS;
  const $ = s => document.querySelector(s);
  const C = POS.cfg();
  const S = { lines: [], cat: null };
  let idleT;
  $("#welcome").onclick = () => { $("#welcome").hidden = true; bump(); };
  await POS.loadMenu();
  const M = POS.menu;
  const hidden = new Set(C.kioskHiddenCategories || []);
  const cats = M.categories.filter(c => c.active !== false && !hidden.has(c.id) && POS.itemsInCategory(M.items, c.id, { excludeOpen: true }).length);
  S.cat = cats[0] && cats[0].id;

  // idle reset
  function bump() { clearTimeout(idleT); idleT = setTimeout(reset, (C.kioskIdleSeconds || 90) * 1000); }
  ["pointerdown", "keydown"].forEach(ev => document.addEventListener(ev, bump, true));
  function reset() {
    document.querySelectorAll(".modal-back").forEach(m => m.remove());
    $(".cart").classList.remove("open");
    S.lines = []; S.cat = cats[0] && cats[0].id; renderCats(); renderTiles(); renderCart();
    $("#welcome").hidden = false;
  }
  $("#startOver").onclick = () => { if (!S.lines.length || confirm("Start over and clear your order?")) reset(); };

  function renderCats() {
    $("#cats").innerHTML = cats.map(c => `<button class="k-cat ${c.id === S.cat ? "on" : ""}" style="--cat:${esc(c.color)}" data-cat="${esc(c.id)}" data-c="${esc(c.id)}">${esc(c.name)}</button>`).join("");
    $("#cats").querySelectorAll("button").forEach(b => b.onclick = () => { S.cat = b.dataset.c; renderCats(); renderTiles(); });
  }
  function renderTiles() {
    const cat = cats.find(c => c.id === S.cat); if (!cat) return;
    const items = POS.itemsInCategory(M.items, S.cat, { excludeOpen: true });
    $("#tiles").innerHTML = items.map(i => POS.tileHtml(i, cat, money(i.price) + (POS.groupsForItem(i.id).length ? " · options" : ""))).join("");
    POS.bindTiles($("#tiles"), add);
  }
  async function add(item) {
    const groups = POS.groupsForItem(item.id);
    let mods = [], notes = "";
    if (groups.length) {
      const r = await POS.pickModifiers(item, groups, { basePrice: item.price, okLabel: "Add to my order" });
      if (!r) return; mods = r.modifiers; notes = r.notes;
    }
    const same = S.lines.find(l => l.itemId === item.id && !l.notes && !notes && JSON.stringify(l.modifiers) === JSON.stringify(mods));
    if (same) same.qty++; else S.lines.push({ itemId: item.id, name: item.name, basePrice: Number(item.price), qty: 1, modifiers: mods, notes, saved: false });
    POS.toast(`Added ${item.name}`, 1200);
    renderCart();
  }
  function renderCart() {
    $("#lines").innerHTML = S.lines.length ? S.lines.map((l, i) => `<div class="c-line"><div class="row"><div class="nm">${esc(l.name)}</div><b>${money(POS.lineTotal(l))}</b></div>
      ${l.modifiers.map(m => `<div class="sub">+ ${esc(m.name)}${m.price ? " " + money(m.price) : ""}</div>`).join("")}${l.notes ? `<div class="sub">“${esc(l.notes)}”</div>` : ""}
      <div class="row qty" style="margin-top:8px"><button data-i="${i}" data-a="dec">−</button><b>${l.qty}</b><button data-i="${i}" data-a="inc">+</button></div></div>`).join("")
      : `<div class="empty">Tap an item to add it</div>`;
    $("#lines").querySelectorAll("[data-a]").forEach(b => b.onclick = () => {
      const l = S.lines[+b.dataset.i]; if (b.dataset.a === "inc") l.qty++; else if (--l.qty < 1) S.lines.splice(+b.dataset.i, 1); renderCart();
    });
    const t = POS.totals(S.lines, false);
    $("#tot").innerHTML = `<div><span>Subtotal</span><span>${money(t.subtotal)}</span></div><div><span>Tax</span><span>${money(t.tax)}</span></div><div class="t"><span>Total</span><span>${money(t.total)}</span></div>`;
    $("#place").disabled = !S.lines.length;
    const n = S.lines.reduce((a, l) => a + l.qty, 0);
    $("#cartBar").hidden = !n;
    $("#cbCount").textContent = n + (n === 1 ? " item" : " items");
    $("#cbTotal").textContent = money(t.total);
    if (!n) $(".cart").classList.remove("open");
  }
  $("#cartBar").onclick = () => $(".cart").classList.add("open");
  $("#cartClose").onclick = () => $(".cart").classList.remove("open");
  $("#place").onclick = () => {
    let type = "takeout";
    const payCard = !!(POS.cfg().kioskCardEnabled && POS.squarePay && POS.squarePay.ready());
    const m = POS.modal(`<h2>Almost done!</h2>
      <div class="big-choice"><button data-t="dine_in">🍽️ Eat here</button><button data-t="takeout" class="on">🥡 Take out</button></div>
      <label class="notes-lbl field">Your first name (for pickup)<input class="notes" id="nm" maxlength="30" placeholder="Name"></label>
      <div class="modal-actions"><button class="btn" data-a="c">Back</button>${payCard ? `<button class="btn" data-a="ok">Pay at counter</button><button class="btn green" data-a="card">💳 Pay now by card</button>` : `<button class="btn green" data-a="ok">Place order</button>`}</div>`, { cls: "wide" });
    m.querySelectorAll("[data-t]").forEach(b => b.onclick = () => { type = b.dataset.t; m.querySelectorAll("[data-t]").forEach(x => x.classList.toggle("on", x === b)); });
    m.querySelector("[data-a=c]").onclick = m.close;
    const cardBtn = m.querySelector("[data-a=card]");
    if (cardBtn) cardBtn.onclick = async e => {
      e.target.disabled = true;
      const t = POS.totals(S.lines, false);
      const o = { id: POS.uuid(), ticket: POS.nextTicket("K"), source: "kiosk", order_type: type, status: "pending_payment", price_level: "standard",
        subtotal: t.subtotal, discount: 0, tax: t.tax, total: t.total, customer_name: m.querySelector("#nm").value.trim() || null, notes: "Kiosk card payment", _created: false, created_at: new Date().toISOString() };
      const lines = S.lines.map(l => Object.assign({}, l));
      try { await POS.saveOrder(o, S.lines); }
      catch (err) { console.warn(err); e.target.disabled = false; POS.toast("Couldn't start payment — please try again or ask staff"); return; }
      m.close();
      clearTimeout(idleT);
      const r = await POS.squarePay.open({ order: o, lines, mode: "kiosk" });
      bump();
      if (!r) {
        if (confirm("Payment cancelled. Send your order and pay at the counter instead?")) {
          await POS.finalizeOrder(o, { status: "sent" });
          POS.printSharePrompt({ order: o, lines: lines, unpaid: true, title: "ORDER - PAY AT COUNTER" }, "kiosk", () => reset());
        } else { await POS.finalizeOrder(o, { status: "void" }); }
        return;
      }
      o.tip = r.tip || 0; o.paid_at = new Date().toISOString();
      await POS.finalizeOrder(o, { status: "paid", tender: r.tender, tip: o.tip, paid_at: o.paid_at });
      const rows = (o.tip ? [{ label: "Tip", amount: o.tip }] : []).concat([{ label: r.label, amount: POS.round2(o.total + o.tip) }]);
      if (C.kioskPrintSlip) POS.printHtml(POS.kitchenChitHtml(o, lines, "ORDER - PAID"));
      const d = POS.printSharePrompt({ order: o, lines: lines, tenderRows: rows, title: "ORDER - PAID" }, "kiosk", () => reset());
      d.querySelectorAll(".muted").forEach(function (tot) { if (/pay at the counter/.test(tot.textContent)) tot.textContent = "Paid " + money(o.total + o.tip) + " · " + r.label + ". Thank you!"; });
      let to = setTimeout(function () { if (document.body.contains(d)) { d.close(); reset(); } }, 30000);
      d.addEventListener("pointerdown", function () { clearTimeout(to); to = setTimeout(function () { if (document.body.contains(d)) { d.close(); reset(); } }, 60000); }, true);
    };
    m.querySelector("[data-a=ok]").onclick = async e => {
      e.target.disabled = true;
      const t = POS.totals(S.lines, false);
      const o = { id: POS.uuid(), ticket: POS.nextTicket("K"), source: "kiosk", order_type: type, status: "sent", price_level: "standard",
        subtotal: t.subtotal, discount: 0, tax: t.tax, total: t.total, customer_name: m.querySelector("#nm").value.trim() || null, notes: "Pay at counter", _created: false, created_at: new Date().toISOString() };
      const lines = S.lines.map(l => Object.assign({}, l));
      try { await POS.saveOrder(o, S.lines); }
      catch (err) { console.warn(err); e.target.disabled = false; POS.toast("Couldn't place order — please try again or ask staff"); return; }
      m.close();
      if (C.kioskPrintSlip) POS.printHtml(POS.kitchenChitHtml(o, lines, "ORDER - PAY AT COUNTER"));
      const d = POS.printSharePrompt({ order: o, lines: lines, unpaid: true, title: "ORDER - PAY AT COUNTER" }, "kiosk", () => reset());
      let to = setTimeout(function go() { if (document.body.contains(d)) { d.close(); reset(); } }, 30000);
      d.addEventListener("pointerdown", function () { clearTimeout(to); to = setTimeout(function () { if (document.body.contains(d)) { d.close(); reset(); } }, 60000); }, true);
    };
  };
  renderCats(); renderTiles(); renderCart();
})();
