#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { checkExtractorSource, validateRuleMetadata } from "../packages/core/dist/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const packagesRoot = path.join(repoRoot, "packages");

const args = process.argv.slice(2);
const strictMain = args.includes("--strict-main");
const skipDatasets = args.includes("--skip-datasets");
const maxTrainIdx = args.indexOf("--max-train-examples");
const maxTrainExamples = maxTrainIdx !== -1 ? Number(args[maxTrainIdx + 1]) : 60;
const lockstepIdx = args.indexOf("--check-lockstep");
const lockstepBaseRef = lockstepIdx !== -1 ? args[lockstepIdx + 1] : null;

function discoverRuleDirs() {
  if (!fs.existsSync(packagesRoot)) return [];
  const results = [];
  for (const pkgEntry of fs.readdirSync(packagesRoot, { withFileTypes: true })) {
    if (!pkgEntry.isDirectory() || pkgEntry.name.startsWith(".")) continue;
    const rulesDir = path.join(packagesRoot, pkgEntry.name, "src", "rules");
    if (!fs.existsSync(rulesDir)) continue;
    for (const ruleEntry of fs.readdirSync(rulesDir, { withFileTypes: true })) {
      if (!ruleEntry.isDirectory() || ruleEntry.name.startsWith(".")) continue;
      results.push({
        expectedId: `${pkgEntry.name}/${ruleEntry.name}`,
        dir: path.join(rulesDir, ruleEntry.name),
      });
    }
  }
  return results.sort((a, b) => a.expectedId.localeCompare(b.expectedId));
}

function validateJsonl(filePath, label) {
  const errors = [];
  const raw = fs.readFileSync(filePath, "utf8");
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  lines.forEach((line, idx) => {
    try {
      const parsed = JSON.parse(line);
      if (typeof parsed.snippet !== "string" || parsed.snippet.trim().length === 0) {
        errors.push(`${label}:${idx + 1}: "snippet" must be a non-empty string`);
      }
      if (parsed.label !== 0 && parsed.label !== 1) {
        errors.push(`${label}:${idx + 1}: "label" must be 0 or 1`);
      }
    } catch (err) {
      errors.push(`${label}:${idx + 1}: invalid JSON (${err.message})`);
    }
  });
  return { count: lines.length, errors };
}

function gitShow(ref, relPath) {
  try {
    return execFileSync("git", ["show", `${ref}:${relPath}`], {
      cwd: repoRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return null;
  }
}

const ruleDirs = discoverRuleDirs();
if (ruleDirs.length === 0) {
  console.log("No rule folders found under packages/*/src/rules/ yet. Guardrails check passed (0 rules).");
  process.exit(0);
}

let totalErrors = 0;

for (const { expectedId, dir } of ruleDirs) {
  const errors = [];
  const relDir = path.relative(repoRoot, dir);

  const ruleJsonPath = path.join(dir, "rule.json");
  const extractorPath = path.join(dir, "extractor.ts");
  const specPath = path.join(dir, "extractor.spec.ts");
  const trainPath = path.join(dir, "train.jsonl");
  const evalPath = path.join(dir, "eval.jsonl");

  const requiredFiles = skipDatasets
    ? [ruleJsonPath, extractorPath, specPath]
    : [ruleJsonPath, extractorPath, specPath, trainPath, evalPath];

  for (const requiredFile of requiredFiles) {
    if (!fs.existsSync(requiredFile)) {
      errors.push(`Missing required file: ${path.basename(requiredFile)}`);
    }
  }

  let parsedRule = null;
  if (fs.existsSync(ruleJsonPath)) {
    try {
      parsedRule = JSON.parse(fs.readFileSync(ruleJsonPath, "utf8"));
      const validation = validateRuleMetadata(parsedRule, { requireAdapter: strictMain });
      if (!validation.ok) {
        errors.push(...validation.errors.map((e) => `rule.json: ${e}`));
      }
      if (parsedRule.id !== expectedId) {
        errors.push(`rule.json: "id" ("${parsedRule.id}") must match folder path "${expectedId}"`);
      }
    } catch (err) {
      errors.push(`rule.json: invalid JSON (${err.message})`);
    }
  }

  if (fs.existsSync(extractorPath)) {
    const src = fs.readFileSync(extractorPath, "utf8");
    const violations = checkExtractorSource(src, extractorPath);
    for (const v of violations) {
      errors.push(`extractor.ts:${v.line}:${v.column}: ${v.message}`);
    }
  }

  if (!skipDatasets && fs.existsSync(trainPath)) {
    const trainRes = validateJsonl(trainPath, "train.jsonl");
    errors.push(...trainRes.errors);
    if (trainRes.count > maxTrainExamples) {
      errors.push(`train.jsonl has ${trainRes.count} examples, exceeding max cap of ${maxTrainExamples}`);
    }
    if (trainRes.count < 30) {
      errors.push(`train.jsonl has ${trainRes.count} examples; expected at least 30 seed examples`);
    }
  }

  if (!skipDatasets && fs.existsSync(evalPath)) {
    const evalRes = validateJsonl(evalPath, "eval.jsonl");
    errors.push(...evalRes.errors);
    if (evalRes.count < 100) {
      errors.push(`eval.jsonl has ${evalRes.count} examples; expected at least 100 human-written test cases`);
    }
  }

  // Lockstep check on main PRs: modifying extractor.ts or promptTemplate requires a newly trained adapter.sha256
  if (lockstepBaseRef && parsedRule) {
    const prevRuleRaw = gitShow(lockstepBaseRef, `${relDir}/rule.json`);
    const prevExtractor = gitShow(lockstepBaseRef, `${relDir}/extractor.ts`);
    if (prevRuleRaw && prevExtractor !== null) {
      const prevRule = JSON.parse(prevRuleRaw);
      const currExtractor = fs.readFileSync(extractorPath, "utf8");
      const extractorChanged = currExtractor !== prevExtractor;
      const promptChanged = parsedRule.promptTemplate !== prevRule.promptTemplate;
      const adapterUnchanged = parsedRule.adapter?.sha256 === prevRule.adapter?.sha256;

      if ((extractorChanged || promptChanged) && adapterUnchanged) {
        errors.push(
          `Lockstep violation: extractor.ts or promptTemplate changed relative to ${lockstepBaseRef}, ` +
            `but adapter.sha256 was not updated. Retrain and verify the LoRA before promoting to main.`,
        );
      }
    }
  }

  if (errors.length > 0) {
    totalErrors += errors.length;
    console.error(`\n[FAIL] ${expectedId} (${relDir})`);
    for (const e of errors) {
      console.error(`  - ${e}`);
    }
  } else {
    console.log(`[OK]   ${expectedId}`);
  }
}

if (totalErrors > 0) {
  console.error(`\nRule guardrails failed with ${totalErrors} error(s).`);
  process.exit(1);
}

console.log(`\nAll ${ruleDirs.length} rule(s) passed guardrails.`);
