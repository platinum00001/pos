/* Ticket PDF + Print/Share prompt. ES2017-safe (Toast Chrome). Extends window.POS. */
(function () {
  const POS = window.POS;
  if (!POS) { console.warn("ticket-pdf.js needs pos-core.js first"); return; }

  const PAGE_W = 226.77; // 80 mm in PDF points (also fine when printed on letter)
  const MARGIN = 10;
  const CONTENT_W = PAGE_W - MARGIN * 2;

  function toAscii(s) {
    const map = {
      "\u2018": "'", "\u2019": "'", "\u201A": "'", "\u201B": "'",
      "\u201C": '"', "\u201D": '"', "\u201E": '"',
      "\u2013": "-", "\u2014": "-", "\u2010": "-", "\u2011": "-", "\u2212": "-",
      "\u2022": "*", "\u00D7": "x", "\u2026": "...",
      "\u00A0": " ", "\u00A9": "(c)", "\u00AE": "(R)", "\u2122": "(TM)",
      "\u00E9": "e", "\u00E8": "e", "\u00EA": "e", "\u00EB": "e",
      "\u00E1": "a", "\u00E0": "a", "\u00E4": "a", "\u00E2": "a",
      "\u00F3": "o", "\u00F2": "o", "\u00F6": "o", "\u00F4": "o",
      "\u00FA": "u", "\u00F9": "u", "\u00FC": "u", "\u00FB": "u",
      "\u00ED": "i", "\u00EC": "i", "\u00EF": "i", "\u00EE": "i",
      "\u00F1": "n", "\u00E7": "c", "\u00C9": "E", "\u00C1": "A"
    };
    return String(s == null ? "" : s).replace(/[^\x20-\x7E\xA0-\xFF]/g, function (ch) { return map[ch] || ""; });
  }
  function pdfEsc(s) {
    return toAscii(s).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)").replace(/[\x80-\xff]/g, function (ch) {
      const o = ch.charCodeAt(0).toString(8);
      return "\\" + "000".slice(o.length) + o;
    });
  }
  function enc(s) {
    const u = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 0xff;
    return u;
  }
  function concatBytes(arrs) {
    let n = 0, i;
    for (i = 0; i < arrs.length; i++) n += arrs[i].length;
    const out = new Uint8Array(n);
    n = 0;
    for (i = 0; i < arrs.length; i++) { out.set(arrs[i], n); n += arrs[i].length; }
    return out;
  }
  function pad10(n) { const s = String(n); return "0000000000".slice(s.length) + s; }

  // ---------- Image (logo) ----------
  let logoJpeg = null, logoTried = false;
  function loadLogoJpeg() {
    if (logoTried) return Promise.resolve(logoJpeg);
    logoTried = true;
    if (POS.theme() !== "syren") return Promise.resolve(null);
    return new Promise(function (res) {
      const img = new Image();
      img.onload = function () {
        try {
          const c = document.createElement("canvas");
          c.width = 240; c.height = 240;
          const ctx = c.getContext("2d");
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, 240, 240);
          ctx.drawImage(img, 0, 0, 240, 240);
          const url = c.toDataURL("image/jpeg", 0.85);
          const b64 = url.split(",")[1] || "";
          const bin = atob(b64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          logoJpeg = { bytes: bytes, w: 240, h: 240 };
        } catch (e) { logoJpeg = null; }
        res(logoJpeg);
      };
      img.onerror = function () { logoJpeg = null; res(null); };
      img.src = POS.ROOT + "assets/brand/syren-logo-320.png";
    });
  }

  // ---------- Low-level PDF ----------
  function assemblePdf(pageW, pageH, content, image) {
    const contentBytes = enc(content);
    let xObj = "";
    let imgObj = null;
    if (image && image.bytes && image.bytes.length) {
      xObj = " /XObject << /Im1 9 0 R >>";
      imgObj = concatBytes([
        enc("9 0 obj\n<< /Type /XObject /Subtype /Image /Width " + image.w + " /Height " + image.h +
            " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " + image.bytes.length + " >>\nstream\n"),
        image.bytes,
        enc("\nendstream\nendobj\n")
      ]);
    }

    const catalog = "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n";
    const pages = "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n";
    const page = "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + pageW.toFixed(2) + " " + pageH.toFixed(2) +
      "] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R /F3 7 0 R /F4 8 0 R >>" + xObj + " >> >>\nendobj\n";
    const streamObj = "4 0 obj\n<< /Length " + contentBytes.length + " >>\nstream\n";

    // Build with xref
    const chunks = [];
    const offsets = [0];
    function pushObj(bytesOrStr) {
      const b = typeof bytesOrStr === "string" ? enc(bytesOrStr) : bytesOrStr;
      let off = 0;
      for (let i = 0; i < chunks.length; i++) off += chunks[i].length;
      offsets.push(off);
      chunks.push(b);
    }

    const header = enc("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
    chunks.push(header);

    pushObj(catalog);
    pushObj(pages);
    pushObj(page);
    pushObj(concatBytes([enc(streamObj), contentBytes, enc("\nendstream\nendobj\n")]));
    pushObj("5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>\nendobj\n");
    pushObj("6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>\nendobj\n");
    pushObj("7 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n");
    pushObj("8 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n");
    if (imgObj) pushObj(imgObj);

    let xrefAt = 0;
    for (let i = 0; i < chunks.length; i++) xrefAt += chunks[i].length;
    // offsets[1] is first object offset relative to start of file — but we computed off as sum of chunks before push,
    // and header is already in chunks[0], so offsets[1] is correct file offset.

    const nObj = offsets.length; // includes dummy 0, so Size = nObj (objects 1..n-1 plus 0)
    // offsets[0] is unused 0; objects are 1..offsets.length-1
    let xref = "xref\n0 " + nObj + "\n0000000000 65535 f \n";
    for (let i = 1; i < nObj; i++) xref += pad10(offsets[i]) + " 00000 n \n";
    const trailer = "trailer\n<< /Size " + nObj + " /Root 1 0 R >>\nstartxref\n" + xrefAt + "\n%%EOF\n";
    chunks.push(enc(xref + trailer));
    return new Blob([concatBytes(chunks)], { type: "application/pdf" });
  }

  // ---------- Layout ----------
  function orderWhen(order) {
    const t = order && (order.paid_at || order.created_at);
    const d = t ? new Date(t) : new Date();
    return isNaN(d.getTime()) ? new Date() : d;
  }
  function fmtLong(d) {
    return d.toLocaleString([], { weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
  }
  function wrapWords(text, maxChars) {
    const words = toAscii(text).split(/\s+/);
    const lines = [];
    let cur = "";
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      const next = cur ? cur + " " + w : w;
      if (next.length <= maxChars) cur = next;
      else {
        if (cur) lines.push(cur);
        if (w.length <= maxChars) cur = w;
        else {
          for (let p = 0; p < w.length; p += maxChars) lines.push(w.slice(p, p + maxChars));
          cur = "";
        }
      }
    }
    if (cur) lines.push(cur);
    return lines.length ? lines : [""];
  }
  function courierCols(size) { return Math.max(16, Math.floor(CONTENT_W / (size * 0.6))); }
  function moneyPair(left, right, size) {
    const cols = courierCols(size);
    left = toAscii(left); right = toAscii(right);
    let space = cols - left.length - right.length;
    if (space < 1) {
      const keep = Math.max(4, cols - right.length - 1);
      left = left.slice(0, keep);
      space = Math.max(1, cols - left.length - right.length);
    }
    let pad = "";
    for (let i = 0; i < space; i++) pad += " ";
    return left + pad + right;
  }

  function renderCmds(cmds, pageH, image) {
    // cmds use y-from-top. Convert to PDF baseline y.
    const out = [];
    out.push("0 g 0 G");
    for (let i = 0; i < cmds.length; i++) {
      const c = cmds[i];
      if (c.type === "rule") {
        const y = pageH - c.y;
        out.push("0.6 w " + MARGIN.toFixed(2) + " " + y.toFixed(2) + " m " + (PAGE_W - MARGIN).toFixed(2) + " " + y.toFixed(2) + " l S");
      } else if (c.type === "image" && image) {
        const h = c.size, w = c.size;
        const x = (PAGE_W - w) / 2;
        const y = pageH - c.y - h;
        out.push("q " + w.toFixed(2) + " 0 0 " + h.toFixed(2) + " " + x.toFixed(2) + " " + y.toFixed(2) + " cm /Im1 Do Q");
      } else if (c.type === "text") {
        const font = c.bold ? (c.sans ? "/F4" : "/F2") : (c.sans ? "/F3" : "/F1");
        const size = c.size;
        const baseline = pageH - c.y - size * 0.8;
        let x = MARGIN;
        const txt = toAscii(c.text);
        if (c.align === "center") {
          const cw = (c.sans ? size * 0.5 : size * 0.6);
          x = (PAGE_W - txt.length * cw) / 2;
          if (x < MARGIN) x = MARGIN;
        }
        out.push("BT " + font + " " + size + " Tf 1 0 0 1 " + x.toFixed(2) + " " + baseline.toFixed(2) + " Tm (" + pdfEsc(txt) + ") Tj ET");
      }
    }
    return out.join("\n") + "\n";
  }

  function buildLayout(kind, order, lines, opts) {
    opts = opts || {};
    const cmds = [];
    let y = MARGIN;
    const isKit = kind === "kitchen";
    function push(cmd) { cmds.push(cmd); }
    function text(str, size, flags) {
      flags = flags || {};
      const linesW = flags.align === "center" && !flags.noWrap
        ? wrapWords(str, Math.floor(CONTENT_W / (size * (flags.sans ? 0.5 : 0.6))))
        : (flags.noWrap ? [str] : wrapWords(str, flags.cols || courierCols(size)));
      for (let i = 0; i < linesW.length; i++) {
        push({ type: "text", text: linesW[i], size: size, y: y, bold: !!flags.bold, sans: !!flags.sans, align: flags.align || "left" });
        y += size * (flags.lh || 1.3);
      }
    }
    function gap(h) { y += h; }
    function rule() { y += 4; push({ type: "rule", y: y }); y += 6; }

    const c = POS.cfg();
    const when = fmtLong(orderWhen(order));
    const typeLabel = order.order_type === "dine_in" ? "Dine-in" : "Takeout";
    const who = order.customer_name ? String(order.customer_name) : "";

    if (!isKit && opts.logo) {
      push({ type: "image", y: y, size: 64 });
      y += 64 + 4;
    }

    if (isKit) {
      text(opts.title || "KITCHEN", 12, { bold: true, sans: true, align: "center" });
      gap(2);
      text(order.ticket || "", 28, { bold: true, sans: true, align: "center", noWrap: true, lh: 1.15 });
      gap(4);
      let meta = (order.order_type === "dine_in" ? "DINE-IN" : "TAKEOUT");
      if (who) meta += "  ·  " + who;
      if (order.source === "kiosk") meta += "  ·  KIOSK";
      text(meta, 11, { bold: true, sans: true, align: "center" });
      text(when, 9, { sans: true, align: "center" });
      rule();
      (lines || []).forEach(function (l) {
        text(l.qty + "  x  " + l.name, 16, { bold: true, sans: true, cols: Math.floor(CONTENT_W / (16 * 0.5)) });
        (l.modifiers || []).forEach(function (m) { text("    + " + m.name, 13, { sans: true, cols: Math.floor(CONTENT_W / (13 * 0.5)) }); });
        if (l.notes) text("    ** " + l.notes + " **", 13, { bold: true, sans: true, cols: Math.floor(CONTENT_W / (13 * 0.5)) });
        gap(6);
      });
      rule();
      const n = (lines || []).reduce(function (s, l) { return s + l.qty; }, 0);
      text(n + " item(s)", 11, { sans: true, align: "center" });
    } else {
      text(c.brand || "Syren Harbour", 13, { bold: true, align: "center" });
      if (c.tagline) text(c.tagline, 8, { align: "center" });
      gap(2);
      text("Ticket " + (order.ticket || "") + "  ·  " + typeLabel, 9, { bold: true, align: "center" });
      if (who) text(who, 9, { align: "center" });
      text(when, 8, { align: "center" });
      rule();
      (lines || []).forEach(function (l) {
        text(moneyPair(l.qty + " " + l.name, POS.money(POS.lineTotal(l)), 9), 9, { noWrap: true });
        (l.modifiers || []).forEach(function (m) {
          const extra = m.price ? " " + POS.money(m.price) : "";
          text(moneyPair("  + " + m.name, extra, 8), 8, { noWrap: true });
        });
        if (l.notes) text('  "' + l.notes + '"', 8, {});
      });
      rule();
      text(moneyPair("Subtotal", POS.money(order.subtotal), 9), 9, { noWrap: true });
      if (order.discount) text(moneyPair("Discount", "-" + POS.money(order.discount), 9), 9, { noWrap: true });
      text(moneyPair("Tax", POS.money(order.tax), 9), 9, { noWrap: true });
      const tip = Number(order.tip) || 0;
      if (tip) text(moneyPair("Tip", POS.money(tip), 9), 9, { noWrap: true });
      const grand = POS.round2((Number(order.total) || 0) + tip);
      text(moneyPair("TOTAL", POS.money(grand), 11), 11, { bold: true, noWrap: true });
      const rows = opts.tenderRows || [];
      rows.forEach(function (r) { text(moneyPair(r.label, r.amount == null || r.amount === "" ? "" : POS.money(r.amount), 9), 9, { noWrap: true }); });
      if (!rows.length && opts.unpaid) {
        gap(4);
        text("-- not paid --", 9, { align: "center" });
      } else if (order.tender && !rows.length) {
        text(moneyPair("Paid (" + String(order.tender) + ")", POS.money(grand), 9), 9, { noWrap: true });
      }
      rule();
      if (POS.theme() === "syren") {
        text("Thank you — see you at the harbour!", 8, { align: "center" });
        text("syrenharbour.com", 8, { align: "center" });
      } else {
        text("Thank you!", 8, { align: "center" });
      }
    }
    y += MARGIN;
    return { cmds: cmds, height: Math.max(y, 120), logo: !isKit && opts.logo };
  }

  function tenderHtml(rows) {
    rows = rows || [];
    return rows.map(function (r) {
      const amt = r.amount == null || r.amount === "" ? "" : POS.money(r.amount);
      return '<div class="r"><span>' + POS.esc(r.label) + "</span><span>" + amt + "</span></div>";
    }).join("");
  }

  async function makeTicketPdf(kind, order, lines, opts) {
    opts = opts || {};
    const logo = kind !== "kitchen" && POS.theme() === "syren" ? await loadLogoJpeg() : null;
    const layout = buildLayout(kind, order, lines || [], { logo: !!logo, tenderRows: opts.tenderRows, unpaid: opts.unpaid, title: opts.title });
    const stream = renderCmds(layout.cmds, layout.height, logo);
    return assemblePdf(PAGE_W, layout.height, stream, layout.logo ? logo : null);
  }

  function fileName(order, kind) {
    const brand = toAscii((POS.cfg().brand || "ticket").replace(/\s+/g, "-"));
    const tick = toAscii(order && order.ticket ? String(order.ticket) : "ticket");
    return brand + "-" + tick + "-" + (kind === "kitchen" ? "kitchen" : "receipt") + ".pdf";
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { a.remove(); URL.revokeObjectURL(url); }, 2000);
  }

  function canSharePdf() {
    try {
      if (!navigator.share || !navigator.canShare) return false;
      const f = new File([new Blob(["%PDF-1.4"], { type: "application/pdf" })], "t.pdf", { type: "application/pdf" });
      return navigator.canShare({ files: [f] });
    } catch (e) { return false; }
  }

  function printHtmlFor(kind, order, lines, opts) {
    opts = opts || {};
    if (kind === "kitchen") return POS.kitchenChitHtml(order, lines, opts.title);
    const extra = opts.unpaid
      ? '<div style="text-align:center">-- not paid --</div>'
      : tenderHtml(opts.tenderRows);
    return POS.receiptHtml(order, lines, extra);
  }

  // Returns "shared" | "cancelled" | "printed" | "downloaded" | "error"
  async function shareOrFallback(kind, order, lines, opts) {
    opts = opts || {};
    const filename = fileName(order, kind);
    const html = printHtmlFor(kind, order, lines, opts);
    let blob;
    try { blob = await makeTicketPdf(kind, order, lines, opts); }
    catch (e) { console.warn("PDF failed, printing instead", e); try { POS.printHtml(html); return "printed"; } catch (e2) { return "error"; } }

    let file = null;
    try { file = new File([blob], filename, { type: "application/pdf" }); } catch (e) {}
    if (file && canSharePdf()) {
      try {
        await navigator.share({ files: [file], title: filename, text: (POS.cfg().brand || "") + " " + (order.ticket || "") });
        return "shared";
      } catch (e) {
        if (e && (e.name === "AbortError" || e.name === "Abort")) return "cancelled";
        console.warn("share failed", e);
      }
    }
    try { POS.printHtml(html); return "printed"; }
    catch (e) {
      try { downloadBlob(blob, filename); return "downloaded"; }
      catch (e2) { return "error"; }
    }
  }

  async function downloadPdf(kind, order, lines, opts) {
    const blob = await makeTicketPdf(kind, order, lines, opts);
    downloadBlob(blob, fileName(order, kind));
    return blob;
  }

  // ---------- Last ticket (reprint) ----------
  function rememberTicket(rec) {
    try {
      const slim = {
        order: rec.order,
        lines: rec.lines,
        tenderRows: rec.tenderRows || [],
        unpaid: !!rec.unpaid,
        at: Date.now()
      };
      POS.LS.set("pos.lastTicket", slim);
    } catch (e) {}
  }
  function lastTicket() { return POS.LS.get("pos.lastTicket", null); }

  function defaultKind(mode) {
    const d = POS.cfg().printDefaultDoc === "kitchen" ? "kitchen" : "receipt";
    if (mode === "send") return "kitchen";
    return d;
  }

  function promptHtml(title, mode, order, defKind) {
    const shareOk = canSharePdf();
    const shareHint = shareOk
      ? "Opens your phone’s share sheet — pick a printer app, AirPrint, email, or Messages."
      : "Share sheet isn’t available in this browser. Use Print (system dialog) or Download PDF, then open it in your printer’s app.";
    const recPri = defKind === "receipt" ? " primary" : "";
    const kitPri = defKind === "kitchen" ? " primary" : "";
    const skipLabel = mode === "paid" ? "Skip — New order" : mode === "kiosk" ? "Done" : "Skip";
    return '<div class="print-prompt">' +
      "<h2>" + title + "</h2>" +
      (mode === "kiosk" ? '<div class="print-kiosk-num">' + POS.esc(order.ticket || "") + "</div>" : "") +
      '<p class="muted print-hint">' + shareHint + "</p>" +
      '<button class="btn' + recPri + '" data-p="share-receipt">Print / Share receipt</button>' +
      '<button class="btn' + kitPri + '" data-p="share-kitchen">Print / Share kitchen ticket</button>' +
      '<button class="btn" data-p="sysprint">Print (system dialog)</button>' +
      '<button class="btn" data-p="download">Download PDF</button>' +
      '<div class="modal-actions"><button class="btn ghost" data-p="skip">' + skipLabel + "</button></div>" +
      "</div>";
  }

  function bindPrompt(m, rec, mode, onDone) {
    const order = rec.order, lines = rec.lines, opts = { tenderRows: rec.tenderRows, unpaid: rec.unpaid, title: rec.title };
    const defKind = defaultKind(mode);
    async function runShare(kind) {
      const r = await shareOrFallback(kind, order, lines, opts);
      if (r === "error") POS.toast("Couldn’t create the ticket — try Download PDF or Print");
      else if (r === "downloaded") POS.toast("PDF saved — open it and share to your printer");
      else if (r === "printed") { /* system dialog is open */ }
    }
    m.querySelector('[data-p="share-receipt"]').onclick = function () { runShare("receipt"); };
    m.querySelector('[data-p="share-kitchen"]').onclick = function () { runShare("kitchen"); };
    m.querySelector('[data-p="sysprint"]').onclick = function () {
      try { POS.printHtml(printHtmlFor(defKind, order, lines, opts)); }
      catch (e) { POS.toast("Print dialog failed"); }
    };
    m.querySelector('[data-p="download"]').onclick = async function () {
      try { await downloadPdf(defKind, order, lines, opts); POS.toast("PDF downloaded"); }
      catch (e) { POS.toast("Couldn’t download the PDF"); }
    };
    const skip = m.querySelector('[data-p="skip"]');
    if (skip) skip.onclick = function () { m.close(); if (onDone) onDone(); };
  }

  function printSharePrompt(rec, mode, onDone) {
    mode = mode || "reprint";
    rememberTicket(rec);
    const order = rec.order;
    let title;
    if (mode === "paid") title = "Paid · Ticket " + POS.esc(order.ticket) + " — Print / Share";
    else if (mode === "send") title = "Sent · Ticket " + POS.esc(order.ticket) + " — Print / Share";
    else if (mode === "kiosk") title = "Thank you" + (order.customer_name ? ", " + POS.esc(order.customer_name) : "") + "!";
    else title = "Print / Share · Ticket " + POS.esc(order.ticket);
    const m = POS.modal(promptHtml(title, mode, order, defaultKind(mode)), { sticky: true, cls: "print-modal" });
    if (mode === "paid" || mode === "reprint") {
      const preview = POS.receiptHtml(order, rec.lines, rec.unpaid ? '<div style="text-align:center">-- not paid --</div>' : tenderHtml(rec.tenderRows));
      const hint = m.querySelector(".print-hint");
      if (hint) hint.insertAdjacentHTML("afterend", '<div class="print-preview">' + preview + "</div>");
    }
    if (mode === "kiosk") {
      const total = rec.order && rec.order.total != null ? '<p class="muted" style="text-align:center">Total ' + POS.money(rec.order.total) + " — please pay at the counter.</p>" : "";
      const num = m.querySelector(".print-kiosk-num");
      if (num) num.insertAdjacentHTML("afterend", "<p style=\"text-align:center\">Your order number is above.</p>" + total);
    }
    bindPrompt(m, rec, mode, onDone);
    return m;
  }

  function maybePrompt(rec, mode, onDone) {
    const c = POS.cfg();
    rememberTicket(rec);
    const want = mode === "send" ? c.promptOnSend !== false : mode === "paid" ? c.promptOnPay !== false : true;
    if (!want) {
      if (mode === "send" && c.printKitchenOnSend) POS.printHtml(POS.kitchenChitHtml(rec.order, rec.lines, rec.title));
      if (mode === "paid" && c.autoPrintReceipt) POS.printHtml(POS.receiptHtml(rec.order, rec.lines, tenderHtml(rec.tenderRows)));
      if (onDone) onDone();
      return null;
    }
    // Prompt takes precedence over auto-print so two dialogs don't stack.
    return printSharePrompt(rec, mode, onDone);
  }

  POS.tenderHtml = tenderHtml;
  POS.makeTicketPdf = makeTicketPdf;
  POS.shareOrFallback = shareOrFallback;
  POS.downloadTicketPdf = downloadPdf;
  POS.downloadBlob = downloadBlob;
  POS.canSharePdf = canSharePdf;
  POS.ticketFileName = fileName;
  POS.rememberTicket = rememberTicket;
  POS.lastTicket = lastTicket;
  POS.printSharePrompt = printSharePrompt;
  POS.maybePrintShare = maybePrompt;
  POS.printHtmlFor = printHtmlFor;
})();
