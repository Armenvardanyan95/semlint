# `angular/prefer-rxjs-for-async-coordination`

Flags code that manually re-implements RxJS async stream operators (debounce, throttle, `switchMap` cancellation/race guards, polling, retry/backoff loops, `bufferTime` batching, or `concatMap` promise queues) inside `effect()`, `resource()`, or class methods where RxJS (`toObservable`/`toSignal`, `rxResource`) should be used instead.

| Property | Value |
| --- | --- |
| **Package** | `@semlintjs/angular` |
| **Rule Version** | `0.1.0` |
| **Languages** | `typescript` (`.ts`, `.tsx`, `.mts`, `.cts`) |
| **Default Threshold** | `0.85` (calibrated temperature `T = 0.6532`) |
| **Blind 120-Case Gate (CPU `Q8_0`)** | **100.0%** Precision / **92.7%** Recall (`F0.5 0.985`) |
| **Independent Blind Holdout** | **100.0%** Precision / **95.0%** Recall (`F1 0.974`) |

---

## Why This Rule Exists

Signals excel at synchronous reactive state, while RxJS excels at asynchronous event streams, timing, cancellation, polling, retries, and backpressure. When teams drop RxJS completely, subtle race conditions creep back in as hand-rolled `setTimeout` debouncers, `let cancelled = false` flags, `requestId++` counters, manual `AbortController` juggling, and `setInterval` pollers.

**Why AST-only linting isn't enough:** `setTimeout`, `Date.now()`, and `AbortController` all have completely legitimate non-RxJS uses (a 2-second `"Copied!"` badge reset, double-tap gesture timing, focus scheduling, DOM observer teardown, or clean `resource({ loader })` forwarding Angular's `abortSignal`). Distinguishing real UI timers from hand-rolled async stream coordination requires semantic understanding.

---

## Rule Details

### Incorrect (Flagged)

- **Manual `debounceTime` (`clearTimeout` + `setTimeout` before API/save work):**

```ts
effect((onCleanup) => {
  const query = this.searchQuery();
  const timer = setTimeout(() => {
    this.searchApi.find(query).subscribe((res) => this.results.set(res));
  }, 300);
  onCleanup(() => clearTimeout(timer));
});
```

- **Manual `switchMap` cancellation / race-condition guards** (`let cancelled = false`, `requestId++`, `abortCtrl?.abort()`, or `activeSub?.unsubscribe(); activeSub = ...subscribe()`):

```ts
effect((onCleanup) => {
  const id = this.selectedId();
  let cancelled = false;
  fetch(`/api/items/${id}`)
    .then((r) => r.json())
    .then((data) => {
      if (!cancelled) this.item.set(data);
    });
  onCleanup(() => {
    cancelled = true;
  });
});
```

- **Manual `throttleTime`** (`Date.now() - this.lastSent < ms` rate-limiting API/telemetry calls).
- **Manual polling** (`setInterval(async () => ...)` or recursive `setTimeout` polling an endpoint).
- **Manual `retry` / exponential backoff loops** (`for` + `try/catch` + `setTimeout` sleep, or recursive backoff).
- **Manual `bufferTime` batching** (pushing events into a buffer array + `setTimeout` flush to an API).
- **Manual `concatMap` sequential promise queue** (`this.chain = this.chain.then(() => this.api.save(...))` or `pendingQueue` + `isDraining` loop).

### Correct (Passes)

- **Clean `resource({ loader })` / `resource({ stream })`** forwarding Angular's `abortSignal` or wrapping a plain `WebSocket` / `EventSource`:

```ts
readonly user = resource({
  request: () => this.userId(),
  loader: ({ request: id, abortSignal }) =>
    fetch(`/api/users/${id}`, { signal: abortSignal }).then((r) => r.json()),
});
```

- **One-shot UI feedback, tooltip, or focus timers:**

```ts
copyLink(url: string): void {
  navigator.clipboard.writeText(url);
  this.copied.set(true);
  setTimeout(() => this.copied.set(false), 2000);
}
```

- **Gesture / animation timestamp checks** (`Date.now() - this.lastTap < 300`, `requestAnimationFrame` FPS measurement).
- **DOM observers and event listeners with `onCleanup`** (`ResizeObserver`, `IntersectionObserver`, `window.addEventListener`).
- **Simple double-click loading lock or single-request timeout** (`if (this.isSaving()) return;`, or a standalone 10s request timeout without cross-call cancellation).
- **Plain `effect()` without hand-rolled coordination** (handled separately by [`angular/no-state-propagation-in-effect`](./no-state-propagation-in-effect.md)).

---

## How Extraction Works

Extracts candidate code blocks (normalized and capped at 1,000 characters) from:
1. `effect()` calls that have an `onCleanup` parameter or async/timing cues (`setTimeout`, `setInterval`, `fetch`, `subscribe`, `AbortController`, `Date.now`, `await`, etc.).
2. `resource({ ... })` calls.
3. Class methods and arrow-function class fields containing manual async-coordination triggers (timers, `AbortController`, `unsubscribe` + `subscribe`, `Date.now`/`performance.now` comparisons, retry/queue loops, chained `.then` reassignment, or cancellation flags paired with async work).

- **Deterministic fast-skip:** Ordinary synchronous methods, `effect()` calls without async/cleanup cues, and cleanup-only `ngOnDestroy` methods are skipped without invoking inference.

---

## Usage & Suppression

Run only this rule:

```bash
npx semlint src/ --rule angular/prefer-rxjs-for-async-coordination
```

Suppress an intentional case inline:

```ts
// semlint-disable-next-line angular/prefer-rxjs-for-async-coordination -- custom hardware backoff protocol
async sendFrameWithRetry(frame: Uint8Array): Promise<void> {
  // ...
}
```

---

## Source & References

- [Rules Index](../README.md)
- [rule.json](../../../packages/angular/src/rules/prefer-rxjs-for-async-coordination/rule.json) · [extractor.ts](../../../packages/angular/src/rules/prefer-rxjs-for-async-coordination/extractor.ts) · [RUBRIC.md](../../../packages/angular/src/rules/prefer-rxjs-for-async-coordination/RUBRIC.md)
