# `angular/no-data-fetching-in-presentational-component`

Flags reusable presentational UI components that directly fetch backend data (`HttpClient`, `httpResource`, `fetch`, API/repository services) or couple to global state stores (`Store`, `*Facade`) instead of receiving data through inputs and emitting events via outputs.

| Property | Value |
| --- | --- |
| **Package** | `@semlintjs/angular` |
| **Rule Version** | `0.2.1` |
| **Languages** | `typescript` (`.ts`, `.tsx`, `.mts`, `.cts`) |
| **Default Threshold** | `0.85` (calibrated temperature `T = 0.8185`) |
| **Blind 120-Case Gate (CPU `Q8_0`)** | **100.0%** Precision / **100.0%** Recall (`F1 1.000`) |
| **Independent Blind Holdout** | **100.0%** Precision / **87.5%** Recall (`F1 0.933`) |

---

## Why This Rule Exists

Keeping presentational UI components (`*Card`, `*Row`, `*Badge`, `*Chip`, `*Avatar`, `*Table`, `*Banner`, etc.) decoupled from HTTP calls and global stores makes them reusable across features, trivial to test in isolation, and predictable in Storybook or design systems.

**Why AST-only linting isn't enough:** Folder conventions vary wildly across teams, and an AST rule cannot tell whether `InvoiceSummaryCardComponent` injecting `InvoiceApiService` is a leaked data fetch while `EditUserDialogComponent` injecting `UserApiService` is a legitimate feature entrypoint, or whether `ThemeService` / `TranslocoService` / `MatDialog` is UI infrastructure vs. a backend API client.

---

## Rule Details

### Incorrect (Flagged)

- **Presentational widget injecting `HttpClient`, API/data services, or `Store`:**

```ts
// shared/ui/price-badge/price-badge.component.ts
@Component({
  selector: 'ui-price-badge',
  template: `...`,
})
export class PriceBadgeComponent {
  readonly productId = input.required<string>();
  private readonly http = inject(HttpClient);

  readonly price = httpResource(() => `/api/prices/${this.productId()}`);
}
```

```ts
// orders/order-row/order-row.component.ts
@Component({
  selector: 'app-order-row',
  template: `...`,
})
export class OrderRowComponent {
  readonly order = input.required<Order>();
  readonly selected = output<string>();
  private readonly store = inject(Store);
  private readonly ordersApi = inject(OrdersApiService);
}
```

### Correct (Passes)

- **Smart pages, containers, views, dashboards, shells, and layouts** (even with route-param `input()` bindings):

```ts
// pages/orders/orders-page.component.ts
@Component({
  selector: 'app-orders-page',
  template: `...`,
})
export class OrdersPageComponent {
  readonly customerId = input.required<string>();
  private readonly ordersApi = inject(OrdersApiService);
  private readonly store = inject(Store);
}
```

- **Feature-action dialogs, modals, drawers, and forms** acting as feature entrypoints:

```ts
@Component({ selector: 'app-edit-user-dialog', template: `...` })
export class EditUserDialogComponent {
  private readonly dialogRef = inject(MatDialogRef);
  private readonly userApi = inject(UserApiService);
}
```

- **Presentational components injecting UI / cross-cutting infrastructure only** (Angular CDK/Material, `Router`, `ActivatedRoute`, `FormBuilder`, `ControlContainer`, `TranslateService`, `ThemeService`, `IconRegistry`, `LoggerService`, `AnalyticsService`, or parent UI host directives like `AccordionHost`):

```ts
@Component({ selector: 'ui-date-chip', template: `...` })
export class DateChipComponent {
  readonly value = input.required<Date>();
  private readonly translate = inject(TranslateService);
  private readonly theme = inject(ThemeService);
}
```

---

## How Extraction Works

For each `@Component` class, `extractor.ts` builds a compact structural summary from the AST (without sending the full file body):

```text
Folder: shared/ui/price-badge
Class: PriceBadgeComponent
Selector: ui-price-badge
Inputs: productId, currency
Outputs: clicked
Injected: HttpClient, PricingApiService
DataCalls: httpResource
```

- Supports both modern signal APIs (`input()`, `input.required()`, `model()`, `output()`, `outputFromObservable()`, `inject()`) and classic decorators (`@Input()`, `@Output()`, constructor DI, `@Inject()`).
- **Deterministic fast-skip:** Components with zero direct data/store calls (`httpResource`, `rxResource`, `resource`, `fetch`, `http.*`, `store.dispatch/select`) and zero non-platform DI (or only Angular platform primitives like `ElementRef`, `Renderer2`, `ChangeDetectorRef`, `DestroyRef`, `DOCUMENT`, `PLATFORM_ID`, `NgZone`) are skipped immediately without running inference.

---

## Usage & Suppression

Run only this rule:

```bash
npx semlint src/ --rule angular/no-data-fetching-in-presentational-component
```

Suppress an intentional case inline:

```ts
// semlint-disable-next-line angular/no-data-fetching-in-presentational-component -- self-contained widget
@Component({ selector: 'ui-live-ticker', template: `...` })
export class LiveTickerComponent {
  private readonly marketApi = inject(MarketApiService);
}
```

---

## Source & References

- [Rules Index](../README.md)
- [rule.json](../../../packages/angular/src/rules/no-data-fetching-in-presentational-component/rule.json) · [extractor.ts](../../../packages/angular/src/rules/no-data-fetching-in-presentational-component/extractor.ts) · [RUBRIC.md](../../../packages/angular/src/rules/no-data-fetching-in-presentational-component/RUBRIC.md)
