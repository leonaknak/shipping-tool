// Takealot 选品工作台 — 飞书多维表格写入代理
// 部署：Cloudflare Workers（免费版即可）。在 Worker 的 Variables/Secrets 中设置以下变量：
//   FEISHU_APP_ID      飞书内部应用 app_id
//   FEISHU_APP_SECRET  飞书内部应用 app_secret
//   FEISHU_APP_TOKEN   多维表格的 app_token（URL 里那段）
//   FEISHU_TABLE_ID    数据表 table_id（浏览器地址栏 tables/ 后面那段）
// 多维表格需预先建好字段（见 README），并把该应用添加为表格协作者（可编辑）。

let tokenCache = { token: null, expire: 0 };

async function getTenantToken(env) {
  const now = Date.now();
  if (tokenCache.token && tokenCache.expire > now + 60000) return tokenCache.token;
  const r = await fetch('https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ app_id: env.FEISHU_APP_ID, app_secret: env.FEISHU_APP_SECRET })
  });
  const j = await r.json();
  if (j.code !== 0) throw new Error('获取飞书 token 失败: ' + j.msg);
  tokenCache = { token: j.tenant_access_token, expire: now + (j.expire - 300) * 1000 };
  return tokenCache.token;
}

function buildFields(d) {
  return {
    '产品名称': d.productName || '',
    '中文关键词': (d.cnKeywords || '').replace(/\n/g, ' / '),
    '英文搜索词': (d.enSearchTerms || []).join(' / '),
    '尺寸(cm)': d.dimensions || '',
    '重量(kg)': d.weight || '',
    '售价(ZAR)': parseFloat(d.price) || 0,
    '采购价(¥)': d.purchasePrice || '',
    '采购链接': d.purchaseLink || '',
    '类目': d.categoryField || '',
    '毛利率': d.profit && d.profit.marginRate || '',
    '毛利额(ZAR)': d.profit && d.profit.profitAmount || '',
    '头程(ZAR)': d.profit && d.profit.headCost || '',
    '尾程(ZAR)': d.profit && d.profit.tailCost || '',
    '平台扣费(ZAR)': d.profit && d.profit.platformFee || '',
    '广告费(ZAR)': d.profit && d.profit.adFee || '',
    '调研结论': d.research || '',
    '分类': d.category || '',
    '录入时间': d.time || ''
  };
}

async function appendRecord(env, fields) {
  const token = await getTenantToken(env);
  const url = 'https://open.feishu.cn/open-apis/bitable/v1/apps/' + env.FEISHU_APP_TOKEN + '/tables/' + env.FEISHU_TABLE_ID + '/records';
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
    body: JSON.stringify({ fields })
  });
  const j = await r.json();
  if (j.code !== 0) throw new Error('写入失败: ' + j.msg);
  return j.data.record;
}

function corsHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Content-Type': 'application/json'
  };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(origin) });
    if (request.method !== 'POST') return new Response(JSON.stringify({ ok: false, error: 'Method not allowed' }), { status: 405, headers: corsHeaders(origin) });
    try {
      const d = await request.json();
      const fields = buildFields(d);
      const rec = await appendRecord(env, fields);
      return new Response(JSON.stringify({ ok: true, recordId: rec.record_id }), { status: 200, headers: corsHeaders(origin) });
    } catch (e) {
      return new Response(JSON.stringify({ ok: false, error: String(e.message || e) }), { status: 500, headers: corsHeaders(origin) });
    }
  }
};
