/*
 * Evaluate operating explanations using the calculated ledger only.
 * Statuses are conditional on supplied records and do not establish causality,
 * contractual authenticity, revenue recognition, or future cash receipts.
 */
const REVENUE_DRIVERS = [
  {
    id: "revenue-volume", label: "同一客户的可计费用量推高收入", field: "volumeEffectCents",
    detail: "按上期单价计算，用量变化", nextEvidence: "两个期间同客户、同计价单位的计费明细及原始用量记录。"
  },
  {
    id: "revenue-price", label: "单价变化推高收入", field: "priceEffectCents",
    detail: "按本期用量计算，单价变化", nextEvidence: "两期合同价、折扣与贷项凭证，以及对应账单净额。"
  },
  {
    id: "revenue-mix", label: "客户与计价单位的新增和流失净推高收入", field: "customerMixEffectCents",
    detail: "客户与计价单位组合的新增和流失", nextEvidence: "新增与流失客户的账单，以及套餐切换、计价单位变更和客户 ID 映射。"
  }
];

function revenueHypotheses(revenue) {
  return REVENUE_DRIVERS.map(({ id, label, field, detail, nextEvidence }) => {
    const effect = revenue?.[field];
    const hasAmount = Number.isSafeInteger(effect);
    return {
      id, label, status: hasAmount ? (effect > 0 ? "supported" : "weakened") : "unresolved",
      reason: hasAmount
        ? detail + "对提交账表的收入净贡献为 " + effect + " 美分。该分解仅覆盖可比记录。"
        : "缺少两期的可比账表，尚无法计算该项贡献。",
      nextEvidence
    };
  });
}

function capacityHypotheses(capacity) {
  const net = capacity?.signedDemandNetCents;
  const scenarioAvailable = Number.isSafeInteger(net);
  const breakEvenAvailable = typeof capacity?.breakEvenFeasible === "boolean";
  return [
    {
      id: "capacity-signed-coverage", label: "可交付的已签需求足以覆盖固定采购承诺",
      status: scenarioAvailable ? (net >= 0 ? "supported" : "weakened") : "unresolved",
      reason: scenarioAvailable
        ? "按提交的单价和变动成本，可交付的已签需求扣除固定承诺后的净贡献为 " + net + " 美分。结果依赖足额交付。"
        : "缺少采购承诺、已签需求或单小时成本，无法比较合同收入与成本。",
      nextEvidence: "客户与供应商的合同原件、分期交付记录及实际每小时变动成本。"
    },
    {
      id: "capacity-break-even", label: "在当前可用容量内可以达到盈亏平衡",
      status: breakEvenAvailable ? (capacity.breakEvenFeasible ? "supported" : "weakened") : "unresolved",
      reason: breakEvenAvailable
        ? (capacity.breakEvenHours === null
          ? "提交情景中单位贡献非正，增加交付量无法覆盖固定承诺。"
          : "覆盖固定承诺需 " + capacity.breakEvenHours + " 小时，可用容量 " + capacity.capacityHours + " 小时。")
        : "缺少固定成本、单位贡献或可用容量，无法判断盈亏平衡是否可达。",
      nextEvidence: "合同期内可实际交付的小时数、维护停机数据，以及新增需求对应的边际售价。"
    },
    {
      id: "capacity-payment-gap", label: "客户回款早于采购合同付款",
      status: "unresolved",
      reason: capacity?.paymentDueOn
        ? "采购付款日是 " + capacity.paymentDueOn + "。该经营账表未给出客户的约定付款日和实际回款。"
        : "缺少采购付款日和客户回款时间。",
      nextEvidence: "同一期间的采购付款计划、客户账单到期日和实际回款流水。"
    }
  ];
}

export function operatingHypotheses(topic, ledgers) {
  if (topic === "revenue") return revenueHypotheses(ledgers?.revenue);
  if (topic === "capacity") return capacityHypotheses(ledgers?.capacity);
  return [];
}
