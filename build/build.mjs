#!/usr/bin/env node
/**
 * Build the Execution Microstructure Handbook.
 *
 *   node build/build.mjs                 full build -> dist/microstructure-tutorial.html + dist/artifact.html
 *   node build/build.mjs --only 05,06    partial build -> dist/preview-05-06.html (front + those chapters + back)
 *
 * Steps: assemble sources -> pre-render KaTeX (\( \) inline, \[ \] display) -> highlight <pre><code>
 *        -> add missing h3 ids -> TOC -> merge bibliography -> validate (ids, citations, links) -> write.
 * Exits non-zero on errors (KaTeX parse errors, duplicate ids, unknown citations, broken links in full builds).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import katex from 'katex';
import hljs from 'highlight.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'src');
const DIST = path.join(ROOT, 'dist');
const KATEX_DIR = path.join(ROOT, 'node_modules', 'katex', 'dist');

const args = process.argv.slice(2);
const onlyIdx = args.indexOf('--only');
const ONLY = onlyIdx >= 0 && args[onlyIdx + 1]
  ? args[onlyIdx + 1].split(',').map((s) => s.trim().padStart(2, '0'))
  : null;

const TITLE = 'Execution Microstructure Handbook';
const DESCRIPTION =
  'A field guide for execution engineers: the market microstructure research, metrics and optimization methods ' +
  'used to reduce slippage in equity and derivatives execution algorithms.';
const FONTS_URL =
  'https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=IBM+Plex+Sans+Condensed:wght@500;600' +
  '&family=IBM+Plex+Sans:ital,wght@0,400;0,500;0,600;1,400&family=Source+Serif+4:ital,opsz,wght@0,8..60,400;0,8..60,600;1,8..60,400&display=swap';

const MACROS = {
  '\\E': '\\mathbb{E}',
  '\\Var': '\\operatorname{Var}',
  '\\Cov': '\\operatorname{Cov}',
  '\\Corr': '\\operatorname{Corr}',
  '\\sgn': '\\operatorname{sgn}',
  '\\Prob': '\\mathbb{P}',
  '\\ind': '\\mathbf{1}',
  '\\IS': '\\mathrm{IS}',
  '\\VWAP': '\\mathrm{VWAP}',
  '\\ADV': '\\mathrm{ADV}',
  '\\bps': '\\,\\mathrm{bps}',
};

const errors = [];
const warnings = [];
const stats = { math: 0, code: 0, figures: 0, charts: 0 };

const read = (p) => fs.readFileSync(p, 'utf8');
const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const decodeEntities = (s) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'").replace(/&#x27;/g, "'").replace(/&amp;/g, '&');
const stripTags = (s) => s.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
const attr = (attrs, name) => {
  const m = new RegExp('\\b' + name + '="([^"]*)"').exec(attrs);
  return m ? m[1] : null;
};
const slug = (s) => s.toLowerCase().replace(/&[a-z]+;/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);

/* ---------------------------------------------------------------- KaTeX */
const PROTECT = /(<pre\b[\s\S]*?<\/pre>|<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>|<code\b[\s\S]*?<\/code>|<svg\b[\s\S]*?<\/svg>|<!--[\s\S]*?-->)/g;

function renderMath(html, file) {
  const parts = html.split(PROTECT);
  return parts
    .map((part, i) => {
      if (i % 2 === 1) return part;
      return part.replace(/\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)/g, (m, disp, inl) => {
        const tex = decodeEntities(disp ?? inl);
        stats.math++;
        try {
          return katex.renderToString(tex, {
            displayMode: disp != null,
            throwOnError: true,
            macros: { ...MACROS },
            strict: 'ignore',
            output: 'htmlAndMathml',
          });
        } catch (e) {
          const line = html.slice(0, html.indexOf(m)).split('\n').length;
          errors.push(`${file}:${line}: KaTeX: ${e.message.split('\n')[0]}\n      in: ${m.slice(0, 200).replace(/\s+/g, ' ')}`);
          return `<span class="ms-err">${escapeHtml(m)}</span>`;
        }
      });
    })
    .join('');
}

/* stray delimiters left behind after rendering usually mean an unbalanced \( or \[ */
function checkStrayMath(html, file) {
  const parts = html.split(PROTECT);
  parts.forEach((part, i) => {
    if (i % 2 === 1) return;
    const m = /\\\(|\\\)|\\\[|\\\]/.exec(part);
    if (m) {
      const ctx = part.slice(Math.max(0, m.index - 60), m.index + 60).replace(/\s+/g, ' ');
      errors.push(`${file}: unbalanced math delimiter "${m[0]}" near: …${ctx}…`);
    }
    if (/(^|[^\\])\$\$/.test(stripTags(part))) warnings.push(`${file}: found "$$" in prose; use \\[ \\] for display math`);
  });
}

