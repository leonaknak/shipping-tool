/* Takealot利润快算 V1 · 纯前端版（GitHub Pages）
 * 数据来自 tkl-profit-data.js，算法与本地 Flask 版 profit_engine.py / cargo_match.py 保持一致。
 * 保存记录使用浏览器 localStorage，不上传任何数据。
 */
const D = window.PF_DATA || {};
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>\"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmtNum = (v, d = 2) => Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: d });
const round = (v, n = 2) => { const p = Math.pow(10, n); return Math.round((Number(v) + Number.EPSILON) * p) / p; };
const fmtPrice = (v) => { try { return String(round(Number(v), 2)); } catch (e) { return String(v); } };

function toast(msg, isError) {
  const el = $('toast'); if (!el) return;
  el.textContent = msg; el.className = 'toast show' + (isError ? ' error' : '');
  clearTimeout(el._t); el._t = setTimeout(() => { el.className = 'toast'; }, 3000);
}

/* ============================================================ 词库 */
const ZH2EN = {
  "电视柜": ["tv", "cabinet", "stand", "entertainment unit", "furniture"],
  "电视架": ["tv", "mount", "stand", "bracket"],
  "淋浴": ["shower", "bathroom", "bath"],
  "花洒": ["shower", "bathroom"],
  "水槽": ["sink", "kitchen", "basin"],
  "洗手盆": ["basin", "sink", "bathroom"],
  "儿童自行车": ["bicycle", "bike", "kids", "children"],
  "自行车": ["bicycle", "bike", "cycling"],
  "洗发水": ["shampoo", "hair care"],
  "护发素": ["conditioner", "hair care"],
  "染发": ["hair colour", "hair color", "hair care"],
  "面膜": ["masks", "skin care"],
  "护肤": ["skin care", "moisturisers", "creams"],
  "香水": ["fragrances", "perfume"],
  "彩妆": ["cosmetics", "makeup", "lips", "eyes"],
  "化妆品": ["cosmetics", "beauty", "skin care"],
  "耳机": ["headphones", "headsets", "audio"],
  "音箱": ["speakers", "audio", "home audio"],
  "音响": ["audio", "speakers", "amplifiers"],
  "麦克风": ["microphones", "audio"],
  "相机": ["cameras", "photography", "video"],
  "望远镜": ["telescopes", "binoculars", "scopes"],
  "电脑": ["computers", "laptops", "desktop"],
  "显示器": ["monitors", "displays"],
  "鼠标": ["mouse", "peripherals", "accessories"],
  "键盘": ["keyboard", "peripherals", "accessories"],
  "内存": ["memory", "computer memory", "components"],
  "显卡": ["graphics card", "components"],
  "主板": ["motherboard", "components"],
  "手机": ["mobile devices", "smartphones", "mobile"],
  "平板": ["tablets", "mobile devices"],
  "手表": ["wearable", "smartwatch", "watches"],
  "游戏": ["games", "gaming", "consoles", "video games"],
  "玩具": ["toys", "games"],
  "积木": ["toys", "building blocks", "games"],
  "麻将": ["games", "toys", "board games"],
  "家具": ["furniture", "home", "bedroom", "living"],
  "沙发": ["sofas", "furniture", "living"],
  "床": ["bed", "bedroom", "furniture"],
  "灯": ["lighting", "lamps", "home"],
  "厨房": ["kitchen", "homeware", "cookware"],
  "锅": ["cookware", "kitchen", "pots"],
  "刀具": ["knives", "kitchen", "cutlery"],
  "收纳": ["storage", "homeware", "organization"],
  "清洁": ["cleaning", "household", "homeware"],
  "宠物": ["pets", "pet supplies"],
  "狗": ["pets", "dog"],
  "猫": ["pets", "cat"],
  "婴儿": ["baby", "nappies", "baby clothing"],
  "尿布": ["nappies", "baby"],
  "服装": ["clothing", "fashion", "apparel"],
  "鞋": ["shoes", "footwear", "fashion"],
  "包": ["bags", "luggage", "handbags"],
  "背包": ["bags", "backpacks", "luggage"],
  "行李箱": ["luggage", "travel", "bags"],
  "饰品": ["jewellery", "jewelry", "accessories"],
  "运动": ["sport", "fitness", "outdoor"],
  "健身": ["fitness", "sport", "exercise"],
  "户外": ["outdoor", "garden", "camping"],
  "园艺": ["garden", "outdoor", "plants"],
  "汽车": ["automotive", "car", "vehicle"],
  "汽配": ["automotive", "car parts", "accessories"],
  "工具": ["tools", "hardware", "diy"],
  "书": ["books", "media"],
  "软件": ["software", "computers"],
  "酒": ["liquor", "wine", "spirits", "beer"],
  "食品": ["food", "grocery", "non-perishable"],
  "电池": ["batteries", "electronics"],
  "充电": ["chargers", "accessories", "mobile"],
  "生态缸": ["aquarium", "fish tank", "garden", "pets"],
  "鱼缸": ["aquarium", "fish tank", "pets"],
  "水族": ["aquarium", "pets"],
  "血压计": ["blood pressure", "health", "medical"],
  "体温计": ["thermometer", "health", "medical"],
  "血氧仪": ["oximeter", "health", "medical"],
  "口罩": ["masks", "health", "medical"],
  "消毒": ["disinfectant", "household", "health"],
  "蓝牙": ["bluetooth", "audio", "mobile accessories"],
  "婴儿食品": ["baby food", "baby"],
  "头盔": ["helmet", "sport", "safety"],
  "电视": ["tv", "television"],
  "书桌": ["desk", "tables & desks", "office furniture"],
  "办公桌": ["desk", "tables & desks", "office furniture"],
  "餐桌": ["dining table", "tables & desks", "furniture"],
  "茶几": ["coffee table", "furniture", "tables & desks"],
  "衣柜": ["wardrobe", "armoires & wardrobes", "furniture"],
  "鞋柜": ["shoe cabinet", "cabinet", "furniture"],
  "书架": ["bookshelf", "shelving", "furniture"],
  "椅子": ["chair", "chairs & seating", "furniture"],
  "床垫": ["mattress", "bed", "furniture"],
  "充电宝": ["power bank", "powerbank", "portable charger"],
  "移动电源": ["power bank", "powerbank"],
  "笔记本电脑": ["laptop", "notebook", "computers"],
  "笔记本": ["laptop", "notebook", "computers"],
  "路由器": ["router", "networking", "electronics"]
};
const EN_EXPAND = {
  "cabinet": "cabinet storage furniture", "stand": "stand mount furniture",
  "tv": "tv television audio visual", "shower": "shower bathroom bath",
  "sink": "sink kitchen basin", "bicycle": "bicycle bike cycling sport",
  "headphones": "headphones headsets audio", "monitor": "monitor displays computers",
  "speaker": "speakers audio home audio", "camera": "cameras photography video"
};
/* 属性域消歧：电视柜属家具而非电器，避免被"电视"字面误导 */
const DOMAIN_SIGNATURES = {
  furniture: ["furniture","sofa","couch","bed","desk","table","chair","cabinet","stand","shelving","wardrobe","armoire","mattress","homeware","entertainment center","coffee table","bookshelf","dining","living room"],
  electronics: ["tv","television","audio","amplifier","speaker","headphone","monitor","camera","laptop","computer","phone","mobile","gaming","console","electronic","projector"],
  beauty: ["beauty","cosmetic","shampoo","hair care","skin care","fragrance","makeup","lotion","conditioner"],
  health: ["health","medical","blood pressure","thermometer","oximeter","vitamin"],
  baby: ["baby","nappy","nappies","toddler","infant","stroller"],
  food: ["food","grocery","snack","beverage","liquor","wine","coffee","tea","sauce"],
  clothing: ["clothing","apparel","fashion","shoe","footwear","bag","jewellery","watch"],
  sports: ["sport","fitness","outdoor","camping","cycling","bicycle","exercise"],
  auto: ["automotive","car parts","vehicle","motorcycle","tyre","tire"]
};
const PRODUCT_HINTS = {
  "电视": ["electronics", ["tv","television"]],
  "电视柜": ["furniture", ["entertainment center","tv stand","tv unit","furniture","living room"]],
  "电视架": ["furniture", ["tv stand","tv mount","mounts & brackets","stand"]],
  "书桌": ["furniture", ["tables & desks","desk","office furniture","workstation"]],
  "办公桌": ["furniture", ["tables & desks","desk","office furniture"]],
  "餐桌": ["furniture", ["dining table","tables & desks","furniture"]],
  "茶几": ["furniture", ["coffee table","tables & desks","furniture"]],
  "衣柜": ["furniture", ["wardrobe","armoires","furniture"]],
  "鞋柜": ["furniture", ["cabinet","storage","furniture"]],
  "书架": ["furniture", ["shelving","bookshelf","storage","furniture"]],
  "椅子": ["furniture", ["chairs & seating","chair","furniture"]],
  "床垫": ["furniture", ["mattress","bed","furniture"]],
  "沙发": ["furniture", ["sofas","furniture","living"]],
  "家具": ["furniture", ["furniture","homeware","living room"]],
  "充电宝": ["electronics", ["power bank","powerbank","portable charger"]],
  "移动电源": ["electronics", ["power bank","powerbank"]],
  "洗发水": ["beauty", ["shampoo","hair care"]],
  "护发素": ["beauty", ["conditioner","hair care"]],
  "面膜": ["beauty", ["skin care","masks"]],
  "血压计": ["health", ["blood pressure","medical"]],
  "婴儿推车": ["baby", ["stroller","baby"]],
  "儿童自行车": ["sports", ["bicycle","bike","cycling"]],
  "自行车": ["sports", ["bicycle","bike","cycling"]],
  "tv stand": ["furniture", ["entertainment center","tv stand","furniture"]],
  "tv cabinet": ["furniture", ["entertainment center","tv stand","furniture"]],
  "desk": ["furniture", ["tables & desks","desk","office furniture"]],
  "power bank": ["electronics", ["power bank","powerbank"]],
  "shampoo": ["beauty", ["shampoo","hair care"]]
};
const PRODUCT_CORE = {
  "电视柜": ["entertainment center","tv stand"], "电视架": ["tv stand","mounts & brackets"],
  "电视": ["televisions","television"], "书桌": ["desk"], "办公桌": ["desk"],
  "餐桌": ["dining table","tables & desks"], "茶几": ["coffee table"], "衣柜": ["wardrobe","armoires"],
  "椅子": ["chairs & seating","chair"], "床垫": ["mattress"], "沙发": ["sofa"], "家具": ["furniture"],
  "充电宝": ["power bank","powerbank"], "移动电源": ["power bank","powerbank"],
  "洗发水": ["shampoo"], "护发素": ["conditioner"], "血压计": ["blood pressure","health care"],
  "tv stand": ["tv stand","entertainment center"], "desk": ["desk"],
  "power bank": ["power bank","powerbank"], "shampoo": ["shampoo"]
};
function getProductHint(name) {
  const nm = String(name || '').trim(), low = _norm(nm);
  const keys = Object.keys(PRODUCT_HINTS).sort((a, b) => b.length - a.length);
  for (const key of keys) {
    if (nm.includes(key) || (/[a-z]/.test(key) && low.includes(key))) return PRODUCT_HINTS[key];
  }
  return [null, []];
}
function getProductCore(name) {
  const nm = String(name || '').trim(), low = _norm(nm);
  const keys = Object.keys(PRODUCT_CORE).sort((a, b) => b.length - a.length);
  for (const key of keys) {
    if (nm.includes(key) || (/[a-z]/.test(key) && low.includes(key))) return PRODUCT_CORE[key];
  }
  return [];
}
function detectDomains(text) {
  const low = _norm(text), out = {};
  for (const [dom, sigs] of Object.entries(DOMAIN_SIGNATURES)) {
    const n = sigs.filter(s => low.includes(s)).length;
    if (n) out[dom] = n;
  }
  return out;
}
const EN2ZH_FALLBACK = [
  ["data storage", "数据存储"], ["tool storage", "工具收纳"], ["storage & shelving", "储物架"],
  ["cabinets & storage", "柜类收纳"], ["storage & organization", "收纳整理"], ["water storage", "储水容器"],
  ["storage & packs", "收纳包袋"], ["home audio", "家庭音响"], ["shelving", "置物架"],
  ["storage", "收纳"], ["organization", "整理"], ["tools", "工具"], ["hardware", "五金"],
  ["furniture", "家具"], ["kitchen", "厨房"], ["bathroom", "卫浴"], ["beauty", "美妆"],
  ["health", "健康"], ["baby", "母婴"], ["pet", "宠物"], ["electronics", "电子产品"],
  ["phones", "手机"], ["computers", "电脑"], ["clothing", "服装"], ["shoes", "鞋类"],
  ["sports", "运动"], ["toys", "玩具"], ["garden", "园艺"], ["automotive", "汽配"],
  ["cleaning", "清洁"], ["laundry", "洗衣"], ["food", "食品"],
  ["office furniture & storage", "办公家具与收纳"], ["computer components", "电脑配件"],
  ["camping & outdoor", "户外露营"], ["homeware", "家居用品"], ["bed & bathroom", "床品卫浴"],
  ["armoires & wardrobes", "衣柜"], ["boxes & organisers", "收纳盒"], ["work benches", "工作台"],
  ["sanitisation", "消毒清洁"], ["sanitization", "消毒清洁"], ["office furniture", "办公家具"],
  ["armoires", "衣柜"], ["wardrobes", "衣柜"], ["diy", "DIY工具"], ["camping", "露营"], ["outdoor", "户外"]
];
const REGULATED_RULES = [
  ["SAHPRA 医疗器械/药品", ["医疗器械", "体温计", "脉搏血氧", "血氧仪", "雾化器", "氧气浓缩", "血压计", "口罩", "n95", "kf94", "kn95", "避孕套", "药品", "medical device", "thermometer", "pulse oximeter", "nebulizer", "oxygen concentrator", "blood pressure", "n95", "kf94", "kn95", "condom"]],
  ["R638 食品/婴儿食品", ["食品", "婴儿食品", "food", "baby food"]],
  ["ICASA 无线通信", ["蓝牙", "wifi", "无线", "蜂窝", "对讲", "nfc", "gps", "rfid", "bluetooth", "wifi", "cellular", "2-way radio", "radio", "nfc", "gps", "broadcast", "ant+", "rfid"]],
  ["NRCS 汽车/电器件", ["安全座椅", "摩托车头盔", "头盔", "冰箱", "冷冻柜", "炉灶", "洗碗机", "洗衣机", "烘干机", "吸尘器", "加热器", "电熨斗", "电热毯", "风扇", "吹风机", "音响", "收音机", "延长线", "插线板", "电线", "电缆", "线缆", "car seat", "helmet", "refrigerator", "freezer", "stove", "dishwasher", "washing machine", "tumble dryer", "vacuum", "heater", "iron", "heated blanket", "fan", "hairdryer", "hi-fi", "radio", "cable", "extension", "cord", "nrcs"]],
  ["消毒/杀菌剂前置审批", ["消毒剂", "消毒液", "杀菌", "酒精", "disinfectant", "sanitiser", "sanitizer", "steril"]]
];
const CARGO_RULES = [
  ["sea_battery", "特货类·纯电池", ["移动电源", "蓄电池", "不间断电源", "锂电池", "纽扣电池", "充电宝", "太阳能系统", "电动车", "电动自行车", "滑板车", "平衡车", "电池", "power bank", "battery", "lithium", "e-bike", "scooter"]],
  ["sea_food", "敏感类·食品/调料", ["酱油", "零食", "辣椒", "八角", "香叶", "桂皮", "豆皮", "干米粉", "泡面", "饮料", "螺蛳粉", "奶茶粉", "速食", "保健品", "茶叶", "食品", "调味", "咖啡", "糖果", "snack", "food", "sauce", "tea"]],
  ["sea_beauty", "敏感类·化妆品/成人用品", ["化妆品", "成人", "硅胶娃娃", "洗发水", "沐浴露", "护发素", "护肤品", "沐浴盐", "带冷媒", "冰箱", "冷媒", "成人用品", "电动玩具", "cosmetic", "shampoo", "conditioner", "lotion", "skincare", "adult"]],
  ["sea_shoes", "鞋类/帽子", ["高跟鞋", "布鞋", "凉鞋", "皮鞋", "运动鞋", "鞋底", "鞋垫", "鞋材", "针织帽", "棒球帽", "遮阳帽", "网球帽", "牛仔帽", "渔夫帽", "草帽", "安全帽", "帽子", "鞋子", "shoe", "hat", "cap", "sneaker"]],
  ["sea_textile_other", "纺织品类·无分类纺织/卫生巾", ["卫生巾", "纸尿裤", "毛绒玩具", "尿布", "nappies", "diaper"]],
  ["sea_clothing", "纺织品类·服装/布料/配饰", ["裙子", "衬衣", "外套", "针织", "t恤", "卫衣", "绒衫", "春夏季", "裤子", "内衣", "泳装", "棉袜", "运动装", "睡衣", "婚纱", "晚礼服", "情趣内衣", "毛巾", "浴巾", "床上四件套", "婴儿口水布", "布料", "布娃娃", "手套", "领带", "领结", "皮带", "头巾", "围巾", "腰带", "纤维假发", "直发", "假发", "服装", "衣服", "shirt", "dress", "pants", "clothing", "sock", "scarf", "wig", "fabric", "towel"]],
  ["sea_auto", "汽配类", ["轮胎", "脚垫", "保险杠", "车轮毂", "轮毂", "前包围", "轮胎膜", "方向盘", "仪表盘", "汽车座椅", "车饰品", "车牌框", "倒车雷达", "坐垫", "汽车服", "汽车配件", "汽配", "车载", "汽车", "car ", "auto "]],
  ["sea_plug", "家电产品·接电带插头电器", ["制冰机", "电饭煲", "电烤箱", "微波炉", "家用电器", "冰箱", "电视机", "电磁炉", "电水壶", "电风扇", "吹风机", "插电", "带插头", "插头", "rice cooker", "microwave", "oven", "fridge"]],
  ["sea_electronics", "家电产品·电子产品/无分类电子", ["照相机", "对讲机", "蓝牙耳机", "车载gps", "mp3", "太阳能板", "逆变器", "鼠标", "键盘", "u盘", "记录仪", "游戏配件", "电视线", "电线", "显示屏", "充电器", "路由器", "led灯", "有线耳机", "数据线", "音频线", "散热器", "头部按摩器", "自拍杆", "线路板", "吊扇", "控制开关", "电子产品", "音箱", "耳机", "camera", "charger", "router", "headphone", "speaker", "mouse", "keyboard", "led"]],
  ["sea_machine", "机械设备类", ["传输机", "封口机", "压缩机", "工业机器", "机械设备", "机械配件", "机器", "machine", "pump", "compressor"]],
  ["sea_normal", "普货类·包/玩具/文具五金/家居/厨房/饰品", ["钱包", "单肩包", "手袋", "手提包", "背包", "拉杆箱", "化妆包", "礼品包", "pu皮包", "单反背包", "包包", "画册", "故事书", "公仔", "积木", "变形金刚", "拼图", "气球", "婴儿推车", "玩具餐具", "玩具钢琴", "玩具", "书本", "圆珠笔芯", "橡皮擦", "尺子", "胶带", "胶布", "剪刀", "便利贴", "贴纸", "发票纸", "彩印纸", "吊牌", "广告牌", "五金工具", "五金零件", "日用五金", "建筑五金", "床", "床垫", "墙纸", "沙发", "大理石", "桌椅板凳", "实木家具", "厨房用刀", "电视柜", "茶几", "餐桌", "衣柜", "书桌", "柜子", "家具", "自行车", "叉", "匙", "碗", "盘", "杯", "筷", "锅", "菜篮", "切菜板", "项链", "吊饰", "耳环", "手镯", "戒指", "袖扣", "手链", "脚链", "婚庆用品", "耳钉", "珠子", "发簪", "刮胡刀", "眉夹", "指甲钳", "大头针", "闹钟", "bag", "wallet", "toy", "book", "bed", "sofa", "furniture", "kitchen", "necklace", "ring", "jewellery", "pen", "stationery"]]
];
const CARGO_FALLBACK = ["sea_normal", "普货类（未明确，按普货计）", ""];

