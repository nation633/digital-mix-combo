// Headless harness for Combo chart (EXAMPLE DATA). Renders the packaged bundle (.tmp/drop from `pbiviz package`).
//   PUPPETEER=/path/to/puppeteer-core CHROME=/usr/bin/google-chrome node test/run-harness.mjs [screenshotDir]
import { createRequire } from "module";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
const require = createRequire(import.meta.url);
const puppeteer = require(process.env.PUPPETEER || "puppeteer-core");
const here = path.dirname(fileURLToPath(import.meta.url));
const shotDir = process.argv[2] || path.join(here, "screenshots");
fs.mkdirSync(shotDir, { recursive: true });

// ---------- EXAMPLE DATA ----------
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const CAT = [...MONTHS, "YTD"];
const COLS = ["P_VOLUME", "PD_VOLUME", "FD_VOLUME"], LINES = ["TOTAL_VOLUME", "YTD_TOTAL_VOLUME"], TIPS = ["DIGITAL_SHARE"];
const seeded = s => () => (s = (s * 16807) % 2147483647) / 2147483647;
function monthly(region = "All", seed = 7, nullFrom = 99) {
  const rnd = seeded(seed);
  const rows = []; let cum = 0; const sums = { P_VOLUME: 0, PD_VOLUME: 0, FD_VOLUME: 0 };
  MONTHS.forEach((mo, i) => {
    if (i >= nullFrom) { rows.push({ cat: mo, sm: region, m: { P_VOLUME: null, PD_VOLUME: null, FD_VOLUME: null, TOTAL_VOLUME: null, YTD_TOTAL_VOLUME: null, DIGITAL_SHARE: null } }); return; }
    const p = Math.round(42000 - i * 1300 + rnd() * 6000), pd = Math.round(18000 + i * 600 + rnd() * 3000), fd = Math.round(9000 + i * 1500 + rnd() * 2500);
    const t = p + pd + fd; cum += t; sums.P_VOLUME += p; sums.PD_VOLUME += pd; sums.FD_VOLUME += fd;
    rows.push({ cat: mo, sm: region, m: { P_VOLUME: p, PD_VOLUME: pd, FD_VOLUME: fd, TOTAL_VOLUME: t, YTD_TOTAL_VOLUME: cum, DIGITAL_SHARE: (pd + fd) / t } });
  });
  const T = sums.P_VOLUME + sums.PD_VOLUME + sums.FD_VOLUME;
  rows.push({ cat: "YTD", sm: region, m: { ...sums, TOTAL_VOLUME: T, YTD_TOTAL_VOLUME: T, DIGITAL_SHARE: (sums.PD_VOLUME + sums.FD_VOLUME) / T } });
  return rows;
}
// Legend variant: one VOLUME measure split by Digital Type; TOTAL_VOLUME returns the same total in every group (ALL pattern).
function legendRows(region = "All", seed = 11) {
  const base = monthly(region, seed);
  const out = [];
  base.forEach(r => [["Physical", "P_VOLUME"], ["Partial Digital", "PD_VOLUME"], ["Fully Digital", "FD_VOLUME"]].forEach(([lg, src]) =>
    out.push({ cat: r.cat, sm: region, legend: lg, m: { VOLUME: r.m[src], TOTAL_VOLUME: r.m.TOTAL_VOLUME, YTD_TOTAL_VOLUME: r.m.YTD_TOTAL_VOLUME, DIGITAL_SHARE: r.m.DIGITAL_SHARE } })));
  return out;
}
const REGIONS = ["North", "South", "East", "West"];
const smRows = REGIONS.flatMap((rg, k) => monthly(rg, 13 + k * 5).map(r => ({ ...r, m: Object.fromEntries(Object.entries(r.m).map(([a, v]) => [a, v === null ? null : (a === "DIGITAL_SHARE" ? v : Math.round(v * (1 - k * 0.18)))])) })));
const FORMATS = { DIGITAL_SHARE: "0.0%" };
// The original YTD scenario: YTD is a special category that breaks the lines; compact K/M units.
const YTD_OBJ = { special: { specialLabels: "YTD", breakLines: true }, numbers: { displayUnits: "auto" } };
const mergeObjects = (a = {}, b = {}) => { const o = { ...a }; for (const k of Object.keys(b)) o[k] = { ...(o[k] || {}), ...b[k] }; return o; };
const baseSpec = (rows, extra = {}) => ({ rows, colMeasures: COLS, lineMeasures: LINES, tipMeasures: TIPS, formats: FORMATS, ...extra, objects: mergeObjects(YTD_OBJ, extra.objects) });

const browser = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", args: ["--no-sandbox", "--font-render-hinting=none"], headless: "new" });
const page = await browser.newPage();
await page.setViewport({ width: 1700, height: 900 });
const pageErrors = []; page.on("pageerror", e => pageErrors.push(String(e))); page.on("console", m => { if (m.type() === "error") pageErrors.push(m.text()); });
await page.goto("file://" + path.join(here, "harness.html"));
let fail = 0, pass = 0; const ok = (c, msg) => { console.log((c ? "PASS " : "FAIL ") + msg); if (c) pass++; else fail++; };
const render = (spec, vp = { width: 1100, height: 520 }, opts = {}) => page.evaluate((s, v, o) => window.render(s ? window.makeDataView(s) : null, v, o), spec, vp, opts);
const shot = async name => { const el = await page.$("#host"); await el.screenshot({ path: path.join(shotDir, name) }); console.log("  screenshot " + path.join(shotDir, name)); };
const ytdBreakCheck = r => {
  // No line path may include a vertex at the YTD column centre.
  const ytdSegs = r.segments.filter((s, i, a) => a.filter(t => t.x === s.x).length && s);
  return r.paths.every(p => { const xs = [...p.d.matchAll(/[ML]([\d.]+),/g)].map(m => +m[1]); return xs.length >= 2; });
};
const xsOfPaths = r => r.paths.map(p => [...p.d.matchAll(/[ML]([\d.]+),/g)].map(m => +m[1]));
const ytdCenter = r => { const segs = r.segments; const xs = [...new Set(segs.map(s => s.x + s.w / 2))].sort((a, b) => a - b); return xs[xs.length - 1]; };

// 1. Landing page
let r = await render(null);
ok(!!r.landing && /Combo chart/.test(r.landing), "landing page when no fields: " + (r.landing || "").slice(0, 60));
r = await render({ rows: monthly(), colMeasures: [], lineMeasures: [], formats: FORMATS });
ok(!!r.landing, "landing page when only the X-axis is bound");

