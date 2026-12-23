/* PDF 底层解析与字节工具（零外部依赖，pako 仅用于 FlateDecode） */
(function (global) {
  'use strict';
  const LC = global.LC = global.LC || {};

  const IDENTITY = [1, 0, 0, 1, 0, 0];

  function bytesToLatin1(u8) {
    let s = '';
    const CH = 0x8000;
    for (let i = 0; i < u8.length; i += CH) {
      s += String.fromCharCode.apply(null, u8.subarray(i, i + CH));
    }
    return s;
  }
  function latin1ToBytes(s) {
    const u = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 0xff;
    return u;
  }
  function ascii(s) { return latin1ToBytes(s); }
  function concatBytes() {
    let len = 0;
    for (let i = 0; i < arguments.length; i++) len += arguments[i].length;
    const out = new Uint8Array(len);
    let p = 0;
    for (let i = 0; i < arguments.length; i++) {
      out.set(arguments[i], p); p += arguments[i].length;
    }
    return out;
  }
  function fmt(v) {
    let s = Number(v).toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
    return s || '0';
  }
  function matMul(m1, m2) {
    const a1 = m1[0], b1 = m1[1], c1 = m1[2], d1 = m1[3], e1 = m1[4], f1 = m1[5];
    const a2 = m2[0], b2 = m2[1], c2 = m2[2], d2 = m2[3], e2 = m2[4], f2 = m2[5];
    return [a1 * a2 + b1 * c2, a1 * b2 + b1 * d2,
            c1 * a2 + d1 * c2, c1 * b2 + d1 * d2,
            e1 * a2 + f1 * c2 + e2, e1 * b2 + f1 * d2 + f2];
  }
  function apply(m, x, y) {
    return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  }

  function parseObjects(data) {
    const s = bytesToLatin1(data);
    const objs = {};
    const re = /(?:^|[^0-9])(\d+)\s+(\d+)\s+obj\b/g;
    let m;
    while ((m = re.exec(s)) !== null) {
      const num = parseInt(m[1], 10);
      const bodyStart = m.index + m[0].length;
      const endIdx = s.indexOf('endobj', bodyStart);
      if (endIdx < 0) continue;
      const body = data.subarray(bodyStart, endIdx);
      const bs = bytesToLatin1(body);
      const sm = /stream\r?\n/.exec(bs);
      if (sm) {
        objs[num] = { dict: body.subarray(0, sm.index), raw_stream: body.subarray(sm.index + sm[0].length) };
      } else {
        objs[num] = { dict: body, stream: null };
      }
      re.lastIndex = endIdx + 6;
    }
    for (const k in objs) {
      const o = objs[k];
      if (!o.raw_stream) continue;
      const ds = bytesToLatin1(o.dict);
      let length = null;
      const lm = /\/Length\s+(\d+)\s+\d+\s+R/.exec(ds);
      if (lm) {
        const refObj = objs[parseInt(lm[1], 10)];
        if (refObj) {
          const n = /(\d+)/.exec(bytesToLatin1(refObj.dict));
          if (n) length = parseInt(n[1], 10);
        }
      } else {
        const lm2 = /\/Length\s+(\d+)/.exec(ds);
        if (lm2) length = parseInt(lm2[1], 10);
      }
      if (length !== null) {
        o.stream = o.raw_stream.subarray(0, length);
      } else {
        let rs = bytesToLatin1(o.raw_stream).replace(/endstream\s*$/, '');
        rs = rs.replace(/[\r\n]+$/, '');
        o.stream = latin1ToBytes(rs);
      }
      delete o.raw_stream;
    }
    return objs;
  }

  function decodeStream(d, stream) {
    const ds = bytesToLatin1(d);
    let filters = [];
    const fm = /\/Filter\s*\[([^\]]*)\]/.exec(ds);
    if (fm) {
      const re = /\/([A-Za-z0-9]+)/g;
      let m;
      while ((m = re.exec(fm[1])) !== null) filters.push(m[1]);
    } else {
      const fm2 = /\/Filter\s*\/([A-Za-z0-9]+)/.exec(ds);
      if (fm2) filters.push(fm2[1]);
    }
    let out = stream;
    for (const f of filters) {
      if (f === 'FlateDecode') {
        try { out = pako.inflate(out); }
        catch (e) { out = pako.inflateRaw(out); }
      } else if (f === 'ASCII85Decode') {
        let txt = bytesToLatin1(out).replace(/^\s+|\s+$/g, '');
        if (!/~>$/.test(txt)) txt += '~>';
        out = ascii85Decode(txt);
      } else if (f === 'ASCIIHexDecode') {
        let txt = bytesToLatin1(out).split('>')[0].replace(/[^0-9A-Fa-f]/g, '');
        if (txt.length % 2) txt += '0';
        const arr = new Uint8Array(txt.length / 2);
        for (let i = 0; i < arr.length; i++) arr[i] = parseInt(txt.substr(i * 2, 2), 16);
        out = arr;
      } else {
        throw new Error('不支持的 PDF Filter: ' + f);
      }
    }
    return out;
  }

  function ascii85Decode(txt) {
    let out = [];
    let group = [], n = 0;
    for (let i = 0; i < txt.length; i++) {
      const c = txt[i];
      if (c === '~') break;
      if (/\s/.test(c)) continue;
      if (c === 'z' && group.length === 0) { out.push(0, 0, 0, 0); continue; }
      const v = c.charCodeAt(0) - 33;
      if (v < 0 || v > 84) continue;
      group.push(v); n = n * 85 + v;
      if (group.length === 5) {
        out.push((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
        group = []; n = 0;
      }
    }
    if (group.length > 1) {
      const k = group.length;
      for (let i = k; i < 5; i++) group.push(84);
      n = 0;
      for (let i = 0; i < 5; i++) n = n * 85 + group[i];
      const bytes = [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
      for (let i = 0; i < k - 1; i++) out.push(bytes[i]);
    }
    return new Uint8Array(out);
  }

  function tokenize(content) {
    const s = bytesToLatin1(content);
    const toks = [];
    let i = 0, n = s.length;
    const numRe = /[+-]?(?:\d+\.?\d*|\.\d+)/y;
    while (i < n) {
      const c = s[i];
      if (/\s/.test(c)) { i++; continue; }
      if (c === '%') { const j = s.indexOf('\n', i); i = j < 0 ? n : j + 1; continue; }
      if (c === '(') {
        let j = i + 1, depth = 1;
        while (j < n && depth) {
          if (s[j] === '\\') { j += 2; continue; }
          if (s[j] === '(') depth++;
          else if (s[j] === ')') depth--;
          j++;
        }
        toks.push({ k: 'str', v: s.slice(i + 1, j - 1) });
        i = j; continue;
      }
      if (c === '<') {
        if (s[i + 1] === '<') {
          const j = s.indexOf('>>', i + 2);
          const end = j < 0 ? n : j + 2;
          toks.push({ k: 'dict', v: content.subarray(i, end) });
          i = end;
        } else {
          const j = s.indexOf('>', i + 1);
          const end = j < 0 ? n : j + 1;
          toks.push({ k: 'str', v: s.slice(i + 1, j < 0 ? n : j) });
          i = end;
        }
        continue;
      }
      if (c === '/') {
        let j = i + 1;
        while (j < n && !/[\s()<>[\]{}\/%]/.test(s[j])) j++;
        toks.push({ k: 'name', v: ascii(s.slice(i + 1, j)) });
        i = j; continue;
      }
      if ('[]{}'.indexOf(c) >= 0) { toks.push({ k: 'delim', v: ascii(c) }); i++; continue; }
      numRe.lastIndex = i;
      const m = numRe.exec(s);
      if (m) {
        toks.push({ k: 'num', v: parseFloat(m[0]) });
        i = numRe.lastIndex; continue;
      }
      let j = i;
      while (j < n && !/[\s()<>[\]{}\/%]/.test(s[j])) j++;
      toks.push({ k: 'op', v: s.slice(i, j) });
      i = j > i ? j : i + 1;
    }
    return toks;
  }

  function contentBbox(content) {
    const pts = [], stack = [];
    let ctm = IDENTITY.slice(), tm = IDENTITY.slice(), font_size = 10.0, leading = 0.0;
    let operands = [], pending_rect = null, has_xobject = false;
    function add(x, y) { pts.push([x, y]); }
    function addRect(rect) {
      const x = rect[0], y = rect[1], w = rect[2], h = rect[3];
      [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].forEach(p => {
        const q = apply(ctm, p[0], p[1]); add(q[0], q[1]);
      });
    }
    function nums(count) {
      const out = [];
      for (let i = operands.length - count; i < operands.length; i++) {
        const o = operands[i];
        if (!o || o.k !== 'num') return null;
        out.push(o.v);
      }
      return out;
    }
    for (const t of tokenize(content)) {
      if (t.k !== 'op') { operands.push(t); continue; }
      const op = t.v;
      if (op === 'q') stack.push([ctm, tm, font_size, leading]);
      else if (op === 'Q') {
        if (stack.length) { const st = stack.pop(); ctm = st[0]; tm = st[1]; font_size = st[2]; leading = st[3]; }
      } else if (op === 'cm') {
        const v = nums(6); if (v) ctm = matMul(v, ctm);
      } else if (op === 'Tm') {
        const v = nums(6); if (v) tm = v;
      } else if (op === 'Tf') {
        const v = nums(1); if (v) font_size = v[0];
      } else if (op === 'TL') {
        const v = nums(1); if (v) leading = v[0];
      } else if (op === 'T*') {
        tm = matMul([1, 0, 0, 1, 0, -leading], tm);
      } else if (op === 'Td') {
        const v = nums(2); if (v) tm = matMul([1, 0, 0, 1, v[0], v[1]], tm);
      } else if (op === 'TD') {
        const v = nums(2);
        if (v) { leading = -v[1]; tm = matMul([1, 0, 0, 1, v[0], v[1]], tm); }
      } else if (op === 're') {
        const v = nums(4); if (v) pending_rect = v;
      } else if (op === 'Tj' || op === "'" || op === '"') {
        if (op === "'" || op === '"') tm = matMul([1, 0, 0, 1, 0, -leading], tm);
        let text = '';
        for (const o of operands) if (o.k === 'str') text = o.v;
        const m = matMul(tm, ctm);
        const x = m[4], y = m[5];
        const width = text.length * font_size * 0.52;
        add(x, y);
        add(x + width * m[0], y + width * m[1]);
        add(x + font_size * m[2], y + font_size * m[3]);
        add(x + width * m[0] + font_size * m[2], y + width * m[1] + font_size * m[3]);
      } else if (op === 'TJ') {
        const m = matMul(tm, ctm);
        const x = m[4], y = m[5];
        let textLen = 0;
        for (const o of operands) if (o.k === 'str') textLen += o.v.length;
        const width = textLen * font_size * 0.52;
        add(x, y);
        add(x + width * m[0], y + width * m[1]);
        add(x + font_size * m[2], y + font_size * m[3]);
        add(x + width * m[0] + font_size * m[2], y + width * m[1] + font_size * m[3]);
      } else if (op === 'm' || op === 'l') {
        const v = nums(2); if (v) { const q = apply(ctm, v[0], v[1]); add(q[0], q[1]); }
      } else if (op === 'c' || op === 'v' || op === 'y') {
        const v = nums(6);
        if (v) [0, 2, 4].forEach(k => { const q = apply(ctm, v[k], v[k + 1]); add(q[0], q[1]); });
      } else if (op === 'Do') {
        has_xobject = true;
      }
      if (pending_rect !== null) {
        if (op === 'n') pending_rect = null;
        else if (['f', 'f*', 'S', 's', 'B', 'B*', 'b', 'b*'].indexOf(op) >= 0) {
          addRect(pending_rect); pending_rect = null;
        }
      }
      operands = [];
    }
    if (!pts.length) return { bbox: null, hasXObject: has_xobject };
    return {
      bbox: [Math.min(...pts.map(p => p[0])), Math.min(...pts.map(p => p[1])),
             Math.max(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1]))],
      hasXObject: has_xobject
    };
  }

  function getPageNumbers(objs) {
    return Object.keys(objs).map(Number).filter(n => /\/Type\s*\/Page(?![sS])\b/.test(bytesToLatin1(objs[n].dict))).sort((a, b) => a - b);
  }
  function getMediaBox(d) {
    const m = /\/MediaBox\s*\[\s*([^\]]+)\]/.exec(bytesToLatin1(d));
    if (m) {
      const v = m[1].trim().split(/\s+/).map(Number);
      if (v.length === 4) return v;
    }
    return [0, 0, 595.276, 841.89];
  }

  function parseCmap(data) {
    const s = bytesToLatin1(data);
    const mp = {};
    let m;
    const bfc = /beginbfchar([\s\S]*?)endbfchar/g;
    while ((m = bfc.exec(s)) !== null) {
      const re = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
      let a;
      while ((a = re.exec(m[1])) !== null) mp[parseInt(a[1], 16)] = utf16beToStr(a[2]);
    }
    const bfr = /beginbfrange([\s\S]*?)endbfrange/g;
    while ((m = bfr.exec(s)) !== null) {
      const body = m[1];
      const re1 = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
      let a;
      while ((a = re1.exec(body)) !== null) {
        const lo = parseInt(a[1], 16), hi = Math.min(parseInt(a[2], 16), lo + 2000), base = parseInt(a[3], 16);
        for (let k = lo; k <= hi; k++) mp[k] = String.fromCharCode(base + k - lo);
      }
      const re2 = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*\[([\s\S]*?)\]/g;
      while ((a = re2.exec(body)) !== null) {
        const lo = parseInt(a[1], 16);
        const re3 = /<([0-9A-Fa-f]+)>/g;
        let idx = 0, b;
        while ((b = re3.exec(a[3])) !== null) mp[lo + idx++] = utf16beToStr(b[1]);
      }
    }
    if (!Object.keys(mp).length) return null;
    let width = null;
    const cs = /begincodespacerange([\s\S]*?)endcodespacerange/.exec(s);
    if (cs) {
      const m2 = /<([0-9A-Fa-f]+)>/.exec(cs[1]);
      if (m2) width = Math.max(1, Math.floor(m2[1].length / 2));
    }
    if (width === null) width = Math.max(...Object.keys(mp).map(Number)) > 0xFF ? 2 : 1;
    return { mp, width };
  }
  function utf16beToStr(hex) {
    if (hex.length % 2) hex += '0';
    const u16 = [];
    for (let i = 0; i + 3 < hex.length; i += 4) {
      u16.push(parseInt(hex.substr(i, 2), 16) << 8 | parseInt(hex.substr(i + 2, 2), 16));
    }
    return String.fromCharCode.apply(null, u16);
  }

  Object.assign(LC, {
    IDENTITY, bytesToLatin1, latin1ToBytes, ascii, concatBytes, fmt,
    matMul, apply, parseObjects, decodeStream, tokenize, contentBbox,
    getPageNumbers, getMediaBox, parseCmap, utf16beToStr
  });
})(window);
