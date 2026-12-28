/* 运营中台 · 前端逻辑（原生 JS，无构建） */
(function () {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const isNum = (v) => typeof v === 'number' && isFinite(v);
  const DASH = '<span class="dim-dash">—</span>';

  function fmt(v, d = 2) {
    if (!isNum(v)) return '';
    return v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  // 金额展示：整数不带 .00，有小数时按实际小数位显示（最多 d 位）
  function fmtAmt(v, d = 2) {
    if (!isNum(v)) return '';
    return Number(v.toFixed(d)).toLocaleString('en-US', { maximumFractionDigits: d });
  }
  // 导出/纯文本金额：同样去尾零，不加千分位（避免破坏 CSV 分隔）
  function amtPlain(v, d = 2) {
    if (!isNum(v)) return '';
    return String(Number(v.toFixed(d)));
  }
  function pct(v, d = 2) {
    if (!isNum(v)) return '';
    return (v * 100).toFixed(d) + '%';
  }
  // 指标颜色分级（绿=安全 蓝=关注 黄棕=提醒 红加粗=警告），阈值来自 C 配置
  function metricThresholds() {
    const m = (state.meta && state.meta.thresholds) || {};
    return m;
  }
  function metricLevel(metric, ratio) {
    const thr = metricThresholds()[metric];
    if (!thr || !isNum(ratio)) return null;
    const c = thr.cuts || [];
    if (c.length < 3) return null;
    const v = ratio * 100;
    if (thr.desc) {
      if (v >= c[0]) return 'green';
      if (v >= c[1]) return 'blue';
      if (v >= c[2]) return 'amber';
      return 'red';
    }
    if (v < c[0]) return 'green';
    if (v < c[1]) return 'blue';
    if (v < c[2]) return 'amber';
    return 'red';
  }
  const LEVEL_CLS = { green: 'pos', blue: 'info', amber: 'mid', red: 'neg neg-bold' };
  const LEVEL_KPI = { green: 'green', blue: 'blue', amber: 'amber', red: 'red' };
  function toneHtml(metric, ratio, text) {
    const lv = metricLevel(metric, ratio);
    return `<span class="${lv ? LEVEL_CLS[lv] : ''}">${text}</span>`;
  }
  function wrapTone(metric, ratio) {
    const lv = metricLevel(metric, ratio);
    const cls = lv ? LEVEL_KPI[lv] : '';
    return { cls, card: lv === 'red' ? 'warn' : '', level: lv };
  }
  function storeName(no) {
    if (!no) return '—';
    const found = (state.stores || []).find((x) => Number(x.store_no) === Number(no));
    return found ? found.store : (Number(no) + '店');
  }
  function lsGet(key, def) {
    try {
      const raw = localStorage.getItem(key);
      return raw == null ? def : JSON.parse(raw);
    } catch (e) { return def; }
  }
  function lsSet(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* ignore */ }
  }

  // ---------------- 在售统计项注册表（可自定义，最多 7 个） ----------------
  const KPI_MAX = 7;
  const KPI_PREF_KEY = 'ops_kpi_store_v1';
  const KPI_DEFAULT = ['on_sale', 'cumulative_qty', 'last30_qty', 'returns_6m_rate', 'sla_rate'];
  const sumOf = (rows, k) => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0);

  const STORE_METRICS = [
    {
      key: 'on_sale', label: '已上架',
      build: (rows) => {
        const n = rows.filter((r) => r.listed).length;
        return {
          val: fmt(n, 0) + '<small class="kpi-unit">款</small>',
          sub: 'Buyable + Not Buyable',
          tip: '当前店铺已上架 SKU 数（offer_export 状态为 Buyable + Not Buyable；已下架不计入、列表不展示）',
        };
      },
    },
    {
      key: 'margin_ready', label: '可算毛利',
      build: (rows) => {
        const n = rows.filter((r) => isNum(r.margin)).length;
        return {
          val: fmt(n, 0) + '<small class="kpi-unit">款</small>',
          sub: `其中 ${rows.length - n} 款缺售价或成本`,
          tip: '同时具备售价R、采购成本、头程与尺寸重量，可算出毛利的产品数',
        };
      },
    },
    {
      key: 'avg_margin', label: '平均毛利率',
      build: (rows) => {
        const list = rows.filter((r) => isNum(r.margin));
        const avg = list.length ? list.reduce((s, r) => s + r.margin, 0) / list.length : null;
        const t = wrapTone('margin', avg);
        return {
          val: isNum(avg) ? pct(avg) : '—',
          sub: '按最低售价R测算',
          cls: t.cls, card: t.card,
          tip: '全部可算毛利产品的毛利率算术平均\n颜色按 C 配置的「指标颜色分级」阈值判定',
        };
      },
    },
    {
      key: 'cumulative_qty', label: '累计销量',
      build: (rows) => ({
        val: fmt(sumOf(rows, 'cumulative_qty'), 0),
        sub: 'sales_report 历史 Qty 合计',
        tip: '该店铺全部 offer_export SKU（Buyable / Not Buyable / Disabled by Seller / Disabled by Takealot）在 sales_report 中的历史 Qty 合计',
      }),
    },
    {
      key: 'last30_qty', label: '近30天销量',
      build: (rows, d) => ({
        val: fmt(sumOf(rows, 'last30_qty'), 0),
        sub: `截至 ${(d.sales_ref || '—').slice(0, 10)}`,
        tip: '最近30天窗口（截至销售数据最新日期）的 sales_report Qty 合计',
      }),
    },
    {
      key: 'returns_6m_qty', label: '近6个月退货数',
      build: (rows) => {
        const v = sumOf(rows, 'returns_6m_qty');
        return {
          val: fmt(v, 0),
          sub: `计入 SLA ${fmt(sumOf(rows, 'sla_returns_qty'), 0)} 件`,
          cls: v > 0 ? 'amber' : '',
          tip: 'Takealot_Returns 近6个月 Qty 合计（含全部退货原因）',
        };
      },
    },
    {
      key: 'returns_6m_rate', label: '近6个月退货率',
      build: (rows) => {
        const ret = sumOf(rows, 'returns_6m_qty');
        const sale = sumOf(rows, 'sales_6m_qty');
        const rate = sale > 0 ? ret / sale : null;
        const t = wrapTone('returns_6m_rate', rate);
        return {
          val: isNum(rate) ? pct(rate) : '—',
          sub: `退货 ${fmt(ret, 0)} ÷ 6个月销量 ${fmt(sale, 0)}`,
          cls: t.cls, card: t.card,
          tip: '近6个月退货数 ÷ 近6个月销量\n颜色按 C 配置的「指标颜色分级」阈值判定',
        };
      },
    },
    {
      key: 'sla_rate', label: 'SLA退货率',
      build: (rows) => {
        const sla = sumOf(rows, 'sla_returns_qty');
        const sale = sumOf(rows, 'sales_6m_qty');
        const rate = sale > 0 ? sla / sale : null;
        const t = wrapTone('sla_rate', rate);
        return {
          val: isNum(rate) ? pct(rate) : '—',
          sub: `SLA ${fmt(sla, 0)} ÷ 6个月销量 ${fmt(sale, 0)}`,
          cls: t.cls, card: t.card,
          tip: 'SLA退货 = Not what I ordered + Defective or damaged 的 Qty ÷ 近6个月销量\n颜色按 C 配置的「指标颜色分级」阈值判定（默认 <5% 绿、5-6% 蓝、6-7% 黄棕、≥7% 红加粗）',
        };
      },
    },
    {
      key: 'presale', label: '预售中SKU',
      build: (rows) => {
        const n = rows.filter((r) => r.inv_status === '预售中').length;
        return {
          val: fmt(n, 0) + '<small class="kpi-unit">款</small>',
          sub: '官方仓库存为 0 且店铺库存 > 0',
          cls: n > 0 ? 'amber' : '',
          tip: 'Stock at Takealot Total = 0 且 My SoH > 0，即预售中',
        };
      },
    },
    {
      key: 'official', label: '官方寄售SKU',
      build: (rows) => {
        const n = rows.filter((r) => r.inv_status === '官方寄售').length;
        return {
          val: fmt(n, 0) + '<small class="kpi-unit">款</small>',
          sub: '官方仓有库存',
          tip: 'Stock at Takealot Total > 0，即官方寄售',
        };
      },
    },
    {
      key: 'stock_sum', label: '店铺库存合计',
      build: (rows) => ({
        val: fmt(sumOf(rows, 'my_soh'), 0) + '<small class="kpi-unit">件</small>',
        sub: 'offer_export My SoH 合计',
        tip: '该店铺全部 offer_export SKU（含已下架）的 My SoH 合计',
      }),
    },
  ];

  // ---------------- 全部产品顶部汇总（固定 5 项） ----------------
  const ALL_METRICS = [
    {
      key: 'all_total', label: '总产品数',
      build: (rows) => {
        const listed = rows.filter((r) => r.listed).length;
        return {
          val: fmt(rows.length, 0) + '<small class="kpi-unit">款</small>',
          sub: `已上架 ${fmt(listed, 0)} · 未上架 ${fmt(rows.length - listed, 0)}`,
          tip: '全部产品档案数（产品信息表 / 采购运费明细表 / 店铺编码对照表 / 上架链接合并去重）',
        };
      },
    },
    {
      key: 'all_unlisted', label: '未上架数',
      build: (rows) => {
        const n = rows.filter((r) => !r.listed).length;
        return {
          val: fmt(n, 0) + '<small class="kpi-unit">款</small>',
          sub: 'Buyable + Not Buyable 之外',
          cls: n > 0 ? 'amber' : '',
          tip: '未出现在 offer_export 已上架状态（Buyable / Not Buyable）中的产品数',
        };
      },
    },
    {
      key: 'all_low_margin', label: '毛利率＜10%数',
      build: (rows) => {
        const n = rows.filter((r) => isNum(r.margin) && r.margin < 0.1).length;
        return {
          val: fmt(n, 0) + '<small class="kpi-unit">款</small>',
          sub: '按最低售价R测算',
          cls: n > 0 ? 'red' : '',
          card: n > 0 ? 'warn' : '',
          tip: '可算毛利产品中，毛利率低于 10% 的产品数',
        };
      },
    },
    {
      key: 'all_low_profit', label: '毛利额¥＜50元数',
      build: (rows) => {
        const n = rows.filter((r) => isNum(r.profit_cny) && r.profit_cny < 50).length;
        return {
          val: fmt(n, 0) + '<small class="kpi-unit">款</small>',
          sub: '按最低售价R测算',
          cls: n > 0 ? 'red' : '',
          card: n > 0 ? 'warn' : '',
          tip: '可算毛利产品中，单件毛利额低于 ¥50 的产品数',
        };
      },
    },
  ];

  const COL_PREF_KEY = 'ops_cols_v1';
  function normalizeColPrefs(raw) {
    const out = {};
    ['all', 'store', 'lowprice'].forEach((s) => {
      const d = (raw && raw[s]) || {};
      out[s] = {
        order: Array.isArray(d.order) ? d.order : [],
        hidden: Array.isArray(d.hidden) ? d.hidden : [],
      };
    });
    return out;
  }
  function loadKpiKeys() {
    const raw = lsGet(KPI_PREF_KEY, null);
    if (!Array.isArray(raw)) return KPI_DEFAULT.slice();
    const valid = Array.from(new Set(raw.filter((k) => STORE_METRICS.some((m) => m.key === k)))).slice(0, KPI_MAX);
    return valid.length ? valid : KPI_DEFAULT.slice();
  }

  const IMG_MODE_KEY = 'ops_img_mode_v1';
  const state = {
    view: 'products',
    serverDate: '',
    meta: null,
    rows: [],
    lowAlerts: [],
    stores: [],
    settings: null,
    uploads: null,
    scope: 'all',
    storeNo: null,
    storeData: null,
    storeReqId: 0,
    imgMode: lsGet(IMG_MODE_KEY, 'small') === 'big' ? 'big' : 'small',
    q: '',
    cargo: '',
    price: '',
    sort: null,
    page: 1,
    pageSize: lsGet(IMG_MODE_KEY, 'small') === 'big' ? 10 : 20,
    columns: [],
    allColumns: [],
    filtered: [],
    colPrefs: normalizeColPrefs(lsGet(COL_PREF_KEY, {})),
    kpiKeys: loadKpiKeys(),
    hud: { weather: null, holidays: [], loaded: false },
    cfgTab: 'rate',
  };

  // ---------------- 通用 UI ----------------
  function toast(msg, isErr) {
    const el = $('#toast');
    el.textContent = msg;
    el.className = 'toast show' + (isErr ? ' error' : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.className = 'toast' + (isErr ? ' error' : ''); }, isErr ? 4200 : 2600);
  }
  async function api(url, opts) {
    const r = await fetch(url, opts);
    let j = null;
    try { j = await r.json(); } catch (e) { /* ignore */ }
    if (!r.ok || !j || j.ok === false) {
      throw new Error((j && j.error) || ('请求失败（HTTP ' + r.status + '）'));
    }
    return j;
  }
  function openModal(title, html) {
    $('#modalTitle').textContent = title;
    $('#modalBody').innerHTML = html;
    $('#modalMask').hidden = false;
  }
  function closeModal() { $('#modalMask').hidden = true; }

  // 自定义悬浮提示（table 内部也不被裁切）
  function initTips() {
    const tip = $('#tipFloat');
    let cur = null;
    function hide() { cur = null; tip.hidden = true; }
    function show(el) {
      const text = el.getAttribute('data-tip');
      if (!text) { hide(); return; }
      cur = el;
      tip.textContent = text;
      tip.hidden = false;
      const r = el.getBoundingClientRect();
      const tw = tip.offsetWidth;
      const th = tip.offsetHeight;
      let left = r.left + r.width / 2 - tw / 2;
      left = Math.max(8, Math.min(left, window.innerWidth - tw - 8));
      let top = r.bottom + 8;
      if (top + th > window.innerHeight - 8) top = Math.max(8, r.top - th - 8);
      tip.style.left = left + 'px';
      tip.style.top = top + 'px';
    }
    document.addEventListener('mouseover', (e) => {
      const el = e.target.closest ? e.target.closest('[data-tip]') : null;
      if (!el) { if (cur) hide(); return; }
      if (el !== cur) show(el);
    });
    document.addEventListener('mouseout', (e) => {
      if (cur && !e.relatedTarget) hide();
    });
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    document.addEventListener('click', hide);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
  }

  // 浮层（列设置 / 统计设置）
  let popAnchor = null;
  function openPopover(anchor, html) {
    const pop = $('#popover');
    pop.innerHTML = html;
    pop.hidden = false;
    popAnchor = anchor || null;
    pop.style.left = '0px';
    pop.style.top = '0px';
    const w = pop.offsetWidth || 300;
    const h = pop.offsetHeight || 300;
    let left = 12;
    let top = 12;
    if (anchor) {
      const r = anchor.getBoundingClientRect();
      left = r.right - w;
      left = Math.max(10, Math.min(left, window.innerWidth - w - 10));
      top = r.bottom + 8;
      if (top + h > window.innerHeight - 10) top = Math.max(10, r.top - h - 8);
    }
    pop.style.left = left + 'px';
    pop.style.top = top + 'px';
  }
  function closePopover() {
    const pop = $('#popover');
    if (pop.hidden) return;
    pop.hidden = true;
    pop.innerHTML = '';
    popAnchor = null;
  }

  // ---------------- 导航（左侧：产品列表 / 5 个工具 / 上传数据 / 配置） ----------------
  const VIEW_META = {
    products: ['产品列表', '全部产品、店铺已上架与低价预警视图'],
    upload: ['上传数据', '每日销售 / 上架 / 退货数据与基础资料更新'],
    config: ['配置', '汇率、费用参数、配送费档位、海运价格、数据备份与账号管理'],
  };
  const TOOL_META = { profit: '利润快算', label: '标签裁剪', rate: '汇率换算', clock: '世界时间' };
  let currentTool = '';

  function renderSide() {
    if (!state.meta) return;
    const r = state.meta.rate || {};
    const rate = Number(r.exchange_rate);
    const cntAll = $('#cntAll'); if (cntAll) cntAll.textContent = state.rows.length;
    const cntStore = $('#cntStore'); if (cntStore) cntStore.textContent = state.meta.listed_offers;
    const cntLow = $('#cntLow'); if (cntLow) cntLow.textContent = lowPriceAlerts().length;

    const card = $('#sideRateCard');
    if (!card) return;
    const rateEl = $('#sideRate'); if (rateEl) rateEl.textContent = isNum(rate) && rate ? rate.toFixed(4) : '—';
    const biz = r.rate_business_time ? String(r.rate_business_time) : '';
    const dateEl = $('#sideRateDate'); if (dateEl) dateEl.textContent = biz ? biz.slice(5, 10) : '—';
    const subEl = $('#sideRateSub'); if (subEl) subEl.textContent = biz ? `中间价 ${biz.slice(5)}` : '中间价日期 —';
    const stale = !r.rate_fetch_date || r.rate_fetch_date !== state.serverDate;
    card.classList.toggle('stale', !!stale);
    const tipLines = [
      `1 CNY = ${isNum(rate) ? rate.toFixed(4) : '—'} ZAR`,
      `中间价日期：${biz || '—'}`,
      `本次更新：${r.rate_updated_at || '—'}`,
      r.rate_source || '央行中间价',
    ];
    if (r.rate_error) tipLines.push(r.rate_error);
    card.setAttribute('data-tip', tipLines.join('\n'));
  }

  function renderSideAccount() {
    const auth = window.ToolboxAuth;
    const u = (auth && auth.session) ? auth.session() : null;
    const nameEl = $('#sfAccName');
    if (nameEl) nameEl.textContent = u ? (u.name || u.phone) : '未登录';
    const btn = $('#sfAccountBtn');
    if (btn) btn.title = u ? `当前账号：${u.phone}（${u.role === 'admin' ? '管理员' : '普通用户'}） · 点击打开「配置 → 账号管理」` : '未登录';
  }

  function switchConfigTab(tab, silent) {
    if (!tab || !document.querySelector(`#cfgTabs .cfg-tab[data-tab="${tab}"]`)) tab = 'rate';
    state.cfgTab = tab;
    $$('#cfgTabs .cfg-tab').forEach((b) => {
      const on = b.dataset.tab === tab;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    $$('#view-config .cfg-pane').forEach((p) => { p.hidden = p.dataset.pane !== tab; });
    if (tab === 'backup') renderBackupPanel();
    if (tab === 'stores') renderStoreMgmt();
    if (tab === 'account' && window.TKLAccountPanel) window.TKLAccountPanel.render($('#accPanel'));
  }

  function showToolFrame(tool) {
    if (!TOOL_META[tool]) return false;
    const nav = document.querySelector(`#sideNav .tool-item[data-tool="${tool}"]`);
    const frame = $('#toolFrame');
    if (!nav || !frame) return false;
    state.view = 'tool-' + tool;
    $$('.view').forEach((el) => { el.hidden = el.id !== 'view-tool'; });
    $$('#sideNav .nav-item').forEach((el) => el.classList.toggle('active', el.dataset.tool === tool));
    const src = nav.getAttribute('data-src') || nav.getAttribute('href');
    if (currentTool !== tool || !frame.getAttribute('src') || frame.getAttribute('src') === 'about:blank') {
      frame.src = src;
      currentTool = tool;
    }
    try { history.replaceState(null, '', '#tool-' + tool); } catch (e) { /* ignore */ }
    return true;
  }

  function switchView(view, silent) {
    if (/^tool-/.test(view)) {
      if (showToolFrame(view.slice(5))) return;
      view = 'products';
    }
    if (!VIEW_META[view]) view = 'products';
    state.view = view;
    $$('.view').forEach((el) => { el.hidden = el.id !== 'view-' + view; });
    $$('#sideNav .nav-item').forEach((el) => el.classList.toggle('active', el.dataset.view === view));
    if (!silent) {
      try { history.replaceState(null, '', '#' + view); } catch (e) { /* ignore */ }
    }
    if (view === 'products') {
      if (state.scope === 'store' && !state.storeData) loadStore(state.storeNo);
      else renderProducts();
    } else if (view === 'config') {
      renderSettings();
      switchConfigTab(state.cfgTab || 'rate', true);
    }
  }

  // ---------------- 约堡时间 / 状态 / 天气 / 节假日 ----------------
  const ZA_FMT = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Johannesburg',
    year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  const WD_CN = { Sun: '周日', Mon: '周一', Tue: '周二', Wed: '周三', Thu: '周四', Fri: '周五', Sat: '周六' };
  const WD_NUM = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

  function zaNow() {
    const p = {};
    ZA_FMT.formatToParts(new Date()).forEach((x) => { if (x.type !== 'literal') p[x.type] = x.value; });
    return {
      date: `${p.year}-${p.month}-${p.day}`,
      month: Number(p.month), day: Number(p.day),
      wd: WD_NUM[p.weekday] == null ? 0 : WD_NUM[p.weekday],
      wdText: WD_CN[p.weekday] || '',
      hh: Number(p.hour), mm: Number(p.minute), ss: Number(p.second),
      hm: `${p.hour}:${p.minute}`,
    };
  }
  function dayDiff(a, b) {
    const pa = String(a).split('-').map(Number);
    const pb = String(b).split('-').map(Number);
    return Math.round((Date.UTC(pb[0], pb[1] - 1, pb[2]) - Date.UTC(pa[0], pa[1] - 1, pa[2])) / 86400000);
  }
  function computeZaState(now, holidays) {
    const todayHoliday = (holidays || []).find((h) => h.date === now.date);
    if (todayHoliday) {
      return {
        key: 'holiday', label: '休假中', icon: '🌴', cls: 'st-holiday',
        tip: `约堡时间 ${now.hm} · 今日是${todayHoliday.name}（南非公共假日）`,
      };
    }
    if (now.wd === 0 || now.wd === 6) {
      return { key: 'holiday', label: '休假中', icon: '🌴', cls: 'st-holiday', tip: `约堡时间 ${now.hm} · ${now.wdText}，周末休假状态` };
    }
    const mins = now.hh * 60 + now.mm;
    if (mins >= 9 * 60 && mins < 16 * 60) {
      return { key: 'work', label: '工作中', icon: '💼', cls: 'st-work', tip: `约堡时间 ${now.hm} · 09:00–16:00 工作状态` };
    }
    if (mins >= 16 * 60 && mins < 21 * 60) {
      return { key: 'play', label: '玩乐中', icon: '🎮', cls: 'st-play', tip: `约堡时间 ${now.hm} · 16:00–21:00 玩乐状态` };
    }
    return { key: 'rest', label: '休息中', icon: '🌙', cls: 'st-rest', tip: `约堡时间 ${now.hm} · 21:00–次日09:00 休息状态` };
  }
  function upcomingHolidays(today, holidays) {
    return (holidays || [])
      .map((h) => ({ ...h, d: dayDiff(today, h.date) }))
      .filter((h) => h.d >= 0 && h.d <= 3)
      .sort((a, b) => a.d - b.d);
  }

  function renderWeather() {
    const w = state.hud.weather;
    const hudEl = $('#hudWeather');
    if (!hudEl) return;
    const titles = { johannesburg: '约堡', cape_town: '开普敦' };
    const cities = (w && w.cities) || {};
    if (!w || !w.ok || !Object.keys(cities).length) {
      const msg = (w && w.error) ? ('天气数据暂不可用：' + w.error) : '天气数据暂不可用';
      hudEl.innerHTML = `<div class="sw-empty" data-tip="${esc(msg)}">天气暂不可用</div>`;
      return;
    }
    const keys = ['johannesburg', 'cape_town'].filter((k) => cities[k]);
    hudEl.innerHTML = keys.map((k) => {
      const c = cities[k];
      const t = isNum(Number(c.temp)) ? Math.round(Number(c.temp)) + '°' : '--°';
      const hum = isNum(Number(c.humidity)) ? Math.round(Number(c.humidity)) + '%' : '—';
      const lo = isNum(Number(c.low)) ? Number(c.low).toFixed(1) + '°' : '—';
      const hi = isNum(Number(c.high)) ? Number(c.high).toFixed(1) + '°' : '—';
      const tip = [
        `${c.name || titles[k]}（${c.en || ''}）· ${c.text || ''}`,
        `当前 ${isNum(Number(c.temp)) ? Number(c.temp).toFixed(1) + '°C' : '—'} · 体感 ${isNum(Number(c.feels)) ? Number(c.feels).toFixed(1) + '°C' : '—'} · 湿度 ${hum}`,
        `今日 ${lo} ~ ${hi}`,
        `观测 ${c.obs_time || '—'}${w.updated_at ? ' · 更新 ' + w.updated_at.slice(5, 16) : ''}`,
      ].join('\n');
      return `<div class="sw-item" data-tip="${esc(tip)}">
        <span class="sw-ico">${c.icon || '⛅'}</span><span class="sw-city">${esc(c.name || titles[k])}</span><b class="sw-temp">${t}</b><span class="sw-hum">湿度 ${hum}</span>
      </div>`;
    }).join('');
  }

  function renderHolidayWarn(now, holidays) {
    const el = $('#hudWarn');
    const list = upcomingHolidays(now.date, holidays);
    if (!el) return;
    if (!list.length) {
      el.hidden = false;
      el.innerHTML = '<span class="hwarn-none" data-tip="南非公共假日：未来 3 天内没有临近假日">近期无假日</span>';
      return;
    }
    const chips = list.slice(0, 2).map((h) => {
      const top = h.d === 0 ? '就是今天' : h.d === 1 ? '明天' : `还有 ${h.d} 天`;
      return `<span class="hwarn-chip${h.d === 0 ? ' today' : ''}"><span class="hw-d">${top}</span><span class="hw-n">${h.icon || '📅'} ${esc(h.name)}</span></span>`;
    }).join('');
    const tip = '临近公共假日（提前 3 天预警）\n' + list.map((h) => {
      const rel = h.d === 0 ? '今日' : h.d === 1 ? '明天' : `${h.d} 天后`;
      return `${h.icon || '📅'} ${h.date} ${h.name} · ${rel}${h.note ? '\n   ' + h.note : ''}`;
    }).join('\n');
    el.innerHTML = `<span class="hwarn-wrap" data-tip="${esc(tip)}">${chips}</span>`;
    el.hidden = false;
  }

  function tickHud() {
    const now = zaNow();
    const timeEl = $('#hudTime'); if (timeEl) timeEl.textContent = now.hm;
    const secEl = $('#hudSec');
    if (secEl) { secEl.hidden = false; secEl.textContent = ':' + String(now.ss).padStart(2, '0'); }
    const dateEl = $('#hudDate'); if (dateEl) dateEl.textContent = `${now.month}月${now.day}日 ${now.wdText}`;

    const holidays = state.hud.holidays || [];
    const st = computeZaState(now, holidays);
    const stEl = $('#hudState');
    if (stEl) {
      stEl.hidden = false;
      stEl.className = 'hud-state ' + st.cls;
      stEl.innerHTML = `<span class="hs-ico">${st.icon}</span><span class="hs-text">${st.label}</span>`;
      stEl.setAttribute('data-tip', st.tip);
    }
    renderHolidayWarn(now, holidays);
  }

  async function loadHud(silent) {
    try {
      const j = await api('/api/hud');
      state.hud.weather = j.weather || null;
      state.hud.holidays = (j.calendar && j.calendar.holidays) || [];
      state.hud.loaded = true;
      renderWeather();
      tickHud();
    } catch (e) {
      if (!silent) {
        state.hud.weather = { ok: false, error: e.message };
        renderWeather();
      }
    }
  }

  // ---------------- 产品表格列定义 ----------------
  function moneyCell(key, opt) {
    opt = opt || {};
    return (r) => {
      const v = r[key];
      if (!isNum(v)) return DASH;
      return `<span class="${opt.cls || ''}">${fmtAmt(v, opt.digits == null ? 2 : opt.digits)}</span>`;
    };
  }
  function numCsv(key, digits) {
    return (r) => (isNum(r[key]) ? amtPlain(r[key], digits == null ? 2 : digits) : '');
  }
  function profitCell(key) {
    return (r) => {
      const v = r[key];
      if (!isNum(v)) return DASH;
      const c = v < 0 ? 'neg' : v > 0 ? 'pos' : '';
      return `<span class="${c}">${fmtAmt(v, 2)}</span>`;
    };
  }
  function dimCell(key) {
    return (r) => (isNum(r[key]) ? fmt(r[key], 1) : DASH);
  }
  function plainNumCell(key, digits) {
    return (r) => (isNum(r[key]) ? fmt(r[key], digits == null ? 2 : digits) : DASH);
  }
  function pctPointCell(key, tipFn) {
    return (r) => {
      const v = r[key];
      if (!isNum(v)) return DASH;
      return `<span${tipFn ? ` data-tip="${esc(tipFn(r))}"` : ''}>${v.toFixed(2)}%</span>`;
    };
  }

  function imageThumbHtml(r) {
    return r.image
      ? `<img class="thumb" loading="lazy" src="${window.TKLOPS_IMG ? window.TKLOPS_IMG(r.image) : '/img/products/' + encodeURIComponent(r.image)}" alt="" onerror="this.onerror=null;this.src='./img/placeholder.svg'">`
      : `<span class="thumb-ph">${esc((r.name || '?').slice(0, 1))}</span>`;
  }
  function imageColWidth() {
    return state.imgMode === 'big' ? 88 : 54;
  }

  function buildColumns() {
    const store = state.scope === 'store';
    const cols = [];
    const add = (c) => cols.push(c);

    add({
      key: 'name', label: '产品名称', cls: 'c-name sticky text', sortDir: 1, sticky: true, locked: true, width: 198,
      sortVal: (r) => r.name || '',
      tip: '产品名称：取自产品信息表（英文名同时展示在悬浮提示中），三张基础表按 ERPsku 合并',
      render: (r) => `<div class="prod-name" data-tip="${esc((r.name || '') + (r.name_en ? ' / ' + r.name_en : ''))}">${esc(r.name || '—')}</div>`,
      csv: (r) => r.name || '',
    });
    add({
      key: 'erp', label: 'ERP编码', cls: 'c-erp sticky text', sortDir: 1, sticky: true, locked: true, width: 108,
      sortVal: (r) => r.erp || '',
      tip: 'ERPsku：产品信息表 / 采购运费明细表 / 店铺编码对照表统一按 ERPsku 去重合并',
      render: (r) => `<span class="erp-code" data-tip="${esc(r.erp)}">${esc(r.erp)}</span>`,
      csv: (r) => r.erp || '',
    });
    add({
      key: 'image', label: '产品图片', cls: 'c-img sticky', sortable: false, sticky: true, locked: true, width: imageColWidth(),
      tip: '产品缩略图：从店铺编码对照表中提取的内嵌图片',
      render: imageThumbHtml,
      csv: null,
    });

    if (store) {
      add({
        key: 'sku', label: '条形码', cls: 'text', sortDir: 1, sortVal: (r) => r.sku || '',
        tip: '店铺编码对照表中对应店铺的条形码；据此匹配 ERPsku、销量与退货数据',
        render: (r) => `<span class="erp-code" style="color:#0f6a8a">${esc(r.sku || '—')}</span>`,
        csv: (r) => r.sku || '',
      });
      add({
        key: 'selling_price', label: '在售价格R', sortDir: -1,
        tip: 'offer_export 中该店铺 SKU 的 Selling Price（兰特）；低于最低售价R 时标红加粗',
        render: (r) => {
          if (!isNum(r.selling_price)) return DASH;
          const low = isNum(r.min_price_r) && r.selling_price < r.min_price_r;
          const tip = low ? `在售价格 R${fmtAmt(r.selling_price, 2)} 低于最低售价 R${fmtAmt(r.min_price_r, 2)}` : '';
          return `<span class="${low ? 'neg neg-bold' : ''}"${tip ? ` data-tip="${esc(tip)}"` : ''}>${fmtAmt(r.selling_price, 2)}</span>`;
        },
        csv: numCsv('selling_price'),
      });
      add({
        key: 'cumulative_qty', label: '累计销量', sortDir: -1,
        tip: 'sales_report 中该 SKU 历史 Qty 合计',
        render: plainNumCell('cumulative_qty', 0), csv: numCsv('cumulative_qty', 0),
      });
      add({
        key: 'last30_qty', label: '近30天销量', sortDir: -1,
        tip: 'sales_report 中该 SKU 最近30天窗口的 Qty 合计',
        render: plainNumCell('last30_qty', 0), csv: numCsv('last30_qty', 0),
      });
      add({
        key: 'returns_6m_qty', label: '近6个月退货数', sortDir: -1,
        tip: 'Takealot_Returns 中该 SKU 近6个月 Qty 合计（全部退货原因）',
        render: plainNumCell('returns_6m_qty', 0), csv: numCsv('returns_6m_qty', 0),
      });
      add({
        key: 'returns_6m_rate', label: '近6个月退货率', sortDir: -1,
        sortVal: (r) => (isNum(r.returns_6m_rate) ? r.returns_6m_rate : null),
        tip: '近6个月退货率 = Takealot_Returns 该 SKU 近6个月 Qty ÷ sales_report 该 SKU 近6个月 Qty；颜色按指标颜色分级阈值判定',
        render: (r) => (isNum(r.returns_6m_rate)
          ? toneHtml('returns_6m_rate', r.returns_6m_rate, (r.returns_6m_rate * 100).toFixed(2) + '%')
          : DASH),
        csv: (r) => (isNum(r.returns_6m_rate) ? (r.returns_6m_rate * 100).toFixed(2) + '%' : ''),
      });
      add({
        key: 'sla_rate', label: 'SLA退货率', sortDir: -1, sortVal: (r) => (isNum(r.sla_rate) ? r.sla_rate : null),
        tip: 'SLA退货率 = Return Reason 为 Not what I ordered + Defective or damaged 的 Qty ÷ 近6个月销量 Qty；颜色按指标颜色分级阈值判定',
        render: (r) => {
          if (!isNum(r.sla_rate)) return DASH;
          const p = r.sla_rate;
          const lv = metricLevel('sla_rate', p);
          return `<span class="${lv ? LEVEL_CLS[lv] : ''}" data-tip="SLA退货 ${fmt(r.sla_returns_qty, 0)} 件（Not what I ordered + Defective or damaged）÷ 近6个月销量 ${fmt(r.sales_6m_qty, 0)} 件">${(p * 100).toFixed(2)}%</span>`;
        },
        csv: (r) => (isNum(r.sla_rate) ? (r.sla_rate * 100).toFixed(2) + '%' : ''),
      });
      add({
        key: 'offer_date', label: '上架时间', sortDir: 1, sortVal: (r) => r.offer_date || '',
        tip: 'offer_export 中的 Date offer created',
        render: (r) => (r.offer_date ? esc(r.offer_date.slice(0, 10)) : DASH),
        csv: (r) => (r.offer_date ? r.offer_date.slice(0, 10) : ''),
      });
      add({
        key: 'stock_status', label: '库存状态', cls: 'text', sortDir: 1, sortVal: (r) => r.stock_status || '',
        tip: 'offer_export 状态 Not Buyable → 不可售（红色）；Buyable 时按 Stock at Takealot Total = 0 且 My SoH > 0 → 预售中，否则 → 官方寄售',
        render: (r) => {
          if (r.stock_status === '不可售') return `<span class="stock-off" data-tip="offer_export 状态为 Not Buyable，当前不可售">不可售</span>`;
          return `<span class="badge ${r.stock_status === '预售中' ? 'badge-amber' : 'badge-blue'}" data-tip="Stock at Takealot Total = 0 且 My SoH > 0 → 预售中；否则官方寄售">${esc(r.stock_status || '—')}</span>`;
        },
        csv: (r) => r.stock_status || '',
      });
      add({
        key: 'my_soh', label: '店铺库存', sortDir: -1,
        tip: 'offer_export 中的 My SoH',
        render: plainNumCell('my_soh', 0), csv: numCsv('my_soh', 0),
      });
      add({
        key: 'stock_official', label: '官方仓库存', sortDir: -1,
        tip: 'offer_export 中的 Stock at Takealot Total',
        render: plainNumCell('stock_official', 0), csv: numCsv('stock_official', 0),
      });
    }

    if (store) {
      add({
        key: 'min_price_r', label: '最低售价R', sortDir: -1,
        tip: '最低售价R：取自产品信息表的最低售价R（店铺已上架视图不做 offer 价兜底）；在售价格R 低于该值时标红加粗',
        render: (r) => {
          if (!isNum(r.min_price_r)) return DASH;
          const low = isNum(r.selling_price) && r.selling_price < r.min_price_r;
          return `<span style="font-weight:700${low ? ';color:#d13c5a' : ''}">${fmtAmt(r.min_price_r, 2)}</span>`;
        },
        csv: numCsv('min_price_r'),
      });
    } else {
      add({
        key: 'price_r', label: '最低售价R', sortDir: -1,
        tip: '最低售价R：来自产品信息表；该列为空时，用最近一次 offer 的在售价格兜底（单元格标注 offer价）',
        render: (r) => {
          if (!isNum(r.price_r)) return DASH;
          let h = `<span style="font-weight:700">${fmtAmt(r.price_r, 2)}</span>`;
          if (r.price_source === 'offer') h += `<span class="cell-tag" data-tip="产品信息表最低售价R为空，当前显示该产品最近一次 offer 在售价格">offer价</span>`;
          return h;
        },
        csv: numCsv('price_r'),
      });
      add({
        key: 'store_prices', label: '在售店铺', cls: 'text', sortable: false, width: 92,
        tip: '各店铺已上架（Buyable / Not Buyable）；鼠标悬浮或点击展开各店在售价格R，每店一行；低于最低售价R 的标红',
        render: (r) => {
          const list = r.store_prices || [];
          if (!list.length) return DASH;
          const rows = list.map((sp) => {
            const low = isNum(r.min_price_r) && isNum(sp.selling_price) && sp.selling_price < r.min_price_r;
            const p = isNum(sp.selling_price) ? fmtAmt(sp.selling_price, 2) : '—';
            return `<div class="sp-row${low ? ' sp-low' : ''}"${low ? ` data-tip="${esc(`低于最低售价 R${fmtAmt(r.min_price_r, 2)}`)}"` : ''}><span class="sp-name">${esc(sp.store)}</span><span class="sp-price">${p}</span></div>`;
          }).join('');
          return `<div class="store-hover" tabindex="0" aria-label="展开在售店铺价格"><span class="sp-summary">${list.length}店<span class="sp-caret">▾</span></span><div class="store-pop">${rows}</div></div>`;
        },
        csv: (r) => (r.store_prices || []).map((sp) => `${sp.store}:${isNum(sp.selling_price) ? amtPlain(sp.selling_price, 2) : ''}`).join(' | '),
      });
    }
    add({
      key: 'buy_cny', label: '采购成本¥', sortDir: -1,
      tip: '采购单价¥：来自产品采购运费明细表',
      render: moneyCell('buy_cny'), csv: numCsv('buy_cny'),
    });
    add({
      key: 'cost_r', label: '采购成本R', sortDir: -1,
      tip: '采购成本¥ × 汇率',
      render: moneyCell('cost_r'), csv: numCsv('cost_r'),
    });
    add({
      key: 'profit_r', label: '毛利额R', sortDir: -1,
      tip: '毛利额R = 最低售价R × (1 − 平台费率 − 广告费率×1.15 − 损耗率) − 头程R − 尾程送仓R − 配送费R − 采购成本R',
      render: profitCell('profit_r'), csv: numCsv('profit_r'),
    });
    add({
      key: 'profit_cny', label: '毛利额¥', sortDir: -1,
      tip: '毛利额R ÷ 汇率',
      render: profitCell('profit_cny'), csv: numCsv('profit_cny'),
    });
    add({
      key: 'margin', label: '毛利率', sortDir: -1,
      tip: '毛利率 = 毛利额R ÷ 最低售价R',
      render: (r) => {
        if (!isNum(r.margin)) return DASH;
        return toneHtml('margin', r.margin, (r.margin * 100).toFixed(2) + '%');
      },
      csv: (r) => (isNum(r.margin) ? (r.margin * 100).toFixed(2) + '%' : ''),
    });
    add({
      key: 'domestic_freight_cny', label: '国内运费¥', sortDir: -1,
      tip: '国内运费¥：来自采购运费明细表（仅展示，不计入毛利）',
      render: moneyCell('domestic_freight_cny'), csv: numCsv('domestic_freight_cny'),
    });
    add({
      key: 'head_r', label: '头程R', sortDir: -1,
      tip: '头程R = 采购表头程运费¥ × 汇率；头程¥为空时按 长×宽×高 ÷ 1,000,000 × 运费/CBM × 汇率',
      render: (r) => {
        if (!isNum(r.head_r)) return DASH;
        const tip = r.head_source === 'volume' ? '头程运费¥为空：长×宽×高/1,000,000 × 运费/CBM × 汇率' : '来自采购运费明细表 头程运费¥ × 汇率';
        return `<span data-tip="${esc(tip)}">${fmtAmt(r.head_r, 2)}</span>`;
      },
      csv: numCsv('head_r'),
    });
    add({
      key: 'tail_r', label: '尾程送仓R', sortDir: -1,
      tip: '尾程送仓R = 尾程运费¥ × 汇率 + 送仓费R（默认 28R/件）',
      render: (r) => {
        if (!isNum(r.tail_r)) return DASH;
        if (!isNum(r.tail_cny) || !isNum(r.rate) || r.rate === 0) return `<span>${fmtAmt(r.tail_r, 2)}</span>`;
        const fee = r.tail_r - r.tail_cny * r.rate;
        return `<span data-tip="尾程运费¥ ${fmtAmt(r.tail_cny, 2)} × 汇率 + 送仓费 ${fmtAmt(fee, 2)}">${fmtAmt(r.tail_r, 2)}</span>`;
      },
      csv: numCsv('tail_r'),
    });
    add({
      key: 'delivery_r', label: '配送费R', sortDir: -1,
      tip: '配送费R = 按 体积档 × 重量档 查配送费档位矩阵（含 VAT：不含税 × 1.15）',
      render: (r) => {
        if (!isNum(r.delivery_r)) return DASH;
        const tip = `体积档 ${r.delivery_volume_tier} × 重量档 ${r.delivery_weight_tier} · 不含税 R${r.delivery_excl} × 1.15`;
        return `<span data-tip="${esc(tip)}">${fmtAmt(r.delivery_r, 2)}</span>`;
      },
      csv: numCsv('delivery_r'),
    });
    add({
      key: 'platform_rate', label: '平台费率', sortDir: -1,
      tip: '平台费率（%）：在 C 配置中设置，默认 15%',
      render: pctPointCell('platform_rate', () => '平台佣金率（配置项）'),
      csv: (r) => r.platform_rate.toFixed(2) + '%',
    });
    add({
      key: 'ad_rate', label: '广告费率', sortDir: -1,
      tip: '广告费率（%）：配置输入值 × 1.15（含 VAT），此费用不含 VAT',
      render: pctPointCell('ad_rate', (r) => `输入 ${r.ad_rate_input}% × 1.15(VAT) = ${r.ad_rate}%`),
      csv: (r) => r.ad_rate.toFixed(2) + '%',
    });
    add({
      key: 'loss_rate', label: '损耗率', sortDir: -1,
      tip: '损耗率（%）：在 C 配置中设置，默认 2%',
      render: pctPointCell('loss_rate', () => '损耗率（配置项）'),
      csv: (r) => r.loss_rate.toFixed(2) + '%',
    });
    add({ key: 'length', label: '长cm', sortDir: -1, tip: '包装后长度（cm）：产品信息表', render: dimCell('length'), csv: numCsv('length', 1) });
    add({ key: 'width', label: '宽cm', sortDir: -1, tip: '包装后宽度（cm）：产品信息表', render: dimCell('width'), csv: numCsv('width', 1) });
    add({ key: 'height', label: '高cm', sortDir: -1, tip: '包装后高度（cm）：产品信息表', render: dimCell('height'), csv: numCsv('height', 1) });
    add({ key: 'weight', label: '重量kg', sortDir: -1, tip: '重量（kg）：用于匹配配送费重量档（≤7 / 7–25 / 25–40 / 40–70 / >70kg）', render: dimCell('weight'), csv: numCsv('weight', 1) });
    add({
      key: 'logistics', label: '物流方式', cls: 'text', sortDir: 1, sortVal: (r) => r.logistics || '',
      tip: '物流方式 = 货物类型 + 运费/CBM（元），例如：汽配 2350',
      render: (r) => {
        if (!r.logistics) return DASH;
        const tip = r.head_source === 'volume'
          ? `头程运费¥为空：长×宽×高 ÷ 1,000,000 × 运费/CBM（${r.logistics}）= ¥${fmtAmt(r.head_cny, 2)}`
          : `头程取自采购运费明细表 头程运费¥ ¥${fmtAmt(r.head_cny, 2)}；运费/CBM（${r.logistics}）仅作展示`;
        return `<span data-tip="${esc(tip)}">${esc(r.logistics)}</span>`;
      },
      csv: (r) => r.logistics || '',
    });
    add({ key: 'cbm', label: 'CBM', sortDir: -1, tip: 'CBM = 长 × 宽 × 高 ÷ 1,000,000', render: plainNumCell('cbm', 3), csv: numCsv('cbm', 3) });
    add({ key: 'rate', label: '汇率', sortDir: -1, tip: '当前汇率：1 CNY = X ZAR（央行中间价，每日自动更新）', render: plainNumCell('rate', 4), csv: numCsv('rate', 4) });
    return cols;
  }

  // ---------------- 低价预警（全部店铺已上架中：在售价格R < 最低售价R） ----------------
  function lowPriceAlerts() {
    if (Array.isArray(state.lowAlerts)) return state.lowAlerts;
    const out = [];
    (state.rows || []).forEach((r) => {
      const min = isNum(r.min_price_r) ? r.min_price_r : null;
      if (min == null) return;
      (r.store_prices || []).forEach((sp) => {
        if (!isNum(sp.selling_price) || sp.selling_price >= min) return;
        out.push({
          erp: r.erp || '', name: r.name || '', name_en: r.name_en || '', image: r.image || null,
          min_price_r: min,
          store_no: sp.store_no, store: sp.store || storeName(sp.store_no),
          selling_price: sp.selling_price,
          diff_r: min - sp.selling_price,
          diff_pct: (min - sp.selling_price) / min,
        });
      });
    });
    return out.sort((a, b) => (b.diff_r - a.diff_r) || String(a.store_no - b.store_no) || String(a.erp).localeCompare(String(b.erp)));
  }

  function buildLowColumns() {
    return [
      {
        key: 'name', label: '产品名称', cls: 'c-name sticky text', sortDir: 1, sticky: true, locked: true, width: 198,
        sortVal: (r) => r.name || '',
        render: (r) => `<div class="prod-name" data-tip="${esc((r.name || '') + (r.name_en ? ' / ' + r.name_en : ''))}">${esc(r.name || '—')}</div>`,
        csv: (r) => r.name || '',
      },
      {
        key: 'erp', label: 'ERP编码', cls: 'c-erp sticky text', sortDir: 1, sticky: true, locked: true, width: 108,
        sortVal: (r) => r.erp || '',
        render: (r) => `<span class="erp-code" data-tip="${esc(r.erp)}">${esc(r.erp)}</span>`,
        csv: (r) => r.erp || '',
      },
      {
        key: 'image', label: '产品图片', cls: 'c-img sticky', sortable: false, sticky: true, locked: true, width: imageColWidth(),
        render: imageThumbHtml, csv: null,
      },
      {
        key: 'min_price_r', label: '最低售价R', sortDir: -1,
        tip: '来自产品信息表的最低售价R',
        render: (r) => `<span style="font-weight:700">${fmtAmt(r.min_price_r, 2)}</span>`,
        csv: numCsv('min_price_r'),
      },
      {
        key: 'store', label: '低价店铺名称', cls: 'text', sortDir: 1, sortVal: (r) => r.store || '',
        tip: '在售价格低于最低售价R 的店铺',
        render: (r) => `<span class="badge badge-amber" data-tip="${esc(r.store)} · 店铺 ${r.store_no}">${esc(r.store || '—')}</span>`,
        csv: (r) => r.store || '',
      },
      {
        key: 'selling_price', label: '在售价格R', sortDir: 1,
        tip: '该店铺 offer_export 中的在售价格R，低于最低售价R 标红加粗',
        render: (r) => `<span class="neg neg-bold" data-tip="${esc(`低于最低售价 R${fmtAmt(r.min_price_r, 2)}，差价 R${fmtAmt(r.diff_r, 2)}`)}">${fmtAmt(r.selling_price, 2)}</span>`,
        csv: numCsv('selling_price'),
      },
    ];
  }

  // ---------------- 列偏好（显示 / 隐藏 / 顺序） ----------------
  function orderedColumns(cols, scope) {
    const prefs = state.colPrefs[scope] || { order: [], hidden: [] };
    const locked = cols.filter((c) => c.locked);
    const movable = cols.filter((c) => !c.locked);
    const saved = (prefs.order || []).filter((k) => movable.some((c) => c.key === k));
    const orderedMovable = saved.map((k) => movable.find((c) => c.key === k))
      .concat(movable.filter((c) => !saved.includes(c.key)));
    return locked.concat(orderedMovable);
  }
  function applyColPrefs(cols, scope) {
    scope = scope || state.scope;
    const prefs = state.colPrefs[scope] || { hidden: [] };
    const hidden = new Set(prefs.hidden || []);
    return orderedColumns(cols, scope).filter((c) => !hidden.has(c.key));
  }

  function bindDragSort(root, itemSel, onDone) {
    let dragEl = null;
    root.addEventListener('dragstart', (e) => {
      const grip = e.target.closest ? e.target.closest('[data-drag-grip]') : null;
      if (!grip || !root.contains(grip)) return;
      dragEl = grip.closest(itemSel);
      if (!dragEl) return;
      dragEl.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', 'drag'); } catch (x) { /* ignore */ }
    });
    root.addEventListener('dragend', () => {
      if (!dragEl) return;
      dragEl.classList.remove('dragging');
      dragEl = null;
      onDone();
    });
    root.addEventListener('dragover', (e) => {
      if (!dragEl) return;
      const over = e.target.closest ? e.target.closest(itemSel) : null;
      if (!over || over === dragEl || !over.hasAttribute('data-draggable-item')) return;
      e.preventDefault();
      const r = over.getBoundingClientRect();
      if (e.clientY > r.top + r.height / 2) over.parentNode.insertBefore(dragEl, over.nextSibling);
      else over.parentNode.insertBefore(dragEl, over);
    });
    root.addEventListener('drop', (e) => { if (dragEl) e.preventDefault(); });
  }

  function colsPopoverHtml() {
    const all = buildColumns();
    const prefs = state.colPrefs[state.scope];
    const ordered = orderedColumns(all, state.scope);
    const hidden = new Set(prefs.hidden || []);
    const items = ordered.map((c) => {
      const locked = !!c.locked;
      const grip = locked
        ? '<span class="pp-lock" data-tip="固定列：始终置顶显示，不可拖动">固定</span>'
        : '<span class="pp-grip" draggable="true" data-drag-grip title="按住拖动调整列顺序">⋮⋮</span>';
      return `<div class="pp-item${hidden.has(c.key) ? ' off' : ''}" data-col-item="${esc(c.key)}"${locked ? '' : ' data-draggable-item="1"'}>
        ${grip}
        <label class="pp-check"><input type="checkbox" data-col-toggle="${esc(c.key)}" ${hidden.has(c.key) ? '' : 'checked'}><span>${esc(c.label)}</span></label>
      </div>`;
    }).join('');
    const shown = ordered.length - ordered.filter((c) => hidden.has(c.key)).length;
    return `<div class="pp-head"><b>列显示与顺序</b><span class="pp-sub">已显示 ${shown} / ${ordered.length}</span></div>
      <div class="pp-note">勾选控制显示 / 隐藏；按住左侧 ⋮⋮ 上下拖动调整列顺序（固定列不可拖动），修改即时生效并自动记住</div>
      <div class="pp-list" id="ppColsList">${items}</div>
      <div class="pp-foot"><button type="button" class="pp-reset" data-pp-reset="cols">恢复默认</button></div>`;
  }

  function paintColsPopover() {
    if (popAnchor !== $('#btnColsCfg')) return;
    openPopover(popAnchor, colsPopoverHtml());
    $$('#popover [data-col-toggle]').forEach((cb) => cb.addEventListener('change', () => {
      const key = cb.dataset.colToggle;
      const prefs = state.colPrefs[state.scope];
      const set = new Set(prefs.hidden || []);
      if (cb.checked) set.delete(key); else set.add(key);
      prefs.hidden = Array.from(set);
      lsSet(COL_PREF_KEY, state.colPrefs);
      renderProducts();
      paintColsPopover();
    }));
    const list = $('#ppColsList');
    if (list) {
      bindDragSort(list, '[data-col-item]', () => {
        const keys = $$('#ppColsList [data-col-item][data-draggable-item]').map((el) => el.dataset.colItem);
        state.colPrefs[state.scope].order = keys;
        lsSet(COL_PREF_KEY, state.colPrefs);
        renderProducts();
        paintColsPopover();
      });
    }
    const reset = $('#popover [data-pp-reset="cols"]');
    if (reset) reset.addEventListener('click', () => {
      state.colPrefs[state.scope] = { order: [], hidden: [] };
      lsSet(COL_PREF_KEY, state.colPrefs);
      renderProducts();
      paintColsPopover();
    });
  }

  function paintKpiPopover() {
    if (popAnchor !== $('#btnKpiCfg')) return;
    const ordered = state.kpiKeys.map((k) => STORE_METRICS.find((m) => m.key === k)).filter(Boolean);
    const rest = STORE_METRICS.filter((m) => !state.kpiKeys.includes(m.key));
    const onRows = ordered.map((m) => `<div class="pp-item pp-check-row pp-on" data-kpi-item="${esc(m.key)}" data-draggable-item="1">
        <span class="pp-grip" draggable="true" data-drag-grip title="按住拖动调整统计卡片顺序">⋮⋮</span>
        <input type="checkbox" data-kpi-toggle="${m.key}" checked>
        <span class="pp-kpi-name">${esc(m.label)}</span>
      </div>`).join('');
    const offRows = rest.map((m) => {
      const full = state.kpiKeys.length >= KPI_MAX;
      return `<label class="pp-item pp-check-row${full ? ' pp-disabled' : ''} off">
        <input type="checkbox" data-kpi-toggle="${m.key}" ${full ? 'disabled' : ''}>
        <span class="pp-kpi-name">${esc(m.label)}</span>
      </label>`;
    }).join('');
    const html = `<div class="pp-head"><b>统计项</b><span class="pp-sub">已选 ${state.kpiKeys.length}/${KPI_MAX}</span></div>
      <div class="pp-note">已选中的项目按住 ⋮⋮ 上下拖动可调整卡片顺序；最多同时展示 ${KPI_MAX} 个${state.kpiKeys.length >= KPI_MAX ? '（已满，先取消一项再勾选）' : ''}</div>
      <div class="pp-list" id="ppKpiList">${onRows}${offRows}</div>
      <div class="pp-foot"><button type="button" class="pp-reset" data-pp-reset="kpi">恢复默认</button></div>`;
    openPopover(popAnchor || $('#btnKpiCfg'), html);
    $$('#popover [data-kpi-toggle]').forEach((cb) => cb.addEventListener('change', () => {
      const key = cb.dataset.kpiToggle;
      let keys = state.kpiKeys.slice();
      if (cb.checked) {
        if (keys.length >= KPI_MAX) { cb.checked = false; toast(`最多选择 ${KPI_MAX} 个统计项`, true); return; }
        if (!keys.includes(key)) keys.push(key);
      } else {
        keys = keys.filter((k) => k !== key);
      }
      state.kpiKeys = keys;
      lsSet(KPI_PREF_KEY, keys);
      renderKpis();
      paintKpiPopover();
    }));
    const list = $('#ppKpiList');
    if (list) {
      bindDragSort(list, '[data-kpi-item]', () => {
        const keys = $$('#ppKpiList [data-kpi-item]').map((el) => el.dataset.kpiItem);
        state.kpiKeys = keys;
        lsSet(KPI_PREF_KEY, keys);
        renderKpis();
        paintKpiPopover();
      });
    }
    const reset = $('#popover [data-pp-reset="kpi"]');
    if (reset) reset.addEventListener('click', () => {
      state.kpiKeys = KPI_DEFAULT.slice();
      lsSet(KPI_PREF_KEY, state.kpiKeys);
      renderKpis();
      paintKpiPopover();
    });
  }

  // ---------------- 筛选 / 排序 / 表格 ----------------
  // 列表数据：店铺视图只展示已上架（Buyable + Not Buyable），已下架不展示
  function sourceRows() {
    if (state.scope === 'store') {
      const all = (state.storeData && state.storeData.rows) || [];
      return all.filter((r) => r.listed);
    }
    return state.rows;
  }

  // 统计卡片数据：店铺视图按 offer_export 全部四种状态统计（Buyable / Not Buyable / Disabled by Seller / Disabled by Takealot）
  function statRows() {
    if (state.scope === 'store') return (state.storeData && state.storeData.rows) || [];
    return state.rows;
  }

  function applyFilters() {
    const q = state.q.trim().toLowerCase();
    if (state.scope === 'lowprice') {
      let rows = lowPriceAlerts();
      if (q) rows = rows.filter((r) => [r.name, r.name_en, r.erp, r.store].join(' ').toLowerCase().includes(q));
      if (state.sort) {
        const key = state.sort.key;
        const dir = state.sort.dir;
        const get = {
          name: (r) => r.name || '', erp: (r) => r.erp || '',
          min_price_r: (r) => r.min_price_r, store: (r) => r.store || '',
          selling_price: (r) => r.selling_price,
        }[key] || ((r) => r[key]);
        rows = rows.slice().sort((a, b) => {
          const va = get(a), vb = get(b);
          if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
          return String(va).localeCompare(String(vb), 'zh') * dir;
        });
      }
      state.filtered = rows;
      return rows;
    }
    let rows = sourceRows().filter((r) => {
      if (state.cargo && r.cargo_type !== state.cargo) return false;
      if (state.price === 'priced' && !r.has_price) return false;
      if (state.price === 'profit' && !isNum(r.profit_r)) return false;
      if (state.price === 'neg' && !(isNum(r.profit_r) && r.profit_r < 0)) return false;
      if (q) {
        const hay = [r.name, r.name_en, r.erp, r.erp_key, r.sku, r.offer_title, r.tsin,
          (r.barcodes || []).map((b) => b.barcode).join(' ')].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (state.sort) {
      const col = state.columns.find((c) => c.key === state.sort.key);
      const getter = col && col.sortVal ? col.sortVal : (r) => r[state.sort.key];
      const dir = state.sort.dir;
      rows = rows.slice().sort((a, b) => {
        const va = getter(a);
        const vb = getter(b);
        const an = va == null || va === '';
        const bn = vb == null || vb === '';
        if (an && bn) return 0;
        if (an) return 1;
        if (bn) return -1;
        if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
        return String(va).localeCompare(String(vb), 'zh') * dir;
      });
    } else if (state.scope === 'all') {
      rows = rows.slice().sort((a, b) =>
        (Number(b.has_price) - Number(a.has_price)) ||
        (Number(b.has_cost) - Number(a.has_cost)) ||
        String(a.erp).localeCompare(String(b.erp)));
    } else {
      rows = rows.slice().sort((a, b) =>
        ((isNum(b.margin) ? b.margin : -9e9) - (isNum(a.margin) ? a.margin : -9e9)) ||
        String(a.erp).localeCompare(String(b.erp)));
    }
    state.filtered = rows;
    return rows;
  }

  function renderKpis() {
    const el = $('#kpis');
    el.hidden = false;
    if (state.scope === 'all') {
      const rows = state.rows;
      el.innerHTML = ALL_METRICS.map((m) => {
        const out = m.build(rows) || {};
        return `<div class="kpi${out.card === 'warn' ? ' kpi-warn' : ''}"${out.tip ? ` data-tip="${esc(out.tip)}"` : ''}>
          <div class="kpi-label">${esc(m.label)}</div>
          <div class="kpi-val ${out.cls || ''}">${out.val}</div>
          <div class="kpi-sub">${out.sub || '&nbsp;'}</div>
        </div>`;
      }).join('');
      return;
    }
    if (state.scope === 'lowprice') {
      const alerts = lowPriceAlerts();
      const cnt = {};
      const shopSet = new Set();
      const prodSet = new Set();
      alerts.forEach((a) => {
        cnt[a.store] = (cnt[a.store] || 0) + 1;
        shopSet.add(a.store);
        prodSet.add(a.erp);
      });
      const top5 = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a] || String(a).localeCompare(String(b), 'zh')).slice(0, 5);
      const totalCard = `<div class="kpi kpi-warn" data-tip="全部店铺已上架产品中，在售价格R 低于产品信息表最低售价R 的记录数">
        <div class="kpi-label">预警总数</div>
        <div class="kpi-val red">${fmt(alerts.length, 0)}<small class="kpi-unit">条</small></div>
        <div class="kpi-sub">涉及 ${fmt(prodSet.size, 0)} 款产品 · ${fmt(shopSet.size, 0)} 个店铺</div>
      </div>`;
      const topCards = top5.map((store, i) => `<div class="kpi${i === 0 ? ' kpi-warn' : ''}" data-tip="${esc(`${store}：${cnt[store]} 条低价预警`)}">
        <div class="kpi-label">TOP${i + 1} · ${esc(store)}</div>
        <div class="kpi-val ${i === 0 ? 'red' : 'amber'}">${fmt(cnt[store], 0)}<small class="kpi-unit">条</small></div>
        <div class="kpi-sub">预警数量最多的店铺</div>
      </div>`).join('');
      el.innerHTML = totalCard + topCards;
      return;
    }
    if (!state.storeData) {
      el.innerHTML = '<div class="kpi kpi-loading">正在加载店铺统计…</div>';
      return;
    }
    const rows = statRows();
    const d = state.storeData;
    const keys = state.kpiKeys.filter((k) => STORE_METRICS.some((m) => m.key === k)).slice(0, KPI_MAX);
    const metrics = keys.map((k) => STORE_METRICS.find((m) => m.key === k)).filter(Boolean);
    el.innerHTML = metrics.map((m) => {
      const out = m.build(rows, d) || {};
      return `<div class="kpi${out.card === 'warn' ? ' kpi-warn' : ''}"${out.tip ? ` data-tip="${esc(out.tip)}"` : ''}>
        <div class="kpi-label">${esc(m.label)}</div>
        <div class="kpi-val ${out.cls || ''}">${out.val}</div>
        <div class="kpi-sub">${out.sub || '&nbsp;'}</div>
      </div>`;
    }).join('');
  }

  function renderStoreBanner() {
    const el = $('#storeBanner');
    if (state.scope !== 'store' || !state.storeData) { el.hidden = true; return; }
    const d = state.storeData;
    el.hidden = false;
    el.innerHTML = `
      <span class="sb-item"><b>${esc(d.store)}</b> 已上架产品</span>
      <span class="sb-item">销售数据截至 <b>${(d.sales_ref || '—').slice(0, 10)}</b></span>
      <span class="sb-item">退货数据截至 <b>${(d.returns_ref || '—').slice(0, 10)}</b></span>
      <span class="sb-item">近30天窗口 <b>${(d.cut30 || '—').slice(0, 10)} ~ ${(d.sales_ref || '—').slice(0, 10)}</b></span>
      <span class="sb-item">SLA退货率 = <b>Not what I ordered + Defective or damaged</b> 的 Qty ÷ 近6个月销量 Qty</span>`;
  }

  function renderProducts() {
    const scrollEl = $('#tableScroll');
    const table = $('#productTable');
    const thead = table.querySelector('thead');
    const tbody = table.querySelector('tbody');
    const pager = $('#pager');

    if (state.scope === 'store' && !state.storeData) {
      renderKpis();
      renderStoreBanner();
      thead.innerHTML = '';
      tbody.innerHTML = `<tr><td class="empty-cell" style="padding:46px;text-align:center;color:#6b7189">正在加载店铺已上架产品…</td></tr>`;
      pager.innerHTML = '';
      return;
    }

    $('#view-products').classList.toggle('img-big', state.imgMode === 'big');
    if (state.scope === 'lowprice') {
      state.allColumns = buildLowColumns();
      state.columns = applyColPrefs(state.allColumns);
    } else {
      state.allColumns = buildColumns();
      state.columns = applyColPrefs(state.allColumns);
    }
    if (state.sort && !state.columns.some((c) => c.key === state.sort.key)) state.sort = null;
    const cols = state.columns;
    const rows = applyFilters();

    // 固定列左侧偏移（支持隐藏固定列后自动重排）
    const lefts = {};
    let stickyLeft = 0;
    cols.forEach((c) => {
      if (c.sticky) { lefts[c.key] = stickyLeft; stickyLeft += (c.width || 0); }
    });
    const stickyStyle = (c) => (c.sticky ? ` style="left:${lefts[c.key]}px"` : '');

    // 表头
    thead.innerHTML = '<tr>' + cols.map((c) => {
      const sortable = c.sortable !== false;
      const sorted = sortable && state.sort && state.sort.key === c.key;
      const arrow = sortable ? `<span class="sort-arrow">${sorted ? (state.sort.dir > 0 ? '▲' : '▼') : '⇅'}</span>` : '';
      const tip = c.tip ? `<span class="th-tip" data-tip="${esc(c.tip)}" aria-label="${esc(c.tip)}">!</span>` : '';
      const cls = [c.cls || '', sorted ? 'sorted' : ''].filter(Boolean).join(' ');
      return `<th class="${cls}"${stickyStyle(c)}${sortable ? ` data-sort="${c.key}"` : ''}>${esc(c.label)}${tip}${arrow}</th>`;
    }).join('') + '</tr>';

    // 分页
    const total = rows.length;
    const pages = Math.max(1, Math.ceil(total / state.pageSize));
    if (state.page > pages) state.page = pages;
    if (state.page < 1) state.page = 1;
    const start = (state.page - 1) * state.pageSize;
    const pageRows = rows.slice(start, start + state.pageSize);

    if (!pageRows.length) {
      const emptyMsg = state.scope === 'lowprice'
        ? (state.q ? '没有符合条件的低价预警' : '暂无低价预警：所有店铺已上架产品的在售价格均不低于最低售价R')
        : (state.scope === 'store' ? '该店铺当前没有已上架产品，或尚未上传该店铺的 offer_export' : '没有符合条件的产品');
      tbody.innerHTML = `<tr><td class="empty-cell" colspan="${cols.length || 1}" style="padding:46px;text-align:center;color:#6b7189">${emptyMsg}</td></tr>`;
    } else {
      tbody.innerHTML = pageRows.map((r) => '<tr>' + cols.map((c) => {
        const cls = [c.cls || '', c.sticky ? 'sticky' : ''].filter(Boolean).join(' ');
        return `<td class="${cls}"${stickyStyle(c)}>${c.render(r)}</td>`;
      }).join('') + '</tr>').join('');
    }

    // 排序交互
    $$('th[data-sort]', thead).forEach((th) => {
      th.addEventListener('click', () => {
        const key = th.dataset.sort;
        const col = cols.find((c) => c.key === key);
        if (state.sort && state.sort.key === key) state.sort.dir = -state.sort.dir;
        else state.sort = { key, dir: col && col.sortDir ? col.sortDir : -1 };
        state.page = 1;
        renderProducts();
      });
    });

    // 分页条
    pager.innerHTML = `
      <div class="pager-left">
        <span>共 <b>${fmt(total, 0)}</b> 条${(state.q || (state.scope !== 'lowprice' && (state.cargo || state.price))) ? '（已筛选）' : ''}</span>
        ${state.imgMode === 'big'
          ? '<span>每页 <b>10</b> 条（大图模式）</span>'
          : `<span>每页</span>
        <select class="input" id="pageSizeSel">${[20, 50, 100, 200].map((n) => `<option value="${n}" ${n === state.pageSize ? 'selected' : ''}>${n}</option>`).join('')}</select>
        <span>条</span>`}
        ${state.sort ? `<span>· 排序：${esc((cols.find((c) => c.key === state.sort.key) || {}).label || '')} ${state.sort.dir > 0 ? '升序' : '降序'}</span>` : ''}
      </div>
      <div class="pager-btns">
        <button class="btn btn-outline btn-sm" data-page="first" ${state.page <= 1 ? 'disabled' : ''}>« 首页</button>
        <button class="btn btn-outline btn-sm" data-page="prev" ${state.page <= 1 ? 'disabled' : ''}>上一页</button>
        <span style="padding:0 8px;font-weight:700;color:#2a2f4a">${state.page} / ${pages}</span>
        <button class="btn btn-outline btn-sm" data-page="next" ${state.page >= pages ? 'disabled' : ''}>下一页</button>
        <button class="btn btn-outline btn-sm" data-page="last" ${state.page >= pages ? 'disabled' : ''}>末页 »</button>
      </div>`;
    const pageSizeSel = $('#pageSizeSel');
    if (pageSizeSel) pageSizeSel.addEventListener('change', (e) => {
      state.pageSize = Number(e.target.value) || 20;
      state.page = 1;
      renderProducts();
    });
    $$('[data-page]', pager).forEach((btn) => btn.addEventListener('click', () => {
      const p = btn.dataset.page;
      if (p === 'first') state.page = 1;
      else if (p === 'prev') state.page = Math.max(1, state.page - 1);
      else if (p === 'next') state.page = Math.min(pages, state.page + 1);
      else if (p === 'last') state.page = pages;
      renderProducts();
      scrollEl.scrollTop = 0;
    }));

    renderKpis();
    renderStoreBanner();
    if (scrollEl._resetScroll !== false) scrollEl.scrollTop = 0;
    scrollEl._resetScroll = undefined;
  }

  // ---------------- 店铺切换 ----------------
  async function loadStore(no) {
    state.storeNo = Number(no);
    state.storeData = null;
    state.page = 1;
    state.sort = null;
    const reqId = ++state.storeReqId;
    renderProducts();
    try {
      const j = await api('/api/store/' + state.storeNo);
      if (reqId !== state.storeReqId) return;
      state.storeData = j;
      renderProducts();
    } catch (e) {
      toast(e.message, true);
    }
  }

  function buildStoreSelect() {
    const sel = $('#storeSelect');
    sel.innerHTML = state.stores.map((s) => `<option value="${s.store_no}">${s.store} · 已上架 ${s.listed}</option>`).join('');
    if (!state.storeNo || !state.stores.some((s) => Number(s.store_no) === Number(state.storeNo))) {
      const first = state.stores.find((s) => s.listed > 0) || state.stores[0];
      state.storeNo = first ? first.store_no : null;
    }
    sel.value = String(state.storeNo || '');
  }

  // 上传/恢复数据后，把「店铺已上架」下拉与上传卡片的归属店铺下拉（已上架 N）同步成最新
  function syncStoreSelects() {
    if (!state.stores || !state.stores.length) return;
    const sel = $('#storeSelect');
    if (sel && sel.options.length) {
      const cur = sel.value || String(state.storeNo || '');
      sel.innerHTML = state.stores.map((s) => `<option value="${s.store_no}">${s.store} · 已上架 ${s.listed}</option>`).join('');
      const pick = cur && state.stores.some((s) => String(s.store_no) === cur) ? cur : String(state.storeNo || '');
      const valid = pick && state.stores.some((s) => String(s.store_no) === pick)
        ? pick : String((state.stores.find((s) => s.listed > 0) || state.stores[0] || {}).store_no || '');
      state.storeNo = valid ? Number(valid) : null;
      if (valid) sel.value = valid;
    }
    ['sales', 'offers', 'returns'].forEach((k) => {
      const el = $('#pick-' + k);
      if (!el) return;
      const cur = el.value || 'auto';
      el.innerHTML = '<option value="auto">自动识别店铺</option>' +
        state.stores.map((s) => `<option value="${s.store_no}">${s.store}（已上架 ${s.listed}）</option>`).join('');
      el.value = cur && el.querySelector(`option[value="${cur}"]`) ? cur : 'auto';
    });
  }

  function setScope(scope) {
    state.scope = scope;
    state.page = 1;
    state.sort = null;
    $$('#scopeSeg .seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.scope === scope));
    $('#storeSelect').hidden = scope !== 'store';
    $('#btnKpiCfg').hidden = scope !== 'store';
    $('#cargoFilter').hidden = scope === 'lowprice';
    $('#priceFilter').hidden = scope === 'lowprice';
    closePopover();
    tickHud();
    if (scope === 'store') {
      $('#storeSelect').value = String(state.storeNo);
      if (state.storeData && state.storeData.store_no === state.storeNo) renderProducts();
      else loadStore(state.storeNo);
    } else {
      renderProducts();
    }
  }

  function setImgMode(mode) {
    state.imgMode = mode === 'big' ? 'big' : 'small';
    state.pageSize = state.imgMode === 'big' ? 10 : 20;
    state.page = 1;
    lsSet(IMG_MODE_KEY, state.imgMode);
    $$('#imgMode .img-mode-btn').forEach((b) => b.classList.toggle('active', b.dataset.img === state.imgMode));
    $('#view-products').classList.toggle('img-big', state.imgMode === 'big');
    renderProducts();
  }

  function renderCargoFilter() {
    const sel = $('#cargoFilter');
    const types = Array.from(new Set(state.rows.map((r) => r.cargo_type).filter(Boolean)));
    const cur = state.cargo;
    sel.innerHTML = '<option value="">全部货物类型</option>' + types.map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join('');
    sel.value = types.includes(cur) ? cur : '';
    state.cargo = sel.value;
  }

  // ---------------- 导出 CSV ----------------
  function exportCsv() {
    if (!state.columns.length) return;
    const cols = state.columns.filter((c) => c.csv);
    const rows = state.filtered;
    const lines = [cols.map((c) => c.label).join(',')];
    rows.forEach((r) => {
      lines.push(cols.map((c) => {
        let v = c.csv(r);
        if (v == null) v = '';
        v = String(v);
        return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
      }).join(','));
    });
    const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    const d = new Date();
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    a.href = URL.createObjectURL(blob);
    const nameMap = {
      store: `运营中台_${storeName(state.storeNo)}已上架_${stamp}.csv`,
      lowprice: `运营中台_低价预警_${stamp}.csv`,
      all: `运营中台_全部产品_${stamp}.csv`,
    };
    a.download = nameMap[state.scope] || nameMap.all;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 300);
    toast(`已导出 ${rows.length} 条`);
  }

  // ---------------- B 上传数据 ----------------
  const DAILY_DEFS = [
    { kind: 'sales', scope: 'daily', icon: '销', iconCls: 'i-sales', title: '销售数据', sub: 'sales_report_*.csv · 订单状态、销量 Qty', accept: '.csv', dropTitle: '拖入销售 CSV 或点击选择', dropSub: '支持 .csv · 按 Order ID 去重覆盖', needStore: true },
    { kind: 'offers', scope: 'daily', icon: '架', iconCls: 'i-offers', title: '上架链接数据', sub: 'offer_export.xlsx · 在售状态 / 售价 / 库存 / 上架时间', accept: '.xlsx,.xlsm', dropTitle: '拖入 offer_export 或点击选择', dropSub: '支持 .xlsx · 按 TSIN 去重覆盖', needStore: true },
    { kind: 'returns', scope: 'daily', icon: '退', iconCls: 'i-returns', title: '退货数据', sub: 'Takealot_Returns_*.xlsx · RRN / 退货原因 / Qty', accept: '.xlsx,.xlsm', dropTitle: '拖入退货表 或点击选择', dropSub: '支持 .xlsx · 按 RRN 去重覆盖', needStore: true },
  ];
  const MASTER_DEFS = [
    { kind: 'product', scope: 'master', icon: '品', iconCls: 'i-master', title: '产品信息表', accept: '.xlsx,.xlsm', needStore: false },
    { kind: 'purchase', scope: 'master', icon: '采', iconCls: 'i-master', title: '采购运费明细表', accept: '.xlsx,.xlsm', needStore: false },
    { kind: 'mapping', scope: 'master', icon: '码', iconCls: 'i-master', title: '店铺编码对照表', accept: '.xlsx,.xlsm', needStore: false },
  ];

  const TEMPLATE_LINKS = {
    product: { href: '/api/template/product', name: '产品信息表_模板.xlsx' },
    purchase: { href: '/api/template/purchase', name: '采购运费明细表_模板.xlsx' },
    mapping: { href: '/api/template/mapping', name: '店铺编码对照表_模板.xlsx' },
  };

  function masterCardHtml(d) {
    return `<div class="upload-card panel compact" data-kind="${d.kind}" data-scope="master">
      <div class="uc-head">
        <div class="uc-icon ${d.iconCls}">${d.icon}</div>
        <div class="uc-title-wrap"><div class="uc-title">${d.title}</div></div>
        <span class="badge badge-gray uc-badge" id="badge-${d.kind}">未上传</span>
      </div>
      <div class="uc-body uc-body-compact">
        <div class="uc-compact-row">
          <div class="uc-drop uc-drop-mini" id="drop-${d.kind}" tabindex="0"><span class="uc-plus">＋</span><span class="uc-drop-title">选择文件 / 拖入</span></div>
          <a class="uc-tpl-link" href="${TEMPLATE_LINKS[d.kind].href}" download="${TEMPLATE_LINKS[d.kind].name}" data-tip="下载标准模板；表头与模板不一致的文件会被拒绝导入">⬇ 下载模板</a>
        </div>
        <input type="file" hidden id="file-${d.kind}" accept="${d.accept}">
        <div class="uc-result" id="result-${d.kind}"></div>
        <div class="uc-last" id="last-${d.kind}">暂无上传记录</div>
      </div>
    </div>`;
  }

  function cardHtml(d) {
    const storeRow = d.needStore
      ? `<div class="uc-row"><label>归属店铺</label><select class="input store-pick" id="pick-${d.kind}"><option value="auto">自动识别店铺</option>${state.stores.map((s) => `<option value="${s.store_no}">${s.store}（已上架 ${s.listed}）</option>`).join('')}</select></div>`
      : '';
    return `<div class="upload-card panel" data-kind="${d.kind}" data-scope="${d.scope}">
      <div class="uc-head">
        <div class="uc-icon ${d.iconCls}">${d.icon}</div>
        <div class="uc-title-wrap"><div class="uc-title">${d.title}</div><div class="uc-sub" data-tip="${esc(d.sub)}">${esc(d.sub)}</div></div>
        <span class="badge badge-gray uc-badge" id="badge-${d.kind}">未上传</span>
      </div>
      <div class="uc-body">
        ${storeRow}
        <div class="uc-drop" id="drop-${d.kind}" tabindex="0">
          <div class="uc-drop-ico">＋</div>
          <div class="uc-drop-title">${d.dropTitle}</div>
          <div class="uc-drop-sub">${d.dropSub}</div>
        </div>
        <input type="file" hidden id="file-${d.kind}" accept="${d.accept}">
        <div class="uc-result" id="result-${d.kind}"></div>
        <div class="uc-last" id="last-${d.kind}">暂无上传记录</div>
      </div>
    </div>`;
  }

  function bindUploadCard(d) {
    const drop = $('#drop-' + d.kind);
    const input = $('#file-' + d.kind);
    drop.addEventListener('click', () => input.click());
    drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
    ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); e.stopPropagation(); drop.classList.add('drag'); }));
    ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); e.stopPropagation(); drop.classList.remove('drag'); }));
    drop.addEventListener('drop', (e) => {
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) doUpload(d, f);
    });
    input.addEventListener('change', () => { if (input.files && input.files[0]) doUpload(d, input.files[0]); });
  }

  function buildUploadGrids() {
    $('#dailyGrid').innerHTML = DAILY_DEFS.map(cardHtml).join('');
    $('#masterGrid').innerHTML = MASTER_DEFS.map(masterCardHtml).join('');
    DAILY_DEFS.concat(MASTER_DEFS).forEach(bindUploadCard);
  }

  async function doUpload(d, file) {
    const drop = $('#drop-' + d.kind);
    const resBox = $('#result-' + d.kind);
    const titleEl = drop.querySelector('.uc-drop-title');
    const oldTitle = titleEl.textContent;
    const fd = new FormData();
    fd.append('file', file);
    if (d.needStore) fd.append('store', $('#pick-' + d.kind).value);

    const ext = (file.name.match(/\.[^.]+$/) || [''])[0].toLowerCase();
    const allow = d.accept.split(',').map((s) => s.trim());
    if (!allow.includes(ext)) {
      resBox.className = 'uc-result err show';
      resBox.innerHTML = `<b>文件格式不支持：</b>${esc(ext || '无扩展名')}，请上传 ${esc(allow.join(' / '))}`;
      toast('文件格式不支持', true);
      return;
    }

    drop.classList.add('busy');
    titleEl.textContent = '正在解析并写入数据库…';
    resBox.className = 'uc-result';
    resBox.innerHTML = '';
    try {
      const j = await api(`/api/upload/${d.scope}/${d.kind}`, { method: 'POST', body: fd });
      const r = j.result || {};
      const parts = [];
      if (d.scope === 'daily') {
        parts.push(`识别店铺：<b>${esc(j.store_name || storeName(r.store_no))}</b>`);
        parts.push(`共 <b>${r.total}</b> 行`);
        parts.push(`新增 <b>${r.inserted}</b>`);
        parts.push(`更新 <b>${r.updated}</b>`);
        if (r.skipped) parts.push(`跳过 <b>${r.skipped}</b>`);
        parts.push(`未匹配SKU <b>${r.unmatched}</b>`);
      } else {
        parts.push(`共 <b>${r.total}</b> 条`);
        parts.push(`新增 <b>${r.inserted}</b> · 更新 <b>${r.updated}</b>`);
        if (r.skipped) parts.push(`跳过 <b>${r.skipped}</b>`);
        if (r.images) parts.push(`缩略图 <b>${r.images}</b> 张`);
      }
      let html = `<div class="uc-result-line">${parts.map((p) => `<span>${p}</span>`).join('')}</div>`;
      if (r.unmatched_skus && r.unmatched_skus.length) {
        html += `<div class="uc-unmatched">未匹配条形码（${r.unmatched} 个）：${esc(r.unmatched_skus.slice(0, 6).join('、'))}${r.unmatched > 6 ? ' …' : ''} <a href="javascript:void(0)" data-detail="1" style="color:#5b4bd6;font-weight:700;text-decoration:underline">查看全部</a></div>`;
      }
      resBox.className = 'uc-result show';
      resBox.innerHTML = html;
      const detailLink = resBox.querySelector('[data-detail]');
      if (detailLink) detailLink.addEventListener('click', () => openModal(`${d.title} · 未匹配条形码（${r.unmatched} 个）`, `<div style="word-break:break-all;line-height:2">${r.unmatched_skus.map(esc).join('、')}</div><p class="hint" style="margin-top:10px">未匹配原因通常是该条形码尚未出现在「店铺编码对照表」中，或归属店铺选错。补齐对照表后重新上传即可自动匹配。</p>`));
      toast(`${d.title} 上传成功`);
      await refreshAfterDataChange();
    } catch (e) {
      resBox.className = 'uc-result err show';
      resBox.innerHTML = `<b>上传失败：</b>${esc(e.message)}`;
      toast(e.message, true);
    } finally {
      drop.classList.remove('busy');
      titleEl.textContent = oldTitle;
      $('#file-' + d.kind).value = '';
    }
  }

  async function refreshAfterDataChange() {
    await Promise.all([loadOverview(true), loadUploads()]);
    updateUploadsUI();
    if (state.scope === 'store') {
      if (state.storeNo) await loadStore(state.storeNo);
    }
    if (state.view === 'products') renderProducts();
    if (state.view === 'config') renderSettings();
  }

  async function loadUploads() {
    try {
      state.uploads = await api('/api/uploads');
    } catch (e) { /* ignore */ }
  }

  function updateUploadsUI() {
    const u = state.uploads;
    if (!u) return;
    const today = u.today;

    DAILY_DEFS.forEach((d) => {
      const last = u.daily[d.kind];
      const badge = $('#badge-' + d.kind);
      const lastEl = $('#last-' + d.kind);
      if (!badge) return;
      if (last && last.created_at.slice(0, 10) === today) {
        badge.className = 'badge badge-green uc-badge';
        badge.textContent = '今日已上传 ' + last.created_at.slice(11, 16);
      } else {
        badge.className = 'badge badge-red uc-badge';
        badge.textContent = last ? '今日未上传' : '尚未上传';
      }
      if (lastEl) {
        lastEl.innerHTML = last
          ? `上次上传：<b>${esc(last.filename)}</b>（${esc(last.created_at)}）<br>店铺 ${storeName(last.store_no)} · 共 ${fmt(last.total, 0)} 行 · 新增 ${fmt(last.inserted, 0)} · 更新 ${fmt(last.updated, 0)}${last.unmatched ? ' · 未匹配 ' + last.unmatched : ''}`
          : '暂无上传记录';
      }
    });

    MASTER_DEFS.forEach((d) => {
      const last = (u.uploads || []).find((x) => x.kind === d.kind);
      const badge = $('#badge-' + d.kind);
      const lastEl = $('#last-' + d.kind);
      if (!badge) return;
      badge.className = 'badge ' + (last ? 'badge-green' : 'badge-gray') + ' uc-badge';
      badge.textContent = last ? '已入库' : '未上传';
      if (lastEl) {
        lastEl.innerHTML = last
          ? `上次：<b>${esc(last.created_at.slice(5, 16))}</b> · 共 ${fmt(last.total, 0)} 条 · 更新 ${fmt(last.updated, 0)}`
          : '暂无上传记录';
      }
    });

    // 今日截止提示
    const done = ['sales', 'offers', 'returns'].filter((k) => u.daily[k] && u.daily[k].created_at.slice(0, 10) === today).length;
    const pill = $('#deadlinePill');
    if (pill) {
      const overdue = new Date().getHours() >= 18 && done < 3;
      pill.innerHTML = `<span class="dot ${done === 3 ? 'dot-green' : overdue ? 'dot-red' : 'dot-amber'}"></span>今日 18:00 前需上传 3 项 · 已完成 ${done}/3${overdue && done < 3 ? ' · 已过截止时间' : ''}`;
    }
    const navDot = $('#navDotUpload');
    if (navDot) navDot.hidden = done === 3;

    // 上传记录表
    const tb = $('#uploadTable tbody');
    const rows = (u.uploads || []).slice(0, 40);
    tb.innerHTML = rows.length ? rows.map((x) => `<tr>
        <td>${esc(x.created_at)}</td>
        <td><span class="badge ${x.kind === 'sales' ? 'badge-blue' : x.kind === 'offers' ? 'badge-green' : x.kind === 'returns' ? 'badge-amber' : 'badge-purple'}">${esc(x.kind_label || x.kind)}</span></td>
        <td class="wrap">${esc(x.filename || '—')}</td>
        <td>${storeName(x.store_no)}</td>
        <td class="num">${fmt(x.total, 0)}</td>
        <td class="num">${fmt(x.inserted, 0)}</td>
        <td class="num">${fmt(x.updated, 0)}</td>
        <td class="num">${x.unmatched ? `<span class="neg">${fmt(x.unmatched, 0)}</span>` : '0'}</td>
        <td class="wrap hint">${esc(x.note || '')}</td>
      </tr>`).join('') : `<tr><td colspan="9" style="text-align:center;padding:30px;color:#6b7189">暂无上传记录</td></tr>`;
  }

  // ---------------- C 配置 ----------------
  function renderSettings() {
    const s = state.settings;
    if (!s) return;
    const f = s.fees || {};
    const r = s.rate || {};

    // 汇率卡片
    $('#cfgRate').textContent = isNum(Number(r.exchange_rate)) ? Number(r.exchange_rate).toFixed(4) : '—';
    $('#cfgRateBiz').textContent = r.rate_business_time || '—';
    $('#cfgRateUpdated').textContent = r.rate_updated_at || '—';
    $('#cfgRateSource').textContent = r.rate_source || '—';
    const fresh = r.rate_fetch_date && r.rate_fetch_date === state.serverDate;
    $('#cfgRateState').innerHTML = fresh
      ? `<span class="badge badge-green">今日已更新</span>`
      : `<span class="badge badge-amber">今日待更新</span>${r.rate_error ? ` <span class="hint">${esc(r.rate_error)}</span>` : ''}`;

    // 费用参数
    $('#feeDelivery').value = f.delivery_fee_r;
    $('#feePlatform').value = f.platform_rate;
    $('#feeAd').value = f.ad_rate;
    $('#feeLoss').value = f.loss_rate;
    updateAdEff();

    // 配送费档位
    const wt = s.weight_tiers || [];
    const tiers = s.delivery_tiers || [];
    let html = `<thead><tr><th>体积档（包装后 cm³）</th><th>类目 / 首档细分</th>${wt.map((w) => `<th>${esc(w.label)}<span class="th-sub">${esc(w.range)}</span></th>`).join('')}</tr></thead><tbody>`;
    const groups = [];
    tiers.forEach((t) => {
      const g = groups.find((x) => x.volume === t.volume);
      if (g) g.rows.push(t); else groups.push({ volume: t.volume, volume_range: t.volume_range, rows: [t] });
    });
    const rev = {};
    Object.keys(s.cargo_to_std || {}).forEach((k) => {
      const cat = s.cargo_to_std[k];
      (rev[cat] = rev[cat] || []).push(k);
    });
    groups.forEach((g) => {
      g.rows.forEach((t, i) => {
        const cls = g.volume === 'Standard' ? 'row-std' : g.volume === 'Large' ? 'row-large' : 'row-edge';
        html += `<tr class="${cls}">`;
        if (i === 0) {
          html += `<td rowspan="${g.rows.length}"><span class="vol-name">${esc(t.volume)}</span><span class="vol-range">${esc(t.volume_range)}</span></td>`;
        }
        let catHtml = `<span class="cat-name">${esc(t.category)}</span>`;
        if (g.volume === 'Standard') {
          const mapped = rev[t.category] || [];
          catHtml += `<span class="cat-note">适配：${mapped.length ? esc(mapped.join(' / ')) : '未映射货物类型'}</span>`;
        } else {
          catHtml += `<span class="cat-note">不分类目统一价</span>`;
        }
        html += `<td>${catHtml}</td>`;
        t.incl.forEach((inc, wi) => {
          html += `<td><div class="tier-cell"><b>R${inc.toFixed(2)}</b><span>不含税 R${t.excl[wi]}</span></div></td>`;
        });
        html += '</tr>';
      });
    });
    html += '</tbody>';
    $('#tierTable').innerHTML = html;
    const stdCats = Object.keys(rev).map((cat) => `${rev[cat].join(' / ')} → ${cat}`);
    $('#tierNote').innerHTML = `<b>计算口径：</b>配送费 = 体积档 × 重量档 交叉定价；表中展示价为含税价（不含税价 × 1.15）。Standard 档（≤35,000 cm³）的 Light 首档按类目细分，其余体积档不分类目。<br><b>货物类型映射：</b>${stdCats.map(esc).join('；')}。<br><b>重量档：</b>Light ≤7kg；Heavy 7–25kg；Heavy Plus 25–40kg；Very Heavy 40–70kg（超过 70kg 按 Very Heavy 档计）。`;

    // 货物类型与海运价格
    const types = s.cargo_types || [];
    let ch = `<thead><tr><th>选择</th><th>大类目</th><th>小类目</th><th>备注</th><th>原价 / CBM</th><th>运费 / CBM（可修改）</th></tr></thead><tbody>`;
    types.forEach((t) => {
      const picked = f.cargo_type === t.name;
      const subs = t.subs || [];
      subs.forEach((sub, i) => {
        const cls = [i === 0 ? 'group-start' : '', i === subs.length - 1 ? 'group-end' : '', 'cargo-row', picked ? 'picked' : ''].filter(Boolean).join(' ');
        ch += `<tr class="${cls}" data-cargo-row="${esc(t.name)}">`;
        if (i === 0) {
          ch += `<td class="c-radio" rowspan="${subs.length}"><input type="radio" name="cargoType" value="${esc(t.name)}" ${picked ? 'checked' : ''} title="选择 ${esc(t.name)}"></td>`;
          ch += `<td class="c-big" rowspan="${subs.length}"><span class="big-name">${esc(t.name)}</span>${t.tag ? `<span class="big-tag">${esc(t.tag)}</span>` : ''}</td>`;
        }
        ch += `<td><span class="sub-name">${esc(sub.name)}</span></td>`;
        ch += `<td><span class="sub-note">${esc(sub.note)}</span></td>`;
        if (i === 0) {
          ch += `<td class="c-base" rowspan="${subs.length}"><span class="base-val">¥${Number(t.base_rate).toLocaleString('en-US')}<small>优惠前原价</small></span></td>`;
          ch += `<td class="c-rate" rowspan="${subs.length}">
            <div class="rate-input-wrap"><span>¥</span><input type="number" min="1" max="100000" step="1" data-cargo-input="${esc(t.name)}" value="${Number(t.rate)}"><span>/CBM</span></div>
            <div class="discount" data-discount="${esc(t.name)}"></div>
          </td>`;
        }
        ch += '</tr>';
      });
    });
    ch += '</tbody>';
    $('#cargoTable').innerHTML = ch;

    $$('#cargoTable input[data-cargo-input]').forEach((inp) => inp.addEventListener('input', () => updateDiscount(inp.dataset.cargoInput)));
    $$('#cargoTable input[name="cargoType"]').forEach((rd) => rd.addEventListener('change', () => {
      $$('#cargoTable tr[data-cargo-row]').forEach((tr) => tr.classList.toggle('picked', tr.dataset.cargoRow === rd.value));
    }));
    $$('#cargoTable input[data-cargo-input]').forEach((inp) => updateDiscount(inp.dataset.cargoInput));

    renderMetricSettings();
  }

  function renderMetricSettings() {
    const grid = $('#metricGrid');
    if (!grid) return;
    const s = state.settings || {};
    const thr = s.metric_thresholds || {};
    const rules = s.metric_rules || {};
    const keys = ['margin', 'returns_6m_rate', 'sla_rate'];
    const legend = '<div class="mg-legend"><span><i class="mg-dot d-green"></i>绿色 安全</span><span><i class="mg-dot d-blue"></i>蓝色 关注</span><span><i class="mg-dot d-amber"></i>黄棕 提醒</span><span><i class="mg-dot d-red"></i>红色加粗 警告预警</span></div>';
    grid.innerHTML = legend + keys.map((k) => {
      const r = rules[k] || { label: k };
      const cuts = (thr[k] && thr[k].cuts) || [0, 0, 0];
      const desc = !!r.desc;
      const labels = desc
        ? ['绿色下限 ≥', '蓝色下限 ≥', '黄棕下限 ≥']
        : ['绿色上限 <', '蓝色上限 <', '黄棕上限 <'];
      const fields = cuts.map((v, i) => `<label class="mg-field"><span>${labels[i]}</span><div class="input-affix"><input class="input" type="number" step="0.1" data-metric-input="${k}" data-idx="${i}" value="${v}"><span>%</span></div></label>`).join('');
      const redText = desc ? `红色加粗 < ${cuts[2]}%` : `红色加粗 ≥ ${cuts[2]}%`;
      return `<div class="mg-row" data-metric="${k}">
        <div class="mg-name">${esc(r.label || k)}<small>${desc ? '越高越好' : '越低越好'}</small></div>
        <div class="mg-fields">${fields}<span class="mg-red">${esc(redText)}</span></div>
      </div>`;
    }).join('');
  }

  async function saveMetrics() {
    const thr = {};
    $$('#metricGrid input[data-metric-input]').forEach((inp) => {
      const k = inp.dataset.metricInput;
      thr[k] = thr[k] || [0, 0, 0];
      thr[k][Number(inp.dataset.idx)] = parseFloat(inp.value);
    });
    const btn = $('#btnSaveMetrics');
    btn.disabled = true;
    try {
      await api('/api/settings/metrics', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ thresholds: thr }) });
      await Promise.all([loadSettings(), loadOverview(true)]);
      renderSettings();
      if (state.scope === 'store' && state.storeNo) await loadStore(state.storeNo);
      toast('指标颜色分级已保存');
    } catch (e) { toast(e.message, true); }
    finally { btn.disabled = false; }
  }

  function updateAdEff() {
    const ad = parseFloat($('#feeAd').value);
    const eff = isNum(ad) ? ad * 1.15 : NaN;
    $('#adEff').textContent = isNum(eff) ? eff.toFixed(4) + '%' : '—';
  }

  function updateDiscount(name) {
    const inp = $(`#cargoTable input[data-cargo-input="${CSS.escape(name)}"]`);
    const el = $(`#cargoTable [data-discount="${CSS.escape(name)}"]`);
    const t = (state.settings.cargo_types || []).find((x) => x.name === name);
    if (!inp || !el || !t) return;
    const v = parseFloat(inp.value);
    if (!isNum(v)) { el.textContent = ''; el.className = 'discount zero'; return; }
    const diff = t.base_rate - v;
    if (diff > 0) { el.textContent = `较原价优惠 ¥${diff.toFixed(2)}`; el.className = 'discount'; }
    else if (diff < 0) { el.textContent = `高于原价 ¥${(-diff).toFixed(2)}`; el.className = 'discount zero'; }
    else { el.textContent = '与优惠前原价一致'; el.className = 'discount zero'; }
  }

  async function saveFees() {
    const body = {
      delivery_fee_r: parseFloat($('#feeDelivery').value),
      platform_rate: parseFloat($('#feePlatform').value),
      ad_rate: parseFloat($('#feeAd').value),
      loss_rate: parseFloat($('#feeLoss').value),
    };
    if (Object.values(body).some((v) => !isNum(v))) { toast('请填写有效的数字', true); return; }
    const btn = $('#btnSaveFees');
    btn.disabled = true;
    try {
      await api('/api/settings/fees', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      await Promise.all([loadSettings(), loadOverview(true)]);
      renderSettings();
      toast('费用参数已保存，全部产品已按新参数重算');
    } catch (e) { toast(e.message, true); }
    finally { btn.disabled = false; }
  }

  async function saveCargo() {
    const checked = $('#cargoTable input[name="cargoType"]:checked');
    if (!checked) { toast('请选择一个货物类型', true); return; }
    const rates = {};
    $$('#cargoTable input[data-cargo-input]').forEach((inp) => { rates[inp.dataset.cargoInput] = parseFloat(inp.value); });
    for (const k of Object.keys(rates)) {
      if (!isNum(rates[k]) || rates[k] <= 0) { toast(`${k} 的运费/CBM 不是有效数字`, true); return; }
    }
    const btn = $('#btnSaveCargo');
    btn.disabled = true;
    try {
      await api('/api/settings/cargo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cargo_type: checked.value, rates }) });
      await Promise.all([loadSettings(), loadOverview(true)]);
      renderSettings();
      renderCargoFilter();
      toast(`海运价格已保存 · 当前货物类型：${checked.value}`);
    } catch (e) { toast(e.message, true); }
    finally { btn.disabled = false; }
  }

  // ---------------- 店铺管理 ----------------
  function storeRowsFromState() {
    const cfg = (state.settings && Array.isArray(state.settings.stores) && state.settings.stores.length)
      ? state.settings.stores
      : (state.stores || []).map((x) => ({ no: x.store_no, name: x.store, operator: '', department: '' }));
    return cfg.slice().sort((a, b) => Number(a.no) - Number(b.no))
      .map((x) => ({ no: Number(x.no) || '', name: x.name || '', operator: x.operator || '', department: x.department || '' }));
  }

  function renderStoreMgmt() {
    const tbody = $('#storeMgmtTable tbody');
    if (!tbody) return;
    const rows = storeRowsFromState();
    tbody.innerHTML = rows.map((r) => `<tr>
      <td><input class="input" data-sf="no" type="number" min="1" max="999" value="${esc(r.no)}" style="width:92px"></td>
      <td><input class="input" data-sf="name" type="text" value="${esc(r.name)}" placeholder="如：8店" style="width:150px"></td>
      <td><input class="input" data-sf="operator" type="text" value="${esc(r.operator)}" placeholder="运营人员" style="width:140px"></td>
      <td><input class="input" data-sf="department" type="text" value="${esc(r.department)}" placeholder="归属部门" style="width:160px"></td>
      <td><button class="btn btn-outline btn-sm" type="button" data-store-del="1">删除</button></td>
    </tr>`).join('');
    $$('[data-store-del]', tbody).forEach((btn) => btn.addEventListener('click', () => btn.closest('tr').remove()));
  }

  function addStoreRow() {
    const tbody = $('#storeMgmtTable tbody');
    if (!tbody) return;
    const used = new Set($$('[data-sf="no"]', tbody).map((x) => Number(x.value)));
    let no = 1;
    while (used.has(no)) no++;
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><input class="input" data-sf="no" type="number" min="1" max="999" value="${no}" style="width:92px"></td>
      <td><input class="input" data-sf="name" type="text" value="${no}店" placeholder="如：8店" style="width:150px"></td>
      <td><input class="input" data-sf="operator" type="text" placeholder="运营人员" style="width:140px"></td>
      <td><input class="input" data-sf="department" type="text" placeholder="归属部门" style="width:160px"></td>
      <td><button class="btn btn-outline btn-sm" type="button" data-store-del="1">删除</button></td>`;
    tbody.appendChild(tr);
    $('[data-store-del]', tr).addEventListener('click', () => tr.remove());
    $('[data-sf="name"]', tr).focus();
    $('[data-sf="name"]', tr).select();
  }

  async function saveStoreMgmt() {
    const rows = $$('#storeMgmtTable tbody tr').map((tr) => {
      const get = (k) => { const el = $(`[data-sf="${k}"]`, tr); return el ? el.value.trim() : ''; };
      return { no: Number(get('no')), name: get('name'), operator: get('operator'), department: get('department') };
    });
    if (!rows.length) { toast('至少保留一个店铺', true); return; }
    const btn = $('#btnSaveStores');
    btn.disabled = true;
    try {
      await api('/api/settings/stores', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stores: rows }),
      });
      await Promise.all([loadSettings(), loadOverview(false)]);
      if (state.storeData && !state.stores.some((x) => Number(x.store_no) === Number(state.storeNo))) state.storeData = null;
      buildUploadGrids();
      updateUploadsUI();
      renderStoreMgmt();
      renderSideAccount();
      toast(`已保存 ${rows.length} 个店铺，上传模板与校验规则已同步更新`);
    } catch (e) { toast(e.message, true); }
    finally { btn.disabled = false; }
  }

  function resetCargo() {
    const s = state.settings;
    if (!s) return;
    const def = s.defaults || {};
    $$('#cargoTable input[data-cargo-input]').forEach((inp) => {
      const t = (s.cargo_types || []).find((x) => x.name === inp.dataset.cargoInput);
      if (t) { inp.value = t.default_rate; updateDiscount(t.name); }
    });
    $$('#cargoTable input[name="cargoType"]').forEach((rd) => {
      rd.checked = rd.value === def.cargo_type;
      $$('#cargoTable tr[data-cargo-row]').forEach((tr) => tr.classList.toggle('picked', tr.dataset.cargoRow === rd.value && rd.checked));
    });
    toast('已恢复默认价与默认货物类型（普货类），点击保存后生效');
  }

  async function refreshRate() {
    const btn = $('#btnRefreshRate');
    btn.disabled = true;
    const old = btn.textContent;
    btn.textContent = '正在获取央行中间价…';
    try {
      const j = await api('/api/rate/refresh', { method: 'POST' });
      await Promise.all([loadSettings(), loadOverview(true)]);
      renderSettings();
      toast(`汇率已更新：1 CNY = ${Number(j.rate.exchange_rate).toFixed(4)} ZAR`);
    } catch (e) {
      toast(e.message, true);
      await loadSettings();
      renderSettings();
    } finally { btn.disabled = false; btn.textContent = old; }
  }

  // ---------------- 数据备份（配置页 → 数据备份） ----------------
  function fmtBytes(n) {
    const v = Number(n);
    if (!isFinite(v)) return '—';
    if (v < 1024) return Math.max(0, Math.round(v)) + ' B';
    if (v < 1024 * 1024) return (v / 1024).toFixed(1) + ' KB';
    return (v / 1024 / 1024).toFixed(2) + ' MB';
  }
  async function renderBackupPanel() {
    const tb = $('#bkTable tbody');
    const stEl = $('#bkStatus');
    if (!tb || !window.TKLOPS_BACKUP) return;
    try {
      const list = await window.TKLOPS_BACKUP.list();
      const total = list.reduce((s, b) => s + (Number(b.size) || 0), 0);
      if (stEl) {
        stEl.innerHTML = list.length
          ? `已保存 <b>${list.length}</b> 份备份（每日 03:00 自动） · 最近：<b>${esc(list[0].date)} ${esc(String(list[0].created_at || '').slice(11, 16))}</b> · 共占用 <b>${fmtBytes(total)}</b>`
          : '暂无备份 · 每日 03:00 自动备份，最多保留 30 天';
      }
      tb.innerHTML = list.length ? list.map((b) => {
        const c = b.counts || {};
        return `<tr data-date="${esc(b.date)}">
          <td class="bk-date">${esc(b.date)}</td>
          <td class="bk-time">${esc(String(b.created_at || '').slice(11, 19) || '—')}</td>
          <td><span class="bk-tag ${b.reason === 'manual' ? 'manual' : ''}">${b.reason === 'manual' ? '手动' : '自动'}</span></td>
          <td class="num">${fmt(Number(c.products) || 0, 0)}</td>
          <td class="num">${fmt(Number(c.sales) || 0, 0)}</td>
          <td class="num">${fmt(Number(c.offers) || 0, 0)}</td>
          <td class="num">${fmt(Number(c.returns) || 0, 0)}</td>
          <td class="num">${fmt(Number(c.uploads) || 0, 0)}</td>
          <td class="num">${fmtBytes(b.size)}</td>
          <td><div class="bk-act">
            <button class="btn btn-outline" type="button" data-bak="restore" data-date="${esc(b.date)}">恢复</button>
            <button class="btn btn-outline" type="button" data-bak="download" data-date="${esc(b.date)}">下载</button>
            <button class="btn danger" type="button" data-bak="del" data-date="${esc(b.date)}">删除</button>
          </div></td>
        </tr>`;
      }).join('') : '<tr><td colspan="10" class="bk-empty">暂无备份</td></tr>';
    } catch (e) {
      if (stEl) stEl.textContent = '读取备份失败：' + ((e && e.message) || e);
      tb.innerHTML = '<tr><td colspan="10" class="bk-empty">读取备份失败</td></tr>';
    }
  }
  async function backupNow() {
    const btn = $('#btnBackupNow');
    if (!window.TKLOPS_BACKUP) return;
    if (btn) { btn.disabled = true; btn.textContent = '备份中…'; }
    try {
      const r = await window.TKLOPS_BACKUP.create('manual');
      toast(`已备份今日数据（产品 ${fmt(r.counts.products, 0)} · 销售 ${fmt(r.counts.sales, 0)} · 上架 ${fmt(r.counts.offers, 0)}）`);
      await renderBackupPanel();
    } catch (e) { toast('备份失败：' + ((e && e.message) || e), true); }
    finally { if (btn) { btn.disabled = false; btn.textContent = '立即备份'; } }
  }

  // ---------------- 数据加载 ----------------
  async function loadOverview(silentRender) {
    const j = await api('/api/overview');
    state.rows = j.rows || [];
    state.lowAlerts = j.low_alerts || [];
    state.meta = j.meta || null;
    state.stores = j.stores || [];
    state.serverDate = j.server_date || '';
    syncStoreSelects();
    renderSide();
    renderCargoFilter();
    if (state.view === 'products' && !silentRender) renderProducts();
  }

  async function loadSettings() {
    state.settings = await api('/api/settings');
  }

  // ---------------- 事件绑定与启动 ----------------
  function bindStatic() {
    $$('#sideNav .nav-item').forEach((a) => a.addEventListener('click', (e) => {
      e.preventDefault();
      if (a.dataset.tool) switchView('tool-' + a.dataset.tool);
      else switchView(a.dataset.view);
    }));
    window.addEventListener('hashchange', () => {
      const v = (location.hash || '#products').replace('#', '');
      if (v === state.view) return;
      if (/^tool-/.test(v) && TOOL_META[v.slice(5)]) switchView(v, true);
      else if (VIEW_META[v]) switchView(v, true);
    });
    $$('#cfgTabs .cfg-tab').forEach((b) => b.addEventListener('click', () => switchConfigTab(b.dataset.tab)));
    const accBtn = $('#sfAccountBtn');
    if (accBtn) accBtn.addEventListener('click', () => {
      state.cfgTab = 'account';
      switchView('config');
      switchConfigTab('account');
    });
    const logoutBtn = $('#sfLogout');
    if (logoutBtn) logoutBtn.addEventListener('click', () => {
      if (window.confirm('确定退出登录？')) {
        if (window.ToolboxAuth && window.ToolboxAuth.logout) window.ToolboxAuth.logout();
      }
    });
    document.addEventListener('toolbox:auth-change', renderSideAccount);
    const bakNow = $('#btnBackupNow');
    if (bakNow) bakNow.addEventListener('click', backupNow);
    const bakFileBtn = $('#btnBackupFile');
    const bakFile = $('#bkImportFile');
    if (bakFileBtn && bakFile) {
      bakFileBtn.addEventListener('click', () => { bakFile.value = ''; bakFile.click(); });
      bakFile.addEventListener('change', async () => {
        const f = bakFile.files && bakFile.files[0];
        if (!f) return;
        try {
          const obj = JSON.parse(await f.text());
          if (!window.confirm('从文件恢复将覆盖当前浏览器内的全部数据，确定继续？')) return;
          await window.TKLOPS_BACKUP.importObj(obj);
          toast('数据已恢复，正在刷新…');
          setTimeout(() => location.reload(), 700);
        } catch (err) { toast('恢复失败：' + ((err && err.message) || err), true); }
      });
    }
    const bkTable = $('#bkTable');
    if (bkTable) bkTable.addEventListener('click', async (e) => {
      const btn = e.target.closest ? e.target.closest('button[data-bak]') : null;
      if (!btn) return;
      const date = btn.dataset.date, act = btn.dataset.bak;
      try {
        if (act === 'download') { await window.TKLOPS_BACKUP.download(date); toast('备份文件已下载'); return; }
        if (act === 'del') {
          if (!window.confirm(`确定删除 ${date} 的备份？`)) return;
          await window.TKLOPS_BACKUP.remove(date);
          toast('已删除 ' + date + ' 的备份');
          await renderBackupPanel();
          return;
        }
        if (act === 'restore') {
          if (!window.confirm(`恢复 ${date} 的备份将覆盖当前产品列表、上传数据与配置，确定继续？`)) return;
          btn.disabled = true; btn.textContent = '恢复中…';
          await window.TKLOPS_BACKUP.restore(date);
          toast('已恢复到 ' + date + ' 的备份，正在刷新…');
          setTimeout(() => location.reload(), 700);
        }
      } catch (err) {
        toast('操作失败：' + ((err && err.message) || err), true);
        if (btn) { btn.disabled = false; btn.textContent = '恢复'; }
      }
    });
    document.addEventListener('tklops:backup-change', () => {
      if (state.view === 'config' && state.cfgTab === 'backup') renderBackupPanel();
    });

    $$('#scopeSeg .seg-btn').forEach((b) => b.addEventListener('click', () => setScope(b.dataset.scope)));
    $$('#imgMode .img-mode-btn').forEach((b) => b.addEventListener('click', () => setImgMode(b.dataset.img)));
    $('#storeSelect').addEventListener('change', (e) => { if (e.target.value) loadStore(Number(e.target.value)); });
    let searchTimer = null;
    $('#searchInput').addEventListener('input', (e) => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => { state.q = e.target.value; state.page = 1; renderProducts(); }, 180);
    });
    $('#cargoFilter').addEventListener('change', (e) => { state.cargo = e.target.value; state.page = 1; renderProducts(); });
    $('#priceFilter').addEventListener('change', (e) => { state.price = e.target.value; state.page = 1; renderProducts(); });
    $('#btnExport').addEventListener('click', exportCsv);

    $('#btnColsCfg').addEventListener('click', (e) => {
      e.stopPropagation();
      if (popAnchor === e.currentTarget) { closePopover(); return; }
      popAnchor = e.currentTarget;
      paintColsPopover();
    });
    $('#btnKpiCfg').addEventListener('click', (e) => {
      e.stopPropagation();
      if (popAnchor === e.currentTarget) { closePopover(); return; }
      popAnchor = e.currentTarget;
      paintKpiPopover();
    });
    $('#popover').addEventListener('click', (e) => e.stopPropagation());
    document.addEventListener('click', (e) => {
      const h = e.target.closest ? e.target.closest('.store-hover') : null;
      $$('.store-hover.open').forEach((el) => { if (el !== h) el.classList.remove('open'); });
      if (h) { e.stopPropagation(); h.classList.toggle('open'); }
    });
    document.addEventListener('click', () => closePopover());
    window.addEventListener('resize', () => closePopover());

    $('#feeAd').addEventListener('input', updateAdEff);
    $('#btnSaveFees').addEventListener('click', saveFees);
    $('#btnSaveCargo').addEventListener('click', saveCargo);
    $('#btnResetCargo').addEventListener('click', resetCargo);
    $('#btnRefreshRate').addEventListener('click', refreshRate);
    const btnMetrics = $('#btnSaveMetrics');
    if (btnMetrics) btnMetrics.addEventListener('click', saveMetrics);
    const btnAddStore = $('#btnAddStore');
    if (btnAddStore) btnAddStore.addEventListener('click', addStoreRow);
    const btnSaveStores = $('#btnSaveStores');
    if (btnSaveStores) btnSaveStores.addEventListener('click', saveStoreMgmt);

    $('#modalClose').addEventListener('click', closeModal);
    $('#modalMask').addEventListener('click', (e) => { if (e.target.id === 'modalMask') closeModal(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeModal(); closePopover(); } });
  }

  async function init() {
    bindStatic();
    initTips();
    try {
      const [ov, up, st] = await Promise.all([api('/api/overview'), api('/api/uploads'), api('/api/settings')]);
      state.rows = ov.rows || [];
      state.lowAlerts = ov.low_alerts || [];
      state.meta = ov.meta;
      state.stores = ov.stores || [];
      state.serverDate = ov.server_date || '';
      state.uploads = up;
      state.settings = st;
    } catch (e) {
      toast('初始化失败：' + e.message, true);
    }
    buildStoreSelect();
    buildUploadGrids();
    renderSide();
    renderCargoFilter();
    renderSettings();
    updateUploadsUI();
    $('#btnKpiCfg').hidden = state.scope !== 'store';
    $$('#imgMode .img-mode-btn').forEach((b) => b.classList.toggle('active', b.dataset.img === state.imgMode));
    $('#view-products').classList.toggle('img-big', state.imgMode === 'big');
    renderSideAccount();
    const v = (location.hash || '#products').replace('#', '');
    if (/^tool-/.test(v) && TOOL_META[v.slice(5)]) switchView(v, true);
    else switchView(VIEW_META[v] ? v : 'products', true);

    tickHud();
    setInterval(tickHud, 1000);
    loadHud(false);
    setInterval(() => loadHud(true), 15 * 60 * 1000);
  }

  document.addEventListener('DOMContentLoaded', init);
})();