// 2. Basic: 3 stacked column measures + 2 lines, Jan..Dec + YTD
r = await render(baseSpec(monthly()));
ok(r.xLabels.join(",") === CAT.join(","), "x-axis Jan..Dec + YTD: " + r.xLabels.join(","));
ok(r.segments.length === 13 * 3, `stacked segments 13 x 3 = 39 (got ${r.segments.length})`);
const ytdX = ytdCenter(r);
ok(r.segments.filter(s => Math.abs(s.x + s.w / 2 - ytdX) < 0.5).length === 3, "YTD renders as a 3-part stacked column");
ok(r.paths.length === 2 && xsOfPaths(r).every(xs => xs.length === 12 && xs.every(x => Math.abs(x - ytdX) > 1)), "both lines stop at Dec and never touch YTD (" + xsOfPaths(r).map(x => x.length).join("/") + " vertices)");
ok(r.paths[1].dash === "7 5", "second line dashed by default");
ok(r.legend.join("|") === "P_VOLUME|PD_VOLUME|FD_VOLUME|TOTAL_VOLUME|YTD_TOTAL_VOLUME", "legend lists column + line series: " + r.legend.join("|"));
ok(r.overlaps.length === 0, "no overlapping data labels: " + JSON.stringify(r.overlaps.slice(0, 5)));
ok(r.outside === 0, "no text outside the visual (" + r.outside + ")");
ok(!r.nan, "no NaN / undefined in SVG attributes");
ok(r.families.every(f => f === "Calibri"), "default font family Calibri: " + r.families.join(","));
ok(r.segments.some(s => s.fill === "#006341"), "corporate green #006341 used for the first column series");
ok(r.labels.some(l => /dmc-total/.test(l.cls)) && r.labels.some(l => /dmc-linelabel/.test(l.cls)), "stack totals and line labels drawn");
ok(r.errors.length === 0, "no render errors " + JSON.stringify(r.errors));
await shot("v11_01_basic.png");

// 3. Tooltips (host.tooltipService) incl. the Tooltips well
const ttFor = async sel => page.evaluate(s => { window.__log.tooltip = []; const el = document.querySelectorAll(s)[0]; el.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, clientX: 100, clientY: 100 })); const t = window.__log.tooltip.find(x => x[0] === "show"); return t ? t[1] : null; }, sel);
let tt = await ttFor("rect.dmc-seg");
ok(tt && tt.dataItems.some(d => d.displayName === "Month_Name" && d.value === "Jan") && tt.dataItems.some(d => d.displayName === "P_VOLUME") && tt.dataItems.some(d => d.displayName === "DIGITAL_SHARE" && /%$/.test(d.value)) && tt.identities.length === 1,
  "column tooltip: category, measure, column total, extra tooltip field (" + (tt ? tt.dataItems.map(d => d.displayName + "=" + d.value).join("; ") : "none") + ")");
tt = await ttFor("circle.dmc-hit");
ok(tt && tt.dataItems.some(d => d.displayName === "TOTAL_VOLUME"), "line tooltip shows the line measure");
tt = await ttFor(".dmc-xaxis text.dmc-clickable");
ok(tt && tt.dataItems.length >= 6, "category tooltip lists every series (" + (tt ? tt.dataItems.length : 0) + " items)");

// 4. Selection + context menu
const sel = await page.evaluate(() => {
  const segs = document.querySelectorAll("rect.dmc-seg");
  segs[0].dispatchEvent(new MouseEvent("click", { bubbles: true }));
  return new Promise(res => setTimeout(() => { const a = window.__log.select.slice(); const dim = [...segs].filter(s => s.getAttribute("opacity") === "0.35").length;
    segs[5].dispatchEvent(new MouseEvent("click", { bubbles: true, ctrlKey: true }));
    setTimeout(() => { const b = window.__log.select.slice(); const dim2 = [...segs].filter(s => s.getAttribute("opacity") === "0.35").length;
      document.querySelector(".dmc").dispatchEvent(new MouseEvent("click", { bubbles: true }));
      setTimeout(() => { const dim3 = [...segs].filter(s => s.getAttribute("opacity") === "0.35").length;
        segs[2].dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 50, clientY: 60 }));
        document.querySelector(".dmc").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 5, clientY: 5 }));
        res({ a, dim, b, dim2, dim3, clear: window.__log.clear, ctx: window.__log.context }); }, 30); }, 30); }, 30));
});
ok(sel.a.length === 1 && sel.a[0].multi === false && sel.dim > 0, `click selects one column (dims ${sel.dim} others)`);
ok(sel.b.length === 2 && sel.b[1].multi === true && sel.dim2 < sel.dim, "ctrl+click multi-selects");
ok(sel.clear === 1 && sel.dim3 === 0, "click on empty space clears the selection");
ok(sel.ctx.length === 2 && !!sel.ctx[0].key && sel.ctx[1].key === null, "context menu on a column (with identity) and on the background");
const xsel = await page.evaluate(() => { window.__log.select = []; document.querySelectorAll(".dmc-xaxis text.dmc-clickable")[3].dispatchEvent(new MouseEvent("click", { bubbles: true })); return new Promise(res => setTimeout(() => res({ s: window.__log.select, lit: [...document.querySelectorAll("rect.dmc-seg")].filter(s => s.getAttribute("opacity") !== "0.35").length }), 30)); });
ok(xsel.s.length === 1 && xsel.lit === 3, "clicking an x-axis label selects that category (3 segments stay lit)");

// 5. Column legend bound (one measure split by legend; lines identical per group -> auto aggregation keeps the total)
r = await render({ rows: legendRows(), colMeasures: ["VOLUME"], lineMeasures: LINES, tipMeasures: TIPS, legendName: "Digital_Type", formats: FORMATS, objects: YTD_OBJ });
ok(r.segments.length === 39, "legend: 13 x 3 legend segments (" + r.segments.length + ")");
ok(r.legend.slice(0, 3).join("|") === "Physical|Partial Digital|Fully Digital", "legend shows legend values: " + r.legend.slice(0, 3).join("|"));
ok(new Set(r.segments.map(s => s.fill)).size === 3, "one colour per legend value");
const totLegend = await page.evaluate(() => { const t = window.__log; return null; });
const lineVals = await page.evaluate(() => [...document.querySelectorAll("text.dmc-linelabel")].map(t => t.textContent));
ok(r.paths.length === 2 && xsOfPaths(r).every(xs => xs.length === 12), "legend: lines still break at YTD and are not split per legend value");
ok(r.overlaps.length === 0 && !r.nan && r.errors.length === 0, "legend: no overlaps / NaN / errors " + JSON.stringify(r.overlaps));
const fm = await page.evaluate(() => { const m = window.visual.getFormattingModel(); const card = m.cards.find(c => c.displayName === "Column colours"); const lc = m.cards.find(c => c.displayName === "Line colours & styles");
  const count = c => c ? c.groups.reduce((n, g) => n + g.slices.length, 0) : 0; return { cards: m.cards.map(c => c.displayName), col: count(card), line: count(lc) }; });
ok(fm.col === 3 && fm.line === 4, `format pane: 3 legend colour pickers, 2 line colour + 2 style pickers (${fm.col}/${fm.line})`);
await shot("v11_02_legend.png");
// Legend + additive line (values differ per group -> summed)
const addRows = legendRows().map(r => ({ ...r, m: { ...r.m, TOTAL_VOLUME: r.m.VOLUME } }));
r = await render({ rows: addRows, colMeasures: ["VOLUME"], lineMeasures: ["TOTAL_VOLUME"], legendName: "Digital_Type", formats: FORMATS, objects: YTD_OBJ });
const grab = sel => page.evaluate(s => [...document.querySelectorAll(s)].map(t => t.firstChild ? t.firstChild.nodeValue : ""), sel);
const totalsShown = await grab("text.dmc-total"), dupLines = await grab("text.dmc-linelabel");
ok(totalsShown.length === 13 && dupLines.length === 0, "line label equal to the stack total is not repeated");
await render({ rows: addRows, colMeasures: ["VOLUME"], lineMeasures: ["TOTAL_VOLUME"], legendName: "Digital_Type", formats: FORMATS, objects: mergeObjects(YTD_OBJ, { columnLabels: { showTotals: false } }) });
const lineOnly = await grab("text.dmc-linelabel");
ok(lineOnly.length >= 12 && lineOnly.every(v => totalsShown.includes(v)), "legend: additive line measure is summed across legend groups (line label = stack total) " + JSON.stringify({ totalsShown, lineOnly }));

