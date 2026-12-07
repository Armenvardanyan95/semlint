import { describe, expect, it } from "vitest";
import { parse } from "@typescript-eslint/parser";
import { checkExtractorSource } from "@semlintjs/core";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { noDataFetchingInPresentationalComponentExtractor } from "./extractor.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function extractFrom(code: string, filePath = "src/app/shared/ui/price-badge/price-badge.component.ts") {
  const ast = parse(code, {
    loc: true,
    range: true,
    sourceType: "module",
    ecmaVersion: "latest",
  });
  return noDataFetchingInPresentationalComponentExtractor.extract({
    filePath,
    language: "typescript",
    source: code,
    ast,
  });
}

describe("angular/no-data-fetching-in-presentational-component extractor", () => {
  it("extracts modern inject(), signal input/output, and httpResource calls", () => {
    const code = `
      import { Component, inject, input, output } from '@angular/core';
      import { HttpClient, httpResource } from '@angular/common/http';

      @Component({
        selector: 'ui-price-badge',
        template: '<span>{{ price.value() }}</span>',
      })
      export class PriceBadgeComponent {
        private readonly http = inject(HttpClient);
        private readonly pricingApi = inject(PricingApiService);
        readonly productId = input.required<string>();
        readonly currency = input('USD');
        readonly selected = output<string>();
        readonly price = httpResource(() => '/api/prices/' + this.productId());
      }
    `;

    const snippets = extractFrom(code);
    expect(snippets).toHaveLength(1);
    expect(snippets[0]!.snippet).toBe(
      [
        "Folder: shared/ui/price-badge",
        "Class: PriceBadgeComponent",
        "Selector: ui-price-badge",
        "Inputs: productId, currency",
        "Outputs: selected",
        "Injected: HttpClient, PricingApiService",
        "DataCalls: httpResource",
      ].join("\n"),
    );
  });

  it("extracts legacy constructor DI, @Input/@Output, and store.dispatch", () => {
    const code = `
      @Component({ selector: 'app-order-row', template: '' })
      export class OrderRowComponent {
        @Input() order!: Order;
        @Output() archived = new EventEmitter<string>();
        constructor(
          private readonly store: Store<AppState>,
          private readonly ordersApi: OrdersApiService,
        ) {}
        archive() {
          this.store.dispatch(archiveOrder({ id: this.order.id }));
          this.ordersApi.delete(this.order.id);
        }
      }
    `;

    const snippets = extractFrom(code, "src/app/features/orders/components/order-row.component.ts");
    expect(snippets).toHaveLength(1);
    expect(snippets[0]!.snippet).toContain("Folder: features/orders/components");
    expect(snippets[0]!.snippet).toContain("Class: OrderRowComponent");
    expect(snippets[0]!.snippet).toContain("Inputs: order");
    expect(snippets[0]!.snippet).toContain("Outputs: archived");
    expect(snippets[0]!.snippet).toContain("Injected: Store, OrdersApiService");
    expect(snippets[0]!.snippet).toContain("DataCalls: store.dispatch, ordersApi.delete");
  });

  it("fast-skips pure components with zero DI or only Angular platform primitives", () => {
    const code = `
      @Component({ selector: 'ui-avatar', template: '<img />' })
      export class AvatarComponent {
        readonly name = input.required<string>();
        private readonly el = inject(ElementRef);
        private readonly destroyRef = inject(DestroyRef);
      }

      @Component({ selector: 'ui-divider', template: '<hr />' })
      export class DividerComponent {}
    `;

    expect(extractFrom(code)).toEqual([]);
  });

  it("passes AST purity guardrails", () => {
    const source = fs.readFileSync(path.join(__dirname, "extractor.ts"), "utf8");
    expect(checkExtractorSource(source, "extractor.ts")).toEqual([]);
  });
});
