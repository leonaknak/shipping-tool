/* 跨境工作台 · 统一顶部导航（快速切换所有工具）
 * 用法：在任一工具页面 </body> 前加 <script src="./toolbox-nav.js"></script>（子目录用 ../toolbox-nav.js）
 */
(function () {
  'use strict';

  var script = document.currentScript;
  var BASE = script ? new URL('./', script.src).href : new URL('./', location.href).href;
  window.TOOLBOX_BASE = BASE;

  // 被「跨境工作台」用 iframe 内嵌时：不显示顶部导航（工作台左侧已有完整导航），并去掉为顶部导航预留的空白
  function isEmbedded() {
    if (window.self !== window.top) return true;
    return /(?:^|[?&])embed=1(?:&|$)/.test(location.search || '');
  }
  if (isEmbedded()) {
    try { document.documentElement.classList.add('tbn-embed'); } catch (e) { /* ignore */ }
    return;
  }

  var TOOLS = [
    { id: 'ops', label: '跨境工作台', icon: '🧮', href: 'tkl-ops/index.html', pat: /\/tkl-ops(\/|$)/ },
    { id: 'profit', label: '利润快算', icon: '💰', href: 'tkl-profit.html', pat: /tkl-profit\.html$/ },
    { id: 'label', label: '标签裁剪', icon: '✂️', href: 'tkl-label-crop/index.html', pat: /\/tkl-label-crop(\/|$)/ },
    { id: 'rate', label: '汇率换算', icon: '💱', href: 'currency-converter.html', pat: /currency-converter\.html$/ },
    { id: 'clock', label: '世界时间', icon: '🌍', href: 'world-clock.html', pat: /world-clock\.html$/ },
    { id: 'link', label: '转换链接', icon: '🔗', href: 'link-converter.html', pat: /link-converter\.html$/ },
  ];
  var HOME_HREF = 'tkl-ops/index.html';
  var SETTINGS_HREF = 'toolbox-settings.html';

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function rightHtml() {
    var auth = window.ToolboxAuth;
    var u = (auth && typeof auth.session === 'function') ? auth.session() : null;
    var path = location.pathname;
    var onSettings = /toolbox-settings\.html$/.test(path);
    var html = '<a class="tbn-ictl' + (onSettings ? ' active' : '') + '" href="' + BASE + SETTINGS_HREF + '" title="账号与密码设置">' +
      '<span>⚙️</span><span class="tbn-txt">账号设置</span></a>';
    if (u) {
      var uname = u.name || u.phone;
      var ulabel = uname;
      if (u.role === 'admin' && uname !== '管理员') ulabel = uname + ' · 管理员';
      html += '<span class="tbn-ictl" title="当前登录账号：' + esc(u.phone) + '"><span>👤</span>' +
        '<span class="tbn-txt">' + esc(ulabel) + '</span></span>';
      html += '<button class="tbn-ictl tbn-out" type="button" id="tbnLogout" title="退出登录"><span>↩</span><span class="tbn-txt">退出</span></button>';
    }
    return html;
  }

  function mount() {
    if (document.getElementById('tbnBar')) return;
    var path = location.pathname;
    var links = TOOLS.map(function (t) {
      var active = t.pat.test(path) ? ' active' : '';
      return '<a class="tbn-link' + active + '" href="' + BASE + t.href + '" title="' + t.label + '">' +
        '<span class="tbn-ico">' + t.icon + '</span><span>' + t.label + '</span></a>';
    }).join('');
    var onHome = /\/tkl-ops(\/|$)/.test(path) || /tools\.html$/.test(path) || /\/shipping-tool\/?$/.test(path);
    var bar = document.createElement('div');
    bar.id = 'tbnBar';
    bar.setAttribute('role', 'navigation');
    bar.innerHTML =
      '<a class="tbn-brand' + (onHome ? ' active' : '') + '" href="' + BASE + HOME_HREF + '" title="返回跨境工作台">🧮 <span>跨境工作台</span></a>' +
      '<span class="tbn-sep"></span>' +
      '<div class="tbn-links">' + links + '</div>' +
      '<div class="tbn-right" id="tbnRight">' + rightHtml() + '</div>';
    document.body.insertBefore(bar, document.body.firstChild);
    document.body.classList.add('tbn-has-nav');
    bindRight();
  }

  function bindRight() {
    var right = document.getElementById('tbnRight');
    if (!right) return;
    var out = document.getElementById('tbnLogout');
    if (out) {
      out.addEventListener('click', function () {
        if (window.ToolboxAuth && window.ToolboxAuth.logout) window.ToolboxAuth.logout();
      });
    }
  }

  function repaintRight() {
    var right = document.getElementById('tbnRight');
    if (!right) return;
    right.innerHTML = rightHtml();
    bindRight();
  }

  // 把导航条实际高度写到 --tbn-h，页面用 padding-top:var(--tbn-h) 让位（手机端导航换行时自动适配）
  function syncHeight() {
    var bar = document.getElementById('tbnBar');
    if (!bar) return;
    var h = Math.ceil(bar.getBoundingClientRect().height) || 48;
    document.documentElement.style.setProperty('--tbn-h', h + 'px');
  }

  // 手机端工具胶囊横向可滑动：把当前所在工具滚到中间，方便一眼看到
  function centerActive() {
    var links = document.querySelector('#tbnBar .tbn-links');
    var act = links && links.querySelector('.tbn-link.active');
    if (!links || !act) return;
    if (links.scrollWidth <= links.clientWidth + 1) return;
    var lr = links.getBoundingClientRect();
    var ar = act.getBoundingClientRect();
    links.scrollLeft += (ar.left + ar.width / 2) - (lr.left + lr.width / 2);
  }

  function boot() {
    mount();
    syncHeight();
    centerActive();
    window.addEventListener('resize', syncHeight);
    if (window.ResizeObserver) {
      var bar = document.getElementById('tbnBar');
      if (bar) new ResizeObserver(syncHeight).observe(bar);
    }
    document.addEventListener('toolbox:auth-change', function () { repaintRight(); syncHeight(); });
    window.addEventListener('storage', repaintRight);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
