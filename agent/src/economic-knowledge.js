/*
 * agent/src/economic-knowledge.js — 可复用经济研究方法包（小规模、结构化）
 *
 * 不做什么（硬约束）：
 *   1. 不建向量库/知识图谱/长期记忆；只用关键词选择 + 短文本注入。
 *   2. 知识只提供定义、方法、常见错误与不确定性，不提供答案数字。
 *   3. 不把单一企业经验升级为普遍规律；每条记录保留 scope/uncertainty。
 *   4. 默认关闭；只有 FC_ECONOMIC_KNOWLEDGE=on 时才进入 system prompt。
 */

export const ECONOMIC_KNOWLEDGE_VERSION = "flowcredit.economic_knowledge/v0.1";

export const ECONOMIC_KNOWLEDGE = [
  {
    id: "rpo",
    tags: ["rpo", "backlog", "coverage", "合同", "覆盖", "需求"],
    title: "RPO 是合同余额，不是现金，也不是覆盖年限",
    definition: "RPO 是已签约未确认收入；按履约进度确认，不是现金，也不等于利润。",
    method: "近 24 个月 RPO / 当前年化收入 = 倍数，不是年限；覆盖月数用近 24 个月 RPO / 月均收入；同时看时间分布、可取消性、客户集中度与合同毛利。",
    errors: "把倍数写成覆盖 N 年；把 RPO 当现金；用总 RPO 除以单季收入。",
    uncertainty: "合同毛利、取消/违约条款、客户信用。"
  },
  {
    id: "liquidity",
    tags: ["cash", "restricted", "liquidity", "net debt", "现金", "受限", "净债务", "杠杆"],
    title: "受限现金不是可用流动性；净债务要用可用流动性",
    definition: "受限现金被抵押/托管，不能用于一般偿债；净债务 = 债务 + 融资租赁 − 可用流动性。",
    method: "先拆现金、短期投资/有价债务证券、受限现金。若现金科目已不含受限且受限单列，则可用流动性 = 现金 + 短期投资，不要再减一次受限；只有题目给“含受限总现金”时才减。经营租赁是否算债务要单独说明。",
    errors: "把含受限总现金当可用现金；把已单列的受限现金再减一次；只给一个净债务数字不说明口径。",
    uncertainty: "短期投资变现性、受限条款、未标记的融资租赁。"
  },
  {
    id: "debt-lease",
    tags: ["debt", "lease", "finance lease", "operating lease", "债务", "租赁", "融资租赁"],
    title: "债务与租赁先对账，再相加",
    definition: "债务 tag、资产负债表债务行、融资租赁、经营租赁可能重叠；账面值与面值不同。",
    method: "先用报表行/附注对账；区分 carrying 与 face；融资租赁通常单列；经营租赁是否计入债务要并列。",
    errors: "把面值当账面值；tag 已含融资租赁还再加一次；静默排除经营租赁。",
    uncertainty: "租赁期限、抵押品、契约定义。"
  },
  {
    id: "segment",
    tags: ["segment", "group", "ai-only", "分部", "集团", "业务"],
    title: "集团数据不等于 AI 业务；分部也不等于 AI-only",
    definition: "集团是合并结果；分部可能混合 AI/非 AI、硬件/软件；只有明确披露的业务线才能称 AI-only。",
    method: "先确认层级；看分部构成与收入占比；检查重述与期间；不能分离的标 UNKNOWN。",
    errors: "把集团利润率当 AI 利润率；把混合分部当 AI 基础设施；忽略重述。",
    uncertainty: "AI-only 收入/成本、内部转移定价。"
  },
  {
    id: "gross-margin",
    tags: ["gross margin", "da", "cogs", "毛利率", "折旧", "成本", "科目"],
    title: "毛利率比较前先看 D&A 在毛利之上还是之下",
    definition: "毛利率 = (收入 − 营业成本)/收入；D&A 可能在 COGS 内或单列在毛利之下。",
    method: "先读利润表；口径不同时改用经营利润率（都扣 D&A）或计算 D&A 后毛利率；同时看 D&A/收入与资产寿命。",
    errors: "直接比较未扣 D&A 与已扣 D&A 的毛利率；把 D&A 当现金成本；用毛利率代替经营利润率。",
    uncertainty: "COGS 内 D&A 拆分、资产寿命、经济折旧。"
  },
  {
    id: "capex",
    tags: ["capex", "fcf", "investment", "rou", "资本开支", "自由现金流", "投入", "缺口"],
    title: "现金 Capex 不是全部资本投入；FCF 缺口不是现金缺口",
    definition: "现金 Capex 是现金支出；非现金 PPE、租赁 ROU 是额外投入；FCF = OCF − 现金 Capex。",
    method: "公式：现金 FCF = OCF − 现金 Capex；现金融资缺口 = 现金 Capex + 融资租赁本金 − OCF；总投入缺口 = (现金 Capex + 非现金 PPE + 经营租赁 ROU + 融资租赁 ROU) − OCF。分别报告，不混用。",
    errors: "把现金 Capex 当全部投入；把总缺口当现金缺口；把经营租赁 ROU 与现金 Capex 重复相加；把 FCF 叫 FCFF。",
    uncertainty: "非现金 PPE 与融资租赁 ROU 是否重叠、资本化利息、营运资本。"
  },
  {
    id: "maintenance",
    tags: ["maintenance capex", "asset life", "da", "cip", "维持性", "资产寿命", "折旧"],
    title: "D&A 不是维持性 Capex；资产寿命是政策参数",
    definition: "D&A 是会计分摊；维持性 Capex 是维持现有产能的再投资；只有寿命/重置成本/利用率假设下才相等。",
    method: "公式：稳态 FCF = 收入 − 现金运营费用 − 利息 − 维持性 Capex；盈亏平衡寿命 = 生产性净 PP&E / (收入 − 现金运营费用 − 利息)。生产性 PP&E 剔除 CIP；净/gross 两个方向做敏感性。",
    errors: "把 D&A 当维持性 Capex；用含 CIP 的 PP&E 却声称忽略 CIP；把技术设备寿命套全部资产；把盈亏平衡寿命当实际寿命。",
    uncertainty: "GPU 经济寿命、重置成本、资产 mix、利用率。"
  },
  {
    id: "period",
    tags: ["period", "fiscal", "ttm", "期间", "财年", "同比", "可比"],
    title: "跨公司比较先对齐期间",
    definition: "财年结束日不同；TTM 是滚动 12 个月，窗口可能不对齐；季度与 TTM 不可混用。",
    method: "列出每家公司最新期间起止日；TTM = FY + YTD − prior YTD；期间不对齐时不做精确排名，只做结构比较；季度与 TTM 分开列。",
    errors: "不同财年季度直接排名；TTM 与单季混用；忽略比较列与原始申报差异。",
    uncertainty: "缺失季度 10-Q、重述、舍入。"
  },
  {
    id: "formula",
    tags: ["calculate", "formula", "arithmetic", "公式", "计算", "算术", "单位"],
    title: "算术正确不等于公式正确",
    definition: "calculate 只保证给定表达式算对；分子/分母/期间/单位/口径仍是研究者责任。",
    method: "先文字定义变量与关系，再写表达式；检查同期间、同单位、同口径；用数量级与符号做 sanity check；算后回读经济含义。",
    errors: "用错分母（单季/年化/TTM）；用错分子（总 RPO/近 24 个月）；单位换算错误；算对但解释错。",
    uncertainty: "模型是否主动调用 calculate、复杂多步公式选择。"
  },
  {
    id: "token",
    tags: ["token", "gpu", "api", "cost", "agent", "token", "gpu小时", "成本", "价格", "合格产出"],
    title: "API 价格、GPU 租金、推理成本与合格产出不是同一件事",
    definition: "API 价格是报价；GPU 租金是算力报价；推理成本取决于吞吐/利用率/硬件；合格产出是质量筛选后的任务结果。",
    method: "公式：每 100 万 token GPU 成本 = GPU 小时价格 / (每秒 token × 3600 × 利用率) × 1,000,000；每任务成本 = 每 token 成本 × 任务 token 数。分开记录报价、成交价、服务成本、内部成本、用户价值。",
    errors: "用 API 价格代替推理成本；用 GPU 租金代替采购成本；用 benchmark 吞吐代替生产利用率；用总 token 代替合格产出。",
    uncertainty: "实际成交价、生产利用率、推理成本、支付意愿。"
  }
];

