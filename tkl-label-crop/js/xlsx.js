/* 轻量 XLSX 读取器：仅用 pako + DOMParser，支持标准 xlsx 工作簿 */
(function (global) {
  'use strict';
  const LC = global.LC;

  function u16(a, o) { return a[o] | (a[o + 1] << 8); }
  function u32(a, o) { return (a[o] | (a[o + 1] << 8) | (a[o + 2] << 16) | (a[o + 3] << 24)) >>> 0; }

  function readZipEntries(buf) {
    const a = new Uint8Array(buf);
    const dec = new TextDecoder('utf-8');
    let eocd = -1;
    for (let i = a.length - 22; i >= Math.max(0, a.length - 65557); i--) {
      if (u32(a, i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('不是有效的 xlsx 文件（缺少 ZIP 目录）');
    const count = u16(a, eocd + 10);
    let cdOff = u32(a, eocd + 16);
    const entries = {};
    for (let i = 0; i < count; i++) {
      if (u32(a, cdOff) !== 0x02014b50) break;
      const method = u16(a, cdOff + 10);
      const csize = u32(a, cdOff + 20);
      const nlen = u16(a, cdOff + 28), elen = u16(a, cdOff + 30), clen = u16(a, cdOff + 32);
      const lho = u32(a, cdOff + 42);
      const name = dec.decode(a.subarray(cdOff + 46, cdOff + 46 + nlen));
      const lnlen = u16(a, lho + 26), lelen = u16(a, lho + 28);
      const dataStart = lho + 30 + lnlen + lelen;
      const raw = a.subarray(dataStart, dataStart + csize);
      entries[name] = method === 8 ? pako.inflateRaw(raw) : raw;
      cdOff += 46 + nlen + elen + clen;
    }
    return entries;
  }

  function colToIdx(ref) {
    const m = /^([A-Z]+)/.exec(ref || '');
    if (!m) return -1;
    let n = 0;
    for (const ch of m[1]) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  }

  function xmlDoc(bytes) {
    const txt = new TextDecoder('utf-8').decode(bytes);
    return new DOMParser().parseFromString(txt, 'application/xml');
  }

  function sharedStrings(bytes) {
    if (!bytes) return [];
    const doc = xmlDoc(bytes);
    return Array.from(doc.getElementsByTagName('si')).map(si =>
      Array.from(si.getElementsByTagName('t')).map(t => t.textContent).join(''));
  }

  function firstSheetPath(entries) {
    if (entries['xl/worksheets/sheet1.xml']) return 'xl/worksheets/sheet1.xml';
    const keys = Object.keys(entries).filter(k => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort();
    return keys[0] || null;
  }

  function sheetGrid(bytes, ss) {
    const doc = xmlDoc(bytes);
    const rows = [];
    for (const row of Array.from(doc.getElementsByTagName('row'))) {
      const cells = {};
      for (const c of Array.from(row.getElementsByTagName('c'))) {
        const idx = colToIdx(c.getAttribute('r'));
        if (idx < 0) continue;
        const t = c.getAttribute('t');
        let val = '';
        if (t === 's') {
          const v = c.getElementsByTagName('v')[0];
          if (v) val = ss[parseInt(v.textContent, 10)] || '';
        } else if (t === 'inlineStr') {
          const is = c.getElementsByTagName('is')[0];
          if (is) val = Array.from(is.getElementsByTagName('t')).map(x => x.textContent).join('');
        } else {
          const v = c.getElementsByTagName('v')[0];
          val = v ? v.textContent : '';
        }
        cells[idx] = String(val === null || val === undefined ? '' : val).trim();
      }
      rows.push(cells);
    }
    return rows;
  }

  function parseMatchTable(arrayBuffer) {
    const entries = readZipEntries(arrayBuffer);
    const ss = sharedStrings(entries['xl/sharedStrings.xml']);
    const path = firstSheetPath(entries);
    if (!path) throw new Error('xlsx 中没有找到工作表');
    const grid = sheetGrid(entries[path], ss);
    if (!grid.length) throw new Error('工作表为空');

    let headIdx = -1, header = null;
    for (let i = 0; i < Math.min(5, grid.length); i++) {
      const vals = Object.values(grid[i]).map(v => v.trim());
      if (vals.some(v => /^ERPsku$/i.test(v))) { headIdx = i; header = grid[i]; break; }
    }
    if (headIdx < 0) throw new Error('未找到表头 ERPsku，请使用上传模板');

    const col = {};
    for (const k of Object.keys(header)) {
      const v = String(header[k]).trim();
      if (/^ERPsku$/i.test(v)) col.erpSku = Number(k);
      else if (/英文申报品名|英文名称/.test(v)) col.enName = Number(k);
      else if (/产品重量/.test(v)) col.weight = Number(k);
      else if (/^长\(/.test(v)) col.L = Number(k);
      else if (/^宽\(/.test(v)) col.W = Number(k);
      else if (/^高\(/.test(v)) col.H = Number(k);
      else {
        const m = /^(\d+)店编码$/.exec(v);
        if (m) col['shop' + m[1]] = Number(k);
      }
    }
    const shopKeys = Object.keys(col).filter(k => /^shop\d+$/.test(k))
      .sort((a, b) => parseInt(a.slice(4), 10) - parseInt(b.slice(4), 10));
    if (col.erpSku === undefined || !shopKeys.length) throw new Error('表头缺少 ERPsku 或店铺编码列');

    const rows = [];
    for (let i = headIdx + 1; i < grid.length; i++) {
      const g = grid[i];
      const erpSku = g[col.erpSku] || '';
      if (!erpSku) continue;
      const codes = [];
      for (const sk of shopKeys) {
        const code = g[col[sk]] || '';
        if (code) codes.push({ code, shop: sk.slice(4) + '店编码' });
      }
      rows.push({
        erpSku,
        enName: col.enName !== undefined ? (g[col.enName] || '') : '',
        weight: col.weight !== undefined ? (g[col.weight] || '') : '',
        L: col.L !== undefined ? (g[col.L] || '') : '',
        W: col.W !== undefined ? (g[col.W] || '') : '',
        H: col.H !== undefined ? (g[col.H] || '') : '',
        codes
      });
    }
    return { rows, shopColumns: shopKeys.length, lineCount: rows.length };
  }

  function makeTemplateXlsx() {
    const headers = ['ERPsku', '产品标题', '英文申报品名', '产品重量(KG)', '长(CM)', '宽(CM)', '高(CM)',
      '1店编码', '2店编码', '3店编码', '4店编码', '5店编码', '6店编码', '7店编码', '8店编码', '9店编码', '10店编码', '11店编码'];
    const example = ['FH-HOME178', '电视柜', 'TV stand', '19.7', '130', '45', '10',
      'FH-Home178-CZF-1-2', 'FH-Home178-RR', 'FH-Home178-CZF-3', 'FH-Home178-WYR-4', '0',
      'FH-Home178-V', 'FH-Home178', 'CD-178-TKL', '178-SCTA', 'home178', '0'];
    const colLetter = n => { let s = ''; n++; while (n) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };
    function rowXml(vals, rowNum) {
      const cells = vals.map((v, i) => '<c r="' + colLetter(i) + rowNum + '" t="inlineStr"><is><t>' +
        String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</t></is></c>').join('');
      return '<row r="' + rowNum + '">' + cells + '</row>';
    }
    const sheet = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
      rowXml(headers, 1) + rowXml(example, 2) + '</sheetData></worksheet>';
    const ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '</Types>';
    const rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '</Relationships>';
    const wb = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheets><sheet name="sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>';
    const wbrels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
      '</Relationships>';
    const parts = [
      ['[Content_Types].xml', ct], ['_rels/.rels', rels],
      ['xl/workbook.xml', wb], ['xl/_rels/workbook.xml.rels', wbrels],
      ['xl/worksheets/sheet1.xml', sheet]
    ];
    const enc = new TextEncoder();
    const locals = [], centrals = [];
    let offset = 0;
    for (const [name, body] of parts) {
      const nb = enc.encode(name), bb = enc.encode(body);
      const lh = new Uint8Array(30 + nb.length);
      const dv = new DataView(lh.buffer);
      dv.setUint32(0, 0x04034b50, true); dv.setUint16(4, 20, true); dv.setUint16(6, 0, true);
      dv.setUint16(8, 0, true); dv.setUint16(10, 0, true); dv.setUint16(12, 0, true);
      dv.setUint32(14, 0, true); dv.setUint32(18, bb.length, true); dv.setUint32(22, bb.length, true);
      dv.setUint16(26, nb.length, true); dv.setUint16(28, 0, true);
      lh.set(nb, 30);
      const ch = new Uint8Array(46 + nb.length);
      const cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
      cv.setUint16(8, 0, true); cv.setUint16(10, 0, true); cv.setUint16(12, 0, true); cv.setUint16(14, 0, true);
      cv.setUint32(16, 0, true); cv.setUint32(20, bb.length, true); cv.setUint32(24, bb.length, true);
      cv.setUint16(28, nb.length, true); cv.setUint16(30, 0, true); cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true); cv.setUint16(36, 0, true); cv.setUint32(38, 0, true); cv.setUint32(42, offset, true);
      ch.set(nb, 46);
      locals.push(lh, bb); centrals.push(ch);
      offset += lh.length + bb.length;
    }
    const cdSize = centrals.reduce((s, c) => s + c.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, parts.length, true); ev.setUint16(10, parts.length, true);
    ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true);
    return LC.concatBytes(...locals, ...centrals, eocd);
  }

  Object.assign(LC, { parseMatchTable, makeTemplateXlsx });
})(window);
