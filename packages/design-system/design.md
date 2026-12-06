# Design system

Adopts the **slopdotcash "Blackout"** visual system: warm obsidian surfaces, warm parchment ink, flat border-defined elevation, and a single signal-orange accent. Color carries meaning; position, border contrast, and weight carry hierarchy.

- **Surfaces.** `background` is the warm obsidian canvas (`#0f0e0c` in dark, warm parchment `#f3efe6` in light), `card` and `popover` are warm charcoal panels (`#1a1814` dark), `surface-raised` / `secondary` / `accent` are elevated warm fills (`#24211c` dark), `muted` is a quiet recessed fill (`#181713` dark), and `surface-well` (`#0d0c09` dark) recesses code, logs, and terminal output.
- **Text.** `foreground` (`#f3efe6` dark, `#0f0e0c` light) by default, `muted-foreground` (`#a39d90` dark) for secondary copy, and `faint` (`#77716a` dark) for placeholders and disabled chrome. Every `x-foreground` is the text color on `x` (signal-orange `primary` takes dark obsidian `primary-foreground` in dark mode—never white), and each checked pair meets WCAG AA in both themes.
- **Edges.** `border` is a warm hairline divider, `border-strong` frames interactive controls, and `input` is the control edge standing at least 3:1 off `background` and `card` in both themes (WCAG 1.4.11). Focus outlines use `3px` width and `3px` offset in `ring`.
- **Meaning.** `primary` (`#ff5a19` dark, burnt orange in light) with `primary-hover` and `primary-pressed` is the one accent: main actions, active indicators, links, and the focus `ring`. `destructive`, `ok`, `warn`, and `info` (each paired with an `x-foreground`) are states, never decoration.
- **Typography.** `Bricolage Grotesque Variable` for `font-sans` and `font-display` (bold uppercase display headings with tight negative tracking, clean UI body), and `JetBrains Mono` for `font-mono` (commands, logs, identifiers, and tabular metrics).
- **Shape & elevation.** Flat, border-defined surfaces with four radii matching slopdotcash: `rounded-sm` (`6px`, buttons/inputs/badges), `rounded-md` (`8px`, tables/compact cards/segmented controls), `rounded-lg` (`12px`, panels/command boxes/cards), and `rounded-xl` (`16px`, dialogs). Avoid drop shadows on cards and buttons; reserve `shadow-dropdown` for floating menus and popovers (`shadow-sm`, `shadow-md`, and `shadow-lg` remain available for legacy elevation).
- **Motion.** `fast` (`160ms`) with `ease-standard` (`cubic-bezier(0.4, 0, 0.2, 1)`) for hover and press, `base` (`200ms`) for standard transitions, and `slow` (`300ms`) for entering and leaving.
- **Dark & light.** Blackout dark is the primary aesthetic; `.dark` or `.light` on an ancestor overrides the system preference, and the warm-parchment `.light` companion preserves full WCAG AA contrast across all tokens.

Name a value by its token (`bg-primary`, `var(--primary)`), never by its value. Where a literal color
is unavoidable, such as a chart series or third-party markup, say why on the line above:
`// eslint-disable-next-line design-system/no-literal-colors -- chart series`.

## Changing it

`tokens.json` is the source; the CSS in `generated/` and the table below are built from it. Nothing reads
this prose into tokens. To change the design, describe it, and have the change written as a list in a file:

```json
[{ "path": "color.light.primary", "value": "oklch(0.45 0.2 277)", "reason": "deeper accent" }]
```

- `pnpm exec spec tokens apply changes.json` refuses an unknown path, an invalid value or a
  pair below AA, and prints each token before and after.
- The same with `--write` updates `tokens.json`, the CSS and the table.
- `pnpm --filter @repo/design-system build` regenerates; `pnpm --filter @repo/design-system check` fails on invalid tokens, low contrast or a stale table.