/* FBT 履约费分档（体积档 × 重量档，含 15% VAT） */
const FBT_SIZE_BANDS = [
  ["Standard", 35000, "Standard ≤35,000cm³"],
  ["Large", 130000, "Large 35,001–130,000cm³"],
  ["Oversize", 200000, "Oversize 130,001–200,000cm³"],
  ["Bulky", 545000, "Bulky 200,001–545,000cm³"],
  ["Extra Bulky", Infinity, "Extra Bulky >545,000cm³"]
];
const FBT_WEIGHT_COLS = [["Light", 7, "≤7kg"], ["Heavy", 25, "7–25kg"], ["Heavy Plus", 40, "25–40kg"], ["Very Heavy", 70, "40–70kg"]];
const FBT_STANDARD = {
  general: [22, 52, 107, 107], lingerie: [33, 52, 107, 107],
  electronics: [60, 60, 107, 107], other: [45, 52, 107, 107]
};
const FBT_GROUP_LABEL = {
  general: "非重配/海洋/普货", lingerie: "文胸/宠物/母婴/美妆/健康/卫浴",
  electronics: "手机/笔记本/小家电/智能家具/TV/音频/二手电子", other: "其他所有类目"
};
const FBT_OTHER = {
  "Large": [60, 65, 107, 118], "Oversize": [107, 130, 160, 160],
  "Bulky": [107, 145, 160, 172], "Extra Bulky": [270, 270, 320, 390]
};
const FBT_GROUP_KW = {
  lingerie: ["文胸", "内衣", "bra", "lingerie", "宠物", "pet", "母婴", "婴儿", "baby", "美妆", "化妆品", "beauty", "cosmetic", "健康", "health", "卫浴", "浴室", "bath"],
  electronics: ["手机", "phone", "笔记本", "电脑", "laptop", "computer", "小家电", "智能家具", "电视", "tv", "音频", "耳机", "音响", "audio", "headphone", "speaker", "二手电子", "电子", "electronic", "tablet", "camera", "相机"],
  general: ["普货", "海洋", "海运", "非重配", "general", "marine", "ocean"]
};

