# PLAN: Execution Microstructure Handbook

An HTML tutorial on the market microstructure research and optimization techniques used to reduce slippage in equity and derivatives execution algorithms.

- **Audience:** senior software engineers working on algorithmic trading. They are fluent in code and systems, comfortable with probability and calculus, and may be new to the microstructure literature.
- **Deliverable:** one self-contained HTML page (`dist/microstructure-tutorial.html`) with a chapter per topic. Each chapter combines prose, math (KaTeX, pre-rendered at build time), interactive charts (in-house SVG library), code sketches (Python), and engineering notes.
- **Published as:** a private claude.ai Artifact (built from `dist/artifact.html`), plus the local file.

---

## 1. Research summary: the landscape

Slippage is the gap between the price you decided to trade at and the price you actually got, plus the cost of whatever you failed to trade. Every technique below attacks one of its sources:

| Source of slippage | What drives it | Main research toolkit | Chapters |
|---|---|---|---|
| Spread cost | Crossing the bid–ask spread, tick size | Quoted, effective, and realized spread; Roll; spread decomposition | 2, 3, 4 |
| Market impact | Your own demand moves the price | Square-root law, I-Star, Almgren et al. 2005, propagator, Obizhaeva–Wang | 5, 6 |
| Timing risk | Price variance while you trade slowly | Almgren–Chriss mean–variance, efficient frontier | 7 |
| Schedule tracking error | Volume uncertainty vs. benchmark | Volume curve forecasting (CMEM, Kalman), VWAP/POV control | 8 |
| Adverse selection | Passive fills happen when price moves against you | Markouts, queue imbalance, microprice, OFI, fill models | 4, 9, 10 |
| Opportunity cost | Unfilled quantity | IS decomposition, fill probability, limit-vs-market control | 1, 10 |
| Venue/routing leakage | Fees, toxicity, information leakage | Venue analysis, Cont–Kukanov allocation, censored bandits | 11 |
| Derivative-specific costs | Large ticks, rolls, vol-space spreads, hedging | Queue dynamics, implied liquidity, vol-point slippage, hedging bands | 12 |
| Measurement error | Noise, selection bias, look-ahead | TCA attribution, cluster-robust stats, A/B tests, CUPED | 13 |
| Model risk | Backtests that ignore your own impact | Queue-aware replay, LOB simulators, RL, bandits | 14 |
| Operational | Latency, clocks, data, guardrails | Engineering practice and regulation | 15 |

### Key results the tutorial teaches (verified against the literature)

