/* 带坐标的 PDF 文本抽取（移植自 pdftext.py） */
(function (global) {
  'use strict';
  const LC = global.LC;

  const DELIM = '()<>[]{}/%';
  const NUM_RE = /[+-]?(?:\d+\.?\d*|\.\d+)/y;

  function unescape(raw) {
    const out = [];
    const simple = { n: 10, r: 13, t: 9, b: 8, f: 12 };
    let i = 0, n = raw.length;
    while (i < n) {
      const c = raw[i];
      if (c === 0x5C) {
        i++;
        if (i >= n) break;
        const c2 = raw[i];
        if (simple[String.fromCharCode(c2)] !== undefined) { out.push(simple[String.fromCharCode(c2)]); i++; }
        else if (c2 === 0x28 || c2 === 0x29 || c2 === 0x5C) { out.push(c2); i++; }
        else if (c2 >= 0x30 && c2 <= 0x37) {
          let j = i, v = 0;
          while (j < n && j < i + 3 && raw[j] >= 0x30 && raw[j] <= 0x37) { v = v * 8 + (raw[j] - 0x30); j++; }
          out.push(v & 0xFF); i = j;
        } else if (c2 === 10 || c2 === 13) {
          i++;
          if (c2 === 13 && i < n && raw[i] === 10) i++;
        } else { out.push(c2); i++; }
      } else { out.push(c); i++; }
    }
    return new Uint8Array(out);
  }

  function tokenize(content) {
    const s = LC.bytesToLatin1(content);
    const toks = [];
    let stack = [[]];
    let i = 0, n = s.length;
    while (i < n) {
      const c = s[i];
      if (/\s/.test(c)) { i++; continue; }
      if (c === '%') { const j = s.indexOf('\n', i); i = j < 0 ? n : j + 1; continue; }
      if (c === '(') {
        let j = i + 1, depth = 1;
        const buf = [];
        while (j < n && depth) {
          const ch = content[j];
          if (ch === 0x5C) {
            buf.push(ch); j++;
            if (j < n) { buf.push(content[j]); j++; }
            continue;
          }
          if (ch === 0x28) depth++;
          else if (ch === 0x29) { depth--; if (depth === 0) { j++; break; } }
          buf.push(ch); j++;
        }
        stack[stack.length - 1].push({ k: 'str', v: unescape(new Uint8Array(buf)) });
        i = j; continue;
      }
      if (c === '<') {
        if (s[i + 1] === '<') {
          const j = s.indexOf('>>', i + 2);
          i = j < 0 ? n : j + 2;
          continue;
        }
        const j = s.indexOf('>', i + 1);
        const end = j < 0 ? n : j;
        let hx = s.slice(i + 1, end).replace(/[^0-9A-Fa-f]/g, '');
        if (hx.length % 2) hx += '0';
        const arr = new Uint8Array(hx.length / 2);
        for (let k = 0; k < arr.length; k++) arr[k] = parseInt(hx.substr(k * 2, 2), 16);
        stack[stack.length - 1].push({ k: 'hex', v: arr });
        i = j < 0 ? n : j + 1;
        continue;
      }
      if (c === '[') { stack.push([]); i++; continue; }
      if (c === ']') {
        const arr = stack.length > 1 ? stack.pop() : [];
        stack[stack.length - 1].push({ k: 'arr', v: arr });
        i++; continue;
      }
      if (c === '/') {
        let j = i + 1;
        while (j < n && !/[\s()<>[\]{}\/%]/.test(s[j])) j++;
        stack[stack.length - 1].push({ k: 'name', v: LC.ascii(s.slice(i + 1, j)) });
        i = j; continue;
      }
      if (c === '{' || c === '}') { i++; continue; }
      NUM_RE.lastIndex = i;
      const m = NUM_RE.exec(s);
      if (m) { stack[stack.length - 1].push({ k: 'num', v: parseFloat(m[0]) }); i = NUM_RE.lastIndex; continue; }
      let j = i;
      while (j < n && !/[\s()<>[\]{}\/%]/.test(s[j])) j++;
      const op = s.slice(i, j);
      i = j > i ? j : i + 1;
      if (stack.length > 1) continue;
      toks.push(...stack[0]);
      stack[0] = [];
      toks.push({ k: 'op', v: op });
    }
    if (stack[0].length) toks.push(...stack[0]);
    return toks;
  }

  function fontCmap(objs, num) {
    const d = LC.bytesToLatin1(objs[num].dict);
    const m = /\/ToUnicode\s+(\d+)\s+0\s+R/.exec(d);
    if (!m) return null;
    const tn = parseInt(m[1], 10);
    if (!objs[tn] || objs[tn].stream === null || objs[tn].stream === undefined) return null;
    let data;
    try { data = LC.decodeStream(objs[tn].dict, objs[tn].stream); } catch (e) { return null; }
    return LC.parseCmap(data);
  }

  function buildFonts(objs) {
    const name2font = {};
    for (const n of Object.keys(objs)) {
      const d = LC.bytesToLatin1(objs[n].dict);
      const re = /\/([A-Za-z0-9_.+-]+)\s+(\d+)\s+0\s+R/g;
      let m;
      while ((m = re.exec(d)) !== null) {
        const nm = m[1], num = parseInt(m[2], 10);
        if (!objs[num]) continue;
        if (!/\/Type\s*\/Font\b/.test(LC.bytesToLatin1(objs[num].dict))) continue;
        if (!/^(F\d+|TT\d+|T\d+|C\d+|C2_\d+)$/.test(nm)) continue;
        const cm = fontCmap(objs, num);
        if (!(nm in name2font) || (cm && name2font[nm] === null)) name2font[nm] = cm;
      }
    }
    return name2font;
  }

  function decodeBytes(raw, font) {
    if (font) {
      const mp = font.mp, width = font.width;
      let out = '';
      for (let i = 0; i + width <= raw.length; i += width) {
        let code = 0;
        for (let j = 0; j < width; j++) code = code * 256 + raw[i + j];
        out += mp[code] || '';
      }
      return out;
    }
    let s = '';
    for (let i = 0; i < raw.length; i++) s += String.fromCharCode(cp1252(raw[i]));
    return s;
  }
  const CP1252_EXTRA = {
    0x80: 0x20AC, 0x82: 0x201A, 0x83: 0x0192, 0x84: 0x201E, 0x85: 0x2026, 0x86: 0x2020,
    0x87: 0x2021, 0x88: 0x02C6, 0x89: 0x2030, 0x8A: 0x0160, 0x8B: 0x2039, 0x8C: 0x0152,
    0x8E: 0x017D, 0x91: 0x2018, 0x92: 0x2019, 0x93: 0x201C, 0x94: 0x201D, 0x95: 0x2022,
    0x96: 0x2013, 0x97: 0x2014, 0x98: 0x02DC, 0x99: 0x2122, 0x9A: 0x0161, 0x9B: 0x203A,
    0x9C: 0x0153, 0x9E: 0x017E, 0x9F: 0x0178
  };
  function cp1252(b) { return CP1252_EXTRA[b] !== undefined ? CP1252_EXTRA[b] : b; }

  function pageRuns(content, objs, fonts) {
    if (!fonts) fonts = buildFonts(objs);
    const runs = [];
    let ctm = LC.IDENTITY.slice(), tm = LC.IDENTITY.slice(), tlm = LC.IDENTITY.slice();
    let leading = 0, font = null, fsize = 10.0, stack = [], operands = [];
    function show(raw) {
      const txt = decodeBytes(raw, font);
      if (!txt) return;
      const m = LC.matMul(tm, ctm);
      const scale = Math.abs(m[3]) || Math.abs(m[0]) || 1.0;
      runs.push({ x: m[4], y: m[5], size: Math.round(fsize * scale * 100) / 100, text: txt });
    }
    for (const t of tokenize(content)) {
      if (t.k !== 'op') { operands.push(t); continue; }
      const op = t.v;
      const nums = operands.filter(o => o.k === 'num').map(o => o.v);
      if (op === 'q') stack.push(ctm);
      else if (op === 'Q') { if (stack.length) ctm = stack.pop(); }
      else if (op === 'cm' && nums.length >= 6) ctm = LC.matMul(nums.slice(-6), ctm);
      else if (op === 'BT') { tm = tlm = LC.IDENTITY.slice(); }
      else if (op === 'Tm' && nums.length >= 6) { tm = tlm = nums.slice(-6); }
      else if (op === 'Td' && nums.length >= 2) {
        tlm = LC.matMul([1, 0, 0, 1, nums[nums.length - 2], nums[nums.length - 1]], tlm); tm = tlm;
      } else if (op === 'TD' && nums.length >= 2) {
        leading = -nums[nums.length - 1];
        tlm = LC.matMul([1, 0, 0, 1, nums[nums.length - 2], nums[nums.length - 1]], tlm); tm = tlm;
      } else if (op === 'T*') {
        tlm = LC.matMul([1, 0, 0, 1, 0, -leading], tlm); tm = tlm;
      } else if (op === 'TL' && nums.length) leading = nums[nums.length - 1];
      else if (op === 'Tf') {
        const names = operands.filter(o => o.k === 'name');
        if (names.length) font = fonts[LC.bytesToLatin1(names[names.length - 1].v)] || null;
        if (nums.length) fsize = nums[nums.length - 1];
      } else if (op === 'Tj' || op === "'" || op === '"') {
        if (op === "'" || op === '"') { tlm = LC.matMul([1, 0, 0, 1, 0, -leading], tlm); tm = tlm; }
        for (let i = operands.length - 1; i >= 0; i--) {
          if (operands[i].k === 'str' || operands[i].k === 'hex') { show(operands[i].v); break; }
        }
      } else if (op === 'TJ') {
        for (const o of operands) {
          if (o.k === 'arr') {
            for (const e of o.v) if (e.k === 'str' || e.k === 'hex') show(e.v);
          }
        }
      }
      operands = [];
    }
    return runs;
  }

  function linesOf(runs, ytol) {
    const picked = runs.slice().sort((a, b) => (b.y - a.y) || (a.x - b.x));
    const lines = [];
    for (const r of picked) {
      const tol = ytol !== undefined ? ytol : Math.max(1.6, r.size * 0.45);
      let placed = false;
      for (const ln of lines) {
        if (Math.abs(ln.y - r.y) <= tol) { ln.runs.push(r); placed = true; break; }
      }
      if (!placed) lines.push({ y: r.y, runs: [r] });
    }
    lines.sort((a, b) => b.y - a.y);
    const out = [];
    for (const ln of lines) {
      const rs = ln.runs.slice().sort((a, b) => a.x - b.x);
      const groups = [[rs[0]]];
      for (let i = 1; i < rs.length; i++) {
        const a = rs[i - 1], b = rs[i];
        const size = Math.max(a.size, b.size) || 7.0;
        const single = a.text.trim().length <= 1 && b.text.trim().length <= 1;
        const thr = (single ? 1.35 : 0.75) * size;
        if (b.x - a.x > thr) groups.push([b]);
        else groups[groups.length - 1].push(b);
      }
      const segs = [];
      for (const g of groups) {
        let text = g[0].text;
        for (let i = 1; i < g.length; i++) {
          const a = g[i - 1], b = g[i];
          const size = Math.max(a.size, b.size) || 7.0;
          const single = a.text.trim().length <= 1 && b.text.trim().length <= 1;
          if (!single && b.x - a.x > 0.18 * size && !/[ ]$/.test(text) && !/^[ ]/.test(b.text)) text += ' ';
          text += b.text;
        }
        segs.push([g[0].x, text]);
      }
      out.push({ y: ln.y, x: segs[0][0], text: segs.map(s => s[1]).join('  '), segments: segs });
    }
    return out;
  }

  Object.assign(LC, { tokenize2: tokenize, buildFonts, decodeBytes, pageRuns, linesOf });
})(window);
