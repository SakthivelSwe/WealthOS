# WealthOS — Premium FinTech 2.0 Design System

**Specification Version**: 3.0.0  
**Design Philosophy**: Premium FinTech 2.0 — Structured, High-Contrast, Modern Personal Finance  
**Platforms**: Web (`wealthos-web/src/index.css`, `wealthos-web/src/components/shared/AppShell.tsx`) & Android Jetpack Compose (`app/src/main/kotlin/app/privatemoney/ui/theme/Theme.kt`)

---

## 1. Visual Direction & Aesthetic Philosophy

WealthOS adopts a disciplined **Premium FinTech 2.0** visual identity inspired by modern consumer fintech dashboards (clean card elevation, royal-violet focal actions, soft emerald/mint positive telemetry, clear visual hierarchy, and crisp numeric typography):

- **Three Cohesive Theme Modes**:
  - **Dark FinTech (Default)**: Deep navy-slate canvases (`#10131D`, `#171C29`, `#1E2535`, `#252D40`) with `#30394C` borders.
  - **Clean Light**: Cool alabaster/indigo-tinted surfaces (`#F6F7FC`, `#EEF0F8`, `#FFFFFF`) with `#E5E8F1` borders and `#20243A` text.
  - **Midnight OLED**: True black `#000000` canvas, `#07090E` secondary surface, `#0F131D` cards, and `#22293A` hairline borders.
- **Royal Violet Primary Focal Accent**: `#7957E8` (Dark/Midnight) / `#7557E8` (Light) for primary buttons, active sidebar items, net-worth cards, and navigation focus states, paired with Mint (`#38D9A9` / `#16B88A`), Blue (`#45B7E8` / `#398CEB`), Orange (`#FFB86B` / `#F5A34A`), and Rose Danger (`#F43F5E` / `#E11D48`).
- **Motion Discipline**: Eliminates distracting 3D wobble (`Tilt3DCard`) and 60fps JS canvas loops (`Canvas3DBackground`), replacing them with zero-CPU ambient CSS gradients, clean micro-transitions, and full `prefers-reduced-motion` support.

---

## 2. Core Semantic Design Tokens

### 2.1 Dark Theme Palette (`[data-theme="dark"]`)

```css
--bg-main: #10131D;
--bg-secondary: #171C29;
--bg-card: #1E2535;
--bg-elevated: #252D40;
--accent-primary: #7957E8;
--accent-secondary: #A78BFA;
--accent-mint: #38D9A9;
--accent-blue: #45B7E8;
--accent-orange: #FFB86B;
--accent-danger: #F43F5E;
--text-primary: #F8FAFC;
--text-secondary: #A1AABD;
--text-tertiary: #727D91;
--border-color: #30394C;
```

### 2.2 Light Theme Palette (`[data-theme="light"]`)

```css
--bg-main: #F6F7FC;
--bg-secondary: #EEF0F8;
--bg-card: #FFFFFF;
--bg-elevated: #FFFFFF;
--accent-primary: #7557E8;
--accent-secondary: #8B5CF6;
--accent-mint: #16B88A;
--accent-blue: #398CEB;
--accent-orange: #F5A34A;
--accent-danger: #E11D48;
--text-primary: #20243A;
--text-secondary: #5C637A;
--text-tertiary: #747B91;
--border-color: #E5E8F1;
```

### 2.3 Midnight OLED Palette (`[data-theme="midnight"]`)

```css
--bg-main: #000000;
--bg-secondary: #07090E;
--bg-card: #0F131D;
--bg-elevated: #171D2B;
--border-color: #22293A;
```

> Legacy `--neon-*`, `--glass-*`, and `--accent-forest` CSS custom properties remain mapped as aliases to the new tokens for seamless compatibility across all charts and feature sub-components.

---

## 3. Typography, Radii & Layout System

### 3.1 Font Families
- **Display & Hero Financials**: `Outfit` (`--font-outfit`), crisp tabular weight for hero net-worth balances and section headings.
- **UI Body & Metadata**: `Plus Jakarta Sans` (`--font-sans`), loaded via Google Fonts in `wealthos-web/index.html`.
- **Monospace & Ledger Codes**: `JetBrains Mono` (`--font-mono`), used for tabular numeric reconciliation, account masks, and Indian currency alignment (`.tabular-nums`).

### 3.2 Radii & Application Shell
- **Radii Scale**: `--radius-xs` (`6px`), `--radius-sm` (`10px`), `--radius-md` (`14px`), `--radius-lg` (`18px`), `--radius-xl` (`24px`), `--radius-pill` (`9999px`).
- **Desktop Shell (`AppShell.tsx`)**: Fixed `248px` left sidebar (`--sidebar-width`) with clear route active states + `68px` sticky topbar (`--topbar-height`) housing route titles, `Ctrl+K` command search, theme switcher (`Dark` / `Light` / `Midnight OLED`), privacy mask toggle, notification unread indicator, `+ Add Entry`, and user profile menu.
- **Mobile Navigation**: Dedicated 5-slot fixed bottom dock (`Overview`, `Ledger`, center `+` FAB, `Accounts`, `More` bottom sheet for `Insights`, `Plans`, `Notifications`, `Settings`, `Theme`, and `Privacy`).

---

## 4. Accessibility & Security UX

- **Dialog Accessibility**: Destructive confirmations (`LedgerPage.tsx`, `AccountsPage.tsx`) and vault passphrase flows (`SettingsPage.tsx`) use accessible custom dialogs (`role="dialog"`, `aria-modal="true"`) rather than `window.confirm()` / `window.prompt()`.
- **Non-Color Indicators**: Financial inflows/outflows, budget warnings, and error states pair color with explicit `+`/`-` signs, category glyphs, icons, and text labels.
- **Privacy Masking**: Respects `mask_amounts` on web (`SettingsPage` + topbar toggle) and `LocalPrivacyMask` on Android (`HomeScreen`, `PmosRoot`).

---

## 5. Cross-Platform Android Alignment (`Theme.kt`)

Android's `DarkScheme`, `MidnightScheme`, `LightScheme`, and `FinanceColors` (`DarkFinance`, `MidnightFinance`, `LightFinance`) mirror the exact Web hex values:
- `primary = Color(0xFF7957E8)` (Dark/Midnight) / `Color(0xFF7557E8)` (Light)
- `positive = Color(0xFF38D9A9)` (Dark/Midnight) / `Color(0xFF16B88A)` (Light)
- `info = Color(0xFF45B7E8)` (Dark/Midnight) / `Color(0xFF398CEB)` (Light)
- `warning = Color(0xFFFFB86B)` (Dark/Midnight) / `Color(0xFFF5A34A)` (Light)
- `negative = Color(0xFFF43F5E)` (Dark/Midnight) / `Color(0xFFE11D48)` (Light)
- Reusable surfaces (`GlassCard`, `LinearProgressModern`, `HeroWealthCard`, `ModernFloatingNav`) and Compose feature screens (`HomeScreen`, `LedgerScreen`, `AddTransactionScreen`, `AccountsScreen`, `InsightsScreen`, `PlansScreen`, `PlansForms`, `NotificationCenterSheet`) consume Material 3 `colorScheme` and `LocalFinanceColors.current` so Dark, Midnight OLED, Light, and System Default themes maintain contrast.
