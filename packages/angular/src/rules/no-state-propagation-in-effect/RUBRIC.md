# Rubric: `angular/no-state-propagation-in-effect`

Enforces the official Angular Signals guideline (`angular.dev/guide/signals`):
**"Avoid using `effect()` to propagate state changes—use `computed()`, `linkedSignal()`, or `resource()` instead. Reserve `effect()` for non-reactive side effects."**

## Label `0` (PASS — Legitimate Side Effects in `effect()`)
- Browser & DOM APIs: `localStorage.setItem`, `sessionStorage.setItem`, `document.title = ...`, `document.documentElement.setAttribute`, `window.history.replaceState`, `renderer.setStyle`, `scrollIntoView`, `navigator.clipboard.writeText`
- Logging, debugging, telemetry, notifications: `console.log`, `this.logger.debug`, `this.analytics.track`, `this.toast.show`, `performance.mark`
- Third-party non-reactive libraries / hardware / canvas / charts / maps / editors: `this.chart.setOption(...)`, `this.map.setCenter(...)`, `this.editor.setValue(...)`, `ctx.fillRect(...)`
- Non-signal `.set(...)` calls: `Map.set(...)`, `this.cache.set(...)`, `URLSearchParams.set(...)`, `Headers.set(...)`, `FormData.set(...)`
- External connections & cleanup: `onCleanup(...)` for timers/intervals/`ResizeObserver`/`AbortController`/event listeners, `this.socket.send(...)`, `this.store.dispatch(...)`
- Angular Reactive Forms interop (`this.form.patchValue(...)`, `this.control.setValue(...)`) defaults to **PASS** (`0`).

## Label `1` (FAIL — State Propagation / Derived State Anti-Pattern)
- Synchronous derived state written to a signal (`.set(...)` / `.update(...)`) → should be `computed()`:
  - `effect(() => { this.fullName.set(this.first() + ' ' + this.last()); })`
  - `effect(() => { this.filtered.set(this.items().filter(i => i.active)); })`
- Resetting or syncing a linked signal when another signal changes → should be `linkedSignal()`:
  - `effect(() => { const opts = this.options(); this.selected.set(opts[0] ?? null); })`
  - `effect(() => { this.country(); this.city.set(''); })`
- Async HTTP/fetch inside `effect()` writing loading/data/error back into signals → should be `resource()` / `rxResource()`:
  - `effect(() => { const id = this.userId(); this.loading.set(true); this.http.get('/api/' + id).subscribe(u => { this.user.set(u); this.loading.set(false); }); })`
- Mirroring derived signal formulas onto plain class state properties (`this.isValid = this.email().includes('@') && this.agree()`).
