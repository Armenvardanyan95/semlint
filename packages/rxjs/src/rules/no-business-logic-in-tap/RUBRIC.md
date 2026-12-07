# Rubric: `rxjs/no-business-logic-in-tap`

Flags `tap()` callbacks that hide **business logic, domain branching, payload mutation, or domain workflow orchestration** inside what should be a transparent side-effect operator.

## Label `0` (PASS — Allowed Side Effects)
- Logging, debugging, metrics, and analytics telemetry (`console.log`, `this.logger.info`, `this.analytics.track`, `performance.mark`)
- UI state flags and Angular change detection (`this.isLoading = false`, `this.loading.set(false)`, `this.cdr.markForCheck()`)
- Navigation and user notifications (`this.router.navigate(...)`, `this.toast.success(...)`, `this.snackBar.open(...)`)
- NgRx store dispatch (`this.store.dispatch(...)`)
- Simple caching / storage mirroring (`this.cache.set(id, data)`, `localStorage.setItem(...)`)
- Ambiguous single-line helper calls where domain logic is not clear default to **PASS** (`0`).

## Label `1` (FAIL — Business Logic / Domain Mutation)
- Mutating streamed domain objects or computing business fields (`order.discount = ...`, `user.roles = computeRoles(user)`, `items.forEach(i => i.price *= 1.1)`)
- Branching business rules and conditional domain workflows (`if (order.total > 100) { this.billing.applyPromo(order); }`, `if (!user.verified) { this.accounts.suspend(user.id); }`)
- Financial, inventory, permission, pricing, or persistence mutations inside `tap()` (`this.ledger.debit(...)`, `this.inventory.reserve(...)`, `this.orders.recalculate(...)`)