- **Implementation shortfall** (Perold 1988) decomposes cost into delay, execution (impact + timing), opportunity, and explicit fees.
- **Square-root law:** peak metaorder impact is about $Y\sigma\sqrt{Q/V}$ with $Y = O(1)$. Evidence spans Torre/BARRA 1997, Almgren et al. 2005 (temporary exponent ≈ 3/5), Tóth et al. 2011, Bershova & Rakhlin 2013, Zarinelli et al. 2015, Frazzini–Israel–Moskowitz 2018, and Kyle–Obizhaeva invariance 2016. Recent TSE studies (Sato & Kanazawa 2024–25; Maitrier, Loeper, Kanazawa & Bouchaud 2025, the "double square-root law") argue it is universal and largely mechanical, with a linear regime for very small Q (Bucci et al. 2019).
- **Impact is transient.** After a metaorder ends, impact relaxes to roughly 2/3 of its peak (Moro et al. 2009; Bacry et al. 2015) and keeps decaying slowly (Brokmann et al. 2015). The propagator model (Bouchaud et al. 2004) reconciles long-memory trade signs with efficient prices. No-dynamic-arbitrage constraints (Huberman–Stanzl 2004; Gatheral 2010) restrict how kernel and impact shape can be combined.
- **Almgren–Chriss** (2000): with linear impact, the mean–variance optimal schedule is $x(t) = X\,\sinh(\kappa(T-t))/\sinh(\kappa T)$ with $\kappa=\sqrt{\lambda\sigma^2/\eta}$. Extensions: nonlinear impact (2003), adaptive (Lorenz–Almgren 2011), stochastic liquidity (2012), and Obizhaeva–Wang (2013) with resilient books (block–continuous–block).
- **VWAP/POV** depend on volume forecasts. Literature: Konishi 2002, Białkowski et al. 2008, Brownlees–Cipollini–Gallo 2011 (CMEM), Chen–Feng–Palomar 2016 (Kalman). Closing auctions take about 7.5% of US daily volume (Bogousslavsky & Muravyev 2023).
- **Order-book signals:** OFI explains a large share of short-horizon mid changes, with slope ∝ 1/depth (Cont–Kukanov–Stoikov 2014). Queue imbalance predicts the next mid move (Gould & Bonart 2016), and the Stoikov (2018) micro-price formalizes this. Trade signs have long memory (Lillo & Farmer 2004). Hawkes processes model clustering (Bacry–Mastromatteo–Muzy 2015).
- **Placement:** the limit-vs-market trade-off is fill probability × (half-spread − adverse selection) against the cost of chasing. Literature: queue position value (Moallemi & Yuan), optimal placement (Cont & Kukanov 2017), posting depth à la Avellaneda–Stoikov 2008 and Guéant–Lehalle–Fernandez-Tapia 2012, and latency (Lehalle & Mounjid 2017).
- **Routing:** fees and rebates distort routing (Battalio–Corwin–Jennings 2016). Dark-pool allocation is a censored-feedback learning problem (Ganchev et al. 2010).
- **Options:** measure slippage against model fair value, in vol points. Conventional spread measures overstate options trading costs by more than 2× (Muravyev & Pearson 2020). Hedging with costs: Leland 1985, Whalley–Wilmott 1997 bands, Almgren & Li 2016.
- **Regulatory context (status as of Dec 2026):**
  - The SEC adopted half-penny ticks for tick-constrained NMS stocks and cut the access-fee cap from 30 to 10 mils (Rel. 34-101070, Sept 2024). The compliance dates have since been extended more than once (the 2026 order 34-105656 reportedly moves them to Nov 2027).
  - The Rule 605 amendments (Rel. 34-99679, 2024) had their compliance date extended to Aug 2026.
  - The MiFID II review deleted RTS 28 reporting (ESMA deprioritised it in Feb 2024), and the UK FCA removed RTS 27/28.
  - The tutorial states these as "check current status" items rather than hard dates where dates are in flux.

---

## 2. Chapter plan

Each chapter follows one template:

1. Header: eyebrow "Chapter N", title, a one-paragraph **lede** on why the topic moves slippage.
2. Sections (`h3`) with prose and math. Derivations go only as deep as an engineer needs to implement and sanity-check.
3. **2–3 figures**, at least one interactive (sliders), all generated from models or simulations with seeded RNG, labelled as illustrative.
4. **Engineering notes** callout(s): data, implementation, and production concerns.
5. **Pitfall** callout(s): the common ways this goes wrong.
6. A short Python code sketch, where it clarifies an implementation.
7. **Takeaways**: 3–5 bullets.

