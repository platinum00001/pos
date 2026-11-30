/* Shared core for POS / Kiosk / Backend: config, menu loading, pricing, orders, Square call, modals. */
(function () {
  const ROOT = new URL("..", document.currentScript.src).href; // site root (works under /pos/ on GitHub Pages)
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { localStorage.setItem(k, JSON.stringify(v)); },
    del(k) { localStorage.removeItem(k); }
  };

  // One-time migration: devices that saved the old default staff PIN (1234) pick up the new default (7171).
  (function () {
    const st = LS.get("pos.settings", null);
    if (st && String(st.staffPin) === "1234" && !LS.get("pos.pinMigrated7171", false)) { delete st.staffPin; LS.set("pos.settings", st); }
    try { LS.set("pos.pinMigrated7171", true); } catch (e) {}
  })();
  function cfg() { return Object.assign({}, window.POS_CONFIG || {}, LS.get("pos.settings", {})); }
  function money(n) { return "$" + (Math.round((Number(n) || 0) * 100) / 100).toFixed(2); }
  function round2(n) { return Math.round((Number(n) || 0) * 100 + Number.EPSILON) / 100; }
  function uuid() {
    if (crypto.randomUUID) return crypto.randomUUID();
    return "10000000-1000-4000-8000-100000000000".replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));
  }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

  // ---------- Supabase REST (no SDK needed) ----------
  function sbHeaders(extra) {
    const c = cfg();
    return Object.assign({ apikey: c.supabaseKey, Authorization: "Bearer " + c.supabaseKey, "Content-Type": "application/json" }, extra || {});
  }
  function sbOn() { const c = cfg(); return !!(c.supabaseUrl && c.supabaseKey); }
  async function sbSelect(table, query) {
    // 8s timeout so a blocked network (e.g. Toast's locked Wi-Fi) falls back to the cached menu instead of hanging
    const ac = typeof AbortController === "function" ? new AbortController() : null;
    const tm = ac ? setTimeout(() => ac.abort(), 8000) : null;
    let r;
    try { r = await fetch(`${cfg().supabaseUrl}/rest/v1/${table}?${query || "select=*"}`, { headers: sbHeaders(), signal: ac ? ac.signal : undefined }); }
    finally { if (tm) clearTimeout(tm); }
    if (!r.ok) throw new Error(`${table}: ${r.status} ${await r.text()}`);
    return r.json();
  }
  async function sbInsert(table, rows) {
    const r = await fetch(`${cfg().supabaseUrl}/rest/v1/${table}`, { method: "POST", headers: sbHeaders({ Prefer: "return=minimal" }), body: JSON.stringify(rows) });
    if (!r.ok) throw new Error(`${table}: ${r.status} ${await r.text()}`);
  }
  async function rpc(fn, args) {
    const r = await fetch(`${cfg().supabaseUrl}/rest/v1/rpc/${fn}`, { method: "POST", headers: sbHeaders(), body: JSON.stringify(args || {}) });
    const t = await r.text();
    let j; try { j = JSON.parse(t); } catch (e) { j = t; }
    if (!r.ok) throw new Error((j && j.message) || t || r.status);
    return j;
  }

  // ---------- Menu ----------
  let MENU = null, MENU_SOURCE = "";
  function parseList(v) {
    if (!v) return [];
    if (Array.isArray(v)) return v.filter(Boolean);
    if (typeof v === "string") {
      try { const j = JSON.parse(v); return Array.isArray(j) ? j.filter(Boolean) : []; } catch (e) { return v ? [v] : []; }
    }
    return [];
  }
  function alsoIn(item) { return parseList(item && item.also_in); }
  function itemImages(item) {
    const imgs = parseList(item && item.images);
    if (imgs.length) return imgs;
    return item && item.image ? [item.image] : [];
  }
  function windowItemIds(m) {
    const listed = parseList(m && m.window_item_ids);
    if (listed.length) return listed;
    return parseList(cfg().windowItemIds);
  }
  function normalizeMenu(m) {
    const by = (a, b) => (a.sort || 0) - (b.sort || 0) || String(a.name).localeCompare(b.name);
    m.categories = (m.categories || []).slice().sort(by);
    m.items = (m.items || []).map(i => {
      const it = Object.assign({}, i, { price: Number(i.price) || 0, happy_hour_price: i.happy_hour_price == null || i.happy_hour_price === "" ? null : Number(i.happy_hour_price), also_in: alsoIn(i), images: parseList(i.images) });
      if (!it.images.length && it.image) it.images = [it.image];
      return it;
    }).sort(by);
    const winIds = windowItemIds(m);
    if (winIds.length) {
      const have = new Set(winIds);
      m.items.forEach(it => {
        if (have.has(it.id) && it.also_in.indexOf("window") < 0) it.also_in = it.also_in.concat(["window"]);
      });
      m.window_item_ids = winIds;
    } else {
      m.window_item_ids = m.items.filter(it => it.also_in.indexOf("window") >= 0).map(it => it.id);
    }
    m.modifier_groups = (m.modifier_groups || []).slice().sort(by);
    m.modifiers = (m.modifiers || []).map(x => Object.assign({}, x, { price: Number(x.price) || 0 })).sort(by);
    m.item_modifier_groups = (m.item_modifier_groups || []).slice().sort((a, b) => (a.sort || 0) - (b.sort || 0));
    return m;
  }
  function itemsInCategory(items, catId, opts) {
    opts = opts || {};
    const list = (items || []).filter(i => {
      if (opts.activeOnly !== false && i.active === false) return false;
      if (opts.excludeOpen && i.open_price) return false;
      return i.category_id === catId || alsoIn(i).indexOf(catId) >= 0;
    });
    if (catId === "window") {
      const order = windowItemIds(MENU || { items: list });
      const idx = {};
      order.forEach((id, n) => { idx[id] = n; });
      list.sort((a, b) => (idx[a.id] != null ? idx[a.id] : 999) - (idx[b.id] != null ? idx[b.id] : 999) || (a.sort || 0) - (b.sort || 0) || String(a.name).localeCompare(b.name));
    } else {
      list.sort((a, b) => (a.sort || 0) - (b.sort || 0) || String(a.name).localeCompare(b.name));
    }
    return list;
  }
  async function fetchBundledMenu() {
    const r = await fetch(ROOT + "menu.json", { cache: "no-store" });
    return r.json();
  }
  async function loadMenu() {
    if (sbOn()) {
      try {
        const [categories, items, modifier_groups, modifiers, item_modifier_groups] = await Promise.all([
          sbSelect("pos_categories"), sbSelect("pos_items"), sbSelect("pos_modifier_groups"), sbSelect("pos_modifiers"), sbSelect("pos_item_modifier_groups")
        ]);
        if (items.length) {
          MENU = normalizeMenu({ categories, items, modifier_groups, modifiers, item_modifier_groups });
          MENU_SOURCE = "supabase";
          LS.set("pos.menuCache", MENU);
          return MENU;
        }
      } catch (e) { console.warn("Supabase menu load failed, falling back", e); }
    }
    const cached = LS.get("pos.menuCache", null);
    if (cached && cached.items && cached.items.length) { MENU = normalizeMenu(cached); MENU_SOURCE = "offline cache"; return MENU; }
    MENU = normalizeMenu(await fetchBundledMenu()); MENU_SOURCE = "menu.json";
    return MENU;
  }
  function groupsForItem(itemId) {
    return MENU.item_modifier_groups.filter(x => x.item_id === itemId)
      .map(x => MENU.modifier_groups.find(g => g.id === x.group_id)).filter(Boolean)
      .map(g => Object.assign({}, g, { options: MENU.modifiers.filter(m => m.group_id === g.id) }));
  }
  function itemPrice(item, level) {
    if (level === "happy_hour" && item.happy_hour_price != null) return Number(item.happy_hour_price);
    return Number(item.price) || 0;
  }


  // ---------- Item photos / tiles ----------
  function imgUrl(src) { if (!src) return ""; return /^(https?:|data:|\/)/.test(src) ? src : ROOT + src; }
  const GLYPHS = {
    food: '<path d="M7 3v8a2 2 0 0 0 2 2v8M7 3v5M10 3v5M4 3v5a3 3 0 0 0 3 3"/><path d="M17 3c-1.7 0-3 2.2-3 5s1.3 4 3 4v9"/>',
    beer: '<path d="M6 8h9v11a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2z"/><path d="M15 11h2a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2h-2"/><path d="M6 8a2.5 2.5 0 0 1 2-4 3 3 0 0 1 5 0 2.5 2.5 0 0 1 2 4"/>',
    wine: '<path d="M8 3h8l-.5 5a3.5 3.5 0 0 1-7 0z"/><path d="M12 11.5V20M8.5 21h7"/>',
    liquor: '<path d="M5 5h14l-7 8z"/><path d="M12 13v7M8.5 21h7M16 3l-2 4"/>',
    nabev: '<path d="M6 8h10v8a4 4 0 0 1-4 4h-2a4 4 0 0 1-4-4z"/><path d="M16 10h1.5a2.5 2.5 0 0 1 0 5H16M9 3c0 1 1 1 1 2s-1 1-1 2M13 3c0 1 1 1 1 2s-1 1-1 2"/>',
    retail: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.3"/>'
  };
  function glyphFor(item) {
    const k = String(item.id || "") + " " + String(item.name || "").toLowerCase();
    const g = /beer/.test(k) ? "beer" : /wine/.test(k) ? "wine" : /liquor/.test(k) ? "liquor" : /n-a|n\/a|bev/.test(k) ? "nabev" : /retail/.test(k) ? "retail" : "food";
    return '<svg viewBox="0 0 24 24" aria-hidden="true">' + GLYPHS[g] + "</svg>";
  }
  // One tile renderer for POS + Kiosk. Photos show when "Show item photos" is on (per device, default on);
  // a photo that fails to load drops back to the text-only tile.
  function showPhotos() { return cfg().showPhotos !== false; }
  function tileHtml(item, cat, priceText, extra) {
    extra = extra || "";
    const attrs = `style="--cat:${esc(cat.color)}" data-cat="${esc(cat.id)}" data-i="${esc(item.id)}"`;
    const imgs = showPhotos() ? itemImages(item) : [];
    const src = imgs[0] ? imgUrl(imgs[0]) : "";
    const body = `<span class="t-body"><span class="nm">${esc(item.name)}</span><span class="price">${priceText}</span></span>`;
    if (src) {
      const flip = imgs.length > 1 ? `<span class="flip" data-flip title="Show other side" aria-label="Show other side">↻</span>` : "";
      const imgData = imgs.length > 1 ? ` data-images="${esc(imgs.join("|"))}" data-img-i="0"` : "";
      return `<button class="tile photo" ${attrs}${imgData}>${extra}${flip}<img src="${esc(src)}" alt="" loading="lazy" decoding="async" onerror="this.parentNode.className='tile';this.parentNode.removeChild(this)">${body}</button>`;
    }
    if (item.open_price) return `<button class="tile glyph" ${attrs}>${extra}<span class="t-body">${glyphFor(item)}<span class="nm">${esc(item.name)}</span><span class="price">${priceText}</span></span></button>`;
    return `<button class="tile" ${attrs}>${extra}${body}</button>`;
  }
  function bindTiles(root, onAdd) {
    if (!root) return;
    root.querySelectorAll(".tile").forEach(b => {
      const flip = b.querySelector("[data-flip]");
      if (flip) flip.onclick = function (e) {
        if (e.stopPropagation) e.stopPropagation();
        if (e.preventDefault) e.preventDefault();
        const list = (b.getAttribute("data-images") || "").split("|").filter(Boolean);
        if (list.length < 2) return;
        let i = (Number(b.getAttribute("data-img-i")) || 0) + 1;
        if (i >= list.length) i = 0;
        b.setAttribute("data-img-i", String(i));
        const im = b.querySelector("img");
        if (im) im.src = imgUrl(list[i]);
      };
      b.onclick = function (e) {
        if (e.target && e.target.closest && e.target.closest("[data-flip]")) return;
        const item = (MENU.items || []).find(x => x.id === b.dataset.i);
        if (item && onAdd) onAdd(item);
      };
    });
  }
  function theme() { return /\btheme-classic\b/.test(document.documentElement.className) ? "classic" : "syren"; }
  const LOGO = "assets/brand/syren-logo-320.png";
  try { if (theme() === "syren") (new Image()).src = ROOT + LOGO; } catch (e) {} // warm the cache so the receipt logo is ready before print

  // ---------- Pricing ----------
  function lineUnit(line) { return round2(line.basePrice + (line.modifiers || []).reduce((s, m) => s + (Number(m.price) || 0), 0)); }
  function lineTotal(line) { return round2(lineUnit(line) * line.qty); }
  function totals(lines, discountOn) {
    const c = cfg();
    const subtotal = round2(lines.reduce((s, l) => s + lineTotal(l), 0));
    const discount = discountOn ? round2(subtotal * (Number(c.discountPct) || 0) / 100) : 0;
    const taxable = round2(subtotal - discount);
    const tax = round2(taxable * (Number(c.taxRate) || 0));
    return { subtotal, discount, tax, total: round2(taxable + tax) };
  }

  // ---------- Orders ----------
  function nextTicket(prefix) {
    const day = new Date().toISOString().slice(0, 10);
    const st = LS.get("pos.ticketSeq", { day, n: 0 });
    if (st.day !== day) { st.day = day; st.n = 0; }
    st.n += 1; LS.set("pos.ticketSeq", st);
    return prefix + "-" + String(st.n).padStart(3, "0");
  }
  function orderItemRows(orderId, lines) {
    return lines.map(l => ({ id: l.rowId || (l.rowId = uuid()), order_id: orderId, item_id: l.itemId, name: l.name, qty: l.qty, unit_price: lineUnit(l),
      modifiers: (l.modifiers || []).map(m => ({ group: m.group, name: m.name, price: m.price })), notes: l.notes || null, line_total: lineTotal(l) }));
  }
  function saveLocalOrder(o) {
    const all = LS.get("pos.orders", []);
    const i = all.findIndex(x => x.id === o.id);
    if (i >= 0) all[i] = Object.assign(all[i], o); else all.unshift(o);
    LS.set("pos.orders", all.slice(0, 500));
  }
  /** Create order + items (only the lines not yet saved). Returns {synced:boolean} */
  async function saveOrder(order, lines) {
    const newLines = lines.filter(l => !l.saved);
    const local = Object.assign({}, order, { items: orderItemRows(order.id, lines), synced: false });
    let synced = false;
    if (sbOn()) {
      try {
        if (!order._created) {
          const row = Object.assign({}, order); delete row._created;
          await sbInsert("pos_orders", [row]);
          order._created = true;
        } else {
          await rpc("pos_finalize_order", { p_id: order.id, p_status: order.status, p_subtotal: order.subtotal, p_discount: order.discount, p_tax: order.tax, p_total: order.total });
        }
        if (newLines.length) await sbInsert("pos_order_items", orderItemRows(order.id, newLines));
        newLines.forEach(l => l.saved = true);
        synced = true;
      } catch (e) { console.warn("Order sync failed; kept locally", e); }
    }
    local.synced = synced; local._created = order._created;
    saveLocalOrder(local);
    return { synced };
  }
  async function finalizeOrder(order, patch) {
    Object.assign(order, patch);
    saveLocalOrder(Object.assign({}, order));
    if (!sbOn() || !order._created) return false;
    try {
      await rpc("pos_finalize_order", { p_id: order.id, p_status: order.status, p_tender: order.tender || null, p_tip: order.tip == null ? null : order.tip,
        p_square_checkout_id: order.square_checkout_id || null, p_subtotal: order.subtotal, p_discount: order.discount, p_tax: order.tax, p_total: order.total });
      return true;
    } catch (e) { console.warn(e); return false; }
  }

  // ---------- Square Terminal (via Supabase Edge Function) ----------
  async function squareCall(body) {
    const c = cfg();
    if (!c.squareEnabled) return { stub: true, message: "Square Terminal is not connected yet (squareEnabled=false). See README to turn it on." };
    const r = await fetch(`${c.supabaseUrl}/functions/v1/${c.squareFunctionName}`, { method: "POST", headers: sbHeaders(), body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || j.message || ("Square function error " + r.status));
    return j;
  }

  // ---------- UI helpers ----------
  function el(html) { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; }
  function modal(html, opts) {
    const wrap = el(`<div class="modal-back"><div class="modal ${opts && opts.cls || ""}">${html}</div></div>`);
    document.body.appendChild(wrap);
    wrap.close = () => wrap.remove();
    if (!(opts && opts.sticky)) wrap.addEventListener("click", e => { if (e.target === wrap) wrap.close(); });
    return wrap;
  }
  function toast(msg, ms) {
    const t = el(`<div class="toast">${esc(msg)}</div>`); document.body.appendChild(t);
    setTimeout(() => t.remove(), ms || 2200);
  }
  /** Numeric keypad modal. resolves number or null. mode: "money" | "pin" */
  function keypad(title, opts) {
    opts = opts || {};
    return new Promise(res => {
      let v = "";
      const m = modal(`<h2>${esc(title)}</h2><div class="kp-display"></div>
        <div class="keypad">${[1,2,3,4,5,6,7,8,9,opts.mode === "pin" ? "C" : "00",0,"⌫"].map(k => `<button data-k="${k}">${k}</button>`).join("")}</div>
        <div class="modal-actions"><button class="btn ghost" data-a="cancel">Cancel</button><button class="btn primary" data-a="ok">${esc(opts.okLabel || "OK")}</button></div>`, { cls: "kp", sticky: true });
      const disp = m.querySelector(".kp-display");
      const show = () => { disp.textContent = opts.mode === "pin" ? "•".repeat(v.length) || " " : money((parseInt(v || "0", 10)) / 100); };
      show();
      m.querySelectorAll("[data-k]").forEach(b => b.onclick = () => {
        const k = b.dataset.k;
        if (k === "⌫") v = v.slice(0, -1); else if (k === "C") v = ""; else if (v.length < 8) v += k;
        show();
      });
      m.querySelector("[data-a=cancel]").onclick = () => { m.close(); res(null); };
      m.querySelector("[data-a=ok]").onclick = () => { m.close(); res(opts.mode === "pin" ? v : parseInt(v || "0", 10) / 100); };
    });
  }

  /** Modifier picker. Resolves {modifiers, notes} or null. */
  function pickModifiers(item, groups, opts) {
    opts = opts || {};
    return new Promise(res => {
      const sel = {}; groups.forEach(g => sel[g.id] = new Set());
      (opts.current || []).forEach(m => { if (sel[m.groupId]) sel[m.groupId].add(m.id); });
      const m = modal(`<h2>${esc(item.name)} <span class="muted">${money(opts.basePrice == null ? item.price : opts.basePrice)}</span></h2>
        <div class="mod-groups">${groups.map(g => `
          <div class="mod-group" data-g="${g.id}">
            <div class="mod-head"><b>${esc(g.name)}</b>
              <span class="pill ${g.min_select > 0 ? "req" : ""}">${g.min_select > 0 ? "Required" : "Optional"} · ${g.min_select === g.max_select ? "choose " + g.max_select : (g.min_select ? "min " + g.min_select + ", " : "") + "max " + g.max_select}</span></div>
            <div class="mod-opts">${g.options.map(o => `<button class="mod-opt" data-o="${o.id}">${esc(o.name)}${o.price ? `<small>+${money(o.price)}</small>` : ""}</button>`).join("")}</div>
          </div>`).join("")}
          ${opts.notes === false ? "" : `<label class="notes-lbl">Item note<input class="notes" placeholder="e.g. no onions, sauce on side" value="${esc(opts.currentNotes || "")}"></label>`}
        </div>
        <div class="mod-err"></div>
        <div class="modal-actions"><button class="btn ghost" data-a="cancel">Cancel</button><button class="btn primary" data-a="ok">${esc(opts.okLabel || "Add to order")}</button></div>`, { cls: "wide", sticky: true });
      const paint = () => m.querySelectorAll(".mod-group").forEach(gEl => {
        const g = gEl.dataset.g; gEl.querySelectorAll(".mod-opt").forEach(b => b.classList.toggle("on", sel[g].has(b.dataset.o)));
      });
      m.querySelectorAll(".mod-group").forEach(gEl => {
        const g = groups.find(x => x.id === gEl.dataset.g);
        gEl.querySelectorAll(".mod-opt").forEach(b => b.onclick = () => {
          const s = sel[g.id], id = b.dataset.o;
          if (s.has(id)) s.delete(id);
          else if (g.max_select === 1) { s.clear(); s.add(id); }
          else if (s.size < g.max_select) s.add(id);
          else toast(`Max ${g.max_select} for ${g.name}`);
          paint();
        });
      });
      paint();
      m.querySelector("[data-a=cancel]").onclick = () => { m.close(); res(null); };
      m.querySelector("[data-a=ok]").onclick = () => {
        const bad = groups.find(g => sel[g.id].size < g.min_select);
        if (bad) { m.querySelector(".mod-err").textContent = `Please choose ${bad.min_select} for “${bad.name}”.`; return; }
        const mods = [];
        groups.forEach(g => g.options.forEach(o => { if (sel[g.id].has(o.id)) mods.push({ id: o.id, groupId: g.id, group: g.name, name: o.name, price: Number(o.price) || 0 }); }));
        const n = m.querySelector(".notes");
        m.close(); res({ modifiers: mods, notes: n ? n.value.trim() : "" });
      };
    });
  }

  // ---------- Printing (browser print -> any printer Android/Chrome can reach, 80mm-friendly) ----------
  function printHtml(html) {
    let area = document.getElementById("printArea");
    if (!area) { area = document.createElement("div"); area.id = "printArea"; area.className = "print-area"; document.body.appendChild(area); }
    area.innerHTML = html;
    document.documentElement.classList.add("printing");
    setTimeout(function () {
      window.print();
      setTimeout(function () { document.documentElement.classList.remove("printing"); }, 500);
    }, 50);
  }
  function fmtTime(d) { return (d || new Date()).toLocaleString([], { month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" }); }
  function orderWhen(order) {
    const t = order && (order.paid_at || order.created_at);
    const d = t ? new Date(t) : new Date();
    return isNaN(d.getTime()) ? new Date() : d;
  }
  function kitchenChitHtml(order, lines, title) {
    return `<div class="chit"><div class="chit-h">${esc(title || "KITCHEN")}</div>
      <div class="chit-big">${esc(order.ticket || "")}</div>
      <div class="chit-meta">${order.order_type === "dine_in" ? "DINE-IN" : "TAKEOUT"}${order.customer_name ? " · " + esc(order.customer_name) : ""}${order.source === "kiosk" ? " · KIOSK" : ""}<br>${fmtTime(orderWhen(order))}</div>
      <hr>${lines.map(l => `<div class="chit-line"><b>${l.qty} × ${esc(l.name)}</b>${(l.modifiers || []).map(m => `<div class="chit-mod">+ ${esc(m.name)}</div>`).join("")}${l.notes ? `<div class="chit-note">** ${esc(l.notes)} **</div>` : ""}</div>`).join("")}
      <hr><div class="chit-meta">${lines.reduce((s, l) => s + l.qty, 0)} item(s)</div></div>`;
  }
  function receiptHtml(order, lines, tenderLines) {
    const c = cfg();
    return `<div class="receipt"><div style="text-align:center">${theme() === "syren" ? `<img class="r-logo" src="${ROOT + LOGO}" alt="" onerror="this.style.display='none'">` : ""}<b class="r-brand" style="font-size:1.2em">${esc(c.brand)}</b><br>${esc(c.tagline || "")}<br>Ticket ${esc(order.ticket || "")} · ${order.order_type === "dine_in" ? "Dine-in" : "Takeout"}<br>${fmtTime(orderWhen(order))}</div><hr>
      ${lines.map(l => `<div class="r"><span>${l.qty} ${esc(l.name)}</span><span>${money(lineTotal(l))}</span></div>${(l.modifiers || []).map(m => `<div>&nbsp;&nbsp;+ ${esc(m.name)}${m.price ? " " + money(m.price) : ""}</div>`).join("")}${l.notes ? `<div>&nbsp;&nbsp;"${esc(l.notes)}"</div>` : ""}`).join("")}<hr>
      <div class="r"><span>Subtotal</span><span>${money(order.subtotal)}</span></div>${order.discount ? `<div class="r"><span>Discount</span><span>-${money(order.discount)}</span></div>` : ""}
      <div class="r"><span>Tax</span><span>${money(order.tax)}</span></div>${order.tip ? `<div class="r"><span>Tip</span><span>${money(order.tip)}</span></div>` : ""}<div class="r"><b>Total</b><b>${money(round2((Number(order.total) || 0) + (Number(order.tip) || 0)))}</b></div>${tenderLines || ""}
      <hr><div style="text-align:center">${theme() === "syren" ? "Thank you — see you at the harbour!<br>syrenharbour.com" : "Thank you!"}</div></div>`;
  }

  function applyBrand() {
    const c = cfg();
    document.querySelectorAll("[data-brand]").forEach(e => e.textContent = c.brand);
    document.querySelectorAll("[data-tagline]").forEach(e => e.textContent = c.tagline || "");
    if (document.title.includes("{brand}")) document.title = document.title.replace("{brand}", c.brand);
  }
  // Older Chromium (Toast tablets, Chrome < 84) lacks flexbox "gap": detect and add a CSS fallback class.
  function detectFlexGap() {
    const d = document.createElement("div");
    d.style.cssText = "display:flex;flex-direction:column;row-gap:1px;position:absolute;visibility:hidden";
    d.appendChild(document.createElement("div")); d.appendChild(document.createElement("div"));
    document.body.appendChild(d); const ok = d.scrollHeight === 1; d.remove();
    if (!ok) document.documentElement.className += " no-flexgap";
  }
  document.addEventListener("DOMContentLoaded", function () { applyBrand(); detectFlexGap(); });

  window.POS = { ROOT, LS, imgUrl, tileHtml, bindTiles, itemsInCategory, alsoIn, itemImages, glyphFor, theme, showPhotos, cfg, money, round2, uuid, esc, el, modal, toast, keypad, pickModifiers, applyBrand,
    sbOn, sbSelect, sbInsert, rpc, loadMenu, fetchBundledMenu, normalizeMenu, get menu() { return MENU; }, get menuSource() { return MENU_SOURCE; },
    groupsForItem, itemPrice, printHtml, kitchenChitHtml, receiptHtml, lineUnit, lineTotal, totals, nextTicket, saveOrder, finalizeOrder, saveLocalOrder, squareCall };
})();

// PWA: register the service worker at the site root (works under a GitHub Pages subpath)
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => {
    const root = new URL("..", document.querySelector('script[src$="pos-core.js"]').src).href;
    navigator.serviceWorker.register(root + "sw.js", { scope: root }).catch(e => console.warn("SW", e));
  });
}
