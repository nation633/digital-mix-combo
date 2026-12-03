/*
 *  Combo chart - Power BI custom visual.
 *  Columns (stacked, clustered or 100% stacked; per measure or per Column legend value) and/or lines
 *  (optional area fill, smoothing) on a primary or secondary axis. The X-axis takes text, numbers,
 *  dates and hierarchies and keeps Power BI's sort order. Optional "special categories" (YTD, Total, ...)
 *  can break the lines, sit on their own scale / colour and be pinned first or last.
 *  Optional small multiples, reference lines, Power BI tooltips, selection / cross-filtering,
 *  context menu, landing page and high-contrast support.
 *  DOM is built with createElement / createElementNS / textContent only (no innerHTML).
 */
"use strict";

import powerbi from "powerbi-visuals-api";
import { FormattingSettingsService, formattingSettings } from "powerbi-visuals-utils-formattingmodel";
import "../style/visual.less";

import { buildModel, parseLabelList, ChartModel, SeriesModel, Num } from "./data";
import { Formatter, Unit } from "./format";
import { VisualSettings, FontSpec, resolveFont, cssStack, enumValue, DEFAULT_FONT, TEXT_DARK, TEXT_SOFT, LINE_STYLES } from "./settings";

import IVisual = powerbi.extensibility.visual.IVisual;
import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import ISelectionManager = powerbi.extensibility.ISelectionManager;
import ISelectionId = powerbi.visuals.ISelectionId;
import VisualTooltipDataItem = powerbi.extensibility.VisualTooltipDataItem;

const NS = "http://www.w3.org/2000/svg";

interface Box { x: number; y: number; w: number; h: number; }
interface Scale { min: number; max: number; ticks: number[]; }
interface Interactive { el: SVGElement; keys: string[]; }
interface Contrast { on: boolean; fg: string; bg: string; sel: string; }
interface Domain { col: { min: number; max: number }; line: { min: number; max: number }; own: { min: number; max: number }; }
interface XLayout { mode: "h" | "wrap" | "r45" | "r90"; every: number; height: number; wrapped: string[][]; labelW: number; }
type ColMode = "stacked" | "clustered" | "stacked100";

