/* =========================================================
   MATHEMATICAL REASONING ENGINE — KAK JIHAN AI 3.0
   Safe recursive-descent parser, exact rational arithmetic,
   symbolic multivariate polynomial engine, linear equation
   solver, and step-by-step / AI-output validator.
   Zero eval(), zero Function().
   ========================================================= */

"use strict";

const SUPERSCRIPT_MAP = {
  "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4",
  "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9"
};

const MAX_EXPONENT = 12;
const MAX_EXPR_LENGTH = 500;
const MAX_AST_NODES = 400;

function gcdBigInt(a, b) {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b !== 0n) {
    const t = a % b;
    a = b;
    b = t;
  }
  return a === 0n ? 1n : a;
}

class Rat {
  constructor(n, d = 1n) {
    if (d === 0n) throw new Error("Pembagian dengan nol.");
    if (d < 0n) {
      n = -n;
      d = -d;
    }
    const g = gcdBigInt(n, d);
    this.n = n / g;
    this.d = d / g;
  }

  static fromDecimalString(str) {
    if (!/^\d+(?:\.\d+)?$/.test(str)) {
      throw new Error(`Angka tidak valid: ${str}`);
    }
    if (!str.includes(".")) {
      return new Rat(BigInt(str), 1n);
    }
    const [intPart, fracPart] = str.split(".");
    const scale = 10n ** BigInt(fracPart.length);
    const num = BigInt(intPart + fracPart);
    return new Rat(num, scale);
  }

  static fromNumber(num) {
    if (typeof num !== "number" || !Number.isFinite(num)) {
      throw new Error("Bilangan tidak valid.");
    }
    if (Number.isInteger(num)) return new Rat(BigInt(num), 1n);
    return Rat.fromDecimalString(num.toString());
  }

  isZero() { return this.n === 0n; }
  isOne() { return this.n === 1n && this.d === 1n; }
  isNegOne() { return this.n === -1n && this.d === 1n; }
  isPositive() { return this.n > 0n; }
  isNegative() { return this.n < 0n; }

  abs() { return new Rat(this.n < 0n ? -this.n : this.n, this.d); }
  neg() { return new Rat(-this.n, this.d); }

  add(other) {
    return new Rat(this.n * other.d + other.n * this.d, this.d * other.d);
  }
  sub(other) {
    return new Rat(this.n * other.d - other.n * this.d, this.d * other.d);
  }
  mul(other) {
    return new Rat(this.n * other.n, this.d * other.d);
  }
  div(other) {
    if (other.n === 0n) throw new Error("Pembagian dengan nol.");
    return new Rat(this.n * other.d, this.d * other.n);
  }
  pow(exp) {
    if (typeof exp !== "number" || !Number.isInteger(exp) || exp < 0 || exp > MAX_EXPONENT) {
      throw new Error("Pangkat harus bilangan bulat non-negatif yang wajar.");
    }
    return new Rat(this.n ** BigInt(exp), this.d ** BigInt(exp));
  }
  equals(other) {
    return this.n === other.n && this.d === other.d;
  }
  toNumber() {
    return Number(this.n) / Number(this.d);
  }
  toString() {
    if (this.d === 1n) return this.n.toString();
    return `${this.n.toString()}/${this.d.toString()}`;
  }
}

const RAT_ZERO = new Rat(0n, 1n);
const RAT_ONE = new Rat(1n, 1n);

/* ---------- Normalization & Tokenization ---------- */

function normalizeMathInput(raw) {
  if (typeof raw !== "string") return "";
  let s = raw.trim();
  // Strip outer backticks or $ math wrappers if present
  s = s.replace(/^`+|`+$/g, "").replace(/^\$\$?|\$\$?$/g, "").trim();
  // Convert Unicode superscripts (only after letters, digits, or ')')
  s = s.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, (m) => "^" + [...m].map((ch) => SUPERSCRIPT_MAP[ch] || "").join(""));
  // Replace LaTeX basic operators if present
  s = s
    .replace(/\\times|\\cdot/g, "*")
    .replace(/\\div/g, "/")
    .replace(/\\frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, "(($1)/($2))");
  // Normalize minus, multiplication, division characters
  s = s
    .replace(/[−–—]/g, "-")
    .replace(/[×·]/g, "*")
    .replace(/[÷:]/g, "/");
  // Convert Indonesian decimal commas between digits (e.g. 1,5 -> 1.5)
  s = s.replace(/(\d),(\d)/g, "$1.$2");
  // Normalize whitespace
  s = s.replace(/\s+/g, " ").trim();
  return s;
}