| # | File | Title | Core content | Figures (★ = interactive) |
|---|---|---|---|---|
| 0 | `src/front.html` | Orientation | What slippage is; the execution stack (decision → schedule → placement → routing → venue → TCA); the cost vs. risk trade-off; conventions | Execution-stack diagram; ★ cost + risk vs. horizon |
| 1 | `01-measuring-slippage` | Measuring slippage | Benchmarks (arrival, VWAP, TWAP, close, PWP); Perold IS decomposition; sign/units; benchmark gaming and VWAP self-reference; cost vs. risk of each benchmark | IS waterfall; ★ simulated execution with benchmarks; slippage distributions by benchmark |
| 2 | `02-limit-order-book` | The limit order book | Order types, priority (price-time, pro-rata), tick size (large vs. small tick), fragmentation (Reg NMS, MiFID II), auctions, maker–taker fees, intraday patterns, walking the book | Depth snapshot; ★ walk-the-book cost vs. size; intraday U-shapes |
| 3 | `03-price-formation` | Price formation and information | Efficient price + noise; Roll model; Glosten–Milgrom; Kyle λ; spread components (Huang–Stoll); Hasbrouck VAR; trade classification | ★ Roll estimator; ★ Glosten–Milgrom convergence; Kyle price vs. flow |
| 4 | `04-liquidity-metrics` | Liquidity and cost metrics | Quoted/effective/realized spread, price impact identity; markouts; Kyle λ estimation, Amihud, Corwin–Schultz, resiliency; VPIN (with caveats) | Markout curves by fill type; ★ λ regression; spread decomposition by venue |
| 5 | `05-impact-square-root` | Market impact I: the square-root law | Metaorders; $I=Y\sigma\sqrt{Q/V}$; empirical evidence; Almgren 2005 and I-Star forms; latent-liquidity explanation; calibrating pre-trade models on your own fills | ★ log–log impact fit; latent order book; ★ pre-trade cost curves |
| 6 | `06-transient-impact` | Market impact II: transient impact | Impact decay; propagator model; sign long memory; Obizhaeva–Wang; no-dynamic-arbitrage; kernel estimation | ★ impact path under kernels; sign ACF; OW optimal strategy |
| 7 | `07-optimal-execution` | Optimal execution: Almgren–Chriss and beyond | Discrete/continuous AC; κ and half-life; efficient frontier; choosing λ; alpha/drift; adaptive and nonlinear extensions; receding-horizon reoptimization | ★ trajectories vs. λ; ★ efficient frontier; trading-rate profile |
| 8 | `08-schedules` | Schedules in practice: VWAP, TWAP, POV, Close | Volume curves and forecasting; tracking error; POV pitfalls; closing auction; IS algos with urgency; constraints and randomization | Volume curve + band; ★ VWAP tracking simulation; POV cumulative |
| 9 | `09-orderbook-signals` | Short-horizon signals from the book | Queue imbalance, micro-price, OFI, trade-sign memory, Hawkes; using signals inside execution; horizon vs. latency | P(up) vs. imbalance; ★ OFI regression; Hawkes intensity |
| 10 | `10-order-placement` | Order placement: limit vs. market | Fill probability and survival models; queue position; adverse selection; expected value of a limit order; optimal depth (AS/GLFT); cancel/replace; latency and sniping | ★ fill probability vs. queue; ★ limit vs. market EV; optimal depth |
| 11 | `11-smart-order-routing` | Smart order routing and venue analysis | Fragmentation; lit/dark/inverted/auctions; fees; venue scorecards (fill rate, markouts, reversion); leakage; sweep timing; Cont–Kukanov allocation; dark-pool censored bandit | Venue scorecard; ★ dark-pool learning; sweep timing diagram |
| 12 | `12-derivatives` | Derivatives: futures and options | Futures: large-tick queues, pro-rata books, implied liquidity, rolls, TAS. Options: vol-point slippage vs. theo, stale quotes, Muravyev–Pearson, delta-hedge bands (Leland, Whalley–Wilmott), multi-leg/COB | Roll liquidity migration; option slippage in vol pts; ★ hedging band trade-off |
| 13 | `13-tca-methodology` | TCA and research methodology | Pre/intra/post-trade; attribution regression; normalized cost z-scores; noise, fat tails, clustering, selection bias, look-ahead; algo A/B tests, power, CUPED | ★ power curve; fat-tailed slippage distribution; actual vs. expected |
| 14 | `14-simulation-learning` | Simulation and learning | Why execution backtests lie; replay vs. queue-aware replay vs. LOB models (CST, queue-reactive) vs. agent-based; stylized-fact validation; RL for execution; bandits; ML fill models | Replay bias; ★ bandit regret; toy RL policy |
| 15 | `15-engineering-playbook` | Engineering playbook | Data (MBO/MBP, SIP vs. direct, OPRA, CME MDP), clocks (PTP, RTS 25), as-of joins, order data model and FIX tags, architecture, calibration cadence, monitoring, guardrails (15c3-5), regulation (best ex, 605/606, RTS 28), the research loop | Architecture diagram; latency budget; research loop |
| A/B | `src/back.html` | Appendices | Notation; references | — |

---

## 3. Conventions (all chapters must follow)

### Units and signs

- **Slippage is reported in basis points, positive = cost** (bad for the trader), for both buys and sells. Write it as $d\,(\bar p - p_0)/p_0 \times 10^4$ with side $d=+1$ for buy and $-1$ for sell.
- Volatility $\sigma$ is the **daily return** volatility (e.g. 0.02) unless stated. Volume $V$ is daily volume (ADV) unless stated.
- Time is in trading days for schedules, unless the chapter is about microstructure events. Event time vs. clock time is always stated explicitly.

### Notation (Appendix A carries the full table)

