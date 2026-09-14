# Takealot 选品工作台 · 飞书自动录入代理

选品工作台点「录入初选表 / Pass 该产品」时，会把数据 POST 到这个 Cloudflare Worker，由它持有飞书密钥、追加记录到你的飞书多维表格。

## 一、创建飞书内部应用
1. 打开 https://open.feiishu.cn （飞书开放平台）→ 开发者后台 → 创建应用 → **企业自建应用**（内部应用）。
2. 记下 **App ID** 与 **App Secret**（凭证与基础信息页）。
3. 开通权限：左侧「权限管理」搜索并添加：
   - `bitable:app`（查看、评论、导出多维表格）— 只读即可发现表
   - `bitable:app:readonly` 不够，需要写：**`bitable:record`** 相关写权限，或直接勾 **`bitable:app:write`** 与 **`bitable:record:write`**（不同版本命名略有差异，确保有「新增记录」权限）。
4. 发布应用（版本管理 → 创建版本 → 申请发布）。发布后应用才生效。
5. 把应用添加为多维表格的协作者：打开你的多维表格 → 右上角「…」→ 更多 → 添加协作者 → 搜索该应用 → 赋予**可编辑**权限。

## 二、准备多维表格（字段 schema）
新建一个多维表格，按以下字段名建列（名称必须一致，分类用单选）：

| 字段名 | 类型 |
|---|---|
| 产品名称 | 文本 |
| 中文关键词 | 文本 |
| 英文搜索词 | 文本 |
| 尺寸(cm) | 文本 |
| 重量(kg) | 文本 |
| 售价(ZAR) | 数字 |
| 采购价(¥) | 文本 |
| 采购链接 | 文本 |
| 类目 | 文本 |
| 毛利率 | 文本 |
| 毛利额(ZAR) | 文本 |
| 头程(ZAR) | 文本 |
| 尾程(ZAR) | 文本 |
| 平台扣费(ZAR) | 文本 |
| 广告费(ZAR) | 文本 |
| 调研结论 | 文本 |
| 分类 | **单选**（选项：`1-初选` 与 `3-pass/暂缓`） |
| 录入时间 | 文本 |

> 从浏览器地址栏拿到两个值：
> - `app_token`：`https://feishu.cn/base/【这段】?...`
> - `table_id`：`.../tables/【这段】/...`

## 三、部署 Cloudflare Worker
1. 登录 https://workers.cloudflare.com → 创建 Worker。
2. 把 `feishu-proxy.js` 内容粘贴进编辑器，保存。
3. Settings → Variables → 添加以下 **Secret / 环境变量**：
   - `FEISHU_APP_ID`
   - `FEISHU_APP_SECRET`
   - `FEISHU_APP_TOKEN`
   - `FEISHU_TABLE_ID`
4. 部署后复制 Worker 地址（形如 `https://takealot-feed.你的子域.workers.dev`）。

## 四、在选品工作台配置
打开选品工作台 → ⚙️ AI / 飞书设置 → 把上面 Worker 地址填进「飞书代理 URL」→ 保存。
之后点「录入初选表 / Pass」即自动写入飞书对应分类。

## 降级说明
若「飞书代理 URL」留空，按钮会自动把整理好的内容复制到剪贴板，你粘贴进飞书即可（不丢数据）。