/* ============================================================ 算法 */
const _norm = (s) => String(s == null ? '' : s).toLowerCase().trim().replace(/\s+/g, ' ');
function _tokens(name) {
  const nm = String(name || '').trim(), low = _norm(nm), toks = new Set();
  const consumed = new Array(nm.length).fill(false);
  // 中文最长匹配优先，避免长词被拆成短词的错误属性（电视柜!=电视）
  const zhKeys = Object.keys(ZH2EN).sort((a, b) => b.length - a.length);
  for (const zh of zhKeys) {
    const ens = ZH2EN[zh];
    let start = 0;
    while (start <= nm.length - zh.length) {
      const i = nm.indexOf(zh, start);
      if (i < 0) break;
      let occupied = false;
      for (let k = i; k < i + zh.length; k++) if (consumed[k]) { occupied = true; break; }
      if (!occupied) {
        for (let k = i; k < i + zh.length; k++) consumed[k] = true;
        toks.add(zh);
        for (const e of ens) {
          toks.add(e);
          for (const w of (EN_EXPAND[e] || '').split(' ')) if (w) toks.add(w);
        }
      }
      start = i + zh.length;
    }
  }
  for (const w of (low.match(/[a-z]{2,}/g) || [])) toks.add(w);
  return toks;
}
function _zhName(en) {
  const hit = (D.zh || []).find(x => x[0] === en);
  if (hit && hit[1]) return hit[1];
  const low = String(en || '').toLowerCase();
  let best = null;
  for (const [pat, zh] of EN2ZH_FALLBACK) {
    if (low.includes(pat) && (!best || pat.length > best[0])) best = [pat.length, zh];
  }
  if (best) return best[1];
  for (const [zh, ens] of Object.entries(ZH2EN)) {
    if (ens.some(e => e === en || String(en || '').includes(e))) return zh;
  }
  return '';
}
const _splitLevels = (s) => String(s || '').split(/\s*->\s*|\s*>\s*/).map(x => x.trim()).filter(Boolean);
function buildCategoryPath(en, category, source) {
  let levels = [];
  if (source === 'success_fee') {
    levels = _splitLevels(category).concat(_splitLevels(en));
  } else {
    const row = (D.categories || []).find(r => r[0] === en);
    if (row) levels = _splitLevels(row[1]).concat(_splitLevels(row[2]), _splitLevels(row[0]), _splitLevels(row[3]));
    else levels = _splitLevels(en);
  }
  const uniq = [];
  for (const lv of levels) if (!uniq.length || uniq[uniq.length - 1] !== lv) uniq.push(lv);
  levels = uniq.length ? uniq : _splitLevels(en);
  const levelsZh = levels.map(lv => _zhName(lv) || lv);
  return { levels, levels_zh: levelsZh, path: levels.join(' > '), path_zh: levelsZh.join(' > ') };
}
function checkRegulated(nameEn, nameZh = '') {
  const text = (_norm(nameEn) + ' ' + _norm(nameZh)).trim(), hits = [];
  if (text) for (const [authority, kws] of REGULATED_RULES) {
    if (kws.some(kw => text.includes(kw))) hits.push(authority);
  }
  return [hits.length > 0, hits];
}
function recommendCategories(name, limit = 5) {
  const toks = _tokens(name), cands = new Map();
  const [pDomain, phrases] = getProductHint(name), coreWords = getProductCore(name);
  // 相关度打分：属性域 + 精确词组 + 核心词，替代原来单纯按佣金排序
  const relevance = (text, base, enName) => {
    const low = _norm(text), enLow = _norm(enName || '');
    let s = base, phraseHit = false;
    for (const cw of coreWords) if (enLow.includes(cw)) { s += 40; phraseHit = true; }
    for (const ph of phrases) {
      if (low.includes(ph)) {
        s += 12; phraseHit = true;
        if (ph === 'tv stand' || ph === 'entertainment center') s += 4;
      }
    }
    if (base === 0 && !phraseHit) return 0;
    if (pDomain) {
      const doms = detectDomains(low), hit = doms[pDomain] || 0;
      if (hit) s += 6 * Math.min(hit, 3);
      const conflict = { furniture: ['electronics'], beauty: ['electronics', 'furniture'], baby: ['electronics'] }[pDomain] || [];
      if (!hit && conflict.some(c => (doms[c] || 0) >= 1)) s -= 10;
    }
    return s;
  };
  for (const f of (D.fees || [])) {
    const sub = _norm(f[1]);
    if (!sub || ['other', 'accessories', 'sets', 'tools'].includes(sub)) continue;
    let base = 0;
    for (const t of toks) if (t && (t === sub || (t.length >= 3 && sub.includes(t)) || (sub.length >= 4 && t.includes(sub)))) base += (t.length >= 4 ? 3 : 1);
    const score = relevance(f[0] + ' ' + f[1], base, f[1]);
    if (score > 0) {
      const key = f[1], old = cands.get(key);
      if (!old || score > old.score || (score === old.score && f[2] < old.fee)) {
        cands.set(key, { en: f[1], zh: '', fee: f[2], compliance: '', source: 'success_fee', score, category: f[0] });
      }
    }
  }
  for (const c of (D.categories || [])) {
    const main = _norm(c[0]);
    if (!main) continue;
    let base = 0;
    const text = [c[1], c[2], c[0], c[3]].join(' ');
    for (const t of toks) if (t && (t === main || (t.length >= 3 && text.includes(t)))) base += (t.length >= 4 ? 2 : 1);
    const score = relevance(text, base, c[0]);
    if (score > 0) {
      const old = cands.get(c[0]);
      if (!old || score > old.score) {
        cands.set(c[0], { en: c[0], zh: '', fee: null, compliance: c[4] || '', source: 'category_tree', score, category: '' });
      }
    }
  }
  for (const v of cands.values()) {
    v.zh = _zhName(v.en);
    if (v.fee == null) {
      const sub = _norm(v.en); let min = null;
      for (const f of (D.fees || [])) {
        // SQLite LIKE 不区分大小写，这里同步使用忽略大小写的子串匹配
        if (f[1] === v.en || sub.toLowerCase().includes(String(f[1]).toLowerCase())) { if (min == null || f[2] < min) min = f[2]; }
      }
      v.fee = min == null ? 15 : min;
    }
    const reg = checkRegulated(v.en + ' ' + v.zh, name);
    v.regulated = reg[0]; v.reg_auth = reg[1];
    v.path = buildCategoryPath(v.en, v.category || '', v.source);
  }
  return [...cands.values()].sort((a, b) =>
    (b.score - a.score) || (a.fee - b.fee) || ((a.compliance !== '' ? 1 : 0) - (b.compliance !== '' ? 1 : 0))
  ).slice(0, limit);
}
function cargoMatch(productName) {
  const name = _norm(productName);
  if (!name) return CARGO_FALLBACK;
  let best = null;
  for (const [code, label, words] of CARGO_RULES) {
    for (const w of words) {
      const wl = _norm(w);
      if (wl && name.includes(wl) && (!best || wl.length > best[0])) best = [wl.length, code, label, w];
    }
  }
  return best ? [best[1], best[2], best[3]] : CARGO_FALLBACK;
}
function getCargo(code) { return (PF.cargo || []).find(c => c.code === code) || null; }
function calcSeaFreight(group, L, W, H) {
  const rule = (D.sea || []).find(x => x[0] === group);
  if (!rule) return { error: '未找到海运规则' };
  const cbm = L * W * H / 1e6;
  return { mode: 'sea', cbm: round(cbm, 4), cbm_exact: cbm, rate_per_cbm: rule[2], freight_cny: round(cbm * rule[2], 2), detail: (rule[1] || group) + ' ' + Math.round(rule[2]) + '元/CBM' };
}
function calcAirFreight(cargoType, city, L, W, H, kg) {
  const r = (D.air || []).find(x => x[0] === cargoType && x[1] === city);
  if (!r) return { error: '未找到空运规则' };
  const volumetric = L * W * H / 6000, chargeable = Math.max(Number(kg || 0), volumetric);
  let fee;
  if (chargeable <= 0.5) fee = r[2];
  else if (chargeable < 21) fee = r[2] + r[3] * Math.ceil((chargeable - 0.5) / 0.5);
  else if (chargeable < 101) fee = chargeable * r[4];
  else if (chargeable < 301) fee = chargeable * r[5];
  else if (chargeable < 501) fee = chargeable * r[6];
  else if (chargeable < 1001) fee = chargeable * r[7];
  else fee = chargeable * r[8];
  fee = Math.max(fee, r[9]);
  return { mode: 'air', chargeable_kg: round(chargeable, 2), chargeable_exact: chargeable, volumetric_kg: round(volumetric, 2), cbm: round(L * W * H / 1e6, 4), freight_cny: round(fee, 2), detail: '计费重 ' + chargeable.toFixed(2) + 'kg（实重' + Number(kg || 0).toFixed(2) + '/体积重' + volumetric.toFixed(2) + '）' };
}
function _fbtGroup(name) {
  const text = String(name || '').toLowerCase();
  for (const g of ['lingerie', 'electronics', 'general']) {
    for (const kw of FBT_GROUP_KW[g]) if (text.includes(kw.toLowerCase())) return g;
  }
  return 'other';
}
function calcFbtFee(L, W, H, kg, name = '') {
  const vol = L * W * H;
  let size = 'Extra Bulky', sizeLabel = FBT_SIZE_BANDS[FBT_SIZE_BANDS.length - 1][2];
  for (const [nm, upper, label] of FBT_SIZE_BANDS) if (vol <= upper) { size = nm; sizeLabel = label; break; }
  let wi = FBT_WEIGHT_COLS.length - 1;
  for (let i = 0; i < FBT_WEIGHT_COLS.length; i++) if (Number(kg) <= FBT_WEIGHT_COLS[i][1]) { wi = i; break; }
  const group = _fbtGroup(name);
  let base, groupLabel;
  if (size === 'Standard') { base = FBT_STANDARD[group][wi]; groupLabel = FBT_GROUP_LABEL[group]; }
  else { base = FBT_OTHER[size][wi]; groupLabel = '不区分子类目'; }
  const vat = round(base * 0.15, 2);
  return { volume_cm3: round(vol, 2), size, size_label: sizeLabel, weight_band: FBT_WEIGHT_COLS[wi][0], weight_label: FBT_WEIGHT_COLS[wi][2], group, group_label: groupLabel, base_zar: base, vat_zar: vat, fee_zar: round(base + vat, 2), label: sizeLabel + ' × ' + FBT_WEIGHT_COLS[wi][2] };
}
function passLevel(profitZar, profitRate) {
  const pr = profitRate, pz = profitZar;
  if (pr > 40 || pz > 150) return { level: 'green', label: '优 · 可通过', color: '#16a34a' };
  if ((pr >= 30 && pr <= 40) || (pz >= 80 && pz <= 150)) return { level: 'blue', label: '良 · 可考虑', color: '#2563eb' };
  if (pr >= 20 && pr < 30) return { level: 'yellow', label: '中 · 需优化', color: '#d97706' };
  if (pz >= 50 && pz < 80) return { level: 'yellow', label: '中 · 需优化', color: '#d97706' };
  return { level: 'red', label: '差 · 不建议', color: '#dc2626' };
}
function calculate(params) {
  const f = (name, dflt) => { const v = params[name]; return Number(v === undefined || v === null || v === '' ? dflt : v); };
  const price = Number(params.price_zar || 0), costCny = Number(params.cost_cny || 0);
  const L = Number(params.length || 0), W = Number(params.width || 0), H = Number(params.height || 0), kg = Number(params.weight || 0);
  const commission = f('commission', 15) / 100, adRate = f('ad_rate', 5.75) / 100, lossRate = f('loss_rate', 2) / 100;
  const warehouseZar = f('warehouse_fee_zar', 28), city = params.city || 'jnb';
  const cargo = getCargo(params.cargo_type || 'sea_normal');
  if (!cargo) return { error: '无效货物类型' };
  const rate = PF.rate;
  const fr = cargo.mode === 'air' ? calcAirFreight(cargo.air_cargo_type, city, L, W, H, kg) : calcSeaFreight(cargo.sea_cargo_group, L, W, H);
  if (fr.error) return fr;
  let freightCny = fr.freight_cny, unitSource = '运价表';
  const rawUnit = params.freight_unit_price;
  const unitPrice = (rawUnit === undefined || rawUnit === null || rawUnit === '') ? null : Number(rawUnit);
  if (unitPrice && unitPrice > 0 && !isNaN(unitPrice)) {
    freightCny = cargo.mode === 'sea' ? (fr.cbm_exact != null ? fr.cbm_exact : fr.cbm) * unitPrice : (fr.chargeable_exact != null ? fr.chargeable_exact : fr.chargeable_kg) * unitPrice;
    fr.detail = '手动单价 ' + unitPrice + ' ' + (cargo.mode === 'sea' ? '元/CBM' : '元/kg');
    unitSource = '手动单价';
  }
  const freightZar = freightCny * rate;
  const fbtName = [params.product_name || '', params.category_en || '', params.category_zh || ''].join(' ');
  const fbt = calcFbtFee(L, W, H, kg, fbtName), fbtZar = fbt.fee_zar;
  const costZar = costCny * rate, commissionZar = price * commission, adZar = price * adRate, lossZar = price * lossRate;
  const totalCostZar = costZar + freightZar + commissionZar + adZar + lossZar + warehouseZar + fbtZar;
  const profitZar = price - totalCostZar, profitCny = profitZar / rate, profitRate = price ? profitZar / price * 100 : 0;
  const reg = checkRegulated(String(params.category_en || ''), String(params.category_zh || '') + ' ' + String(params.product_name || ''));
  return {
    regulated: reg[0], reg_auth: reg[1], price_zar: round(price, 2), cost_cny: round(costCny, 2),
    cost_zar: round(costZar, 2), rate: round(rate, 4), cbm: fr.cbm, chargeable_kg: fr.chargeable_kg,
    freight_cny: round(freightCny, 2), freight_zar: round(freightZar, 2), freight_detail: fr.detail,
    freight_unit_price: unitPrice && unitPrice > 0 ? round(unitPrice, 2) : null, freight_unit_source: unitSource,
    freight_unit_label: cargo.mode === 'sea' ? '元/CBM' : '元/kg',
    commission_rate: round(commission * 100, 2), commission_zar: round(commissionZar, 2),
    ad_rate: round(adRate * 100, 2), ad_zar: round(adZar, 2),
    loss_rate: round(lossRate * 100, 2), loss_zar: round(lossZar, 2),
    warehouse_zar: round(warehouseZar, 2), fbt, fbt_zar: fbtZar,
    total_cost_zar: round(totalCostZar, 2), profit_zar: round(profitZar, 2),
    profit_cny: round(profitCny, 2), profit_rate: round(profitRate, 2), pass: passLevel(profitZar, profitRate),
    cargo_name: cargo.name_zh,
    note: '已计佣金/广告(含VAT)/损耗/头程/送仓/FBT配送(含15%VAT)/采购成本；未计退货与 VAT 对售价的影响'
  };
}

