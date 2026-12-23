/* 固定字段提取与汇总 txt（含编码匹配表扩展） */
(function (global) {
  'use strict';
  const LC = global.LC;

  function segValue(segs, labelRe) {
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i][1].trim();
      const m = new RegExp(labelRe + '\\s*:?\\s*(.*)$', 'i').exec(s);
      if (m) {
        const rest = m[1].trim();
        if (rest) return rest;
        if (i + 1 < segs.length) return segs[i + 1][1].trim();
      }
    }
    return '';
  }
  function near(segs, x, tol) {
    let best = '', bd = null;
    for (const [sx, st] of segs) {
      const d = Math.abs(sx - x);
      if (d <= tol && (bd === null || d < bd)) { best = st.trim(); bd = d; }
    }
    return best;
  }
  function parseWarehouse(shipmentName) {
    const s = (shipmentName || '').trim().replace(/[.,;]+$/, '');
    let m = /PO-\d+-\d{1,2}\/\d{1,2}\/\d{4}-([A-Za-z0-9]+(?:-\d+)?)/.exec(s);
    if (m) return m[1];
    m = /PO-\d+-([A-Za-z][A-Za-z0-9]*(?:-\d+)?)/.exec(s);
    return m ? m[1] : '';
  }

  function extractShippingNote(pages) {
    let po = '', warehouse = '', products = [];
    for (const lines of pages) {
      for (const ln of lines) {
        const t = ln.text;
        if (!po) { const m = /PO\s*Number\s*:?\s*(\d{6,12})/i.exec(t); if (m) po = m[1]; }
        if (!warehouse) {
          const m = /Shipment Name\s*:?\s*(\S+)/i.exec(t);
          if (m) { const wh = parseWarehouse(m[1]); if (wh) warehouse = wh; }
        }
      }
      let headerY = null, cols = {};
      for (const ln of lines) {
        const xs = {};
        for (const [sx, st] of ln.segments) {
          const s = st.trim();
          if (s === 'MP Takealot Barcode') xs.barcode = sx;
          else if (s === 'TSIN') xs.tsin = sx;
          else if (s === 'SKU') xs.sku = sx;
          else if (s === 'Units') xs.units = sx;
        }
        if (xs.barcode !== undefined && Object.keys(xs).length >= 3) { headerY = ln.y; cols = xs; break; }
      }
      if (headerY === null) continue;
      for (const ln of lines) {
        if (ln.y >= headerY - 1) continue;
        const segs = ln.segments;
        const bc = near(segs, cols.barcode !== undefined ? cols.barcode : -999, 14);
        if (!/^\d{10,14}$/.test(bc)) continue;
        let tsin = cols.tsin !== undefined ? near(segs, cols.tsin, 18) : '';
        let sku = cols.sku !== undefined ? near(segs, cols.sku, 26) : '';
        let units = cols.units !== undefined ? near(segs, cols.units, 24) : '';
        if (!(tsin && sku && units)) {
          const rest = segs.filter(([x, t]) => x > (cols.barcode || 0) + 5 && t.trim()).map(([x, t]) => t.trim());
          const nums = rest.filter(t => /^\d{6,12}$/.test(t));
          const tail = rest.filter(t => /^\d{1,5}$/.test(t));
          if (!tsin && nums.length) tsin = nums[0];
          if (!units && tail.length) units = tail[tail.length - 1];
          if (!sku) {
            const cand = rest.filter(t => /[A-Za-z]/.test(t) && t !== tsin && !/^\d+$/.test(t));
            if (cand.length) sku = cand[cand.length - 1];
          }
        }
        if (/^\d{10,14}$/.test(bc)) products.push({ barcode: bc, tsin, sku, units });
      }
    }
    return { po, warehouse, products };
  }

  function extractCourier(pages) {
    let date = '', ref = '', cref = '';
    for (const lines of pages) {
      for (const ln of lines) {
        const t = ln.text;
        if (!date) { const m = /\bDate\s+(\d{4}[-/]\d{1,2}[-/]\d{1,2})/.exec(t); if (m) date = m[1]; }
        if (!ref) { const m = /\bReference\s+([A-Z0-9]{3,})/.exec(t); if (m) ref = m[1]; }
        if (!cref) { const m = /Customer ref\.?\s*(\d{5,})/.exec(t); if (m) cref = m[1]; }
      }
    }
    return { date, reference: ref, customer_ref: cref };
  }

  function extractTkl(pages) {
    let booking = '', slot = '', ref = '';
    for (const lines of pages) {
      for (const ln of lines) {
        const segs = ln.segments;
        if (!booking) {
          booking = segValue(segs, 'Date of Booking');
          if (!booking) {
            const m = /Date of Booking\s*:?\s*(.+?)(?:\s{2,}|$)/.exec(ln.text);
            if (m) booking = m[1].trim();
          }
        }
        if (!slot) slot = segValue(segs, 'Time Slot');
        if (!ref) ref = segValue(segs, 'Booking Reference Number');
      }
    }
    return { date_of_booking: booking, time_slot: slot, booking_ref: ref };
  }

  function simpleHash(bytes) {
    let h = 2166136261;
    for (let i = 0; i < bytes.length; i++) { h ^= bytes[i]; h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  function numStr(v) {
    if (v === null || v === undefined || v === '') return '';
    const s = String(v).trim();
    if (!s) return '';
    const n = Number(s);
    return isNaN(n) ? s : String(Math.round(n * 1000) / 1000);
  }

  function normalizeCode(s) {
    return String(s === null || s === undefined ? '' : s).trim().toLowerCase();
  }
  function isUnregistered(s) {
    const t = String(s === null || s === undefined ? '' : s).trim().toLowerCase();
    return !t || t === '0' || t === '未登记' || t === '未登记 ';
  }

  /* matchRows: [{erpSku, enName, weight, L, W, H, codes: [{code, shop}]}] */
  function buildCodeIndex(matchRows) {
    const exact = {}, lower = {};
    for (const r of (matchRows || [])) {
      for (const c of (r.codes || [])) {
        if (isUnregistered(c.code)) continue;
        const k = String(c.code).trim();
        const kl = k.toLowerCase();
        if (!(k in exact)) exact[k] = Object.assign({ shop: c.shop }, r);
        if (!(kl in lower)) lower[kl] = Object.assign({ shop: c.shop }, r);
      }
    }
    return { exact, lower };
  }

  function buildSummary(po, parsed, matchRows) {
    let snWh = '', snProducts = [];
    const seen = new Set();
    for (const p of parsed) {
      if (p.kind !== 'shipping_note' || !p.lines || !p.lines.length) continue;
      const h = simpleHash(p.data);
      if (seen.has(h)) continue;
      seen.add(h);
      const info = extractShippingNote(p.lines);
      if (!snWh && info.warehouse) snWh = info.warehouse;
      snProducts.push(...info.products);
    }
    let courier = null, tkl = null;
    for (const p of parsed) {
      if (!p.lines || !p.lines.length) continue;
      if (p.kind === 'takealot_courier' && courier === null) {
        const c = extractCourier(p.lines);
        if (c.date || c.reference) courier = c;
      } else if (p.kind === 'tkl' && tkl === null) {
        const t = extractTkl(p.lines);
        if (t.date_of_booking || t.time_slot || t.booking_ref) tkl = t;
      }
    }
    if (!(snProducts.length || snWh || courier || tkl)) return { text: '', matched: 0, total: 0, rows: [] };

    const index = buildCodeIndex(matchRows);
    const lines = ['PO：' + po, snWh];
    if (tkl && (tkl.time_slot || tkl.date_of_booking)) {
      const when = [tkl.time_slot, tkl.date_of_booking].filter(Boolean).join(' ');
      lines.push('送仓时间：' + when + '（需送官方仓）');
      lines.push('预约编号：' + tkl.booking_ref);
    } else if (courier && (courier.date || courier.reference)) {
      lines.push('送仓时间：' + courier.date + '（TFS上门取件）');
      lines.push('预约编号：' + courier.reference);
    } else {
      lines.push('送仓时间：');
      lines.push('预约编号：');
    }
    lines.push('海外仓出库单号：');
    lines.push('备注：');
    lines.push('产品列表：');
    let matched = 0;
    const rows = [];
    for (const p of snProducts) {
      const skuRaw = String(p.sku || '').trim();
      let hit = null;
      if (!isUnregistered(skuRaw)) hit = index.exact[skuRaw] || index.lower[normalizeCode(skuRaw)] || null;
      const erpSku = hit ? String(hit.erpSku || '') : '未登记';
      const dims = hit ? numStr(hit.L) + 'x' + numStr(hit.W) + 'x' + numStr(hit.H) + 'cm' : '未登记';
      const weight = hit ? numStr(hit.weight) + 'kg' : '未登记';
      const enName = hit ? String(hit.enName || '') : '未登记';
      if (hit) matched++;
      rows.push({ barcode: p.barcode, tsin: p.tsin, sku: skuRaw, units: p.units,
                  erpSku, dims, weight, enName, shop: hit ? hit.shop : '' });
      lines.push([p.barcode, p.tsin, skuRaw, p.units, erpSku, dims, weight, enName].join('\t'));
    }
    return { text: lines.join('\r\n') + '\r\n', matched, total: snProducts.length, rows, warehouse: snWh, courier, tkl };
  }

  Object.assign(LC, {
    extractShippingNote, extractCourier, extractTkl, parseWarehouse,
    buildCodeIndex, buildSummary, isUnregistered
  });
})(window);
