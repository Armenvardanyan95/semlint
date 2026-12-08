# `angular/no-state-propagation-in-effect`

Flags Angular Signals `effect()` callbacks used to derive or propagate reactive state instead of using `computed()`, `linkedSignal()`, or `resource()`.

| Property | Value |
| --- | --- |
| **Package** | `@semlintjs/angular` |
| **Rule Version** | `0.2.0` |
| **Languages** | `typescript` (`.ts`, `.tsx`, `.mts`, `.cts`) |
| **Default Threshold** | `0.85` (calibrated temperature `T = 1.0373`) |
| **Blind 120-Case Gate (CPU `Q8_0`)** | **98.2%** Precision / **98.2%** Recall (`F1 0.982`) |
| **Independent Blind Holdout** | **100.0%** Precision / **100.0%** Recall (`34/34`) |

---

## Why This Rule Exists

The official [Angular Signals guide](https://angular.dev/guide/signals#when-not-to-use-effects) recommends avoiding `effect()` for propagating state changes because it creates hard-to-trace reactive cascades, extra change detection cycles, and potential `ExpressionChangedAfterItHasBeenChecked` or infinite-loop bugs.

**Why AST-only linting isn't enough:** A syntax rule cannot reliably distinguish `.set()` on a Signal from `.set()` on a `Map`, `URLSearchParams`, `Headers`, cache, or third-party chart/editor widget (`this.chart.setOption(...)`, `this.responseCache.set(...)`) without heavy type-checker hacks and false positives.

---

## Rule Details

### Incorrect (Flagged)

- **Synchronous derived state** written into a signal (use `computed()`):

```ts
effect(() => {
  this.totalPrice.set(this.subtotal() + this.tax());
});

effect(() => {
  this.activeItems.set(this.items().filter((item) => item.active));
});
```

- **Linked resets or dependent defaults** (use `linkedSignal()`):

```ts
effect(() => {
  const options = this.shippingOptions();
  this.selectedOption.set(options[0] ?? null);
});

effect(() => {
  this.country();
  this.city.set('');
});
```

- **Async fetching into loading/data/error signals** (use `resource()` or `rxResource()`):

```ts
effect(() => {
  const id = this.userId();
  this.loading.set(true);
  this.http.get<User>(`/api/users/${id}`).subscribe((user) => {
    this.user.set(user);
    this.loading.set(false);
  });
});
```

- **Mirroring derived signal formulas onto plain class fields:**

```ts
effect(() => {
  this.canSubmit = this.email().includes('@') && this.acceptedTerms();
});
```

### Correct (Passes)

Real non-reactive side effects belong in `effect()`:

- **Browser, storage & DOM APIs:**

```ts
effect(() => {
  localStorage.setItem('theme', this.theme());
  document.documentElement.setAttribute('data-theme', this.theme());
});
```

- **Non-signal `.set(...)` calls (`Map`, cache, `Headers`, `URLSearchParams`, `FormData`):**

```ts
effect(() => {
  this.responseCache.set(this.requestKey(), this.payload());
});
```

- **Third-party widgets, charts, maps, canvas & editors:**

```ts
effect(() => {
  this.chart.setOption({ series: [{ data: this.points() }] });
});
```

- **Logging, analytics, toasts, WebSockets & `store.dispatch`:**

```ts
effect(() => {
  this.analytics.track('filter_changed', { category: this.category() });
});
```

- **External listeners / observers with `onCleanup` and Reactive Forms interop (`patchValue` / `setValue`):**

```ts
effect(() => {
  this.form.patchValue({ currency: this.selectedCurrency() }, { emitEvent: false });
});
```

---

## How Extraction Works

- Inspects `effect(fn)` (and `core.effect(fn)` / `ngCore.effect(fn)`) calls in TypeScript files.
- Deterministically skips empty callback bodies without running inference.
- Normalizes indentation and caps very long callbacks at 800 characters before scoring.

---

## Usage & Suppression

Run only this rule:

```bash
npx semlint src/ --rule angular/no-state-propagation-in-effect
```

Suppress an intentional case inline:

```ts
// semlint-disable-next-line angular/no-state-propagation-in-effect -- legacy third-party state bridge
effect(() => {
  this.legacyBridge.set(this.value());
});
```

---

## Source & References

- [Rules Index](../README.md)
- [rule.json](../../../packages/angular/src/rules/no-state-propagation-in-effect/rule.json) · [extractor.ts](../../../packages/angular/src/rules/no-state-propagation-in-effect/extractor.ts) · [RUBRIC.md](../../../packages/angular/src/rules/no-state-propagation-in-effect/RUBRIC.md)
