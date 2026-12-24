/* 网页版交互：拖放、目录授权写入、编码匹配表持久化 */
(function (global) {
  'use strict';
  const LC = global.LC;
  const $ = id => document.getElementById(id);
  const LS_ROWS = 'lc_match_rows_v1', LS_DATE = 'lc_match_date_v1', LS_NAME = 'lc_match_name_v1';
  const SAFE_URL = 'https://leonaknak.github.io/shipping-tool/tkl-label-crop/';

  let dirHandle = null;
  let dirPerm = '';           // granted / prompt / denied
  let saveMode = 'none';      // desktop / handle / none
  let desktopPath = '';
  let matchRows = [];
  let queue = [];
  let lastOutputs = null;
  let lastPo = '';
  let lastSavedKind = '';     // desktop / handle
  let lastSavedWhere = '';
  let pendingRes = null;      // 等待点一下授权后补写的批次
  let pendingFiles = null;    // 补写批次对应的源 PDF 列表
  let lastFailedSources = null; // 自动删源失败的文件，供用户点击按钮补删
  let busy = false;

  function canPickDir() {
    return window.isSecureContext && typeof window.showDirectoryPicker === 'function';
  }

  function toBase64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(s);
  }

  function toast(msg, isError) {
    const el = $('toast');
    el.textContent = msg;
    el.className = 'toast show' + (isError ? ' error' : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.className = 'toast'; }, 3200);
  }

  function status(text, cls) {
    $('statusText').textContent = text;
    $('statusBar').className = 'pf-pass ' + (cls || '');
  }

  function idb(action, key, value) {
    return new Promise((resolve, reject) => {
      const r = indexedDB.open('lc_web_store', 1);
      r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('kv')) r.result.createObjectStore('kv'); };
      r.onerror = () => reject(r.error);
      r.onsuccess = () => {
        const tx = r.result.transaction('kv', action === 'get' ? 'readonly' : 'readwrite');
        const st = tx.objectStore('kv');
        const req = action === 'get' ? st.get(key) : (action === 'del' ? st.delete(key) : st.put(value, key));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      };
    });
  }

  function nowStr() {
    const d = new Date();
    const p = n => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function renderMatchInfo() {
    const date = localStorage.getItem(LS_DATE) || '';
    const name = localStorage.getItem(LS_NAME) || '编码匹配表.xlsx';
    $('mapName').textContent = name;
    if (matchRows.length) {
      $('mapMeta').textContent = '已加载 ' + matchRows.length + ' 条 ERP 编码映射';
      $('mapDate').hidden = false;
      $('mapDate').textContent = '最后上传：' + (date || '本次会话');
    } else {
      $('mapMeta').textContent = '尚未上传 · 未匹配时新增字段输出「未登记」';
      $('mapDate').hidden = true;
    }
  }

  function renderDirInfo() {
    const hasDesktop = !!desktopPath;
    const pickable = canPickDir();
    const show = (id, on) => { $(id).hidden = !on; };
    const primary = (id, on) => { $(id).className = on ? 'btn btn-primary' : 'btn btn-outline'; };

    show('btnGrant', false);
    show('btnUseDesktop', false);
    show('btnOpenSafe', false);
    show('btnPickDir', true);
    $('dirStatus').hidden = true;
    $('dirStatus').style.color = '';

    if (saveMode === 'desktop' && hasDesktop) {
      $('dirName').textContent = '桌面 · ' + desktopPath;
      $('dirStatus').hidden = false;
      $('dirStatus').textContent = '✓ 本机直存 · 以后自动建 {PO} 文件夹';
      $('btnPickDir').textContent = '改存到其他文件夹';
      primary('btnPickDir', false);
      $('dirNote').textContent = '拖入 PDF 自动在桌面新建 {PO} 文件夹写入，同一 PO 覆盖同名文件。';
    } else if (saveMode === 'handle' && dirHandle) {
      $('dirName').textContent = dirHandle.name;
      $('dirStatus').hidden = false;
      if (dirPerm === 'granted') {
        $('dirStatus').textContent = '✓ 已记住 · 以后自动写入 ' + dirHandle.name + '\\{PO}';
      } else {
        $('dirStatus').textContent = '已记住，点一下「启用保存」即可继续用';
        $('dirStatus').style.color = 'var(--amber)';
        show('btnGrant', true);
        primary('btnGrant', true);
        $('btnGrant').className = 'btn btn-primary lc-pulse';
        $('btnGrant').textContent = '启用保存（点一下 · 补写刚才的结果）';
      }
      $('btnPickDir').textContent = '更换文件夹';
      primary('btnPickDir', false);
      if (hasDesktop) { show('btnUseDesktop', true); $('btnUseDesktop').textContent = '改存到桌面'; }
      $('dirNote').textContent = '以后拖入 PDF 自动在「' + dirHandle.name + '」里新建 {PO} 文件夹写入，不用再选。';
    } else if (pickable) {
      $('dirName').textContent = '尚未设置保存文件夹';
      $('btnPickDir').textContent = '设置保存文件夹（只需一次）';
      primary('btnPickDir', true);
      if (hasDesktop) { show('btnUseDesktop', true); $('btnUseDesktop').textContent = '直接保存到桌面'; }
      $('dirNote').textContent = '① 点按钮，选一个文件夹（建议先在桌面新建一个文件夹，如 PO）；② 浏览器弹窗里选「每次访问时允许」。以后拖入 PDF 就自动在这个文件夹里建 {PO} 子文件夹。';
    } else {
      // HTTP 地址：浏览器不开放本地文件夹写入
      $('dirName').textContent = '当前 http:// 地址无法自动保存到文件夹';
      show('btnPickDir', false);
      show('btnOpenSafe', true);
      $('dirNote').textContent = '浏览器只允许 https 地址写入本地文件夹（安全限制）。点「打开安全版」是同一个工具，在那边设置一次文件夹就能自动保存；也可以直接拖入文件，用「下载全部 ZIP」保存。';
    }
  }

  function updateQueueView() {
    $('fileCount').textContent = queue.length + ' 个待处理';
    const box = $('inputList');
    box.innerHTML = '';
    if (!queue.length) return;
    const list = document.createElement('div');
    list.className = 'table-scroll';
    list.style.marginBottom = '12px';
    list.innerHTML = '<table class="table"><thead><tr><th>待处理文件</th><th>大小</th></tr></thead><tbody></tbody></table>';
    const tb = list.querySelector('tbody');
    queue.forEach(f => {
      const tr = document.createElement('tr');
      const td1 = document.createElement('td');
      td1.className = 'sku';
      td1.textContent = f.name;
      const td2 = document.createElement('td');
      td2.className = 'muted';
      td2.textContent = (f.bytes.length / 1024).toFixed(1) + ' KB';
      tr.appendChild(td1); tr.appendChild(td2);
      tb.appendChild(tr);
    });
    box.appendChild(list);
  }

  const LS_DEL_SRC = 'lc_del_src_v1';

  function renderMatchNote(res) {
    const box = $('matchNote');
    const m = res.summary || {};
    if (!m.total) { box.hidden = true; return; }
    const fuzzy = m.fuzzy || 0;
    const un = m.unmatched || [];
    let html = '编码匹配：精确 ' + (m.exact || 0) + ' 条 · 写法容错 ' + fuzzy + ' 条 · 未登记 ' + un.length + ' 条';
    if (fuzzy) {
      const fl = (m.rows || []).filter(r => r.via === '写法容错').slice(0, 8)
        .map(r => r.sku + ' → ' + r.matchedCode);
      html += '<div class="lc-note-sub">写法容错命中（同一产品、SKU 写法不同）：' + fl.join('；') + '</div>';
    }
    if (un.length) {
      html += '<div class="lc-note-sub">未登记 SKU：' + un.slice(0, 15).join('、')
        + (un.length > 15 ? ' 等' : '') + '（在编码匹配表补充对应店铺编码列后重新上传即可）</div>';
    }
    box.innerHTML = html;
    box.hidden = false;
  }

  function renderOutputs(res, saved) {
    $('valPo').textContent = res.po || '—';
    $('valWh').textContent = res.summary && res.summary.warehouse ? '目标仓 ' + res.summary.warehouse : '目标仓';
    $('valFiles').textContent = String(res.outputs.length);
    const m = res.summary || {};
    $('valMatch').textContent = (m.matched || 0) + '/' + (m.total || 0);
    renderMatchNote(res);
    lastOutputs = res.outputs || [];
    lastPo = res.po || '';
    const actBtn = $('btnZipAll');
    actBtn.hidden = !lastOutputs.length;
    if (saved && lastSavedKind === 'desktop') {
      actBtn.textContent = '打开文件夹';
      actBtn.dataset.act = 'open';
      actBtn.title = lastSavedWhere;
    } else {
      actBtn.textContent = '下载全部 ZIP';
      actBtn.dataset.act = 'zip';
      actBtn.title = '';
    }
    const tb = $('outBody');
    tb.innerHTML = '';
    $('outTable').hidden = !res.outputs.length;
    const typeName = { product_labels: '产品标签', shipping_labels: '送仓标签', shipping_note: '仅改名',
                       takealot_courier: '仅改名', tkl: '仅改名', other: '裁剪', info_txt: '汇总' };
    for (const o of res.outputs) {
      const tr = document.createElement('tr');
      const tdName = document.createElement('td');
      tdName.className = 'sku';
      tdName.textContent = o.name;
      const tdType = document.createElement('td');
      tdType.textContent = typeName[o.type] || o.type;
      const tdPages = document.createElement('td');
      tdPages.textContent = o.pages > 0 ? o.pages + ' 页' : (o.type === 'info_txt' ? '—' : '仅改名');
      const tdSt = document.createElement('td');
      if (saved) tdSt.innerHTML = '<span class="badge badge-green">已写入</span>';
      else {
        const a = document.createElement('a');
        a.className = 'badge badge-blue';
        a.href = URL.createObjectURL(new Blob([o.bytes]));
        a.download = o.name;
        a.textContent = '点击下载';
        tdSt.appendChild(a);
      }
      tr.append(tdName, tdType, tdPages, tdSt);
      tb.appendChild(tr);
    }
    $('outHint').textContent = saved
      ? ('已保存到：' + lastSavedWhere)
      : '未写入文件夹，可逐项下载或打包 ZIP';
  }

  function fsErrorInfo(e) {
    const nm = (e && e.name) || '';
    if (nm === 'NotFoundError') return { ok: false, stale: true, error: '原保存文件夹已被移动、改名或删除' };
    if (nm === 'NotAllowedError' || nm === 'NoModificationAllowedError' || nm === 'SecurityError') {
      return { ok: false, denied: true, error: '浏览器或系统拒绝写入该文件夹' };
    }
    return { ok: false, error: String((e && e.message) || e) };
  }

  /* 写入已记住的文件夹：不存在 {PO} 子文件夹时自动新建；interactive=true 时允许弹权限确认 */
  async function writeToHandle(res, interactive) {
    if (!dirHandle) return { ok: false, needGrant: true };
    let perm;
    try { perm = await dirHandle.queryPermission({ mode: 'readwrite' }); }
    catch (e) { return { ok: false, stale: true, error: '记住的文件夹句柄已失效' }; }
    if (perm !== 'granted' && interactive) {
      try { perm = await dirHandle.requestPermission({ mode: 'readwrite' }); }
      catch (e) { perm = 'prompt'; }
    }
    dirPerm = perm;
    if (perm !== 'granted') return { ok: false, needGrant: true };
    let created = false, poDir = null;
    try {
      try { poDir = await dirHandle.getDirectoryHandle(res.po); }
      catch (e) {
        if (e && e.name === 'NotFoundError') { created = true; poDir = await dirHandle.getDirectoryHandle(res.po, { create: true }); }
        else throw e;
      }
    } catch (e) { return fsErrorInfo(e); }
    let wrote = 0;
    try {
      for (const o of res.outputs) {
        const fh = await poDir.getFileHandle(o.name, { create: true });
        const w = await fh.createWritable();
        await w.write(new Blob([o.bytes]));
        await w.close();
        wrote++;
      }
    } catch (e) {
      const info = fsErrorInfo(e);
      info.partial = wrote;
      return info;
    }
    return { ok: true, created, wrote };
  }

  async function processQueue() {
    if (busy || !queue.length) return;
    busy = true;
    const files = queue.splice(0, queue.length);
    updateQueueView();
    $('progressWrap').hidden = false;
    $('progressBar').style.width = '35%';
    status('正在解析与裁剪 ' + files.length + ' 个文件…', 'blue');
    try {
      const res = LC.processBatch(files, { matchRows, pad: 3.4 });
      $('progressBar').style.width = '65%';
      if (!res.ok) {
        status(res.error || '处理失败', 'red');
        toast(res.error || '处理失败', true);
        return;
      }
      let saved = false;
      let needGrant = false, staleHandle = false, saveCreated = false;
      lastSavedKind = ''; lastSavedWhere = ''; pendingRes = null; pendingFiles = null;
      if (saveMode === 'desktop' && desktopPath) {
        try {
          const filesPayload = res.outputs.map(o => ({ name: o.name, data: toBase64(o.bytes) }));
          const r = await fetch('api/save', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ base: 'desktop', po: res.po, files: filesPayload })
          });
          const j = await r.json();
          if (!j.ok) throw new Error(j.error || '本机服务写入失败');
          saved = true;
          lastSavedKind = 'desktop';
          lastSavedWhere = j.dir || ('桌面\\' + res.po);
          saveCreated = !!j.created;
        } catch (e) {
          $('warnBox').hidden = false;
          $('warnBox').innerHTML = '<strong>写入桌面失败</strong><span>' + String(e) + '</span>';
        }
      } else if (saveMode === 'handle' && dirHandle) {
        try {
          const r = await writeToHandle(res, true);
          if (r.ok) {
            saved = true;
            lastSavedKind = 'handle';
            lastSavedWhere = dirHandle.name + '\\' + res.po;
            saveCreated = !!r.created;
          } else if (r.needGrant) {
            needGrant = true;
            pendingRes = res;
            pendingFiles = files;
            renderDirInfo();
            $('warnBox').hidden = false;
            $('warnBox').innerHTML = '<strong>还差一次确认</strong> 浏览器要求点一下才允许写入「' + dirHandle.name
              + '」文件夹，点上方「启用保存」后会补写这批结果。以后在弹窗里选「每次访问时允许」就不会再问。';
          } else if (r.stale) {
            staleHandle = true;
            dirHandle = null; dirPerm = ''; saveMode = 'none';
            try { await idb('del', 'outDir'); } catch (e2) { /* ignore */ }
            renderDirInfo();
            $('warnBox').hidden = false;
            $('warnBox').innerHTML = '<strong>原保存文件夹已失效</strong> ' + (r.error || '')
              + '。文件已生成，可点「下载全部 ZIP」保存；点「设置保存文件夹」重新选一次即可恢复自动保存。';
          } else {
            $('warnBox').hidden = false;
            $('warnBox').innerHTML = '<strong>写入文件夹失败</strong> ' + (r.error || '')
              + (r.partial ? '（已写入 ' + r.partial + ' 个，其余未写入）' : '')
              + (r.denied ? '；请确认文件夹不是只读，或换一个文件夹（如桌面\PO）' : '');
          }
        } catch (e) {
          $('warnBox').hidden = false;
          $('warnBox').innerHTML = '<strong>写入失败</strong><span>' + String(e) + '</span>';
        }
      } else {
        $('warnBox').hidden = false;
        $('warnBox').innerHTML = canPickDir()
          ? '<strong>尚未设置保存文件夹</strong> 文件已生成，可点「下载全部 ZIP」一次性保存到本机；点「设置保存文件夹」以后再拖入就会自动落盘。'
          : '<strong>当前 http:// 地址不能自动保存到文件夹</strong> 文件已生成，点「下载全部 ZIP」保存到本机；想设置一次自动保存，点「打开安全版」。';
      }
      $('progressBar').style.width = '100%';
      renderOutputs(res, saved);
      const delNote = saved ? (await deleteAfterSave(files)) : '';
      const m = res.summary || {};
      const base = '（编码匹配 ' + (m.matched || 0) + '/' + (m.total || 0) + '）';
      const text = saved
        ? '完成：' + res.outputs.length + ' 个文件已写入 ' + lastSavedWhere
          + (saveCreated ? '（新建 ' + res.po + ' 文件夹）' : '') + base + delNote
        : (needGrant
          ? '已生成 ' + res.outputs.length + ' 个文件，点「启用保存」后写入文件夹' + base + '；源 PDF 暂时保留'
          : '完成：' + res.outputs.length + ' 个文件已生成' + base + '；源 PDF 保留');
      status(text, saved ? 'green' : (needGrant ? 'blue' : 'green'));
      toast(text);
      if (res.errors && res.errors.length) console.warn('LabelCrop errors:', res.errors);
    } catch (e) {
      status('处理出错：' + String(e), 'red');
      toast('处理出错：' + String(e), true);
      console.error(e);
    } finally {
      $('progressBar').style.width = '0%';
      setTimeout(() => { $('progressWrap').hidden = true; }, 400);
      busy = false;
    }
  }

  /* 读一个文件句柄及其所属目录句柄（删源文件要用） */
  async function readFileHandle(fh, path, parent, out) {
    try {
      const f = await fh.getFile();
      const bytes = new Uint8Array(await f.arrayBuffer());
      const rel = path ? path + '/' + f.name : f.name;
      out.push({ name: rel, bytes, src: { handle: fh, parent: parent || null, fileName: f.name } });
    } catch (e) { /* 单个文件读不到就跳过 */ }
  }

  async function walkDirHandle(dir, path, out) {
    try {
      for await (const [name, h] of dir.entries()) {
        if (h.kind === 'file') await readFileHandle(h, path, dir, out);
        else if (h.kind === 'directory') await walkDirHandle(h, path ? path + '/' + name : name, out);
      }
    } catch (e) { /* 跳过不可读目录 */ }
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  function withTimeout(promise, ms) {
    let t;
    const guard = new Promise((_, reject) => {
      t = setTimeout(() => reject(new DOMException('等待浏览器授权或删除超时', 'TimeoutError')), ms);
    });
    return Promise.race([promise, guard]).finally(() => clearTimeout(t));
  }

  async function askWritePermission(h) {
    try {
      if (typeof h.queryPermission !== 'function') return true;
      let p = await h.queryPermission({ mode: 'readwrite' });
      if (p !== 'granted' && typeof h.requestPermission === 'function') {
        p = await withTimeout(h.requestPermission({ mode: 'readwrite' }), 8000);
      }
      return p === 'granted';
    } catch (e) { return false; }
  }

  /* 拖放获得的文件句柄默认只有读权限；趁用户手势还在，提前请求写权限才能删源 */
  async function ensureSourcesWritable(files) {
    const hs = [];
    const seen = new WeakSet();
    for (const f of files) {
      const h = f.src && f.src.handle;
      if (h && !seen.has(h)) { seen.add(h); hs.push(h); }
    }
    if (!hs.length) return;
    await Promise.all(hs.map(h => askWritePermission(h)));
  }

  /* 保存成功后统一删除本次拖入的源 PDF，并逐文件反馈失败原因 */
  async function deleteAfterSave(files) {
    if (!$('chkDelSrc') || !$('chkDelSrc').checked) return '';
    const withSrc = files.filter(f => f.src);
    const noSrc = files.filter(f => !f.src);
    let note = '';
    const failLines = [];
    if (withSrc.length) {
      const d = await deleteSources(withSrc);
      if (d.ok) note += '；已删除源 PDF ' + d.ok + ' 个';
      if (d.fail) {
        note += '；' + d.fail + ' 个源文件未能删除';
        d.failed.forEach(x => failLines.push(escapeHtml(x.name) + '：' + escapeHtml(x.err)));
      }
    }
    if (noSrc.length) {
      note += '；' + noSrc.length + ' 个源文件未取得删除权限';
      noSrc.forEach(f => failLines.push(escapeHtml(f.name) + '：浏览器未提供删除句柄'));
    }
    if (failLines.length) {
      lastFailedSources = files.filter(f => f.src);
      $('warnBox').hidden = false;
      $('warnBox').innerHTML = '<strong>以下源 PDF 仍在原位置，未自动删除</strong><br>'
        + failLines.join('<br>')
        + (lastFailedSources.length
          ? '<br><button class="btn btn-primary btn-sm" id="btnRetryDel" type="button">再试删除这 ' + lastFailedSources.length + ' 个源 PDF</button>'
            + '<span class="hint">　点一下重新授权并删除，文件仍在原位置</span>'
          : '<br>可手动删除，或点「选择 PDF...」重新添加。');
    } else {
      lastFailedSources = null;
    }
    return note;
  }

  /* 处理成功后删除拖入的源 PDF：优先用父目录 removeEntry，其次用文件句柄 remove() */
  async function deleteSources(files) {
    let ok = 0;
    const failed = [];
    const seenKeys = new Set();
    const seenHandles = new WeakSet();
    const parentIds = new WeakMap();
    let pid = 0;
    for (const f of files) {
      const s = f.src;
      if (!s) { failed.push({ name: f.name, err: '浏览器未提供删除句柄' }); continue; }
      let key = null;
      if (s.parent) {
        if (!parentIds.has(s.parent)) parentIds.set(s.parent, ++pid);
        key = parentIds.get(s.parent) + '|' + s.fileName;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
      } else if (s.handle) {
        if (seenHandles.has(s.handle)) continue;
        seenHandles.add(s.handle);
      } else { failed.push({ name: f.name, err: '无可用删除句柄' }); continue; }

      const attempts = [];
      if (s.parent && typeof s.parent.removeEntry === 'function') {
        attempts.push(() => s.parent.removeEntry(s.fileName));
      }
      if (s.handle && typeof s.handle.remove === 'function') {
        attempts.push(async () => {
          if (typeof s.handle.queryPermission === 'function') {
            const p = await withTimeout(s.handle.queryPermission({ mode: 'readwrite' }), 2000);
            if (p !== 'granted') throw new DOMException('未获得写权限，浏览器拒绝删除', 'NotAllowedError');
          }
          await withTimeout(s.handle.remove(), 6000);
        });
      }
      let done = false, lastErr = '';
      for (const run of attempts) {
        try { await run(); done = true; break; }
        catch (e) {
          if (e && e.name === 'NotFoundError') { done = true; break; }
          lastErr = (e && e.name ? e.name + ': ' : '') + String((e && e.message) || e);
        }
      }
      if (done) ok++;
      else failed.push({ name: f.name, err: lastErr || '浏览器拒绝删除' });
    }
    return { ok, fail: failed.length, failed };
  }

  async function fileEntries(items) {
    const out = [];
    function readEntry(entry, path) {
      return new Promise(resolve => {
        if (entry.isFile) {
          entry.file(f => {
            f.arrayBuffer().then(ab => {
              const name = path ? path + '/' + f.name : f.name;
              out.push({ name, bytes: new Uint8Array(ab), src: null });
              resolve();
            }, () => resolve());
          }, () => resolve());
        } else if (entry.isDirectory) {
          const reader = entry.createReader();
          const all = [];
          function readBatch() {
            reader.readEntries(entries => {
              if (!entries.length) {
                Promise.all(all.map(e => readEntry(e, path ? path + '/' + entry.name : entry.name))).then(resolve);
              } else { all.push(...entries); readBatch(); }
            }, () => resolve());
          }
          readBatch();
        } else resolve();
      });
    }
    const tasks = [];
    for (const it of items) {
      if (it.webkitGetAsEntry) {
        const e = it.webkitGetAsEntry();
        if (e) tasks.push(readEntry(e, ''));
      }
    }
    if (tasks.length) await Promise.all(tasks);
    return out;
  }

  async function addFiles(fileList, dataTransferItems) {
    let out = [];
    // 1) 优先用 File System Handle：能拿到句柄，保存成功后才能删源 PDF
    let handlePromises = null;
    if (dataTransferItems && dataTransferItems.length && typeof dataTransferItems[0].getAsFileSystemHandle === 'function') {
      handlePromises = Array.from(dataTransferItems).map(it => {
        try {
          return Promise.resolve(it.getAsFileSystemHandle()).then(async h => {
            if (h && h.kind === 'file') await askWritePermission(h);
            return h;
          });
        } catch (e) { return Promise.resolve(null); }
      });
    }
    if (handlePromises) {
      const hs = await Promise.all(handlePromises.map(p => p.catch(() => null)));
      for (const h of hs) {
        if (!h) continue;
        if (h.kind === 'file') await readFileHandle(h, '', null, out);
        else if (h.kind === 'directory') await walkDirHandle(h, h.name || '', out);
      }
    }
    // 2) 旧浏览器 / 部分条目未取得句柄时退回 webkitGetAsEntry 补齐（补齐的文件无删除句柄）
    if (dataTransferItems && dataTransferItems.length &&
        (!out.length || (handlePromises && out.length < handlePromises.length))) {
      try {
        const fallback = await fileEntries(dataTransferItems);
        if (!out.length) out = fallback;
        else {
          const has = new Set(out.map(x => x.name));
          for (const e of fallback) if (!has.has(e.name)) out.push(e);
        }
      } catch (e) { if (!out.length) out = []; }
    }
    // 3) 文件选择框：只有 File 对象，没有句柄（无法自动删源）
    if (!out.length && fileList) {
      for (const f of fileList) {
        out.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()), src: null });
      }
    }
    out = out.filter(x => /\.pdf$/i.test(x.name));
    if (!out.length) { toast('没有找到 PDF 文件', true); return; }
    await ensureSourcesWritable(out);
    queue.push(...out);
    updateQueueView();
    $('warnBox').hidden = true;
    status('已加入 ' + out.length + ' 个文件，正在处理…', 'blue');
    processQueue();
  }

  /* 「选择 PDF...」优先用 File System Access API，拿到文件句柄才能保存后自动删源 */
  async function pickFiles() {
    if (typeof window.showOpenFilePicker === 'function') {
      try {
        const hs = await window.showOpenFilePicker({
          multiple: true,
          types: [{ description: 'PDF 文件', accept: { 'application/pdf': ['.pdf'] } }]
        });
        const out = [];
        for (const h of hs) await readFileHandle(h, '', null, out);
        if (!out.length) { toast('没有找到 PDF 文件', true); return; }
        await ensureSourcesWritable(out);
        queue.push(...out);
        updateQueueView();
        $('warnBox').hidden = true;
        status('已加入 ' + out.length + ' 个文件，正在处理…', 'blue');
        processQueue();
        return;
      } catch (e) {
        if (e && e.name === 'AbortError') return;
      }
    }
    $('fileInput').click();
  }

  function bind() {
    const dz = $('dropZone');
    ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => {
      e.preventDefault(); dz.classList.add('drag');
    }));
    ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => {
      e.preventDefault(); dz.classList.remove('drag');
    }));
    dz.addEventListener('drop', e => addFiles(e.dataTransfer.files, e.dataTransfer.items));
    dz.addEventListener('click', () => pickFiles());
    $('btnPick').addEventListener('click', () => pickFiles());
    $('fileInput').addEventListener('change', e => {
      addFiles(e.target.files, null).finally(() => { e.target.value = ''; });
    });
    $('warnBox').addEventListener('click', async e => {
      if (e.target.id !== 'btnRetryDel' || !lastFailedSources) return;
      const files = lastFailedSources;
      e.target.disabled = true;
      e.target.textContent = '正在删除…';
      await ensureSourcesWritable(files);
      const d = await deleteSources(files);
      const base = $('statusText').textContent.split('；已补删源 PDF')[0];
      if (d.fail) {
        $('warnBox').innerHTML = '<strong>以下源 PDF 仍未删除</strong><br>'
          + d.failed.map(x => escapeHtml(x.name) + '：' + escapeHtml(x.err)).join('<br>')
          + '<br>可手动删除，或点「选择 PDF...」重新添加。';
        toast('已补删 ' + d.ok + ' 个，仍有 ' + d.fail + ' 个需手动删除', true);
      } else {
        lastFailedSources = null;
        $('warnBox').hidden = true;
        toast('已补删源 PDF ' + d.ok + ' 个');
      }
      status(base + '；已补删源 PDF ' + d.ok + ' 个', d.fail ? 'blue' : 'green');
    });

    $('btnClear').addEventListener('click', () => {
      queue = []; updateQueueView();
      $('outTable').hidden = true;
      lastOutputs = null; lastPo = ''; lastSavedKind = ''; lastSavedWhere = ''; pendingRes = null; pendingFiles = null; lastFailedSources = null;
      $('btnZipAll').hidden = true;
      $('outBody').innerHTML = '';
      $('matchNote').hidden = true;
      $('warnBox').hidden = true;
      $('valPo').textContent = '—'; $('valFiles').textContent = '0'; $('valMatch').textContent = '0/0';
      $('outHint').textContent = '';
      status('拖入 4 个文件即自动处理', '');
    });

    $('btnZipAll').addEventListener('click', async () => {
      if (!lastOutputs || !lastOutputs.length) { toast('暂无可下载的文件', true); return; }
      if ($('btnZipAll').dataset.act === 'open' && lastSavedWhere) {
        try {
          const r = await fetch('api/open', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ dir: lastSavedWhere })
          });
          const j = await r.json();
          if (!j.ok) throw new Error(j.error || '本机服务打开失败');
          toast('已打开文件夹：' + lastSavedWhere);
        } catch (e) {
          toast('打开文件夹失败：' + String(e), true);
        }
        return;
      }
      try {
        const bytes = LC.makeZip(lastOutputs.map(o => ({ name: o.name, bytes: o.bytes })));
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }));
        a.download = (lastPo || 'Takealot') + '_标签输出.zip';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 15000);
        toast('已打包 ' + lastOutputs.length + ' 个文件');
      } catch (e) {
        toast('打包失败：' + String(e), true);
      }
    });

    $('btnUseDesktop').addEventListener('click', async () => {
      if (!desktopPath) {
        try {
          const r = await fetch('api/desktop');
          const j = await r.json();
          desktopPath = j.desktop || '';
        } catch (e) { desktopPath = ''; }
      }
      if (!desktopPath) { toast('本机服务未就绪，无法直存桌面', true); return; }
      saveMode = 'desktop';
      renderDirInfo();
      toast('输出位置：桌面\\{PO}');
    });

    $('btnOpenSafe').addEventListener('click', () => {
      window.open(SAFE_URL, '_blank', 'noopener');
    });

    $('btnGrant').addEventListener('click', async () => {
      if (!dirHandle) return;
      try {
        const p = await dirHandle.requestPermission({ mode: 'readwrite' });
        dirPerm = p;
        renderDirInfo();
        if (p !== 'granted') { toast('还没拿到授权，可点「更换文件夹」重选', true); return; }
        const res = pendingRes;
        const filesNow = pendingFiles || [];
        pendingRes = null;
        pendingFiles = null;
        if (res) {
          const r = await writeToHandle(res, false);
          if (r.ok) {
            lastSavedKind = 'handle';
            lastSavedWhere = dirHandle.name + '\\' + res.po;
            $('warnBox').hidden = true;
            renderOutputs(res, true);
            const delNote = await deleteAfterSave(filesNow);
            const m = res.summary || {};
            const text = '完成：' + res.outputs.length + ' 个文件已写入 ' + lastSavedWhere
              + '（编码匹配 ' + (m.matched || 0) + '/' + (m.total || 0) + '）' + delNote;
            status(text, 'green');
            toast(text);
          }
        } else {
          toast('已启用：以后拖入 PDF 自动写入 ' + dirHandle.name + '\\{PO}');
        }
      } catch (e) {
        toast('启用失败：' + String(e), true);
      }
    });

    $('btnPickDir').addEventListener('click', async () => {
      if (!canPickDir()) {
        window.open(SAFE_URL, '_blank', 'noopener');
        return;
      }
      try {
        let h;
        try { h = await showDirectoryPicker({ mode: 'readwrite', startIn: 'desktop' }); }
        catch (e) {
          if (e.name === 'AbortError') return;
          toast('桌面根目录不能直接授权：在桌面新建一个文件夹（如 PO），选中它再试', true);
          return;
        }
        dirHandle = h;
        dirPerm = 'granted';
        saveMode = 'handle';
        await idb('set', 'outDir', h);
        renderDirInfo();
        // 换了文件夹，之前待补写的批次作废
        if (pendingRes) {
          pendingRes = null;
          $('warnBox').hidden = true;
        }
        toast('已记住保存位置：' + h.name + ' — 以后自动建 {PO} 文件夹');
      } catch (e) {
        if (e.name !== 'AbortError') toast('选择文件夹失败：' + String(e), true);
      }
    });

    $('btnPickMap').addEventListener('click', () => $('mapInput').click());
    $('mapInput').addEventListener('change', async e => {
      const f = e.target.files[0];
      e.target.value = '';
      if (!f) return;
      try {
        const r = LC.parseMatchTable(await f.arrayBuffer());
        matchRows = r.rows;
        localStorage.setItem(LS_ROWS, JSON.stringify(matchRows));
        localStorage.setItem(LS_DATE, nowStr());
        localStorage.setItem(LS_NAME, f.name);
        renderMatchInfo();
        toast('编码匹配表已加载：' + r.lineCount + ' 条');
      } catch (err) {
        toast('读取编码匹配表失败：' + String(err), true);
      }
    });

    function downloadTemplate() {
      const b = LC.makeTemplateXlsx();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([b], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      a.download = '编码匹配表模板.xlsx';
      a.click();
      toast('模板已下载');
    }
    $('btnTpl').addEventListener('click', e => { e.preventDefault(); downloadTemplate(); });

    const chkDel = $('chkDelSrc');
    if (chkDel) {
      try { chkDel.checked = localStorage.getItem(LS_DEL_SRC) !== '0'; } catch (e) { chkDel.checked = true; }
      chkDel.addEventListener('change', () => {
        try { localStorage.setItem(LS_DEL_SRC, chkDel.checked ? '1' : '0'); } catch (e) { /* ignore */ }
      });
    }

    const btnCopy = $('btnCopyLogic');
    if (btnCopy) btnCopy.addEventListener('click', async () => {
      const txt = $('logicText').textContent;
      let done = false;
      try { await navigator.clipboard.writeText(txt); done = true; } catch (e) { done = false; }
      if (!done) {
        const ta = document.createElement('textarea');
        ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        try { done = document.execCommand('copy'); } catch (e) { done = false; }
        ta.remove();
      }
      toast(done ? '逻辑说明已复制，可直接粘贴给助手' : '复制失败：请手动选中文字复制', !done);
    });
  }

  async function init() {
    try {
      const raw = localStorage.getItem(LS_ROWS);
      if (raw) matchRows = JSON.parse(raw);
    } catch (e) { matchRows = []; }
    renderMatchInfo();
    try {
      const r = await fetch('api/desktop');
      const j = await r.json();
      desktopPath = j.desktop || '';
    } catch (e) { desktopPath = ''; }
    try {
      const h = await idb('get', 'outDir');
      if (h && typeof h.queryPermission === 'function') {
        dirHandle = h;
        try { dirPerm = await h.queryPermission({ mode: 'readwrite' }); } catch (e) { dirPerm = 'prompt'; }
      }
    } catch (e) { /* IndexedDB 不可用时不影响处理 */ }
    if (desktopPath) saveMode = 'desktop';
    else if (dirHandle) saveMode = 'handle';
    else saveMode = 'none';
    renderDirInfo();
    bind();
    $('resultHint').textContent = matchRows.length ? '编码表 ' + matchRows.length + ' 条已就绪' : '等待拖入文件';
  }

  document.addEventListener('DOMContentLoaded', init);
})(window);
