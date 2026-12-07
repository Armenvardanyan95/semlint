import { describe, expect, it } from "vitest";
import {
  BASE_MODEL_CONFIG,
  computeCalibratedFailProb,
  formatGemma3Prompt,
  formatGemma3PromptWithBos,
  validateRuleMetadata,
} from "./index.js";

const validStagingRule = {
  id: "ngrx/action-as-event",
  version: "0.1.0",
  languages: ["typescript"],
  description: "Flags NgRx actions phrased as imperative commands instead of past-tense events.",
  message: "NgRx action should describe a past-tense event rather than an imperative command.",
  promptTemplate:
    "Classify whether this NgRx action is an imperative command instead of a past-tense event. Reply 0 for PASS or 1 for FAIL.",
  defaultThreshold: 0.85,
  temperature: 1.0,
  baseModel: {
    id: BASE_MODEL_CONFIG.id,
    sha256: BASE_MODEL_CONFIG.sha256,
  },
  adapter: {
    url: null,
    sha256: null,
  },
};

describe("validateRuleMetadata", () => {
  it("accepts a valid staging rule with null adapter", () => {
    const res = validateRuleMetadata(validStagingRule);
    expect(res.ok).toBe(true);
    expect(res.errors).toEqual([]);
  });

  it("rejects null adapter when requireAdapter=true (main branch)", () => {
    const res = validateRuleMetadata(validStagingRule, { requireAdapter: true });
    expect(res.ok).toBe(false);
    expect(res.errors.length).toBeGreaterThanOrEqual(2);
  });

  it("accepts populated https URL and 64-hex SHA256 when requireAdapter=true", () => {
    const res = validateRuleMetadata(
      {
        ...validStagingRule,
        adapter: {
          url: "https://github.com/org/semlint/releases/download/v0.1.0/ngrx-action-as-event.f16.gguf",
          sha256: "a".repeat(64),
        },
      },
      { requireAdapter: true },
    );
    expect(res.ok).toBe(true);
  });

  it("rejects mismatched base model sha256", () => {
    const res = validateRuleMetadata({
      ...validStagingRule,
      baseModel: { id: BASE_MODEL_CONFIG.id, sha256: "0".repeat(64) },
    });
    expect(res.ok).toBe(false);
  });
});

describe("prompt formatting & calibration", () => {
  it("formats Gemma 3 chat template with and without BOS", () => {
    const p = formatGemma3Prompt("Check this.", "[Cart] Add Item");
    expect(p.startsWith("<start_of_turn>user\n")).toBe(true);
    expect(p.endsWith("<end_of_turn>\n<start_of_turn>model\n")).toBe(true);
    expect(formatGemma3PromptWithBos("Check this.", "[Cart] Add Item")).toBe(`<bos>${p}`);
  });

  it("applies temperature scaling to logit delta", () => {
    expect(computeCalibratedFailProb(0, 1.0)).toBeCloseTo(0.5, 6);
    expect(computeCalibratedFailProb(4, 2.0)).toBeCloseTo(computeCalibratedFailProb(2, 1.0), 6);
  });
});