// 6. Small multiples (shared and independent axes)
r = await render(baseSpec(smRows, { smName: "Region" }), { width: 1300, height: 760 });
ok(r.panels === 4, "small multiples: 4 panels (" + r.panels + ")");
ok(r.segments.length === 4 * 39, "small multiples: 39 segments per panel");
ok(r.paths.length === 8 && xsOfPaths(r).every(xs => xs.length === 12), "small multiples: every panel's lines break at YTD");
const ticksByPanel = await page.evaluate(() => [...document.querySelectorAll(".dmc-panel")].map(p => [...p.querySelectorAll(".dmc-grid text")].map(t => (t.firstChild && t.firstChild.nodeType === 3 ? t.firstChild.nodeValue : "")).join(",")));
ok(new Set(ticksByPanel).size === 1, "shared y-axis: same ticks in every panel");
ok(r.overlaps.length === 0 && r.outside === 0 && !r.nan, "small multiples: no overlaps / clipping / NaN");
await shot("v11_03_small_multiples_shared.png");
r = await render(baseSpec(smRows, { smName: "Region", objects: { smallMultiples: { scale: "independent", columns: 2 } } }), { width: 1300, height: 760 });
const ticksInd = await page.evaluate(() => [...document.querySelectorAll(".dmc-panel")].map(p => [...p.querySelectorAll(".dmc-grid text")].map(t => (t.firstChild && t.firstChild.nodeType === 3 ? t.firstChild.nodeValue : "")).join(",")));
ok(new Set(ticksInd).size > 1, "independent y-axes differ per panel");
await shot("v11_04_small_multiples_independent.png");
r = await render({ rows: REGIONS.flatMap((rg, k) => legendRows(rg, 30 + k)), colMeasures: ["VOLUME"], lineMeasures: LINES, legendName: "Digital_Type", smName: "Region", formats: FORMATS, objects: YTD_OBJ }, { width: 1300, height: 760 });
ok(r.panels === 4 && r.segments.length === 4 * 39 && r.paths.length === 8 && r.overlaps.length === 0, "legend + small multiples together");
await shot("v11_05_legend_small_multiples.png");

// 7. Nulls (future months blank + a blank segment) -> gaps, no NaN
const nullRows = monthly("All", 21, 9); nullRows[2].m.PD_VOLUME = null; nullRows[4].m.TOTAL_VOLUME = null;
r = await render(baseSpec(nullRows));
ok(!r.nan && r.errors.length === 0, "nulls: no NaN, no errors");
ok(r.segments.length === 9 * 3 - 1 + 3, "nulls: blank segments are skipped (" + r.segments.length + ")");
ok(r.paths.length === 3, "nulls: TOTAL_VOLUME breaks at the blank month, both lines end at Sep (" + xsOfPaths(r).map(x => x.length).join("/") + ")");
await shot("v11_06_nulls.png");

// 8. YTD label configurable + case-insensitive
const ytdLower = monthly().map(x => x.cat === "YTD" ? { ...x, cat: "ytd" } : x);
r = await render(baseSpec(ytdLower));
ok(xsOfPaths(r).every(xs => xs.length === 12), "YTD detection is case-insensitive ('ytd')");
const fy = monthly().map(x => x.cat === "YTD" ? { ...x, cat: "Full Year" } : x);
r = await render(baseSpec(fy));
ok(xsOfPaths(r).every(xs => xs.length === 13), "a different label is not treated as YTD by default");
r = await render(baseSpec(fy, { objects: { special: { specialLabels: "full year" } } }));
ok(xsOfPaths(r).every(xs => xs.length === 12), "YTD label text setting ('full year') breaks the lines there");
r = await render(baseSpec(monthly(), { objects: { special: { breakLines: false } } }));
ok(xsOfPaths(r).every(xs => xs.length === 13), "'Break lines at YTD' off connects through YTD");
r = await render(baseSpec(monthly(), { objects: { special: { lineMode: "point" } } }));
ok(xsOfPaths(r).every(xs => xs.length === 12) && r.markers === 26, "YTD as unconnected marker: lines still break, YTD points drawn alone");
r = await render(baseSpec(monthly(), { objects: { special: { ownScale: true } } }));
const own = await page.evaluate(() => { const s = [...document.querySelectorAll("rect.dmc-seg")]; const byX = {}; s.forEach(r => { const k = r.getAttribute("x"); byX[k] = (byX[k] || 0) + +r.getAttribute("height"); }); return Object.values(byX); });
ok(Math.max(...own.slice(0, 12)) > own[12] * 0.5, "YTD own scale keeps monthly columns tall");
ok(r.overlaps.length === 0, "YTD own scale: no label overlaps " + JSON.stringify(r.overlaps));
await shot("v11_07_ytd_own_scale.png");

// 9. Secondary axis, gridlines, axis titles, display units
r = await render(baseSpec(monthly(), { objects: { yAxis: { lineAxis: "secondary", showTitle: true }, xAxis: { showTitle: true } } }));
ok(r.yLabels.some(l => l.anchor === "start"), "secondary axis labels on the right");
ok(r.overlaps.length === 0 && r.outside === 0, "secondary axis: no overlaps / clipping " + JSON.stringify([r.overlaps, r.outside]));
await shot("v11_08_secondary_axis_titles.png");
// Auto line axis: decided per line.
const rightTicks = () => page.evaluate(() => [...document.querySelectorAll(".dmc-grid text")].filter(t => t.getAttribute("text-anchor") === "start").length);
r = await render(baseSpec(monthly()));
ok(await rightTicks() === 0, "auto axis, shared YTD scale: both lines on the primary axis (single axis)");
r = await render(baseSpec(monthly(), { objects: { special: { ownScale: true } } }));
const ownAxis = await rightTicks();
const totY = await page.evaluate(() => { const p = document.querySelectorAll("path.dmc-line")[0]; const tops = [...document.querySelectorAll("text.dmc-total")]; return { path: p && p.getBBox().y, top: Math.min(...tops.map(t => t.getBBox().y)) }; });
ok(ownAxis > 0 && totY.path > totY.top, "auto axis, YTD own scale: YTD_TOTAL moves right, TOTAL stays on the column axis " + JSON.stringify(totY));
r = await render(baseSpec(monthly(), { objects: { numbers: { displayUnits: "none", autoDecimals: false, decimals: 0 } } }));
ok(r.labels.some(l => /^\d{1,3}(,\d{3})+$/.test(l.t)), "display units None shows full numbers with separators");
r = await render(baseSpec(monthly(), { objects: { numbers: { displayUnits: "M", autoDecimals: false, decimals: 2 } } }));
ok(r.labels.every(l => /M$/.test(l.t)), "display units Millions");
r = await render(baseSpec(monthly(), { objects: { yAxis: { showGridlines: false } } }));
const gl = await page.evaluate(() => document.querySelectorAll(".dmc-grid line").length);
ok(gl === 0, "gridlines toggle off");

