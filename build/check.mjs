#!/usr/bin/env node
/**
 * Smoke test: builds (forwarding args such as `--only 05`), loads the result in jsdom, runs every script, then
 *   - fails on any script error / console.error,
 *   - requires every .chart element to contain a rendered <svg>,
 *   - drives every interactive control (range -> min/max, select -> each option, toggles, buttons) and
 *     re-checks the charts in the same <figure> for errors and NaN/Infinity in SVG output.
 *
 *   node build/check.mjs            full build + check
 *   node build/check.mjs --only 07  partial build + check
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { JSDOM, VirtualConsole } from 'jsdom';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const args = process.argv.slice(2);

const b = spawnSync(process.execPath, [path.join(ROOT, 'build', 'build.mjs'), ...args], { stdio: 'inherit' });
if (b.status !== 0) process.exit(b.status ?? 1);

/* derive the output name from our own args (not dist/.last-build) so parallel checks do not race */
const onlyIdx = args.indexOf('--only');
const outName = onlyIdx >= 0 && args[onlyIdx + 1]
  ? `preview-${args[onlyIdx + 1].split(',').map((s) => s.trim().padStart(2, '0')).join('-')}.html`
  : 'microstructure-tutorial.html';
const html = fs.readFileSync(path.join(DIST, outName), 'utf8');

const problems = [];
let context = 'initial load';
const vc = new VirtualConsole();
vc.on('jsdomError', (e) => {
  const msg = e && e.message ? e.message : String(e);
  if (/Could not parse CSS stylesheet/.test(msg)) return;
  problems.push(`[${context}] script error: ${msg}${e && e.detail ? ' :: ' + String(e.detail).slice(0, 400) : ''}`);
});
vc.on('error', (...a) => problems.push(`[${context}] console.error: ${a.map(String).join(' ').slice(0, 600)}`));

const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc, url: 'http://localhost/' });
const { window } = dom;
const doc = window.document;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await new Promise((r) => (doc.readyState === 'complete' ? r() : window.addEventListener('load', r)));
await sleep(200);

const label = (el) => {
  const fig = el.closest('figure');
  return (fig && fig.id ? '#' + fig.id : '') + (el.id ? ' #' + el.id : '');
};

function checkCharts(scope, where) {
  for (const el of scope.querySelectorAll('.chart')) {
    const svg = el.querySelector('svg');
    if (!svg) { problems.push(`[${where}] ${label(el)}: .chart has no rendered <svg>`); continue; }
    const s = svg.outerHTML;
    const bad = /(NaN|Infinity)/.exec(s);
    if (bad) {
      const i = bad.index;
      problems.push(`[${where}] ${label(el)}: SVG contains ${bad[1]} near …${s.slice(Math.max(0, i - 80), i + 20)}…`);
    }
  }
}

const charts = doc.querySelectorAll('.chart');
checkCharts(doc, 'initial load');

/* every .ms-chart created by MS should also sit in a .chart container (authoring convention) */
for (const el of doc.querySelectorAll('.ms-chart')) {
  if (!el.classList.contains('chart')) problems.push(`${label(el)}: MS.chart target should have class "chart"`);
}
for (const el of doc.querySelectorAll('.controls')) {
  if (!el.children.length) problems.push(`${label(el)}: .controls container is empty (MS.interactive/controls never ran)`);
}

/* drive controls */
let driven = 0;
const flush = () => sleep(35);
for (const ctl of doc.querySelectorAll('.ms-controls')) {
  const fig = ctl.closest('figure') || doc;
  for (const inp of ctl.querySelectorAll('input[type="range"]')) {
    const orig = inp.value;
    for (const v of [inp.min, inp.max, orig]) {
      context = `${label(ctl)} ${inp.id}=${v}`;
      inp.value = v;
      inp.dispatchEvent(new window.Event('input', { bubbles: true }));
      await flush();
      checkCharts(fig, context);
      driven++;
    }
  }
  for (const sel of ctl.querySelectorAll('select')) {
    const orig = sel.value;
    for (const opt of [...sel.options].map((o) => o.value).concat([orig])) {
      context = `${label(ctl)} ${sel.id}=${opt}`;
      sel.value = opt;
      sel.dispatchEvent(new window.Event('change', { bubbles: true }));
      await flush();
      checkCharts(fig, context);
      driven++;
    }
  }
  for (const cb of ctl.querySelectorAll('input[type="checkbox"]')) {
    for (let k = 0; k < 2; k++) {
      context = `${label(ctl)} ${cb.id} toggle`;
      cb.click();
      await flush();
      checkCharts(fig, context);
      driven++;
    }
  }
  for (const btn of ctl.querySelectorAll('button')) {
    context = `${label(ctl)} ${btn.id} click`;
    btn.click();
    await flush();
    checkCharts(fig, context);
    driven++;
  }
}

/* data-table toggles must not throw */
context = 'data tables';
for (const btn of doc.querySelectorAll('.ms-table-btn')) { btn.click(); btn.click(); }
await flush();

const uniq = [...new Set(problems)];
if (uniq.length) {
  console.error(`\n✗ check failed for ${outName}: ${uniq.length} problem(s)`);
  uniq.slice(0, 80).forEach((p) => console.error('  - ' + p));
  process.exit(1);
}
console.log(`✓ check passed for ${outName}: ${charts.length} charts rendered, ${driven} control states exercised, no script errors`);
window.close();
