// These checks describe submitted ledgers at their own cutoff. They do not
// establish the cause of a change in company-wide cash.
export function cashHypotheses(ledgers = {}) {
  const { collections, capacity } = ledgers;
  return [
    {
      id: "unmatured-invoices",
      label: "部分收入对应的账单尚未到期",
      status: collections ? (collections.unmaturedCents > 0 ? "supported" : "weakened") : "unknown",
      reason: collections ? "提交账单截至截止日的未到期未收余额为 " + collections.unmaturedCents + " 美分。" : "缺少分账单的到期日与实际回款。",
      nextEvidence: "本期和一个可比期间的账单到期日、实际回款及收入确认范围。"
    },
    {
      id: "overdue-invoices",
      label: "到期后未收形成资金占用",
      status: collections ? (collections.overdueCents > 0 ? "supported" : "weakened") : "unknown",
      reason: collections ? "提交账单截至截止日的逾期未收余额为 " + collections.overdueCents + " 美分。" : "缺少到期账单及对应收款。",
      nextEvidence: "同口径已到期账单在两个期间的回款明细，用于区分余额增长和回款速度下降。"
    },
    {
      id: "capacity-prepayment",
      label: "算力采购预付款占用现金",
      status: "unknown",
      reason: capacity ? "产能及贡献测算描述采购成本和需求覆盖，实际付款时点及金额仍待核对。" : "缺少 GPU 合同付款记录。",
      nextEvidence: "对应期间 GPU 合同的预付或保底付款条款、到期日和实际银行支出。"
    }
  ];
}
