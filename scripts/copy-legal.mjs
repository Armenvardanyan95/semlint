#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const pkgDir = process.cwd();
const clean = process.argv.includes("--clean");
const files = ["LICENSE", "NOTICE", "GEMMA_TERMS.md"];

if (pkgDir === repoRoot) {
  process.exit(0);
}

for (const name of files) {
  const dest = path.join(pkgDir, name);
  if (clean) {
    fs.rmSync(dest, { force: true });
  } else {
    fs.copyFileSync(path.join(repoRoot, name), dest);
  }
}
