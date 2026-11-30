/* Backend: menu admin, modifier groups, orders list, settings */
(async function () {
  const { money, esc, LS } = POS;
  const $ = s => document.querySelector(s);
  let PIN = null, W = null, dirty = false, selCat = null;

  // ---------- gate ----------
  async function checkPin(p) {
    if (POS.sbOn()) { try { return await POS.rpc("pos_check_manager_pin", { p_pin: p }) === true; } catch (e) { console.warn(e); } }
    return p === String(POS.cfg().staffPin); // offline fallback
  }
  $("#enter").onclick = async () => {
    const p = await POS.keypad("Manager PIN", { mode: "pin", okLabel: "Unlock" });
    if (p == null) return;
    if (await checkPin(p)) { PIN = p; $("#gate").hidden = true; $("#app").hidden = false; init(); }
    else POS.toast("Wrong PIN");
  };

  async function init() {
    await POS.loadMenu();
    W = JSON.parse(JSON.stringify(POS.menu));
    selCat = W.categories[0] && W.categories[0].id;
    document.querySelectorAll("#tabs button").forEach(b => b.onclick = () => show(b.dataset.t));
    $("#save").onclick = saveMenu;
    renderMenu(); renderMods(); renderSettings();
  }
  function show(t) {
    document.querySelectorAll("#tabs button").forEach(b => b.classList.toggle("on", b.dataset.t === t));
    ["menu", "mods", "orders", "settings"].forEach(v => $("#v-" + v).hidden = v !== t);
    if (t === "orders") renderOrders();
  }
  function markDirty() { dirty = true; $("#dirty").hidden = false; }
  window.addEventListener("beforeunload", e => { if (dirty) { e.preventDefault(); e.returnValue = ""; } });
  const newId = name => (String(name || "x").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "x") + "-" + Math.random().toString(36).slice(2, 6);

  async function saveMenu() {
    if (!POS.sbOn()) { POS.toast("Supabase not configured — use Download menu.json"); return; }
    W.items.forEach(i => { i.price = Number(i.price) || 0; i.happy_hour_price = i.happy_hour_price === "" || i.happy_hour_price == null ? null : Number(i.happy_hour_price); });
    try {
      await POS.rpc("pos_admin_save_menu", { p_pin: PIN, p_menu: W });
      dirty = false; $("#dirty").hidden = true;
      LS.set("pos.menuCache", W);
      POS.toast("Menu saved ✓ — POS and Kiosk pick it up on next load");
    } catch (e) { alert("Save failed: " + e.message); }
  }

  // ---------- Menu tab ----------
  function renderMenu() {
    const cat = W.categories.find(c => c.id === selCat);
    const items = POS.itemsInCategory(W.items, selCat, { activeOnly: false });
    const catCount = c => POS.itemsInCategory(W.items, c.id, { activeOnly: false }).length;
    $("#v-menu").innerHTML = `<div class="cols">
      <div class="card"><h3>Categories <button class="btn sm" id="addCat">+ Add</button></h3>
        <div class="clist">${W.categories.map(c => `<button class="ci ${c.id === selCat ? "on" : ""}" style="--c:${esc(c.color)}" data-c="${esc(c.id)}">${esc(c.name)}${c.active === false ? " (hidden)" : ""}<small>${catCount(c)}</small></button>`).join("")}</div>
        <hr style="border-color:var(--line)">
        <button class="btn sm" id="dl">Download menu.json</button> <label class="btn sm" style="display:inline-flex;align-items:center">Import JSON<input type="file" id="imp" accept=".json" hidden></label>
        <button class="btn sm" id="resetBundled" style="margin-top:6px">Load bundled menu.json</button>
        <p class="muted" style="font-size:13px">Menu source: ${esc(POS.menuSource)}</p>
      </div>
      <div>${cat ? `
        <div class="card" style="margin-bottom:14px"><h3>Category</h3>
          <div class="row2"><label class="field">Name<input id="cName" value="${esc(cat.name)}"></label>
          <label class="field">Tile color<input id="cColor" type="color" value="${esc(cat.color)}" style="height:44px"></label></div>
          <div class="row2"><label class="field">Sort order<input id="cSort" type="number" value="${cat.sort || 0}"></label>
          <label class="field">Visible<input id="cAct" type="checkbox" ${cat.active !== false ? "checked" : ""}></label></div>
          <button class="btn red sm" id="delCat">Delete category (and its items)</button>
        </div>
        <div class="card"><h3>Items in ${esc(cat.name)} <button class="btn sm" id="addItem">+ Add item</button></h3>
          <p class="muted" style="font-size:13px;margin:0 0 10px">${cat.id === "window" ? "Window is a takeout quick-pick: it shows existing items (same prices) so you can ring them from one tab. Check or uncheck Window on an item, or toggle it here." : "Check <b>Window</b> to also show this item on the Window takeout tab without creating a second price."}</p>
          <table class="wide"><thead><tr><th>Photo</th><th>Name</th><th>Price</th><th>Happy Hr</th><th>Open $</th><th>Active</th><th>Window</th><th>Sort</th><th>Modifier groups</th><th></th></tr></thead><tbody>
          ${items.map(i => `<tr data-i="${esc(i.id)}"><td class="ph"><span class="thumb">${i.image ? `<img src="${esc(POS.imgUrl(i.image))}" alt="" loading="lazy" onerror="this.remove()">` : ""}</span><input type="text" data-f="image" value="${esc(i.image || "")}" placeholder="assets/items/${esc(i.id)}.webp or https://…" title="Photo path (relative to the site) or full image URL. Leave blank for a text-only tile."></td><td><input type="text" data-f="name" value="${esc(i.name)}">${i.category_id !== cat.id ? `<div class="muted" style="font-size:11px">Home: ${esc((W.categories.find(c => c.id === i.category_id) || {}).name || i.category_id)}</div>` : ""}</td>
            <td><input type="number" step="0.01" data-f="price" value="${i.price}"></td>
            <td><input type="number" step="0.01" data-f="happy_hour_price" value="${i.happy_hour_price == null ? "" : i.happy_hour_price}" placeholder="—"></td>
            <td><input type="checkbox" data-f="open_price" ${i.open_price ? "checked" : ""}></td>
            <td><input type="checkbox" data-f="active" ${i.active !== false ? "checked" : ""}></td>
            <td><input type="checkbox" data-f="also_window" ${POS.alsoIn(i).indexOf("window") >= 0 || i.category_id === "window" ? "checked" : ""} ${i.category_id === "window" ? "disabled" : ""} title="Also show on the Window tab"></td>
            <td><input type="number" data-f="sort" value="${i.sort || 0}" style="width:60px"></td>
            <td>${W.item_modifier_groups.filter(x => x.item_id === i.id).map(x => `<span class="gtag">${esc((W.modifier_groups.find(g => g.id === x.group_id) || {}).name || x.group_id)}</span>`).join("")} <button class="btn sm" data-a="groups">Edit</button></td>
            <td><button class="x" data-a="del">✕</button></td></tr>`).join("")}
          </tbody></table>
        </div>` : `<p class="muted">Add a category to begin.</p>`}
      </div></div>`;
    $("#v-menu").querySelectorAll(".ci").forEach(b => b.onclick = () => { selCat = b.dataset.c; renderMenu(); });
    $("#addCat").onclick = () => { const name = prompt("Category name"); if (!name) return; const id = newId(name); W.categories.push({ id, name, color: "#607d8b", sort: W.categories.length, active: true }); selCat = id; markDirty(); renderMenu(); };
    $("#dl").onclick = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(W, null, 1)], { type: "application/json" })); a.download = "menu.json"; a.click(); };
    $("#imp").onchange = async e => { const f = e.target.files[0]; if (!f) return; try { W = POS.normalizeMenu(JSON.parse(await f.text())); selCat = W.categories[0] && W.categories[0].id; markDirty(); renderMenu(); renderMods(); POS.toast("Imported — press Save to publish"); } catch (err) { alert("Bad JSON: " + err.message); } };
    $("#resetBundled").onclick = async () => { if (!confirm("Replace the working menu with the bundled menu.json (Syren Harbour seed)?")) return; W = POS.normalizeMenu(await POS.fetchBundledMenu()); selCat = W.categories[0].id; markDirty(); renderMenu(); renderMods(); };
    if (!cat) return;
    $("#cName").oninput = e => { cat.name = e.target.value; markDirty(); };
    $("#cName").onchange = renderMenu;
    $("#cColor").onchange = e => { cat.color = e.target.value; markDirty(); renderMenu(); };
    $("#cSort").onchange = e => { cat.sort = +e.target.value; W.categories.sort((a, b) => a.sort - b.sort); markDirty(); renderMenu(); };
    $("#cAct").onchange = e => { cat.active = e.target.checked; markDirty(); renderMenu(); };
    $("#delCat").onclick = () => {
      const owned = W.items.filter(i => i.category_id === cat.id);
      if (!confirm(`Delete “${cat.name}”${owned.length ? " and its " + owned.length + " items" : ""}? Items only listed here from another category are not deleted.`)) return;
      const ids = new Set(owned.map(i => i.id));
      W.items = W.items.filter(i => !ids.has(i.id)); W.item_modifier_groups = W.item_modifier_groups.filter(x => !ids.has(x.item_id));
      W.items.forEach(i => { if (i.also_in) i.also_in = POS.alsoIn(i).filter(x => x !== cat.id); });
      W.categories = W.categories.filter(c => c.id !== cat.id); selCat = W.categories[0] && W.categories[0].id; markDirty(); renderMenu();
    };
    $("#addItem").onclick = () => { const name = prompt("Item name"); if (!name) return; W.items.push({ id: newId(name), category_id: cat.id, name, price: 0, happy_hour_price: null, open_price: false, active: true, sort: items.length }); markDirty(); renderMenu(); };
    $("#v-menu").querySelectorAll("tr[data-i]").forEach(tr => {
      const it = W.items.find(i => i.id === tr.dataset.i);
      tr.querySelectorAll("[data-f]").forEach(inp => inp.onchange = () => {
        const f = inp.dataset.f;
        if (f === "also_window") {
          const cur = POS.alsoIn(it).filter(x => x !== "window");
          it.also_in = inp.checked ? cur.concat(["window"]) : cur;
          if (!(W.window_item_ids || []).length) W.window_item_ids = [];
          if (inp.checked && W.window_item_ids.indexOf(it.id) < 0) W.window_item_ids = W.window_item_ids.concat([it.id]);
          if (!inp.checked) W.window_item_ids = (W.window_item_ids || []).filter(id => id !== it.id);
          markDirty();
          if (selCat === "window") renderMenu();
          return;
        }
        it[f] = inp.type === "checkbox" ? inp.checked : (inp.type === "number" ? (inp.value === "" ? null : Number(inp.value)) : inp.value);
        if (f === "price" && it.price == null) it.price = 0;
        if (f === "image") { it.image = String(inp.value || "").trim() || null; const th = tr.querySelector(".thumb"); th.innerHTML = it.image ? `<img src="${esc(POS.imgUrl(it.image))}" alt="" onerror="this.remove()">` : ""; }
        markDirty();
      });
      tr.querySelector("[data-a=del]").onclick = () => {
        if (it.category_id !== selCat && POS.alsoIn(it).indexOf(selCat) >= 0) {
          it.also_in = POS.alsoIn(it).filter(x => x !== selCat);
          if (selCat === "window") W.window_item_ids = (W.window_item_ids || []).filter(id => id !== it.id);
          markDirty(); renderMenu(); return;
        }
        if (!confirm(`Delete ${it.name}?`)) return; W.items = W.items.filter(i => i !== it); W.item_modifier_groups = W.item_modifier_groups.filter(x => x.item_id !== it.id); markDirty(); renderMenu();
      };
      tr.querySelector("[data-a=groups]").onclick = () => {
        const cur = new Set(W.item_modifier_groups.filter(x => x.item_id === it.id).map(x => x.group_id));
        const m = POS.modal(`<h2>Modifier groups · ${esc(it.name)}</h2>${W.modifier_groups.map(g => `<label class="list-row" style="display:flex;gap:10px;align-items:center;padding:10px;background:var(--panel2);border-radius:10px;margin-bottom:6px"><input type="checkbox" value="${esc(g.id)}" ${cur.has(g.id) ? "checked" : ""} style="width:22px;height:22px"> <b>${esc(g.name)}</b> <span class="muted">${g.min_select > 0 ? "required" : "optional"}, max ${g.max_select}</span></label>`).join("")}<div class="modal-actions"><button class="btn primary" data-a="ok">Done</button></div>`);
        m.querySelector("[data-a=ok]").onclick = () => {
          W.item_modifier_groups = W.item_modifier_groups.filter(x => x.item_id !== it.id);
          Array.prototype.slice.call(m.querySelectorAll("input:checked")).forEach((c, i) => W.item_modifier_groups.push({ item_id: it.id, group_id: c.value, sort: i }));
          m.close(); markDirty(); renderMenu();
        };
      };
    });
  }

  // ---------- Modifier groups tab ----------
  function renderMods() {
    $("#v-mods").innerHTML = `<p><button class="btn sm" id="addGrp">+ Add modifier group</button> <span class="muted">Min 0 = optional. Min ≥1 = required. Max = how many can be picked.</span></p>
      ${W.modifier_groups.map(g => `<div class="card" style="margin-bottom:12px" data-g="${esc(g.id)}">
        <div class="row2" style="grid-template-columns:2fr 1fr 1fr auto;align-items:end">
          <label class="field">Group name<input data-f="name" value="${esc(g.name)}"></label>
          <label class="field">Min<input type="number" min="0" data-f="min_select" value="${g.min_select}"></label>
          <label class="field">Max<input type="number" min="1" data-f="max_select" value="${g.max_select}"></label>
          <button class="btn red sm" data-a="delg" style="margin-bottom:10px">Delete group</button></div>
        <table><thead><tr><th>Option</th><th>Price +</th><th></th></tr></thead><tbody>
          ${W.modifiers.filter(m => m.group_id === g.id).map(o => `<tr data-o="${esc(o.id)}"><td><input type="text" data-of="name" value="${esc(o.name)}"></td><td><input type="number" step="0.01" data-of="price" value="${o.price}"></td><td><button class="x" data-a="delo">✕</button></td></tr>`).join("")}
        </tbody></table>
        <button class="btn sm" data-a="addo" style="margin-top:8px">+ Add option</button>
        <span class="muted" style="font-size:13px;margin-left:8px">Used by: ${W.item_modifier_groups.filter(x => x.group_id === g.id).map(x => esc((W.items.find(i => i.id === x.item_id) || {}).name || "")).join(", ") || "no items"}</span>
      </div>`).join("")}`;
    $("#addGrp").onclick = () => { const name = prompt("Group name (e.g. Bread Choice)"); if (!name) return; W.modifier_groups.push({ id: newId(name), name, min_select: 0, max_select: 1, sort: W.modifier_groups.length }); markDirty(); renderMods(); };
    $("#v-mods").querySelectorAll("[data-g]").forEach(card => {
      const g = W.modifier_groups.find(x => x.id === card.dataset.g);
      card.querySelectorAll("[data-f]").forEach(inp => inp.onchange = () => { g[inp.dataset.f] = inp.type === "number" ? Math.max(0, +inp.value) : inp.value; if (g.max_select < 1) g.max_select = 1; if (g.min_select > g.max_select) g.min_select = g.max_select; markDirty(); });
      card.querySelector("[data-a=delg]").onclick = () => { if (!confirm(`Delete group ${g.name}?`)) return; W.modifier_groups = W.modifier_groups.filter(x => x !== g); W.modifiers = W.modifiers.filter(m => m.group_id !== g.id); W.item_modifier_groups = W.item_modifier_groups.filter(x => x.group_id !== g.id); markDirty(); renderMods(); renderMenu(); };
      card.querySelector("[data-a=addo]").onclick = () => { const name = prompt("Option name"); if (!name) return; W.modifiers.push({ id: g.id + "--" + newId(name), group_id: g.id, name, price: 0, sort: W.modifiers.filter(m => m.group_id === g.id).length }); markDirty(); renderMods(); };
      card.querySelectorAll("tr[data-o]").forEach(tr => {
        const o = W.modifiers.find(m => m.id === tr.dataset.o);
        tr.querySelectorAll("[data-of]").forEach(inp => inp.onchange = () => { o[inp.dataset.of] = inp.type === "number" ? Number(inp.value) || 0 : inp.value; markDirty(); });
        tr.querySelector("[data-a=delo]").onclick = () => { W.modifiers = W.modifiers.filter(m => m !== o); markDirty(); renderMods(); };
      });
    });
  }

  // ---------- Orders tab ----------
  async function renderOrders() {
    const v = $("#v-orders");
    v.innerHTML = `<p class="muted">Loading orders…</p>`;
    let remote = [], err = "";
    if (POS.sbOn()) { try { remote = await POS.rpc("pos_admin_list_orders", { p_pin: PIN, p_limit: 300 }); } catch (e) { err = e.message; } }
    const ids = new Set(remote.map(o => o.id));
    const localOnly = LS.get("pos.orders", []).filter(o => !ids.has(o.id) && !o.synced).map(o => Object.assign({}, o, { _local: true }));
    const all = remote.concat(localOnly).sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")));
    const f = v.dataset.f || "all";
    const list = all.filter(o => f === "all" || o.source === f);
    const paid = list.filter(o => o.status === "paid");
    v.innerHTML = `<div class="filters"><select id="srcF"><option value="all">All sources</option><option value="pos">POS only</option><option value="kiosk">Kiosk only</option></select>
      <button class="btn sm" id="ref">Refresh</button>
      <span class="muted">${list.length} orders · ${paid.length} paid · paid total ${money(paid.reduce((s, o) => s + Number(o.total), 0))}</span>
      ${err ? `<span class="pill req">Supabase: ${esc(err)}</span>` : ""}</div>
      <div class="olist">${list.map(o => `<div class="o"><div class="h"><b>${esc(o.ticket || o.id.slice(0, 8))}</b>
        <span class="pill src-${esc(o.source)}">${esc(o.source || "pos")}</span><span class="pill st-${esc(o.status)}">${esc(o.status)}</span>
        <span class="pill">${o.order_type === "dine_in" ? "Dine-in" : "Takeout"}</span>${o.customer_name ? `<span>${esc(o.customer_name)}</span>` : ""}
        ${o.tender ? `<span class="pill">${esc(o.tender)}</span>` : ""}${o._local ? `<span class="pill req">this device only</span>` : ""}
        <span class="spacer"></span><span class="muted">${o.created_at ? new Date(o.created_at).toLocaleString() : ""}</span><b>${money(o.total)}</b></div>
        <div class="det">${(o.items || []).map(i => `${i.qty}× ${esc(i.name)}${(i.modifiers || []).length ? " (" + i.modifiers.map(m => esc(m.name)).join(", ") + ")" : ""}${i.notes ? " — “" + esc(i.notes) + "”" : ""}`).join(" · ")}</div></div>`).join("") || `<p class="muted">No orders yet.</p>`}</div>`;
    $("#srcF").value = f;
    $("#srcF").onchange = e => { v.dataset.f = e.target.value; renderOrders(); };
    $("#ref").onclick = renderOrders;
  }

  // ---------- Settings tab ----------
  function renderSettings() {
    const c = POS.cfg();
    $("#v-settings").innerHTML = `<div class="cols" style="grid-template-columns:1fr 1fr">
      <div class="card"><h3>This device</h3>
        <p class="muted" style="font-size:13px">Saved on this tablet only (localStorage). For all devices, edit <code>shared/config.js</code> in GitHub.</p>
        <label class="field">Brand name (header)<input id="sBrand" value="${esc(c.brand)}"></label>
        <label class="field">Tagline / address<input id="sTag" value="${esc(c.tagline || "")}"></label>
        <div class="row2"><label class="field">Tax rate %<input id="sTax" type="number" step="0.01" value="${(c.taxRate * 100).toFixed(2)}"></label>
        <label class="field">Discount %<input id="sDisc" type="number" step="1" value="${c.discountPct}"></label></div>
        <div class="row2"><label class="field">Discount label<input id="sDiscL" value="${esc(c.discountLabel)}"></label>
        <label class="field">Staff POS PIN<input id="sPin" inputmode="numeric" value="${esc(c.staffPin)}"></label></div>
        <div class="row2"><label class="field">Kiosk idle reset (seconds)<input id="sIdle" type="number" value="${c.kioskIdleSeconds}"></label>
        <label class="field">Square Terminal enabled<input id="sSq" type="checkbox" ${c.squareEnabled ? "checked" : ""}></label></div>
        <h3 style="margin-top:16px">Square card payments (this device)</h3>
        <p class="muted" style="font-size:13px">Pay by card / Apple Pay / Google Pay / card on file go through Square. Application ID and Location ID are public; the access token stays in Supabase secrets. Setup: docs/SETUP.md §10.</p>
        <div class="row2"><label class="field">Card payments enabled<input id="sCard" type="checkbox" ${c.cardEnabled ? "checked" : ""}></label>
        <label class="field">Environment<select id="sSqEnv"><option value="sandbox" ${c.squareEnv !== "production" ? "selected" : ""}>Sandbox (test cards)</option><option value="production" ${c.squareEnv === "production" ? "selected" : ""}>Production (real cards)</option></select></label></div>
        <label class="field">Square Application ID<input id="sSqApp" value="${esc(c.squareAppId || "")}" placeholder="sandbox-sq0idb-… or sq0idp-…"></label>
        <label class="field">Square Location ID<input id="sSqLoc" value="${esc(c.squareLocationId || "")}" placeholder="L…"></label>
        <div class="row2"><label class="field">Card on file (saved cards)<input id="sCof" type="checkbox" ${c.cardOnFileEnabled !== false ? "checked" : ""}></label>
        <label class="field">Kiosk: Pay now by card<input id="sKCard" type="checkbox" ${c.kioskCardEnabled ? "checked" : ""}></label></div>
        <div class="row2"><label class="field">Square app (Reader) hand-off<input id="sSqApp2" type="checkbox" ${c.squareAppEnabled ? "checked" : ""}></label>
        <label class="field">Tip buttons on card screen<input id="sTips" type="checkbox" ${c.cardTips !== false ? "checked" : ""}></label></div>
        <button class="btn" id="sSqTest">Test Square connection</button> <span class="muted" id="sSqRes" style="font-size:13px"></span>
        <h3 style="margin-top:16px">Printing &amp; sharing (this device)</h3>
        <p class="muted" style="font-size:13px">After Pay or Send, a prompt lets you share a PDF (receipt or kitchen ticket) to a printer app, open the system print dialog, or download the file. Share needs a tap — phones can’t auto-open the share sheet. If a prompt is on, it is used instead of auto-print so two dialogs don’t stack.</p>
        <div class="row2"><label class="field">Prompt to print / share after payment<input id="sPromptPay" type="checkbox" ${c.promptOnPay !== false ? "checked" : ""}></label>
        <label class="field">Prompt to print / share on Send<input id="sPromptSend" type="checkbox" ${c.promptOnSend !== false ? "checked" : ""}></label></div>
        <label class="field">Default document (highlighted, and used by system print / download)<select id="sDefDoc"><option value="receipt" ${c.printDefaultDoc !== "kitchen" ? "selected" : ""}>Customer receipt</option><option value="kitchen" ${c.printDefaultDoc === "kitchen" ? "selected" : ""}>Kitchen ticket</option></select></label>
        <div class="row2"><label class="field">Auto-print kitchen chit on Send (when prompt is off)<input id="sPK" type="checkbox" ${c.printKitchenOnSend ? "checked" : ""}></label>
        <label class="field">Auto-print receipt when paid (when prompt is off)<input id="sPR" type="checkbox" ${c.autoPrintReceipt ? "checked" : ""}></label></div>
        <label class="field">Kiosk: also auto-print an order slip after placing order<input id="sPKi" type="checkbox" ${c.kioskPrintSlip ? "checked" : ""}></label>
        <div class="row2"><label class="field">Theme (this device)<select id="sTheme"><option value="syren" ${POS.theme() === "syren" ? "selected" : ""}>Syren Harbour (branded)</option><option value="classic" ${POS.theme() === "classic" ? "selected" : ""}>Classic (original look)</option></select></label>
        <label class="field">Show item photos on tiles<input id="sPhotos" type="checkbox" ${c.showPhotos !== false ? "checked" : ""}></label></div>
        <button class="btn green" id="sSave">Save device settings</button> <button class="btn" id="sReset">Reset to defaults</button>
      </div>
      <div class="card"><h3>Manager PIN (Backend)</h3>
        <p class="muted" style="font-size:13px">Stored hashed in Supabase. Needed to open Backend, save the menu and view orders.</p>
        <button class="btn orange" id="mPin">Change manager PIN</button>
        <h3 style="margin-top:20px">Status</h3>
        <p>Supabase: ${POS.sbOn() ? esc(c.supabaseUrl) : "not configured"}<br>Menu loaded from: ${esc(POS.menuSource)}<br>Square Terminal: ${c.squareEnabled ? "enabled (calls Edge Function " + esc(c.squareFunctionName) + ")" : "off — see docs/SETUP.md"}<br>Card payments: ${c.cardEnabled && c.squareAppId && c.squareLocationId ? "on (" + esc(c.squareEnv || "sandbox") + ")" : "off — waiting on Square keys"}<br>Square app hand-off: ${c.squareAppEnabled && c.squareAppId ? "on" : "off"}</p>
      </div></div>`;
    $("#sSave").onclick = () => {
      const pin = $("#sPin").value.trim();
      if (!/^\d{4,8}$/.test(pin)) { alert("Staff PIN must be 4–8 digits"); return; }
      LS.set("pos.settings", { brand: $("#sBrand").value.trim() || "POS", tagline: $("#sTag").value.trim(), taxRate: (Number($("#sTax").value) || 0) / 100,
        discountPct: Number($("#sDisc").value) || 0, discountLabel: $("#sDiscL").value.trim() || "Discount", staffPin: pin,
        kioskIdleSeconds: Math.max(15, Number($("#sIdle").value) || 90), squareEnabled: $("#sSq").checked,
        printKitchenOnSend: $("#sPK").checked, autoPrintReceipt: $("#sPR").checked, kioskPrintSlip: $("#sPKi").checked,
        promptOnPay: $("#sPromptPay").checked, promptOnSend: $("#sPromptSend").checked, printDefaultDoc: $("#sDefDoc").value,
        theme: $("#sTheme").value, showPhotos: $("#sPhotos").checked,
        cardEnabled: $("#sCard").checked, squareEnv: $("#sSqEnv").value, squareAppId: $("#sSqApp").value.trim(), squareLocationId: $("#sSqLoc").value.trim(),
        cardOnFileEnabled: $("#sCof").checked, kioskCardEnabled: $("#sKCard").checked, squareAppEnabled: $("#sSqApp2").checked, cardTips: $("#sTips").checked });
      if ($("#sTheme").value !== POS.theme()) { location.reload(); return; }
      POS.applyBrand(); POS.toast("Saved on this device"); renderSettings();
    };
    $("#sSqTest").onclick = async () => {
      const out = $("#sSqRes"); out.textContent = "Checking…";
      try {
        const r = await fetch(`${c.supabaseUrl}/functions/v1/${c.squarePaymentFunction || "square-payment"}`, { method: "POST", headers: { apikey: c.supabaseKey, Authorization: "Bearer " + c.supabaseKey, "Content-Type": "application/json" }, body: JSON.stringify({ action: "status" }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) out.textContent = "Edge Function not reachable (" + r.status + "). Deploy square-payment.";
        else out.textContent = j.configured ? `Connected · ${j.env} · location ${j.location_id}` + (j.env !== ($("#sSqEnv").value) ? " ⚠️ environment differs from this device" : "") : "Function is live, but Square secrets aren't set yet.";
      } catch (e) { out.textContent = "Couldn't reach Supabase: " + e.message; }
    };
    $("#sReset").onclick = () => { const was = POS.theme(); LS.del("pos.settings"); if (was !== "syren") { location.reload(); return; } POS.applyBrand(); renderSettings(); POS.toast("Defaults restored"); };
    $("#mPin").onclick = async () => {
      const n1 = await POS.keypad("New manager PIN", { mode: "pin" }); if (!n1) return;
      const n2 = await POS.keypad("Repeat new PIN", { mode: "pin" }); if (n1 !== n2) { alert("PINs don't match"); return; }
      try { await POS.rpc("pos_change_manager_pin", { p_old: PIN, p_new: n1 }); PIN = n1; POS.toast("Manager PIN changed"); } catch (e) { alert(e.message); }
    };
  }
})();