| Symbol | Meaning |
|---|---|
| $X$ | parent order size (shares or contracts) |
| $x_t$ | remaining inventory |
| $v_t=-\dot x_t$ | trading rate |
| $T$ | horizon |
| $N$ | number of slices |
| $\tau=T/N$ | slice length |
| $S_t$ | unaffected (efficient) price |
| $m_t$ | mid |
| $p$ | trade price |
| $s$ | quoted spread (half-spread $s/2$) |
| $d$ | side, ±1 |
| $\varepsilon_t$ | trade sign |
| $\sigma$ | volatility |
| $V$ | volume |
| $Q$ | metaorder size; $Q/V$ its participation fraction of daily volume |
| $\rho$ | POV participation rate |
| $Y$ | square-root prefactor |
| $\eta$ | temporary impact coefficient |
| $\gamma$ | permanent impact coefficient |
| $\lambda$ | risk aversion (Almgren–Chriss) |
| $\lambda_K$ | Kyle's lambda (never bare $\lambda$) |
| $\kappa$ | AC urgency, $\kappa=\sqrt{\lambda\sigma^2/\eta}$ |
| $G(\ell)$ | propagator kernel |
| $C(\ell)$ | sign autocorrelation |
| $q^b, q^a$ | best bid and ask queue sizes |
| $I=(q^b-q^a)/(q^b+q^a)$ | queue imbalance |
| $\mathcal M(h)$ | markout at horizon $h$ |
| $\Delta, \Gamma, \mathcal V$ | option delta, gamma, vega |

### Math authoring

- Use `\( … \)` for inline math and `\[ … \]` for display math. **Never `$`**: dollar signs are free for money in prose.
- Raw `<`, `>`, `&` are allowed inside math: the build renders math before the browser parses the HTML. Do not use `\\[4pt]` spacing.
- Shared macros:
  - `\E` (𝔼), `\Var`, `\Cov`, `\Corr`, `\sgn`, `\Prob` (ℙ), `\ind` (indicator)
  - `\IS`, `\VWAP`, `\ADV`, `\bps` (renders " bps")
- Use `\tag{5.1}` for equations that are referenced elsewhere.

### Citations

- Cite with `<a class="cite" href="#ref-KEY">Author Year</a>`. Keys live in `src/refs.html`.
- A chapter needing a new reference adds `<li id="ref-KEY">…</li>` to `src/refs-extra/chNN.html`. The build merges and sorts these, and fails on unknown keys.

---

## 4. Technical design

```
PLAN.md
package.json              npm scripts: build, check
build/build.mjs           assemble → pre-render KaTeX → highlight code → TOC → dist/*
build/check.mjs           jsdom smoke test: every .chart renders an <svg>, no script errors
src/template.html         page shell with {{placeholders}}
src/styles.css            design tokens (light/dark) + components
src/charts.js             MS chart library (SVG, theme-aware via CSS vars)
src/front.html            cover + Chapter 0 (Orientation)
src/chapters/NN-slug.html one <section class="chapter"> per chapter
src/refs.html             bibliography <li id="ref-…">
src/refs-extra/*.html     per-chapter bibliography additions
src/back.html             appendices (notation; references placeholder)
dist/microstructure-tutorial.html   standalone page (doctype, head, body)
dist/artifact.html                  same content without the document skeleton (for publishing)
```

- **Math:** KaTeX `renderToString` at build time. Fonts are inlined as woff2 data URIs inside the KaTeX CSS, so the page works offline and under the artifact CSP. Errors fail the build and name the file and expression.
- **Code:** `<pre><code class="language-python">` is highlighted at build time with highlight.js. Raw `<` is fine inside code blocks.
- **Charts:** `src/charts.js` exposes `window.MS`.
  - `MS.chart(sel, spec)`: types line, step, area, band, scatter, bar (grouped or floating); axes linear, log, or band; annotations hline, vline, region, text, point, segment; legend; crosshair tooltip; data-table toggle; responsive re-render.
  - `MS.interactive(chartSel, controlsSel, defs, specFn)`: sliders, selects, and toggles.
  - Utilities: seeded RNG, statistics, regression, histograms, formatters.
  - All colours come from CSS variables, so charts follow the theme without re-rendering.
- **Diagrams:** inline SVG using classes `dg-box`, `dg-box-accent`, `dg-line`, `dg-text`, `dg-label`, `dg-muted`. Arrow markers `#dg-arrow`, `#dg-arrow-s1`, and `#dg-arrow-s2` are defined once in the template.
- **Design:**
  - A cool, technical reading layout: a sticky chapter rail on desktop that collapses on mobile, and a ~72ch reading column.
  - Type: Source Serif 4 for body, IBM Plex Sans Condensed for headings, IBM Plex Sans for UI and chart text, IBM Plex Mono for code and data.
  - Colour: buy/bid = series blue, sell/ask = series orange, used consistently in every chart. Validated categorical palette (dataviz reference instance), light and dark.