// 10. Fonts: global family, per-area override, sizes, bold/italic
r = await render(baseSpec(monthly(), { objects: { text: { globalFontFamily: "Georgia" } } }));
ok(r.families.every(f => f === "Georgia"), "global font family applies everywhere: " + r.families.join(","));
r = await render(baseSpec(monthly(), { objects: { text: { globalFontFamily: "Georgia" }, xAxis: { xOverrideFont: true, xFontFamily: "Courier New", xFontSize: 14, xBold: true, xItalic: true } } }));
const xf = await page.evaluate(() => { const t = document.querySelector(".dmc-xaxis text"); return [t.getAttribute("font-family"), t.getAttribute("font-size"), t.getAttribute("font-weight"), t.getAttribute("font-style")]; });
ok(/^Courier New/.test(xf[0]) && xf[1] === "14" && xf[2] === "700" && xf[3] === "italic" && r.families.includes("Georgia"), "per-area font (X-axis) overrides global: " + xf.join(" | "));
r = await render(baseSpec(monthly(), { objects: { legend: { legendFontFamily: "Verdana" } } }));
ok(r.families.includes("Verdana") && r.families.includes("Calibri"), "picking a non-Calibri family on a card overrides global automatically");

// 11. Colours per series, line width, markers, column gap, legend position
r = await render(baseSpec(monthly(), { measureObjects: { P_VOLUME: { columnColors: { fill: { solid: { color: "#123456" } } } }, TOTAL_VOLUME: { lineColors: { fill: { solid: { color: "#654321" } }, style: "dotted" } } }, objects: { lines: { lineWidth: 4, showMarkers: false }, columns: { columnGap: 10 }, legend: { position: "right" } } }));
ok(r.segments.some(s => s.fill === "#123456"), "per-series column colour from the format pane");
ok(r.paths[0].stroke === "#654321" && r.paths[0].dash === "2 4", "per-series line colour + style");
ok(r.markers === 0, "markers toggle off");
const wGap = r.segments[0].w;
r = await render(baseSpec(monthly(), { objects: { columns: { columnGap: 60 } } }));
ok(r.segments[0].w < wGap, `column gap changes column width (${wGap.toFixed(1)} -> ${r.segments[0].w.toFixed(1)})`);
for (const pos of ["bottom", "left"]) { r = await render(baseSpec(monthly(), { objects: { legend: { position: pos } } })); ok(r.legend.length === 5 && r.overlaps.length === 0 && r.outside === 0, "legend position " + pos + " " + JSON.stringify(r.overlaps)); }
r = await render(baseSpec(monthly(), { objects: { columnLabels: { show: false }, lineLabels: { show: false } } }));
ok(r.labels.length === 0, "data labels toggles off");

// 12. Responsive sizes
for (const [w, h] of [[360, 240], [640, 360], [1600, 700]]) {
  r = await render(baseSpec(monthly()), { width: w, height: h });
  ok(r.overlaps.length === 0 && r.outside === 0 && !r.nan && r.errors.length === 0 && r.segments.length === 39, `responsive ${w}x${h}: no overlaps / clipping / NaN ` + JSON.stringify([r.overlaps, r.outside]));
  if (w === 360) await shot("v11_09_small_360x240.png");
}

// 13. High contrast
r = await render(baseSpec(monthly()), { width: 1100, height: 520 }, { hc: true });
ok(r.segments.every(s => s.fill === "#000000") && r.paths.every(p => p.stroke === "#FFFF00"), "high contrast: background fills, foreground strokes");
await shot("v11_10_high_contrast.png");


// =====================================================================================
// v1.1 general-purpose scenarios (EXAMPLE DATA). No special categories unless a scenario sets them.
// =====================================================================================
const grabText = sel => page.evaluate(s => [...document.querySelectorAll(s)].map(t => t.firstChild && t.firstChild.nodeType === 3 ? t.firstChild.nodeValue : ""), sel);
const plain = (rows, extra = {}) => ({ rows, formats: {}, ...extra });
const clean = (r, label) => ok(r.overlaps.length === 0 && r.outside === 0 && !r.nan && r.errors.length === 0, `${label}: no overlaps / clipping / NaN / errors ${JSON.stringify([r.overlaps.slice(0, 3), r.outside, r.errors])}`);
const colXs = r => [...new Set(r.segments.map(s => Math.round((s.x + s.w / 2) * 10) / 10))].sort((a, b) => a - b);

// --- S1. Sales by region: text categories, clustered columns, currency format --------------------
const REG5 = ["North", "South", "East", "West", "Central"];
const salesRows = REG5.map((rg, i) => ({ cat: rg, m: { Sales_2025: 820000 + i * 95000, Sales_2026: 905000 + i * 71000 - (i === 3 ? 160000 : 0), Target: 950000 } }));
const SALES_FMT = { Sales_2025: "$#,0", Sales_2026: "$#,0", Target: "$#,0" };
r = await render(plain(salesRows, { colMeasures: ["Sales_2025", "Sales_2026"], lineMeasures: ["Target"], formats: SALES_FMT, catNames: ["Region"], objects: { columns: { mode: "clustered" } } }));
ok(r.xLabels.join(",") === REG5.join(","), "S1 sales by region: text categories in the order Power BI sends: " + r.xLabels.join(","));
ok(r.segments.length === 10, "S1 clustered: 5 regions x 2 measures = 10 bars (" + r.segments.length + ")");
const byCat = {}; r.segments.forEach((s, i) => { const k = Math.floor(i / 2); (byCat[k] = byCat[k] || []).push(s); });
ok(Object.values(byCat).every(([a, b]) => b.x > a.x + a.w - 0.5 && Math.abs(a.y + a.h - (b.y + b.h)) < 0.6), "S1 clustered: bars sit side by side on one baseline");
ok(r.paths.length === 1 && xsOfPaths(r)[0].length === 5, "S1 no special categories: the line runs through all 5 regions (no break)");
ok(r.yLabels.some(l => /^\$/.test(l.t)) && r.labels.some(l => /^\$[\d,]+$/.test(l.t)), "S1 uses each measure's own currency format: " + r.yLabels.slice(0, 3).map(l => l.t).join(" "));
ok(!r.labels.some(l => /dmc-total/.test(l.cls)), "S1 clustered mode has no stack totals");
ok(r.legend.join("|") === "Sales_2025|Sales_2026|Target", "S1 legend lists measure names: " + r.legend.join("|"));
clean(r, "S1");
await shot("v11_s1_sales_clustered_currency.png");
r = await render(plain(salesRows, { colMeasures: ["Sales_2025", "Sales_2026"], lineMeasures: ["Target"], formats: SALES_FMT, catNames: ["Region"], objects: { columns: { mode: "clustered" }, numbers: { displayUnits: "M" } } }));
ok(r.labels.some(l => /^\$[\d.]+M$/.test(l.t)), "S1 display-units override keeps the currency symbol: " + r.labels.slice(0, 3).map(l => l.t).join(" "));
r = await render(plain(salesRows, { colMeasures: ["Sales_2025", "Sales_2026"], lineMeasures: ["Target"], formats: SALES_FMT, catNames: ["Region"], objects: { columns: { mode: "stacked" } } }));
ok(r.segments.length === 10 && new Set(r.segments.map(s => Math.round(s.x))).size === 5, "S1 switching to stacked: same data, 5 stacked columns");