function niceStep(range: number, count: number): number {
    const raw = range / Math.max(1, count);
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const n = raw / mag;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
}
export function niceScale(min: number, max: number, count: number): Scale {
    if (!isFinite(min) || !isFinite(max)) { min = 0; max = 1; }
    if (min === max) { if (max === 0) max = 1; else if (max > 0) min = 0; else max = 0; }
    const step = niceStep(max - min, count);
    const lo = Math.floor(min / step + 1e-9) * step, hi = Math.ceil(max / step - 1e-9) * step;
    const ticks: number[] = [];
    for (let v = lo; v <= hi + step * 1e-6; v += step) ticks.push(Math.abs(v) < step * 1e-9 ? 0 : Math.round(v / step * 1e6) / 1e6 * step);
    return { min: lo, max: hi, ticks };
}
function intersects(a: Box, b: Box, pad = 3): boolean {
    return a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;
}
function luminance(hex: string): number {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
    if (!m) return 0.5;
    const v = parseInt(m[1], 16);
    const c = [(v >> 16) & 255, (v >> 8) & 255, v & 255].map(x => { const s = x / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function textOn(bg: string): string {
    const L = luminance(bg);
    return (1.05 / (L + 0.05)) >= ((L + 0.05) / (luminance(TEXT_DARK) + 0.05)) ? "#FFFFFF" : TEXT_DARK;
}
/** Mixes a hex colour toward white (t in 0..1). */
function tint(hex: string, t: number): string {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
    if (!m) return hex;
    const v = parseInt(m[1], 16);
    const mix = (c: number) => Math.round(c + (255 - c) * Math.min(1, Math.max(0, t)));
    return "#" + [(v >> 16) & 255, (v >> 8) & 255, v & 255].map(c => mix(c).toString(16).padStart(2, "0")).join("");
}
/** SVG path through the points: straight segments, or a monotone cubic curve (no overshoot) when smooth. */
function curvePath(pts: { x: number; y: number }[], smooth: boolean, move = true): string {
    const f = (v: number) => v.toFixed(2);
    if (!smooth || pts.length < 3) return pts.map((p, k) => `${k || !move ? "L" : "M"}${f(p.x)},${f(p.y)}`).join(" ");
    const n = pts.length, dx: number[] = [], sl: number[] = [], t: number[] = new Array(n).fill(0);
    for (let i = 0; i < n - 1; i++) { dx.push(pts[i + 1].x - pts[i].x); sl.push(dx[i] === 0 ? 0 : (pts[i + 1].y - pts[i].y) / dx[i]); }
    t[0] = sl[0]; t[n - 1] = sl[n - 2];
    for (let i = 1; i < n - 1; i++) {
        if (sl[i - 1] * sl[i] <= 0) t[i] = 0;
        else { const w1 = 2 * dx[i] + dx[i - 1], w2 = dx[i] + 2 * dx[i - 1]; t[i] = (w1 + w2) / (w1 / sl[i - 1] + w2 / sl[i]); }
    }
    let d = `${move ? "M" : "L"}${f(pts[0].x)},${f(pts[0].y)}`;
    for (let i = 0; i < n - 1; i++) {
        const a = pts[i], b = pts[i + 1], h = dx[i] / 3;
        d += ` C${f(a.x + h)},${f(a.y + t[i] * h)} ${f(b.x - h)},${f(b.y - t[i + 1] * h)} ${f(b.x)},${f(b.y)}`;
    }
    return d;
}

export class Visual implements IVisual {
    private host: IVisualHost;
    private selectionManager: ISelectionManager;
    private fmtService = new FormattingSettingsService();
    private settings: VisualSettings = new VisualSettings();
    private fmt: Formatter;
    private root: HTMLDivElement;
    private model: ChartModel | null = null;
    private interactive: Interactive[] = [];
    private measureCtx: CanvasRenderingContext2D | null = null;
    private hc: Contrast = { on: false, fg: TEXT_DARK, bg: "#FFFFFF", sel: TEXT_DARK };
    private viewport: powerbi.IViewport = { width: 600, height: 400 };
    private allowInteractions = true;

    constructor(options: VisualConstructorOptions) {
        this.host = options.host;
        this.fmt = new Formatter(this.host.locale || "en-US");
        this.selectionManager = this.host.createSelectionManager();
        this.allowInteractions = !(this.host.hostCapabilities && this.host.hostCapabilities.allowInteractions === false);
        this.selectionManager.registerOnSelectCallback(() => this.applySelection());
        this.root = document.createElement("div");
        this.root.className = "dmc";
        options.element.appendChild(this.root);
        this.root.addEventListener("contextmenu", (e: MouseEvent) => {
            this.selectionManager.showContextMenu({}, { x: e.clientX, y: e.clientY });
            e.preventDefault();
        });
        this.root.addEventListener("click", () => {
            if (!this.allowInteractions) return;
            this.selectionManager.clear().then(() => this.applySelection());
        });
    }

    public update(options: VisualUpdateOptions): void {
        const events = this.host.eventService;
        if (events) events.renderingStarted(options);
        try {
            const dv = options.dataViews && options.dataViews[0];
            this.viewport = options.viewport || this.viewport;
            this.settings = this.fmtService.populateFormattingSettingsModel(VisualSettings, dv);
            const pal = this.host.colorPalette as powerbi.extensibility.ISandboxExtendedColorPalette;
            this.hc = pal && pal.isHighContrast
                ? { on: true, fg: pal.foreground.value, bg: pal.background.value, sel: pal.foregroundSelected.value }
                : { on: false, fg: TEXT_DARK, bg: "#FFFFFF", sel: TEXT_DARK };
            const sp = this.settings.special;
            this.model = buildModel(dv, this.host, {
                lineAggregation: enumValue(this.settings.lines.lineAggregation, "auto"),
                specialLabels: parseLabelList((sp.labels.value || "") as string),
                specialExact: enumValue(sp.matchMode, "ignoreCase") === "exact",
                pin: enumValue(sp.pin, "none"),
                axisType: enumValue(this.settings.xAxis.axisType, "categorical"),
                hierarchy: enumValue(this.settings.xAxis.hierarchy, "concat"),
                fmt: this.fmt
            });
            this.populateSeriesSlices();
            this.render();
            if (events) events.renderingFinished(options);
        } catch (e) {
            if (events) events.renderingFailed(options, String(e));
            this.renderLanding("The visual could not render", [String(e)]);
        }
    }

    public getFormattingModel(): powerbi.visuals.FormattingModel {
        return this.fmtService.buildFormattingModel(this.settings);
    }

    /** One colour picker per column series (per legend value when bound) and colour + style per line. */
    private populateSeriesSlices(): void {
        const m = this.model;
        const cc = this.settings.columnColors, lc = this.settings.lineColors;
        cc.slices = []; lc.slices = [];
        if (!m) return;
        m.columns.filter(s => s.ownsColor).forEach(s => {
            cc.slices.push(new formattingSettings.ColorPicker({
                name: "fill", displayName: m.hasLegend ? (s.legendValue || s.name) : s.name,
                value: { value: s.color }, selector: s.colorSelector
            }));
        });
        m.lines.forEach(s => {
            lc.slices.push(new formattingSettings.ColorPicker({ name: "fill", displayName: s.name, value: { value: s.color }, selector: s.colorSelector }));
            lc.slices.push(new formattingSettings.ItemDropdown({
                name: "style", displayName: s.name + " \u2013 style", items: LINE_STYLES,
                value: LINE_STYLES.find(x => x.value === s.style) || LINE_STYLES[0], selector: s.colorSelector
            }));
        });
    }

    /* ---------------- helpers ---------------- */

    private globalFamily(): string { return ((this.settings.text.globalFontFamily.value || "") as string).trim() || DEFAULT_FONT; }
    private font(a: Parameters<typeof resolveFont>[0]): FontSpec { return resolveFont(a, this.globalFamily()); }
    private cssFont(f: FontSpec): string { return `${f.italic ? "italic " : ""}${f.bold ? "700 " : "400 "}${f.size}px ${f.family}`; }
    private measure(t: string, f: FontSpec): number {
        if (!this.measureCtx) { const c = document.createElement("canvas"); this.measureCtx = c.getContext("2d"); }
        if (!this.measureCtx) return t.length * f.size * 0.55;
        this.measureCtx.font = this.cssFont(f);
        return this.measureCtx.measureText(t).width;
    }
    private fit(t: string, maxW: number, f: FontSpec): string {
        if (this.measure(t, f) <= maxW) return t;
        let lo = 0, hi = t.length;
        while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (this.measure(t.slice(0, mid) + "\u2026", f) <= maxW) lo = mid; else hi = mid - 1; }
        return lo > 0 ? t.slice(0, lo) + "\u2026" : "";
    }
    private svg(tag: string, attrs: Record<string, string | number>, parent?: Element, text?: string): SVGElement {
        const e = document.createElementNS(NS, tag);
        Object.keys(attrs).forEach(k => e.setAttribute(k, String(attrs[k])));
        if (text !== undefined) e.textContent = text;
        if (parent) parent.appendChild(e);
        return e;
    }
    private textAttrs(f: FontSpec, fill: string): Record<string, string | number> {
        return { "font-family": f.family, "font-size": f.size, "font-weight": f.bold ? 700 : 400, "font-style": f.italic ? "italic" : "normal", fill };
    }
    private color(c: { value: { value: string } }, fallback: string): string {
        if (this.hc.on) return this.hc.fg;
        return c && c.value && c.value.value ? c.value.value : fallback;
    }
    private clear(): void { while (this.root.firstChild) this.root.removeChild(this.root.firstChild); this.interactive = []; }
    private colMode(): ColMode { return enumValue(this.settings.columns.mode, "stacked") as ColMode; }
    /** Special columns on their own scale (not meaningful for 100% stacks). */
    private ownActive(): boolean {
        const m = this.model;
        return !!this.settings.special.ownScale.value && this.colMode() !== "stacked100" && !!m && m.isSpecial.some(x => x) && m.columns.length > 0;
    }
    /** A line does not connect through a special category when lines break there or the column is on its own scale. */
    private lineBreaksAt(i: number): boolean {
        return this.model.isSpecial[i] && (!!this.settings.special.breakLines.value || this.ownActive());
    }
    private pointAtSpecial(): boolean { return enumValue(this.settings.special.lineMode, "hide") === "point" && !this.ownActive(); }
    private lineVisibleAt(i: number): boolean { return !this.lineBreaksAt(i) || this.pointAtSpecial(); }

    /* ---- number formatting: the measure's own format string by default, display units override ---- */
    private unit(): Unit { return enumValue(this.settings.numbers.displayUnits, "measure") as Unit; }
    private decimals(): number { return this.settings.numbers.autoDecimals.value ? -1 : Math.max(0, Math.min(6, Number(this.settings.numbers.decimals.value) || 0)); }
    private suffix(): string { return ((this.settings.numbers.suffix.value || "") as string); }
    /** Data label text. Auto units follow the label's own magnitude (42K next to 1.1M). */
    private fmtLabel(v: number, format?: string): string {
        return this.fmt.value(v, format, this.unit(), v, this.decimals(), true) + this.suffix();
    }
    private fmtPct(share: number): string { return this.fmt.full(share, "0.0%"); }
    private fmtTick(v: number, format: string | undefined, ref: number, step: number): string {
        return this.fmt.tick(v, format, this.unit(), ref, this.decimals(), step) + this.suffix();
    }
    private fmtFull(v: Num, format?: string): string { return this.fmt.full(v, format); }

    /* ---------------- landing / empty ---------------- */

    private renderLanding(title: string, lines: string[]): void {
        this.clear();
        this.root.style.background = this.hc.on ? this.hc.bg : "#FFFFFF";
        this.root.style.overflowX = "hidden";
        const box = document.createElement("div");
        box.className = "dmc-landing";
        box.style.fontFamily = cssStack(this.globalFamily());
        box.style.color = this.hc.on ? this.hc.fg : TEXT_DARK;
        const h = document.createElement("div"); h.className = "dmc-landing-title"; h.textContent = title; box.appendChild(h);
        lines.forEach(l => { const p = document.createElement("div"); p.className = "dmc-landing-line"; p.textContent = l; box.appendChild(p); });
        this.root.appendChild(box);
    }

    /* ---------------- render ---------------- */

    private render(): void {
        const m = this.model;
        if (!m || (!m.columns.length && !m.lines.length)) {
            this.renderLanding("Combo chart", [
                "1. X-axis: any category: text, number, date or a hierarchy.",
                "2. Column y-axis and / or Line y-axis: one or more measures (columns can be stacked, clustered or 100% stacked).",
                "Optional: Column legend, Small multiples, Tooltips.",
                "Format pane: Special categories (YTD, Total, ...), Reference lines, Number format, fonts and colours."
            ]);
            return;
        }
        if (!m.categories.length) { this.renderLanding("No data", ["The current filters return no rows."]); return; }
        this.clear();
        const s = this.settings;
        const W = Math.max(120, this.viewport.width), H0 = Math.max(90, this.viewport.height);
        const bg = this.hc.on ? this.hc.bg : this.color(s.plotArea.background, "#FFFFFF");
        this.root.style.background = bg;

        // Legend (always laid out in the visible width).
        const scroll = enumValue(s.xAxis.crowded, "thin") === "scroll";
        const nP = m.panels.length;
        const gap = m.hasPanels ? Math.max(0, Number(s.smallMultiples.gap.value) || 0) : 0;
        let cols = m.hasPanels ? Math.floor(Number(s.smallMultiples.columns.value) || 0) : 1;
        // Width needed so that every category gets its minimum width (scroll mode).
        const minStep = Math.max(8, Number(s.xAxis.minStep.value) || 28);
        const needPanelW = m.slotCount * minStep + 110;
        let svgW = W;
        let H = H0;
        const probe = { x: 4, y: 4, w: W - 8, h: H - 8 };
        if (cols <= 0) cols = Math.max(1, Math.min(nP, Math.round(Math.sqrt(nP * (probe.w / Math.max(1, probe.h)) / 1.4)) || 1));
        cols = Math.min(cols, nP);
        if (scroll) {
            const full = cols * needPanelW + gap * (cols - 1) + 8;
            if (full > W) { svgW = full; H = Math.max(80, H0 - 17); }
        }
        this.root.style.overflowX = scroll && svgW > W ? "auto" : "hidden";
        const svg = this.svg("svg", { width: svgW, height: H, class: "dmc-svg", role: "img", "aria-label": "Combo chart" }, this.root);
        svg.style.fontFamily = cssStack(this.globalFamily());
        if (s.plotArea.showBorder.value) this.svg("rect", { x: 0.5, y: 0.5, width: svgW - 1, height: H - 1, fill: "none", stroke: this.color(s.plotArea.borderColor, "#D5E2DB") }, svg);

        let area: Box = { x: 4, y: 4, w: svgW - 8, h: H - 8 };
        if (s.legend.show.value) {
            const lg = this.renderLegend(svg, { x: 4, y: 4, w: W - 8, h: H - 8 });
            area = { x: lg.x, y: lg.y, w: lg.w + (svgW - W), h: lg.h };
        }

        const rows = Math.ceil(nP / cols);
        const pw = (area.w - gap * (cols - 1)) / cols, ph = (area.h - gap * (rows - 1)) / rows;

        const sec = this.lineAxisMode();
        const shared = !m.hasPanels || enumValue(s.smallMultiples.scale, "shared") === "shared";
        const sharedDomain = shared ? this.domains(m.panels, sec) : null;
        m.panels.forEach((p, i) => {
            const box: Box = { x: area.x + (i % cols) * (pw + gap), y: area.y + Math.floor(i / cols) * (ph + gap), w: pw, h: ph };
            this.renderPanel(svg, p, box, sharedDomain || this.domains([p], sec), sec);
        });
        this.applySelection();
    }

    /** Column extent of one category in the current column mode: pos >= 0 and neg <= 0 (fractions when 100% stacked). */
    private colExtent(panel: string, i: number): { pos: number; neg: number } {
        const m = this.model, mode = this.colMode();
        let pos = 0, neg = 0, abs = 0, mp = 0, mn = 0;
        m.columns.forEach(cs => {
            const v = cs.values.get(panel)[i];
            if (v === null) return;
            abs += Math.abs(v);
            if (v >= 0) { pos += v; mp = Math.max(mp, v); } else { neg += v; mn = Math.min(mn, v); }
        });
        if (mode === "clustered") return { pos: mp, neg: mn };
        if (mode === "stacked100") return abs > 0 ? { pos: pos / abs, neg: neg / abs } : { pos: 0, neg: 0 };
        return { pos, neg };
    }

    /**
     * Keys of the lines drawn on the secondary (right) axis. Primary/secondary apply to every line;
     * auto decides per line: a line whose range differs from the columns' by more than 2.5x goes right.
     */
    private lineAxisMode(): Set<string> {
        const m = this.model;
        const mode = enumValue(this.settings.yAxis.lineAxis, "auto");
        if (!m.lines.length || !m.columns.length || mode === "primary") return new Set();
        if (mode === "secondary") return new Set(m.lines.map(l => l.key));
        const all = new Set(m.lines.map(l => l.key));
        const d = this.domains(m.panels, all);
        // Compare with both the displayed column range and the range of the ordinary categories (a shared-scale
        // special column such as YTD would otherwise push a month-level line to the right).
        const shownMax = Math.max(Math.abs(d.col.max), Math.abs(d.col.min));
        let regularMax = 0;
        m.panels.forEach(p => m.categories.forEach((_c, i) => {
            if (m.isSpecial[i]) return;
            const e = this.colExtent(p, i);
            regularMax = Math.max(regularMax, e.pos, -e.neg);
        }));
        const out = new Set<string>();
        if (shownMax === 0) return out;
        const near = (a: number, b: number) => b > 0 && a / b <= 2.5 && a / b >= 0.4;
        m.lines.forEach(ls => {
            const one = this.domains(m.panels, all, ls.key);
            const lineMax = Math.max(Math.abs(one.line.max), Math.abs(one.line.min));
            if (!isFinite(lineMax) || lineMax === 0) return;
            if (!near(lineMax, shownMax) && !near(lineMax, regularMax)) out.add(ls.key);
        });
        return out;
    }

    private domains(panels: string[], secondary: Set<string>, onlyLine?: string): Domain {
        const m = this.model, s = this.settings;
        const own = this.ownActive();
        const hasCols = m.columns.length > 0;
        let cMin = Infinity, cMax = -Infinity, lMin = Infinity, lMax = -Infinity, oMin = 0, oMax = 0;
        panels.forEach(p => {
            m.categories.forEach((_c, i) => {
                const sp = m.isSpecial[i];
                if (hasCols && !onlyLine) {
                    const e = this.colExtent(p, i);
                    if (sp && own) { oMax = Math.max(oMax, e.pos); oMin = Math.min(oMin, e.neg); }
                    else { cMax = Math.max(cMax, e.pos); cMin = Math.min(cMin, e.neg); }
                }
                if (!this.lineVisibleAt(i)) return;
                m.lines.forEach(ls => {
                    if (onlyLine && ls.key !== onlyLine) return;
                    const v = ls.values.get(p)[i];
                    if (v === null) return;
                    if (secondary.has(ls.key)) { lMin = Math.min(lMin, v); lMax = Math.max(lMax, v); }
                    else { cMin = Math.min(cMin, v); cMax = Math.max(cMax, v); }
                });
            });
        });
        const hasSec = secondary.size > 0 && hasCols;
        s.refLines.lines().forEach(r => {
            if (r.axis === "secondary" && hasSec) { lMin = Math.min(lMin, r.value); lMax = Math.max(lMax, r.value); }
            else if (!onlyLine) { cMin = Math.min(cMin, r.value); cMax = Math.max(cMax, r.value); }
        });
        if (!isFinite(cMin)) { cMin = 0; cMax = hasCols && this.colMode() === "stacked100" ? 1 : 0; }
        if (!isFinite(lMin)) { lMin = 0; lMax = 0; }
        if (s.yAxis.startAtZero.value || hasCols) { cMin = Math.min(0, cMin); cMax = Math.max(0, cMax); }
        if (s.yAxis.startAtZero.value) { lMin = Math.min(0, lMin); lMax = Math.max(0, lMax); }
        if (hasCols && this.colMode() === "stacked100" && !onlyLine) cMax = Math.max(cMax, 1);
        return { col: { min: cMin, max: cMax }, line: { min: lMin, max: lMax }, own: { min: oMin, max: oMax } };
    }

    private legendItems(): { name: string; color: string; kind: "column" | "line"; style: string; id?: ISelectionId }[] {
        const m = this.model;
        const items: { name: string; color: string; kind: "column" | "line"; style: string; id?: ISelectionId }[] = [];
        const cols = m.columns.map(c => ({ name: c.name, color: c.color, kind: "column" as const, style: "solid", id: c.selectionId }));
        const lines = m.lines.map(l => ({ name: l.name, color: l.color, kind: "line" as const, style: l.style, id: undefined as ISelectionId | undefined }));
        const sort = enumValue(this.settings.legend.sort, "data");
        const cmp = (a: { name: string }, b: { name: string }) => (sort === "az" ? 1 : -1) * a.name.localeCompare(b.name, this.host.locale || "en-US", { numeric: true, sensitivity: "base" });
        if (sort !== "data") { cols.sort(cmp); lines.sort(cmp); }
        return items.concat(cols, lines);
    }

    private renderLegend(svg: SVGElement, area: Box): Box {
        const s = this.settings;
        const f = this.font(s.legend.font);
        const tc = this.color(s.legend.color, TEXT_DARK);
        const pos = enumValue(s.legend.position, "top");
        const items = this.legendItems();
        if (!items.length || (items.length <= 1 && s.legend.autoHide.value)) return area;
        const sw = 18, rowH = f.size + 8;
        const g = this.svg("g", { class: "dmc-legend" }, svg);
        const vertical = pos === "left" || pos === "right";
        const maxItemW = vertical ? Math.min(area.w * 0.35, 220) : area.w;
        const itemW = (t: string) => sw + 6 + Math.min(this.measure(t, f), maxItemW - sw - 6) + 14;
        // Wrap rows (horizontal) or stack (vertical).
        const placed: { x: number; y: number; it: typeof items[0]; label: string }[] = [];
        let width = 0, height = 0;
        if (!vertical) {
            let x = 0, y = 0;
            items.forEach(it => {
                const w = itemW(it.name);
                if (x > 0 && x + w > area.w) { x = 0; y += rowH; }
                placed.push({ x, y, it, label: this.fit(it.name, area.w - sw - 20, f) });
                x += w; width = Math.max(width, x);
            });
            height = y + rowH;
            const maxRows = Math.max(1, Math.floor(area.h * 0.3 / rowH));
            height = Math.min(height, maxRows * rowH);
        } else {
            items.forEach((it, i) => { placed.push({ x: 0, y: i * rowH, it, label: this.fit(it.name, maxItemW - sw - 20, f) }); width = Math.max(width, itemW(it.name)); });
            height = Math.min(items.length * rowH, area.h);
            width = Math.min(width, maxItemW);
        }
        const ox = pos === "right" ? area.x + area.w - width : area.x;
        const oy = pos === "bottom" ? area.y + area.h - height : area.y;
        placed.forEach(p => {
            if (p.y + rowH > height + 0.5) return;           // overflow rows are dropped (all series are in tooltips)
            const x = ox + p.x, cy = oy + p.y + rowH / 2;
            const ig = this.svg("g", { class: "dmc-legend-item" }, g);
            if (p.it.kind === "column") this.svg("rect", { x, y: cy - 6, width: 12, height: 12, rx: 2, fill: this.hc.on ? this.hc.fg : p.it.color }, ig);
            else {
                this.svg("line", Object.assign({ x1: x, y1: cy, x2: x + sw, y2: cy, stroke: this.hc.on ? this.hc.fg : p.it.color, "stroke-width": 2.5 }, this.dash(p.it.style)), ig);
                this.svg("circle", { cx: x + sw / 2, cy, r: 3, fill: this.hc.on ? this.hc.fg : p.it.color }, ig);
            }
            const t = this.svg("text", Object.assign({ x: x + sw + 6, y: cy + f.size * 0.35 }, this.textAttrs(f, tc)), ig, p.label);
            this.svg("title", {}, t, p.it.name);
            if (p.it.id) {
                const id = p.it.id;
                ig.setAttribute("class", "dmc-legend-item dmc-clickable");
                ig.addEventListener("click", (e: MouseEvent) => { e.stopPropagation(); this.select([id], e); });
                this.interactive.push({ el: ig, keys: [id.getKey()] });
            }
        });
        if (pos === "top") return { x: area.x, y: area.y + height + 6, w: area.w, h: area.h - height - 6 };
        if (pos === "bottom") return { x: area.x, y: area.y, w: area.w, h: area.h - height - 6 };
        if (pos === "left") return { x: area.x + width + 8, y: area.y, w: area.w - width - 8, h: area.h };
        return { x: area.x, y: area.y, w: area.w - width - 8, h: area.h };
    }

    private dash(style: string): Record<string, string> {
        return style === "dashed" ? { "stroke-dasharray": "7 5" } : style === "dotted" ? { "stroke-dasharray": "2 4", "stroke-linecap": "round" } : {};
    }

    /** Splits a label into at most three lines no wider than `limit`; long single words are shortened. */
    private wrapLabel(t: string, limit: number, f: FontSpec): string[] {
        const words = t.split(/\s+/).filter(Boolean);
        const lines: string[] = [];
        let cur = "";
        for (let wi = 0; wi < words.length; wi++) {
            const w = words[wi];
            const tryLine = cur ? cur + " " + w : w;
            if (!cur || this.measure(tryLine, f) <= limit) { cur = tryLine; continue; }
            lines.push(cur); cur = w;
            if (lines.length === 2) { cur = words.slice(wi).join(" "); break; }
        }
        if (cur) lines.push(cur);
        return lines.slice(0, 3).map(l => this.fit(l, limit, f));
    }

    /** Chooses wrap / rotation / thinning for the X labels from the label settings and the space per category. */
    private layoutX(step: number, labels: string[], xf: FontSpec, availH: number): XLayout {
        const s = this.settings.xAxis;
        const size = xf.size;
        const angle = enumValue(s.labelAngle, "auto"), over = enumValue(s.overflow, "auto");
        let maxW = 1;
        labels.forEach(l => { maxW = Math.max(maxW, this.measure(l, xf)); });
        const maxH = Math.max(size * 2, availH * 0.3);
        const L = Math.max(36, step * 0.94);
        const rotNeed = size * 1.35;
        const cand = (mode: XLayout["mode"], truncate = false) => {
            if (mode === "h") {
                const need = truncate ? Math.min(maxW + 8, size * 3.5) : maxW + 8;
                return { mode, need, height: size + 8, wrapped: [] as string[][], labelW: 0 };
            }
            if (mode === "wrap") {
                const wrapped = labels.map(l => this.wrapLabel(l, L, xf));
                const lines = Math.max(...wrapped.map(w => w.length));
                let widest = 1;
                wrapped.forEach(w => w.forEach(x => { widest = Math.max(widest, this.measure(x, xf)); }));
                return { mode, need: widest + 6, height: Math.min(maxH, lines * size * 1.15 + 8), wrapped, labelW: L };
            }
            if (mode === "r45") return { mode, need: rotNeed, height: Math.min(maxH, maxW * 0.72 + size) + 6, wrapped: [] as string[][], labelW: 0 };
            return { mode, need: rotNeed, height: Math.min(maxH, maxW) + 8, wrapped: [] as string[][], labelW: 0 };
        };
        type C = ReturnType<typeof cand> & { truncate?: boolean };
        let list: C[];
        const hasSpaces = labels.some(l => /\s/.test(l));
        if (angle === "45") list = [cand("r45")];
        else if (angle === "90") list = [cand("r90")];
        else if (over === "wrap") list = [cand("wrap")];
        else if (over === "truncate") list = [{ ...cand("h", true), truncate: true }];
        else if (angle === "0") list = [cand("h")];
        else list = hasSpaces ? [cand("h"), cand("wrap"), cand("r45"), cand("r90")] : [cand("h"), cand("r45"), cand("r90")];
        let best = list[0], bestK = Math.max(1, Math.ceil(best.need / step));
        for (const c of list) {
            const k = Math.max(1, Math.ceil(c.need / step));
            if (bestK > 1 && k < bestK) { best = c; bestK = k; }
            if (k === 1) { best = c; bestK = 1; break; }
        }
        const labelW = best.mode === "h" ? Math.max(size, bestK * step * 0.94) : best.mode === "wrap" ? Math.max(L, bestK * step * 0.94) : 0;
        return { mode: best.mode, every: bestK, height: best.height, wrapped: best.mode === "wrap" ? best.wrapped : [], labelW };
    }

    private renderPanel(svg: SVGElement, panel: string, box: Box, dom: Domain, secKeys: Set<string>): void {
        const m = this.model, s = this.settings;
        const g = this.svg("g", { class: "dmc-panel" }, svg);
        let inner: Box = { ...box };
        if (m.hasPanels) {
            if (s.smallMultiples.showBorder.value) this.svg("rect", { x: box.x + 0.5, y: box.y + 0.5, width: Math.max(0, box.w - 1), height: Math.max(0, box.h - 1), rx: 4, fill: "none", stroke: this.color(s.smallMultiples.borderColor, "#D5E2DB") }, g);
            inner = { x: box.x + 6, y: box.y + 4, w: box.w - 12, h: box.h - 8 };
            if (s.smallMultiples.showTitles.value) {
                const tf = this.font(s.smallMultiples.font);
                const t = this.svg("text", Object.assign({ x: inner.x, y: inner.y + tf.size }, this.textAttrs(tf, this.color(s.smallMultiples.titleColor, "#004B32"))), g, this.fit(panel, inner.w, tf));
                this.svg("title", {}, t, `${m.smName}: ${panel}`);
                inner = { x: inner.x, y: inner.y + tf.size + 6, w: inner.w, h: inner.h - tf.size - 6 };
            }
        }
        const xf = this.font(s.xAxis.font), yf = this.font(s.yAxis.font);
        const clf = this.font(s.columnLabels.font), llf = this.font(s.lineLabels.font), rlf = this.font(s.refLines.font);
        const showX = !!s.xAxis.show.value, showY = !!s.yAxis.show.value;
        const mode = this.colMode();
        const hasCols = m.columns.length > 0;
        const secondary = hasCols && secKeys.size > 0;
        const secLines = m.lines.filter(l => secKeys.has(l.key));
        const showSec = secondary && !!s.yAxis.showSecondary.value;
        const nC = m.categories.length;
        const own = this.ownActive();
        const refs = s.refLines.lines();

        // Provisional scales to size the axes.
        const tickCount = Math.max(2, Math.min(8, Math.floor(inner.h / 45)));
        const colScale = niceScale(dom.col.min, dom.col.max, tickCount);
        const lineScale = secondary ? niceScale(dom.line.min, dom.line.max, tickCount) : colScale;
        const ownScale = niceScale(dom.own.min, dom.own.max, tickCount);
        const stepOf = (sc: Scale) => sc.ticks.length > 1 ? Math.abs(sc.ticks[1] - sc.ticks[0]) : 1;
        const maxAbs = (sc: Scale) => Math.max(Math.abs(sc.min), Math.abs(sc.max));
        const primaryLine = m.lines.find(l => !secKeys.has(l.key)) || m.lines[0];
        const primFormat = hasCols ? (mode === "stacked100" ? "0%" : m.columns[0].format) : (primaryLine && primaryLine.format);
        const secFormat = secLines[0] && secLines[0].format;
        const colTick = (t: number) => this.fmtTick(t, primFormat, maxAbs(colScale), stepOf(colScale));
        const secTick = (t: number) => this.fmtTick(t, secFormat, maxAbs(lineScale), stepOf(lineScale));

        const primNames = hasCols ? m.columnMeasureNames : m.lines.filter(l => !secKeys.has(l.key)).map(l => l.measureName || l.name);
        const yTitleOn = showY && !!s.yAxis.showTitle.value, xTitleOn = showX && !!s.xAxis.showTitle.value;
        const yTitle = ((s.yAxis.titleText.value || "") as string) || [...new Set(primNames)].join(", ");
        const secTitle = ((s.yAxis.secondaryTitleText.value || "") as string) || [...new Set(secLines.map(l => l.measureName || l.name))].join(", ");
        const xTitle = ((s.xAxis.titleText.value || "") as string) || m.categoryName;
        let leftExtra = 0;
        const leftW0 = (showY ? Math.max(...colScale.ticks.map(t => this.measure(colTick(t), yf))) + 8 : 2) + (yTitleOn ? yf.size + 6 : 0);
        const rightW = (showSec ? Math.max(...lineScale.ticks.map(t => this.measure(secTick(t), yf))) + 8 : 4) + (showSec && yTitleOn ? yf.size + 6 : 0);

        // X labels: wrap / rotate / thin.
        const leftW = leftW0;
        const plotWGuess = Math.max(10, inner.w - leftW - rightW);
        const slotsN = Math.max(1, m.slotCount);
        const stepGuess = plotWGuess / slotsN;
        const xl: XLayout = showX ? this.layoutX(stepGuess, m.categories, xf, inner.h) : { mode: "h", every: 1, height: 0, wrapped: [], labelW: 0 };
        const xLabelH = showX ? xl.height : 0;
        // A 45° label ends at its category, so the first one can reach past the left edge: make room.
        if (showX && xl.mode === "r45" && m.categories.length) {
            const len = Math.min(this.measure(m.categories[0], xf), (xl.height - xf.size - 6) / 0.72);
            const over = Math.max(0, len * 0.707 + xf.size * 0.6 - leftW - stepGuess / 2);
            leftExtra = Math.min(over, inner.w * 0.25);
        }
        const xTitleH = xTitleOn ? xf.size + 8 : 0;
        const topPad = (s.columnLabels.show.value || s.lineLabels.show.value || refs.length) ? Math.ceil(Math.max(clf.size, llf.size) * 1.2) + 8 : 6;
        const plot: Box = { x: inner.x + leftW + leftExtra, y: inner.y + topPad, w: Math.max(10, inner.w - leftW - leftExtra - rightW), h: Math.max(10, inner.h - topPad - xLabelH - xTitleH) };
        const step = plot.w / slotsN;
        const gapPct = Math.max(0, Math.min(90, Number(s.columns.columnGap.value) || 0)) / 100;
        const barW = Math.max(1, step * (1 - gapPct));
        const cx = (i: number) => plot.x + step * (m.slots[i] + 0.5);
        const yOf = (sc: Scale) => (v: number) => plot.y + plot.h - ((v - sc.min) / (sc.max - sc.min || 1)) * plot.h;
        const yCol = yOf(colScale), yLine = yOf(lineScale), yOwn = yOf(ownScale);
        const yFor = (key: string) => secKeys.has(key) && secondary ? yLine : yCol;
        const baseOf = (sc: Scale) => Math.max(sc.min, Math.min(0, sc.max));
        const axisColor = this.color(s.yAxis.color, TEXT_SOFT);
        const gridCol = this.hc.on ? this.hc.fg : this.color(s.yAxis.gridColor, "#E3EAE6");

        // Gridlines + y axes.
        const grid = this.svg("g", { class: "dmc-grid" }, g);
        colScale.ticks.forEach(t => {
            const yy = yCol(t);
            if (s.yAxis.showGridlines.value) this.svg("line", { x1: plot.x, y1: yy, x2: plot.x + plot.w, y2: yy, stroke: gridCol, "stroke-width": t === 0 ? 1.2 : 1, opacity: this.hc.on ? 0.4 : 1 }, grid);
            if (showY) this.svg("text", Object.assign({ x: plot.x - 6, y: yy + yf.size * 0.35, "text-anchor": "end" }, this.textAttrs(yf, axisColor)), grid, colTick(t));
        });
        if (showSec) lineScale.ticks.forEach(t => {
            this.svg("text", Object.assign({ x: plot.x + plot.w + 6, y: yLine(t) + yf.size * 0.35, "text-anchor": "start" }, this.textAttrs(yf, axisColor)), grid, secTick(t));
        });
        if (yTitleOn) {
            const tx = inner.x + yf.size, ty = plot.y + plot.h / 2;
            this.svg("text", Object.assign({ x: tx, y: ty, "text-anchor": "middle", transform: `rotate(-90 ${tx} ${ty})` }, this.textAttrs({ ...yf, bold: true }, axisColor)), grid, this.fit(yTitle, plot.h, { ...yf, bold: true }));
            if (showSec) {
                const sx = inner.x + inner.w - yf.size * 0.9;
                this.svg("text", Object.assign({ x: sx, y: ty, "text-anchor": "middle", transform: `rotate(90 ${sx} ${ty})` }, this.textAttrs({ ...yf, bold: true }, axisColor)), grid, this.fit(secTitle, plot.h, { ...yf, bold: true }));
            }
        }

        // X labels.
        const xColor = this.color(s.xAxis.color, TEXT_SOFT);
        const baseY = yCol(baseOf(colScale));
        if (showX) {
            const xg = this.svg("g", { class: "dmc-xaxis" }, g);
            // Which labels are drawn: every k-th slot; special categories always (neighbours within k slots are skipped).
            const show: boolean[] = m.categories.map((_c, i) => m.isSpecial[i]);
            const specialSlots = m.categories.map((_c, i) => i).filter(i => m.isSpecial[i]).map(i => m.slots[i]);
            let last = -Infinity;
            m.categories.forEach((_c, i) => {
                if (m.isSpecial[i]) return;
                const sl = m.slots[i];
                if (sl - last < xl.every - 1e-9) return;
                if (xl.every > 1 && specialSlots.some(q => Math.abs(q - sl) < xl.every * 0.7)) return;
                show[i] = true; last = sl;
            });
            const y0 = plot.y + plot.h + 6;
            m.categories.forEach((c, i) => {
                if (!show[i]) return;
                const x = cx(i);
                let t: SVGElement;
                if (xl.mode === "h") {
                    t = this.svg("text", Object.assign({ x, y: y0 + xf.size * 0.9, "text-anchor": "middle" }, this.textAttrs(xf, xColor)), xg, this.fit(c, xl.labelW, xf));
                } else if (xl.mode === "wrap") {
                    t = this.svg("text", Object.assign({ x, y: y0 + xf.size * 0.9, "text-anchor": "middle" }, this.textAttrs(xf, xColor)), xg);
                    (xl.wrapped[i] || [c]).forEach((ln, k) => { this.svg("tspan", { x, dy: k === 0 ? 0 : xf.size * 1.15 }, t, ln); });
                } else {
                    const a = xl.mode === "r45" ? -45 : -90;
                    const avail = xl.mode === "r45" ? (xl.height - xf.size - 6) / 0.72 : xl.height - 10;
                    t = this.svg("text", Object.assign({ x, y: y0 + xf.size * 0.5, "text-anchor": "end", transform: `rotate(${a} ${x} ${y0 + xf.size * 0.5})` }, this.textAttrs(xf, xColor)), xg, this.fit(c, Math.max(avail, xf.size), xf));
                }
                t.setAttribute("data-label", c);
                if (m.isSpecial[i]) t.setAttribute("font-weight", "700");
                this.svg("title", {}, t, m.categoryFull[i]);
                const ids = m.categoryIds.get(panel)[i];
                if (ids) {
                    t.setAttribute("class", "dmc-clickable");
                    t.addEventListener("click", (e: MouseEvent) => { e.stopPropagation(); this.select([ids], e); });
                    t.addEventListener("contextmenu", (e: MouseEvent) => { e.preventDefault(); e.stopPropagation(); this.selectionManager.showContextMenu(ids, { x: e.clientX, y: e.clientY }); });
                    this.addTooltip(t, () => this.categoryTooltip(panel, i), () => [ids]);
                    this.interactive.push({ el: t, keys: [ids.getKey()] });
                }
            });
            if (xTitleOn) this.svg("text", Object.assign({ x: plot.x + plot.w / 2, y: inner.y + inner.h - 3, "text-anchor": "middle" }, this.textAttrs({ ...xf, bold: true }, xColor)), xg, this.fit(xTitle, plot.w, { ...xf, bold: true }));
            this.svg("line", { x1: plot.x, y1: baseY, x2: plot.x + plot.w, y2: baseY, stroke: this.hc.on ? this.hc.fg : "#B9C7C0" }, xg);
        }

        // Columns (stacked / 100% stacked / clustered), zero baseline, negatives below it.
        const bars = this.svg("g", { class: "dmc-columns" }, g);
        interface Tot { i: number; x: number; top: number; bottom: number; pos: number; neg: number; }
        const totals: Tot[] = [];
        interface LabelCand { alts: { box: Box; rotate: boolean }[]; text: string; color: string; }
        const segLabels: LabelCand[] = [];
        const radius = Math.max(0, Number(s.columns.cornerRadius.value) || 0);
        const special = s.special;
        const specialColor = this.color(special.color, "#2E4A3F");
        const useSpecialColor = !!special.useColor.value && !this.hc.on;
        const nSer = m.columns.length;
        const clusterGapPx = Math.max(0, Number(s.columns.clusterGap.value) || 0);
        const showSegLabels = !!s.columnLabels.show.value && !!s.columnLabels.showSegments.value;
        const pctLabels = mode === "stacked100" && !!s.columnLabels.percent100.value;
        const th = (f: FontSpec) => Math.ceil(f.size * 1.2);
        const addRectEvents = (rect: SVGElement, cs: SeriesModel, i: number, v: number, abs: number) => {
            const row = cs.rows.get(panel)[i];
            const id = m.segmentId(row, cs);
            const catId = m.categoryIds.get(panel)[i];
            rect.addEventListener("click", (e: MouseEvent) => { e.stopPropagation(); if (id) this.select([id], e); });
            rect.addEventListener("contextmenu", (e: MouseEvent) => { e.preventDefault(); e.stopPropagation(); this.selectionManager.showContextMenu(id || {}, { x: e.clientX, y: e.clientY }); });
            this.addTooltip(rect, () => this.segmentTooltip(panel, i, cs, abs), () => id ? [id] : []);
            this.interactive.push({ el: rect, keys: [id && id.getKey(), catId && catId.getKey(), cs.selectionId && cs.selectionId.getKey()].filter(Boolean) as string[] });
            void v;
        };
        const segFill = (cs: SeriesModel, j: number, sp: boolean): string => {
            if (this.hc.on) return this.hc.bg;
            if (sp && useSpecialColor) return tint(specialColor, Math.min(0.75, j * 0.26));
            return cs.color;
        };
        m.categories.forEach((_c, i) => {
            if (!hasCols) return;
            const sp = m.isSpecial[i];
            const ownCat = sp && own;
            const yS = ownCat ? yOwn : yCol;
            const sc = ownCat ? ownScale : colScale;
            const zero = yS(baseOf(sc));
            const x0 = cx(i) - barW / 2;
            let abs = 0; m.columns.forEach(cs => { const v = cs.values.get(panel)[i]; if (v !== null) abs += Math.abs(v); });
            if (mode === "clustered") {
                const cg = nSer > 1 ? Math.max(0, Math.min(clusterGapPx, (barW - nSer) / (nSer - 1))) : 0;
                const sub = Math.max(1, (barW - cg * (nSer - 1)) / nSer);
                m.columns.forEach((cs, j) => {
                    const v = cs.values.get(panel)[i];
                    if (v === null) return;
                    const bx = x0 + j * (sub + cg);
                    const yv = yS(v);
                    const y1 = Math.min(yv, zero), y2 = Math.max(yv, zero);
                    const attrs: Record<string, string | number> = { x: bx, y: y1, width: sub, height: Math.max(0.5, y2 - y1), fill: segFill(cs, j, sp), class: "dmc-seg dmc-clickable" };
                    if (this.hc.on) { attrs.stroke = this.hc.fg; attrs["stroke-width"] = 1.5; }
                    if (radius > 0) attrs.rx = Math.min(radius, sub / 2);
                    const rect = this.svg("rect", attrs, bars);
                    if (this.hc.on) rect.setAttribute("fill-opacity", String(1 - (j % 4) * 0.25));
                    addRectEvents(rect, cs, i, v, abs);
                    if (showSegLabels) {
                        const txt = this.fmtLabel(v, cs.format);
                        const tw = this.measure(txt, clf), hh = th(clf);
                        const up = v >= 0;
                        const hz: Box = { x: bx + sub / 2 - tw / 2, y: up ? y1 - hh - 2 : y2 + 2, w: tw, h: hh };
                        const rot: Box = { x: bx + sub / 2 - hh / 2, y: up ? y1 - tw - 3 : y2 + 3, w: hh, h: tw };
                        segLabels.push({ alts: [{ box: hz, rotate: false }, { box: rot, rotate: true }], text: txt, color: this.hc.on ? this.hc.fg : this.color(s.columnLabels.color, TEXT_DARK) });
                    }
                });
                if (ownCat) this.svg("text", Object.assign({ x: x0 - 2, y: plot.y + 10, "text-anchor": "end" }, this.textAttrs({ ...clf, bold: true }, this.hc.on ? this.hc.fg : TEXT_SOFT)), bars, "\u2248");
                return;
            }
            // stacked / 100% stacked
            if (mode === "stacked100" && abs === 0) return;
            let pos = 0, neg = 0, top = zero, bottom = zero;
            const lastPos = (() => { let k = -1; m.columns.forEach((cs, j) => { const v = cs.values.get(panel)[i]; if (v !== null && v > 0) k = j; }); return k; })();
            m.columns.forEach((cs, j) => {
                const raw = cs.values.get(panel)[i];
                if (raw === null || raw === 0) return;
                const v = mode === "stacked100" ? raw / abs : raw;
                const from = v >= 0 ? pos : neg, to = from + v;
                if (v >= 0) pos = to; else neg = to;
                const y1 = yS(Math.max(from, to)), y2 = yS(Math.min(from, to));
                top = Math.min(top, y1); bottom = Math.max(bottom, y2);
                const attrs: Record<string, string | number> = { x: x0, y: y1, width: barW, height: Math.max(0.5, y2 - y1), fill: segFill(cs, j, sp), class: "dmc-seg dmc-clickable" };
                if (this.hc.on) { attrs.stroke = this.hc.fg; attrs["stroke-width"] = 1.5; }
                else if (s.columns.segmentBorder.value) { attrs.stroke = "#FFFFFF"; attrs["stroke-width"] = 1; }
                if (radius > 0 && j === lastPos && v > 0) attrs.rx = Math.min(radius, barW / 2);
                const rect = this.svg("rect", attrs, bars);
                if (this.hc.on) rect.setAttribute("fill-opacity", String(1 - (j % 4) * 0.25));
                addRectEvents(rect, cs, i, raw, abs);
                if (showSegLabels) {
                    const txt = pctLabels ? this.fmtPct(Math.abs(v)) : this.fmtLabel(raw, cs.format);
                    const tw = this.measure(txt, clf), h = y2 - y1, hh = th(clf);
                    const fillNow = segFill(cs, j, sp);
                    const lc = this.hc.on ? this.hc.fg : s.columnLabels.autoContrast.value ? textOn(fillNow) : this.color(s.columnLabels.color, TEXT_DARK);
                    const alts: { box: Box; rotate: boolean }[] = [];
                    if (tw + 4 <= barW && hh + 1 <= h) alts.push({ box: { x: cx(i) - tw / 2, y: (y1 + y2) / 2 - hh / 2, w: tw, h: hh }, rotate: false });
                    else if (tw + 6 <= h && hh + 1 <= barW) alts.push({ box: { x: cx(i) - hh / 2, y: (y1 + y2) / 2 - tw / 2, w: hh, h: tw }, rotate: true });
                    if (alts.length) segLabels.push({ alts, text: txt, color: lc });
                }
            });
            if (ownCat && (pos || neg)) {
                this.svg("text", Object.assign({ x: x0 - 2, y: top + 10, "text-anchor": "end" }, this.textAttrs({ ...clf, bold: true }, this.hc.on ? this.hc.fg : TEXT_SOFT)), bars, "\u2248");
            }
            if (pos || neg) {
                let netRaw = 0; m.columns.forEach(cs => { const v = cs.values.get(panel)[i]; if (v !== null) netRaw += v; });
                totals.push({ i, x: cx(i), top, bottom, pos: mode === "stacked100" ? (pos ? netRaw : 0) : pos, neg: mode === "stacked100" ? (neg && !pos ? netRaw : 0) : neg });
            }
        });

        // Reference lines.
        const refLayer = this.svg("g", { class: "dmc-reflines" }, g);
        const refDraw: { y: number; label: string; color: string }[] = [];
        refs.forEach(r => {
            const useSec = r.axis === "secondary" && secondary;
            const yy = (useSec ? yLine : yCol)(r.value);
            if (yy < plot.y - 0.5 || yy > plot.y + plot.h + 0.5) return;
            const col = this.hc.on ? this.hc.fg : r.color;
            this.svg("line", Object.assign({ x1: plot.x, y1: yy, x2: plot.x + plot.w, y2: yy, stroke: col, "stroke-width": 1.5, class: "dmc-ref", "pointer-events": "none" }, this.dash(r.style)), refLayer);
            const fmtSrc = useSec ? secFormat : primFormat;
            const label = (r.label ? r.label + " " : "") + this.fmtLabel(r.value, fmtSrc);
            refDraw.push({ y: yy, label, color: col });
        });

        // Lines (secondary or primary axis), broken at special categories and at nulls; optional area fill and smoothing.
        const linesG = this.svg("g", { class: "dmc-lines" }, g);
        const lw = Math.max(1, Number(s.lines.lineWidth.value) || 2);
        const showMarkers = !!s.lines.showMarkers.value;
        const mr = Math.max(1, Number(s.lines.markerSize.value) || 3);
        const smooth = !!s.lines.smooth.value, area = !!s.lines.area.value;
        const areaOp = Math.max(0.02, Math.min(1, (Number(s.lines.areaOpacity.value) || 18) / 100));
        interface Pt { x: number; y: number; v: number; ls: SeriesModel; i: number; lone: boolean; }
        const linePts: Pt[] = [];
        m.lines.forEach((ls, li) => {
            const vals = ls.values.get(panel);
            const yy = yFor(ls.key);
            const baseline = yy === yLine && secondary ? yLine(baseOf(lineScale)) : yCol(baseOf(colScale));
            const stroke = this.hc.on ? this.hc.fg : ls.color;
            const style = this.hc.on ? (["solid", "dashed", "dotted"][li % 3]) : ls.style;
            let seg: Pt[] = [];
            const flush = () => {
                if (seg.length >= 2) {
                    const pathD = curvePath(seg, smooth);
                    if (area) {
                        const a = seg[0], z = seg[seg.length - 1];
                        const areaD = curvePath(seg, smooth) + ` L${z.x.toFixed(2)},${baseline.toFixed(2)} L${a.x.toFixed(2)},${baseline.toFixed(2)} Z`;
                        this.svg("path", { d: areaD, fill: stroke, "fill-opacity": areaOp, stroke: "none", class: "dmc-area", "pointer-events": "none" }, linesG);
                    }
                    this.svg("path", Object.assign({ d: pathD, fill: "none", stroke, "stroke-width": lw, "stroke-linejoin": "round", "stroke-linecap": "round", class: "dmc-line" }, this.dash(style)), linesG);
                } else if (seg.length === 1) seg[0].lone = true;
                seg = [];
            };
            m.categories.forEach((_c, i) => {
                const v = vals[i];
                if (this.lineBreaksAt(i)) {
                    flush();
                    if (this.pointAtSpecial() && v !== null) { const p: Pt = { x: cx(i), y: yy(v), v, ls, i, lone: true }; linePts.push(p); }
                    return;
                }
                if (v === null) { flush(); return; }
                const p: Pt = { x: cx(i), y: yy(v), v, ls, i, lone: false };
                seg.push(p); linePts.push(p);
            });
            flush();
        });
        // Markers + hit targets.
        linePts.forEach(p => {
            const stroke = this.hc.on ? this.hc.fg : p.ls.color;
            const catId = m.categoryIds.get(panel)[p.i];
            const mk = (showMarkers || p.lone) ? this.svg("circle", { cx: p.x, cy: p.y, r: p.lone && m.isSpecial[p.i] ? mr + 1 : mr, fill: this.hc.on ? this.hc.bg : stroke, stroke: this.hc.on ? this.hc.fg : "#FFFFFF", "stroke-width": 1.2, class: "dmc-marker" }, linesG) : null;
            const hit = this.svg("circle", { cx: p.x, cy: p.y, r: Math.max(7, mr + 4), fill: "transparent", class: "dmc-clickable dmc-hit" }, linesG);
            hit.addEventListener("click", (e: MouseEvent) => { e.stopPropagation(); if (catId) this.select([catId], e); });
            hit.addEventListener("contextmenu", (e: MouseEvent) => { e.preventDefault(); e.stopPropagation(); this.selectionManager.showContextMenu(catId || {}, { x: e.clientX, y: e.clientY }); });
            this.addTooltip(hit, () => this.lineTooltip(panel, p.i, p.ls), () => catId ? [catId] : []);
            if (mk && catId) this.interactive.push({ el: mk, keys: [catId.getKey()] });
        });

        // Data labels with collision avoidance: reference labels, stack totals, line labels, then segment values.
        const labels = this.svg("g", { class: "dmc-labels" }, g);
        const placed: Box[] = [];
        const inPlot = (b: Box) => b.x >= inner.x && b.x + b.w <= inner.x + inner.w && b.y >= inner.y && b.y + b.h <= plot.y + plot.h + 1;
        const tryPlace = (b: Box) => inPlot(b) && !placed.some(o => intersects(o, b));
        const drawText = (b: Box, t: string, f: FontSpec, fill: string, rotate = false, cls = "") => {
            placed.push(b);
            const xm = b.x + b.w / 2, ym = b.y + b.h / 2;
            const attrs = Object.assign({ x: xm, y: ym + f.size * 0.33, "text-anchor": "middle", class: "dmc-label " + cls }, this.textAttrs(f, fill)) as Record<string, string | number>;
            if (rotate) attrs.transform = `rotate(-90 ${xm} ${ym})`;
            this.svg("text", attrs, labels, t);
        };
        refDraw.forEach(r => {
            const tw = this.measure(r.label, rlf), hh = th(rlf);
            const cands: Box[] = [{ x: plot.x + plot.w - tw - 4, y: r.y - hh - 2, w: tw, h: hh }, { x: plot.x + plot.w - tw - 4, y: r.y + 2, w: tw, h: hh }, { x: plot.x + 4, y: r.y - hh - 2, w: tw, h: hh }];
            const b = cands.find(tryPlace);
            if (!b) return;
            const hb = this.svg("rect", { x: b.x - 2, y: b.y - 1, width: b.w + 4, height: b.h + 2, rx: 2, fill: this.hc.on ? this.hc.bg : "#FFFFFF", opacity: 0.85 }, labels);
            hb.setAttribute("class", "dmc-label-bg");
            drawText(b, r.label, rlf, r.color, false, "dmc-reflabel");
        });
        const shownTotals = new Map<number, string>();
        const totalColor = this.hc.on ? this.hc.fg : this.color(s.columnLabels.color, TEXT_DARK);
        if (s.columnLabels.show.value && s.columnLabels.showTotals.value && hasCols && mode !== "clustered") {
            totals.forEach(t => {
                const v = t.pos + t.neg;
                const txt = this.fmtLabel(v, m.columns[0].format);
                const tw = this.measure(txt, { ...clf, bold: true }), hh = th(clf);
                const below = !(v >= 0 || t.pos > 0);
                const b: Box = !below ? { x: t.x - tw / 2, y: t.top - hh - 2, w: tw, h: hh } : { x: t.x - tw / 2, y: t.bottom + 2, w: tw, h: hh };
                if (tryPlace(b)) { drawText(b, txt, { ...clf, bold: true }, totalColor, false, "dmc-total"); shownTotals.set(Math.round(t.x), txt); }
            });
        }
        if (s.lineLabels.show.value) {
            const posMode = enumValue(s.lineLabels.position, "auto");
            linePts.forEach(p => {
                const txt = this.fmtLabel(p.v, p.ls.format);
                // A line equal to the stack total (e.g. TOTAL) would repeat the total label: skip it.
                if (shownTotals.get(Math.round(p.x)) === txt) return;
                const tw = this.measure(txt, llf), hh = th(llf);
                const above: Box = { x: p.x - tw / 2, y: p.y - mr - 3 - hh, w: tw, h: hh };
                const below: Box = { x: p.x - tw / 2, y: p.y + mr + 3, w: tw, h: hh };
                const cands = posMode === "above" ? [above] : posMode === "below" ? [below] : [above, below];
                const fill = this.hc.on ? this.hc.fg : s.lineLabels.useSeriesColor.value ? p.ls.color : this.color(s.lineLabels.color, TEXT_DARK);
                const b = cands.find(tryPlace);
                if (b) {
                    // White halo keeps line labels readable over columns.
                    const hb = this.svg("rect", { x: b.x - 2, y: b.y - 1, width: b.w + 4, height: b.h + 2, rx: 2, fill: this.hc.on ? this.hc.bg : "#FFFFFF", opacity: 0.85 }, labels);
                    hb.setAttribute("class", "dmc-label-bg");
                    drawText(b, txt, llf, fill, false, "dmc-linelabel");
                }
            });
        }
        segLabels.forEach(l => { const a = l.alts.find(x => tryPlace(x.box)); if (a) drawText(a.box, l.text, clf, l.color, a.rotate, "dmc-seglabel"); });
    }

    /* ---------------- tooltips ---------------- */

    private addTooltip(el: SVGElement, items: () => VisualTooltipDataItem[], ids: () => ISelectionId[]): void {
        const svc = this.host.tooltipService;
        if (!svc || !svc.enabled()) return;
        const coords = (e: MouseEvent) => [e.clientX, e.clientY];
        el.addEventListener("mouseover", (e: MouseEvent) => svc.show({ dataItems: items(), identities: ids(), coordinates: coords(e), isTouchEvent: false }));
        el.addEventListener("mousemove", (e: MouseEvent) => svc.move({ dataItems: items(), identities: ids(), coordinates: coords(e), isTouchEvent: false }));
        el.addEventListener("mouseout", () => svc.hide({ immediately: false, isTouchEvent: false }));
    }
    private baseTip(panel: string, i: number): VisualTooltipDataItem[] {
        const m = this.model;
        const out: VisualTooltipDataItem[] = [{ displayName: m.categoryName, value: m.categoryFull[i] }];
        if (m.hasPanels) out.push({ displayName: m.smName, value: panel });
        return out;
    }
    private extraTips(panel: string, i: number): VisualTooltipDataItem[] {
        return this.model.tooltips.map(t => ({ displayName: t.name, value: this.fmtFull(t.values.get(panel)[i], t.format) }));
    }
    private segmentTooltip(panel: string, i: number, cs: SeriesModel, abs: number): VisualTooltipDataItem[] {
        const m = this.model;
        const out = this.baseTip(panel, i);
        if (m.hasLegend) out.push({ displayName: m.legendName, value: cs.legendValue || "" });
        const v = cs.values.get(panel)[i];
        out.push({ displayName: cs.measureName, value: this.fmtFull(v, cs.format), color: cs.color });
        if (this.colMode() === "stacked100" && v !== null && abs > 0) out.push({ displayName: "Share of column", value: this.fmtPct(Math.abs(v) / abs) });
        let total = 0, any = false;
        m.columns.forEach(c => { const x = c.values.get(panel)[i]; if (x !== null) { total += x; any = true; } });
        if (this.colMode() !== "clustered" && m.columns.length > 1 && any) out.push({ displayName: "Column total", value: this.fmtFull(total, cs.format) });
        return out.concat(this.extraTips(panel, i));
    }
    private lineTooltip(panel: string, i: number, ls: SeriesModel): VisualTooltipDataItem[] {
        const out = this.baseTip(panel, i);
        out.push({ displayName: ls.name, value: this.fmtFull(ls.values.get(panel)[i], ls.format), color: ls.color });
        return out.concat(this.extraTips(panel, i));
    }
    private categoryTooltip(panel: string, i: number): VisualTooltipDataItem[] {
        const m = this.model;
        const out = this.baseTip(panel, i);
        m.columns.forEach(c => out.push({ displayName: c.name, value: this.fmtFull(c.values.get(panel)[i], c.format), color: c.color }));
        m.lines.forEach(l => out.push({ displayName: l.name, value: this.fmtFull(l.values.get(panel)[i], l.format), color: l.color }));
        return out.concat(this.extraTips(panel, i));
    }

    /* ---------------- selection ---------------- */

    private select(ids: ISelectionId[], e: MouseEvent): void {
        if (!this.allowInteractions) return;
        const multi = e.ctrlKey || e.metaKey;
        this.selectionManager.select(ids, multi).then(() => this.applySelection());
    }
    private applySelection(): void {
        const sel = (this.selectionManager.getSelectionIds() as ISelectionId[]).map(id => id.getKey());
        const set = new Set(sel);
        this.interactive.forEach(it => {
            const on = !set.size || it.keys.some(k => set.has(k));
            it.el.setAttribute("opacity", on ? "1" : "0.35");
        });
    }
}