/* ============================================================ 页面交互 */
const PF = {
  cats: [], selected: -1, manual: false, manualName: '', manualFee: 15,
  timer: null, matchTimer: null, cargo: [], cargoTouched: false,
  rate: Number(D.rate || 2.45), rateDate: D.rateDate || '', rateSource: '内置汇率',
  result: null, last: null, lastCat: null
};
const pfV = (id) => Number($(id)?.value || 0);

const RATE_KEY = 'tklProfitRate';
function applyRate(v, date, source, offline) {
  PF.rate = v; PF.rateDate = date || ''; PF.rateSource = source;
  $('pfRateHint').textContent = (offline ? '汇率 ' : '中间价 ') + '1¥ = ' + v + 'R' + (PF.rateDate ? ' · ' + PF.rateDate : '') + (offline ? '（离线）' : '');
  if (PF.result) pfCalc();
}
async function refreshRate() {
  let cached = null;
  try { cached = JSON.parse(localStorage.getItem(RATE_KEY) || 'null'); } catch (e) { cached = null; }
  const now = Date.now(), nine = new Date(); nine.setHours(9, 0, 0, 0);
  const cutoff = nine.getTime();
  if (cached && cached.updatedAt >= cutoff) {
    applyRate(cached.rate, cached.date, '今日 9 点已更新', false);
    return;
  }
  if (now < cutoff && cached) {
    applyRate(cached.rate, cached.date, '每日 9 点更新，沿用上次中间价', false);
    return;
  }
  try {
    const res = await fetch('https://api.frankfurter.dev/v1/latest?base=CNY&symbols=ZAR', { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const j = await res.json(), v = Number(j.rates && j.rates.ZAR);
    if (v > 1 && v < 10) {
      const rec = { rate: v, date: j.date || '', updatedAt: Date.now() };
      try { localStorage.setItem(RATE_KEY, JSON.stringify(rec)); } catch (e) {}
      applyRate(v, rec.date, 'ECB 银行中间价', false);
    } else throw new Error('汇率异常');
  } catch (e) {
    if (cached) applyRate(cached.rate, cached.date, '离线缓存汇率', true);
    else applyRate(Number(D.rate || 2.45), D.rateDate || '', '内置汇率（离线）', true);
  }
}

function initPage() {
  PF.cargo = (D.cargo || []).map(c => ({ code: c[0], name_zh: c[1], mode: c[2], air_cargo_type: c[3], sea_cargo_group: c[4], is_default: c[5] }));
  const sel = $('pfCargo');
  sel.innerHTML = PF.cargo.map(c => {
    let label = '';
    if (c.mode === 'sea') {
      const s = (D.sea || []).find(x => x[0] === c.sea_cargo_group);
      if (s) label = '（¥' + fmtPrice(s[2]) + '/CBM）';
    } else {
      const a = (D.air || []).find(x => x[0] === c.air_cargo_type && (x[1] === 'jnb' || x[1] === 'other'));
      if (a) label = '（首重¥' + fmtPrice(a[2]) + '/0.5kg）';
    }
    return `<option value="${esc(c.code)}" ${c.is_default ? 'selected' : ''}>${esc(c.name_zh)} ${label}</option>`;
  }).join('');
  $('pfRateHint').textContent = '汇率加载中…';
  loadPfHistory();
  pfCalc();
  refreshRate();
}
function pfOnNameChange() {
  clearTimeout(PF.timer); clearTimeout(PF.matchTimer);
  PF.timer = setTimeout(() => pfRefreshCats(), 450);
  PF.matchTimer = setTimeout(() => pfAutoMatchCargo(), 350);
}
function pfAutoMatchCargo() {
  const name = $('pfName').value.trim(), hint = $('pfMatchHint');
  if (!name) { hint.hidden = true; return; }
  const r = cargoMatch(name);
  if (!PF.cargoTouched && r[0] && $('pfCargo')) {
    const opt = [...$('pfCargo').options].find(o => o.value === r[0]);
    if (opt) { $('pfCargo').value = r[0]; pfCargoChange(); }
  }
  hint.hidden = false;
  const word = r[2] ? '（命中：' + esc(r[2]) + '）' : '（未明确，按普货计）';
  hint.innerHTML = '<strong>自动匹配货物类型：</strong>' + esc(r[1]) + ' ' + word;
}
function pfCargoChange() {
  PF.cargoTouched = true;
  const c = PF.cargo.find(x => x.code === $('pfCargo').value);
  $('pfUnitTag').textContent = (c && c.mode === 'sea') ? '¥/CBM' : '¥/kg';
  pfCalc();
}
function pfRefreshCats() {
  const name = $('pfName').value.trim();
  if (!name) {
    $('pfCats').innerHTML = '<div class="hint">输入产品名称后自动推荐 5 个类目</div>';
    PF.cats = []; PF.selected = -1; PF.manual = false; pfCalc(); return;
  }
  PF.cats = recommendCategories(name, 5); PF.selected = PF.cats.length ? 0 : -1; PF.manual = false;
  renderPfCats(); pfCalc();
}
function pfJoinLevels(levels, maxLen) {
  const arr = (levels || []).filter(Boolean);
  if (!arr.length) return '';
  const full = arr.join(' › ');
  if (full.length <= maxLen || arr.length <= 2) return esc(full);
  return esc(arr[0]) + ' › … › ' + esc(arr[arr.length - 1]);
}
function renderPfCats() {
  const box = $('pfCats');
  const overrideHtml = `<div class="pf-cat-override">
    <input class="input" id="pfManualCat" placeholder="手动类目名（英文/中文）" style="flex:2">
    <input class="input" id="pfManualFee" type="number" step="0.1" placeholder="佣金%，默认15" style="flex:0 0 90px" value="15">
    <button class="btn btn-outline btn-sm" onclick="pfUseManual()">用此佣金</button>
  </div>`;
  if (!PF.cats.length) {
    box.innerHTML = '<div class="hint">未匹配到合适类目，请在下方手动填写类目与佣金（佣金留空默认 15%）</div>' + overrideHtml;
    return;
  }
  let html = '';
  PF.cats.forEach((c, i) => {
    const p = c.path || {};
    const enLevels = (p.levels && p.levels.length) ? p.levels : [String(c.en || '')];
    const zhLevels = (p.levels_zh && p.levels_zh.length) ? p.levels_zh : (c.zh ? [c.zh] : []);
    const en = pfJoinLevels(enLevels, 58), fullPath = p.path || String(c.en || '');
    const zh = zhLevels.length ? `<div class="pf-cat-zh">${pfJoinLevels(zhLevels, 58)}</div>` : '';
    const comp = c.compliance ? `<div class="pf-cat-comp">需合规：${esc(c.compliance)}</div>` : '';
    const reg = c.regulated ? `<div class="pf-cat-reg">⚠ 受监管 · ${esc((c.reg_auth || []).join('、'))}</div>` : '';
    const feeTxt = c.fee != null ? Number(c.fee).toFixed(1) + '%' : '15%（默认）';
    html += `<div class="pf-cat ${PF.selected === i ? 'active' : ''} ${c.regulated ? 'regulated' : ''}" onclick="pfSelectCat(${i})">
      <span class="pf-cat-radio"></span>
      <div class="pf-cat-main"><div class="pf-cat-en" title="${esc(fullPath)}">${en}</div>${zh}${comp}${reg}</div>
      <div class="pf-cat-fee">${feeTxt}</div>
    </div>`;
  });
  box.innerHTML = html + overrideHtml;
}
function pfSelectCat(i) { PF.selected = i; PF.manual = false; renderPfCats(); pfCalc(); }
function pfUseManual() {
  const name = $('pfManualCat').value.trim(), feeRaw = $('pfManualFee').value;
  const fee = (feeRaw === '' || feeRaw == null) ? 15 : Number(feeRaw);
  if (!name) { toast('请填写类目名', true); return; }
  PF.manual = true; PF.manualName = name; PF.manualFee = fee;
  document.querySelectorAll('.pf-cat').forEach(x => x.classList.remove('active'));
  toast('已用手动类目：' + name + '（' + fee + '%）');
  pfCalc();
}
function pfCatPaths(c) {
  if (!c) return { path: '', path_zh: '' };
  const p = c.path || {};
  return {
    path: p.path || (p.levels && p.levels.length ? p.levels.join(' > ') : (c.en || '')),
    path_zh: p.path_zh || (p.levels_zh && p.levels_zh.length ? p.levels_zh.join(' > ') : (c.zh || ''))
  };
}
function pfCurrentCat() {
  if (PF.manual) return { en: PF.manualName, zh: '', fee: PF.manualFee, regulated: false, reg_auth: [], path: PF.manualName, path_zh: '' };
  const c = PF.cats[PF.selected];
  if (c) {
    const pp = pfCatPaths(c);
    return { en: c.en, zh: c.zh || '', fee: c.fee != null ? c.fee : 15, regulated: !!c.regulated, reg_auth: c.reg_auth || [], path: pp.path, path_zh: pp.path_zh };
  }
  return { en: '', zh: '', fee: 15, regulated: false, reg_auth: [], path: '', path_zh: '' };
}
function pfCopyCatPath() {
  const cat = PF.lastCat;
  const txt = (cat && (cat.path || cat.en)) || '';
  if (!txt) { toast('当前未选择类目', true); return; }
  copyText(txt, '类目路径已复制');
}
function renderZeroResult() {
  const pass = $('pfPass');
  if (pass) { pass.className = 'pf-pass'; pass.innerHTML = '<span class="pf-pass-dot"></span><span class="pf-pass-label">填入预估售价后开始计算</span>'; }
  const set = (id, v) => { const el = $(id); if (el) el.textContent = v; };
  set('pfPriceVal', 'R 0.00'); set('pfPriceSub', '≈ ¥ 0.00');
  set('pfProfitCny', '¥ 0'); set('pfProfitZar', '≈ R 0'); set('pfRate', '0.00%');
  ['pfProfitCny', 'pfProfitZar', 'pfRate'].forEach(id => { const el = $(id); if (el) el.style.color = ''; });
  set('pfCbm', '0 m³'); set('pfUnitFreight', '¥ 0'); set('pfUnitFreightSub', '≈ R 0'); set('pfCommRate', '0.00%');
  const warn = $('pfWarn'); if (warn) { warn.hidden = true; warn.innerHTML = ''; }
  const bd = $('pfBreakdown'); if (bd) bd.innerHTML = '<div class="hint" style="padding:14px 0">填入预估售价后开始计算毛利</div>';
  PF.result = null; PF.lastCat = null;
}
function pfCalc() {
  if (!$('pfPrice')) return;
  const priceRaw = $('pfPrice').value;
  if (String(priceRaw).trim() === '' || !(Number(priceRaw) > 0)) { renderZeroResult(); return; }
  const cat = pfCurrentCat();
  const payload = {
    product_name: $('pfName').value.trim(),
    price_zar: pfV('pfPrice'), cost_cny: pfV('pfCost'),
    cargo_type: $('pfCargo').value, city: 'jnb',
    length: pfV('pfL'), width: pfV('pfW'), height: pfV('pfH'), weight: pfV('pfKg'),
    commission: cat.fee, category_en: cat.en, category_zh: cat.zh,
    category_path: cat.path, category_path_zh: cat.path_zh,
    freight_unit_price: $('pfUnitPrice')?.value || '',
    ad_rate: $('pfAd')?.value || '', loss_rate: $('pfLoss')?.value || '',
    warehouse_fee_zar: $('pfWarehouse')?.value || ''
  };
  const r = calculate(payload);
  if (r.error) { $('pfRate').textContent = '—'; toast(r.error, true); return; }
  PF.last = payload; PF.result = r;
  renderPfResult(r, cat);
}
function renderPfResult(r, cat) {
  PF.lastCat = cat;
  const pass = $('pfPass');
  pass.className = 'pf-pass ' + r.pass.level;
  pass.innerHTML = `<span class="pf-pass-dot"></span><span class="pf-pass-label">${esc(r.pass.label)}</span>`;
  $('pfPriceVal').textContent = 'R ' + fmtNum(r.price_zar);
  $('pfPriceSub').textContent = '≈ ¥ ' + fmtNum(r.price_zar / r.rate, 3);
  $('pfProfitCny').textContent = '¥ ' + fmtNum(r.profit_cny);
  $('pfProfitZar').textContent = '≈ R ' + fmtNum(r.profit_zar);
  $('pfProfitCny').style.color = r.pass.color;
  $('pfProfitZar').style.color = r.pass.color;
  $('pfRate').textContent = r.profit_rate.toFixed(2) + '%';
  $('pfRate').style.color = r.pass.color;
  $('pfCbm').textContent = r.cbm + ' m³';
  $('pfUnitFreight').textContent = '¥ ' + fmtNum(r.freight_cny);
  $('pfUnitFreightSub').textContent = '≈ R ' + fmtNum(r.freight_zar);
  $('pfCommRate').textContent = r.commission_rate.toFixed(2) + '%';
  const warn = $('pfWarn'), reg = r.regulated || cat.regulated;
  if (reg) {
    const auth = ((r.reg_auth && r.reg_auth.length) ? r.reg_auth : (cat.reg_auth || [])).join('、');
    warn.hidden = false;
    warn.innerHTML = '<strong>警告，该类目为受监管产品，需要前置审批</strong>' + (auth ? `<span>${esc(auth)}</span>` : '');
  } else { warn.hidden = true; warn.innerHTML = ''; }
  const catLabel = cat.en ? (cat.zh ? cat.en + ' · ' + cat.zh : cat.en) : '未选类目';
  const fbt = r.fbt || {}, rate = r.rate || 1, price = r.price_zar || 0;
  const R = z => 'R ' + fmtNum(z), Y = z => '¥ ' + fmtNum(z / rate), pct = z => (price ? (z / price * 100) : 0).toFixed(2) + '%';
  const rows = [
    { k: '预估售价', r: R(r.price_zar), y: '¥ ' + fmtNum(r.price_zar / rate, 3), rate: '100.00%', total: true },
    { k: '采购成本', r: R(r.cost_zar), y: Y(r.cost_zar), rate: pct(r.cost_zar) },
    { k: '头程运费' + (r.freight_unit_source === '手动单价' ? ' <span class="pf-tag-manual">手动</span>' : ''), r: R(r.freight_zar), y: Y(r.freight_zar), rate: pct(r.freight_zar), note: esc(r.freight_detail || '') },
    { k: '类目佣金', r: R(r.commission_zar), y: Y(r.commission_zar), rate: r.commission_rate.toFixed(2) + '%' },
    { k: '广告费（含VAT）', r: R(r.ad_zar), y: Y(r.ad_zar), rate: r.ad_rate.toFixed(2) + '%' },
    { k: '损耗率', r: R(r.loss_zar), y: Y(r.loss_zar), rate: r.loss_rate.toFixed(2) + '%' },
    { k: '送仓费', r: R(r.warehouse_zar), y: Y(r.warehouse_zar), rate: pct(r.warehouse_zar) },
    { k: '配送费FBT（含15%VAT）', r: R(r.fbt_zar), y: Y(r.fbt_zar), rate: pct(r.fbt_zar), note: `${esc(fbt.label || '')} · 基础 R${fmtNum(fbt.base_zar || 0)} + VAT R${fmtNum(fbt.vat_zar || 0)} · ${esc(fbt.group_label || '')}` },
    { k: '总成本', r: R(r.total_cost_zar), y: Y(r.total_cost_zar), rate: pct(r.total_cost_zar), total: true },
    { k: '毛利额', r: R(r.profit_zar), y: '¥ ' + fmtNum(r.profit_cny), rate: r.profit_rate.toFixed(2) + '%', total: true }
  ];
  let html = '<div class="pf-tbl-head"><span>项目</span><span>R 值</span><span>¥ 值</span><span>率 值</span></div>';
  rows.forEach(row => {
    html += `<div class="pf-tbl-row ${row.total ? 'pf-tbl-total' : ''}">
      <span class="pf-tbl-k">${row.k}</span>
      <span class="pf-tbl-r">${row.r}</span>
      <span class="pf-tbl-y">${row.y}</span>
      <span class="pf-tbl-rate">${row.rate}</span>
      ${row.note ? `<span class="pf-tbl-note">${row.note}</span>` : ''}
    </div>`;
  });
  const pathTxt = cat.path || catLabel;
  html += `<div class="pf-tbl-extra"><div><span>CBM / 计费重</span><b>${r.cbm} m³${r.chargeable_kg != null ? ' · ' + r.chargeable_kg + 'kg' : ''}</b></div>
    <div><span>类目</span><div class="pf-cat-path-wrap"><div class="pf-cat-path-line"><b class="pf-cat-path" title="${esc(pathTxt)}">${esc(pathTxt)}</b><button type="button" class="pf-copy-btn" onclick="pfCopyCatPath()">复制</button></div>${cat.path_zh ? `<small class="pf-cat-path-zh">${esc(cat.path_zh)}</small>` : ''}</div></div></div>`;
  html += `<div class="hint-box" style="margin-top:10px">${esc(r.note || '')}</div>`;
  $('pfBreakdown').innerHTML = html;
}

/* ---------- 保存记录（浏览器本地存储） ---------- */
const HISTORY_KEY = 'tklProfitHistory';
function getHistory() {
  try { return JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]'); } catch (e) { return []; }
}
function setHistory(items) {
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(items)); return true; }
  catch (e) { toast('本地存储写入失败', true); return false; }
}
const PF_EXPORT_COLS = [
  ['save_name', '名称'], ['product_name', '产品'], ['category_path', '类目路径'], ['category_path_zh', '类目中文路径'],
  ['category_en', '末级类目EN'], ['category_zh', '末级类目中文'], ['commission', '佣金率(%)'],
  ['cargo_type', '货物类型'], ['cargo_name', '货物类型名称'], ['freight_unit_price', '运输单价'],
  ['freight_unit_source', '运价来源'], ['freight_unit_label', '运价单位'], ['freight_detail', '运费计费说明'],
  ['length', '长(cm)'], ['width', '宽(cm)'], ['height', '高(cm)'], ['weight', '重(kg)'],
  ['cbm', 'CBM'], ['chargeable_kg', '计费重(kg)'], ['rate', '汇率'],
  ['price_zar', '售价(R)'], ['cost_cny', '采购价(¥)'], ['cost_zar', '采购成本(R)'],
  ['freight_cny', '头程运费(¥)'], ['freight_zar', '头程运费(R)'],
  ['commission_zar', '类目佣金(R)'], ['ad_rate', '广告费率(%)'], ['ad_zar', '广告费(R)'],
  ['loss_rate', '损耗率(%)'], ['loss_zar', '损耗(R)'], ['warehouse_zar', '送仓费(R)'],
  ['fbt_zar', 'FBT配送费(R)'], ['fbt_label', 'FBT体积档'], ['fbt_base_zar', 'FBT基础费(R)'],
  ['fbt_vat_zar', 'FBT VAT(R)'], ['fbt_group_label', 'FBT重量档'],
  ['total_cost_zar', '总成本(R)'], ['profit_zar', '毛利(R)'], ['profit_cny', '毛利(¥)'],
  ['profit_rate', '毛利率(%)'], ['pass_level', '通过性'], ['regulated', '受监管'], ['reg_auth', '监管机构'],
  ['created_at', '保存时间']
];
function pfHistVal(o, k) {
  let v = o[k];
  if (v == null && k === 'length') v = o.length_cm;
  if (v == null && k === 'width') v = o.width_cm;
  if (v == null && k === 'height') v = o.height_cm;
  if (v == null && k === 'weight') v = o.weight_kg;
  if (v == null && k === 'commission') v = o.commission_rate;
  return v == null ? '' : v;
}
function pfHistDetail(o) {
  return PF_EXPORT_COLS.map(([k, label]) => label + '：' + pfHistVal(o, k)).join('\n');
}
function pfExportCsv(items) {
  if (!items || !items.length) { toast('暂无可导出的记录', true); return; }
  const cell = v => { const s = String(v == null ? '' : v); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const lines = [PF_EXPORT_COLS.map(x => cell(x[1])).join(',')];
  items.forEach(o => lines.push(PF_EXPORT_COLS.map(([k]) => cell(pfHistVal(o, k))).join(',')));
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = 'Takealot利润快算-保存记录-' + new Date().toISOString().slice(0, 10) + '.csv';
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  toast('已导出 ' + items.length + ' 条记录');
}
function pfSave() {
  if (!PF.last || !PF.result) { toast('请先填写并计算', true); return; }
  const product = $('pfName').value.trim();
  if (!product) { toast('请填写产品名称', true); return; }
  const items = getHistory();
  const tag = new Date().toLocaleDateString('en-CA', { month: '2-digit', day: '2-digit' }).replace(/[-/]/g, '').slice(-4);
  const base = tag + '_' + product.slice(0, 40);
  let saveName = base, i = 2;
  while (items.some(x => x.save_name === saveName)) saveName = base + '-' + i++;
  const now = new Date(), p = PF.last, r = PF.result, c = PF.lastCat || {}, fbt = r.fbt || {};
  items.unshift(Object.assign({}, p, {
    id: Date.now() + Math.floor(Math.random() * 1000), save_name: saveName,
    product_name: product,
    category_en: p.category_en || '', category_zh: p.category_zh || '',
    category_path: c.path || p.category_en || '', category_path_zh: c.path_zh || '',
    commission: p.commission, commission_rate: r.commission_rate,
    cargo_type: p.cargo_type, cargo_name: r.cargo_name || '', city: p.city || '', rate: r.rate,
    freight_unit_price: r.freight_unit_price, freight_unit_source: r.freight_unit_source || '',
    freight_unit_label: r.freight_unit_label || '', freight_detail: r.freight_detail || '',
    length: p.length, width: p.width, height: p.height, weight: p.weight,
    cbm: r.cbm, chargeable_kg: r.chargeable_kg,
    price_zar: r.price_zar, cost_cny: r.cost_cny, cost_zar: r.cost_zar,
    freight_cny: r.freight_cny, freight_zar: r.freight_zar,
    commission_zar: r.commission_zar,
    ad_rate: r.ad_rate, ad_zar: r.ad_zar, loss_rate: r.loss_rate, loss_zar: r.loss_zar,
    warehouse_zar: r.warehouse_zar,
    fbt_zar: r.fbt_zar, fbt_label: fbt.label || '', fbt_base_zar: fbt.base_zar || 0,
    fbt_vat_zar: fbt.vat_zar || 0, fbt_group_label: fbt.group_label || '',
    total_cost_zar: r.total_cost_zar, profit_zar: r.profit_zar, profit_cny: r.profit_cny,
    profit_rate: r.profit_rate, pass_level: r.pass.level,
    regulated: r.regulated ? 1 : 0, reg_auth: (r.reg_auth || c.reg_auth || []).join('、'),
    created_at: now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0') + ' ' + now.toTimeString().slice(0, 8)
  }));
  if (setHistory(items)) { toast('已保存：' + saveName); loadPfHistory(); }
}
let PF_HISTORY_ITEMS = [];
function loadPfHistory() {
  const items = getHistory(); PF_HISTORY_ITEMS = items;
  $('pfHistCount').textContent = '共 ' + items.length + ' 条 · 仅存于本机浏览器';
  const eb = $('pfHistExport');
  if (eb && !eb.dataset.bound) { eb.dataset.bound = '1'; eb.addEventListener('click', () => pfExportCsv(PF_HISTORY_ITEMS)); }
  const tb = $('pfHistoryTable').querySelector('tbody');
  if (!items.length) { tb.innerHTML = '<tr><td colspan="9" class="muted" style="text-align:center;padding:24px">暂无保存记录</td></tr>'; return; }
  const lv = { green: 'badge-green', blue: 'badge-blue', yellow: 'badge-amber', red: 'badge-red' };
  const lvt = { green: '优', blue: '良', yellow: '中', red: '差' };
  tb.innerHTML = items.map((o, i) => {
    const cat = o.category_path || o.category_en || o.category_zh || '-';
    return '<tr>'
      + `<td class="sku">${esc(o.save_name)}</td>`
      + '<td>' + esc(o.product_name) + '</td>'
      + `<td class="pf-hist-cat" title="${esc(cat)}">${esc(cat)}</td>`
      + '<td>' + fmtNum(o.price_zar) + '</td>'
      + '<td>' + fmtNum(o.profit_zar) + '</td>'
      + '<td>' + Number(o.profit_rate || 0).toFixed(1) + '%</td>'
      + `<td><span class="badge ${lv[o.pass_level] || 'badge-gray'}">${lvt[o.pass_level] || '-'}</span></td>`
      + '<td class="nowrap">' + esc(o.created_at) + '</td>'
      + `<td class="nowrap"><button class="btn btn-outline btn-sm" onclick="copyText(pfHistDetail(PF_HISTORY_ITEMS[${i}]),'明细已复制')">复制</button> <button class="btn btn-danger btn-sm" onclick="armedDelete(this,()=>pfDelete(${o.id}))">删</button></td>`
      + '</tr>';
  }).join('');
}
function armedDelete(btn, fn) {
  if (btn.dataset.armed === '1') { fn(); return; }
  const old = btn.textContent; btn.dataset.armed = '1'; btn.dataset.old = old; btn.textContent = '确认?';
  setTimeout(() => { if (btn.dataset.armed === '1' && document.body.contains(btn)) { btn.dataset.armed = ''; btn.textContent = btn.dataset.old || '删'; } }, 5000);
}
function pfDelete(id) {
  if (setHistory(getHistory().filter(x => x.id !== id))) { toast('已删除'); loadPfHistory(); }
}

document.addEventListener('focusin', e => {
  const t = e.target;
  if (t && t.matches && t.matches('input[type=number]') && Number(t.value) === 0 && t.value !== '') t.value = '';
});
initPage();
