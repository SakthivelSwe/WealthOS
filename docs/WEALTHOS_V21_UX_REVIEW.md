# WealthOS V2.1 — Web & Android UI/UX & Accessibility Review

---

## 1. Web UI/UX & Accessibility Upgrades (`wealthos-web`)

- **Keyboard & Dialog Semantics:** Added `role="dialog"`, `aria-modal="true"`, descriptive `aria-label` attributes, close button labels, and `Escape` key dismissal across:
  - `AccountsPage.tsx` (`AccountModal`), `LedgerPage.tsx` (`TxnModal`), `PlansPage.tsx` (`CategoryBudgetModal`), `SettingsPage.tsx` (Export Vault, Decrypt Import, and Ingestion Preview modals), `NightlyCheckInModal.tsx`, `SubscriptionsPage.tsx`, `NetWorthPage.tsx`, and `AppShell.tsx` (`MobileMoreSheet`).
- **Form Labels & Error Announcements:** Bound `<label htmlFor>` to `<input id>` on `LoginPage.tsx` and all new V2.1 modals/forms; marked validation/sync banners with `role="alert"`. Converted `CommandPalette` clickable items (`App.tsx`) and mobile brand header (`AppShell.tsx`) into native `<button type="button">` elements; added `aria-label` on `BehaviouralGuardrailsCard.tsx` delete buttons.
- **Responsive V2.1 Navigation:** Added `/cash-flow`, `/reconciliation`, `/subscriptions`, and `/net-worth` cleanly to Desktop `AppShell` sidebar, Mobile drawer sheet, and `Ctrl+K` `CommandPalette` without altering existing routes or adding third-party UI libraries.

## 2. Android Jetpack Compose Upgrades (`:app`)

- **Overflow & Typography Safety:** Added `TextOverflow.Ellipsis` to `MoneyText` (`Components.kt`) and new list/dashboard cards so large INR/USD/KWD values or long descriptions never clip unexpectedly across font scales.
- **Loading & Error States:** Added `LoadState.Loading` spinner and `LoadState.Error` retry card to `LedgerScreen.kt` (alongside existing empty state).
- **Form Validation:** Replaced silent invalid-number fallback (`getOrDefault(0L)`) in `AccountsScreen.kt:AddAccountScreen` with inline `isError` + `supportingText` feedback.
- **Native V2.1 Jetpack Compose Screens (`ui/v21/V21Screens.kt`):**
  - `CashFlowRoute`: Conservative/Expected/Optimistic scenario chips, 30d/90d/180d/365d horizon filters, uncertain/planned-event toggles, low-balance risk banner, and non-available-cash disclosure.
  - `ReconciliationRoute`: Account selector, CSV/TSV paste input, RRN/date/amount matching breakdown, closing variance readout, and checkbox confirmation before creating missing entries.
  - `SubscriptionsRoute`: Normalized monthly/annual cost summary, archive/pause/delete controls, next due & renewal date inputs, cancellation notes.
  - `NetWorthRoute`: Currency-segregated asset/liability cards and dated manual asset valuations without double-counting linked accounts.
- **Settings Discoverability (`PmosRoot.kt`):** Added V2.1 tool rows and **Notification Preferences** (`Daily Money Check-in`, `Quiet Hours`, `Mask Lock-Screen Amounts`) directly inside `MoreHubScreen`.
