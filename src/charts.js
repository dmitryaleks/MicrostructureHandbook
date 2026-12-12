/* MS: a small, theme-aware SVG chart library for the Execution Microstructure Handbook.
 * Every colour is a CSS variable (--s1..--s8, --grid, --axis, --ink-2, --muted, --surface),
 * so charts follow light/dark themes without re-rendering.
 *
 * Public API (see PLAN.md section 4):
 *   MS.onReady(fn)                       run fn after DOM is parsed; errors are logged, never thrown
 *   MS.chart(sel, spec) -> {update(partial), el, spec}
 *   MS.controls(sel, defs, onChange)     sliders / selects / toggles / buttons; calls onChange(values) immediately
 *   MS.interactive(chartSel, ctlSel, defs, specFn) -> {chart, values}
 *   utilities: MS.rng, linspace, logspace, range, sum, mean, variance, std, cumsum, quantile, median,
 *              linreg, hist, acf, ewma, normpdf, normcdf, norminv, clamp, zip, fmt.*
 */
(function () {
  'use strict';
  var MS = (window.MS = window.MS || {});

  /* ------------------------------------------------------------------ utils */
  MS.onReady = function (fn) {
    var run = function () {
      try { fn(); } catch (e) { console.error('[MS] figure script failed:', e && e.stack ? e.stack : e); }
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run, { once: true });
    else run();
  };

  MS.rng = function (seed) {
    var a = (seed == null ? 1 : seed) >>> 0 || 1;
    var next = function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    var spare = null;
    next.normal = function (mu, sd) {
      mu = mu || 0; sd = sd == null ? 1 : sd;
      if (spare !== null) { var s = spare; spare = null; return mu + sd * s; }
      var u = 0; while (u === 0) u = next();
      var v = next(), r = Math.sqrt(-2 * Math.log(u));
      spare = r * Math.sin(2 * Math.PI * v);
      return mu + sd * r * Math.cos(2 * Math.PI * v);
    };
    next.exp = function (rate) { return -Math.log(1 - next()) / (rate == null ? 1 : rate); };
    next.int = function (n) { return Math.floor(next() * n); };
    next.poisson = function (lam) {
      if (lam <= 0) return 0;
      if (lam > 40) return Math.max(0, Math.round(lam + Math.sqrt(lam) * next.normal()));
      var L = Math.exp(-lam), k = 0, p = 1;
      do { k++; p *= next(); } while (p > L);
      return k - 1;
    };
    next.studentT = function (nu) {
      var z = next.normal(), s = 0;
      for (var i = 0; i < nu; i++) { var g = next.normal(); s += g * g; }
      return z / Math.sqrt(s / nu);
    };
    next.sign = function (pUp) { return next() < (pUp == null ? 0.5 : pUp) ? 1 : -1; };
    return next;
  };

  MS.linspace = function (a, b, n) {
    var out = new Array(n);
    for (var i = 0; i < n; i++) out[i] = n === 1 ? a : a + ((b - a) * i) / (n - 1);
    return out;
  };
  MS.logspace = function (a, b, n) {
    return MS.linspace(Math.log10(a), Math.log10(b), n).map(function (v) { return Math.pow(10, v); });
  };
  MS.range = function (n) { var o = new Array(n); for (var i = 0; i < n; i++) o[i] = i; return o; };
  MS.sum = function (xs) { var s = 0; for (var i = 0; i < xs.length; i++) s += xs[i]; return s; };
  MS.mean = function (xs) { return xs.length ? MS.sum(xs) / xs.length : NaN; };
  MS.variance = function (xs) {
    var n = xs.length; if (n < 2) return 0;
    var m = MS.mean(xs), s = 0;
    for (var i = 0; i < n; i++) s += (xs[i] - m) * (xs[i] - m);
    return s / (n - 1);
  };
  MS.std = function (xs) { return Math.sqrt(MS.variance(xs)); };
  MS.cumsum = function (xs) { var s = 0; return xs.map(function (v) { s += v; return s; }); };
  MS.quantile = function (xs, q) {
    var a = xs.filter(isFinite).slice().sort(function (u, v) { return u - v; });
    if (!a.length) return NaN;
    var pos = (a.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
    return a[lo] + (a[hi] - a[lo]) * (pos - lo);
  };
  MS.median = function (xs) { return MS.quantile(xs, 0.5); };
  MS.clamp = function (v, lo, hi) { return Math.max(lo, Math.min(hi, v)); };
  MS.zip = function (xs, ys) { return xs.map(function (x, i) { return [x, ys[i]]; }); };

  /* OLS y = intercept + slope * x */
  MS.linreg = function (xs, ys) {
    var n = xs.length, mx = MS.mean(xs), my = MS.mean(ys), sxx = 0, sxy = 0, syy = 0;
    for (var i = 0; i < n; i++) {
      var dx = xs[i] - mx, dy = ys[i] - my;
      sxx += dx * dx; sxy += dx * dy; syy += dy * dy;
    }
    var slope = sxy / sxx, intercept = my - slope * mx, sse = 0;
    for (var j = 0; j < n; j++) { var e = ys[j] - intercept - slope * xs[j]; sse += e * e; }
    var r2 = syy > 0 ? 1 - sse / syy : 0;
    var seSlope = n > 2 ? Math.sqrt(sse / (n - 2) / sxx) : NaN;
    return { slope: slope, intercept: intercept, r2: r2, seSlope: seSlope, n: n,
      predict: function (x) { return intercept + slope * x; } };
  };

  /* histogram -> [[binCenter, countOrDensity]], with .binWidth */
  MS.hist = function (values, opts) {
    opts = opts || {};
    var v = values.filter(isFinite);
    var lo = opts.domain ? opts.domain[0] : Math.min.apply(null, v);
    var hi = opts.domain ? opts.domain[1] : Math.max.apply(null, v);
    var bins = opts.bins || 30, w = (hi - lo) / bins || 1, counts = new Array(bins).fill(0);
    v.forEach(function (x) {
      var k = Math.floor((x - lo) / w);
      if (k === bins && x === hi) k = bins - 1;
      if (k >= 0 && k < bins) counts[k]++;
    });
    var out = counts.map(function (c, k) {
      return [lo + (k + 0.5) * w, opts.density ? c / (v.length * w) : c];
    });
    out.binWidth = w;
    return out;
  };

  /* sample autocorrelation at lags 1..maxLag -> [[lag, rho]] */
  MS.acf = function (xs, maxLag) {
    var n = xs.length, m = MS.mean(xs), c0 = 0, out = [];
    for (var i = 0; i < n; i++) c0 += (xs[i] - m) * (xs[i] - m);
    for (var k = 1; k <= maxLag; k++) {
      var c = 0;
      for (var t = 0; t + k < n; t++) c += (xs[t] - m) * (xs[t + k] - m);
      out.push([k, c / c0]);
    }
    return out;
  };
  MS.ewma = function (xs, alpha) {
    var s = null;
    return xs.map(function (v) { s = s === null ? v : alpha * v + (1 - alpha) * s; return s; });
  };
  MS.normpdf = function (x, mu, sd) {
    mu = mu || 0; sd = sd || 1;
    var z = (x - mu) / sd;
    return Math.exp(-0.5 * z * z) / (sd * Math.sqrt(2 * Math.PI));
  };
  /* W. J. Cody-style rational approximation via erfc; |err| < 1.2e-7 */
  MS.normcdf = function (x, mu, sd) {
    mu = mu || 0; sd = sd || 1;
    var z = (x - mu) / (sd * Math.SQRT2), t = 1 / (1 + 0.5 * Math.abs(z));
    var y = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 +
      t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
    return z >= 0 ? 1 - y / 2 : y / 2;
  };
  /* Acklam's inverse normal */
  MS.norminv = function (p) {
    if (p <= 0) return -Infinity; if (p >= 1) return Infinity;
    var a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
    var b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
    var c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
    var d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
    var q, r, pl = 0.02425;
    if (p < pl) { q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
    if (p > 1 - pl) { q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
    q = p - 0.5; r = q * q;
    return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  };

  /* ------------------------------------------------------------ formatting */
  var MINUS = '−';
  function fixMinus(s) { return s.replace(/^-/, MINUS); }
  function fmtFixed(v, dec) {
    if (!isFinite(v)) return '–';
    var s = Math.abs(v) >= 1000 ? v.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }) : v.toFixed(dec);
    if (/^-0(\.0+)?$/.test(s)) s = s.slice(1);
    return fixMinus(s);
  }
  function fmtSig(v, sig) {
    if (!isFinite(v)) return '–';
    if (v === 0) return '0';
    var a = Math.abs(v);
    if (a >= 1e6) return fmtSI(v);
    if (a >= 1000) return fmtFixed(v, 0);
    var dec = Math.max(0, Math.min(8, (sig || 3) - 1 - Math.floor(Math.log10(a))));
    return fmtFixed(+v.toFixed(dec), dec).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
  }
  function fmtSI(v) {
    var a = Math.abs(v), u = '', d = v;
    if (a >= 1e9) { d = v / 1e9; u = 'B'; } else if (a >= 1e6) { d = v / 1e6; u = 'M'; } else if (a >= 1e3) { d = v / 1e3; u = 'K'; }
    var s = Math.abs(d) >= 100 ? d.toFixed(0) : Math.abs(d) >= 10 ? d.toFixed(1) : d.toFixed(2);
    s = s.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
    return fixMinus(s + u);
  }
  MS.fmt = {
    num: function (v, d) { return fmtFixed(v, d == null ? 2 : d); },
    sig: function (v, s) { return fmtSig(v, s || 3); },
    si: fmtSI,
    int: function (v) { return fmtFixed(Math.round(v), 0); },
    bps: function (v, d) { return fmtFixed(v, d == null ? 1 : d) + ' bps'; },
    pct: function (v, d) { return fmtFixed(v * 100, d == null ? 1 : d) + '%'; },
    money: function (v) { return (v < 0 ? MINUS : '') + '$' + fmtSI(Math.abs(v)); },
    cents: function (v, d) { return fmtFixed(v * 100, d == null ? 1 : d) + '¢'; }
  };

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function textWidth(s, size) { return String(s).length * (size || 12) * 0.56; }
  function r2(v) { return Math.round(v * 100) / 100; }

  /* ----------------------------------------------------------------- scales */
  function niceStep(span, count) {
    var raw = span / Math.max(1, count), p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p;
    return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p;
  }
  function linTicks(d0, d1, count) {
    var step = niceStep(d1 - d0, count), out = [];
    var t0 = Math.ceil(d0 / step - 1e-9) * step;
    for (var v = t0, i = 0; v <= d1 + step * 1e-9 && i < 200; v = t0 + step * ++i) {
      out.push(Math.abs(v) < step * 1e-9 ? 0 : +v.toPrecision(12));
    }
    return { ticks: out, step: step };
  }
  function niceDomain(d0, d1, count) {
    var step = niceStep(d1 - d0, count);
    return [Math.floor(d0 / step + 1e-9) * step, Math.ceil(d1 / step - 1e-9) * step];
  }
  function logTicks(d0, d1) {
    var e0 = Math.floor(Math.log10(d0) + 1e-9), e1 = Math.ceil(Math.log10(d1) - 1e-9), dec = e1 - e0;
    var mult = dec <= 1 ? [1, 2, 5] : dec <= 3 ? [1, 3] : [1], out = [];
    for (var e = e0; e <= e1; e++) {
      for (var k = 0; k < mult.length; k++) {
        var v = +(mult[k] * Math.pow(10, e)).toPrecision(12);
        if (v >= d0 * (1 - 1e-9) && v <= d1 * (1 + 1e-9)) out.push(v);
      }
    }
    if (dec > 6) out = out.filter(function (v, i) { return i % 2 === 0; });
    return out;
  }
  function logFormat(v) {
    if (v >= 1e4) return fmtSI(v);
    if (v >= 1) return fmtFixed(v, 0);
    return String(+v.toPrecision(3));
  }
  function makeScale(type, d0, d1, r0, r1) {
    var f, inv;
    if (type === 'log') {
      var l0 = Math.log10(d0), l1 = Math.log10(d1), k = (r1 - r0) / (l1 - l0 || 1);
      f = function (v) { return r0 + (Math.log10(v) - l0) * k; };
      inv = function (p) { return Math.pow(10, l0 + (p - r0) / k); };
    } else {
      var kk = (r1 - r0) / (d1 - d0 || 1);
      f = function (v) { return r0 + (v - d0) * kk; };
      inv = function (p) { return d0 + (p - r0) / kk; };
    }
    f.invert = inv;
    return f;
  }

  /* ----------------------------------------------------------------- colors */
  function colorOf(c, idx) {
    if (c == null) c = idx + 1;
    if (typeof c === 'number') return c >= 1 && c <= 8 ? 'var(--s' + c + ')' : 'var(--muted)';
    switch (c) {
      case 'ink': return 'var(--ink)';
      case 'ink2': return 'var(--ink-2)';
      case 'muted': return 'var(--muted)';
      case 'buy': case 'bid': return 'var(--s1)';
      case 'sell': case 'ask': return 'var(--s2)';
      default: return c;
    }
  }

  /* -------------------------------------------------------------- DOM utils */
  function resolveEl(t) {
    var el = typeof t === 'string' ? document.querySelector(t) : t;
    if (!el) throw new Error('MS: element not found: ' + t);
    return el;
  }
  function h(tag, cls, text) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  }
  var uid = 0;

  function isLineLike(t) { return t === 'line' || t === 'step' || t === 'area' || t === 'band'; }

  /* nearest index in sorted numeric array */
  function nearestIdx(arr, v) {
    var lo = 0, hi = arr.length - 1;
    if (hi < 0) return -1;
    while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (arr[mid] < v) lo = mid; else hi = mid; }
    return Math.abs(arr[lo] - v) <= Math.abs(arr[hi] - v) ? lo : hi;
  }

  /* ------------------------------------------------------------------ chart */
  MS.chart = function (target, spec) {
    var root = resolveEl(target);
    root.classList.add('ms-chart');
    root.innerHTML = '';
    var head = h('div', 'ms-head');
    var readout = h('div', 'ms-readout');
    var legend = h('div', 'ms-legend');
    head.appendChild(readout); head.appendChild(legend);
    var plot = h('div', 'ms-plot');
    var tip = h('div', 'ms-tip'); tip.hidden = true;
    var foot = h('div', 'ms-foot');
    var tableBtn = h('button', 'ms-table-btn', 'Show data table');
    tableBtn.type = 'button';
    var tableBox = h('div', 'ms-table'); tableBox.hidden = true;
    foot.appendChild(tableBtn);
    root.appendChild(head); root.appendChild(plot); plot.appendChild(tip); root.appendChild(foot); root.appendChild(tableBox);

    var id = 'ms' + ++uid;
    var cur = spec || {};
    var state = null; /* layout of last render, used by hover + table */
    var lastW = 0;

    tableBtn.addEventListener('click', function () {
      tableBox.hidden = !tableBox.hidden;
      tableBtn.textContent = tableBox.hidden ? 'Show data table' : 'Hide data table';
      if (!tableBox.hidden) buildTable();
    });

    function seriesList() {
      return (cur.series || []).map(function (s, i) {
        if (!s) return null;
        var o = {}; for (var k in s) o[k] = s[k];
        o.type = s.type || 'line';
        o._i = i;
        o._color = colorOf(s.color, i);
        o.data = (s.data || []).filter(function (p) { return p && p.length >= 2; });
        return o;
      }).filter(function (s) { return s && !s.hidden; });
    }

    function render() {
      var W = Math.max(280, Math.round(plot.clientWidth || root.clientWidth || 720));
      lastW = W;
      var H = cur.height || 300;
      var narrow = W < 500;
      var fs = narrow ? 11 : 11.5;
      var xs = cur.x || {}, ys = cur.y || {};
      var series = seriesList();
      var hasBar = series.some(function (s) { return s.type === 'bar'; });
      var xType = xs.type || (hasBar && series.some(function (s) { return s.type === 'bar' && s.data.length && typeof s.data[0][0] === 'string'; }) ? 'band' : 'linear');
      var yType = ys.type || 'linear';

      /* drop invalid points for log scales */
      series.forEach(function (s) {
        s.data = s.data.filter(function (p) {
          if (xType !== 'band' && !(isFinite(p[0]))) return false;
          if (xType === 'log' && p[0] <= 0) return false;
          if (yType === 'log') {
            for (var k = 1; k < p.length; k++) if (typeof p[k] === 'number' && p[k] <= 0) return false;
          }
          return true;
        });
      });

      /* --- x domain --- */
      var cats = null, xDom;
      if (xType === 'band') {
        cats = xs.domain ? xs.domain.slice() : [];
        if (!xs.domain) series.forEach(function (s) { s.data.forEach(function (p) { if (cats.indexOf(p[0]) < 0) cats.push(p[0]); }); });
      } else if (xs.domain) {
        xDom = xs.domain.slice();
      } else {
        var xmin = Infinity, xmax = -Infinity;
        series.forEach(function (s) {
          var half = s.type === 'bar' && s.barWidth ? s.barWidth / 2 : 0;
          s.data.forEach(function (p) { if (p[0] - half < xmin) xmin = p[0] - half; if (p[0] + half > xmax) xmax = p[0] + half; });
        });
        if (!isFinite(xmin)) { xmin = 0; xmax = 1; }
        if (xmin === xmax) { xmin -= 1; xmax += 1; }
        if (xType === 'log') {
          xDom = xs.nice ? [Math.pow(10, Math.floor(Math.log10(xmin))), Math.pow(10, Math.ceil(Math.log10(xmax)))] : [xmin, xmax];
        } else {
          xDom = xs.nice ? niceDomain(xmin, xmax, 6) : [xmin, xmax];
        }
      }

      /* --- y domain --- */
      var yDom;
      if (ys.domain) {
        yDom = ys.domain.slice();
      } else {
        var ymin = Infinity, ymax = -Infinity;
        var upd = function (v) { if (typeof v === 'number' && isFinite(v)) { if (v < ymin) ymin = v; if (v > ymax) ymax = v; } };
        series.forEach(function (s) {
          s.data.forEach(function (p) {
            if (s.type === 'band') { upd(p[1]); upd(p[2]); }
            else if (s.type === 'bar' && p.length >= 3 && typeof p[2] === 'number') { upd(p[1]); upd(p[2]); }
            else upd(p[1]);
          });
        });
        (cur.annotations || []).forEach(function (a) {
          if (a.type === 'hline') upd(a.y);
          if (a.type === 'point') upd(a.y);
        });
        if (!isFinite(ymin)) { ymin = 0; ymax = 1; }
        var wantZero = ys.zero === true || (ys.zero !== false && series.some(function (s) {
          return (s.type === 'bar' && !(s.data[0] && s.data[0].length >= 3)) || s.type === 'area';
        }));
        if (wantZero && yType !== 'log') { ymin = Math.min(0, ymin); ymax = Math.max(0, ymax); }
        /* headroom for value labels printed above bar ends */
        if (yType !== 'log' && series.some(function (s) { return s.type === 'bar' && s.labels; })) {
          var span0 = (ymax - ymin) || Math.abs(ymax) || 1;
          if (ymax > 0) ymax += span0 * 0.1;
          if (ymin < 0) ymin -= span0 * 0.1;
        }
        if (ymin === ymax) { ymin -= Math.abs(ymin) * 0.1 || 1; ymax += Math.abs(ymax) * 0.1 || 1; }
        if (yType === 'log') {
          yDom = ys.nice === false ? [ymin, ymax] : [Math.pow(10, Math.floor(Math.log10(ymin))), Math.pow(10, Math.ceil(Math.log10(ymax)))];
        } else {
          var yCount0 = Math.max(3, Math.round((H - 60) / 52));
          yDom = ys.nice === false ? [ymin, ymax] : niceDomain(ymin, ymax, yCount0);
        }
      }

      /* --- y ticks + left margin --- */
      var yCount = Math.max(3, Math.round((H - 60) / 52));
      var yTicks, yFmt;
      if (yType === 'log') { yTicks = logTicks(yDom[0], yDom[1]); yFmt = ys.format || logFormat; }
      else { var lt = linTicks(yDom[0], yDom[1], ys.ticks || yCount); yTicks = lt.ticks; yFmt = ys.format || autoFmt(lt.step); }
      if (Array.isArray(ys.tickValues)) yTicks = ys.tickValues;
      var yLabels = yTicks.map(function (v) { return yFmt(v); });
      var mL = Math.max(30, Math.max.apply(null, yLabels.map(function (l) { return textWidth(l, fs); }).concat([0])) + 14);
      if (cur.marginLeft) mL = cur.marginLeft;

      var endLabeled = narrow ? [] : series.filter(function (s) { return s.label === 'end' && s.name && s.data.length; });
      var mR = 14 + (endLabeled.length ? Math.max.apply(null, endLabeled.map(function (s) { return textWidth(s.name, fs) + 8; })) : 0);
      if (cur.marginRight) mR = cur.marginRight;
      var mT = ys.label ? 28 : 14;
      var mB = 26 + (xs.label ? 20 : 0);
      var pw = Math.max(40, W - mL - mR), ph = Math.max(40, H - mT - mB);

      /* --- scales --- */
      var X, bandW = 0;
      if (xType === 'band') {
        bandW = pw / Math.max(1, cats.length);
        X = function (c) { var i = cats.indexOf(c); return mL + (i + 0.5) * bandW; };
      } else {
        X = makeScale(xType, xDom[0], xDom[1], mL, mL + pw);
      }
      var Y = makeScale(yType, yDom[0], yDom[1], mT + ph, mT);
      var yClamp = function (v) { return Math.max(mT - 4000, Math.min(mT + ph + 4000, Y(v))); };

      /* --- x ticks --- */
      var xTicks = [], xFmt;
      if (xType === 'band') {
        xTicks = cats.slice(); xFmt = xs.format || function (c) { return String(c); };
      } else if (xType === 'log') {
        xTicks = logTicks(xDom[0], xDom[1]); xFmt = xs.format || logFormat;
      } else {
        var xl = linTicks(xDom[0], xDom[1], xs.ticks || Math.max(2, Math.floor(pw / (narrow ? 70 : 92))));
        xTicks = xl.ticks; xFmt = xs.format || autoFmt(xl.step);
      }
      if (Array.isArray(xs.tickValues)) xTicks = xs.tickValues;
      var xLabelsTxt = xTicks.map(function (v) { return xFmt(v); });
      /* thin x labels if they would collide */
      var keepEvery = 1;
      if (xTicks.length > 1) {
        var maxW = Math.max.apply(null, xLabelsTxt.map(function (l) { return textWidth(l, fs); }));
        var gap = xType === 'band' ? bandW : Math.abs(X(xTicks[1]) - X(xTicks[0]));
        while (gap * keepEvery < maxW + 8 && keepEvery < xTicks.length) keepEvery++;
      }

      var clipId = id + '-clip';
      var o = [];
      o.push('<svg class="ms-svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H +
        '" role="img" tabindex="0" aria-label="' + esc(cur.ariaLabel || cur.title || 'Chart') + '">');
      o.push('<defs><clipPath id="' + clipId + '"><rect x="' + (mL - 1) + '" y="' + (mT - 6) + '" width="' + (pw + 2) + '" height="' + (ph + 12) + '"/></clipPath></defs>');

      /* grid + y ticks */
      yTicks.forEach(function (v, i) {
        var yy = r2(Y(v));
        if (yy < mT - 0.5 || yy > mT + ph + 0.5) return;
        o.push('<line class="ms-grid" x1="' + mL + '" x2="' + (mL + pw) + '" y1="' + yy + '" y2="' + yy + '"/>');
        o.push('<text class="ms-tick" x="' + (mL - 8) + '" y="' + yy + '" dy="0.32em" text-anchor="end" style="font-size:' + fs + 'px">' + esc(yLabels[i]) + '</text>');
      });
      /* zero line */
      if (yType !== 'log' && yDom[0] < 0 && yDom[1] > 0) {
        var y0 = r2(Y(0));
        o.push('<line class="ms-axis" x1="' + mL + '" x2="' + (mL + pw) + '" y1="' + y0 + '" y2="' + y0 + '"/>');
      }
      /* x axis line + labels */
      o.push('<line class="ms-axis" x1="' + mL + '" x2="' + (mL + pw) + '" y1="' + (mT + ph) + '" y2="' + (mT + ph) + '"/>');
      xTicks.forEach(function (v, i) {
        if (i % keepEvery) return;
        var xx = r2(X(v));
        if (xType !== 'band' && (xx < mL - 0.5 || xx > mL + pw + 0.5)) return;
        var anchor = 'middle';
        if (xType !== 'band') {
          var tw = textWidth(xLabelsTxt[i], fs);
          if (xx - tw / 2 < 2) anchor = 'start';
          else if (xx + tw / 2 > W - 2) anchor = 'end';
        }
        o.push('<line class="ms-axis" x1="' + xx + '" x2="' + xx + '" y1="' + (mT + ph) + '" y2="' + (mT + ph + 4) + '"/>');
        o.push('<text class="ms-tick" x="' + xx + '" y="' + (mT + ph + 17) + '" text-anchor="' + anchor + '" style="font-size:' + fs + 'px">' + esc(xLabelsTxt[i]) + '</text>');
      });
      if (xs.label) o.push('<text class="ms-axis-label" x="' + (mL + pw / 2) + '" y="' + (H - 4) + '" text-anchor="middle">' + esc(xs.label) + '</text>');
      if (ys.label) o.push('<text class="ms-axis-label" x="' + 0 + '" y="' + 13 + '" text-anchor="start">' + esc(ys.label) + '</text>');

      /* regions (behind data) */
      (cur.annotations || []).forEach(function (a) {
        if (a.type !== 'region') return;
        var x0 = X(a.x0), x1 = X(a.x1);
        var lo = Math.max(mL, Math.min(x0, x1)), hi = Math.min(mL + pw, Math.max(x0, x1));
        if (hi <= lo) return;
        o.push('<rect class="ms-region" x="' + r2(lo) + '" y="' + mT + '" width="' + r2(hi - lo) + '" height="' + ph + '"' + (a.color ? ' style="fill:' + colorOf(a.color) + ';opacity:.12"' : '') + '/>');
        if (a.label) o.push('<text class="ms-annot" x="' + r2(lo + 5) + '" y="' + (mT + 13) + '">' + esc(a.label) + '</text>');
      });

      o.push('<g clip-path="url(#' + clipId + ')">');
      var order = { band: 0, area: 1, bar: 2, line: 3, step: 3, scatter: 4 };
      var drawOrder = series.slice().sort(function (a, b) { return (order[a.type] - order[b.type]) || (a._i - b._i); });

      /* bar grouping (band x) */
      var barSeries = series.filter(function (s) { return s.type === 'bar'; });
      var barMax = cur.barMax || 24;

      drawOrder.forEach(function (s) {
        var c = s._color, d = s.data, sw = s.width || 2;
        var dash = s.dash ? ' stroke-dasharray="' + (s.dash === true ? '6 4' : s.dash) + '"' : '';
        if (s.type === 'line' || s.type === 'step') {
          var path = '', pen = false, prevY = null;
          d.forEach(function (p) {
            if (p[1] == null || !isFinite(p[1])) { pen = false; return; }
            var px = r2(X(p[0])), py = r2(yClamp(p[1]));
            if (!pen) { path += 'M' + px + ',' + py; pen = true; }
            else if (s.type === 'step') path += 'H' + px + 'V' + py;
            else path += 'L' + px + ',' + py;
            prevY = py;
          });
          o.push('<path d="' + path + '" fill="none" style="stroke:' + c + '" stroke-width="' + sw + '" stroke-linejoin="round" stroke-linecap="round"' + dash + (s.opacity ? ' opacity="' + s.opacity + '"' : '') + '/>');
          if (s.markers) d.forEach(function (p) {
            if (p[1] == null || !isFinite(p[1])) return;
            o.push('<circle cx="' + r2(X(p[0])) + '" cy="' + r2(Y(p[1])) + '" r="' + (s.r || 3.5) + '" style="fill:' + c + ';stroke:var(--surface)" stroke-width="1.5"/>');
          });
        } else if (s.type === 'area') {
          var base = s.base != null ? s.base : (yType === 'log' ? yDom[0] : Math.max(yDom[0], Math.min(yDom[1], 0)));
          var pts = d.filter(function (p) { return isFinite(p[1]); });
          if (!pts.length) return;
          var ap = 'M' + r2(X(pts[0][0])) + ',' + r2(Y(base));
          pts.forEach(function (p) { ap += 'L' + r2(X(p[0])) + ',' + r2(yClamp(p[1])); });
          ap += 'L' + r2(X(pts[pts.length - 1][0])) + ',' + r2(Y(base)) + 'Z';
          o.push('<path d="' + ap + '" style="fill:' + c + '" fill-opacity="' + (s.opacity || 0.12) + '" stroke="none"/>');
          if (s.line !== false) {
            var lp = '';
            pts.forEach(function (p, i) { lp += (i ? 'L' : 'M') + r2(X(p[0])) + ',' + r2(yClamp(p[1])); });
            o.push('<path d="' + lp + '" fill="none" style="stroke:' + c + '" stroke-width="' + sw + '" stroke-linejoin="round"' + dash + '/>');
          }
        } else if (s.type === 'band') {
          var bp = d.filter(function (p) { return isFinite(p[1]) && isFinite(p[2]); });
          if (!bp.length) return;
          var up = '', dn = '';
          bp.forEach(function (p, i) { up += (i ? 'L' : 'M') + r2(X(p[0])) + ',' + r2(yClamp(p[2])); });
          for (var i = bp.length - 1; i >= 0; i--) dn += 'L' + r2(X(bp[i][0])) + ',' + r2(yClamp(bp[i][1]));
          o.push('<path d="' + up + dn + 'Z" style="fill:' + c + '" fill-opacity="' + (s.opacity || 0.16) + '" stroke="none"/>');
        } else if (s.type === 'scatter') {
          var rr = s.r || 3.5, many = d.length > 300;
          d.forEach(function (p) {
            if (!isFinite(p[1])) return;
            o.push('<circle cx="' + r2(X(p[0])) + '" cy="' + r2(Y(p[1])) + '" r="' + rr + '" style="fill:' + c + (many ? '' : ';stroke:var(--surface)') + '" fill-opacity="' + (s.opacity || 0.8) + '"' + (many ? '' : ' stroke-width="1"') + '/>');
          });
        } else if (s.type === 'bar') {
          d.forEach(function (p) {
            var floating = p.length >= 3 && typeof p[2] === 'number';
            var v0 = floating ? p[1] : (yType === 'log' ? yDom[0] : 0), v1 = floating ? p[2] : p[1];
            if (!isFinite(v0) || !isFinite(v1)) return;
            var x0, w;
            if (xType === 'band') {
              var present = barSeries.filter(function (bs) { return bs.data.some(function (q) { return q[0] === p[0]; }); });
              var k = present.length, j = present.indexOf(s);
              var groupW = Math.min(bandW * 0.72, k * barMax + (k - 1) * 2);
              w = (groupW - (k - 1) * 2) / k;
              x0 = X(p[0]) - groupW / 2 + j * (w + 2);
            } else {
              var bwData = s.barWidth || 1;
              var xa = X(p[0] - bwData / 2), xb = X(p[0] + bwData / 2);
              w = Math.max(1, Math.abs(xb - xa) - 2);
              x0 = Math.min(xa, xb) + 1;
            }
            var ya = Y(v0), yb = Y(v1);
            if (floating) {
              var top = Math.min(ya, yb), hgt = Math.max(1, Math.abs(ya - yb));
              o.push('<rect x="' + r2(x0) + '" y="' + r2(top) + '" width="' + r2(w) + '" height="' + r2(hgt) + '" rx="2" style="fill:' + (p[3] ? colorOf(p[3]) : c) + '"/>');
            } else {
              o.push('<path d="' + barPath(x0, w, ya, yb, s.radius == null ? 4 : s.radius) + '" style="fill:' + (p[2] ? colorOf(p[2]) : c) + '"' + (s.opacity ? ' fill-opacity="' + s.opacity + '"' : '') + '/>');
            }
            if (s.labels) {
              var lv = floating ? v1 - v0 : v1;
              var txt = (s.labelFormat || ys.format || function (v) { return fmtSig(v, 3); })(lv);
              var ty = yb <= ya ? Math.min(ya, yb) - 5 : Math.max(ya, yb) + 13;
              if (floating) ty = Math.min(ya, yb) - 5;
              o.push('<text class="ms-barlabel" x="' + r2(x0 + w / 2) + '" y="' + r2(ty) + '" text-anchor="middle">' + esc(txt) + '</text>');
            }
          });
        }
      });
      o.push('</g>');

      /* annotations (above data) */
      (cur.annotations || []).forEach(function (a) {
        var col = a.color ? colorOf(a.color) : null;
        var st = col ? ' style="stroke:' + col + '"' : '';
        if (a.type === 'hline') {
          var yy = r2(Y(a.y));
          if (yy < mT - 1 || yy > mT + ph + 1) return;
          o.push('<line class="ms-ref" x1="' + mL + '" x2="' + (mL + pw) + '" y1="' + yy + '" y2="' + yy + '"' + st + (a.solid ? ' stroke-dasharray="none"' : '') + '/>');
          if (a.label) o.push('<text class="ms-annot" x="' + (a.align === 'left' ? mL + 4 : mL + pw - 4) + '" y="' + (yy - 5) + '" text-anchor="' + (a.align === 'left' ? 'start' : 'end') + '">' + esc(a.label) + '</text>');
        } else if (a.type === 'vline') {
          var xx = r2(X(a.x));
          if (xx < mL - 1 || xx > mL + pw + 1) return;
          o.push('<line class="ms-ref" x1="' + xx + '" x2="' + xx + '" y1="' + mT + '" y2="' + (mT + ph) + '"' + st + (a.solid ? ' stroke-dasharray="none"' : '') + '/>');
          if (a.label) {
            var right = xx > mL + pw * 0.72;
            o.push('<text class="ms-annot" x="' + (right ? xx - 5 : xx + 5) + '" y="' + (mT + (a.dy || 12)) + '" text-anchor="' + (right ? 'end' : 'start') + '">' + esc(a.label) + '</text>');
          }
        } else if (a.type === 'segment') {
          o.push('<line class="ms-ref" x1="' + r2(X(a.x0)) + '" y1="' + r2(Y(a.y0)) + '" x2="' + r2(X(a.x1)) + '" y2="' + r2(Y(a.y1)) + '"' + st +
            (a.solid ? ' stroke-dasharray="none"' : '') + (a.arrow ? ' marker-end="url(#dg-arrow)"' : '') + '/>');
          if (a.label) o.push('<text class="ms-annot" x="' + r2((X(a.x0) + X(a.x1)) / 2 + 6) + '" y="' + r2((Y(a.y0) + Y(a.y1)) / 2) + '">' + esc(a.label) + '</text>');
        } else if (a.type === 'text') {
          o.push('<text class="ms-annot" x="' + r2(X(a.x) + (a.dx || 0)) + '" y="' + r2(Y(a.y) + (a.dy || 0)) + '" text-anchor="' + (a.anchor || 'start') + '">' + esc(a.text) + '</text>');
        } else if (a.type === 'point') {
          var cx = r2(X(a.x)), cy = r2(Y(a.y));
          o.push('<circle cx="' + cx + '" cy="' + cy + '" r="' + (a.r || 5) + '" style="fill:' + (col || 'var(--ink)') + ';stroke:var(--surface)" stroke-width="2"/>');
          if (a.label) {
            var lx = cx + (a.dx == null ? 9 : a.dx), anchorP = a.anchor || 'start';
            if (a.anchor == null && lx + textWidth(a.label, 11.5) > W - 2) { lx = cx - 9; anchorP = 'end'; }
            o.push('<text class="ms-annot" x="' + lx + '" y="' + (cy + (a.dy == null ? -8 : a.dy)) + '" text-anchor="' + anchorP + '">' + esc(a.label) + '</text>');
          }
        }
      });

      /* end labels with light collision nudging */
      if (endLabeled.length) {
        var labs = endLabeled.map(function (s) {
          var last = null;
          for (var i = s.data.length - 1; i >= 0; i--) {
            var yv = s.type === 'band' ? s.data[i][2] : s.data[i][1];
            if (isFinite(yv)) { last = [s.data[i][0], yv]; break; }
          }
          if (!last) return null;
          var ly = Y(last[1]);
          /* a line that leaves the plot before its end gets no end label; the legend carries it */
          if (ly < mT - 1 || ly > mT + ph + 1) return null;
          return { s: s, x: X(last[0]), y: ly };
        }).filter(Boolean).sort(function (a, b) { return a.y - b.y; });
        for (var li = 1; li < labs.length; li++) if (labs[li].y - labs[li - 1].y < 13) labs[li].y = labs[li - 1].y + 13;
        labs.forEach(function (l) {
          o.push('<text class="ms-endlabel" x="' + r2(l.x + 6) + '" y="' + r2(l.y) + '" dy="0.32em" style="font-size:' + fs + 'px">' + esc(l.s.name) + '</text>');
        });
      }

      /* hover layer */
      o.push('<line class="ms-cross" x1="0" x2="0" y1="' + mT + '" y2="' + (mT + ph) + '" visibility="hidden"/>');
      o.push('<rect class="ms-hoverband" x="0" y="' + mT + '" width="0" height="' + ph + '" visibility="hidden"/>');
      o.push('<g class="ms-dots"></g>');
      o.push('<rect class="ms-overlay" x="' + mL + '" y="' + mT + '" width="' + pw + '" height="' + ph + '" fill="transparent" style="cursor:crosshair"/>');
      o.push('</svg>');

      /* replace svg */
      var old = plot.querySelector('svg');
      if (old) plot.removeChild(old);
      plot.insertAdjacentHTML('afterbegin', o.join(''));

      /* legend */
      legend.innerHTML = '';
      var legendItems = series.filter(function (s) { return s.name && s.legend !== false; });
      var showLegend = cur.legend != null ? cur.legend : legendItems.length >= 2;
      if (showLegend) legendItems.forEach(function (s) {
        var it = h('span', 'ms-legend-item');
        var key = h('span', 'ms-key ' + keyClass(s));
        if (s.type === 'line' || s.type === 'step') key.style.borderTopColor = s._color;
        else key.style.background = s._color;
        it.appendChild(key);
        it.appendChild(document.createTextNode(s.name));
        legend.appendChild(it);
      });
      /* readout */
      readout.innerHTML = '';
      (cur.readout || []).forEach(function (r) {
        var it = h('span', 'ms-ro-item');
        it.appendChild(h('span', 'ms-ro-label', r.label));
        it.appendChild(h('span', 'ms-ro-value', r.value));
        readout.appendChild(it);
      });

      foot.hidden = cur.table === false;

      state = {
        W: W, H: H, mL: mL, mT: mT, pw: pw, ph: ph, X: X, Y: Y, xType: xType, cats: cats, bandW: bandW,
        series: series, xFmt: xs.tooltipFormat || xs.format || (xType === 'band' ? String : function (v) { return fmtSig(v, 4); }),
        yFmt: ys.tooltipFormat || function (v) { return fmtSig(v, 3); }, xLabel: xs.label, yLabel: ys.label
      };
      setupHover();
      if (!tableBox.hidden) buildTable();
    }

    function keyClass(s) {
      if (s.type === 'line' || s.type === 'step') return 'ms-key-line' + (s.dash ? ' ms-key-dash' : '');
      if (s.type === 'scatter') return 'ms-key-dot';
      if (s.type === 'band') return 'ms-key-band';
      return 'ms-key-rect';
    }

    /* ------------------------------------------------------------- hover */
    function setupHover() {
      var svg = plot.querySelector('svg');
      if (!svg || cur.tooltip === false) return;
      var st = state;
      var overlay = svg.querySelector('.ms-overlay');
      var cross = svg.querySelector('.ms-cross');
      var hb = svg.querySelector('.ms-hoverband');
      var dots = svg.querySelector('.ms-dots');
      var mode = st.xType === 'band' ? 'band'
        : st.series.some(function (s) { return isLineLike(s.type) || s.type === 'bar'; }) ? 'x' : 'nearest';
      var tipSeries = st.series.filter(function (s) { return s.tooltip !== false && (mode !== 'x' || s.type !== 'scatter'); });
      var xsAll = [];
      var sortedX = {};
      if (mode === 'x') {
        var set = {};
        tipSeries.forEach(function (s) {
          var arr = s.data.map(function (p) { return p[0]; });
          var sorted = arr.every(function (v, i) { return !i || arr[i - 1] <= v; });
          sortedX[s._i] = sorted ? arr : null;
          arr.forEach(function (v) { set[v] = v; });
        });
        xsAll = Object.keys(set).map(function (k) { return set[k]; }).sort(function (a, b) { return a - b; });
        if (xsAll.length > 4000) { var step = Math.ceil(xsAll.length / 4000); xsAll = xsAll.filter(function (v, i) { return i % step === 0; }); }
      }
      var kbIndex = -1;

      function pointAtX(s, xv) {
        var arr = sortedX[s._i], idx;
        if (arr) idx = nearestIdx(arr, xv);
        else {
          var best = Infinity; idx = -1;
          s.data.forEach(function (p, i) { var dd = Math.abs(p[0] - xv); if (dd < best) { best = dd; idx = i; } });
        }
        return idx >= 0 ? s.data[idx] : null;
      }

      function show(px, py, rows, header) {
        tip.innerHTML = '';
        if (header != null) tip.appendChild(h('div', 'ms-tip-head', header));
        rows.forEach(function (r) {
          var row = h('div', 'ms-tip-row');
          var key = h('span', 'ms-key ' + (r.s ? keyClass(r.s) : 'ms-key-dot'));
          if (r.s && (r.s.type === 'line' || r.s.type === 'step')) key.style.borderTopColor = r.color; else key.style.background = r.color;
          row.appendChild(key);
          row.appendChild(h('b', null, r.value));
          if (r.name) row.appendChild(h('span', 'n', r.name));
          tip.appendChild(row);
        });
        tip.hidden = false;
        var scale = (svg.getBoundingClientRect && svg.getBoundingClientRect().width) ? svg.getBoundingClientRect().width / st.W : 1;
        var left = px * scale + 14, top = py * scale - 12;
        var tw = tip.offsetWidth || 160, th = tip.offsetHeight || 60;
        var maxW = plot.clientWidth || st.W;
        if (left + tw > maxW) left = px * scale - 14 - tw;
        if (left < 0) left = 0;
        if (top + th > (st.H * scale)) top = st.H * scale - th;
        if (top < 0) top = 0;
        tip.style.left = left + 'px'; tip.style.top = top + 'px';
      }
      function hide() {
        tip.hidden = true;
        cross.setAttribute('visibility', 'hidden');
        hb.setAttribute('visibility', 'hidden');
        dots.innerHTML = '';
      }
      function dot(cx, cy, color) {
        var c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        c.setAttribute('cx', cx); c.setAttribute('cy', cy); c.setAttribute('r', 4.5);
        c.setAttribute('style', 'fill:' + color + ';stroke:var(--surface)');
        c.setAttribute('stroke-width', 2);
        dots.appendChild(c);
      }

      function atX(xv) {
        var cx = st.X(xv);
        cross.setAttribute('x1', cx); cross.setAttribute('x2', cx); cross.setAttribute('visibility', 'visible');
        dots.innerHTML = '';
        var rows = [], ySum = 0, yN = 0;
        tipSeries.forEach(function (s) {
          var p = pointAtX(s, xv);
          if (!p) return;
          if (s.type === 'band') {
            rows.push({ s: s, color: s._color, name: s.name, value: st.yFmt(p[1]) + ' – ' + st.yFmt(p[2]) });
            return;
          }
          var floating = s.type === 'bar' && p.length >= 3 && typeof p[2] === 'number';
          var val = floating ? p[2] - p[1] : p[1];
          if (val == null || !isFinite(val)) return;
          var yy = st.Y(floating ? p[2] : p[1]);
          if (s.type !== 'bar' && yy >= st.mT - 1 && yy <= st.mT + st.ph + 1) { dot(st.X(p[0]), yy, s._color); ySum += yy; yN++; }
          rows.push({ s: s, color: s._color, name: s.name, value: (s.format || st.yFmt)(val) });
        });
        var header = (st.xLabel ? st.xLabel + ': ' : '') + st.xFmt(xv);
        show(cx, yN ? ySum / yN : st.mT + st.ph / 2, rows, header);
      }

      function atBand(ci) {
        var c = st.cats[ci];
        var x0 = st.mL + ci * st.bandW;
        hb.setAttribute('x', x0); hb.setAttribute('width', st.bandW); hb.setAttribute('visibility', 'visible');
        var rows = [];
        tipSeries.forEach(function (s) {
          s.data.forEach(function (p) {
            if (p[0] !== c) return;
            var floating = p.length >= 3 && typeof p[2] === 'number';
            var val = floating ? p[2] - p[1] : p[1];
            rows.push({ s: s, color: s._color, name: s.name, value: (s.format || st.yFmt)(val) });
          });
        });
        show(x0 + st.bandW / 2, st.mT + st.ph / 3, rows, String(c));
      }

      function nearest(px, py) {
        var best = 28 * 28, hit = null;
        tipSeries.forEach(function (s) {
          s.data.forEach(function (p) {
            var dx = st.X(p[0]) - px, dy = st.Y(p[1]) - py, dd = dx * dx + dy * dy;
            if (dd < best) { best = dd; hit = { s: s, p: p }; }
          });
        });
        dots.innerHTML = '';
        if (!hit) { hide(); return; }
        var cx = st.X(hit.p[0]), cy = st.Y(hit.p[1]);
        dot(cx, cy, hit.s._color);
        var rows = [{ s: hit.s, color: hit.s._color, name: hit.s.name, value: (hit.s.format || st.yFmt)(hit.p[1]) }];
        var header = (hit.p[2] != null && typeof hit.p[2] === 'string' ? hit.p[2] + ' · ' : '') + (st.xLabel ? st.xLabel + ': ' : '') + st.xFmt(hit.p[0]);
        show(cx, cy, rows, header);
      }

      function svgPoint(ev) {
        var r = svg.getBoundingClientRect();
        var k = r.width ? st.W / r.width : 1;
        return [(ev.clientX - r.left) * k, (ev.clientY - r.top) * k];
      }
      function onMove(ev) {
        var pt = svgPoint(ev);
        if (mode === 'x') {
          if (!xsAll.length) return;
          var xv = st.X.invert(pt[0]);
          atX(xsAll[nearestIdx(xsAll, xv)]);
        } else if (mode === 'band') {
          var ci = Math.floor((pt[0] - st.mL) / st.bandW);
          if (ci < 0 || ci >= st.cats.length) { hide(); return; }
          atBand(ci);
        } else nearest(pt[0], pt[1]);
      }
      overlay.addEventListener('pointermove', onMove);
      overlay.addEventListener('pointerdown', onMove);
      overlay.addEventListener('pointerleave', hide);

      /* keyboard: arrows step through x positions / categories */
      svg.addEventListener('keydown', function (ev) {
        var n = mode === 'x' ? xsAll.length : mode === 'band' ? st.cats.length : 0;
        if (!n) return;
        if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') {
          ev.preventDefault();
          var stride = mode === 'x' ? Math.max(1, Math.round(n / 40)) : 1;
          kbIndex = kbIndex < 0 ? Math.floor(n / 2) : MS.clamp(kbIndex + (ev.key === 'ArrowRight' ? stride : -stride), 0, n - 1);
          if (mode === 'x') atX(xsAll[kbIndex]); else atBand(kbIndex);
        } else if (ev.key === 'Escape') hide();
      });
      svg.addEventListener('blur', hide);
    }

    /* ------------------------------------------------------------- table */
    function buildTable() {
      var st = state; if (!st) return;
      tableBox.innerHTML = '';
      var MAXR = 40;
      var tbl = h('table'), thead = h('thead'), tbody = h('tbody'), trh = h('tr');
      var nonScatter = st.series.filter(function (s) { return s.type !== 'scatter'; });
      var scatters = st.series.filter(function (s) { return s.type === 'scatter'; });
      var caption = '';
      var fmtY = function (s, v) { return (s.format || st.yFmt)(v); };
      if (st.xType === 'band') {
        trh.appendChild(h('th', null, st.xLabel || 'Category'));
        nonScatter.forEach(function (s) { trh.appendChild(h('th', null, s.name || 'Series ' + (s._i + 1))); });
        st.cats.forEach(function (c) {
          var tr = h('tr'); tr.appendChild(h('td', null, String(c)));
          nonScatter.forEach(function (s) {
            var p = s.data.filter(function (q) { return q[0] === c; })[0];
            var v = p ? (p.length >= 3 && typeof p[2] === 'number' ? p[2] - p[1] : p[1]) : null;
            tr.appendChild(h('td', null, v == null ? '' : fmtY(s, v)));
          });
          tbody.appendChild(tr);
        });
      } else if (nonScatter.length) {
        var base = nonScatter[0].data.map(function (p) { return p[0]; });
        var step = Math.max(1, Math.ceil(base.length / MAXR));
        var rowsX = base.filter(function (v, i) { return i % step === 0 || i === base.length - 1; });
        if (step > 1) caption = 'Sampled ' + rowsX.length + ' of ' + base.length + ' rows.';
        trh.appendChild(h('th', null, st.xLabel || 'x'));
        nonScatter.forEach(function (s) { trh.appendChild(h('th', null, s.name || 'Series ' + (s._i + 1))); });
        rowsX.forEach(function (xv) {
          var tr = h('tr'); tr.appendChild(h('td', null, st.xFmt(xv)));
          nonScatter.forEach(function (s) {
            var best = null, bd = Infinity;
            s.data.forEach(function (p) { var dd = Math.abs(p[0] - xv); if (dd < bd) { bd = dd; best = p; } });
            var txt = '';
            if (best) {
              if (s.type === 'band') txt = fmtY(s, best[1]) + ' – ' + fmtY(s, best[2]);
              else if (s.type === 'bar' && best.length >= 3 && typeof best[2] === 'number') txt = fmtY(s, best[2] - best[1]);
              else txt = fmtY(s, best[1]);
            }
            tr.appendChild(h('td', null, txt));
          });
          tbody.appendChild(tr);
        });
      }
      if (trh.children.length) {
        thead.appendChild(trh); tbl.appendChild(thead); tbl.appendChild(tbody);
        if (caption) { var cap = h('caption', null, caption); tbl.appendChild(cap); }
        tableBox.appendChild(tbl);
      }
      scatters.forEach(function (s) {
        var t2 = h('table'), th2 = h('thead'), tb2 = h('tbody'), tr2 = h('tr');
        tr2.appendChild(h('th', null, (s.name ? s.name + ': ' : '') + (st.xLabel || 'x')));
        tr2.appendChild(h('th', null, st.yLabel || 'y'));
        th2.appendChild(tr2); t2.appendChild(th2);
        var step = Math.max(1, Math.ceil(s.data.length / MAXR));
        s.data.forEach(function (p, i) {
          if (i % step) return;
          var tr = h('tr');
          tr.appendChild(h('td', null, (typeof p[2] === 'string' ? p[2] + ' · ' : '') + st.xFmt(p[0])));
          tr.appendChild(h('td', null, fmtY(s, p[1])));
          tb2.appendChild(tr);
        });
        t2.appendChild(tb2);
        if (step > 1) t2.appendChild(h('caption', null, 'Sampled every ' + step + 'th of ' + s.data.length + ' points.'));
        tableBox.appendChild(t2);
      });
    }

    var api = {
      el: root,
      update: function (partial) {
        var next = {}; var k;
        for (k in cur) next[k] = cur[k];
        for (k in partial) next[k] = partial[k];
        cur = next;
        render();
        return api;
      },
      get spec() { return cur; }
    };

    render();
    if (typeof ResizeObserver !== 'undefined') {
      var pending = false;
      new ResizeObserver(function () {
        var w = Math.round(plot.clientWidth);
        if (!w || Math.abs(w - lastW) < 4 || pending) return;
        pending = true;
        (window.requestAnimationFrame || setTimeout)(function () { pending = false; render(); });
      }).observe(plot);
    }
    return api;
  };

  function autoFmt(step) {
    var dec = Math.max(0, Math.min(6, -Math.floor(Math.log10(step) + 1e-9)));
    return function (v) { return fmtFixed(v, dec); };
  }

  function barPath(x0, w, yBase, yVal, r) {
    var hgt = Math.abs(yBase - yVal);
    r = Math.max(0, Math.min(r, w / 2, hgt));
    var x1 = x0 + w;
    if (yVal <= yBase) {
      return 'M' + r2(x0) + ',' + r2(yBase) + 'V' + r2(yVal + r) + 'Q' + r2(x0) + ',' + r2(yVal) + ' ' + r2(x0 + r) + ',' + r2(yVal) +
        'H' + r2(x1 - r) + 'Q' + r2(x1) + ',' + r2(yVal) + ' ' + r2(x1) + ',' + r2(yVal + r) + 'V' + r2(yBase) + 'Z';
    }
    return 'M' + r2(x0) + ',' + r2(yBase) + 'V' + r2(yVal - r) + 'Q' + r2(x0) + ',' + r2(yVal) + ' ' + r2(x0 + r) + ',' + r2(yVal) +
      'H' + r2(x1 - r) + 'Q' + r2(x1) + ',' + r2(yVal) + ' ' + r2(x1) + ',' + r2(yVal - r) + 'V' + r2(yBase) + 'Z';
  }

  /* --------------------------------------------------------------- controls */
  MS.controls = function (target, defs, onChange) {
    var el = resolveEl(target);
    el.classList.add('ms-controls');
    el.innerHTML = '';
    var base = el.id || 'msctl' + ++uid;
    var values = {};
    var pending = false;
    var fire = function () {
      if (pending) return;
      pending = true;
      (window.requestAnimationFrame || setTimeout)(function () {
        pending = false;
        try { onChange(copy(values)); } catch (e) { console.error('[MS] control handler failed:', e); }
      });
    };
    defs.forEach(function (d) {
      var type = d.type || 'range';
      var cid = base + '-' + d.key;
      if (type === 'range') {
        var wrap = h('label', 'ms-ctl');
        wrap.setAttribute('for', cid);
        var lab = h('span', 'ms-ctl-label', d.label);
        var out = h('output');
        var inp = document.createElement('input');
        inp.type = 'range'; inp.id = cid;
        var toPos = d.log ? function (v) { return Math.log10(v); } : function (v) { return v; };
        var fromPos = d.log ? function (p) { return Math.pow(10, p); } : function (p) { return p; };
        inp.min = toPos(d.min); inp.max = toPos(d.max);
        inp.step = d.step != null ? d.step : (toPos(d.max) - toPos(d.min)) / 100;
        inp.value = toPos(d.value);
        var fmt = d.fmt || function (v) { return fmtSig(v, 3); };
        values[d.key] = d.value;
        out.textContent = fmt(d.value);
        inp.addEventListener('input', function () {
          var v = fromPos(parseFloat(inp.value));
          if (!d.log && d.step != null) v = +v.toFixed(10);
          values[d.key] = v; out.textContent = fmt(v); fire();
        });
        wrap.appendChild(lab); wrap.appendChild(out); wrap.appendChild(inp);
        el.appendChild(wrap);
      } else if (type === 'select') {
        var w2 = h('label', 'ms-ctl'); w2.setAttribute('for', cid);
        w2.appendChild(h('span', 'ms-ctl-label', d.label));
        w2.appendChild(h('span'));
        var sel = document.createElement('select'); sel.id = cid;
        var opts = (d.options || []).map(function (op) { return typeof op === 'object' ? op : { value: op, label: String(op) }; });
        opts.forEach(function (op, i) {
          var oe = document.createElement('option'); oe.value = String(i); oe.textContent = op.label;
          if (op.value === d.value) oe.selected = true;
          sel.appendChild(oe);
        });
        values[d.key] = d.value != null ? d.value : (opts[0] && opts[0].value);
        sel.addEventListener('change', function () { values[d.key] = opts[+sel.value].value; fire(); });
        w2.appendChild(sel);
        el.appendChild(w2);
      } else if (type === 'toggle') {
        var w3 = h('label', 'ms-ctl-toggle');
        var cb = document.createElement('input'); cb.type = 'checkbox'; cb.id = cid; cb.checked = !!d.value;
        values[d.key] = !!d.value;
        cb.addEventListener('change', function () { values[d.key] = cb.checked; fire(); });
        w3.appendChild(cb); w3.appendChild(document.createTextNode(d.label));
        el.appendChild(w3);
      } else if (type === 'button') {
        var b = h('button', 'ms-btn', d.label); b.type = 'button'; b.id = cid;
        values[d.key] = d.value != null ? d.value : 1;
        b.addEventListener('click', function () { values[d.key] = values[d.key] + 1; fire(); });
        el.appendChild(b);
      }
    });
    onChange(copy(values));
    return { values: values, el: el };
  };
  function copy(o) { var r = {}; for (var k in o) r[k] = o[k]; return r; }

  MS.interactive = function (chartSel, ctlSel, defs, specFn) {
    var chart = null;
    var res = { chart: null, values: null };
    var ctl = MS.controls(ctlSel, defs, function (v) {
      var spec = specFn(v);
      if (!chart) chart = MS.chart(chartSel, spec); else chart.update(spec);
      res.chart = chart;
    });
    res.values = ctl.values;
    return res;
  };
})();
