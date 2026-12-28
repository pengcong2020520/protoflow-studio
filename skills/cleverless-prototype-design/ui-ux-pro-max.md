# ui-ux-pro-max

<!-- nextlevelbuilder/ui-ux-pro-max-skill@336a501bafa5d34c3d91f39b45d35636d410252b · MIT · UI-UX-LICENSE.txt -->

## 设计系统

- `visual-hierarchy` - Establish hierarchy via size, spacing, contrast — not color alone
- `whitespace-balance` - Use whitespace intentionally to group related items and separate sections; avoid visual clutter (Apple HIG)
- `font-pairing` - Match heading/body font personalities
- `color-semantic` - Define semantic color tokens (primary, secondary, error, surface, on-surface) not raw hex in components (Material color system)
- `effects-match-style` - Shadows, blur, radius aligned with chosen style (glass / flat / clay etc.)

## 触达与可读性

- `color-contrast` - Minimum 4.5:1 ratio for normal text (large text 3:1); Material Design
- `color-not-decorative-only` - Functional color (error red, success green) must include icon/text; avoid color-only meaning (HIG, MD)
- `weight-hierarchy` - Use font-weight to reinforce hierarchy: Bold headings (600–700), Regular body (400), Medium labels (500) (MD)
- `number-tabular` - Use tabular/monospaced figures for data columns, prices, and timers to prevent layout shift
- `line-height` - Use 1.5-1.75 for body text
- `touch-target-size` - Min 44×44pt (Apple) / 48×48dp (Material); extend hit area beyond visual bounds if needed
- `touch-spacing` - Minimum 8px/8dp gap between touch targets (Apple HIG, MD)
- `hover-vs-tap` - Use click/tap for primary interactions; don't rely on hover alone

- Section spacing hierarchy — Define clear vertical rhythm tiers (e.g., 16/24/32/48) by hierarchy
- Vector-Only Assets — Use SVG or platform vector icons that scale cleanly and support theming.
- Stroke Consistency — Use a consistent stroke width within the same visual layer (e.g., 1.5px or 2px).
- Icon Alignment — Align icons to text baseline and maintain consistent padding.
- Icon Contrast — Meaningful icons and control boundaries need at least 3:1 against adjacent colors; decorative icons must not carry information.
- Scroll and fixed element coexistence — Add bottom/top content insets so lists are not hidden behind fixed bars

## 状态与导航

- `state-preservation` - Navigating back must restore previous scroll position, filter state, and input (HIG, MD)
- `error-feedback` - Clear error messages near problem
- `success-feedback` - Confirm completed actions with brief visual feedback (checkmark, toast, color flash) (MD)
- `progressive-disclosure` - Reveal complex options progressively; don't overwhelm users upfront (Apple HIG)
