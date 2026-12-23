/* 网页版交互：拖放、目录授权写入、编码匹配表持久化 */
(function (global) {
  'use strict';
  const LC = global.LC;
  const $ = id => document.getElementById(id);
  const LS_ROWS = 'lc_match_rows_v1', LS_DATE = 'lc_match_date_v1', LS_NAME = 'lc_match_name_v1';

  let dirHandle = null;
  let saveMode = 'desktop';
  let desktopPath = '';
  let matchRows = [];
  let queue = [];
  let lastOutputs = null;
  let lastPo = '';
  let lastSavedDir = '';
  let busy = false;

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
        const tx = r.result.transaction('kv', action === 'set' ? 'readwrite' : 'readonly');
        const st = tx.objectStore('kv');
        const req = action === 'set' ? st.put(value, key) : st.get(key);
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
    const secure = window.isSecureContext;
    $('btnUseDesktop').hidden = !hasDesktop;
    $('btnPickDir').textContent = hasDesktop ? '选择其他文件夹' : '选择输出文件夹';
    $('dirNote').textContent = hasDesktop
      ? 'Chrome 禁止网页授权整个桌面（含 desktop.ini 系统文件），桌面保存走本机 127.0.0.1 服务，文件不外传'
      : (secure
        ? '云端版：文件只在本机浏览器处理，不上传服务器。点「选择文件夹」授权后按 PO 写入（Chrome 不允许选桌面/文档根目录，请选其下的子文件夹），或直接下载全部 ZIP'
        : '当前为 HTTP 访问，浏览器不开放文件夹授权；处理完成后点「下载全部 ZIP」保存到本机，文件不上传服务器');
    if (saveMode === 'desktop' && hasDesktop) {
      $('dirName').textContent = '桌面 · ' + desktopPath;
      $('dirStatus').hidden = false;
      $('dirStatus').textContent = '本机直存 · 无需浏览器授权';
      $('btnUseDesktop').className = 'btn btn-primary';
      $('btnPickDir').className = 'btn btn-outline';
    } else if (saveMode === 'handle' && dirHandle) {
      $('dirName').textContent = dirHandle.name;
      $('dirStatus').hidden = false;
      $('dirStatus').textContent = '已授权 · 可直接写入';
      $('btnUseDesktop').className = 'btn btn-outline';
      $('btnPickDir').className = 'btn btn-primary';
    } else {
      $('dirName').textContent = '尚未选择保存文件夹';
      $('dirStatus').hidden = true;
      $('btnUseDesktop').className = 'btn btn-outline';
      $('btnPickDir').className = 'btn btn-primary';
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

  function renderOutputs(res, saved) {
    $('valPo').textContent = res.po || '—';
    $('valWh').textContent = res.summary && res.summary.warehouse ? '目标仓 ' + res.summary.warehouse : '目标仓';
    $('valFiles').textContent = String(res.outputs.length);
    const m = res.summary || {};
    $('valMatch').textContent = (m.matched || 0) + '/' + (m.total || 0);
    lastOutputs = res.outputs || [];
    lastPo = res.po || '';
    const actBtn = $('btnZipAll');
    actBtn.hidden = !lastOutputs.length;
    if (lastSavedDir) {
      actBtn.textContent = '打开文件夹';
      actBtn.dataset.act = 'open';
      actBtn.title = lastSavedDir;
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
      ? ('目录：' + (saveMode === 'desktop' ? '桌面' : dirHandle.name) + ' / ' + res.po)
      : '未写入文件夹，可逐项下载或打包 ZIP';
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
      lastSavedDir = '';
      if (saveMode === 'desktop' && desktopPath) {
        try {
          const files = res.outputs.map(o => ({ name: o.name, data: toBase64(o.bytes) }));
          const r = await fetch('api/save', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ base: 'desktop', po: res.po, files })
          });
          const j = await r.json();
          if (!j.ok) throw new Error(j.error || '本机服务写入失败');
          saved = true;
          lastSavedDir = j.dir || '';
        } catch (e) {
          $('warnBox').hidden = false;
          $('warnBox').innerHTML = '<strong>写入桌面失败</strong><span>' + String(e) + '</span>';
        }
      } else if (dirHandle) {
        try {
          const perm = await dirHandle.queryPermission({ mode: 'readwrite' });
          if (perm !== 'granted') await dirHandle.requestPermission({ mode: 'readwrite' });
          const poDir = await dirHandle.getDirectoryHandle(res.po, { create: true });
          for (const o of res.outputs) {
            const fh = await poDir.getFileHandle(o.name, { create: true });
            const w = await fh.createWritable();
            await w.write(new Blob([o.bytes]));
            await w.close();
          }
          saved = true;
        } catch (e) {
          $('warnBox').hidden = false;
          $('warnBox').innerHTML = '<strong>写入失败</strong><span>' + String(e) + '</span>';
        }
      } else {
        $('warnBox').hidden = false;
        $('warnBox').innerHTML = '<strong>尚未选择保存文件夹</strong> 文件已生成，可点「下载全部 ZIP」一次性保存到本机，或点「选择输出文件夹」授权后重拖。';
      }
      $('progressBar').style.width = '100%';
      renderOutputs(res, saved);
      const m = res.summary || {};
      const where = (saveMode === 'desktop' ? '桌面' : dirHandle.name) + '/' + res.po;
      const text = saved
        ? '完成：' + res.outputs.length + ' 个文件已写入 ' + where
          + '（编码匹配 ' + (m.matched || 0) + '/' + (m.total || 0) + '）'
        : '完成：' + res.outputs.length + ' 个文件已生成（编码匹配 ' + (m.matched || 0) + '/' + (m.total || 0) + '）';
      status(text, 'green');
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

  async function fileEntries(items) {
    const out = [];
    function readEntry(entry, path) {
      return new Promise(resolve => {
        if (entry.isFile) {
          entry.file(f => {
            f.arrayBuffer().then(ab => {
              const name = path ? path + '/' + f.name : f.name;
              out.push({ name, bytes: new Uint8Array(ab) });
              resolve();
            });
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
    let items = [];
    if (dataTransferItems && dataTransferItems.length) {
      items = await fileEntries(dataTransferItems);
    }
    if (!items.length) {
      for (const f of fileList) {
        items.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
      }
    }
    items = items.filter(x => /\.pdf$/i.test(x.name));
    if (!items.length) { toast('没有找到 PDF 文件', true); return; }
    queue.push(...items);
    updateQueueView();
    $('warnBox').hidden = true;
    status('已加入 ' + items.length + ' 个文件，正在处理…', 'blue');
    processQueue();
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
    dz.addEventListener('click', () => $('fileInput').click());
    $('btnPick').addEventListener('click', () => $('fileInput').click());
    $('fileInput').addEventListener('change', e => {
      addFiles(e.target.files, null).finally(() => { e.target.value = ''; });
    });
    $('btnClear').addEventListener('click', () => {
      queue = []; updateQueueView();
      $('outTable').hidden = true;
      lastOutputs = null; lastPo = ''; lastSavedDir = '';
      $('btnZipAll').hidden = true;
      $('outBody').innerHTML = '';
      $('warnBox').hidden = true;
      $('valPo').textContent = '—'; $('valFiles').textContent = '0'; $('valMatch').textContent = '0/0';
      $('outHint').textContent = '';
      status('拖入 4 个文件即自动处理', '');
    });

    $('btnZipAll').addEventListener('click', async () => {
      if (!lastOutputs || !lastOutputs.length) { toast('暂无可下载的文件', true); return; }
      if ($('btnZipAll').dataset.act === 'open' && lastSavedDir) {
        try {
          const r = await fetch('api/open', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ dir: lastSavedDir })
          });
          const j = await r.json();
          if (!j.ok) throw new Error(j.error || '本机服务打开失败');
          toast('已打开文件夹：' + lastSavedDir);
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
      toast('输出位置：桌面 / {PO}');
    });

    $('btnPickDir').addEventListener('click', async () => {
      try {
        let h;
        try { h = await showDirectoryPicker({ mode: 'readwrite' }); }
        catch (e) {
          if (e.name === 'AbortError') return;
          toast('无法授权该目录，桌面请直接用「直接保存到桌面」', true);
          return;
        }
        dirHandle = h;
        saveMode = 'handle';
        await idb('set', 'outDir', h);
        renderDirInfo();
        toast('已选择输出目录：' + h.name);
      } catch (e) {
        if (e.name !== 'AbortError') toast('选择目录失败：' + String(e), true);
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
      if (h) {
        const p = await h.queryPermission({ mode: 'readwrite' });
        if (p === 'granted') {
          dirHandle = h;
          if (!desktopPath) saveMode = 'handle';
        }
      }
    } catch (e) { /* IndexedDB 不可用时不影响处理 */ }
    renderDirInfo();
    bind();
    $('resultHint').textContent = matchRows.length ? '编码表 ' + matchRows.length + ' 条已就绪' : '等待拖入文件';
  }

  document.addEventListener('DOMContentLoaded', init);
})(window);
