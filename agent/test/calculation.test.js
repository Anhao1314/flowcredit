/*
 * test/calculation.test.js — 受限算术的边界测试
 *
 * 不做什么（硬约束，违反即架构破坏；本文件任何后续修改不得删除或弱化本段）：
 *   1. 只测试纯函数；不联网、不读环境变量、不调用模型。
 *   2. 不测试任意代码执行能力；必须断言字母/函数名被拒绝。
 *   3. 不把浮点近似当成精确相等；比较使用 equationsMatch。
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { evaluateExpression, equationsMatch } from "../src/calculation.js";

test("calculation: precedence, parentheses, unary and percent", () => {
  assert.equal(evaluateExpression("2 + 3 * 4").value, 14);
  assert.equal(evaluateExpression("(2 + 3) * 4").value, 20);
  assert.equal(evaluateExpression("-2 * (3 + 4)").value, -14);
  assert.equal(evaluateExpression("15% * 200").value, 30);
  assert.equal(evaluateExpression("1.5e3 + 500").value, 2000);
  assert.equal(evaluateExpression("100 × 1.30").value, 130);
  assert.equal(evaluateExpression("900000 ÷ 30").value, 30000);
});

test("calculation: rejects arbitrary code and malformed input", () => {
  for (const expression of ["Math.max(1,2)", "process.exit()", "1 +", "(1 + 2", "1 / 0", "1e999", ""]) {
    assert.throws(() => evaluateExpression(expression), error => Boolean(error.code), expression);
  }
  assert.throws(() => evaluateExpression("x".repeat(501)), error => ["EXPRESSION_TOO_LONG", "UNSUPPORTED_TOKEN"].includes(error.code));
});

test("calculation: equationsMatch uses a relative tolerance", () => {
  assert.equal(equationsMatch(130, 130.0000001), true);
  assert.equal(equationsMatch(130, 131), false);
  assert.equal(equationsMatch(Number.NaN, 1), false);
});

test("calculation: source contains no eval or Function", async () => {
  const source = await readFile(new URL("../src/calculation.js", import.meta.url), "utf8");
  assert.equal(/\beval\s*\(/.test(source), false);
  assert.equal(/\bFunction\s*\(/.test(source), false);
});