function tokenize(expr) {
  const s = normalizeMathInput(expr);
  if (!s) throw new Error("Ekspresi kosong.");
  if (s.length > MAX_EXPR_LENGTH) throw new Error("Ekspresi terlalu panjang.");

  const tokens = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === " ") {
      i++;
      continue;
    }
    if ((ch >= "0" && ch <= "9") || (ch === "." && s[i + 1] >= "0" && s[i + 1] <= "9")) {
      let numStr = "";
      let dotCount = 0;
      while (i < s.length && ((s[i] >= "0" && s[i] <= "9") || s[i] === ".")) {
        if (s[i] === ".") {
          dotCount++;
          if (dotCount > 1) throw new Error("Format angka desimal tidak valid.");
        }
        numStr += s[i++];
      }
      if (numStr.startsWith(".")) numStr = "0" + numStr;
      if (numStr.endsWith(".")) throw new Error("Format angka desimal tidak valid.");
      tokens.push({ type: "NUM", value: numStr });
      continue;
    }
    if ((ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z")) {
      // Reject 3+ consecutive letters (e.g. "alert", "process", "require") so prose/code never parses as variables
      let letterRun = "";
      let j = i;
      while (j < s.length && ((s[j] >= "a" && s[j] <= "z") || (s[j] >= "A" && s[j] <= "Z"))) {
        letterRun += s[j++];
      }
      if (letterRun.length >= 3) {
        throw new Error(`Nama variabel harus 1 huruf; '${letterRun}' bukan ekspresi aljabar yang valid.`);
      }
      tokens.push({ type: "VAR", value: ch.toLowerCase() });
      i++;
      continue;
    }
    if ("+-*/^".includes(ch)) {
      tokens.push({ type: "OP", value: ch });
      i++;
      continue;
    }
    if (ch === "(") {
      tokens.push({ type: "LPAREN", value: "(" });
      i++;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "RPAREN", value: ")" });
      i++;
      continue;
    }
    if (ch === "=") {
      tokens.push({ type: "EQ", value: "=" });
      i++;
      continue;
    }
    throw new Error(`Karakter tidak dikenal dalam ekspresi: '${ch}'`);
  }

  if (!tokens.length) throw new Error("Ekspresi kosong.");
  return tokens;
}

function insertImplicitMultiplication(tokens) {
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    const cur = tokens[i];
    out.push(cur);
    const next = tokens[i + 1];
    if (!next) continue;

    const leftCanMul = cur.type === "NUM" || cur.type === "VAR" || cur.type === "RPAREN";
    const rightCanMul = next.type === "VAR" || next.type === "LPAREN" ||
      (next.type === "NUM" && (cur.type === "VAR" || cur.type === "RPAREN"));

    if (leftCanMul && rightCanMul) {
      // Disallow e.g. x2 as implicit multiplication? Actually "2x" is NUM->VAR, "xy" is VAR->VAR, "(x)2" is RPAREN->NUM
      // If someone writes "x2", treat as syntax error or VAR*NUM? Better reject VAR followed directly by NUM as ambiguous typo
      if (cur.type === "VAR" && next.type === "NUM") {
        throw new Error(`Penulisan tidak standar '${cur.value}${next.value}'. Gunakan '${next.value}${cur.value}' atau tanda '^' untuk pangkat.`);
      }
      out.push({ type: "OP", value: "*", implicit: true });
    }
  }
  return out;
}

/* ---------- Recursive Descent Parser ---------- */

function parseTokensToAST(rawTokens) {
  const tokens = insertImplicitMultiplication(rawTokens);
  let pos = 0;
  let nodes = 0;

  function countNode(node) {
    nodes++;
    if (nodes > MAX_AST_NODES) throw new Error("Ekspresi terlalu kompleks.");
    return node;
  }

  function peek() { return tokens[pos] || null; }
  function consume() { return tokens[pos++]; }

  function parseExpression() {
    let left = parseTerm();
    while (peek() && peek().type === "OP" && (peek().value === "+" || peek().value === "-")) {
      const op = consume().value;
      const right = parseTerm();
      left = countNode({ type: "BIN", op, left, right });
    }
    return left;
  }

  function parseTerm() {
    let left = parseUnary();
    while (peek() && peek().type === "OP" && (peek().value === "*" || peek().value === "/")) {
      const opTok = consume();
      const right = parseUnary();
      left = countNode({ type: "BIN", op: opTok.value, implicit: !!opTok.implicit, left, right });
    }
    return left;
  }

  function parseUnary() {
    if (peek() && peek().type === "OP" && (peek().value === "+" || peek().value === "-")) {
      const op = consume().value;
      const arg = parseUnary();
      if (op === "+") return arg;
      return countNode({ type: "NEG", arg });
    }
    return parsePower();
  }

  function parsePower() {
    const base = parsePrimary();
    if (peek() && peek().type === "OP" && peek().value === "^") {
      consume();
      const exp = parseUnary();
      return countNode({ type: "BIN", op: "^", left: base, right: exp });
    }
    return base;
  }

  function parsePrimary() {
    const tok = peek();
    if (!tok) throw new Error("Ekspresi tidak lengkap di bagian akhir.");

    if (tok.type === "NUM") {
      consume();
      return countNode({ type: "NUM", value: tok.value, rat: Rat.fromDecimalString(tok.value) });
    }
    if (tok.type === "VAR") {
      consume();
      return countNode({ type: "VAR", name: tok.value });
    }
    if (tok.type === "LPAREN") {
      consume();
      if (peek() && peek().type === "RPAREN") {
        throw new Error("Tanda kurung kosong '()' tidak valid.");
      }
      const inner = parseExpression();
      if (!peek() || peek().type !== "RPAREN") {
        throw new Error("Tanda kurung tutup ')' tidak ditemukan.");
      }
      consume();
      return countNode({ type: "PAREN", inner });
    }
    throw new Error(`Token tidak terduga: '${tok.value}'`);
  }

  const ast = parseExpression();
  if (pos < tokens.length) {
    throw new Error(`Ekspresi tidak valid di sekitar '${tokens[pos].value}'.`);
  }
  return ast;
}

