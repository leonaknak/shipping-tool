/* TKL运营中台 · 浏览器本地后端
 * 把原 Flask + SQLite 的全部逻辑搬到浏览器：拦截 /api/* 请求，数据存 IndexedDB（本机浏览器），
 * xlsx / csv 解析全部用 SheetJS + pako 在本地完成，不上传任何文件。
 */
(function () {
  'use strict';

  const CAT = window.TKLOPS_CATALOG || {};
  const VAT_RATE = CAT.VAT_RATE || 1.15;
  const WEIGHT_TIERS = CAT.WEIGHT_TIERS || [];
  const DELIVERY_TIERS = CAT.DELIVERY_TIERS || [];
  const CARGO_TO_STD_CATEGORY = CAT.CARGO_TO_STD_CATEGORY || {};
  const CARGO_TYPES = CAT.CARGO_TYPES || [];
  const METRIC_RULES = CAT.METRIC_RULES || {};
  const DEFAULT_SETTINGS = Object.assign(
    { delivery_fee_r: 28, ad_rate: 5.75, loss_rate: 2, platform_rate: 15, cargo_type: '普货类' },
    CAT.DEFAULT_SETTINGS || {}
  );
  const TEMPLATE_HEADERS = CAT.TEMPLATE_HEADERS || {};
  const TEMPLATE_LABELS = CAT.TEMPLATE_LABELS || {};
  const HOLIDAYS = CAT.HOLIDAYS || [];
  const WMO = CAT.WMO || {};
  const CITIES = CAT.CITIES || [];
  function storeConfigs() {
    const raw = (DB && DB.settings && DB.settings.stores);
    if (Array.isArray(raw) && raw.length) {
      return raw.map((x) => ({
        no: Number(x.no),
        name: s(x.name) || (Number(x.no) + '店'),
        operator: s(x.operator),
        department: s(x.department),
      })).filter((x) => Number.isInteger(x.no) && x.no > 0).sort((a, b) => a.no - b.no);
    }
    const base = (TEMPLATE_HEADERS.mapping || []).map((h) => /^(\d+)店对应条形码$/.exec(h))
      .filter(Boolean).map((m) => Number(m[1]));
    const nos = base.length ? base : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    return nos.map((no) => ({ no, name: no + '店', operator: '', department: '' }));
  }
  function storeNos() { return storeConfigs().map((c) => c.no); }
  function storeNameOf(n) {
    if (!n) return '';
    const c = storeConfigs().find((x) => x.no === Number(n));
    return c ? c.name : (Number(n) + '店');
  }
  function templateHeaders(kind) {
    if (kind === 'mapping') {
      return ['ERPsku', '产品名称', '产品图片'].concat(storeConfigs().map((x) => x.name + '对应条形码'));
    }
    return TEMPLATE_HEADERS[kind] || [];
  }

  /* ==================== 基础工具 ==================== */
  const pad2 = (n) => String(n).padStart(2, '0');
  const TZ_OFFSET = 8 * 3600 * 1000; // 与原 Python 端一致：固定 UTC+8

  function nowStr() {
    const d = new Date(Date.now() + TZ_OFFSET);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()) +
      ' ' + pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes()) + ':' + pad2(d.getUTCSeconds());
  }
  function todayStr() { return nowStr().slice(0, 10); }

  const s = (v) => (v == null ? '' : String(v).trim());
  const keyOf = (v) => s(v).toUpperCase();

  function num(v) {
    if (v == null || typeof v === 'boolean') return null;
    if (typeof v === 'number') return isFinite(v) ? v : null;
    let t = String(v).trim().replace(/,/g, '').replace(/[R¥%]/g, '').replace(/\u00a0/g, '').replace(/\s+/g, '');
    if (!t || ['-', '--', '—', 'N/A', 'n/a', 'null', 'None'].indexOf(t) >= 0) return null;
    if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t)) return null;
    const n = Number(t);
    return isFinite(n) ? n : null;
  }

  function roundTo(v, d) {
    if (v == null || !isFinite(v)) return null;
    const p = Math.pow(10, d == null ? 2 : d);
    return Math.round((v + (v >= 0 ? Number.EPSILON : -Number.EPSILON)) * p) / p;
  }

  const MONTH_ABBR = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  const MONTH_FULL = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  function monthNum(name) {
    const low = String(name || '').toLowerCase();
    if (MONTH_ABBR[low.slice(0, 3)]) return MONTH_ABBR[low.slice(0, 3)];
    const i = MONTH_FULL.indexOf(low);
    return i >= 0 ? i + 1 : null;
  }

  function fmtDate(d) {
    if (!d || isNaN(d.getTime())) return null;
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) +
      ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }

  function parseDate(v) {
    if (v == null) return null;
    if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
    if (typeof v === 'number' && v > 20000 && v < 80000) {
      try {
        const o = window.XLSX.SSF.parse_date_code(v);
        if (o && o.y) return new Date(o.y, (o.m || 1) - 1, o.d || 1, o.H || 0, o.M || 0, Math.floor(o.S || 0));
      } catch (e) { /* ignore */ }
      return null;
    }
    let t = String(v).trim().replace(/\n/g, ' ').replace(/T/g, ' ');
    t = t.replace(/\s+/g, ' ').trim();
    if (!t) return null;
    let m;
    m = /^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})(?:[ ,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(t);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
    m = /^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})(?:[ ,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(t);
    if (m) return new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
    m = /^(\d{1,2})[-\s]([A-Za-z]{3,9})[-\s](\d{2,4})(?:[ ,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(t);
    if (m) {
      const mo = monthNum(m[2]);
      if (mo) {
        let y = +m[3];
        if (y < 100) y += 2000;
        return new Date(y, mo - 1, +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
      }
    }
    return null;
  }
  function iso(v) { const d = parseDate(v); return d ? fmtDate(d) : null; }

  function parseStrDate(str) {
    if (!str) return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}):(\d{2}))?/.exec(String(str));
    if (!m) return null;
    return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  }
  function minusDaysStr(str, days) {
    const d = parseStrDate(str);
    if (!d) return null;
    d.setDate(d.getDate() - days);
    return fmtDate(d);
  }
  function minusMonths(str, months) {
    const d = parseStrDate(str);
    if (!d) return null;
    const target = new Date(d.getFullYear(), d.getMonth() - months, 1, d.getHours(), d.getMinutes(), d.getSeconds());
    const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    target.setDate(Math.min(d.getDate(), lastDay));
    return target;
  }

  /* ==================== 本地存储（IndexedDB） ==================== */
  const IDB_NAME = 'tklops';
  const IDB_STORE = 'kv';
  const DB_KEY = 'db_v1';
  const IMG_KEY = 'images_v1';

  function emptyDB() {
    return {
      products: {}, purchase: {}, codes: {}, barcodes: {}, offers: {}, sales: {}, returns: {},
      uploads: [], seq: 0,
      settings: Object.assign({}, DEFAULT_SETTINGS, {
        exchange_rate: 2.6,
        rate_business_time: '',
        rate_fetch_date: '',
        rate_updated_at: '',
        rate_source: '默认占位汇率（等待自动获取央行中间价）',
        rate_error: '',
      }),
      images: {},
    };
  }
  let DB = null;

  let _idbP = null;
  function idb() {
    if (!_idbP) {
      _idbP = new Promise((resolve, reject) => {
        if (!window.indexedDB) { reject(new Error('浏览器不支持本地存储（IndexedDB）')); return; }
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
          const d = req.result;
          if (!d.objectStoreNames.contains(IDB_STORE)) d.createObjectStore(IDB_STORE);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('本地数据库打开失败'));
      });
    }
    return _idbP;
  }
  async function idbGet(k) {
    const d = await idb();
    return new Promise((res, rej) => {
      const tx = d.transaction(IDB_STORE, 'readonly');
      const q = tx.objectStore(IDB_STORE).get(k);
      q.onsuccess = () => res(q.result);
      q.onerror = () => rej(q.error);
    });
  }
  async function idbSet(k, v) {
    const d = await idb();
    return new Promise((res, rej) => {
      const tx = d.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(v, k);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  }

  async function idbDel(k) {
    const d = await idb();
    return new Promise((res, rej) => {
      const tx = d.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(k);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  }
  async function idbKeys() {
    const d = await idb();
    return new Promise((res, rej) => {
      const tx = d.transaction(IDB_STORE, 'readonly');
      const q = tx.objectStore(IDB_STORE).getAllKeys();
      q.onsuccess = () => res(q.result || []);
      q.onerror = () => rej(q.error);
    });
  }

  let _saveTimer = null, _saving = false, _imgDirty = false;
  function queueSave(opts) {
    if (opts && opts.images) _imgDirty = true;
    if (_saveTimer) return;
    _saveTimer = setTimeout(flushSave, 180);
  }
  async function flushSave() {
    _saveTimer = null;
    if (_saving) { _saveTimer = setTimeout(flushSave, 180); return; }
    _saving = true;
    try {
      await idbSet(DB_KEY, JSON.stringify({
        products: DB.products, purchase: DB.purchase, codes: DB.codes, barcodes: DB.barcodes,
        offers: DB.offers, sales: DB.sales, returns: DB.returns, uploads: DB.uploads,
        settings: DB.settings, seq: DB.seq,
      }));
      if (_imgDirty) {
        _imgDirty = false;
        await idbSet(IMG_KEY, JSON.stringify(DB.images));
      }
    } catch (e) {
      console.warn('[tklops] 保存失败：', e);
    }
    _saving = false;
  }

  let _ready = null;
  function ensureDB() {
    if (!_ready) {
      _ready = (async () => {
        DB = emptyDB();
        try {
          const raw = await idbGet(DB_KEY);
          if (raw) {
            const saved = JSON.parse(raw);
            ['products', 'purchase', 'codes', 'barcodes', 'offers', 'sales', 'returns', 'uploads', 'seq'].forEach((k) => {
              if (saved[k] !== undefined && saved[k] !== null) DB[k] = saved[k];
            });
            DB.settings = Object.assign({}, DB.settings, saved.settings || {});
          }
          const imgs = await idbGet(IMG_KEY);
          if (imgs) DB.images = JSON.parse(imgs);
        } catch (e) {
          console.warn('[tklops] 读取本地数据失败，使用空库：', e);
        }
        setTimeout(() => { autoRefreshRate(); }, 60);
        setTimeout(() => { backupAutoCheck().catch(() => {}); }, 1800);
        return DB;
      })();
    }
    return _ready;
  }

  function logUpload(kind, label, filename, storeNo, total, inserted, updated, skipped, unmatched, note) {
    DB.seq = (DB.seq || 0) + 1;
    DB.uploads.unshift({
      id: DB.seq, kind, kind_label: label, filename: filename || '',
      store_no: storeNo == null ? null : storeNo,
      total: total || 0, inserted: inserted || 0, updated: updated || 0,
      skipped: skipped || 0, unmatched: unmatched || 0, note: note || '', created_at: nowStr(),
    });
    if (DB.uploads.length > 60) DB.uploads.length = 60;
  }

  /* ==================== XLSX / CSV 读取 ==================== */
  function readWorkbook(buf) {
    try {
      return window.XLSX.read(new Uint8Array(buf), {
        type: 'array', cellDates: false, cellHTML: false, cellFormula: false, cellStyles: false,
      });
    } catch (e) {
      throw new Error('xlsx 解析失败：' + ((e && e.message) || e));
    }
  }
  function sheetGridAll(ws) {
    if (!ws) return [];
    return window.XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: true });
  }
  function findSheetRows(wb, mustHeaders, sheetName, maxScan) {
    maxScan = maxScan || 15;
    let sheets = wb.SheetNames.slice();
    if (sheetName && wb.SheetNames.indexOf(sheetName) >= 0) sheets = [sheetName];
    for (const nm of sheets) {
      const rows = sheetGridAll(wb.Sheets[nm]);
      for (let ri = 0; ri < Math.min(maxScan, rows.length); ri++) {
        const head = (rows[ri] || []).map(s);
        if (mustHeaders.every((mh) => head.some((h) => h === mh))) {
          return { headers: head, rows: rows.slice(ri + 1).map((r) => r || []), title: nm };
        }
      }
    }
    throw new Error('未找到包含表头 ' + mustHeaders.join('、') + ' 的工作表');
  }
  function colOf(headers, ...names) {
    for (const n of names) { const i = headers.indexOf(n); if (i >= 0) return i; }
    const norm = (x) => String(x == null ? '' : x).replace(/\s+/g, '').trim().toLowerCase();
    const hn = headers.map(norm);
    for (const n of names) { const i = hn.indexOf(norm(n)); if (i >= 0) return i; }
    return null;
  }
  function val(row, idx) {
    if (idx == null || !row || idx >= row.length) return null;
    return row[idx];
  }
  function jsonSafeRow(headers, row) {
    const d = {};
    headers.forEach((h, i) => {
      const k = (h != null && String(h).trim() !== '') ? String(h).trim() : ('col_' + (i + 1));
      let v = (row && i < row.length) ? row[i] : null;
      if (v instanceof Date) v = fmtDate(v);
      d[k] = v === undefined ? null : v;
    });
    return d;
  }
  function normHead(h) { return String(h == null ? '' : h).replace(/ /g, '').replace(/\u3000/g, '').trim().toUpperCase(); }

  function validateTemplate(wb, kind) {
    const want = templateHeaders(kind);
    if (!want) return;
    const ws = wb.Sheets[wb.SheetNames[0]];
    if (!ws) throw new Error('工作簿为空，请下载模板后按模板上传，本次未写入任何数据');
    const grid = sheetGridAll(ws);
    let head = null;
    for (let i = 0; i < Math.min(8, grid.length); i++) {
      const cells = (grid[i] || []).map(s).filter((x) => x);
      if (cells.length && cells.some((h) => normHead(h) === 'ERPSKU')) { head = cells; break; }
    }
    if (!head) throw new Error('未找到含 ERPsku 的表头行，请下载模板后按模板上传，本次未写入任何数据');
    const wantNorm = want.map(normHead);
    const headNorm = head.map(normHead);
    const missing = want.filter((w, i) => headNorm.indexOf(wantNorm[i]) < 0);
    const extra = head.filter((h, i) => wantNorm.indexOf(headNorm[i]) < 0);
    if (missing.length || extra.length) {
      const msg = [];
      if (missing.length) msg.push('缺少列：' + missing.join('、'));
      if (extra.length) msg.push('多出列：' + extra.slice(0, 8).join('、') + (extra.length > 8 ? ' 等' : ''));
      throw new Error('文件不符合「' + (TEMPLATE_LABELS[kind] || kind) + '」模板（' + msg.join('；') +
        '），请下载模板后按模板上传，本次未写入任何数据');
    }
  }

  function decodeText(buf) {
    const bytes = new Uint8Array(buf);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch (e) { /* next */ }
    try { return new TextDecoder('gb18030').decode(bytes); } catch (e) { /* next */ }
    try { return new TextDecoder('latin1').decode(bytes); } catch (e) { return ''; }
  }
  function parseCsv(text) {
    const rows = [];
    let row = [], cell = '', inQ = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQ) {
        if (ch === '"') {
          if (text[i + 1] === '"') { cell += '"'; i++; } else inQ = false;
        } else cell += ch;
      } else if (ch === '"') inQ = true;
      else if (ch === ',') { row.push(cell); cell = ''; }
      else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
      else if (ch === '\r') {
        if (text[i + 1] !== '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
      } else cell += ch;
    }
    if (cell.length || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }

  /* ---------- WPS 内嵌图片（xl/cellimages.xml） ---------- */
  function readZip(buf) {
    const a = new Uint8Array(buf);
    const dv = new DataView(a.buffer, a.byteOffset, a.byteLength);
    const u16 = (o) => dv.getUint16(o, true);
    const u32 = (o) => dv.getUint32(o, true);
    let eocd = -1;
    for (let i = a.length - 22; i >= Math.max(0, a.length - 65557); i--) {
      if (u32(i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) return null;
    const count = u16(eocd + 10);
    let off = u32(eocd + 16);
    const dec = new TextDecoder('utf-8');
    const entries = {};
    for (let i = 0; i < count; i++) {
      if (u32(off) !== 0x02014b50) break;
      const method = u16(off + 10), csize = u32(off + 20);
      const nlen = u16(off + 28), elen = u16(off + 30), clen = u16(off + 32);
      const lho = u32(off + 42);
      const name = dec.decode(a.subarray(off + 46, off + 46 + nlen));
      const lnlen = u16(lho + 26), lelen = u16(lho + 28);
      const ds = lho + 30 + lnlen + lelen;
      const raw = a.subarray(ds, ds + csize);
      try {
        entries[name] = method === 8 ? window.pako.inflateRaw(raw) : raw;
      } catch (e) { /* skip broken entry */ }
      off += 46 + nlen + elen + clen;
    }
    return entries;
  }
  function xmlDoc(bytes) {
    return new DOMParser().parseFromString(new TextDecoder('utf-8').decode(bytes), 'application/xml');
  }
  function byLocalName(root, ln) {
    return Array.prototype.slice.call(root.getElementsByTagName('*')).filter((el) => el.localName === ln);
  }
  function extractCellImages(buf) {
    const out = {};
    let entries;
    try { entries = readZip(buf); } catch (e) { return out; }
    if (!entries || !entries['xl/cellimages.xml'] || !entries['xl/_rels/cellimages.xml.rels']) return out;
    try {
      const relsDoc = xmlDoc(entries['xl/_rels/cellimages.xml.rels']);
      const rid2target = {};
      byLocalName(relsDoc, 'Relationship').forEach((rel) => {
        const rid = rel.getAttribute('Id');
        let target = rel.getAttribute('Target') || '';
        if (rid && target) {
          if (target.indexOf('xl/') !== 0) target = 'xl/' + target.replace(/^\/+/, '');
          rid2target[rid] = target;
        }
      });
      const doc = xmlDoc(entries['xl/cellimages.xml']);
      byLocalName(doc, 'cellImage').forEach((pic) => {
        let dispId = null, rid = null;
        Array.prototype.slice.call(pic.getElementsByTagName('*')).forEach((el) => {
          if (el.localName === 'cNvPr' && el.getAttribute('name')) dispId = el.getAttribute('name');
          if (el.localName === 'blip') {
            const v = el.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed') ||
              el.getAttribute('r:embed');
            if (v) rid = v;
          }
        });
        const target = rid2target[rid];
        if (dispId && target && entries[target]) {
          const ext = ((target.match(/\.[^.\/]+$/) || ['.jpg'])[0]).toLowerCase();
          const mime = ext === '.png' ? 'image/png' : ext === '.gif' ? 'image/gif' : ext === '.webp' ? 'image/webp' :
            ext === '.bmp' ? 'image/bmp' : ext === '.svg' ? 'image/svg+xml' : 'image/jpeg';
          out[dispId.toUpperCase()] = { ext, mime, bytes: entries[target] };
        }
      });
    } catch (e) { return out; }
    return out;
  }
  function bytesToDataUrl(bytes, mime) {
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return 'data:' + mime + ';base64,' + btoa(bin);
  }
  function hashHex(str) {
    let h1 = 0x811c9dc5, h2 = 0x01000193;
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
      h2 = (Math.imul(h2, 31) + c) >>> 0;
    }
    return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
  }

  /* ==================== 导入器 ==================== */
  function importProductInfo(buf, filename) {
    const wb = readWorkbook(buf);
    validateTemplate(wb, 'product');
    const fr = findSheetRows(wb, ['ERPsku', '最低售价R'], null, 8);
    const headers = fr.headers, rows = fr.rows, title = fr.title;
    const NAMES = ['ERPsku', '产品名称', '英文名称', '长(CM)', '宽(CM)', '高(CM)', '产品重量(KG)', '最低售价R', '货物类型', '产品状态', '产品图'];
    const ci = {};
    NAMES.forEach((n) => { ci[n] = colOf(headers, n); });
    let inserted = 0, updated = 0, skipped = 0;
    const ts = nowStr();
    for (const row of rows) {
      const erpRaw = s(val(row, ci['ERPsku']));
      if (!erpRaw) { skipped++; continue; }
      const k = keyOf(erpRaw);
      const exists = !!DB.products[k];
      DB.products[k] = {
        erp_key: k, erp_sku: erpRaw,
        name: s(val(row, ci['产品名称'])), name_en: s(val(row, ci['英文名称'])),
        length: num(val(row, ci['长(CM)'])), width: num(val(row, ci['宽(CM)'])), height: num(val(row, ci['高(CM)'])),
        weight: num(val(row, ci['产品重量(KG)'])), min_price: num(val(row, ci['最低售价R'])),
        cargo_type: s(val(row, ci['货物类型'])) || null,
        product_status: s(val(row, ci['产品状态'])) || null,
        image: s(val(row, ci['产品图'])) || null,
        raw_json: jsonSafeRow(headers, row), source_file: filename || '', updated_at: ts,
      };
      if (exists) updated++; else inserted++;
    }
    const total = inserted + updated;
    logUpload('product', '产品信息表', filename, null, total, inserted, updated, skipped, 0, '工作表 ' + title);
    queueSave();
    return { total, inserted, updated, skipped };
  }

  function importPurchase(buf, filename) {
    const wb = readWorkbook(buf);
    validateTemplate(wb, 'purchase');
    const fr = findSheetRows(wb, ['ERPsku', '采购单价¥'], null, 8);
    const headers = fr.headers, rows = fr.rows, title = fr.title;
    const ci = {};
    ['ERPsku', '产品名称', '采购单价¥', '国内运费¥', '头程运费¥', '尾程运费¥'].forEach((n) => { ci[n] = colOf(headers, n); });
    let inserted = 0, updated = 0, skipped = 0;
    const ts = nowStr();
    for (const row of rows) {
      const erpRaw = s(val(row, ci['ERPsku']));
      if (!erpRaw) { skipped++; continue; }
      const k = keyOf(erpRaw);
      const exists = !!DB.purchase[k];
      DB.purchase[k] = {
        erp_key: k, erp_sku: erpRaw, name: s(val(row, ci['产品名称'])),
        buy_price: num(val(row, ci['采购单价¥'])), domestic_freight: num(val(row, ci['国内运费¥'])),
        head_freight: num(val(row, ci['头程运费¥'])), tail_freight: num(val(row, ci['尾程运费¥'])),
        raw_json: jsonSafeRow(headers, row), source_file: filename || '', updated_at: ts,
      };
      if (exists) updated++; else inserted++;
    }
    const total = inserted + updated;
    logUpload('purchase', '采购运费明细表', filename, null, total, inserted, updated, skipped, 0, '工作表 ' + title);
    queueSave();
    return { total, inserted, updated, skipped };
  }

  function importMapping(buf, filename) {
    const wb = readWorkbook(buf);
    validateTemplate(wb, 'mapping');
    let fr = findSheetRows(wb, ['ERPsku'], null, 8);
    let headers = fr.headers, rows = fr.rows, title = fr.title;
    for (const nm of wb.SheetNames) {
      const grid = sheetGridAll(wb.Sheets[nm]);
      if (grid.length && (grid[0] || []).some((h) => s(h).indexOf('对应条形码') >= 0)) {
        headers = (grid[0] || []).map(s);
        rows = grid.slice(1).map((r) => r || []);
        title = nm;
        break;
      }
    }
    const erpI = colOf(headers, 'ERPsku');
    const nameI = colOf(headers, '产品名称');
    const imgI = colOf(headers, '产品图片');
    const nameToNo = {};
    storeConfigs().forEach((st) => { nameToNo[normHead(st.name + '对应条形码')] = st.no; });
    const storeCols = [];
    headers.forEach((h, i) => {
      const nh = normHead(h);
      let no = nameToNo[nh];
      if (no == null) {
        const m = /^(\d+)店对应条形码$/.exec(s(h));
        if (m) no = Number(m[1]);
      }
      if (no != null) storeCols.push([no, i]);
    });
    const images = extractCellImages(buf);
    let inserted = 0, updated = 0, skipped = 0, imgSaved = 0;
    const ts = nowStr();
    for (const row of rows) {
      const erpRaw = s(val(row, erpI));
      if (!erpRaw) { skipped++; continue; }
      const k = keyOf(erpRaw);
      let imgFile = null;
      const rawImg = s(val(row, imgI));
      const mm = /ID_[0-9A-Fa-f]+/.exec(rawImg);
      if (mm) {
        const disp = mm[0].toUpperCase();
        if (images[disp]) {
          const it = images[disp];
          const fname = hashHex(k).slice(0, 12) + '_' + disp.slice(-6) + it.ext;
          if (!DB.images[fname]) DB.images[fname] = bytesToDataUrl(it.bytes, it.mime);
          imgFile = fname;
          imgSaved++;
        }
      }
      const exists = !!DB.codes[k];
      const prev = DB.codes[k] || {};
      DB.codes[k] = {
        erp_key: k, erp_sku: erpRaw, name: s(val(row, nameI)),
        image_file: imgFile || prev.image_file || null,
        raw_json: jsonSafeRow(headers, row), source_file: filename || '', updated_at: ts,
      };
      // 重建该 ERP 的条形码索引
      Object.keys(DB.barcodes).forEach((bk) => { if (DB.barcodes[bk].erp_key === k) delete DB.barcodes[bk]; });
      for (const sc of storeCols) {
        const storeNo = sc[0], ci = sc[1];
        const bc = s(val(row, ci));
        if (bc) {
          DB.barcodes[storeNo + '|' + bc.toUpperCase()] = {
            store_no: storeNo, barcode_key: bc.toUpperCase(), barcode: bc, erp_key: k,
          };
        }
      }
      if (exists) updated++; else inserted++;
    }
    const total = inserted + updated;
    logUpload('mapping', '店铺编码对照表', filename, null, total, inserted, updated, skipped, 0,
      '工作表 ' + title + ' · 缩略图 ' + imgSaved + ' 张');
    queueSave({ images: true });
    return { total, inserted, updated, skipped, images: imgSaved };
  }

  /* ---------- 条形码 → ERP 索引 ---------- */
  function buildBarcodeIndex() {
    const byStore = {}, any = {};
    Object.keys(DB.barcodes).forEach((bk) => {
      const b = DB.barcodes[bk];
      if (!byStore[b.store_no]) byStore[b.store_no] = {};
      byStore[b.store_no][b.barcode_key] = b.erp_key;
      if (!(b.barcode_key in any)) any[b.barcode_key] = b.erp_key;
    });
    return { byStore, any };
  }
  function resolveErpIdx(ix, storeNo, sku) {
    const k = keyOf(sku);
    if (!k) return null;
    if (storeNo && ix.byStore[storeNo] && ix.byStore[storeNo][k] != null) return ix.byStore[storeNo][k];
    if (ix.any[k] != null) return ix.any[k];
    if (DB.products[k]) return DB.products[k].erp_key;
    if (DB.codes[k]) return DB.codes[k].erp_key;
    if (DB.purchase[k]) return DB.purchase[k].erp_key;
    return null;
  }
  // 只读重解析：条形码对照表后补导入时，旧 offer 也能即时关联到 ERP，不改写已存数据
  function effectiveErp(o, ix) {
    if (!o) return null;
    if (o.erp_key) return o.erp_key;
    if (!o.sku) return null;
    return resolveErpIdx(ix || buildBarcodeIndex(), o.store_no, o.sku);
  }
  function detectStore(skuKeys) {
    const keys = Array.from(new Set(skuKeys.map(keyOf).filter(Boolean)));
    const nos = storeNos();
    const counts = {};
    nos.forEach((st) => { counts[st] = 0; });
    const ix = buildBarcodeIndex();
    keys.forEach((k) => {
      nos.forEach((st) => {
        if (ix.byStore[st] && ix.byStore[st][k] != null) counts[st]++;
      });
    });
    let best = nos[0] || null;
    nos.forEach((st) => { if (best == null || counts[st] > counts[best]) best = st; });
    if (best == null || !counts[best]) return [null, counts];
    return [best, counts];
  }
  function chooseStore(storeParam, skuKeys) {
    if (storeParam != null && storeParam !== '' && storeParam !== 'auto') {
      return { store_no: Number(storeParam) };
    }
    const res = detectStore(skuKeys);
    const best = res[0], counts = res[1];
    if (best == null) throw new Error('无法根据条形码自动识别店铺，请手动选择归属店铺后再上传');
    const top = counts[best];
    const ties = Object.keys(counts).filter((st) => counts[st] === top);
    if (ties.length > 1) throw new Error('条形码在多个店铺同时命中，请手动选择归属店铺后再上传');
    return { store_no: best };
  }

  const OFFER_STATUS_MAP = {
    'buyable': 'Buyable', 'not buyable': 'Not Buyable',
    'disabled by seller': 'Disabled by Seller', 'disabled by takealot': 'Disabled by Takealot',
  };
  // offer_export 状态归组：buyable / notbuyable 属于「已上架」；disabled by seller / disabled by takealot 属于「已下架」
  function offerGroup(status) {
    const t = String(status == null ? '' : status).trim().toLowerCase();
    if (t === 'buyable') return 'buyable';
    if (t === 'not buyable') return 'notbuyable';
    if (t.indexOf('disabled') === 0) return 'disabled';
    return 'other';
  }
  function isListedOffer(status) {
    const g = offerGroup(status);
    return g === 'buyable' || g === 'notbuyable';
  }

  function importSales(buf, filename, storeParam) {
    const text = decodeText(buf);
    const rd = parseCsv(text);
    if (!rd.length || (rd[0] || []).length <= 3) throw new Error('销售数据 CSV 读取失败：文件为空或列数不足');
    const headers = (rd[0] || []).map(s);
    const rows = rd.slice(1).map((r) => r || []);
    const NAMES = ['Order Date', 'Sale Status', 'Order ID', 'Customer', 'Product Title', 'SKU', 'TSIN', 'Qty', 'Gross Sales'];
    const ci = {};
    NAMES.forEach((n) => { ci[n] = colOf(headers, n); });
    for (const need of ['Order ID', 'SKU', 'Qty']) {
      if (ci[need] == null) throw new Error('销售数据缺少必要列：' + need);
    }
    const skuList = rows.map((r) => s(val(r, ci['SKU'])));
    const storeNo = chooseStore(storeParam, skuList).store_no;
    const ix = buildBarcodeIndex();
    let inserted = 0, updated = 0, skipped = 0;
    const unmatched = new Set();
    const ts = nowStr();
    for (const row of rows) {
      const oid = s(val(row, ci['Order ID']));
      if (!oid) { skipped++; continue; }
      const sku = s(val(row, ci['SKU']));
      const sk = keyOf(sku);
      const erp = resolveErpIdx(ix, storeNo, sku);
      if (erp == null && sku) unmatched.add(sku);
      const exists = !!DB.sales[oid];
      DB.sales[oid] = {
        order_id: oid, store_no: storeNo, order_date: iso(val(row, ci['Order Date'])),
        sale_status: s(val(row, ci['Sale Status'])), sku, sku_key: sk, erp_key: erp,
        tsin: s(val(row, ci['TSIN'])), qty: num(val(row, ci['Qty'])) || 0,
        gross_sales: num(val(row, ci['Gross Sales'])), customer: s(val(row, ci['Customer'])),
        product_title: s(val(row, ci['Product Title'])), raw_json: jsonSafeRow(headers, row), updated_at: ts,
      };
      if (exists) updated++; else inserted++;
    }
    const total = inserted + updated;
    logUpload('sales', '销售数据', filename, storeNo, total, inserted, updated, skipped, unmatched.size, '');
    queueSave();
    return { total, inserted, updated, skipped, unmatched: unmatched.size, unmatched_skus: Array.from(unmatched).sort().slice(0, 30), store_no: storeNo };
  }

  function importOffers(buf, filename, storeParam) {
    const wb = readWorkbook(buf);
    const fr = findSheetRows(wb, ['Status', 'SKU'], 'Offer Export', 15);
    const headers = fr.headers, rows = fr.rows;
    const ci = {};
    ['Status', 'Product Title', 'TSIN', 'SKU', 'My SoH', 'Selling Price', 'Stock at Takealot Total',
      'Date offer created', 'Product Display Page Url'].forEach((n) => { ci[n] = colOf(headers, n); });
    const dataRows = [];
    for (const row of rows) {
      const st = s(val(row, ci['Status']));
      const mapped = OFFER_STATUS_MAP[st.toLowerCase()];
      if (mapped) dataRows.push([row, mapped]);
    }
    const skuList = dataRows.map((it) => s(val(it[0], ci['SKU'])));
    const storeNo = chooseStore(storeParam, skuList).store_no;
    const ix = buildBarcodeIndex();
    let inserted = 0, updated = 0;
    const unmatched = new Set();
    const ts = nowStr();
    for (const item of dataRows) {
      const row = item[0], st = item[1];
      const sku = s(val(row, ci['SKU']));
      const tsin = s(val(row, ci['TSIN']));
      const tk = keyOf(tsin) || ('SKU:' + keyOf(sku));
      const key = storeNo + '|' + tk;
      const sk = keyOf(sku);
      const erp = resolveErpIdx(ix, storeNo, sku);
      if (erp == null && sku) unmatched.add(sku);
      const exists = !!DB.offers[key];
      const rawDate = val(row, ci['Date offer created']);
      DB.offers[key] = {
        store_no: storeNo, tsin_key: tk, tsin, sku, sku_key: sk, erp_key: erp,
        status: st, title: s(val(row, ci['Product Title'])),
        my_soh: num(val(row, ci['My SoH'])) || 0,
        selling_price: num(val(row, ci['Selling Price'])),
        stock_official: num(val(row, ci['Stock at Takealot Total'])) || 0,
        offer_date: iso(rawDate), offer_date_raw: s(rawDate),
        url: s(val(row, ci['Product Display Page Url'])),
        raw_json: jsonSafeRow(headers, row), updated_at: ts,
      };
      if (exists) updated++; else inserted++;
    }
    const total = inserted + updated;
    logUpload('offers', '上架链接数据', filename, storeNo, total, inserted, updated, 0, unmatched.size, '');
    queueSave();
    return { total, inserted, updated, skipped: 0, unmatched: unmatched.size, unmatched_skus: Array.from(unmatched).sort().slice(0, 30), store_no: storeNo };
  }

  function importReturns(buf, filename, storeParam) {
    const wb = readWorkbook(buf);
    const fr = findSheetRows(wb, ['RRN'], 'Returns', 10);
    const headers = fr.headers, rows = fr.rows;
    const ci = {};
    ['Return Date', 'RRN', 'Order ID', 'Product Title', 'SKU', 'TSIN', 'Return Reason', 'Qty']
      .forEach((n) => { ci[n] = colOf(headers, n); });
    const dataRows = rows.filter((r) => s(val(r, ci['RRN'])));
    const skipped = rows.length - dataRows.length;
    const skuList = dataRows.map((r) => s(val(r, ci['SKU'])));
    const storeNo = chooseStore(storeParam, skuList).store_no;
    const ix = buildBarcodeIndex();
    let inserted = 0, updated = 0;
    const unmatched = new Set();
    const ts = nowStr();
    for (const row of dataRows) {
      const rrn = s(val(row, ci['RRN']));
      const sku = s(val(row, ci['SKU']));
      const erp = resolveErpIdx(ix, storeNo, sku);
      if (erp == null && sku) unmatched.add(sku);
      const exists = !!DB.returns[rrn];
      DB.returns[rrn] = {
        rrn, store_no: storeNo, return_date: iso(val(row, ci['Return Date'])),
        order_id: s(val(row, ci['Order ID'])), sku, sku_key: keyOf(sku), erp_key: erp,
        tsin: s(val(row, ci['TSIN'])), return_reason: s(val(row, ci['Return Reason'])),
        qty: num(val(row, ci['Qty'])) || 0, product_title: s(val(row, ci['Product Title'])),
        raw_json: jsonSafeRow(headers, row), updated_at: ts,
      };
      if (exists) updated++; else inserted++;
    }
    const total = inserted + updated;
    logUpload('returns', '退货数据', filename, storeNo, total, inserted, updated, skipped, unmatched.size, '');
    queueSave();
    return { total, inserted, updated, skipped, unmatched: unmatched.size, unmatched_skus: Array.from(unmatched).sort().slice(0, 30), store_no: storeNo };
  }

  /* ==================== 计算（calc.py 移植） ==================== */
  function cargoRates() {
    const saved = DB.settings.cargo_rates || {};
    const out = {};
    CARGO_TYPES.forEach((c) => {
      const v = saved[c.name];
      out[c.name] = (typeof v === 'number' && v > 0) ? v : Number(c.default_rate);
    });
    return out;
  }
  function feesConfig() {
    const g = (k) => {
      const v = DB.settings[k];
      if (v === undefined || v === null || v === '') return Number(DEFAULT_SETTINGS[k]);
      return Number(v);
    };
    const f = {
      delivery_fee_r: g('delivery_fee_r'),
      ad_rate: g('ad_rate'),
      loss_rate: g('loss_rate'),
      platform_rate: g('platform_rate'),
      cargo_type: DB.settings.cargo_type || DEFAULT_SETTINGS.cargo_type,
    };
    if (!CARGO_TYPES.some((c) => c.name === f.cargo_type)) f.cargo_type = DEFAULT_SETTINGS.cargo_type;
    f.ad_rate_effective = f.ad_rate * VAT_RATE;
    return f;
  }
  function metricThresholds() {
    const saved = DB.settings.metric_thresholds || {};
    const out = {};
    Object.keys(METRIC_RULES).forEach((k) => {
      const rule = METRIC_RULES[k];
      let cuts = (rule.cuts || []).slice();
      const got = saved[k];
      if (Array.isArray(got) && got.length === 3) {
        const nums = got.map(Number);
        if (nums.every((x) => isFinite(x))) cuts = nums;
      }
      out[k] = { label: rule.label, desc: rule.desc, cuts };
    });
    return out;
  }
  function deliveryFee(volumeCm3, weightKg, cargoType) {
    if (volumeCm3 == null || weightKg == null || volumeCm3 <= 0 || weightKg <= 0) return null;
    let volName;
    if (volumeCm3 <= 35000) volName = 'Standard';
    else if (volumeCm3 <= 130000) volName = 'Large';
    else if (volumeCm3 <= 200000) volName = 'Oversize';
    else if (volumeCm3 <= 545000) volName = 'Bulky';
    else volName = 'Extra Bulky';
    let wi;
    if (weightKg <= 7) wi = 0;
    else if (weightKg <= 25) wi = 1;
    else if (weightKg <= 40) wi = 2;
    else wi = 3;
    const stdCat = CARGO_TO_STD_CATEGORY[cargoType || '普货类'] || '其他所有类目';
    let row = null;
    for (const t of DELIVERY_TIERS) {
      if (t.volume === volName) {
        if (volName === 'Standard') {
          if (t.category === stdCat) { row = t; break; }
        } else { row = t; break; }
      }
    }
    if (!row) row = DELIVERY_TIERS[3];
    const excl = Number(row.prices[wi]);
    return {
      excl, incl: roundTo(excl * VAT_RATE, 2), volume_tier: volName,
      std_category: stdCat, weight_tier: WEIGHT_TIERS[wi].label,
    };
  }
  function loadMaps() {
    const products = DB.products, purchase = DB.purchase, codes = DB.codes;
    const barcodes = {};
    Object.keys(DB.barcodes).forEach((bk) => {
      const b = DB.barcodes[bk];
      if (!barcodes[b.erp_key]) barcodes[b.erp_key] = {};
      barcodes[b.erp_key][b.store_no] = b.barcode;
    });
    const latestOffer = {};
    const ix = buildBarcodeIndex();
    Object.keys(DB.offers).forEach((ok) => {
      const o = DB.offers[ok];
      const ek = effectiveErp(o, ix);
      if (ek == null || o.selling_price == null) return;
      const score = (o.offer_date || '') + '\u0001' + (o.updated_at || '');
      const cur = latestOffer[ek];
      if (!cur || score >= cur.score) latestOffer[ek] = { score, price: Number(o.selling_price) };
    });
    return { products, purchase, codes, barcodes, latestOffer };
  }
  function cargoLabel(cargoType) {
    return cargoType && cargoType.slice(-1) === '类' ? cargoType.slice(0, -1) : cargoType;
  }
  function computeBase(erpKey, maps, rate, fees, crates) {
    const p = maps.products[erpKey] || {};
    const pu = maps.purchase[erpKey] || {};
    const cd = maps.codes[erpKey] || {};
    const erp = p.erp_sku || cd.erp_sku || pu.erp_sku || erpKey;
    const name = p.name || cd.name || pu.name || '';
    const length = p.length == null ? null : p.length;
    const width = p.width == null ? null : p.width;
    const height = p.height == null ? null : p.height;
    const weight = p.weight == null ? null : p.weight;
    let cbm = null, volumeCm3 = null;
    if (length != null && width != null && height != null) {
      volumeCm3 = Number(length) * Number(width) * Number(height);
      cbm = volumeCm3 / 1000000;
    }
    const cargoType = (p.cargo_type && p.cargo_type in crates) ? p.cargo_type : fees.cargo_type;
    const cargoRate = crates[cargoType];
    const rateStr = Number.isInteger(Number(cargoRate)) ? String(Number(cargoRate)) : String(cargoRate);
    const logistics = cargoLabel(cargoType) + ' ' + rateStr;

    const buyCny = pu.buy_price == null ? null : pu.buy_price;
    const domestic = pu.domestic_freight == null ? null : pu.domestic_freight;
    const tailCny = pu.tail_freight || 0;
    const headTable = pu.head_freight == null ? null : pu.head_freight;
    let headCny, headSource;
    if (headTable != null) { headCny = Number(headTable); headSource = 'table'; }
    else if (volumeCm3 != null) { headCny = cbm * cargoRate; headSource = 'volume'; }
    else { headCny = null; headSource = null; }

    const headR = (headCny != null && rate) ? roundTo(headCny * rate, 2) : null;
    const costR = buyCny != null ? roundTo(Number(buyCny) * rate, 2) : null;
    const tailR = roundTo(Number(tailCny) * rate + fees.delivery_fee_r, 2);
    const dfee = deliveryFee(volumeCm3, weight, cargoType);

    const minPrice = p.min_price == null ? null : p.min_price;
    const offerPrice = maps.latestOffer[erpKey] ? maps.latestOffer[erpKey].price : null;
    let price, priceSource;
    if (minPrice != null) { price = Number(minPrice); priceSource = 'min'; }
    else if (offerPrice != null) { price = Number(offerPrice); priceSource = 'offer'; }
    else { price = null; priceSource = null; }

    let profitR = null, profitCny = null, margin = null;
    if (price != null && price > 0 && buyCny != null && headR != null && dfee != null && rate) {
      const platform = fees.platform_rate / 100;
      const ad = fees.ad_rate_effective / 100;
      const loss = fees.loss_rate / 100;
      const raw = price * (1 - platform - ad - loss) - headR - tailR - dfee.incl - costR;
      profitR = roundTo(raw, 2);
      profitCny = roundTo(profitR / rate, 2);
      margin = roundTo(profitR / price, 6);
    }
    return {
      erp, erp_key: erpKey, name, name_en: p.name_en || '',
      image: cd.image_file || null,
      barcodes: Object.keys(maps.barcodes[erpKey] || {}).map(Number).sort((a, b) => a - b).map((k) => ({
        store_no: k, store: storeNameOf(k), barcode: maps.barcodes[erpKey][k],
      })),
      length, width, height, weight,
      cbm: cbm != null ? roundTo(cbm, 4) : null,
      volume_cm3: volumeCm3 != null ? roundTo(volumeCm3, 1) : null,
      price_r: price, min_price_r: minPrice != null ? Number(minPrice) : null,
      offer_price_r: offerPrice, price_source: priceSource,
      buy_cny: buyCny != null ? Number(buyCny) : null, cost_r: costR,
      domestic_freight_cny: domestic != null ? Number(domestic) : null,
      head_cny: headCny != null ? roundTo(headCny, 4) : null,
      head_r: headR, head_source: headSource,
      tail_cny: Number(tailCny), tail_r: tailR,
      delivery_r: dfee ? dfee.incl : null, delivery_excl: dfee ? dfee.excl : null,
      delivery_volume_tier: dfee ? dfee.volume_tier : null,
      delivery_weight_tier: dfee ? dfee.weight_tier : null,
      platform_rate: fees.platform_rate, ad_rate: roundTo(fees.ad_rate_effective, 4),
      ad_rate_input: fees.ad_rate, loss_rate: fees.loss_rate,
      profit_r: profitR, profit_cny: profitCny, margin,
      cargo_type: cargoType, cargo_rate: cargoRate, logistics, rate,
      has_cost: buyCny != null, has_price: price != null,
    };
  }

  function buildSummary() {
    const rate = Number(DB.settings.exchange_rate) || 2.6;
    const fees = feesConfig();
    const crates = cargoRates();
    const maps = loadMaps();
    const ix = buildBarcodeIndex();
    const keys = new Set();
    Object.keys(maps.products).forEach((k) => keys.add(k));
    Object.keys(maps.purchase).forEach((k) => keys.add(k));
    Object.keys(maps.codes).forEach((k) => keys.add(k));
    Object.keys(DB.offers).forEach((k) => { const ek = effectiveErp(DB.offers[k], ix); if (ek) keys.add(ek); });
    const listedKeys = new Set();
    const storePrices = {};
    Object.keys(DB.offers).forEach((k) => {
      const o = DB.offers[k];
      const ek = effectiveErp(o, ix);
      const g = offerGroup(o.status);
      if (!ek || (g !== 'buyable' && g !== 'notbuyable')) return;
      listedKeys.add(ek);
      if (!storePrices[ek]) storePrices[ek] = [];
      storePrices[ek].push({
        store_no: o.store_no,
        store: storeNameOf(o.store_no),
        selling_price: o.selling_price != null ? Number(o.selling_price) : null,
      });
    });
    Object.keys(storePrices).forEach((k) => storePrices[k].sort((a, b) => a.store_no - b.store_no));
    return Array.from(keys).sort().map((k) => {
      const row = computeBase(k, maps, rate, fees, crates);
      row.listed = listedKeys.has(k);
      row.store_prices = storePrices[k] || [];
      return row;
    });
  }

  // 低价预警：直接按已上架 offer 与产品信息表最低售价R 比对，覆盖全部店铺（含后补店铺）
  function buildLowPriceAlerts() {
    const maps = loadMaps();
    const ix = buildBarcodeIndex();
    const out = [];
    Object.keys(DB.offers).forEach((k) => {
      const o = DB.offers[k];
      if (!isListedOffer(o.status)) return;
      const ek = effectiveErp(o, ix);
      if (!ek) return;
      const p = maps.products[ek] || {}, cd = maps.codes[ek] || {}, pu = maps.purchase[ek] || {};
      const min = p.min_price == null ? null : Number(p.min_price);
      const sell = o.selling_price == null ? null : Number(o.selling_price);
      if (min == null || sell == null || !isFinite(min) || !isFinite(sell) || sell >= min) return;
      out.push({
        erp: p.erp_sku || cd.erp_sku || pu.erp_sku || ek,
        erp_key: ek,
        name: p.name || cd.name || pu.name || '',
        name_en: p.name_en || '',
        image: cd.image_file || null,
        min_price_r: min,
        store_no: o.store_no,
        store: storeNameOf(o.store_no),
        selling_price: sell,
        diff_r: roundTo(min - sell, 2),
        diff_pct: (min - sell) / min,
        sku: o.sku,
        status: o.status,
      });
    });
    return out.sort((a, b) => (b.diff_r - a.diff_r) || (a.store_no - b.store_no) || String(a.erp).localeCompare(String(b.erp)));
  }

  function buildStore(storeNo) {
    const rate = Number(DB.settings.exchange_rate) || 2.6;
    const fees = feesConfig();
    const crates = cargoRates();
    const maps = loadMaps();
    const ix = buildBarcodeIndex();

    let salesRef = null, retRef = null;
    Object.keys(DB.sales).forEach((k) => {
      const r = DB.sales[k];
      if (r.store_no === storeNo && r.order_date && (!salesRef || r.order_date > salesRef)) salesRef = r.order_date;
    });
    if (!salesRef) {
      Object.keys(DB.sales).forEach((k) => {
        const r = DB.sales[k];
        if (r.order_date && (!salesRef || r.order_date > salesRef)) salesRef = r.order_date;
      });
    }
    Object.keys(DB.returns).forEach((k) => {
      const r = DB.returns[k];
      if (r.store_no === storeNo && r.return_date && (!retRef || r.return_date > retRef)) retRef = r.return_date;
    });
    if (!retRef) {
      Object.keys(DB.returns).forEach((k) => {
        const r = DB.returns[k];
        if (r.return_date && (!retRef || r.return_date > retRef)) retRef = r.return_date;
      });
    }

    const cut30 = salesRef ? minusDaysStr(salesRef, 30) : null;
    const cut6mSales = salesRef ? fmtDate(minusMonths(salesRef, 6)) : null;
    const cut6mRetRaw = retRef ? minusMonths(retRef, 6) : null;
    const cut6mRet = cut6mRetRaw ? fmtDate(cut6mRetRaw).slice(0, 10) : null;

    const salesStats = {}, retStats = {};
    Object.keys(DB.sales).forEach((k) => {
      const r = DB.sales[k];
      if (r.store_no !== storeNo) return;
      const st = salesStats[r.sku_key] || (salesStats[r.sku_key] = { all_qty: 0, q30: 0, q6m: 0 });
      const q = Number(r.qty) || 0;
      st.all_qty += q;
      if (cut30 && r.order_date && r.order_date >= cut30) st.q30 += q;
      if (cut6mSales && r.order_date && r.order_date >= cut6mSales) st.q6m += q;
    });
    Object.keys(DB.returns).forEach((k) => {
      const r = DB.returns[k];
      if (r.store_no !== storeNo) return;
      if (!cut6mRet) return;
      const rd = r.return_date || '';
      if (rd && rd >= cut6mRet) {
        const st = retStats[r.sku_key] || (retStats[r.sku_key] = { r6m: 0, r_sla: 0 });
        const q = Number(r.qty) || 0;
        st.r6m += q;
        const reason = String(r.return_reason || '').trim().toLowerCase();
        if (reason === 'not what i ordered' || reason === 'defective or damaged') st.r_sla += q;
      }
    });

    // 四种 offer_export 状态全部进入统计；列表只展示已上架（Buyable + Not Buyable），已下架（Disabled by Seller / Disabled by Takealot）不进列表
    const offers = Object.keys(DB.offers).map((k) => DB.offers[k])
      .filter((o) => o.store_no === storeNo && offerGroup(o.status) !== 'other')
      .sort((a, b) => {
        const x = String(a.erp_key || ''), y = String(b.erp_key || '');
        if (x !== y) return x < y ? -1 : 1;
        const p = String(a.sku || ''), q = String(b.sku || '');
        return p < q ? -1 : p > q ? 1 : 0;
      });

    const rows = [];
    for (const o of offers) {
      const sk = o.sku_key;
      const erpKey = effectiveErp(o, ix);
      let row;
      if (erpKey) {
        row = computeBase(erpKey, maps, rate, fees, crates);
      } else {
        row = {
          erp: '未匹配', erp_key: null, name: o.title || o.sku, name_en: '', image: null,
          barcodes: [], length: null, width: null, height: null, weight: null, cbm: null,
          volume_cm3: null, price_r: null, min_price_r: null, offer_price_r: o.selling_price,
          price_source: null, buy_cny: null, cost_r: null, domestic_freight_cny: null,
          head_cny: null, head_r: null, head_source: null, tail_cny: 0,
          tail_r: fees.delivery_fee_r, delivery_r: null, delivery_excl: null,
          delivery_volume_tier: null, delivery_weight_tier: null,
          platform_rate: fees.platform_rate, ad_rate: roundTo(fees.ad_rate_effective, 4),
          ad_rate_input: fees.ad_rate, loss_rate: fees.loss_rate,
          profit_r: null, profit_cny: null, margin: null,
          cargo_type: fees.cargo_type, cargo_rate: crates[fees.cargo_type],
          logistics: cargoLabel(fees.cargo_type) + ' ' + (Number.isInteger(Number(crates[fees.cargo_type])) ? String(Number(crates[fees.cargo_type])) : String(crates[fees.cargo_type])),
          rate, has_cost: false, has_price: false,
        };
      }
      const st = salesStats[sk] || { all_qty: 0, q30: 0, q6m: 0 };
      const rt = retStats[sk] || { r6m: 0, r_sla: 0 };
      const qAll = Number(st.all_qty) || 0;
      const q30 = Number(st.q30) || 0;
      const q6m = Number(st.q6m) || 0;
      const r6m = Number(rt.r6m) || 0;
      const rSla = Number(rt.r_sla) || 0;
      const slaRate = q6m > 0 ? roundTo(rSla / q6m, 6) : null;
      const ret6mRate = q6m > 0 ? roundTo(r6m / q6m, 6) : null;
      const official = Number(o.stock_official) || 0;
      const mySoh = Number(o.my_soh) || 0;
      const grp = offerGroup(o.status);
      const invStatus = (official === 0 && mySoh > 0) ? '预售中' : '官方寄售';
      Object.assign(row, {
        sku: o.sku, tsin: o.tsin, offer_status: o.status,
        listed: grp === 'buyable' || grp === 'notbuyable',
        inv_status: invStatus,
        selling_price: o.selling_price != null ? Number(o.selling_price) : null,
        my_soh: mySoh, stock_official: official,
        stock_status: grp === 'notbuyable' ? '不可售' : invStatus,
        offer_date: o.offer_date, offer_url: o.url, offer_title: o.title,
        cumulative_qty: qAll, last30_qty: q30, returns_6m_qty: r6m, sla_returns_qty: rSla,
        sla_rate: slaRate, returns_6m_rate: ret6mRate, sales_6m_qty: q6m,
      });
      rows.push(row);
    }
    return {
      store_no: storeNo, store: storeNameOf(storeNo), rows,
      sales_ref: salesRef, returns_ref: retRef, cut30, cut6m_sales: cut6mSales, cut6m_ret: cut6mRet,
    };
  }

  function storeList() {
    return storeConfigs().map((cfg) => {
      const n = cfg.no;
      let buyable = 0, listed = 0, total = 0;
      Object.keys(DB.offers).forEach((k) => {
        const o = DB.offers[k];
        if (o.store_no !== n) return;
        total++;
        const g = offerGroup(o.status);
        if (g === 'buyable') buyable++;
        if (g === 'buyable' || g === 'notbuyable') listed++;
      });
      const bcSet = new Set();
      Object.keys(DB.barcodes).forEach((k) => { const b = DB.barcodes[k]; if (b.store_no === n) bcSet.add(b.barcode_key); });
      let salesRows = 0;
      Object.keys(DB.sales).forEach((k) => { if (DB.sales[k].store_no === n) salesRows++; });
      return {
        store_no: n, store: cfg.name, operator: cfg.operator, department: cfg.department,
        buyable, listed, offers: total, barcodes: bcSet.size, sales_rows: salesRows,
      };
    });
  }

  function rateInfo() {
    return {
      exchange_rate: DB.settings.exchange_rate,
      rate_business_time: DB.settings.rate_business_time || '',
      rate_fetch_date: DB.settings.rate_fetch_date || '',
      rate_updated_at: DB.settings.rate_updated_at || '',
      rate_source: DB.settings.rate_source || '',
      rate_error: DB.settings.rate_error || '',
    };
  }
  function overviewMeta() {
    let salesLatest = null, lastUpload = null, buyable = 0, listed = 0;
    Object.keys(DB.sales).forEach((k) => { const d = DB.sales[k].order_date; if (d && (!salesLatest || d > salesLatest)) salesLatest = d; });
    DB.uploads.forEach((u) => { if (u.created_at && (!lastUpload || u.created_at > lastUpload)) lastUpload = u.created_at; });
    const storeSet = new Set();
    Object.keys(DB.offers).forEach((k) => {
      const o = DB.offers[k];
      const g = offerGroup(o.status);
      if (g === 'buyable') buyable++;
      if (g === 'buyable' || g === 'notbuyable') { listed++; storeSet.add(o.store_no); }
    });
    return {
      rate: rateInfo(), fees: feesConfig(), sales_latest: salesLatest, last_upload: lastUpload,
      buyable_offers: buyable, listed_offers: listed, stores_active: storeSet.size,
      cargo_rates: cargoRates(), thresholds: metricThresholds(),
    };
  }

  /* ==================== 汇率（央行中间价） ==================== */
  function fetchTimeout(url, ms) {
    const ctl = new AbortController();
    const timer = setTimeout(() => { try { ctl.abort(); } catch (e) { /* ignore */ } }, ms);
    return window.__tklopsOrigFetch(url, { signal: ctl.signal, cache: 'no-store' }).finally(() => clearTimeout(timer));
  }
  function parseCcpr(text) {
    const d = JSON.parse(text);
    const data = d.data || {};
    const recs = d.records || [];
    for (const r of recs) {
      const en = String(r.vrtEName || '').toUpperCase().replace(/\s+/g, '');
      const cn = String(r.vrtName || '');
      if (en === 'CNY/ZAR' || (cn.indexOf('人民币') >= 0 && cn.indexOf('南非兰特') >= 0 && en.indexOf('CNY') >= 0)) {
        const price = Number(r.price);
        if (!isFinite(price)) throw new Error('汇率数据格式异常');
        let biz = String(data.lastDate || '').trim();
        const m = /^(\d{4}-\d{2}-\d{2})\s+(\d{1,2}):(\d{2})/.exec(biz);
        if (m) biz = m[1] + ' ' + pad2(+m[2]) + ':' + m[3];
        return [price, biz];
      }
    }
    throw new Error('未在央行中间价数据中找到 人民币/南非兰特 报价');
  }
  async function fetchRateFromNet() {
    const url = 'https://www.chinamoney.com.cn/r/cms/www/chinamoney/data/fx/ccpr.json';
    const srcs = [
      url,
      'https://api.allorigins.win/raw?url=' + encodeURIComponent(url),
    ];
    let lastErr = null;
    for (const u of srcs) {
      try {
        const r = await fetchTimeout(u, 9000);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const text = await r.text();
        const got = parseCcpr(text);
        return { price: got[0], biz: got[1], source: 'pboc' };
      } catch (e) { lastErr = e; }
    }
    // 央行官网接口不支持浏览器跨域（CORS），被拦截时用公开汇率接口兜底（非央行中间价）
    try {
      const r = await fetchTimeout('https://open.er-api.com/v6/latest/CNY', 9000);
      const d = await r.json();
      const zar = d && d.rates && Number(d.rates.ZAR);
      if (!isFinite(zar) || zar <= 0) throw new Error('汇率数据格式异常');
      let biz = '';
      if (d.time_last_update_utc) {
        const t = new Date(d.time_last_update_utc);
        if (!isNaN(t.getTime())) {
          const b = new Date(t.getTime() + TZ_OFFSET);
          biz = b.getUTCFullYear() + '-' + pad2(b.getUTCMonth() + 1) + '-' + pad2(b.getUTCDate()) + ' ' + pad2(b.getUTCHours()) + ':' + pad2(b.getUTCMinutes());
        }
      }
      return { price: zar, biz: biz || todayStr(), source: 'third' };
    } catch (e) { lastErr = e; }
    throw new Error('汇率更新失败：' + ((lastErr && lastErr.message) || lastErr || '网络不可用'));
  }
  function applyRate(price, biz, source) {
    DB.settings.exchange_rate = roundTo(price, 4);
    DB.settings.rate_business_time = biz || '';
    DB.settings.rate_fetch_date = todayStr();
    DB.settings.rate_late_retry_date = todayStr();
    DB.settings.rate_updated_at = nowStr();
    DB.settings.rate_source = source === 'third'
      ? '第三方汇率兜底（open.er-api.com）· 非央行中间价，仅供参考'
      : '中国外汇交易中心 · 人民币汇率中间价（中国人民银行授权公布）';
    DB.settings.rate_error = '';
  }
  function shouldRefreshRate() {
    const today = todayStr();
    if (DB.settings.rate_fetch_date !== today) return true;
    const zn = new Date(Date.now() + TZ_OFFSET);
    const h = zn.getUTCHours(), m = zn.getUTCMinutes();
    if (h > 9 || (h === 9 && m >= 25)) {
      const bizDate = String(DB.settings.rate_business_time || '').slice(0, 10);
      if (bizDate !== today && DB.settings.rate_late_retry_date !== today) return true;
    }
    return false;
  }
  async function autoRefreshRate() {
    if (!DB || !shouldRefreshRate()) return;
    const before = Number(DB.settings.exchange_rate);
    try {
      const res = await fetchRateFromNet();
      applyRate(res.price, res.biz, res.source);
      await flushSave();
      if (Math.abs(before - Number(res.price)) > 1e-9) {
        setTimeout(() => { try { location.reload(); } catch (e) { /* ignore */ } }, 500);
      }
    } catch (e) {
      DB.settings.rate_error = nowStr() + ' 更新失败：' + ((e && e.message) || e);
      queueSave();
    }
  }

  /* ==================== 天气（Open-Meteo） ==================== */
  function fetchCityWeather(c) {
    const qs = 'latitude=' + c.lat + '&longitude=' + c.lon +
      '&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code' +
      '&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=Africa%2FJohannesburg&forecast_days=1';
    return fetchTimeout('https://api.open-meteo.com/v1/forecast?' + qs, 10000).then((r) => r.json()).then((d) => {
      const cur = d.current || {}, daily = d.daily || {};
      const code = Math.trunc(Number(cur.weather_code) || 0);
      const wmo = WMO[String(code)] || ['多云', '⛅'];
      const highs = daily.temperature_2m_max || [null];
      const lows = daily.temperature_2m_min || [null];
      return {
        key: c.key, name: c.name, en: c.en,
        temp: cur.temperature_2m, feels: cur.apparent_temperature, humidity: cur.relative_humidity_2m,
        code, text: wmo[0], icon: wmo[1], high: highs[0], low: lows[0], obs_time: cur.time || '',
      };
    });
  }
  async function getWeather(force) {
    const cached = DB.settings.weather_cache;
    if (cached && cached.cities && Object.keys(cached.cities).length && !force) {
      const t = parseStrDate(cached.updated_at);
      const age = t ? (Date.now() - t.getTime()) / 1000 : 1e9;
      if (age >= 0 && age < 900) { cached.stale = false; cached.ok = true; return cached; }
    }
    const cities = {}, errs = [];
    for (const c of CITIES) {
      try { cities[c.key] = await fetchCityWeather(c); }
      catch (e) { errs.push(c.name + ': ' + ((e && e.message) || e)); }
    }
    if (!Object.keys(cities).length) {
      if (cached && cached.cities && Object.keys(cached.cities).length) {
        cached.stale = true; cached.ok = true; cached.error = '更新失败，展示上次缓存：' + errs.join('；');
        return cached;
      }
      return { updated_at: '', ok: false, stale: true, error: errs.join('；') || '天气数据获取失败', cities: {}, source: 'Open-Meteo' };
    }
    const payload = { updated_at: nowStr(), ok: true, error: errs.join('；'), cities, source: 'Open-Meteo' };
    DB.settings.weather_cache = payload;
    DB.settings.weather_error = errs.join('；');
    queueSave();
    return payload;
  }

  /* ==================== 南非公共假日 / 约堡时间 ==================== */
  function calendarPayload() {
    const now = new Date(Date.now() + 2 * 3600 * 1000);
    const today = now.toISOString().slice(0, 10);
    const start = new Date(now.getTime() - 86400000).toISOString().slice(0, 10);
    return {
      today, now: now.toISOString().slice(0, 19).replace('T', ' '),
      tz: 'Africa/Johannesburg',
      holidays: HOLIDAYS.filter((h) => h.date >= start),
    };
  }

  /* ==================== 模板下载 ==================== */
  function downloadTemplate(kind) {
    const heads = templateHeaders(kind);
    if (!heads) return;
    const label = TEMPLATE_LABELS[kind] || kind;
    const wb = window.XLSX.utils.book_new();
    const ws = window.XLSX.utils.aoa_to_sheet([heads]);
    window.XLSX.utils.book_append_sheet(wb, ws, label);
    window.XLSX.writeFile(wb, label + '_模板.xlsx');
  }
  document.addEventListener('click', function (e) {
    const t = e.target;
    const a = t && t.closest ? t.closest('a[href^="/api/template/"]') : null;
    if (!a) return;
    e.preventDefault();
    e.stopPropagation();
    downloadTemplate(a.getAttribute('href').split('/').pop());
  }, true);

  /* ==================== 图床（dataURL） ==================== */
  window.TKLOPS_IMG = function (fname) {
    if (!fname) return './img/placeholder.svg';
    const d = (DB && DB.images) ? DB.images[fname] : null;
    return d || './img/placeholder.svg';
  };

  /* ==================== 备份 / 恢复 ==================== */
  function flash(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.className = 'toast show';
    setTimeout(() => { el.className = 'toast'; }, 2600);
  }
  function exportBackup() {
    const data = {
      app: 'TKL运营中台', version: 1, exported_at: nowStr(), data: {},
    };
    Object.keys(DB).forEach((k) => { if (k !== 'images') data.data[k] = DB[k]; });
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'TKL运营中台_备份_' + todayStr() + '.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 300);
    flash('已导出备份：' + Object.keys(DB.products).length + ' 个产品 / ' + Object.keys(DB.sales).length + ' 条销售');
  }
  async function importBackup(obj) {
    const d = obj && (obj.data || obj);
    if (!d || typeof d !== 'object') throw new Error('备份文件格式不正确');
    if (!d.products && !d.sales && !d.offers && !d.returns) throw new Error('备份文件里没有可用数据');
    const base = emptyDB();
    ['products', 'purchase', 'codes', 'barcodes', 'offers', 'sales', 'returns', 'uploads', 'seq'].forEach((k) => {
      if (d[k] !== undefined && d[k] !== null) base[k] = d[k];
    });
    base.settings = Object.assign({}, base.settings, d.settings || {});
    base.images = DB.images || {};
    DB = base;
    await flushSave();
  }
  /* ==================== 每日自动备份（03:00 / 保留 30 天 / IndexedDB） ==================== */
  const BACKUP_PREFIX = 'backup:';
  const BACKUP_DAYS = 30;
  const BACKUP_KEYS = ['products', 'purchase', 'codes', 'barcodes', 'offers', 'sales', 'returns', 'uploads', 'seq'];

  function backupSnapshot() {
    const d = {};
    BACKUP_KEYS.forEach((k) => { d[k] = DB[k]; });
    d.settings = DB.settings;
    return d;
  }
  function backupCounts(d) {
    const cnt = (o) => o ? (Array.isArray(o) ? o.length : Object.keys(o).length) : 0;
    return {
      products: cnt(d.products), sales: cnt(d.sales), offers: cnt(d.offers),
      returns: cnt(d.returns), uploads: cnt(d.uploads), barcodes: cnt(d.barcodes),
    };
  }
  function backupHasData() {
    return Object.keys(DB.products || {}).length > 0 || Object.keys(DB.sales || {}).length > 0
      || Object.keys(DB.offers || {}).length > 0 || Object.keys(DB.returns || {}).length > 0
      || (DB.uploads || []).length > 0;
  }
  function backupDateDiff(from, to) {
    const pa = String(from).split('-').map(Number), pb = String(to).split('-').map(Number);
    return Math.round((Date.UTC(pb[0], pb[1] - 1, pb[2]) - Date.UTC(pa[0], pa[1] - 1, pa[2])) / 86400000);
  }
  async function backupRawList() {
    const keys = (await idbKeys()).filter((k) => typeof k === 'string' && k.indexOf(BACKUP_PREFIX) === 0);
    const out = [];
    for (const k of keys) {
      try {
        const raw = await idbGet(k);
        const obj = raw ? JSON.parse(raw) : null;
        if (obj && obj.data && obj.date) out.push(obj);
      } catch (e) { /* 跳过损坏的备份 */ }
    }
    out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    return out;
  }
  async function backupPrune() {
    const today = todayStr();
    const list = await backupRawList();
    const keep = [];
    for (const b of list) {
      if (backupDateDiff(b.date, today) >= BACKUP_DAYS) { await idbDel(BACKUP_PREFIX + b.date); continue; }
      keep.push(b);
    }
    for (const b of keep.slice(BACKUP_DAYS)) await idbDel(BACKUP_PREFIX + b.date);
  }
  function backupNotify() {
    try { document.dispatchEvent(new CustomEvent('tklops:backup-change')); } catch (e) { /* ignore */ }
  }
  async function backupCreate(reason) {
    await ensureDB();
    const date = todayStr();
    const data = backupSnapshot();
    const rec = { date, created_at: nowStr(), reason: reason || 'manual', counts: backupCounts(data), size: 0, data };
    let val = JSON.stringify(rec);
    rec.size = (typeof Blob !== 'undefined') ? new Blob([val]).size : val.length;
    val = JSON.stringify(rec);
    await idbSet(BACKUP_PREFIX + date, val);
    await backupPrune();
    backupNotify();
    return { date, created_at: rec.created_at, reason: rec.reason, size: rec.size, counts: rec.counts };
  }
  async function backupList() {
    await ensureDB();
    const list = await backupRawList();
    return list.map((b) => ({ date: b.date, created_at: b.created_at, reason: b.reason || 'auto', size: b.size || 0, counts: b.counts || backupCounts(b.data) }));
  }
  async function backupRaw(date) {
    const raw = await idbGet(BACKUP_PREFIX + date);
    if (!raw) throw new Error('备份不存在或已被清理');
    return JSON.parse(raw);
  }
  async function backupRestore(date) {
    await ensureDB();
    const obj = await backupRaw(date);
    if (!obj || !obj.data) throw new Error('备份数据不完整');
    await importBackup({ data: obj.data });
    return true;
  }
  async function backupRemove(date) {
    await idbDel(BACKUP_PREFIX + date);
    backupNotify();
    return true;
  }
  async function backupDownload(date) {
    const obj = await backupRaw(date);
    const payload = { app: '跨境工作台', version: 1, exported_at: obj.created_at, backup_date: obj.date, data: obj.data };
    const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '跨境工作台_备份_' + obj.date + '.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 300);
    return true;
  }
  async function backupAutoCheck() {
    await ensureDB();
    if (!backupHasData()) return null;
    const now = new Date();
    if (now.getHours() < 3) return null;
    const date = todayStr();
    const exist = await idbGet(BACKUP_PREFIX + date);
    if (exist) return null;
    return backupCreate('auto');
  }

  window.TKLOPS_BACKUP = {
    list: backupList,
    create: (reason) => backupCreate(reason || 'manual'),
    restore: backupRestore,
    remove: backupRemove,
    download: backupDownload,
    autoCheck: backupAutoCheck,
    exportCurrent: exportBackup,
    importObj: importBackup,
  };

  // 侧栏不再放备份入口（备份已移入配置页「数据备份」标签）
  function injectBackupUI() { /* no-op */ }
  function initManualRate() {
    const btn = document.getElementById('btnManualRate');
    if (!btn || btn.__bound) return;
    btn.__bound = true;
    btn.addEventListener('click', () => {
      const cur = Number(DB && DB.settings.exchange_rate) || 2.6;
      const v = window.prompt('手动填写汇率：1 CNY = ? ZAR（人民币/南非兰特中间价）', String(cur));
      if (v == null) return;
      const n = parseFloat(String(v).trim());
      if (!isFinite(n) || n <= 0 || n > 100) { window.alert('请输入有效的汇率数字（0 < 汇率 ≤ 100）'); return; }
      DB.settings.exchange_rate = roundTo(n, 4);
      DB.settings.rate_business_time = todayStr();
      DB.settings.rate_fetch_date = todayStr();
      DB.settings.rate_late_retry_date = todayStr();
      DB.settings.rate_updated_at = nowStr();
      DB.settings.rate_source = '手动填写';
      DB.settings.rate_error = '';
      flushSave().then(() => { try { location.reload(); } catch (e) { /* ignore */ } });
    });
  }
  document.addEventListener('DOMContentLoaded', () => {
    setTimeout(injectBackupUI, 400);
    setTimeout(initManualRate, 700);
    setInterval(() => { backupAutoCheck().catch(() => {}); }, 5 * 60 * 1000);
  });

  /* ==================== API 路由 ==================== */
  function jsonResp(payload, status) {
    return new Response(JSON.stringify(payload), {
      status: status || 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }
  const ok = (data) => jsonResp(Object.assign({ ok: true }, data || {}));
  const fail = (msg, code) => jsonResp({ ok: false, error: msg }, code || 400);

  function settingsPayload() {
    const cargo = cargoRates();
    const types = CARGO_TYPES.map((c) => ({
      name: c.name, tag: c.tag, base_rate: c.base_rate, default_rate: c.default_rate,
      rate: cargo[c.name], subs: c.subs,
    }));
    const tiers = DELIVERY_TIERS.map((t) => ({
      volume: t.volume, volume_range: t.volume_range, category: t.category,
      excl: t.prices, incl: t.prices.map((p) => roundTo(p * VAT_RATE, 2)),
    }));
    return {
      rate: rateInfo(), fees: feesConfig(), stores: storeConfigs(),
      cargo_types: types, delivery_tiers: tiers,
      weight_tiers: WEIGHT_TIERS, cargo_to_std: CARGO_TO_STD_CATEGORY, vat: VAT_RATE,
      defaults: DEFAULT_SETTINGS, metric_thresholds: metricThresholds(), metric_rules: METRIC_RULES,
      server_date: todayStr(),
    };
  }

  function uploadsPayload() {
    const today = todayStr();
    const rows = DB.uploads.slice().sort((a, b) => (b.id || 0) - (a.id || 0)).slice(0, 40);
    const daily = {}, todayCounts = {};
    ['sales', 'offers', 'returns'].forEach((kind) => {
      const list = DB.uploads.filter((u) => u.kind === kind); // 新 → 旧
      daily[kind] = list.length ? list[0] : null;
      todayCounts[kind] = list.filter((u) => String(u.created_at || '').slice(0, 10) === today).length;
    });
    return { uploads: rows, daily, today_counts: todayCounts, today };
  }

  const DAILY_META = {
    sales: { ext: ['.csv'], label: '销售数据' },
    offers: { ext: ['.xlsx', '.xlsm'], label: '上架链接数据' },
    returns: { ext: ['.xlsx', '.xlsm'], label: '退货数据' },
  };
  const MASTER_META = {
    product: { label: '产品信息表' },
    purchase: { label: '采购运费明细表' },
    mapping: { label: '店铺编码对照表' },
  };

  async function handleUpload(scope, kind, init) {
    const fd = init && init.body;
    const file = fd && fd.get ? fd.get('file') : null;
    if (!file) return fail('没有选择文件');
    const name = file.name || '';
    const ext = ((name.match(/\.[^.]+$/) || [''])[0] || '').toLowerCase();
    const buf = await file.arrayBuffer();
    const label = scope === 'daily' ? (DAILY_META[kind] || {}).label : (MASTER_META[kind] || {}).label;
    if (!label) return fail('上传类型无效');
    if (scope === 'daily') {
      const conf = DAILY_META[kind];
      if (conf.ext.indexOf(ext) < 0) throw new Error('文件格式不支持（' + (ext || '无扩展名') + '），请上传 ' + conf.ext.join(' / '));
      const storeParam = (fd.get('store') || 'auto');
      let res;
      if (kind === 'sales') res = importSales(buf, name, storeParam);
      else if (kind === 'offers') res = importOffers(buf, name, storeParam);
      else res = importReturns(buf, name, storeParam);
      return ok({
        result: res, kind, label, store_name: storeNameOf(res.store_no), uploaded_at: nowStr(),
      });
    }
    if (['.xlsx', '.xlsm'].indexOf(ext) < 0) throw new Error('文件格式不支持（' + (ext || '无扩展名') + '），请上传 .xlsx / .xlsm');
    let res;
    if (kind === 'product') res = importProductInfo(buf, name);
    else if (kind === 'purchase') res = importPurchase(buf, name);
    else res = importMapping(buf, name);
    return ok({ result: res, kind, label, uploaded_at: nowStr() });
  }

  async function handleApi(rest, method, init) {
    await ensureDB();
    const seg = rest.split('/');
    const body = () => {
      try { return JSON.parse((init && init.body) || '{}') || {}; } catch (e) { return {}; }
    };
    try {
      if (method === 'GET') {
        if (rest === 'overview') {
          return ok({
            rows: buildSummary(), low_alerts: buildLowPriceAlerts(), meta: overviewMeta(), stores: storeList(),
            server_date: todayStr(), server_time: nowStr(),
          });
        }
        if (rest === 'hud') {
          return ok({ weather: await getWeather(false), calendar: calendarPayload() });
        }
        if (rest === 'settings') return ok(settingsPayload());
        if (rest === 'uploads') return ok(uploadsPayload());
        if (seg[0] === 'store') {
          const no = Number(seg[1]);
          if (storeNos().indexOf(no) < 0) return fail('店铺不存在');
          const data = buildStore(no);
          data.meta = overviewMeta();
          return ok(data);
        }
        if (seg[0] === 'template') {
          if (!TEMPLATE_HEADERS[seg[1]]) return fail('模板类型无效');
          downloadTemplate(seg[1]);
          return ok({ downloaded: seg[1] });
        }
        return fail('接口不存在：' + rest, 404);
      }

      if (method === 'POST') {
        if (rest === 'rate/refresh') {
          try {
            const res = await fetchRateFromNet();
            applyRate(res.price, res.biz, res.source);
            await flushSave();
            return ok({
              rate: rateInfo(),
              fetched: { exchange_rate: DB.settings.exchange_rate, rate_business_time: DB.settings.rate_business_time, rate_updated_at: DB.settings.rate_updated_at, rate_fetch_date: DB.settings.rate_fetch_date, source: DB.settings.rate_source },
            });
          } catch (e) {
            DB.settings.rate_error = nowStr() + ' 更新失败：' + ((e && e.message) || e);
            queueSave();
            return fail((e && e.message) || '汇率更新失败', 502);
          }
        }
        if (rest === 'settings/fees') {
          const b = body();
          const delivery = Number(b.delivery_fee_r), ad = Number(b.ad_rate), loss = Number(b.loss_rate), platform = Number(b.platform_rate);
          if (![delivery, ad, loss, platform].every((x) => isFinite(x))) return fail('请填写有效的数字');
          if (delivery < 0 || delivery > 10000) return fail('送仓费应在 0 ~ 10000 R 之间');
          if (!(ad >= 0 && ad <= 100) || !(loss >= 0 && loss <= 100) || !(platform >= 0 && platform <= 100)) return fail('费率应在 0% ~ 100% 之间');
          if (ad + loss + platform >= 100) return fail('广告费率 + 损耗率 + 平台费率 不能达到或超过 100%');
          DB.settings.delivery_fee_r = roundTo(delivery, 4);
          DB.settings.ad_rate = roundTo(ad, 4);
          DB.settings.loss_rate = roundTo(loss, 4);
          DB.settings.platform_rate = roundTo(platform, 4);
          queueSave();
          return ok({ fees: feesConfig() });
        }
        if (rest === 'settings/cargo') {
          const b = body();
          const names = CARGO_TYPES.map((c) => c.name);
          if (names.indexOf(b.cargo_type) < 0) return fail('货物类型无效');
          const ratesIn = b.rates || {};
          const saved = {};
          for (const c of CARGO_TYPES) {
            const raw = (ratesIn[c.name] === undefined) ? c.default_rate : ratesIn[c.name];
            const v = Number(raw);
            if (!isFinite(v)) return fail(c.name + ' 的运费/CBM 不是有效数字');
            if (!(v > 0 && v <= 100000)) return fail(c.name + ' 的运费/CBM 应在 0 ~ 100000 之间');
            saved[c.name] = roundTo(v, 2);
          }
          DB.settings.cargo_rates = saved;
          DB.settings.cargo_type = b.cargo_type;
          queueSave();
          return ok({ cargo_rates: saved, fees: feesConfig() });
        }
        if (rest === 'settings/metrics') {
          const b = body();
          const src = (b.thresholds && typeof b.thresholds === 'object') ? b.thresholds : b;
          const saved = {};
          const cur = metricThresholds();
          for (const key of Object.keys(METRIC_RULES)) {
            const rule = METRIC_RULES[key];
            let got = src[key];
            if (got === undefined || got === null) { saved[key] = cur[key].cuts; continue; }
            if (!Array.isArray(got)) {
              if (typeof got === 'object') got = [got.t1, got.t2, got.t3];
            }
            if (!Array.isArray(got) || got.length !== 3) return fail(rule.label + ' 需要填写 3 个阈值');
            const cuts = got.map((x) => roundTo(Number(x), 4));
            if (!cuts.every((x) => isFinite(x))) return fail(rule.label + ' 的阈值不是有效数字');
            if (cuts.some((c) => c < -100 || c > 100)) return fail(rule.label + ' 的阈值应在 -100 ~ 100 之间');
            if (rule.desc) {
              if (!(cuts[0] > cuts[1] && cuts[1] > cuts[2])) return fail(rule.label + ' 阈值需从高到低：绿色下限 > 蓝色下限 > 黄棕下限');
            } else if (!(cuts[0] < cuts[1] && cuts[1] < cuts[2])) {
              return fail(rule.label + ' 阈值需从小到大：绿色上限 < 蓝色上限 < 黄棕上限');
            }
            saved[key] = cuts;
          }
          DB.settings.metric_thresholds = saved;
          queueSave();
          return ok({ metric_thresholds: metricThresholds() });
        }
        if (rest === 'settings/stores') {
          const arr = Array.isArray(body().stores) ? body().stores : [];
          const seenNo = new Set(), seenName = new Set(), out = [];
          for (const x of arr) {
            const no = Number(x.no);
            const name = s(x.name);
            if (!Number.isInteger(no) || no < 1 || no > 999) return fail('店铺编号需为 1~999 的整数');
            if (seenNo.has(no)) return fail('店铺编号重复：' + no);
            if (!name) return fail('店铺 ' + no + ' 的名称不能为空');
            const nh = normHead(name);
            if (seenName.has(nh)) return fail('店铺名称重复：' + name);
            if (name.indexOf('对应条形码') >= 0) return fail('店铺名称不能包含「对应条形码」');
            seenNo.add(no); seenName.add(nh);
            out.push({ no, name, operator: s(x.operator), department: s(x.department) });
          }
          if (!out.length) return fail('至少保留一个店铺');
          DB.settings.stores = out.sort((a, b) => a.no - b.no);
          queueSave();
          return ok({ stores: storeConfigs() });
        }
        if (seg[0] === 'upload' && seg.length >= 3) {
          const scope = seg[1], kind = seg[2];
          return await handleUpload(scope, kind, init);
        }
        return fail('接口不存在：' + rest, 404);
      }
      return fail('不支持的请求方法', 405);
    } catch (e) {
      return fail((e && e.message) || String(e), 400);
    }
  }

  /* ==================== 拦截 fetch ==================== */
  const origFetch = window.fetch.bind(window);
  window.__tklopsOrigFetch = origFetch;
  window.fetch = function (input, init) {
    let url = typeof input === 'string' ? input : (input && input.url) || '';
    const m = /(?:^|\/)api\/(.*)$/.exec(url);
    const isLocal = url.indexOf('/api/') === 0 || url.indexOf('./api/') === 0 || url.indexOf('api/') === 0 || url === '/api';
    if (m && isLocal) {
      const method = ((init && init.method) || (input && input.method) || 'GET').toUpperCase();
      return handleApi(m[1], method, init || {});
    }
    return origFetch(input, init);
  };

  ensureDB();
})();