- **Checks:** `npm run build` (fails on KaTeX errors, duplicate ids, unknown citations) and `npm run check` (jsdom: every chart renders, no runtime errors). Both accept `--only NN[,NN]` for per-chapter builds to `dist/preview-NN.html`.

---

## 5. Work breakdown and status

- [x] Research and verify key literature, results, and 2024–2026 regulatory changes
- [x] Write this plan
- [x] Infrastructure: package.json, build, check, template, styles, chart library (verified visually with a throwaway test chapter)
- [x] Front matter (Chapter 0) and appendices (notation, references)
- [x] Chapters 1–15, written in parallel by six writers against this plan:
  - A: ch 1–3
  - B: ch 4–6
  - C: ch 7–8
  - D: ch 9–11
  - E: ch 12–13
  - F: ch 14–15
- [x] Integration: full build and full check pass (48 charts, 248 control states exercised); figure numbering, cross-links and citations validated; "Further reading" added
- [x] Independent technical review: three reviewers re-derived formulas and re-ran figure scripts; all confirmed errors fixed (Ch 1 close-benchmark mechanism and risk range, Ch 5 decay wording and 33%/50% asymmetry, Ch 9 overlap t-stat √10, Ch 15 band-crossing rate and RTS 25 wording, Ch 13/14/8/12 precision fixes)
- [x] Visual check: desktop, 400px phone width, light and dark; fixed KaTeX MathML overflow at phone width and two label collisions
- [x] Publish as Artifact

## Open items to watch

- Regulatory dates in flux. The Reg NMS tick/access-fee compliance dates and the Rule 605 compliance date should be re-verified before each republish.
- Figures are simulations. Replacing selected figures with firm data (markouts, impact fits, volume curves) is the natural next step for an internal edition.

## 6. Authoring guide (the chapter contract)

`front.html` (Chapter 0) is the reference implementation of everything below.

### File and skeleton

Each chapter is one file, `src/chapters/NN-slug.html`, containing exactly one section:

```html
<section class="chapter" id="ch05" data-num="05" data-short="Impact I: square-root law">
  <header class="ch-head">
    <p class="eyebrow"><span class="ch-num">Chapter 05</span><span>Market impact</span></p>
    <h2>Full chapter title</h2>
    <p class="lede">Why this topic moves slippage, in one paragraph.</p>
  </header>
  <h3 id="ch05-some-section">Section title</h3>
  ...
  <div class="takeaways"><h4>Takeaways</h4><ul><li>...</li></ul></div>
</section>
```

### Components

```html
<div class="callout eng"><p class="callout-title">Engineering note</p><p>…</p></div>
<div class="callout pitfall"><p class="callout-title">Pitfall</p><p>…</p></div>
<div class="callout key"><p class="callout-title">Key result</p><p>…</p></div>
<div class="callout aside"><p class="callout-title">Aside</p><p>…</p></div>
<div class="keyeq"><p class="callout-title">Key equation</p>\[ … \tag{5.1} \]</div>
<div class="table-wrap"><table class="data"><thead>…</thead><tbody>… <td class="num">1.2</td></tbody></table></div>
<pre data-label="Python"><code class="language-python">…raw code, < and > are fine…</code></pre>
```

### Ids and figures

- Ids must be globally unique. Use these patterns, with N = chapter number without the leading zero:
  - `h3`: `chNN-…`
  - figure: `fig-N-k`
  - chart container: `chart-N-k`
  - controls container: `ctl-N-k`
  - any other id: prefix with `chNN-`
- Figure markup:
  ```html
  <figure class="fig" id="fig-5-1">
    <div class="controls" id="ctl-5-1"></div>   <!-- only if interactive -->
    <div class="chart" id="chart-5-1"></div>
    <figcaption><b>Figure 5.1</b> What it shows. Simulated: model + parameters.</figcaption>
  </figure>
  <script>MS.onReady(function () { /* build spec; MS.chart or MS.interactive */ });</script>
  ```
