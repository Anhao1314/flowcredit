/*
 * agent/eval/integrity-reform-01/operating-ledger.mjs — P0-07 账簿主体归属复现
 *
 * 不做什么（硬约束）：
 *   1. 使用真实 validateResearchRequest 与真实 tool execute；不注入校验器。
 *   2. 不联网、不写生产状态；只记录工具输入与结果。
 *   3. 不修改核心源码。
 */
import { writeFile } from "node:fs/promises";
import { createOperatingResearchTool } from "../../src/operating-research-tool.js";
import { validateResearchRequest } from "../../src/business-research.js";
import { researchSchemas } from "../../src/finch-research-contract.js";

const ledger = {
  currency: "USD",
  periodEnd: "2026-09-30",
  capacity: {
    capacityHours: 100,
    committedPaymentCents: 5000,
    sellingPricePerHourCents: 120,
    variableCostPerHourCents: 20,
    signedDemandHours: 35,
    paymentDueOn: "2026-10-05"
  }
};

const executions = [];
const ledgerStore = new Map();
const tool = createOperatingResearchTool({
  ledgerStore,
  studyBusinessQuestion: async input => {
    executions.push(input);
    return { ok: true, answer: "synthetic research" };
  },
  validateResearchRequest,
  researchSchemas
});

const baseContext = {
  sessionId: "s1",
  principal: "alice",
  prompt: "first " + JSON.stringify({ company: "Company-A", period: "2026-09-30", question: "q1", operatingData: ledger })
};

const first = await tool.execute({
  request: { company: "Company-A", period: "2026-09-30", question: "q1", operatingData: ledger }
}, baseContext);

// Same principal + session, no ledger in the new prompt: the tool reuses the stored
// Company-A ledger, but the model labels it Company-B.
const second = await tool.execute({
  request: { company: "Company-B", period: "2026-09-30", question: "q2", operatingData: ledger }
}, { ...baseContext, prompt: "q2" });

const output = {
  generatedAt: new Date().toISOString(),
  evidence: "REAL_TOOL + REAL_VALIDATOR",
  first: { ok: first.ok, code: first.code ?? null },
  second: { ok: second.ok, code: second.code ?? null, answer: second.answer ?? null },
  executions: executions.map(input => ({
    company: input.company,
    period: input.period,
    question: input.question,
    currency: input.operatingLedgers?.currency ?? null,
    capacityHours: input.operatingLedgers?.capacity?.capacityHours ?? null
  })),
  reproduced: first.ok === true && second.ok === true &&
    executions.length === 2 && executions[1].company === "Company-B" &&
    executions[1].operatingLedgers?.capacity?.capacityHours === 100
};
await writeFile(new URL("./operating-ledger.json", import.meta.url), JSON.stringify(output, null, 2));
console.log(JSON.stringify(output, null, 2));