function parseExpression(raw) {
  try {
    const tokens = tokenize(raw);
    if (tokens.some((t) => t.type === "EQ")) {
      return { ok: false, error: "Ekspresi mengandung tanda '='; gunakan parser persamaan untuk persamaan." };
    }
    const ast = parseTokensToAST(tokens);
    return { ok: true, ast, normalized: normalizeMathInput(raw) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function parseEquation(raw) {
  try {
    const tokens = tokenize(raw);
    const eqIndices = [];
    tokens.forEach((t, idx) => { if (t.type === "EQ") eqIndices.push(idx); });
    if (eqIndices.length !== 1) {
      return { ok: false, error: "Persamaan harus memiliki tepat satu tanda '='." };
    }
    const eqIdx = eqIndices[0];
    const leftTokens = tokens.slice(0, eqIdx);
    const rightTokens = tokens.slice(eqIdx + 1);
    if (!leftTokens.length || !rightTokens.length) {
      return { ok: false, error: "Kedua sisi persamaan '=' harus diisi." };
    }
    const left = parseTokensToAST(leftTokens);
    const right = parseTokensToAST(rightTokens);
    return { ok: true, left, right, normalized: normalizeMathInput(raw) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

/* ---------- Symbolic Multivariate Polynomial Engine ---------- */

// Monomial representation: Map<varName, integerPower> serialized canonically e.g. "x^2*y" or ""
function parseMonomialKey(key) {
  const vars = new Map();
  if (!key) return vars;
  for (const part of key.split("*")) {
    const [v, pStr] = part.split("^");
    vars.set(v, pStr ? Number(pStr) : 1);
  }
  return vars;
}

function buildMonomialKey(varsMap) {
  const entries = [...varsMap.entries()]
    .filter(([, p]) => p > 0)
    .sort(([a], [b]) => a.localeCompare(b));
  return entries.map(([v, p]) => (p === 1 ? v : `${v}^${p}`)).join("*");
}

function mulMonomialKeys(k1, k2) {
  if (!k1) return k2;
  if (!k2) return k1;
  const m1 = parseMonomialKey(k1);
  const m2 = parseMonomialKey(k2);
  for (const [v, p] of m2.entries()) {
    m1.set(v, (m1.get(v) || 0) + p);
  }
  return buildMonomialKey(m1);
}

class Poly {
  constructor(termsMap = new Map()) {
    this.terms = new Map();
    for (const [k, coef] of termsMap.entries()) {
      if (!coef.isZero()) this.terms.set(k, coef);
    }
  }

  static constant(rat) {
    const m = new Map();
    if (!rat.isZero()) m.set("", rat);
    return new Poly(m);
  }

  static variable(name) {
    const m = new Map();
    m.set(name, RAT_ONE);
    return new Poly(m);
  }

  isZero() { return this.terms.size === 0; }

  isConstant() {
    if (this.terms.size === 0) return true;
    return this.terms.size === 1 && this.terms.has("");
  }

  constantValue() {
    if (!this.isConstant()) return null;
    return this.terms.get("") || RAT_ZERO;
  }

  variables() {
    const set = new Set();
    for (const k of this.terms.keys()) {
      if (!k) continue;
      for (const v of parseMonomialKey(k).keys()) set.add(v);
    }
    return [...set].sort();
  }

  degree() {
    let maxDeg = 0;
    for (const k of this.terms.keys()) {
      if (!k) continue;
      let d = 0;
      for (const p of parseMonomialKey(k).values()) d += p;
      if (d > maxDeg) maxDeg = d;
    }
    return maxDeg;
  }

  neg() {
    const out = new Map();
    for (const [k, c] of this.terms.entries()) out.set(k, c.neg());
    return new Poly(out);
  }

  add(other) {
    const out = new Map(this.terms);
    for (const [k, c] of other.terms.entries()) {
      const sum = (out.get(k) || RAT_ZERO).add(c);
      if (sum.isZero()) out.delete(k);
      else out.set(k, sum);
    }
    return new Poly(out);
  }

  sub(other) {
    return this.add(other.neg());
  }

  mul(other) {
    const out = new Map();
    for (const [k1, c1] of this.terms.entries()) {
      for (const [k2, c2] of other.terms.entries()) {
        const k = mulMonomialKeys(k1, k2);
        const prod = c1.mul(c2);
        const sum = (out.get(k) || RAT_ZERO).add(prod);
        if (sum.isZero()) out.delete(k);
        else out.set(k, sum);
      }
    }
    return new Poly(out);
  }

  scale(rat) {
    if (rat.isZero()) return new Poly();
    const out = new Map();
    for (const [k, c] of this.terms.entries()) out.set(k, c.mul(rat));
    return new Poly(out);
  }

  pow(exp) {
    if (!Number.isInteger(exp) || exp < 0 || exp > MAX_EXPONENT) {
      throw new Error("Pangkat polinomial harus bilangan bulat 0.." + MAX_EXPONENT);
    }
    let result = Poly.constant(RAT_ONE);
    let base = this;
    let e = exp;
    while (e > 0) {
      if (e % 2 === 1) result = result.mul(base);
      e = Math.floor(e / 2);
      if (e > 0) base = base.mul(base);
    }
    return result;
  }

  equals(other) {
    return this.sub(other).isZero();
  }

  toString({ unicodeMinus = true } = {}) {
    if (this.isZero()) return "0";
    const minus = unicodeMinus ? "−" : "-";
    const entries = [...this.terms.entries()].sort(([k1], [k2]) => {
      // Constants last; higher degree first, then lexicographical
      if (!k1 && k2) return 1;
      if (k1 && !k2) return -1;
      const d1 = [...parseMonomialKey(k1).values()].reduce((a, b) => a + b, 0);
      const d2 = [...parseMonomialKey(k2).values()].reduce((a, b) => a + b, 0);
      if (d1 !== d2) return d2 - d1;
      return k1.localeCompare(k2);
    });

    const parts = [];
    entries.forEach(([k, coef], idx) => {
      const neg = coef.isNegative();
      const absCoef = coef.abs();
      const varPart = k.replace(/\*/g, "");
      let termStr;
      if (!varPart) {
        termStr = absCoef.toString();
      } else if (absCoef.isOne()) {
        termStr = varPart;
      } else if (absCoef.d === 1n) {
        termStr = `${absCoef.n.toString()}${varPart}`;
      } else {
        termStr = `(${absCoef.toString()})${varPart}`;
      }

      if (idx === 0) {
        parts.push((neg ? minus : "") + termStr);
      } else {
        parts.push((neg ? ` ${minus} ` : " + ") + termStr);
      }
    });
    return parts.join("");
  }
}

function astToPoly(node) {
  switch (node.type) {
    case "NUM":
      return Poly.constant(node.rat);
    case "VAR":
      return Poly.variable(node.name);
    case "PAREN":
      return astToPoly(node.inner);
    case "NEG":
      return astToPoly(node.arg).neg();
    case "BIN": {
      const left = astToPoly(node.left);
      const right = astToPoly(node.right);
      if (node.op === "+") return left.add(right);
      if (node.op === "-") return left.sub(right);
      if (node.op === "*") return left.mul(right);
      if (node.op === "/") {
        if (!right.isConstant()) {
          throw new NonPolynomialError("Pembagian dengan variabel di luar ruang polinomial.");
        }
        const c = right.constantValue();
        if (c.isZero()) throw new Error("Pembagian dengan nol.");
        return left.scale(RAT_ONE.div(c));
      }
      if (node.op === "^") {
        if (!right.isConstant()) {
          throw new NonPolynomialError("Pangkat berupa variabel belum didukung secara simbolik.");
        }
        const c = right.constantValue();
        if (c.d !== 1n || c.n < 0n || c.n > BigInt(MAX_EXPONENT)) {
          throw new NonPolynomialError("Pangkat harus bilangan bulat non-negatif <= " + MAX_EXPONENT);
        }
        return left.pow(Number(c.n));
      }
      throw new Error(`Operator tidak dikenal: ${node.op}`);
    }
    default:
      throw new Error(`Node AST tidak dikenal: ${node.type}`);
  }
}

class NonPolynomialError extends Error {}

/* ---------- Safe AST Evaluator (no eval/Function) ---------- */

function evalAST(node, vars = {}) {
  switch (node.type) {
    case "NUM":
      return node.rat.toNumber();
    case "VAR": {
      if (!Object.prototype.hasOwnProperty.call(vars, node.name)) {
        throw new Error(`Nilai variabel '${node.name}' tidak diberikan.`);
      }
      const val = Number(vars[node.name]);
      if (!Number.isFinite(val)) throw new Error(`Nilai variabel '${node.name}' tidak valid.`);
      return val;
    }
    case "PAREN":
      return evalAST(node.inner, vars);
    case "NEG":
      return -evalAST(node.arg, vars);
    case "BIN": {
      const l = evalAST(node.left, vars);
      const r = evalAST(node.right, vars);
      if (node.op === "+") return l + r;
      if (node.op === "-") return l - r;
      if (node.op === "*") return l * r;
      if (node.op === "/") {
        if (Math.abs(r) < 1e-15) throw new Error("Pembagian dengan nol.");
        return l / r;
      }
      if (node.op === "^") {
        const res = Math.pow(l, r);
        if (!Number.isFinite(res)) throw new Error("Hasil perpangkatan tidak terdefinisi.");
        return res;
      }
      throw new Error(`Operator tidak dikenal: ${node.op}`);
    }
    default:
      throw new Error(`Node AST tidak dikenal: ${node.type}`);
  }
}

function collectVariablesFromAST(node, set = new Set()) {
  if (!node) return set;
  if (node.type === "VAR") set.add(node.name);
  else if (node.type === "PAREN") collectVariablesFromAST(node.inner, set);
  else if (node.type === "NEG") collectVariablesFromAST(node.arg, set);
  else if (node.type === "BIN") {
    collectVariablesFromAST(node.left, set);
    collectVariablesFromAST(node.right, set);
  }
  return set;
}

/* ---------- Simplification Inspector ---------- */

function inspectSimplification(ast) {
  // Checks whether AST is already in flat simplified form:
  // - no PAREN nodes (except possibly around fraction coefficient? In school algebra, no parens!)
  // - only top-level +/- chains of simple monomial terms
  // - each monomial key appears at most once
  // - no 0 coefficients
  let hasParens = false;
  let hasUnexpandedMulDiv = false;
  const termSignatures = [];

  function extractMonomialSig(node) {
    // Returns monomial signature string if node is a single simplified monomial term, else null
    if (node.type === "PAREN") {
      hasParens = true;
      return null;
    }
    if (node.type === "NEG") return extractMonomialSig(node.arg);
    if (node.type === "NUM") {
      if (node.rat.isZero()) return null;
      return "";
    }
    if (node.type === "VAR") return node.name;
    if (node.type === "BIN") {
      if (node.op === "^") {
        if (node.left.type === "VAR" && node.right.type === "NUM" && node.right.rat.d === 1n && node.right.rat.n >= 2n) {
          return `${node.left.name}^${node.right.rat.n.toString()}`;
        }
        return null;
      }
      if (node.op === "*") {
        // Simplified term can have implicit/explicit number * variables e.g. 3*x*y or 3*x^2
        const sL = extractMonomialSig(node.left);
        const sR = extractMonomialSig(node.right);
        if (sL === null || sR === null) return null;
        // Reject unsimplified numeric*numeric like 2*3 or var*numeric like x*3
        if (node.left.type === "NUM" && node.right.type === "NUM") {
          hasUnexpandedMulDiv = true;
          return null;
        }
        return mulMonomialKeys(sL, sR);
      }
      if (node.op === "/") {
        // Simple numeric fraction coefficient e.g. 1/2 * x or 3/4
        if (node.left.type === "NUM" && node.right.type === "NUM") return "";
        hasUnexpandedMulDiv = true;
        return null;
      }
      return null;
    }
    return null;
  }

  function walkAdditive(node) {
    if (node.type === "PAREN") {
      hasParens = true;
      return false;
    }
    if (node.type === "BIN" && (node.op === "+" || node.op === "-")) {
      return walkAdditive(node.left) && walkAdditive(node.right);
    }
    const sig = extractMonomialSig(node);
    if (sig === null) return false;
    termSignatures.push(sig);
    return true;
  }

  const allFlat = walkAdditive(ast);
  const uniqueSigs = new Set(termSignatures);
  const hasDuplicateLikeTerms = uniqueSigs.size !== termSignatures.length;

  // Special case: literal "0" is simplified
  const isLiteralZero = ast.type === "NUM" && ast.rat.isZero();

  return {
    isSimplified: isLiteralZero || (allFlat && !hasParens && !hasUnexpandedMulDiv && !hasDuplicateLikeTerms),
    hasParens,
    hasUnexpandedMulDiv,
    hasDuplicateLikeTerms,
    termCount: termSignatures.length
  };
}

/* ---------- Public API Functions ---------- */

function evaluateNumeric(exprStr, vars = {}) {
  const parsed = parseExpression(exprStr);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  try {
    // Try exact rational if polynomial and vars are numbers/rationals
    const poly = astToPoly(parsed.ast);
    const needed = poly.variables();
    if (needed.length === 0) {
      const val = poly.constantValue() || RAT_ZERO;
      return { ok: true, value: val.toNumber(), exact: val.toString(), proven: true };
    }
    const val = evalAST(parsed.ast, vars);
    return { ok: true, value: val, exact: null, proven: true };
  } catch (err) {
    if (err instanceof NonPolynomialError) {
      try {
        const val = evalAST(parsed.ast, vars);
        return { ok: true, value: val, exact: null, proven: true };
      } catch (e2) {
        return { ok: false, error: e2.message };
      }
    }
    return { ok: false, error: err.message };
  }
}

function simplifyExpression(exprStr) {
  const parsed = parseExpression(exprStr);
  if (!parsed.ok) return { ok: false, supported: false, error: parsed.error };
  try {
    const poly = astToPoly(parsed.ast);
    const inspection = inspectSimplification(parsed.ast);
    return {
      ok: true,
      supported: true,
      proven: true,
      simplified: poly.toString({ unicodeMinus: true }),
      simplifiedAscii: poly.toString({ unicodeMinus: false }),
      isAlreadySimplified: inspection.isSimplified,
      inspection,
      variables: poly.variables(),
      degree: poly.degree(),
      termsCount: poly.terms.size
    };
  } catch (err) {
    if (err instanceof NonPolynomialError) {
      return { ok: false, supported: false, reason: err.message };
    }
    return { ok: false, supported: false, error: err.message };
  }
}

function areEquivalent(expr1, expr2) {
  const p1 = parseExpression(expr1);
  const p2 = parseExpression(expr2);
  if (!p1.ok) return { ok: false, supported: false, error: `Ekspresi 1 tidak valid: ${p1.error}` };
  if (!p2.ok) return { ok: false, supported: false, error: `Ekspresi 2 tidak valid: ${p2.error}` };

  try {
    const poly1 = astToPoly(p1.ast);
    const poly2 = astToPoly(p2.ast);
    const eq = poly1.equals(poly2);
    return {
      ok: true,
      supported: true,
      equivalent: eq,
      proven: true,
      proofType: "symbolic_polynomial",
      canonical1: poly1.toString(),
      canonical2: poly2.toString(),
      difference: poly1.sub(poly2).toString()
    };
  } catch (err) {
    if (err instanceof NonPolynomialError) {
      // Deterministic non-polynomial fallback: evaluate at fixed prime-ish non-zero points,
      // but explicitly set proven: false so caller never claims mathematical proof.
      const vars = new Set([
        ...collectVariablesFromAST(p1.ast),
        ...collectVariablesFromAST(p2.ast)
      ]);
      const primes = [2, 3, 5, 7, 11, 13, 17, 19];
      const points = [
        { offset: 0, sign: 1 },
        { offset: 3, sign: -1 },
        { offset: 7, sign: 1 },
        { offset: 11, sign: 1 },
        { offset: 17, sign: -1 }
      ];
      let tested = 0;
      for (const pt of points) {
        const env = {};
        let idx = 0;
        for (const v of vars) {
          env[v] = pt.sign * (primes[(idx + pt.offset) % primes.length] + idx * 0.5);
          idx++;
        }
        try {
          const v1 = evalAST(p1.ast, env);
          const v2 = evalAST(p2.ast, env);
          tested++;
          if (Math.abs(v1 - v2) > 1e-9) {
            return {
              ok: true,
              supported: true,
              equivalent: false,
              proven: true, // counterexample disproves equivalence!
              proofType: "counterexample",
              reason: "Ditemukan nilai variabel yang menghasilkan nilai berbeda."
            };
          }
        } catch (_) {
          // singular point, skip
        }
      }
      if (tested === 0) {
        return { ok: false, supported: false, reason: err.message };
      }
      return {
        ok: true,
        supported: true,
        equivalent: true,
        proven: false,
        proofType: "numeric_sampling",
        reason: "Bentuk non-polinomial; konsisten pada titik uji numerik, tetapi belum terbukti secara simbolik."
      };
    }
    return { ok: false, supported: false, error: err.message };
  }
}

function solveLinearEquation(eqStr) {
  const parsed = parseEquation(eqStr);
  if (!parsed.ok) return { ok: false, supported: false, error: parsed.error };
  try {
    const polyL = astToPoly(parsed.left);
    const polyR = astToPoly(parsed.right);
    const diff = polyL.sub(polyR);
    const vars = diff.variables();

    if (vars.length === 0) {
      if (diff.isZero()) {
        return {
          ok: true,
          supported: true,
          proven: true,
          type: "identity",
          message: "Persamaan selalu benar untuk semua nilai variabel (identitas)."
        };
      }
      return {
        ok: true,
        supported: true,
        proven: true,
        type: "contradiction",
        message: "Persamaan tidak memiliki penyelesaian."
      };
    }

    if (vars.length > 1) {
      return {
        ok: true,
        supported: false,
        reason: `Persamaan memiliki lebih dari satu variabel (${vars.join(", ")}), tidak memiliki solusi tunggal.`
      };
    }

    const v = vars[0];
    if (diff.degree() !== 1) {
      return {
        ok: true,
        supported: false,
        reason: `Derajat persamaan adalah ${diff.degree()}; solver deterministik mendukung persamaan linear (derajat 1).`
      };
    }

    const a = diff.terms.get(v) || RAT_ZERO;
    const b = diff.terms.get("") || RAT_ZERO;
    if (a.isZero()) {
      return { ok: true, supported: false, reason: "Koefisien variabel nol." };
    }
    // a*v + b = 0 => v = -b/a
    const root = b.neg().div(a);
    // Independent verification by substitution
    const lhsVal = evalAST(parsed.left, { [v]: root.toNumber() });
    const rhsVal = evalAST(parsed.right, { [v]: root.toNumber() });
    const verified = Math.abs(lhsVal - rhsVal) < 1e-9;

    return {
      ok: true,
      supported: true,
      proven: verified,
      type: "linear_solution",
      variable: v,
      solution: root.toString(),
      numericSolution: root.toNumber(),
      lhsSimplified: polyL.toString(),
      rhsSimplified: polyR.toString(),
      verified
    };
  } catch (err) {
    return { ok: false, supported: false, error: err.message };
  }
}

function checkLikeTerms(term1Str, term2Str) {
  const p1 = parseExpression(term1Str);
  const p2 = parseExpression(term2Str);
  if (!p1.ok || !p2.ok) {
    return { ok: false, error: p1.error || p2.error };
  }
  try {
    const poly1 = astToPoly(p1.ast);
    const poly2 = astToPoly(p2.ast);
    if (poly1.terms.size !== 1 || poly2.terms.size !== 1) {
      return { ok: false, error: "Harus berupa suku tunggal." };
    }
    const [k1] = poly1.terms.keys();
    const [k2] = poly2.terms.keys();
    const like = k1 === k2;
    const sum = like ? poly1.add(poly2).toString() : null;
    return { ok: true, likeTerms: like, monomial1: k1 || "konstanta", monomial2: k2 || "konstanta", sum };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function verifySteps(steps) {
  if (!Array.isArray(steps) || steps.length < 2) {
    return { ok: false, error: "Minimal diperlukan dua langkah untuk diperiksa." };
  }
  const hasEq = steps.every((s) => typeof s === "string" && s.includes("="));
  if (hasEq) {
    // Equation chain verification
    const baseSol = solveLinearEquation(steps[0]);
    if (!baseSol.ok || !baseSol.supported) {
      return { ok: false, supported: false, reason: baseSol.reason || baseSol.error };
    }
    for (let i = 1; i < steps.length; i++) {
      const cur = solveLinearEquation(steps[i]);
      if (!cur.ok || !cur.supported) {
        return { ok: true, valid: false, failedAtStep: i, reason: cur.error || cur.reason };
      }
      if (cur.type !== baseSol.type || cur.solution !== baseSol.solution) {
        return {
          ok: true,
          valid: false,
          failedAtStep: i,
          reason: `Langkah ${i + 1} (${steps[i]}) tidak setara dengan persamaan awal (${steps[0]}).`
        };
      }
    }
    return { ok: true, valid: true, proven: true, mode: "equation", finalResult: baseSol };
  }

  // Expression chain verification
  const simp0 = simplifyExpression(steps[0]);
  if (!simp0.ok || !simp0.supported) {
    return { ok: false, supported: false, reason: simp0.reason || simp0.error };
  }
  for (let i = 1; i < steps.length; i++) {
    const eq = areEquivalent(steps[0], steps[i]);
    if (!eq.ok || !eq.supported) {
      return { ok: true, valid: false, failedAtStep: i, reason: eq.error || eq.reason };
    }
    if (!eq.equivalent) {
      return {
        ok: true,
        valid: false,
        failedAtStep: i,
        expectedSimplified: simp0.simplified,
        reason: `Langkah '${steps[i]}' tidak setara dengan '${steps[0]}'.`
      };
    }
  }
  const finalSimp = simplifyExpression(steps[steps.length - 1]);
  return {
    ok: true,
    valid: true,
    proven: true,
    mode: "expression",
    canonical: simp0.simplified,
    isFinalSimplified: finalSimp.ok ? finalSimp.isAlreadySimplified : false
  };
}

/* ---------- Expression & Equation Extraction from Natural Text ---------- */

function looksLikeMathToken(str) {
  if (!str || str.length < 2) return false;
  // Reject prose words of 2+ consecutive letters unless valid single-letter variable products?
  // Note: in Indonesian prose, words like "di", "ke", "atau", "yang" have 2+ letters!
  // Real math expressions in school algebra almost always have digits, operators (+, -, *, /, ^, =, (),), or x/y/a/b/p.
  if (/[a-z]{3,}/i.test(str)) return false;
  // Reject two-letter common Indonesian words if no digits or operators
  if (!/[\d+\-−–×*÷:/^=()²³]/.test(str)) return false;
  return true;
}

function extractMathCandidates(text) {
  if (typeof text !== "string") return { expressions: [], equations: [] };
  const cleaned = text
    .replace(/`([^`]+)`/g, " $1 ")
    .replace(/\$([^$]+)\$/g, " $1 ")
    .replace(/[−–—]/g, "-")
    .replace(/×/g, "*")
    .replace(/÷/g, "/");

  // Remove Indonesian prose words (2+ letters with vowels or >=3 letters) while keeping math fragments
  // Wait: "2xy" or "ab" has 2 letters! So only mask words of 3+ letters OR known 2-letter Indonesian words
  const stop2 = /\b(di|ke|ya|yg|ga|gk|ok|no|sd|ma|pa|bu|si|ku|mu|tu|ni|lo|eh|oh)\b/gi;
  const masked = cleaned
    .replace(/[a-zA-Z]{3,}/g, " | ")
    .replace(stop2, " | ");

  // Extract equations first (lhs = rhs)
  const eqRegex = /([0-9a-zA-Z+\-*/^().²³\s]+\s*=\s*[0-9a-zA-Z+\-*/^().²³\s]+)/g;
  const equations = [];
  let m;
  while ((m = eqRegex.exec(masked)) !== null) {
    const raw = m[1].trim();
    if (raw.includes("=") && !raw.includes("|")) {
      const p = parseEquation(raw);
      if (p.ok) equations.push(raw);
    }
  }

  // Extract standalone expressions
  const exprRegex = /[0-9a-zA-Z+\-*/^().²³\s]{2,}/g;
  const expressions = [];
  while ((m = exprRegex.exec(masked)) !== null) {
    const raw = m[0].trim();
    if (!raw || raw.includes("=")) continue;
    if (!looksLikeMathToken(raw)) continue;
    if (!/[+\-*(^/]/.test(raw) && !/\d+[a-z]/i.test(raw)) continue;
    const p = parseExpression(raw);
    if (p.ok) expressions.push(raw);
  }

  // Deduplicate keeping longest/order
  return {
    expressions: [...new Set(expressions)].sort((a, b) => b.length - a.length),
    equations: [...new Set(equations)].sort((a, b) => b.length - a.length)
  };
}

/* ---------- Problem Ground Truth & AI Response Verification ---------- */

function analyzeMathProblem(text) {
  if (typeof text !== "string" || !text.trim()) return null;
  const { expressions, equations } = extractMathCandidates(text);

  // Check for "mengapa/kenapa 3x + 2y tidak bisa menjadi 5xy" type question
  const likeMatch = text.replace(/[−–]/g, "-").match(/(-?\d*[a-z](?:\^?\d)?)\s*(?:dan|dengan|ditambah|\+)\s*(-?\d*[a-z](?:\^?\d)?)/i);

  // If there is an equation (e.g. "Selesaikan 3x + 5 = 20")
  if (equations.length > 0) {
    const eq = equations[0];
    // Check if it's a single-variable equation to solve vs an algebraic identity claim like "3x + 2y = 5xy"
    const parsedEq = parseEquation(eq);
    if (parsedEq.ok) {
      const pL = astToPolySafe(parsedEq.left);
      const pR = astToPolySafe(parsedEq.right);
      if (pL && pR) {
        const allVars = new Set([...pL.variables(), ...pR.variables()]);
        const isSolveIntent = /\b(selesaikan|tentukan|cari nilai|nilai [a-z]|berapa [a-z]|akar)\b/i.test(text);
        if (allVars.size === 1 && (isSolveIntent || pR.isConstant())) {
          const sol = solveLinearEquation(eq);
          if (sol.ok && sol.supported) {
            return {
              kind: "linear_equation",
              input: eq,
              groundTruth: sol,
              summaryForPrompt: `Persamaan: ${eq}. Penyelesaian terverifikasi secara deterministik: ${sol.variable} = ${sol.solution}.`
            };
          }
        } else {
          // Check equivalence of LHS and RHS (e.g. "apakah 3x + 2y = 5xy?")
          const equiv = areEquivalent(eq.split("=")[0], eq.split("=")[1]);
          if (equiv.ok && equiv.supported) {
            return {
              kind: "equivalence_check",
              input: eq,
              groundTruth: equiv,
              summaryForPrompt: `Klaim kesetaraan "${eq}": ${equiv.equivalent ? "BENAR (setara)" : "SALAH (tidak setara)"}. Bentuk sederhana kiri: ${equiv.canonical1}; bentuk sederhana kanan: ${equiv.canonical2}.`
            };
          }
        }
      }
    }
  }

  // If there is an algebraic or arithmetic expression to simplify/compute
  if (expressions.length > 0) {
    const expr = expressions[0];
    const simp = simplifyExpression(expr);
    if (simp.ok && simp.supported) {
      if (expressions.length >= 2 && /\b(cek|periksa|benar|setara|sama)\b/i.test(text)) {
        const eq = areEquivalent(expressions[0], expressions[1]);
        if (eq.ok && eq.supported) {
          return {
            kind: "step_comparison",
            input: `${expressions[0]} vs ${expressions[1]}`,
            groundTruth: eq,
            summaryForPrompt: `Perbandingan "${expressions[0]}" dan "${expressions[1]}": ${eq.equivalent ? "SETARA" : "TIDAK SETARA"}. Bentuk sederhana: ${eq.canonical1} vs ${eq.canonical2}.`
          };
        }
      }
      return {
        kind: "expression_simplification",
        input: expr,
        groundTruth: simp,
        summaryForPrompt: `Ekspresi: ${expr}. Hasil penyederhanaan terverifikasi: ${simp.simplified}${simp.isAlreadySimplified ? " (sudah paling sederhana)" : ""}.`
      };
    }
  }

  if (likeMatch && /\b(sejenis|gabung|digabung|menjadi|hasil)\b/i.test(text)) {
    const lt = checkLikeTerms(likeMatch[1], likeMatch[2]);
    if (lt.ok) {
      return {
        kind: "like_terms",
        input: `${likeMatch[1]}, ${likeMatch[2]}`,
        groundTruth: lt,
        summaryForPrompt: `Pemeriksaan suku: "${likeMatch[1]}" dan "${likeMatch[2]}" ${lt.likeTerms ? `SEJENIS (hasil penjumlahan: ${lt.sum})` : "TIDAK SEJENIS sehingga tidak dapat digabung koefisiennya"}.`
      };
    }
  }

  return null;
}

function astToPolySafe(ast) {
  try {
    return astToPoly(ast);
  } catch (_) {
    return null;
  }
}

function verifyAIResponseMath(userAnalysis, aiText) {
  if (!userAnalysis || typeof aiText !== "string") {
    return { checked: false, passed: true, contradictions: [] };
  }

  const contradictions = [];
  const cleanAi = aiText
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\$([^$]+)\$/g, "$1")
    .replace(/[−–—]/g, "-")
    .replace(/×/g, "*")
    .replace(/÷/g, "/");

  // 1. Check inline equations in AI text of form "exprA = exprB" that do NOT appear in negative-example context ("bukan", "salah", "tidak sama")
  const lines = cleanAi.split(/\r?\n/);
  for (const line of lines) {
    const isNegatedLine = /\b(salah|bukan|keliru|tidak sama|tidak boleh|tidak bisa|jangan|error)\b/i.test(line);
    if (isNegatedLine) continue;

    // Match explicit equality claims like "3x + 2x - 4 = 5x - 4" or "x = 5"
    const eqMatches = line.matchAll(/([0-9a-zA-Z+\-*/^().\s]{1,40})\s*=\s*([0-9a-zA-Z+\-*/^().\s]{1,40})/g);
    for (const m of eqMatches) {
      const lhs = m[1].replace(/^[a-zA-Z\s:]+(?=\d|[a-zA-Z]\b|\()/g, "").trim();
      const rhs = m[2].replace(/[.,;!?]+$/, "").trim();
      if (!lhs || !rhs) continue;
      if (/[a-z]{3,}/i.test(lhs) || /[a-z]{3,}/i.test(rhs)) continue;

      const pL = parseExpression(lhs);
      const pR = parseExpression(rhs);
      if (!pL.ok || !pR.ok) continue;

      if (userAnalysis.kind === "linear_equation" && userAnalysis.groundTruth.type === "linear_solution") {
        // Check if this is "x = <num>" final answer claim
        if (lhs === userAnalysis.groundTruth.variable && /^[-+]?\d+(?:\/\d+|\.\d+)?$/.test(rhs)) {
          const expectedNum = userAnalysis.groundTruth.numericSolution;
          const ev = evaluateNumeric(rhs);
          if (ev.ok && Math.abs(ev.value - expectedNum) > 1e-6) {
            contradictions.push({
              type: "wrong_equation_solution",
              claimed: `${lhs} = ${rhs}`,
              expected: `${userAnalysis.groundTruth.variable} = ${userAnalysis.groundTruth.solution}`
            });
          }
          continue;
        }
        // Check if lhs = rhs is an intermediate equation step; its solution must match
        const stepSol = solveLinearEquation(`${lhs} = ${rhs}`);
        if (stepSol.ok && stepSol.supported && stepSol.type === "linear_solution" && stepSol.variable === userAnalysis.groundTruth.variable) {
          if (Math.abs(stepSol.numericSolution - userAnalysis.groundTruth.numericSolution) > 1e-6) {
            contradictions.push({
              type: "wrong_equation_step",
              claimed: `${lhs} = ${rhs}`,
              expected: `${userAnalysis.groundTruth.variable} = ${userAnalysis.groundTruth.solution}`
            });
          }
        }
      } else {
        // Algebraic/arithmetic equality claim: both sides must be mathematically equivalent
        const equiv = areEquivalent(lhs, rhs);
        if (equiv.ok && equiv.supported && equiv.proven && !equiv.equivalent) {
          contradictions.push({
            type: "false_equality",
            claimed: `${lhs} = ${rhs}`,
            canonicalLeft: equiv.canonical1,
            canonicalRight: equiv.canonical2
          });
        }
      }
    }
  }

  return {
    checked: true,
    passed: contradictions.length === 0,
    contradictions
  };
}

module.exports = {
  Rat,
  Poly,
  normalizeMathInput,
  tokenize,
  parseExpression,
  parseEquation,
  evaluateNumeric,
  simplifyExpression,
  areEquivalent,
  solveLinearEquation,
  checkLikeTerms,
  verifySteps,
  extractMathCandidates,
  analyzeMathProblem,
  verifyAIResponseMath
};
