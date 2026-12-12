# Execution Microstructure Handbook

An HTML tutorial on the market microstructure research, metrics and optimization methods used to reduce slippage in equity and derivatives execution algorithms. It is written for senior software engineers in algorithmic trading.

Each chapter contains:

- prose and derivations, with math typeset by KaTeX
- interactive charts simulated in the browser
- Python sketches
- engineering notes and pitfalls

## Reading it

Open [`dist/microstructure-tutorial.html`](dist/microstructure-tutorial.html) in a browser. It is a single self-contained file. The math, its fonts and all charts are embedded. Only the text fonts come from Google Fonts, and the page falls back to system fonts offline.

GitHub shows the raw HTML instead of rendering it. To read it online, enable GitHub Pages for the `main` branch and open `/dist/microstructure-tutorial.html` on the Pages site.

## Contents

| # | Chapter |
|---|---|
| 0 | Orientation: slippage, the execution stack, the cost/risk trade-off |
| 1 | Measuring slippage: benchmarks and implementation shortfall |
| 2 | The limit order book |
| 3 | Price formation and information (Roll, Glosten–Milgrom, Kyle) |
| 4 | Liquidity and cost metrics (spreads, markouts, Kyle's λ) |
| 5 | Market impact I: the square-root law |
| 6 | Market impact II: transient impact and propagators |
| 7 | Optimal execution: Almgren–Chriss and beyond |
| 8 | Schedules in practice: VWAP, TWAP, POV, Close |
| 9 | Short-horizon signals from the book (imbalance, micro-price, OFI, Hawkes) |
| 10 | Order placement: limit vs. market |
| 11 | Smart order routing and venue analysis |
| 12 | Derivatives: futures and options |
| 13 | TCA and research methodology |
| 14 | Simulation and learning |
| 15 | Engineering playbook |
| A–B | Notation; further reading and references |

## Building

Requirements: Node.js 18 or later. It was built and tested with Node 24.

```sh
npm install      # KaTeX, highlight.js and jsdom (build-time only)
npm run build    # writes dist/microstructure-tutorial.html and dist/artifact.html
npm run check    # build, then the headless smoke test
```

To work on one chapter at a time, pass its number. This writes `dist/preview-07.html` and tests only that chapter:

```sh
node build/check.mjs --only 07
node build/check.mjs --only 04,05,06   # several chapters
```

Partial builds report links to chapters outside the build as warnings. In a full build they are errors.

### What the build does

`build/build.mjs` performs these steps:

1. Assembles `src/front.html`, `src/chapters/NN-*.html` and `src/back.html` into the page template.
2. Pre-renders every `\( … \)` and `\[ … \]` expression with KaTeX. The KaTeX fonts are inlined, so the page needs no math JavaScript at runtime.
3. Highlights `<pre><code class="language-…">` blocks with highlight.js.
4. Generates the table of contents from chapter sections and `h3` headings.
5. Merges the bibliography from `src/refs.html` and `src/refs-extra/*.html`.

The build fails on any of the following:

- a KaTeX parse error, reported with file and line
- an unbalanced math delimiter
- an unknown citation key
- a duplicate id
- a broken internal link
- a script that targets a missing element

`build/check.mjs` loads the built page in jsdom and runs every script. It fails if:

- any chart does not render, or a script throws an error
- any control, driven through its states, produces `NaN` or `Infinity` in a chart. Sliders go to min and max, and every select option, toggle and button is used.

### Outputs

| File | Use |
|---|---|
| `dist/microstructure-tutorial.html` | Standalone page (committed) |
| `dist/artifact.html` | The same content without the `<html>/<head>/<body>` skeleton, for hosts that supply their own (ignored) |
| `dist/preview-*.html` | Partial builds from `--only` (ignored) |

## Project layout

```
PLAN.md                    research summary, chapter plan, conventions, authoring contract
build/build.mjs            build pipeline
build/check.mjs            headless smoke test
src/template.html          page shell
src/styles.css             design tokens (light and dark) and components
src/charts.js              MS: small theme-aware SVG chart library with interactive controls
src/front.html             cover and Chapter 0
src/chapters/NN-*.html     one <section class="chapter"> per chapter
src/back.html              appendices
src/refs.html              bibliography
src/refs-extra/chNN.html   per-chapter bibliography additions
```

## Editing and adding content

The authoring contract is in [`PLAN.md` §6](PLAN.md). `src/front.html` is the reference implementation. The rules that matter most:

- **Math:** write `\( … \)` inline and `\[ … \]` for display. Never use `$`, which stays free for money in prose. Shared macros include `\E`, `\Var`, `\Cov`, `\sgn`, `\Prob`, `\IS`, `\VWAP` and `\bps`.
- **Citations:** write `<a class="cite" href="#ref-KEY">Author Year</a>`. Add new works to `src/refs-extra/chNN.html` as `<li id="ref-KEY">…</li>`.
- **Figures:** use `<figure class="fig" id="fig-N-k">` containing `<div class="chart" id="chart-N-k">` and, if the figure is interactive, `<div class="controls" id="ctl-N-k">`. Add a script that calls `MS.chart` or `MS.interactive` inside `MS.onReady(...)`. The chart spec is summarized in `PLAN.md`.
- **Conventions:** slippage is in basis points with positive = cost, side `d = +1` for buys, and `σ` is daily volatility. Blue marks buys and bids, orange marks sells and asks.

## Caveats

- Every figure is generated from a stated model with a fixed random seed. Figures are illustrative, not empirical.
- Regulatory statements were current as of December 2026. Compliance dates for the SEC tick-size and access-fee reform and for the Rule 605 amendments have been extended more than once. Verify their current status before relying on them.
