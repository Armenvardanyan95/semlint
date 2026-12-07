# Rubric: `ngrx/action-as-event`

Enforces **strict Good Action Hygiene**: every NgRx action must represent a unique **event** that happened in the application (past-tense or occurrence description), never an imperative **command** telling the store or an effect what to do.

## Label `0` (PASS — Event)
- Past-tense state transitions or API outcomes:
  - `[Users API] Users Loaded Success`
  - `[Auth API] Login Failed`
  - `[Billing API] Invoice Paid`
  - `[Orders Effect] Order Cancelled`
  - `[Orders] Order Marked Shipped`
- Standard NgRx API/effect outcome suffixes (`Success`, `Failure`, `Succeeded`, `Failed`), even with a leading base verb:
  - `[Products API] Load Products Success`
  - `[Products API] Load Products Failure`
  - `[Products API] Create Product Success`
  - `[Products API] Delete Product Failure`
- User interactions or lifecycle occurrences phrased as events:
  - `[Users Page] Opened`
  - `[Login Page] Submit Button Clicked`
  - `[Checkout Page] Form Submitted`
  - `[Search Bar] Query Changed`
  - `[Products Page] Category Selected`
  - `[App] Initialized`
- Ambiguous / noun-only or unclear domain terms default to **PASS** (`0`).

## Label `1` (FAIL — Imperative Command)
- Imperative verbs instructing the app/store/API to perform work, even when originating from a page/UI or ending in a past-participle state:
  - `[Users Page] Load Users`
  - `[Checkout Page] Submit Order`
  - `[Cart] Add Item`
  - `[Auth] Set Current User`
  - `[Orders] Mark Shipped`
  - `[Orders] Mark Paid`
  - `[Tasks] Mark Completed`
  - `[Flags] Set Enabled`
  - `[Orders] Update Order Status`
  - `[Profile] Fetch Profile`
  - `[Billing] Charge Customer`
  - `[Settings] Save Preferences`
  - `[Modal] Close Dialog`
  - `[Cache] Clear All`