/* ------------------------------------------------------------ highlight */
function highlightCode(html) {
  return html.replace(/<pre([^>]*)>\s*<code(?:\s+class="language-([\w+#-]+)")?\s*>([\s\S]*?)<\/code>\s*<\/pre>/g, (m, preAttrs, lang, code) => {
    stats.code++;
    const raw = decodeEntities(code).replace(/^\n+/, '').replace(/\s+$/, '');
    let out;
    try {
      out = lang && hljs.getLanguage(lang) ? hljs.highlight(raw, { language: lang, ignoreIllegals: true }).value : escapeHtml(raw);
    } catch {
      out = escapeHtml(raw);
    }
    return `<pre${preAttrs}><code class="hljs${lang ? ' language-' + lang : ''}">${out}</code></pre>`;
  });
}

/* --------------------------------------------------------- h3 ids + TOC */
function addHeadingIds(html) {
  let chapterId = 'x';
  return html.replace(/<section\b[^>]*>|<h3\b([^>]*)>([\s\S]*?)<\/h3>/g, (m, attrs, inner) => {
    if (m.startsWith('<section')) {
      chapterId = attr(m, 'id') || chapterId;
      return m;
    }
    if (attr(attrs, 'id')) return m;
    return `<h3${attrs} id="${chapterId}-${slug(stripTags(inner))}">${inner}</h3>`;
  });
}

function buildToc(html) {
  const chapters = [];
  const re = /<section\b([^>]*)>|<h3\b([^>]*)>([\s\S]*?)<\/h3>/g;
  let m;
  while ((m = re.exec(html))) {
    if (m[1] !== undefined) {
      const a = m[1];
      if (!/class="[^"]*\bchapter\b/.test(a)) continue;
      const id = attr(a, 'id');
      if (!id) { errors.push('section.chapter without id'); continue; }
      chapters.push({ id, num: attr(a, 'data-num') ?? '', short: attr(a, 'data-short') ?? id, subs: [] });
    } else if (chapters.length) {
      const text = stripTags(m[3]).replace(/#$/, '').trim();
      chapters[chapters.length - 1].subs.push({ id: attr(m[2], 'id'), text });
    }
  }
  const li = chapters
    .map((c) => {
      const subs = c.subs.length
        ? `<ol class="sub">${c.subs.map((s) => `<li><a href="#${s.id}">${s.text}</a></li>`).join('')}</ol>`
        : '';
      return `<li data-target="${c.id}"><a href="#${c.id}"><span class="num">${c.num}</span><span>${c.short}</span></a>${subs}</li>`;
    })
    .join('\n');
  return { html: `<ol class="toc">\n${li}\n</ol>`, count: chapters.length };
}

/* ---------------------------------------------------------- references */
function loadRefs() {
  const files = [path.join(SRC, 'refs.html')];
  const extraDir = path.join(SRC, 'refs-extra');
  if (fs.existsSync(extraDir)) {
    fs.readdirSync(extraDir).filter((f) => f.endsWith('.html')).sort().forEach((f) => files.push(path.join(extraDir, f)));
  }
  const refs = new Map();
  for (const f of files) {
    if (!fs.existsSync(f)) continue;
    const src = read(f).replace(/<!--[\s\S]*?-->/g, '');
    const re = /<li\s+id="ref-([\w.-]+)"[^>]*>([\s\S]*?)<\/li>/g;
    let m;
    while ((m = re.exec(src))) {
      if (refs.has(m[1])) errors.push(`duplicate reference key "${m[1]}" in ${path.relative(ROOT, f)}`);
      refs.set(m[1], m[2].trim());
    }
  }
  return refs;
}

function renderRefs(refs, cited) {
  const keys = [...refs.keys()].sort((a, b) => a.localeCompare(b));
  return (
    '<ol class="refs">\n' +
    keys.map((k) => `<li id="ref-${k}">${refs.get(k)}${cited.has(k) ? '' : ''}</li>`).join('\n') +
    '\n</ol>'
  );
}

/* ---------------------------------------------------------------- KaTeX CSS */
function katexCss() {
  let css = read(path.join(KATEX_DIR, 'katex.min.css'));
  css = css.replace(/src:url\(fonts\/([^)]+?)\.woff2\) format\("woff2"\)[^;}]*/g, (m, name) => {
    const b64 = fs.readFileSync(path.join(KATEX_DIR, 'fonts', name + '.woff2')).toString('base64');
    return `src:url(data:font/woff2;base64,${b64}) format("woff2")`;
  });
  return css;
}

