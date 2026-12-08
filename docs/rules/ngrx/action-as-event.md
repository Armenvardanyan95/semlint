# `ngrx/action-as-event`

Flags NgRx `createAction` and `createActionGroup` definitions phrased as imperative commands (e.g. `[Orders Page] Load Orders`) instead of past-tense events (e.g. `[Orders Page] Opened` or `[Orders API] Orders Loaded Success`).

| Property | Value |
| --- | --- |
| **Package** | `@semlintjs/ngrx` |
| **Rule Version** | `0.3.0` |
| **Languages** | `typescript` (`.ts`, `.tsx`, `.mts`, `.cts`) |
| **Default Threshold** | `0.85` (calibrated temperature `T = 0.7386`) |
| **Blind 120-Case Gate (CPU `Q8_0`)** | **98.2%** Precision / **100.0%** Recall (`F1 0.991`) |
| **Independent Blind Holdout** | **100.0%** Precision / **100.0%** Recall (`38/38`) |

---

## Why This Rule Exists

NgRx **Good Action Hygiene** recommends modeling every action as a unique **event** that happened in the application rather than a reusable imperative **command** telling the store or an effect what to do. Event-based actions decouple producers from consumers, keep Redux DevTools traces readable, and make multiple reducers/effects reacting to the same event natural.

**Why AST-only linting isn't enough:** Determining whether an arbitrary English action string is an imperative verb phrase (`[Orders] Mark Shipped`, `[Flags] Set Enabled`, `[Billing] Charge Customer`) versus a past-tense event (`[Orders] Order Marked Shipped`, `[Billing API] Invoice Paid`) or a valid NgRx API outcome (`[Products API] Load Products Success`) requires natural-language grammar understanding, not a static prefix denylist.

---

## Rule Details

### Incorrect (Flagged)

- **Imperative commands in `createAction`:**

```ts
export const loadOrders = createAction('[Orders Page] Load Orders');
export const addItem = createAction('[Cart] Add Item', props<{ item: CartItem }>());
export const markShipped = createAction('[Orders] Mark Shipped', props<{ id: string }>());
export const setEnabled = createAction('[Flags] Set Enabled', props<{ enabled: boolean }>());
export const clearCache = createAction('[Cache] Clear All');
```

- **Imperative commands in `createActionGroup`:**

```ts
export const CheckoutActions = createActionGroup({
  source: 'Checkout Page',
  events: {
    'Submit Order': props<{ orderId: string }>(),
    chargeCustomer: props<{ amount: number }>(),
  },
});
```

### Correct (Passes)

- **Past-tense state transitions, user interactions, and lifecycle events:**

```ts
export const ordersPageOpened = createAction('[Orders Page] Opened');
export const queryChanged = createAction('[Search Bar] Query Changed', props<{ query: string }>());
export const orderMarkedShipped = createAction('[Orders] Order Marked Shipped', props<{ id: string }>());
export const invoicePaid = createAction('[Billing API] Invoice Paid', props<{ id: string }>());
```

- **Standard NgRx API/effect outcome suffixes** (`Success`, `Failure`, `Succeeded`, `Failed`) — even when phrased with a leading base verb:

```ts
export const ProductsApiActions = createActionGroup({
  source: 'Products API',
  events: {
    'Load Products Success': props<{ products: Product[] }>(),
    'Load Products Failure': props<{ error: string }>(),
    'Delete Product Success': props<{ id: string }>(),
  },
});
```

- **Ambiguous or noun-only action descriptions** default to **PASS** to avoid false positives.

---

## How Extraction Works

- Extracts static string and template-literal action types from `createAction('[Source] Event', ...)`.
- Extracts every static property key from `createActionGroup({ source, events: { ... } })`, splitting `camelCase`, `PascalCase`, `snake_case`, and `kebab-case` keys into readable Title Case (`loadOrdersSuccess` → `[Orders API] Load Orders Success`).
- Preserves exact source `loc` on the action type literal or event key so warnings and inline ignores point to the exact line.

---

## Usage & Suppression

Run only this rule:

```bash
npx semlint src/ --rule ngrx/action-as-event
```

Suppress an intentional case inline:

```ts
// semlint-disable-next-line ngrx/action-as-event -- legacy cross-module command
export const resetState = createAction('[Legacy] Reset State');
```

---

## Source & References

- [Rules Index](../README.md)
- [rule.json](../../../packages/ngrx/src/rules/action-as-event/rule.json) · [extractor.ts](../../../packages/ngrx/src/rules/action-as-event/extractor.ts) · [RUBRIC.md](../../../packages/ngrx/src/rules/action-as-event/RUBRIC.md)
