import { describe, expect, it } from "vitest";
import { parse } from "@typescript-eslint/parser";
import { checkExtractorSource } from "@semlintjs/core";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { preferRxjsForAsyncCoordinationExtractor } from "./extractor.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function extractFrom(code: string) {
  const ast = parse(code, {
    loc: true,
    range: true,
    sourceType: "module",
    ecmaVersion: "latest",
  });
  return preferRxjsForAsyncCoordinationExtractor.extract({
    filePath: "src/app/search.ts",
    language: "typescript",
    source: code,
    ast,
  });
}

describe("angular/prefer-rxjs-for-async-coordination extractor", () => {
  it("extracts async/timer effect(), resource({}), and debounced/cancelled methods while skipping sync code", () => {
    const code = `
      export class SearchComponent {
        // Extracted: resource({})
        results = resource({
          params: () => this.query(),
          loader: async ({ params, abortSignal }) => {
            return fetch('/api/search?q=' + params, { signal: abortSignal }).then(r => r.json());
          },
        });

        constructor() {
          // Skipped: plain sync effect
          effect(() => {
            localStorage.setItem('q', this.query());
          });

          // Extracted: async/timer effect
          effect((onCleanup) => {
            const q = this.query();
            const id = setTimeout(() => this.api.search(q).subscribe(), 300);
            onCleanup(() => clearTimeout(id));
          });
        }

        // Extracted: manual unsubscribe+subscribe switchMap in method
        onFilter(q: string) {
          this.activeSub?.unsubscribe();
          this.activeSub = this.api.search(q).subscribe(r => this.items.set(r));
        }

        // Extracted: reqId++ race guard in async method
        async loadDetails(id: string) {
          const reqId = ++this.latestReq;
          const data = await this.api.fetchById(id);
          if (reqId === this.latestReq) this.details.set(data);
        }

        // Skipped: pure ngOnDestroy teardown
        ngOnDestroy() {
          this.activeSub?.unsubscribe();
          clearTimeout(this.debounceTimer);
        }

        // Skipped: ordinary synchronous helper
        formatLabel(name: string) {
          return name.trim().toUpperCase();
        }
      }
    `;

    const snippets = extractFrom(code);
    expect(snippets).toHaveLength(4);
    expect(snippets[0]!.snippet).toContain("resource({");
    expect(snippets[1]!.snippet).toContain("effect((onCleanup) =>");
    expect(snippets[2]!.snippet).toContain("onFilter(q: string)");
    expect(snippets[3]!.snippet).toContain("async loadDetails(id: string)");
  });

  it("extracts arrow-function class fields with throttle/timer triggers", () => {
    const code = `
      export class FeedComponent {
        onScroll = (y: number) => {
          if (Date.now() - this.lastSent < 250) return;
          this.lastSent = Date.now();
          this.api.trackScroll(y);
        };
      }
    `;

    const snippets = extractFrom(code);
    expect(snippets).toHaveLength(1);
    expect(snippets[0]!.snippet).toContain("Date.now() - this.lastSent < 250");
  });

  it("skips plain timestamp stamps and ordinary for-of await loops while keeping retry/queue loops", () => {
    const code = `
      export class SyncService {
        // Skipped: plain timestamp stamp
        createDraft(title: string) {
          return { title, createdAt: Date.now() };
        }

        // Skipped: ordinary sequential for-of await without retry/catch
        async saveAll(items: string[]) {
          for (const item of items) {
            await this.store.save(item);
          }
        }

        // Skipped: one-shot lazy promise singleton init
        getDb() {
          if (!this.dbPromise) {
            this.dbPromise = this.openDb().catch((err) => {
              this.dbPromise = null;
              throw err;
            });
          }
          return this.dbPromise;
        }

        // Extracted: manual retry loop
        async loadWithRetry(url: string) {
          for (let attempt = 0; attempt < 3; attempt++) {
            try {
              return await fetch(url);
            } catch {}
          }
          throw new Error('failed');
        }

        // Extracted: manual while drain queue
        async drainQueue() {
          while (this.queue.length > 0) {
            const next = this.queue.shift()!;
            await this.api.send(next);
          }
        }
      }
    `;

    const snippets = extractFrom(code);
    expect(snippets).toHaveLength(2);
    expect(snippets[0]!.snippet).toContain("async loadWithRetry");
    expect(snippets[1]!.snippet).toContain("async drainQueue");
  });

  it("passes AST purity guardrails", () => {
    const source = fs.readFileSync(path.join(__dirname, "extractor.ts"), "utf8");
    expect(checkExtractorSource(source, "extractor.ts")).toEqual([]);
  });
});
