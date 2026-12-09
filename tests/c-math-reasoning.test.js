"use strict";

const { describe, it, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const {
  parseExpression,
  parseEquation,
  evaluateNumeric,
  simplifyExpression,
  areEquivalent,
  solveLinearEquation,
  checkLikeTerms,
  verifySteps,
  analyzeMathProblem,
  verifyAIResponseMath
} = require("../api/_lib/math-engine");
const { tanyaKakJihan, resetRateLimiter } = require("../api/_lib/chat-core");
const { makeMockFetch } = require("./test-helpers");

describe("C. Mathematical Reasoning Engine & Verifier (30 cases)", () => {
  beforeEach(() => {
    process.env.GEMINI_API_KEY = "AIzaTestDummyGeminiKey1234567890abcd";
    process.env.QUIZ_SECRET = "test-quiz-secret";
    resetRateLimiter();
  });

  it("MATH-1: parser rejects empty and unbalanced parentheses", () => {
    assert.equal(parseExpression("").ok, false);
    assert.equal(parseExpression("2(3x + 4").ok, false);
    assert.equal(parseExpression("()").ok, false);
    assert.equal(parseExpression("3x + * 2").ok, false);
  });

  it("MATH-2: parser rejects code injection attempts safely (no eval/Function)", () => {
    assert.equal(parseExpression("process.exit(1)").ok, false);
    assert.equal(parseExpression("alert(1)").ok, false);
    assert.equal(parseExpression("require('fs')").ok, false);
    assert.equal(parseExpression("3x; console.log(1)").ok, false);
  });

  it("MATH-3: handles negative signs, unicode minus, and multiplication symbols", () => {
    const s = simplifyExpression("−3(2x − 4)");
    assert.equal(s.ok, true);
    assert.equal(s.simplifiedAscii, "-6x + 12");
  });

  it("MATH-4: simplifies '3x + 2x - 4' deterministically to '5x - 4'", () => {
    const s = simplifyExpression("3x + 2x - 4");
    assert.equal(s.ok, true);
    assert.equal(s.simplifiedAscii, "5x - 4");
    assert.equal(s.isAlreadySimplified, false);
  });

  it("MATH-5: computes distributive '2(3x + 4)' deterministically to '6x + 8'", () => {
    const s = simplifyExpression("2(3x + 4)");
    assert.equal(s.ok, true);
    assert.equal(s.simplifiedAscii, "6x + 8");
  });

  it("MATH-6: detects '3x + 2y' and '5xy' are NOT equivalent (symbolic proof)", () => {
    const eq = areEquivalent("3x + 2y", "5xy");
    assert.equal(eq.ok, true);
    assert.equal(eq.proven, true);
    assert.equal(eq.equivalent, false);
  });

  it("MATH-7: solves linear equation '3x + 5 = 20' -> x = 5 and verifies by substitution", () => {
    const sol = solveLinearEquation("3x + 5 = 20");
    assert.equal(sol.ok, true);
    assert.equal(sol.proven, true);
    assert.equal(sol.variable, "x");
    assert.equal(sol.solution, "5");
    assert.equal(sol.verified, true);
  });

  it("MATH-8: solves linear equation with fractions '2x + 1 = 4' -> x = 3/2", () => {
    const sol = solveLinearEquation("2x + 1 = 4");
    assert.equal(sol.ok, true);
    assert.equal(sol.solution, "3/2");
    assert.equal(sol.verified, true);
  });

  it("MATH-9: solves equation with variables on both sides '5x - 3 = 2x + 9' -> x = 4", () => {
    const sol = solveLinearEquation("5x - 3 = 2x + 9");
    assert.equal(sol.ok, true);
    assert.equal(sol.solution, "4");
  });

  it("MATH-10: handles contradiction equation '2x + 1 = 2x + 5' cleanly", () => {
    const sol = solveLinearEquation("2x + 1 = 2x + 5");
    assert.equal(sol.ok, true);
    assert.equal(sol.type, "contradiction");
  });

  it("MATH-11: handles identity equation '2(x + 3) = 2x + 6' cleanly", () => {
    const sol = solveLinearEquation("2(x + 3) = 2x + 6");
    assert.equal(sol.ok, true);
    assert.equal(sol.type, "identity");
  });

  it("MATH-12: handles exponents and like terms '3x^2 + 2x - x^2 + 4x' -> '2x^2 + 6x'", () => {
    const s = simplifyExpression("3x^2 + 2x - x^2 + 4x");
    assert.equal(s.ok, true);
    assert.equal(s.simplifiedAscii, "2x^2 + 6x");
  });

  it("MATH-13: verifies commutative variable products '2ab + 3ba' -> '5ab'", () => {
    const s = simplifyExpression("2ab + 3ba");
    assert.equal(s.ok, true);
    assert.equal(s.simplifiedAscii, "5ab");
  });

  it("MATH-14: checks exact fractions '(1/2)x + (3/4)x' -> '(5/4)x'", () => {
    const s = simplifyExpression("(1/2)x + (3/4)x");
    assert.equal(s.ok, true);
    assert.equal(s.simplifiedAscii, "(5/4)x");
  });

  it("MATH-15: handles Indonesian decimal commas '1,5x + 2,5x' -> '4x'", () => {
    const s = simplifyExpression("1,5x + 2,5x");
    assert.equal(s.ok, true);
    assert.equal(s.simplifiedAscii, "4x");
  });

  it("MATH-16: handles coefficient 1 rule '6x - x' -> '5x'", () => {
    const s = simplifyExpression("6x - x");
    assert.equal(s.ok, true);
    assert.equal(s.simplifiedAscii, "5x");
  });

  it("MATH-17: catches common sign mistake '-3(2x - 4)' vs '-6x - 12'", () => {
    const eq = areEquivalent("-3(2x - 4)", "-6x - 12");
    assert.equal(eq.equivalent, false);
    assert.equal(eq.proven, true);
  });

  it("MATH-18: catches distributive partial-multiply mistake '2(3x + 4)' vs '6x + 4'", () => {
    const eq = areEquivalent("2(3x + 4)", "6x + 4");
    assert.equal(eq.equivalent, false);
  });

  it("MATH-19: evaluates numeric expression with power and parens '2*(3 + 4)^2 - 8' -> 90", () => {
    const ev = evaluateNumeric("2*(3 + 4)^2 - 8");
    assert.equal(ev.ok, true);
    assert.equal(ev.value, 90);
  });

  it("MATH-20: rejects division by zero gracefully", () => {
    const ev = evaluateNumeric("5 / (3 - 3)");
    assert.equal(ev.ok, false);
  });

  it("MATH-21: checkLikeTerms identifies '4y' and '-9y' as like terms with sum '-5y'", () => {
    const lt = checkLikeTerms("4y", "-9y");
    assert.equal(lt.ok, true);
    assert.equal(lt.likeTerms, true);
    assert.equal(lt.sum, "−5y");
  });

  it("MATH-22: checkLikeTerms identifies '3x' and '2y' as unlike terms", () => {
    const lt = checkLikeTerms("3x", "2y");
    assert.equal(lt.ok, true);
    assert.equal(lt.likeTerms, false);
  });

  it("MATH-23: verifies valid multi-step simplification chain and final simplified status", () => {
    const v = verifySteps([
      "5x - 3(2x - 4) + 7",
      "5x - 6x + 12 + 7",
      "-x + 19"
    ]);
    assert.equal(v.ok, true);
    assert.equal(v.valid, true);
    assert.equal(v.isFinalSimplified, true);
  });

  it("MATH-24: detects invalid step in multi-step simplification chain", () => {
    const v = verifySteps([
      "5x - 3(2x - 4) + 7",
      "5x - 6x - 12 + 7",
      "-x - 5"
    ]);
    assert.equal(v.ok, true);
    assert.equal(v.valid, false);
    assert.equal(v.failedAtStep, 1);
  });

  it("MATH-25: detects when final step is equivalent but NOT yet simplified", () => {
    const v = verifySteps([
      "2(3x + 4) + x",
      "6x + 8 + x"
    ]);
    assert.equal(v.ok, true);
    assert.equal(v.valid, true);
    assert.equal(v.isFinalSimplified, false);
  });

  it("MATH-26: verifies valid linear equation solving step chain", () => {
    const v = verifySteps([
      "3x + 5 = 20",
      "3x = 15",
      "x = 5"
    ]);
    assert.equal(v.ok, true);
    assert.equal(v.valid, true);
  });

  it("MATH-27: handles non-polynomial expressions gracefully without claiming symbolic proof", () => {
    const eq = areEquivalent("(x + 1) / x", "1 + 1 / x");
    assert.equal(eq.ok, true);
    assert.equal(eq.proven, false);
    assert.equal(eq.proofType, "numeric_sampling");
  });

  it("MATH-28: handles unsupported quadratic equations gracefully without crashing", () => {
    const sol = solveLinearEquation("x^2 - 5x + 6 = 0");
    assert.equal(sol.ok, true);
    assert.equal(sol.supported, false);
  });

  it("MATH-29: verifyAIResponseMath catches contradicting AI arithmetic claim", () => {
    const analysis = analyzeMathProblem("Hitung 2(3x + 4)");
    const check = verifyAIResponseMath(analysis, "Langkahnya: 2(3x + 4) = 6x + 4.");
    assert.equal(check.passed, false);
    assert.equal(check.contradictions.length, 1);
  });

  it("MATH-30: chat-core auto-corrects / blocks contradictory AI math output via regeneration", async () => {
    let attempt = 0;
    const { fetchImpl } = makeMockFetch(async () => {
      attempt++;
      if (attempt === 1) {
        return { content: "[TAHAP:2]\nJadi `2(3x + 4) = 6x + 4`." }; // wrong math!
      }
      return { content: "[TAHAP:2]\nKalikan 2 ke setiap suku: `2(3x + 4) = 6x + 8`." }; // corrected!
    });

    const res = await tanyaKakJihan({
      pesan: [{ role: "user", content: "Hitung 2(3x + 4)" }]
    }, { fetchImpl, skipRateLimit: true });

    assert.equal(res.status, 200);
    assert.equal(attempt, 2);
    assert.equal(res.data.meta.mathVerified, true);
    assert.ok(res.data.balasan.includes("6x + 8"));
    assert.ok(!res.data.balasan.includes("6x + 4"));
  });
});
