// Operator-only; run with serving stopped, explicit Human approval, and
// original base budget/rates in env. No provider requests or secret reads.
import { appendFinchBudgetGrant } from "../src/llm/finch-budget.js";
const [expectedBudget, budget, approval, ...extra] = process.argv.slice(2);
if (!expectedBudget || !budget || !approval || extra.length) {
  throw new Error("Usage: node scripts/finch-budget-grant.js CURRENT_MICROUSD TARGET_MICROUSD APPROVAL_ID");
}
console.log(JSON.stringify(appendFinchBudgetGrant(process.env, { expectedBudget, budget, approval })));
