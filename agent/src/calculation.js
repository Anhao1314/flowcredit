/*
 * agent/src/calculation.js — 受限确定性算术
 *
 * 不做什么（硬约束，违反即架构破坏；本文件任何后续修改不得删除或弱化本段）：
 *   1. 只解析数字、+ - * /、括号、一元正负号和后缀百分号；不执行 eval、
 *      Function、模块、属性访问或任意模型生成代码。
 *   2. 不做单位换算、汇率、财务口径或业务假设；调用方必须自己给出表达式。
 *   3. 输入非法、非有限数、除零或超限时 fail-closed，不返回猜测值。
 *   4. 本模块是纯函数，不读环境变量、不写文件、不联网、不取时钟。
 */

export const CALCULATION_VERSION = "flowcredit.calculation/v0.1.0";
const MAX_EXPRESSION_CHARS = 500;
const MAX_TOKENS = 100;
const MAX_DEPTH = 20;

export class CalculationError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "CalculationError";
    this.code = code;
  }
}

function tokenize(input) {
  const text = String(input ?? "")
    .replace(/[×xX]/g, "*")
    .replace(/[÷]/g, "/")
    .replace(/，/g, ",")
    .replace(/,/g, "");
  if (!text.trim()) throw new CalculationError("EMPTY_EXPRESSION", "expression is required");
  if (text.length > MAX_EXPRESSION_CHARS) throw new CalculationError("EXPRESSION_TOO_LONG", `expression exceeds ${MAX_EXPRESSION_CHARS} characters`);
  const tokens = [];
  let index = 0;
  while (index < text.length) {
    const rest = text.slice(index);
    const whitespace = rest.match(/^\s+/);
    if (whitespace) { index += whitespace[0].length; continue; }
    const number = rest.match(/^(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?/i);
    if (number) {
      tokens.push({ type: "number", value: Number(number[0]), text: number[0] });
      index += number[0].length;
      continue;
    }
    const char = text[index];
    if ("+-*/()%".includes(char)) {
      tokens.push({ type: char, text: char });
      index += 1;
      continue;
    }
    throw new CalculationError("UNSUPPORTED_TOKEN", `unsupported token at position ${index}: ${char}`);
  }
  if (tokens.length > MAX_TOKENS) throw new CalculationError("EXPRESSION_TOO_COMPLEX", `expression exceeds ${MAX_TOKENS} tokens`);
  return tokens;
}

/**
 * Recursive-descent parser with an explicit depth cap. `%` is a postfix percent,
 * not modulo: 50% is 0.5. This keeps the grammar small and auditable.
 */
export function evaluateExpression(input) {
  const tokens = tokenize(input);
  let position = 0;
  let depth = 0;

  function peek() { return tokens[position] || null; }
  function take(type) {
    const token = peek();
    if (!token || token.type !== type) {
      throw new CalculationError("MALFORMED_EXPRESSION", `expected ${type} at token ${position}`);
    }
    position += 1;
    return token;
  }
  function enter() {
    depth += 1;
    if (depth > MAX_DEPTH) throw new CalculationError("EXPRESSION_TOO_DEEP", `expression nesting exceeds ${MAX_DEPTH}`);
  }
  function leave() { depth -= 1; }

  function primary() {
    enter();
    try {
      const token = peek();
      if (!token) throw new CalculationError("MALFORMED_EXPRESSION", "unexpected end of expression");
      if (token.type === "number") {
        position += 1;
        return token.value;
      }
      if (token.type === "(") {
        position += 1;
        const value = expression();
        take(")");
        return value;
      }
      throw new CalculationError("MALFORMED_EXPRESSION", `expected number or '(' at token ${position}`);
    } finally {
      leave();
    }
  }

  function unary() {
    const token = peek();
    if (token?.type === "+") { position += 1; return unary(); }
    if (token?.type === "-") { position += 1; return -unary(); }
    let value = primary();
    while (peek()?.type === "%") {
      position += 1;
      value /= 100;
    }
    return value;
  }

  function term() {
    let value = unary();
    while (peek()?.type === "*" || peek()?.type === "/") {
      const op = tokens[position].type;
      position += 1;
      const right = unary();
      if (op === "/" && right === 0) throw new CalculationError("DIVISION_BY_ZERO", "division by zero");
      value = op === "*" ? value * right : value / right;
    }
    return value;
  }

  function expression() {
    let value = term();
    while (peek()?.type === "+" || peek()?.type === "-") {
      const op = tokens[position].type;
      position += 1;
      const right = term();
      value = op === "+" ? value + right : value - right;
    }
    return value;
  }

  const value = expression();
  if (position !== tokens.length) throw new CalculationError("MALFORMED_EXPRESSION", `unexpected token at position ${position}`);
  if (!Number.isFinite(value)) throw new CalculationError("NON_FINITE_RESULT", "result is not finite");
  return { ok: true, expression: String(input).trim(), value, normalized: String(value), version: CALCULATION_VERSION };
}

/** Compare a simple `left = right` equation with a relative tolerance. */
export function equationsMatch(left, right, tolerance = 1e-9) {
  if (!Number.isFinite(left) || !Number.isFinite(right)) return false;
  const scale = Math.max(1, Math.abs(left), Math.abs(right));
  return Math.abs(left - right) <= tolerance * scale;
}