<!-- tokens:start -->
| Color | Light | Dark |
| --- | --- | --- |
| `background` | oklch(0.9528 0.0127 86.8) | oklch(0.1641 0.0044 84.6) |
| `foreground` | oklch(0.1641 0.0044 84.6) | oklch(0.9528 0.0127 86.8) |
| `card` | oklch(0.9236 0.0161 82.8) | oklch(0.2098 0.0083 84.6) |
| `card-foreground` | oklch(0.1641 0.0044 84.6) | oklch(0.9528 0.0127 86.8) |
| `popover` | oklch(0.9765 0.0098 87.5) | oklch(0.2098 0.0083 84.6) |
| `popover-foreground` | oklch(0.1641 0.0044 84.6) | oklch(0.9528 0.0127 86.8) |
| `primary` | oklch(0.5183 0.1712 37.6) | oklch(0.6821 0.2115 38.4) |
| `primary-foreground` | oklch(0.985 0.005 86.8) | oklch(0.1641 0.0044 84.6) |
| `primary-hover` | oklch(0.4624 0.1526 37.6) | oklch(0.7263 0.1767 42) |
| `primary-pressed` | oklch(0.4076 0.1336 37.9) | oklch(0.5999 0.1905 37.9) |
| `secondary` | oklch(0.892 0.017 83.5) | oklch(0.2493 0.0102 80.6) |
| `secondary-foreground` | oklch(0.1641 0.0044 84.6) | oklch(0.9528 0.0127 86.8) |
| `muted` | oklch(0.902 0.016 84.2) | oklch(0.2042 0.0079 95.4) |
| `muted-foreground` | oklch(0.445 0.015 80) | oklch(0.6973 0.0198 86.2) |
| `accent` | oklch(0.892 0.017 83.5) | oklch(0.2493 0.0102 80.6) |
| `accent-foreground` | oklch(0.1641 0.0044 84.6) | oklch(0.9528 0.0127 86.8) |
| `destructive` | oklch(0.5054 0.1851 24.9) | oklch(0.7116 0.1812 22.8) |
| `destructive-foreground` | oklch(0.985 0.005 86.8) | oklch(0.1641 0.0044 84.6) |
| `border` | oklch(0.845 0.019 83.1) | oklch(0.2742 0.01 80.6) |
| `border-strong` | oklch(0.74 0.021 83) | oklch(0.3648 0.0109 84.6) |
| `input` | oklch(0.56 0.017 82) | oklch(0.515 0.014 82) |
| `ring` | oklch(0.5183 0.1712 37.6) | oklch(0.6821 0.2115 38.4) |
| `ok` | oklch(0.4651 0.113 153.5) | oklch(0.793 0.1803 154) |
| `ok-foreground` | oklch(0.985 0.005 86.8) | oklch(0.1641 0.0044 84.6) |
| `warn` | oklch(0.486 0.1075 66.8) | oklch(0.8131 0.165 75) |
| `warn-foreground` | oklch(0.985 0.005 86.8) | oklch(0.1641 0.0044 84.6) |
| `info` | oklch(0.4599 0.1293 251.9) | oklch(0.8235 0.0902 253.4) |
| `info-foreground` | oklch(0.985 0.005 86.8) | oklch(0.1641 0.0044 84.6) |
| `surface-raised` | oklch(0.9765 0.0098 87.5) | oklch(0.2493 0.0102 80.6) |
| `surface-well` | oklch(0.885 0.018 83) | oklch(0.1543 0.0065 91.9) |
| `faint` | oklch(0.56 0.015 76) | oklch(0.5519 0.013 71.8) |

| Token | Value |
| --- | --- |
| `radius` | 12px |
| `rounded.sm` | 6px |
| `rounded.md` | 8px |
| `rounded.lg` | 12px |
| `rounded.xl` | 16px |
| `font.sans` | "Bricolage Grotesque Variable", ui-sans-serif, system-ui, sans-serif |
| `font.display` | "Bricolage Grotesque Variable", ui-sans-serif, system-ui, sans-serif |
| `font.mono` | "JetBrains Mono", ui-monospace, "SFMono-Regular", Menlo, monospace |
| `shadow.sm` | 0 1px 2px oklch(0 0 0 / 0.08) |
| `shadow.md` | 0 4px 12px oklch(0 0 0 / 0.12) |
| `shadow.lg` | 0 12px 32px oklch(0 0 0 / 0.18) |
| `shadow.dropdown` | 0 24px 60px rgba(0, 0, 0, 0.55) |
| `focus.width` | 3px |
| `focus.offset` | 3px |
| `breakpoint.sm` | 40rem |
| `breakpoint.md` | 48rem |
| `breakpoint.lg` | 64rem |
| `breakpoint.xl` | 80rem |
| `safe.top` | max(env(safe-area-inset-top, 0px), var(--native-inset-top, 0px)) |
| `safe.bottom` | max(env(safe-area-inset-bottom, 0px), var(--native-inset-bottom, 0px)) |
| `safe.left` | max(env(safe-area-inset-left, 0px), var(--native-inset-left, 0px)) |
| `safe.right` | max(env(safe-area-inset-right, 0px), var(--native-inset-right, 0px)) |
| `duration.fast` | 160ms |
| `duration.base` | 200ms |
| `duration.slow` | 300ms |
| `ease.standard` | cubic-bezier(0.4, 0, 0.2, 1) |
<!-- tokens:end -->
