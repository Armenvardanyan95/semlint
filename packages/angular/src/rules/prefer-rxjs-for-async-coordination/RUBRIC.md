# Rubric: `angular/prefer-rxjs-for-async-coordination`

## Intent

Signals excel at synchronous reactive state, while RxJS excels at asynchronous event streams, timing, cancellation, polling, retries, and backpressure. This rule catches code that manually re-invents RxJS async stream operators inside `effect()`, `resource({ loader / stream })`, or imperative class methods instead of using RxJS (`debounceTime`, `throttleTime`, `switchMap`, `concatMap`, `interval`, `retry`, `bufferTime`, `toObservable`/`toSignal`, or `rxResource`).

## Classification Criteria

### FAIL (`1`) — Hand-Rolled Async Stream Coordination
Flag when the snippet manually re-implements RxJS async coordination:
1. **Manual `debounceTime`:** `clearTimeout` + `setTimeout` delaying API/search/filter/save work (in `effect()`, hacked into `resource()` `loader`, or in a class method).
2. **Manual `throttleTime`:** `Date.now() - this.lastSent < ms` or cooldown timer rate-limiting API/telemetry/network calls.
3. **Manual `switchMap` (race-condition cancellation):**
   - `let cancelled = false` / `isStale` + `if (!cancelled)` guard around async fetch/promise
   - `const reqId = ++this.latestReq` + `if (reqId !== this.latestReq) return`
   - `this.abortCtrl?.abort(); this.abortCtrl = new AbortController()` in `effect()` or methods
   - `this.activeSub?.unsubscribe(); this.activeSub = this.api...subscribe(...)`
4. **Manual polling (`interval` + `switchMap`):** `setInterval(async () => ...)` or recursive `setTimeout` polling an endpoint (in `effect()`, `resource({ stream })`, or methods).
5. **Manual `retry` / exponential backoff:** `for (let attempt = 0; ...)` + `setTimeout` sleep, or recursive reconnect/retry `setTimeout(..., delay * 2)`.
6. **Manual `bufferTime` batching:** pushing events into a buffer array + `setTimeout` flush to an API.
7. **Manual `concatMap` sequential queue:** `this.chain = this.chain.then(() => this.api.save(...))` or `pendingQueue.push` + `isDraining` loop for async API calls.

### PASS (`0`) — Legitimate Non-RxJS Async / Timing Code
Pass when the snippet is NOT hand-rolling async stream operators:
1. **Clean `resource({ loader })` & `resource({ stream })`:** forwarding Angular's `abortSignal` to `fetch()`/`firstValueFrom()`, or wrapping a plain `WebSocket`/`EventSource` stream with no manual backoff/polling.
2. **One-shot UI feedback / focus / animation timers:** 2s "Copied!" badge reset, hover tooltip delay, delayed spinner/progress bar start, `setTimeout(() => el.focus(), 0)`.
3. **Gesture / pointer / animation timestamp checks:** `Date.now() - this.lastTap < 300` (double-tap detection), swipe velocity, or `requestAnimationFrame` / FPS measurements.
4. **Normal teardown / DOM observers / simple listeners:** `ResizeObserver`, `MutationObserver`, `IntersectionObserver`, `window.addEventListener` with `onCleanup`, or cleanup-only `ngOnDestroy`.
5. **Simple double-click loading lock or single-request timeout:** `if (this.isSaving()) return;` guard, or a single `AbortController` timeout (`setTimeout(() => ctrl.abort(), 10000)`) on one standalone request with no cross-call cancellation.
6. **Plain `effect()` without hand-rolled coordination:** e.g. simple `effect(() => this.api.get().subscribe(...))` with no debounce/cancel/retry/poll (left to `angular/no-state-propagation-in-effect`).