// --- S2. Daily dates over 90 days: many categories --------------------------------------------------
const days = []; for (let d = 0; d < 90; d++) days.push(new Date(Date.UTC(2026, 0, 1 + d)).toISOString().slice(0, 10));
const dayRows = days.map((d, i) => ({ cat: d, m: { Orders: Math.round(900 + 260 * Math.sin(i / 9) + (i * 3) % 70), Avg7: Math.round(950 + 180 * Math.sin((i - 3) / 9)) } }));
const dayBase = { catType: "date", catFormat: "d MMM", catNames: ["Day"], colMeasures: ["Orders"], lineMeasures: ["Avg7"] };
r = await render(plain(dayRows, dayBase), { width: 1000, height: 460 });
ok(r.segments.length === 90, "S2 90 daily dates: one column per day (" + r.segments.length + ")");
ok(r.xLabels.length >= 6 && r.xLabels.length < 60 && r.xLabels[0] === "1 Jan", "S2 many categories: labels are thinned (" + r.xLabels.length + " shown, first '" + r.xLabels[0] + "') and use the date format");
ok(r.paths.length === 1 && xsOfPaths(r)[0].length === 90, "S2 line has 90 points");
ok(r.xTexts.some(t => t.rot), "S2 thinned date labels rotate when they cannot fit flat");
clean(r, "S2");
await shot("v11_s2_daily_dates_90.png");
// continuous (to-scale) axis: a missing stretch leaves a visible gap; categorical closes it
const gapRows = dayRows.filter((_, i) => i < 30 || i > 41);
r = await render(plain(gapRows, { ...dayBase, objects: { xAxis: { axisType: "continuous" } } }), { width: 1000, height: 460 });
let xs = colXs(r), minGap = Math.min(...xs.slice(1).map((x, i) => x - xs[i])), maxGap = Math.max(...xs.slice(1).map((x, i) => x - xs[i]));
ok(maxGap > minGap * 10, `S2 continuous axis: missing days leave a to-scale gap (${maxGap.toFixed(1)}px vs ${minGap.toFixed(1)}px)`);
await shot("v11_s2_continuous_gap.png");
r = await render(plain(gapRows, { ...dayBase }), { width: 1000, height: 460 });
xs = colXs(r); minGap = Math.min(...xs.slice(1).map((x, i) => x - xs[i])); maxGap = Math.max(...xs.slice(1).map((x, i) => x - xs[i]));
ok(maxGap < minGap * 1.05, "S2 categorical axis: equal spacing (gap closed)");
r = await render(plain(dayRows, { ...dayBase, objects: { xAxis: { crowded: "scroll", minStep: 24 } } }), { width: 800, height: 420 });
ok(r.scroll.sw > r.scroll.cw + 100 && r.scroll.ov === "auto", `S2 scroll mode: chart is wider than the visual and scrolls (${r.scroll.sw} > ${r.scroll.cw})`);
ok(r.xLabels.length >= 40, "S2 scroll mode shows far more labels (" + r.xLabels.length + ")");
await shot("v11_s2_scroll_mode.png");
// numeric categories
const numRows = [1, 2, 3, 4, 5, 8, 12].map(n => ({ cat: n, m: { Units: 100 + n * 13 } }));
r = await render(plain(numRows, { catType: "number", catNames: ["Week"], colMeasures: ["Units"], lineMeasures: [], objects: { xAxis: { axisType: "continuous" } } }));
ok(r.xLabels.join(",") === "1,2,3,4,5,8,12", "S2 numeric categories keep their value as label: " + r.xLabels.join(","));
xs = colXs(r); ok(xs[6] - xs[5] > (xs[1] - xs[0]) * 3.5, "S2 numeric continuous axis places 8 -> 12 to scale");

// --- S3. Percentages, lines only -----------------------------------------------------------------------
const pctRows = MONTHS.map((mo, i) => ({ cat: mo, m: { Conversion: 0.41 + 0.012 * i + (i % 3) * 0.004, Retention: 0.86 - 0.006 * i, Churn: 0.05 + (i % 4) * 0.004 } }));
const PCT = { Conversion: "0.0%", Retention: "0.0%", Churn: "0.0%" };
r = await render(plain(pctRows, { colMeasures: [], lineMeasures: ["Conversion", "Retention", "Churn"], formats: PCT }));
ok(r.segments.length === 0 && r.paths.length === 3 && !r.landing, "S3 lines only: no columns drawn, 3 lines (landing page not shown)");
ok(r.yLabels.length > 3 && r.yLabels.every(l => /%$/.test(l.t)) && r.labels.every(l => /^\d+(\.\d)?%$/.test(l.t)), "S3 percentage format on axis and labels: " + r.yLabels.slice(0, 4).map(l => l.t).join(" ") + " / " + r.labels.slice(0, 2).map(l => l.t).join(" "));
ok(r.yLabels.every(l => l.anchor !== "start"), "S3 lines-only: single (left) axis");
clean(r, "S3");
await shot("v11_s3_percent_lines_only.png");
r = await render(plain(pctRows, { colMeasures: [], lineMeasures: ["Conversion", "Retention"], formats: PCT, objects: { lines: { area: true, smooth: true, areaOpacity: 25 }, lineLabels: { show: false } } }));
ok(r.areas === 2 && r.paths.every(p => /C/.test(p.d)), "S3 area fill (2 areas) + smoothing (curved paths)");
await shot("v11_s3_area_smooth.png");
r = await render(plain(pctRows, { colMeasures: ["Conversion"], lineMeasures: ["Retention"], formats: PCT, objects: { columns: { mode: "clustered" } } }));
ok(r.segments.length === 12 && r.paths.length === 1, "columns + lines both optional: columns only+1 line");
r = await render(plain(pctRows, { colMeasures: ["Conversion", "Churn"], lineMeasures: [], formats: PCT }));
ok(r.segments.length === 24 && r.paths.length === 0 && !r.landing, "S3 columns only: no lines drawn");

