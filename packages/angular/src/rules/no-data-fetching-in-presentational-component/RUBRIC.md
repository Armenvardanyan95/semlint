# Rubric: `angular/no-data-fetching-in-presentational-component`

## Intent

Enforce Smart vs. Presentational (Container vs. UI) separation in Angular components. Reusable presentational UI components should receive data via inputs (`input()`, `model()`, `@Input()`) and emit intent via outputs (`output()`, `@Output()`), rather than directly fetching backend data (`HttpClient`, `httpResource`, `fetch`, API/repository services) or coupling to global application state (`Store`, SignalStores).

## Extracted Representation

For each `@Component` class that injects at least one non-platform token or executes a direct data/store call (`httpResource`, `rxResource`, `resource`, `fetch`, `http.*`, `store.dispatch/select`), the extractor emits a normalized summary:

```text
Folder: shared/ui/price-badge
Class: PriceBadgeComponent
Selector: ui-price-badge
Inputs: productId, currency
Outputs: clicked
Injected: HttpClient, PricingApiService
DataCalls: httpResource
```

Pure presentational components with zero DI (or only Angular platform primitives such as `ElementRef`, `Renderer2`, `DestroyRef`, `ChangeDetectorRef`, `DOCUMENT`, `PLATFORM_ID`) and no direct data calls are skipped deterministically.

## Classification Criteria

### FAIL (`1`) — Presentational Component Doing Data Fetching or Global Store Coupling
Flag when the component is clearly a reusable presentational / display / input UI component (e.g., `*Card`, `*Row`, `*Item`, `*Badge`, `*Chip`, `*Pill`, `*Tile`, `*Avatar`, `*Button`, `*Header`, `*Footer`, `*List`, `*Table`, `*Chart`, `*Gauge`, `*Preview`, `*Picker`, `*Summary`, `*Banner`, generic `ConfirmDialog`), **AND** it:
- Injects `HttpClient`, `Apollo`, GraphQL clients, domain API/data/repository services (`*ApiService`, `*Api`, `*Repository`, `*Client`, `*DataService`, domain `*Service` used for data fetching), or global state stores (`Store`, `*Store`, `*Facade`), **OR**
- Calls `httpResource()`, `rxResource()`, `resource()`, or `fetch()` directly.

Folder hints (`ui/`, `shared/ui/`, `components/`, `presentational/`) reinforce presentational intent, **but** clearly presentational widgets inside `pages/` or flat folders still **FAIL** when they fetch data directly.

### PASS (`0`) — Smart Containers, Feature Dialogs/Forms, and UI-Only DI
Pass when ANY of the following holds:
1. **Smart page / container / view / screen / shell / layout / dashboard** (`*Page`, `*Container`, `*View`, `*Screen`, `*Dashboard`, `*Shell`, `*Layout`, `*Workspace`, `AppComponent`, or components in `pages/` / `containers/` / `views/` / `routes/` with smart names), including routed pages with route-param inputs (`id = input.required<string>()`).
2. **Feature-action dialogs, modals, drawers, or forms** (`EditUserDialogComponent`, `CreateInvoiceModalComponent`, `FilterDrawerComponent`, `CheckoutFormComponent`, `LoginComponent`) that act as feature entrypoints.
3. **Presentational components injecting UI / cross-cutting infrastructure only:**
   - Angular / CDK / Material UI (`MatDialog`, `MatDialogRef`, `MatSnackBar`, `Overlay`, `BreakpointObserver`, `FocusMonitor`, `LiveAnnouncer`, `Clipboard`, `DomSanitizer`, `FormBuilder`, `ControlContainer`, `NgControl`, `ActivatedRoute`, `Router`)
   - Formatting / i18n / theming / telemetry (`DatePipe`, `CurrencyPipe`, `TranslateService`, `TranslocoService`, `ThemeService`, `IconRegistry`, `LoggerService`, `AnalyticsService`)
   - Parent headless/UI directive or component references (`AccordionHost`, `TabsContext`, `BrnDialogRef`, `DropdownHost`).