- Diagrams are `<figure class="fig"><div class="diagram"><svg viewBox=…>` using the `dg-*` classes and `marker-end="url(#dg-arrow)"`. No math inside SVG: use Unicode (σ, λ, √, ≈).
- No math in `h2`, `h3` or `h4` headings. Use Unicode there.

### Chart spec cheat sheet (`MS.chart(sel, spec)`)

| Key | Accepted values |
|---|---|
| `height` | px, default 300 |
| `x`, `y` | `{label, type: 'linear'\|'log'\|'band', domain, nice, format, tooltipFormat, tickValues, ticks, zero}` |
| `series[]` | `{name, type, data, color, dash, width, label: 'end', markers, r, opacity, barWidth, labels, labelFormat, format, legend: false, tooltip: false, base, line: false}` |
| `type` | `'line'\|'step'\|'area'\|'band'\|'scatter'\|'bar'` |
| `color` | `1..8`, `'ink'`, `'muted'`, `'buy'`, `'sell'` |
| `annotations[]` | `{type: 'hline', y, label, align}`, `{type: 'vline', x, label}`, `{type: 'region', x0, x1, label}`, `{type: 'segment', x0, y0, x1, y1, arrow, label}`, `{type: 'text', x, y, text, anchor, dx, dy}`, `{type: 'point', x, y, label, color}` |
| other keys | `readout: [{label, value}]`, `legend`, `tooltip`, `table`, `barMax`, `ariaLabel` |

- **Data shapes:**
  - line, step, area, scatter: `[x, y]`. Scatter takes an optional 3rd element, a label string.
  - band: `[x, lo, hi]`.
  - bar: `[x, y]` with an optional 3rd element colour, or floating `[x, y0, y1, colour?]`.
  - Bars on a band axis use category strings. Bars on a linear axis need `barWidth` in data units.
- **Interactive charts:** `MS.interactive('#chart-…', '#ctl-…', defs, function (v) { return spec; })`. The controls in `defs` take these forms:
  - `{key, label, min, max, step, value, fmt, log}`
  - `{type: 'select', key, label, options: [{value, label}], value}`
  - `{type: 'toggle', key, label, value}`
  - `{type: 'button', key, label}`, which increments `v[key]` on each click; use it as an RNG seed.
- **Utilities:**
  - Random numbers: `MS.rng(seed)` returns `()` with methods `.normal(mu, sd)`, `.exp(rate)`, `.poisson(l)`, `.int(n)`, `.studentT(nu)`, `.sign(p)`.
  - Sequences and statistics: `linspace`, `logspace`, `range`, `sum`, `mean`, `variance`, `std`, `cumsum`, `quantile`, `median`, `linreg` (returns `{slope, intercept, r2, seSlope, predict}`), `hist(values, {bins, domain, density})` (has `.binWidth`), `acf`, `ewma`, `normpdf`, `normcdf`, `norminv`, `clamp`, `zip`.
  - Formatting: `MS.fmt.{num, sig, si, int, bps, pct, money, cents}`.
- **Colour rules:**
  - At most 4 series per chart, and at most 3 colours in a scatter.
  - Buy/bid = 1, sell/ask = 2.
  - Theoretical or model curves use `'ink'` with `dash: true`.
  - Text is never coloured.
- **Performance:** every figure must compute in well under 100 ms. Keep simulations to about 10⁵ inner-loop steps per render.

### Prose

- Write plain, direct, active voice for senior engineers.
- Define each symbol at first use, and derive the key results.
- Avoid em-dash asides, "not X but Y" constructions, and filler phrases.
- Every caption says what is simulated and with which model and parameters.
- Target per chapter:
  - 2,500–4,000 words
  - 2–3 figures, at least one interactive
  - at least one engineering note and at least one pitfall
  - a code sketch where it clarifies an implementation
  - takeaways

### Verification

`node build/check.mjs --only NN[,MM]` must pass. Warnings about links to chapters not in the partial build are expected.

## 7. Risks and mitigations

- **Accuracy of formulas and citations.** Every formula comes from the cited source or is derived in the text. Citations are restricted to the verified key list, and new keys are flagged in writer reports for review.
- **Synthetic data mistaken for empirical results.** Every figure caption says "simulated" or "illustrative", and names the model and parameters.
- **Regulatory dates in flux.** These are stated with "as of Dec 2026" and a "verify current status" note.
- **Inconsistency across parallel writers.** Shared notation, a shared component vocabulary, and a shared chart API, followed by an integration pass by a single editor.
