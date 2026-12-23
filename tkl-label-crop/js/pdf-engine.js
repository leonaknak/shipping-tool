/* 标签裁剪主引擎（移植自 label_engine.py，V1 规则：每产品只留一枚标签） */
(function (global) {
  'use strict';
  const LC = global.LC;
  const LABEL_W = 103.24, LABEL_H = 72.25;
  let PAD = 3.4;

  function rebuildPdf(srcData, objs) {
    const headerEnd = srcData.indexOf(10) + 1;
    const out = [srcData.subarray(0, headerEnd), LC.ascii('%\xe2\xe3\xcf\xd3\n')];
    let length = out[0].length + out[1].length;
    let root = null;
    const keys = Object.keys(objs).map(Number).sort((a, b) => a - b);
    for (const n of keys) {
      if (/\/Type\s*\/Catalog\b/.test(LC.bytesToLatin1(objs[n].dict))) { root = n; break; }
    }
    if (root === null) {
      const pages = keys.find(n => /\/Type\s*\/Pages\b/.test(LC.bytesToLatin1(objs[n].dict)));
      if (pages === undefined) throw new Error('PDF 缺少 Catalog / Pages 对象');
      root = Math.max(...keys) + 1;
      objs[root] = { dict: LC.ascii('<< /Type /Catalog /Pages ' + pages + ' 0 R >>') };
      keys.push(root);
    }
    let info = null;
    const s = LC.bytesToLatin1(srcData);
    const trailers = s.match(/trailer\s*<<([\s\S]*?)>>/g);
    if (trailers && trailers.length) {
      const last = trailers[trailers.length - 1];
      const im = /\/Info\s+(\d+)\s+0\s+R/.exec(last);
      if (im) {
        const n = parseInt(im[1], 10);
        if (objs[n] && /\/((Producer|Creator|CreationDate|Author|Title)\b)/.test(LC.bytesToLatin1(objs[n].dict))) info = n;
      }
    }
    const offsets = {};
    for (const num of keys) {
      offsets[num] = length;
      const o = objs[num];
      const body = o.stream !== null && o.stream !== undefined
        ? LC.concatBytes(o.dict, LC.ascii('stream\n'), o.stream, LC.ascii('\nendstream'))
        : o.dict;
      const chunk = LC.concatBytes(LC.ascii(num + ' 0 obj\n'), body, LC.ascii('\nendobj\n'));
      out.push(chunk); length += chunk.length;
    }
    const xrefPos = length;
    const maxNum = Math.max(...keys);
    const xrefParts = [LC.ascii('xref\n0 ' + (maxNum + 1) + '\n0000000000 65535 f \n')];
    for (let num = 1; num <= maxNum; num++) {
      xrefParts.push(LC.ascii(offsets[num] !== undefined
        ? String(offsets[num]).padStart(10, '0') + ' 00000 n \n'
        : '0000000000 65535 f \n'));
    }
    let tr = '/Size ' + (maxNum + 1) + '\n/Root ' + root + ' 0 R\n';
    if (info !== null) tr += '/Info ' + info + ' 0 R\n';
    xrefParts.push(LC.ascii('trailer\n<<' + tr + '>>\nstartxref\n' + xrefPos + '\n%%EOF\n'));
    out.push(...xrefParts);
    return LC.concatBytes(...out);
  }

  function setBoxes(pdict, rect) {
    let s = LC.bytesToLatin1(pdict);
    for (const key of ['MediaBox', 'CropBox', 'TrimBox', 'BleedBox', 'ArtBox']) {
      const pat = new RegExp('/' + key + '\\s*\\[[^\\]]*\\]');
      if (pat.test(s)) s = s.replace(pat, '/' + key + ' ' + rect);
      else if (key === 'MediaBox' || key === 'CropBox' || key === 'TrimBox') s = s.replace(/\s*$/, '') + ' /' + key + ' ' + rect;
    }
    return LC.ascii(s);
  }

  function buildSinglePagePdf(data, pageNum, box) {
    const objs = LC.parseObjects(data);
    const pdict = objs[pageNum].dict;
    const x0 = box[0], y0 = box[1], x1 = box[2], y1 = box[3];
    const w = x1 - x0, h = y1 - y0;
    const ps = LC.bytesToLatin1(pdict);
    const cm = /\/Contents\s+(\d+)\s+\d+\s+R/.exec(ps);
    if (cm) {
      const cnum = parseInt(cm[1], 10);
      const content = LC.decodeStream(objs[cnum].dict, objs[cnum].stream);
      const prefix = LC.ascii('q 1 0 0 1 ' + LC.fmt(-x0) + ' ' + LC.fmt(-y0) + ' cm\n');
      const z = pako.deflate(LC.concatBytes(prefix, content, LC.ascii('\nQ\n')));
      let cd = LC.bytesToLatin1(objs[cnum].dict)
        .replace(/\/Filter\s*\[[^\]]*\]/, '/Filter /FlateDecode')
        .replace(/\/Filter\s*\/[A-Za-z0-9]+/, '/Filter /FlateDecode');
      if (/\/Length\s+\d+/.test(cd)) cd = cd.replace(/\/Length\s+\d+/, '/Length ' + z.length);
      else cd = cd.replace(/\s*$/, '') + ' /Length ' + z.length;
      objs[cnum] = { dict: LC.ascii(cd), stream: z };
    }
    objs[pageNum] = { dict: setBoxes(pdict, '[0 0 ' + LC.fmt(w) + ' ' + LC.fmt(h) + ']') };
    for (const n of Object.keys(objs)) {
      const o = objs[n];
      if (/\/Type\s*\/Pages\b/.test(LC.bytesToLatin1(o.dict))) {
        let d = LC.bytesToLatin1(o.dict)
          .replace(/\/Kids\s*\[[^\]]*\]/, '/Kids [' + pageNum + ' 0 R]')
          .replace(/\/Count\s+\d+/, '/Count 1');
        objs[n] = { dict: LC.ascii(d) };
      }
    }
    return rebuildPdf(data, objs);
  }

  function cropAllPagesPdf(data, objs, boxes) {
    const newObjs = {};
    for (const n of Object.keys(objs)) newObjs[n] = Object.assign({}, objs[n]);
    for (const pn of Object.keys(boxes)) {
      const pageNum = Number(pn), box = boxes[pn];
      const pdict = newObjs[pageNum].dict;
      const x0 = box[0], y0 = box[1], x1 = box[2], y1 = box[3];
      const w = x1 - x0, h = y1 - y0;
      const cm = /\/Contents\s+(\d+)\s+\d+\s+R/.exec(LC.bytesToLatin1(pdict));
      if (cm) {
        const cnum = parseInt(cm[1], 10);
        const content = LC.decodeStream(newObjs[cnum].dict, newObjs[cnum].stream);
        const prefix = LC.ascii('q 1 0 0 1 ' + LC.fmt(-x0) + ' ' + LC.fmt(-y0) + ' cm\n');
        const z = pako.deflate(LC.concatBytes(prefix, content, LC.ascii('\nQ\n')));
        let cd = LC.bytesToLatin1(newObjs[cnum].dict)
          .replace(/\/Filter\s*\[[^\]]*\]/, '/Filter /FlateDecode')
          .replace(/\/Filter\s*\/[A-Za-z0-9]+/, '/Filter /FlateDecode');
        if (/\/Length\s+\d+/.test(cd)) cd = cd.replace(/\/Length\s+\d+/, '/Length ' + z.length);
        else cd = cd.replace(/\s*$/, '') + ' /Length ' + z.length;
        newObjs[cnum] = { dict: LC.ascii(cd), stream: z };
      }
      newObjs[pageNum] = { dict: setBoxes(pdict, '[0 0 ' + LC.fmt(w) + ' ' + LC.fmt(h) + ']') };
    }
    return rebuildPdf(data, newObjs);
  }

  function remapRefs(d, mapping) {
    return LC.ascii(LC.bytesToLatin1(d).replace(/(?<!\d)(\d+)\s+0\s+R/g,
      (m, num) => (mapping[num] !== undefined ? mapping[num] : parseInt(num, 10)) + ' 0 R'));
  }

  function mergePdfs(blobs) {
    if (blobs.length === 1) return blobs[0];
    const pagesInfo = [];
    for (const b of blobs) {
      const objs = LC.parseObjects(b);
      const pn = LC.getPageNumbers(objs)[0];
      const cn = parseInt(/\/Contents\s+(\d+)\s+\d+\s+R/.exec(LC.bytesToLatin1(objs[pn].dict))[1], 10);
      pagesInfo.push({ objs, pn, cn });
    }
    const newObjs = {};
    let nextNum = 1;
    const catalogNum = nextNum++, pagesNum = nextNum++;
    newObjs[catalogNum] = { dict: LC.ascii('<< /Type /Catalog /Pages ' + pagesNum + ' 0 R >>') };
    const sharedMap = {};
    function copyResourceRefs(objs, resToken, startNum) {
      const mapping = {};
      let num = startNum;
      if (/^\d+$/.test(resToken.trim())) {
        const rn = parseInt(resToken.trim(), 10);
        if (sharedMap[rn] !== undefined) return { rnum: sharedMap[rn], num };
        const queue = [rn];
        while (queue.length) {
          const on = queue.shift();
          if (mapping[on] !== undefined || !objs[on]) continue;
          mapping[on] = num++;
          const d = remapRefs(objs[on].dict, mapping);
          const ds = LC.bytesToLatin1(d);
          const re = /(?<!\d)(\d+)\s+0\s+R/g;
          let m;
          while ((m = re.exec(ds)) !== null) {
            const ref = parseInt(m[1], 10);
            if (mapping[ref] === undefined && objs[ref]) queue.push(ref);
          }
        }
        Object.assign(sharedMap, mapping);
        return { rnum: mapping[rn], num };
      }
      return { rnum: null, num };
    }
    const kidRefs = [];
    for (const info of pagesInfo) {
      const objs = info.objs, pn = info.pn, cn = info.cn;
      const pdict = LC.bytesToLatin1(objs[pn].dict);
      const cnum = nextNum++;
      newObjs[cnum] = { dict: remapRefs(objs[cn].dict, sharedMap), stream: objs[cn].stream };
      const rm = /\/Resources\s+(\d+)\s+0\s+R|\/Resources\s*(<<[\s\S]*?>>)/.exec(pdict);
      let resPart = '';
      if (rm && rm[1]) {
        const r = copyResourceRefs(objs, rm[1], nextNum);
        nextNum = r.num;
        resPart = '/Resources ' + r.rnum + ' 0 R';
      } else if (rm && rm[2]) {
        resPart = '/Resources ' + LC.bytesToLatin1(remapRefs(LC.ascii(rm[2]), sharedMap));
      }
      let npdict = pdict.replace(/\/Resources\s+(\d+)\s+0\s+R|\/Resources\s*<<[\s\S]*?>>/, '')
        .replace(/\/Parent\s+\d+\s+0\s+R/, '')
        .replace(/\/Contents\s+\d+\s+0\s+R/, '/Contents ' + cnum + ' 0 R');
      npdict = npdict.replace(/\s*$/, '') + ' ' + resPart + ' /Parent ' + pagesNum + ' 0 R';
      const pnum = nextNum++;
      newObjs[pnum] = { dict: LC.ascii(npdict) };
      kidRefs.push(pnum + ' 0 R');
    }
    newObjs[pagesNum] = { dict: LC.ascii('<< /Type /Pages /Kids [' + kidRefs.join(' ') +
      '] /Count ' + kidRefs.length + ' >>') };
    return rebuildPdf(blobs[0], newObjs);
  }

  function parseCmapSmall(data) {
    const s = LC.bytesToLatin1(data), mp = {};
    let m;
    const bfc = /beginbfchar([\s\S]*?)endbfchar/g;
    while ((m = bfc.exec(s)) !== null) {
      const re = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
      let a;
      while ((a = re.exec(m[1])) !== null) mp[parseInt(a[1], 16)] = LC.utf16beToStr(a[2]);
    }
    const bfr = /beginbfrange([\s\S]*?)endbfrange/g;
    while ((m = bfr.exec(s)) !== null) {
      const body = m[1];
      const re1 = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
      let a;
      while ((a = re1.exec(body)) !== null) {
        const lo = parseInt(a[1], 16), hi = Math.min(parseInt(a[2], 16), lo + 500), base = parseInt(a[3], 16);
        for (let k = lo; k <= hi; k++) mp[k] = String.fromCharCode(base + k - lo);
      }
      const re2 = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*\[([\s\S]*?)\]/g;
      while ((a = re2.exec(body)) !== null) {
        const lo = parseInt(a[1], 16);
        const re3 = /<([0-9A-Fa-f]+)>/g;
        let idx = 0, b;
        while ((b = re3.exec(a[3])) !== null) mp[lo + idx++] = LC.utf16beToStr(b[1]);
      }
    }
    return mp;
  }

  function pageText(content, objs) {
    const toks = LC.tokenize(content);
    const texts = toks.filter(t => t.k === 'str' && t.v.trim()).map(t => t.v);
    const s = LC.bytesToLatin1(content);
    const hexes = s.match(/<([0-9A-Fa-f]+)>\s*Tj/g);
    if (hexes) {
      const cmaps = [];
      for (const n of Object.keys(objs)) {
        const o = objs[n];
        const st = o.stream ? LC.bytesToLatin1(o.stream) : '';
        if (st.indexOf('beginbfchar') >= 0 || st.indexOf('beginbfrange') >= 0) cmaps.push(parseCmapSmall(o.stream));
      }
      const merged = {};
      for (const mp of cmaps) Object.assign(merged, mp);
      let decoded = '';
      for (const h of hexes) {
        const code = parseInt(/<([0-9A-Fa-f]+)>/.exec(h)[1], 16);
        decoded += merged[code] || '';
      }
      texts.push(decoded);
    }
    return texts.join(' ');
  }

  function extractPo(text) {
    let m = /PO\s*Number\s*:?\s*(\d{6,12})/i.exec(text);
    if (m) return m[1];
    m = /\b(19\d{7}|20\d{7})\b/.exec(text);
    return m ? m[1] : '';
  }

  function classify(name) {
    const n = name.toLowerCase();
    if (n.startsWith('product_labels')) return 'product_labels';
    if (n.startsWith('shipping_labels')) return 'shipping_labels';
    if (n.startsWith('shipping_note')) return 'shipping_note';
    if (n.startsWith('takealot_courier')) return 'takealot_courier';
    if (n.startsWith('tkl') || n.startsWith('talb')) return 'tkl';
    return 'other';
  }

  function docLines(data) {
    const objs = LC.parseObjects(data);
    const pages = LC.getPageNumbers(objs);
    const fonts = LC.buildFonts(objs);
    return pages.map(pn => {
      const cm = /\/Contents\s+(\d+)\s+\d+\s+R/.exec(LC.bytesToLatin1(objs[pn].dict));
      if (!cm) return [];
      const content = LC.decodeStream(objs[cm[1]].dict, objs[cm[1]].stream);
      return LC.linesOf(LC.pageRuns(content, objs, fonts));
    });
  }

  function parseProductLabels(content) {
    const toks = LC.tokenize(content);
    const starts = [];
    for (let i = 0; i < toks.length; i++) {
      if (toks[i].k === 'op' && toks[i].v === 'cm') {
        const nums = toks.slice(Math.max(0, i - 6), i).filter(t => t.k === 'num').map(t => t.v);
        if (nums.length === 6 && nums[0] === 1 && nums[1] === 0 && nums[2] === 0 && nums[3] === 1 && (nums[4] || nums[5])) {
          const nxt = toks.slice(i + 1, i + 5);
          if (nxt.length === 4 && nxt.slice(0, 3).every(t => t.k === 'num' && t.v === 0) && nxt[3].k === 'op' && nxt[3].v === 'RG') {
            starts.push({ i, x: nums[4], y: nums[5] });
          }
        }
      }
    }
    const out = [];
    for (let j = 0; j < starts.length; j++) {
      const st = starts[j];
      const end = j + 1 < starts.length ? starts[j + 1].i - 7 : toks.length;
      const seg = toks.slice(Math.max(0, st.i - 7), end);
      const texts = seg.filter(t => t.k === 'str' && t.v.trim()).map(t => t.v);
      const m = /9(\d{6})(\d{6})/.exec(texts.join(''));
      if (m) out.push({ code: '9' + m[1] + m[2], box: [st.x - PAD, st.y - PAD, st.x + LABEL_W, st.y + LABEL_H] });
    }
    return out;
  }

  function autoBox(content, mb) {
    const r = LC.contentBbox(content);
    if (!r.bbox) return mb.slice();
    return [Math.max(r.bbox[0] - PAD, mb[0]), Math.max(r.bbox[1] - PAD, mb[1]),
            Math.min(r.bbox[2] + PAD, mb[2]), Math.min(r.bbox[3] + PAD, mb[3])];
  }

  function processBatch(files, options) {
    options = options || {};
    PAD = options.pad !== undefined ? Number(options.pad) : 3.4;
    const outputs = [], sources = [], errors = [], poMap = {}, seenHash = {};
    const parsed = [];

    for (const f of files) {
      const name = f.name, data = f.bytes;
      const kind = classify(name);
      sources.push(name);
      if (kind === 'shipping_note' || kind === 'takealot_courier' || kind === 'tkl') {
        let lines = [];
        try { lines = docLines(data); } catch (e) { lines = []; }
        parsed.push({ name, data, kind, pages: [], po: '', tkl: kind === 'tkl' ? name.replace(/\.pdf$/i, '') : '', skip: true, lines });
        continue;
      }
      let objs;
      try { objs = LC.parseObjects(data); } catch (e) { errors.push({ src: name, error: String(e) }); continue; }
      const pages = LC.getPageNumbers(objs);
      if (!pages.length) { errors.push({ src: name, error: '未找到页面对象' }); continue; }
      const pageInfos = [], fullText = [];
      for (const pn of pages) {
        const cm = /\/Contents\s+(\d+)\s+\d+\s+R/.exec(LC.bytesToLatin1(objs[pn].dict));
        const content = cm ? LC.decodeStream(objs[cm[1]].dict, objs[cm[1]].stream) : new Uint8Array(0);
        pageInfos.push({ pn, content, mb: LC.getMediaBox(objs[pn].dict) });
        fullText.push(pageText(content, objs));
      }
      const text = fullText.join(' ');
      if (kind === 'other' && text.indexOf('Booking Confirmation') >= 0) {
        let lines = [];
        try {
          const fonts = LC.buildFonts(objs);
          lines = pageInfos.map(pi => LC.linesOf(LC.pageRuns(pi.content, objs, fonts)));
        } catch (e) { lines = []; }
        parsed.push({ name, data, kind: 'tkl', pages: [], po: '', tkl: name.replace(/\.pdf$/i, ''), skip: true, lines });
        continue;
      }
      const po = extractPo(text);
      parsed.push({ name, data, objs, kind, pages: pageInfos, po, tkl: '', skip: false });
      if (po) poMap[name] = po;
    }
    if (!parsed.length) return { ok: false, error: '没有可处理的 PDF', outputs, errors, sources };

    const pos = parsed.filter(p => p.po).map(p => p.po);
    const pref = parsed.filter(p => p.kind === 'shipping_labels' && p.po).map(p => p.po);
    let po = pref.length ? pref[0] : '';
    if (!po && pos.length) {
      const cnt = {};
      pos.forEach(x => cnt[x] = (cnt[x] || 0) + 1);
      po = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0];
    }
    if (!po) {
      for (const p of parsed) {
        if (p.skip) {
          const txt = (p.lines || []).map(pg => pg.map(l => l.text).join(' ')).join(' ');
          po = extractPo(txt);
          if (po) break;
        }
      }
    }
    if (!po) {
      for (const p of parsed) {
        const m = /PO[_\- ]?(\d{6,12})/i.exec(p.name);
        if (m) { po = m[1]; break; }
      }
    }
    if (!po) return { ok: false, error: '未能从文件中识别 PO Number', outputs, errors, sources };

    function writeOut(filename, bytes, meta, pages) {
      const key = filename.toLowerCase();
      if (seenHash[key]) return;
      seenHash[key] = true;
      outputs.push({ po, name: filename, bytes, pages: pages === undefined ? 1 : pages, folder: po, ...meta });
    }

    for (const p of parsed) {
      const name = p.name, data = p.data, objs = p.objs, kind = p.kind;
      try {
        if (p.skip) {
          const outName = kind === 'tkl' ? po + '_' + p.tkl + '.pdf' : po + '_' + kind + '.pdf';
          writeOut(outName, data, { type: kind, renamed: true }, 0);
        } else if (kind === 'product_labels') {
          const order = [], seenCode = {};
          for (const pi of p.pages) {
            for (const lab of parseProductLabels(pi.content)) {
              if (seenCode[lab.code]) continue;
              seenCode[lab.code] = true;
              order.push({ code: lab.code, pn: pi.pn, box: lab.box });
            }
          }
          for (const it of order) {
            const blob = buildSinglePagePdf(data, it.pn, it.box);
            writeOut(it.code + '_product_labels.pdf', blob, { type: 'product_labels', barcode: it.code }, 1);
          }
        } else if (kind === 'shipping_labels') {
          const boxes = {};
          for (const pi of p.pages) boxes[pi.pn] = autoBox(pi.content, pi.mb);
          writeOut(po + '_shipping_labels.pdf', cropAllPagesPdf(data, objs, boxes), { type: kind }, p.pages.length);
        } else {
          const boxes = {};
          for (const pi of p.pages) boxes[pi.pn] = autoBox(pi.content, pi.mb);
          const stem = name.replace(/\.pdf$/i, '');
          writeOut(po + '_' + stem + '.pdf', cropAllPagesPdf(data, objs, boxes), { type: 'other' }, p.pages.length);
        }
      } catch (e) { errors.push({ src: name, error: String(e) }); }
    }

    // 汇总 txt（含编码匹配扩展字段）
    try {
      const res = LC.buildSummary(po, parsed, options.matchRows || []);
      if (res && res.text) {
        const txtName = po + '_送仓信息.txt';
        const bytes = new TextEncoder().encode('\ufeff' + res.text);
        outputs.push({ po, name: txtName, bytes, pages: 0, folder: po, type: 'info_txt' });
        return { ok: true, po, outputs, errors, sources, summary: res };
      }
      return { ok: true, po, outputs, errors, sources, summary: { text: '', matched: 0, total: 0 } };
    } catch (e) {
      errors.push({ src: 'summary', error: String(e) });
      return { ok: true, po, outputs, errors, sources, summary: { text: '', matched: 0, total: 0 } };
    }
  }

  Object.assign(LC, { PAD: () => PAD, processBatch, docLines, classify, extractPo, mergePdfs, buildSinglePagePdf });
})(window);
