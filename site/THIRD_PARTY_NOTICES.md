# Third-party notices

## assistant-ui/tool-ui

`src/components/StatsDisplay.tsx` and the option rows in `src/components/OptionPicker.tsx`
(with their `.stats` and `.picker-option` styles in `src/style.css`) are adapted from
[assistant-ui/tool-ui](https://github.com/assistant-ui/tool-ui) at commit
`49a870286facdbf28160cd647f0d337ebdc9b275`:

- `apps/www/components/tool-ui/stats-display/stats-display.tsx` (card layout, hairline dividers, staggered entry)
- `apps/www/components/tool-ui/option-list/option-list.tsx` (selection indicator, row highlight, label/meta layout)
- `apps/www/app/components/home/home-background.tsx` (a fixed-position, non-interactive, `aria-hidden`
  decorative backdrop that fades in once; reimplemented as the `body::before`/`body::after` layers and
  `page-bg-in` keyframes in `src/style.css`)

Only these layout and interaction patterns were reimplemented for this site's React and CSS tokens.
The backdrop's glow, dot-grid and fade-out masks are original CSS. The general idea of layered
radial gradients, dot grids and masks was also informed by browsing the
[ui-layouts/ui-tools](https://github.com/ui-layouts/ui-tools) background tooling, which has no reuse
licence, so none of its code or assets were copied.
The upstream repository is archived (read-only) and is not installed as a dependency, so this site
does not receive upstream updates or fixes for the adapted code.

```text
MIT License

Copyright (c) 2025 AgentbaseAI Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Runtime libraries

The searchable pickers use `cmdk`, `@radix-ui/react-popover` and `@radix-ui/react-select`
(all MIT licensed), installed from npm and listed in `package.json`.

## Daily encouragement sayings

The famous sayings in `src/quotes.ts` are short excerpts from works and translations first
published before 1929 (Legge, Arnold, Higginson, Gummere and the authors' own English texts).
They are in the public domain in the United States. Each one names its author, work and passage,
and links to the Project Gutenberg or Wikisource text it was checked against. No modern
copyrighted quotations or translations are included.