// --- S4. Negative profit ---------------------------------------------------------------------------------
const profitRows = MONTHS.map((mo, i) => ({ cat: mo, m: { Retail: Math.round(40000 * Math.sin(i / 2.3) + 5000), Online: Math.round(-30000 + 6000 * i - (i % 5) * 4000), Wholesale: Math.round(15000 * Math.cos(i / 1.7)) } }));
const PROFIT_FMT = { Retail: "$#,0;($#,0)", Online: "$#,0;($#,0)", Wholesale: "$#,0;($#,0)" };
const negCheck = async () => page.evaluate(() => {
  const base = +document.querySelector(".dmc-xaxis line:last-child").getAttribute("y1");
  const segs = [...document.querySelectorAll("rect.dmc-seg")].map(r => ({ y: +r.getAttribute("y"), h: +r.getAttribute("height") }));
  return { n: segs.length, bad: segs.filter(s => !(s.y + s.h <= base + 0.8 || s.y >= base - 0.8)).length, below: segs.filter(s => s.y >= base - 0.8).length, above: segs.filter(s => s.y + s.h <= base + 0.8).length, base };
});
r = await render(plain(profitRows, { colMeasures: ["Retail", "Online", "Wholesale"], lineMeasures: [], formats: PROFIT_FMT, catNames: ["Month"], objects: { numbers: { displayUnits: "auto" } } }));
let neg = await negCheck();
ok(neg.bad === 0 && neg.below > 3 && neg.above > 3, `S4 stacked negatives: positives above and negatives below the zero baseline (${neg.above} up / ${neg.below} down, ${neg.bad} straddling)`);
ok(r.yLabels.some(l => /^-|\(|−/.test(l.t)) && r.yLabels.some(l => /^0$|^\$?0$/.test(l.t)), "S4 axis shows a zero tick and negative values: " + r.yLabels.map(l => l.t).join(" "));
clean(r, "S4 stacked");
await shot("v11_s4_negative_stacked.png");
r = await render(plain(profitRows, { colMeasures: ["Retail", "Online", "Wholesale"], lineMeasures: [], formats: PROFIT_FMT, objects: { columns: { mode: "clustered" } } }));
neg = await negCheck();
ok(neg.bad === 0 && neg.below > 3, "S4 clustered negatives hang below the baseline");
clean(r, "S4 clustered");
const allNeg = MONTHS.map((mo, i) => ({ cat: mo, m: { Loss: -5000 - i * 900, Loss2: -2000 - (i % 4) * 700 } }));
r = await render(plain(allNeg, { colMeasures: ["Loss", "Loss2"], lineMeasures: [], formats: {} }));
neg = await negCheck();
ok(neg.bad === 0 && neg.above === 0 && neg.n === 24 && r.yLabels.some(l => /^0$/.test(l.t)), "S4 all-negative data: columns hang from a zero baseline at the top");
await shot("v11_s4_all_negative.png");
r = await render(plain(profitRows, { colMeasures: [], lineMeasures: ["Retail", "Online"], formats: PROFIT_FMT, objects: { lines: { area: true } } }));
ok(r.areas === 2 && r.yLabels.some(l => /\(|-/.test(l.t)), "S4 lines with negative values + area fill to the baseline");

// --- S5. 100% stacked ------------------------------------------------------------------------------------------
r = await render(baseSpec(monthly(), { objects: { columns: { mode: "stacked100" }, special: { specialLabels: "", breakLines: false }, lines: {} }, lineMeasures: [] }));
const heights = await page.evaluate(() => { const by = {}; document.querySelectorAll("rect.dmc-seg").forEach(r => { const k = Math.round(+r.getAttribute("x")); by[k] = (by[k] || 0) + +r.getAttribute("height"); }); return Object.values(by); });
ok(heights.length === 13 && Math.max(...heights) - Math.min(...heights) < 1.5, `S5 100% stack: every column fills the full height (${Math.min(...heights).toFixed(1)}..${Math.max(...heights).toFixed(1)}px)`);
ok(r.yLabels[r.yLabels.length - 1].t === "100%" || r.yLabels.some(l => l.t === "100%"), "S5 y-axis in percent up to 100%: " + r.yLabels.map(l => l.t).join(" "));
ok(r.labels.some(l => /dmc-seglabel/.test(l.cls) && /%$/.test(l.t)), "S5 segment labels show the share %");
ok(r.labels.some(l => /dmc-total/.test(l.cls)), "S5 totals above 100% columns show the actual total");
clean(r, "S5");
await shot("v11_s5_stacked100.png");
const tt100 = await ttFor("rect.dmc-seg");
ok(tt100 && tt100.dataItems.some(d => d.displayName === "Share of column" && /%$/.test(d.value)), "S5 tooltip includes the share of the column");

// --- S6. A Total category: pinned last, own scale, own colour, lines break ---------------------------------
const totRows = [{ cat: "Total", m: { A: 0, B: 0, C: 0, Trend: 0 } }].concat(["North", "South", "East", "West"].map((rg, i) => ({ cat: rg, m: { A: 21000 + i * 3000, B: 14000 + i * 2500, C: 9000 + i * 1800, Trend: 40000 + i * 7000 } })));
totRows[0].m = { A: totRows.slice(1).reduce((a, x) => a + x.m.A, 0), B: totRows.slice(1).reduce((a, x) => a + x.m.B, 0), C: totRows.slice(1).reduce((a, x) => a + x.m.C, 0), Trend: 200000 };
const totSpec = (special, more = {}) => plain(totRows, { colMeasures: ["A", "B", "C"], lineMeasures: ["Trend"], catNames: ["Region"], objects: mergeObjects({ special: { specialLabels: "Total", breakLines: true, pin: "last", ownScale: true, useColor: true } }, more) });
r = await render(totSpec());
ok(r.xLabels.join(",") === "North,South,East,West,Total", "S6 Total pinned last although Power BI sent it first: " + r.xLabels.join(","));
const totX = Math.max(...colXs(r));
ok(r.paths.length === 1 && xsOfPaths(r)[0].length === 4 && xsOfPaths(r)[0].every(x => Math.abs(x - totX) > 5), "S6 break lines at special categories: the line stops before Total");
const totSegs = r.segments.filter(s => Math.abs(s.x + s.w / 2 - totX) < 1), restSegs = r.segments.filter(s => Math.abs(s.x + s.w / 2 - totX) >= 1);
ok(totSegs.length === 3 && new Set(totSegs.map(s => s.fill)).size === 3 && !totSegs.some(s => restSegs.some(o => o.fill === s.fill)), "S6 special column uses its own colour ramp (not the series colours)");
const tallest = Math.max(...restSegs.map(s => s.h)), totTop = totSegs.reduce((a, s) => a + s.h, 0), restTop = ["North", "South", "East", "West"].map((_, k) => 0);
ok(totTop > 0 && totTop <= (r.segments.reduce((a, s) => Math.max(a, s.y + s.h), 0) - Math.min(...r.segments.map(s => s.y))) + 1, "S6 special column on its own scale fits the plot");
ok(await page.evaluate(() => [...document.querySelectorAll(".dmc-columns text")].some(t => t.textContent === "\u2248")), "S6 own-scale column is marked with \u2248");
ok(r.xTexts[r.xTexts.length - 1].t === "Total", "S6 special label drawn");
clean(r, "S6");
await shot("v11_s6_total_category.png");
r = await render(totSpec(null, { special: { pin: "first" } }));
ok(r.xLabels[0] === "Total", "S6 pin first: Total leads");
r = await render(totSpec(null, { special: { pin: "none" } }));
ok(r.xLabels[0] === "Total", "S6 no pinning keeps the order Power BI sends");

// --- special-category options -----------------------------------------------------------------------------------------
r = await render(baseSpec(monthly(), { objects: { special: { specialLabels: "", breakLines: true } } }));
ok(xsOfPaths(r).every(xs => xs.length === 13), "special: empty label list = plain combo chart (breaks do nothing)");
await render(null);
const defaultSpecial = await page.evaluate(() => { const m = window.visual.getFormattingModel(); const c = m.cards.find(c => c.displayName === "Special categories"); const sl = c.groups.flatMap(g => g.slices); return sl.map(s => [s.displayName, s.control.properties.value]); });
ok(defaultSpecial.find(x => /Break lines/.test(x[0]))[1] === false && defaultSpecial.find(x => /labels/.test(x[0]))[1] === "", "special: 'Break lines at special categories' defaults to off with no labels");
const multi = monthly().concat([{ cat: "QTD", sm: "All", m: { P_VOLUME: 1, PD_VOLUME: 1, FD_VOLUME: 1, TOTAL_VOLUME: 3, YTD_TOTAL_VOLUME: 3, DIGITAL_SHARE: 0.5 } }, { cat: "FY", sm: "All", m: { P_VOLUME: 1, PD_VOLUME: 1, FD_VOLUME: 1, TOTAL_VOLUME: 3, YTD_TOTAL_VOLUME: 3, DIGITAL_SHARE: 0.5 } }]);
r = await render(baseSpec(multi, { objects: { special: { specialLabels: "YTD, qtd , FY" } } }));
ok(xsOfPaths(r).every(xs => xs.length === 12), "special: comma-separated list (YTD, qtd, FY) all break the lines");
r = await render(baseSpec(monthly().map(x => x.cat === "YTD" ? { ...x, cat: "ytd" } : x), { objects: { special: { specialLabels: "YTD", matchMode: "exact" } } }));
ok(xsOfPaths(r).every(xs => xs.length === 13), "special: exact match is case-sensitive ('ytd' != 'YTD')");
r = await render(baseSpec(monthly().map(x => x.cat === "YTD" ? { ...x, cat: "ytd" } : x), { objects: { special: { specialLabels: "YTD", matchMode: "ignoreCase" } } }));
ok(xsOfPaths(r).every(xs => xs.length === 12), "special: case-insensitive match ('ytd' = 'YTD')");
r = await render(baseSpec(monthly(), { objects: { special: { specialLabels: "YTD", pin: "first" } } }));
ok(r.xLabels[0] === "YTD" && r.xLabels[12] === "Dec", "special: pin first moves YTD to the front");
r = await render(baseSpec(monthly(), { objects: { special: { useColor: true } } }));
ok(new Set(r.segments.slice(-3).map(s => s.fill)).size === 3 && !["#006341", "#5FA88A", "#A9CDBB"].includes(r.segments[r.segments.length - 1].fill), "special: YTD column in its own colour");

// --- X-axis: hierarchies, long labels, label modes ------------------------------------------------------------------------------
const hier = []; ["2025", "2026"].forEach(y => ["Q1", "Q2", "Q3", "Q4"].forEach((q, i) => hier.push({ cat: [y, q], m: { Revenue: 100 + i * 20 + (y === "2026" ? 35 : 0) } })));
r = await render(plain(hier, { catNames: ["Year", "Quarter"], colMeasures: ["Revenue"], lineMeasures: [] }));
ok(r.xLabels.length === 8 && r.xLabels[0] === "2025 \u00B7 Q1" && r.xLabels[7] === "2026 \u00B7 Q4", "X hierarchy (Year > Quarter): levels joined: " + r.xLabels.slice(0, 2).join(" | "));
r = await render(plain(hier, { catNames: ["Year", "Quarter"], colMeasures: ["Revenue"], lineMeasures: [], objects: { xAxis: { hierarchy: "deepest" } } }));
ok(r.xLabels.length === 8 && r.xLabels.slice(0, 5).join(",") === "Q1,Q2,Q3,Q4,Q1", "X hierarchy: deepest (expanded) level only; the 8 categories stay distinct: " + r.xLabels.join(","));
const tipH = await ttFor(".dmc-xaxis text.dmc-clickable");
ok(tipH && tipH.dataItems.some(d => /Year/.test(d.displayName) && d.value === "2025 \u00B7 Q1"), "X hierarchy tooltip shows the full path");
const LONG = ["Northern Distribution Centre", "Southern Distribution Centre", "Eastern Fulfilment Hub", "Western Fulfilment Hub", "Central Returns Processing", "Coastal Cross-dock Facility", "Inland Bulk Warehouse", "Airport Express Depot"];
const longRows = LONG.map((n, i) => ({ cat: n, m: { Parcels: 3000 + i * 410 } }));
const lg = (o, vp = { width: 720, height: 420 }) => render(plain(longRows, { catNames: ["Site"], colMeasures: ["Parcels"], lineMeasures: [], objects: { xAxis: o } }), vp);
r = await lg({});
ok(r.xTexts.some(t => t.lines > 1 || t.rot) && r.outside === 0, "X long labels, auto: wrapped or rotated, nothing clipped: " + JSON.stringify(r.xTexts.slice(0, 2).map(t => [t.lines, t.rot])));
await shot("v11_x_long_labels_auto.png");
r = await lg({ overflow: "wrap" });
ok(r.xTexts.every(t => t.lines >= 2) && r.outside === 0, "X long labels: wrap onto lines (" + r.xTexts.map(t => t.lines).join(",") + ")");
r = await lg({ overflow: "truncate" });
ok(r.xTexts.some(t => /\u2026/.test(t.txt)) && r.xTexts.every(t => t.lines === 0 && !t.rot), "X long labels: shortened with an ellipsis");
r = await lg({ labelAngle: "45" });
ok(r.xTexts.every(t => t.rot) && r.outside === 0, "X long labels: rotate 45\u00B0");
r = await lg({ labelAngle: "90" });
ok(r.xTexts.every(t => t.rot) && r.outside === 0, "X long labels: rotate 90\u00B0");
await shot("v11_x_long_labels_wrap.png");
r = await render(plain(longRows, { catNames: ["Site"], colMeasures: ["Parcels"], lineMeasures: [], objects: { xAxis: { overflow: "wrap" } } }), { width: 720, height: 420 });
r = await render(plain(longRows.map((x, i) => ({ ...x, cat: "Region " + (i + 1) })), { catNames: ["Site"], colMeasures: ["Parcels"], lineMeasures: [] }), { width: 720, height: 420 });
ok(r.xTexts.every(t => t.lines <= 1 && !t.rot) && r.xLabels.length === 8, "X short labels stay horizontal on one line");

// --- Reference lines, totals toggle, legend --------------------------------------------------------------------------
r = await render(plain(salesRows, { colMeasures: ["Sales_2025", "Sales_2026"], lineMeasures: [], formats: SALES_FMT, catNames: ["Region"], objects: { columns: { mode: "clustered" }, refLines: { show: true, on1: true, value1: 1000000, label1: "Target", color1: { solid: { color: "#C98A1A" } }, on2: true, value2: 600000, label2: "Floor", color2: { solid: { color: "#7A2E2E" } } } } }));
ok(r.refs === 2 && r.refLabels.some(t => /^Target /.test(t)) && r.refLabels.some(t => /^Floor /.test(t)), "reference lines: constant 'Target' and 'Floor' with their values: " + r.refLabels.join(" | "));
clean(r, "reference lines");
await shot("v11_reference_lines.png");
r = await render(plain(salesRows, { colMeasures: ["Sales_2025"], lineMeasures: [], formats: SALES_FMT, catNames: ["Region"], objects: { refLines: { show: true, on1: true, value1: 5000000, label1: "Far target" } } }));
ok(r.refs === 1 && r.yLabels.some(l => /\$5,000,000|\$5/.test(l.t)), "reference line outside the data range extends the axis so it stays visible");
r = await render(baseSpec(monthly(), { objects: { columnLabels: { showTotals: false } } }));
ok(!r.labels.some(l => /dmc-total/.test(l.cls)), "'Show totals on stacked columns' off removes the totals");
r = await render(plain(salesRows, { colMeasures: ["Sales_2025"], lineMeasures: [], formats: SALES_FMT, catNames: ["Region"] }));
ok(r.legend.length === 0, "legend auto-hides when there is only one series");
r = await render(plain(salesRows, { colMeasures: ["Sales_2025"], lineMeasures: [], formats: SALES_FMT, catNames: ["Region"], objects: { legend: { autoHide: false } } }));
ok(r.legend.length === 1, "legend shows a single series when auto-hide is off");
r = await render(baseSpec(monthly(), { colMeasures: ["PD_VOLUME", "FD_VOLUME", "P_VOLUME"], objects: { legend: { sort: "az" } } }));
ok(r.legend.slice(0, 3).join("|") === "FD_VOLUME|P_VOLUME|PD_VOLUME" && r.legend.slice(3).join("|") === "TOTAL_VOLUME|YTD_TOTAL_VOLUME", "legend sorted A to Z (columns, then lines): " + r.legend.join("|"));
r = await render({ rows: legendRows(), colMeasures: ["VOLUME"], lineMeasures: ["TOTAL_VOLUME"], legendName: "Digital_Type", formats: FORMATS, objects: { numbers: { displayUnits: "auto" }, legend: { sort: "za" } } });
ok(r.legend.slice(0, 3).join("|") === "Physical|Partial Digital|Fully Digital", "legend values sorted Z to A: " + r.legend.slice(0, 3).join("|"));

// --- S7. Small multiples by product (plain combo, no special categories) ---------------------------------------------------------------
const PRODUCTS = ["Alpha", "Beta", "Gamma"];
const prodRows = PRODUCTS.flatMap((p, k) => MONTHS.map((mo, i) => ({ cat: mo, sm: p, m: { Units: Math.round(500 + k * 140 + i * 25 + (i % 3) * 30), Returns: Math.round(40 + k * 12 + (i % 4) * 6), Margin: 0.18 + k * 0.03 + i * 0.004 } })));
const prodSpec = (o = {}) => plain(prodRows, { smName: "Product", colMeasures: ["Units", "Returns"], lineMeasures: ["Margin"], formats: { Margin: "0.0%" }, objects: o });
r = await render(prodSpec(), { width: 1300, height: 560 });
ok(r.panels === 3 && r.segments.length === 3 * 24 && r.paths.length === 3 && xsOfPaths(r).every(xs => xs.length === 12), "S7 small multiples by product: 3 panels, each with 24 columns and a 12-point line");
ok(r.yLabels.some(l => l.anchor === "start" && /%$/.test(l.t)), "S7 percentage margin line goes on a secondary axis with % labels");
clean(r, "S7");
await shot("v11_s7_small_multiples_product.png");
r = await render(prodSpec({ columns: { mode: "clustered" }, smallMultiples: { scale: "independent", columns: 3 } }), { width: 1300, height: 560 });
ok(r.panels === 3 && r.segments.length === 3 * 24, "S7 small multiples with clustered columns, independent axes");
clean(r, "S7 clustered");
await shot("v11_s7_small_multiples_clustered.png");
r = await render(prodSpec({ columns: { mode: "stacked100" } }), { width: 1300, height: 560 });
ok(r.panels === 3 && r.yLabels.some(l => l.t === "100%"), "S7 small multiples 100% stacked");

// --- selection works on the new X-axis types ------------------------------------------------------------------------------------------------
r = await render(plain(dayRows, dayBase), { width: 1000, height: 460 });
const sel2 = await page.evaluate(() => { window.__log.select = []; document.querySelectorAll("rect.dmc-seg")[10].dispatchEvent(new MouseEvent("click", { bubbles: true })); return new Promise(res => setTimeout(() => res({ n: window.__log.select.length, keys: window.__log.select[0] && window.__log.select[0].keys, dim: [...document.querySelectorAll("rect.dmc-seg")].filter(x => x.getAttribute("opacity") === "0.35").length }), 30)); });
ok(sel2.n === 1 && sel2.dim === 89, "selection on a date column dims the other 89");

// --- varied sizes keep every scenario clean ---------------------------------------------------------------------------------------------------------------------
for (const [nm, spec] of [["sales", plain(salesRows, { colMeasures: ["Sales_2025", "Sales_2026"], lineMeasures: ["Target"], formats: SALES_FMT, objects: { columns: { mode: "clustered" } } })], ["negative", plain(profitRows, { colMeasures: ["Retail", "Online", "Wholesale"], lineMeasures: [], formats: PROFIT_FMT })], ["days", plain(dayRows, dayBase)], ["pct", plain(pctRows, { colMeasures: [], lineMeasures: ["Conversion", "Retention"], formats: PCT })]]) {
  for (const [w, h] of [[360, 240], [640, 360], [1500, 640]]) { r = await render(spec, { width: w, height: h }); clean(r, `size ${w}x${h} ${nm}`); }
}
r = await render(plain(salesRows, { colMeasures: ["Sales_2025", "Sales_2026"], lineMeasures: ["Target"], formats: SALES_FMT, catNames: ["Region"], objects: { columns: { mode: "clustered" } } }), { width: 360, height: 240 });
await shot("v11_small_360x240.png");
r = await render(plain(salesRows, { colMeasures: ["Sales_2025", "Sales_2026"], lineMeasures: ["Target"], formats: SALES_FMT, catNames: ["Region"], objects: { columns: { mode: "clustered" } } }), { width: 900, height: 480 }, { hc: true });
ok(r.segments.every(s => s.fill === "#000000") && r.paths.every(p => p.stroke === "#FFFF00"), "high contrast on a clustered chart");
await shot("v11_high_contrast_clustered.png");

// --- the capabilities / format pane --------------------------------------------------------------------------------------------------------------------
const cardNames = await page.evaluate(() => window.visual.getFormattingModel().cards.map(c => c.displayName));
ok(["Text", "Special categories", "Columns", "Lines", "Number format", "X-axis", "Y-axis", "Reference lines", "Legend", "Small multiples"].every(n => cardNames.includes(n)), "format pane cards: " + cardNames.join(", "));
const allUi = await page.evaluate(() => JSON.stringify(window.visual.getFormattingModel()) + document.title);
ok(!/digital mix/i.test(allUi), "no 'Digital Mix' wording in the format pane");
r = await render(null);
ok(!/digital mix/i.test(r.landing || ""), "no 'Digital Mix' wording on the landing page");

ok(pageErrors.length === 0, "no console/page errors " + JSON.stringify(pageErrors));
await browser.close();
console.log(`\n${pass} passed, ${fail} failed`);
console.log(fail ? "SOME FAILED" : "ALL PASSED");
process.exit(fail ? 1 : 0);