/* ---------------------------------------------------------------- main */
function main() {
  const chapterDir = path.join(SRC, 'chapters');
  let chapterFiles = fs.readdirSync(chapterDir).filter((f) => /^\d\d-.*\.html$/.test(f)).sort();
  if (ONLY) chapterFiles = chapterFiles.filter((f) => ONLY.includes(f.slice(0, 2)));
  if (ONLY && !chapterFiles.length) {
    console.error(`No chapter files match --only ${ONLY.join(',')}`);
    process.exit(1);
  }

  const sources = [
    ['src/front.html', read(path.join(SRC, 'front.html'))],
    ...chapterFiles.map((f) => [`src/chapters/${f}`, read(path.join(chapterDir, f))]),
    ['src/back.html', read(path.join(SRC, 'back.html'))],
  ];

  const refs = loadRefs();
  const cited = new Set();

  const rendered = sources.map(([file, html]) => {
    /* citations */
    for (const m of html.matchAll(/href="#ref-([\w.-]+)"/g)) {
      cited.add(m[1]);
      if (!refs.has(m[1])) errors.push(`${file}: unknown citation key "ref-${m[1]}" (add it to src/refs-extra/)`);
    }
    stats.figures += (html.match(/<figure\b/g) || []).length;
    stats.charts += (html.match(/MS\.(chart|interactive)\(/g) || []).length;
    let out = highlightCode(html);
    out = renderMath(out, file);
    checkStrayMath(out, file);
    return out;
  });

  let content = addHeadingIds(rendered.join('\n'));
  const toc = buildToc(content);
  content = content.replace('<!--TOC-MOBILE-->', `<details class="toc-mobile"><summary>Contents</summary>${toc.html}</details>`);
  content = content.replace('<!--REFERENCES-->', renderRefs(refs, cited));

  /* id + link validation */
  const ids = new Map();
  for (const m of content.matchAll(/\sid="([^"]+)"/g)) ids.set(m[1], (ids.get(m[1]) || 0) + 1);
  for (const [id, n] of ids) if (n > 1) errors.push(`duplicate id "${id}" (${n}×)`);
  const builtChapters = new Set(chapterFiles.map((f) => 'ch' + f.slice(0, 2)));
  const brokenSeen = new Set();
  for (const m of content.matchAll(/href="#([^"]+)"/g)) {
    if (ids.has(m[1]) || brokenSeen.has(m[1])) continue;
    brokenSeen.add(m[1]);
    const chapterRef = /^ch(\d\d)(-|$)/.exec(m[1]);
    const notBuilt = chapterRef && !builtChapters.has('ch' + chapterRef[1]);
    (ONLY || notBuilt ? warnings : errors).push(`broken internal link "#${m[1]}"${notBuilt ? ' (chapter not in this build)' : ''}`);
  }
  for (const m of content.matchAll(/MS\.(?:chart|interactive|controls)\(\s*'#([\w-]+)'(?:\s*,\s*'#([\w-]+)')?/g)) {
    [m[1], m[2]].filter(Boolean).forEach((id) => { if (!ids.has(id)) errors.push(`script targets missing element "#${id}"`); });
  }
  const uncited = [...refs.keys()].filter((k) => !cited.has(k));
  if (!ONLY && uncited.length) warnings.push(`references never cited (kept in bibliography): ${uncited.join(', ')}`);

  const template = read(path.join(SRC, 'template.html'));
  const body = template
    .replace('{{CHARTS_JS}}', () => read(path.join(SRC, 'charts.js')))
    .replace('{{TOC}}', () => toc.html)
    .replace('{{CONTENT}}', () => content);
  const headInner = [
    `<title>${TITLE}</title>`,
    `<meta name="claude:viewport-fit-sides" content="cover">`,
    `<meta name="description" content="${DESCRIPTION}">`,
    `<link rel="preconnect" href="https://fonts.googleapis.com">`,
    `<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>`,
    `<link rel="stylesheet" href="${FONTS_URL}">`,
    `<style>${read(path.join(SRC, 'styles.css'))}</style>`,
    `<style>${katexCss()}</style>`,
  ].join('\n');

  const standalone =
    `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n` +
    `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n` +
    `${headInner}\n</head>\n<body>\n${body}\n</body>\n</html>\n`;
  const artifact = `${headInner}\n${body}\n`;

  if (errors.length) {
    console.error(`\n✗ ${errors.length} error(s):`);
    errors.forEach((e) => console.error('  - ' + e));
  }
  if (warnings.length) {
    console.warn(`\n! ${warnings.length} warning(s):`);
    warnings.forEach((w) => console.warn('  - ' + w));
  }

  fs.mkdirSync(DIST, { recursive: true });
  const outName = ONLY ? `preview-${ONLY.join('-')}.html` : 'microstructure-tutorial.html';
  fs.writeFileSync(path.join(DIST, outName), standalone);
  if (!ONLY) fs.writeFileSync(path.join(DIST, 'artifact.html'), artifact);
  fs.writeFileSync(path.join(DIST, '.last-build'), outName);

  const kb = (s) => (Buffer.byteLength(s) / 1024).toFixed(0) + ' KB';
  console.log(
    `\n${errors.length ? '✗' : '✓'} ${outName}: ${kb(standalone)} · ${toc.count} TOC sections · ${stats.figures} figures · ` +
      `${stats.charts} chart scripts · ${stats.math} math expressions · ${stats.code} code blocks · ${refs.size} references`
  );
  if (errors.length) process.exit(1);
}

main();