function normalize(text) {
  return String(text || "").toLowerCase();
}

export function selectEconomicKnowledge(question, { limit = 4 } = {}) {
  const text = normalize(question);
  const ranked = ECONOMIC_KNOWLEDGE
    .map(record => {
      let score = 0;
      for (const tag of record.tags) {
        const token = normalize(tag);
        if (token && text.includes(token)) score += token.length >= 3 ? 3 : 2;
      }
      for (const word of normalize(record.title).split(/[^\p{L}\p{N}]+/u)) {
        if (word.length >= 2 && text.includes(word)) score += 1;
      }
      return { record, score };
    })
    .sort((a, b) => b.score - a.score);
  const hits = ranked.filter(item => item.score > 0).slice(0, limit).map(item => item.record);
  return hits.length ? hits : ECONOMIC_KNOWLEDGE.slice(0, Math.min(limit, 3));
}

export function formatEconomicKnowledge(question, options = {}) {
  const records = selectEconomicKnowledge(question, options);
  const lines = [
    "ECONOMIC RESEARCH KNOWLEDGE (project-verified methods, not answers; data always wins):"
  ];
  for (const record of records) {
    lines.push(`[${record.id}] ${record.title}`);
    lines.push(`definition: ${record.definition}`);
    lines.push(`method: ${record.method}`);
    lines.push(`common errors: ${record.errors}`);
    lines.push(`open uncertainty: ${record.uncertainty}`);
  }
  return lines.join("\n");
}
