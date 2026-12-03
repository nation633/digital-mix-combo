/*
 *  Combo chart - turns the categorical DataView into a chart model.
 *  X-axis = one or more category columns (a hierarchy / several fields are joined or the deepest level is used),
 *  an optional Small multiples column,
 *  values grouped by Column legend (one group when no legend is bound).
 */
"use strict";

import powerbi from "powerbi-visuals-api";
import { COLUMN_PALETTE, LINE_PALETTE } from "./settings";
import { Formatter } from "./format";

import DataView = powerbi.DataView;
import DataViewValueColumn = powerbi.DataViewValueColumn;
import DataViewValueColumnGroup = powerbi.DataViewValueColumnGroup;
import DataViewCategoryColumn = powerbi.DataViewCategoryColumn;
import ISelectionId = powerbi.visuals.ISelectionId;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import PrimitiveValue = powerbi.PrimitiveValue;

export type Num = number | null;

export interface SeriesModel {
    key: string;
    name: string;
    kind: "column" | "line";
    color: string;
    style: string;                    // lines only
    format?: string;                  // measure format string
    measureName: string;
    legendValue?: string;
    /** Values per panel, aligned with ChartModel.categories. */
    values: Map<string, Num[]>;
    /** Row index (into the categorical arrays) per panel/category, for selection ids. */
    rows: Map<string, number[]>;
    selectionId?: ISelectionId;       // legend-group series identity (for selection + colour selector)
    groupIndex: number;               // index into values.grouped() (-1 for lines)
    /** True for the first measure of a legend group (owns the colour picker). */
    ownsColor: boolean;
    colorSelector: powerbi.data.Selector;
}

export interface TooltipField { name: string; format?: string; values: Map<string, Num[]>; }

export interface ChartModel {
    categories: string[];             // display label per category (after pinning / continuous sort)
    categoryFull: string[];           // all hierarchy levels joined (tooltips)
    isSpecial: boolean[];
    categoryIsDate: boolean;
    /** True when the X-axis is to scale (single date / number field, axis type "continuous"). */
    continuous: boolean;
    /** Horizontal slot of every category: its index, or the to-scale position when continuous. */
    slots: number[];
    slotCount: number;
    panels: string[];                 // [""] when Small multiples is not bound
    hasPanels: boolean;
    hasLegend: boolean;
    columns: SeriesModel[];
    lines: SeriesModel[];
    tooltips: TooltipField[];
    /** Selection id per panel/category (category [+ small multiple]). */
    categoryIds: Map<string, (ISelectionId | null)[]>;
    categoryName: string;
    legendName: string;
    smName: string;
    columnMeasureNames: string[];
    lineMeasureNames: string[];
    nullCount: number;
    /** Selection id for one stacked segment: category [+ small multiple] [+ legend series]. */
    segmentId: (row: number, s: SeriesModel) => ISelectionId | null;
}

export interface BuildOptions {
    lineAggregation: string;
    specialLabels: string[];
    specialExact: boolean;
    pin: string;                      // none | first | last
    axisType: string;                 // categorical | continuous
    hierarchy: string;                // concat | deepest
    fmt: Formatter;
}

function label(v: PrimitiveValue): string {
    if (v === null || v === undefined || v === "") return "(Blank)";
    if (v instanceof Date) return v.toLocaleDateString();
    return String(v);
}
function rawKey(v: PrimitiveValue): string {
    if (v === null || v === undefined || v === "") return "\u0000blank";
    if (v instanceof Date) return "d" + v.getTime();
    return typeof v + String(v);
}
function rawNumber(v: PrimitiveValue): number | null {
    if (v instanceof Date) return v.getTime();
    return typeof v === "number" && isFinite(v) ? v : null;
}
export function parseLabelList(text: string): string[] {
    return (text || "").split(",").map(x => x.trim()).filter(x => x.length > 0);
}
function toNum(v: PrimitiveValue): Num {
    if (v === null || v === undefined || v === "") return null;
    if (typeof v === "number") return isFinite(v) ? v : null;
    if (typeof v === "boolean") return v ? 1 : 0;
    const n = Number(String(v).replace(/[ ,]/g, ""));
    return isFinite(n) ? n : null;
}
function objColor(objects: powerbi.DataViewObjects | undefined, obj: string, prop: string): string | undefined {
    const o = objects && objects[obj] as { [k: string]: unknown };
    const f = o && o[prop] as { solid?: { color?: string } };
    return f && f.solid && f.solid.color ? f.solid.color : undefined;
}
function objText(objects: powerbi.DataViewObjects | undefined, obj: string, prop: string): string | undefined {
    const o = objects && objects[obj] as { [k: string]: unknown };
    const v = o && o[prop];
    return typeof v === "string" ? v : undefined;
}
function hasRole(c: DataViewValueColumn, role: string): boolean { return !!(c.source.roles && c.source.roles[role]); }

/** Aggregates the per-legend-group values of a line/tooltip measure into one value per category. */
export function aggregate(vals: Num[], mode: string): Num {
    const nn = vals.filter(v => v !== null) as number[];
    if (!nn.length) return null;
    if (mode === "first") return nn[0];
    if (mode === "sum") return nn.reduce((a, b) => a + b, 0);
    const same = nn.every(v => Math.abs(v - nn[0]) <= Math.abs(nn[0]) * 1e-9);
    return same ? nn[0] : nn.reduce((a, b) => a + b, 0);
}

export function buildModel(dv: DataView | undefined, host: IVisualHost, opts: BuildOptions): ChartModel | null {
    const cat = dv && dv.categorical;
    if (!cat || !cat.categories || !cat.categories.length) return null;
    const catCols: DataViewCategoryColumn[] = cat.categories.filter(c => c.source.roles && c.source.roles.category);
    if (!catCols.length) return null;
    const catCol = catCols[0];
    const smCol: DataViewCategoryColumn | undefined = cat.categories.find(c => c.source.roles && c.source.roles.smallMultiples);
    const valueCols = cat.values;
    const groups: DataViewValueColumnGroup[] = valueCols ? valueCols.grouped() : [];
    const legendSource = valueCols && valueCols.source;     // set when Column legend is bound
    const hasLegend = !!(legendSource && legendSource.roles && legendSource.roles.columnLegend);
    const n = catCol.values.length;
    const fmt = opts.fmt;
    const single = catCols.length === 1;
    const isDateCol = single && (catCol.source.type ? !!catCol.source.type.dateTime : catCol.values.some(v => v instanceof Date));

    // Unique categories in the order Power BI sends them (first appearance), then pinned / sorted.
    interface Raw { key: string; label: string; full: string; raw: number | null; special: boolean; }
    const first: Raw[] = [];
    const firstIdx = new Map<string, number>();
    const rowKey: string[] = [];
    const rowPanel: string[] = [];
    const panels: string[] = [];
    const matches = (txt: string): boolean => {
        if (!opts.specialLabels.length) return false;
        const t = txt.trim();
        return opts.specialLabels.some(sp => opts.specialExact ? t === sp : t.toUpperCase() === sp.toUpperCase());
    };
    for (let i = 0; i < n; i++) {
        const levels = catCols.map(c => fmt.category(c.values[i], c.source.format));
        const key = catCols.map(c => rawKey(c.values[i])).join("\u0001");
        if (!firstIdx.has(key)) {
            const lbl = opts.hierarchy === "deepest" ? levels[levels.length - 1] : levels.join(" \u00B7 ");
            firstIdx.set(key, first.length);
            first.push({ key, label: lbl, full: levels.join(" \u00B7 "), raw: single ? rawNumber(catCol.values[i]) : null, special: levels.some(matches) || matches(lbl) });
        }
        rowKey.push(key);
        const p = smCol ? label(smCol.values[i]) : "";
        if (panels.indexOf(p) < 0) panels.push(p);
        rowPanel.push(p);
    }
    let regular = first.filter(c => !c.special), special = first.filter(c => c.special);
    const toScale = opts.axisType === "continuous" && single && regular.length > 1 && regular.every(c => c.raw !== null);
    if (toScale) regular = regular.slice().sort((a, b) => (a.raw as number) - (b.raw as number));
    const specialFirst = opts.pin === "first";
    const sentOrder = opts.pin === "none" && !toScale;       // keep exactly the order Power BI sent
    const ordered = sentOrder ? first : specialFirst ? special.concat(regular) : regular.concat(special);
    const categories = ordered.map(c => c.label);
    const categoryFull = ordered.map(c => c.full);
    const isSpecial = ordered.map(c => c.special);
    const catIdx = new Map<string, number>();
    ordered.forEach((c, i) => catIdx.set(c.key, i));
    const rowCat: number[] = rowKey.map(k => catIdx.get(k) as number);
    // Slots: index, or (continuous) position proportional to the value with the specials in extra slots.
    let slots: number[] = ordered.map((_, i) => i), slotCount = ordered.length;
    if (toScale) {
        const vals = regular.map(c => c.raw as number);
        let gap = Infinity;
        for (let i = 1; i < vals.length; i++) { const d = vals[i] - vals[i - 1]; if (d > 0) gap = Math.min(gap, d); }
        const span = vals[vals.length - 1] - vals[0];
        if (!isFinite(gap) || gap <= 0) gap = 1;
        if (span / gap > 4000) gap = span / 4000;
        const regSlots = Math.round(span / gap) + 1;
        const offset = specialFirst ? special.length : 0;
        slots = ordered.map((c, i) => {
            if (c.special) return specialFirst ? i : regSlots + (i - regular.length);
            return offset + Math.round(((c.raw as number) - vals[0]) / gap);
        });
        slotCount = regSlots + special.length;
    }
    const catColForId = (b: ReturnType<IVisualHost["createSelectionIdBuilder"]>, i: number) => { catCols.forEach(c => { b = b.withCategory(c, i); }); return b; };
    const blank = (): Num[] => categories.map(() => null);
    const blankRows = (): number[] => categories.map(() => -1);

    const categoryIds = new Map<string, (ISelectionId | null)[]>();
    panels.forEach(p => categoryIds.set(p, categories.map(() => null)));
    for (let i = 0; i < n; i++) {
        let b = catColForId(host.createSelectionIdBuilder(), i);
        if (smCol) b = b.withCategory(smCol, i);
        categoryIds.get(rowPanel[i])[rowCat[i]] = b.createSelectionId();
    }

    const columns: SeriesModel[] = [];
    const lineAcc = new Map<string, { col: DataViewValueColumn; per: Map<string, Num[][]> }>();
    const tipAcc = new Map<string, { col: DataViewValueColumn; per: Map<string, Num[][]> }>();
    const columnMeasureNames: string[] = [];
    const lineMeasureNames: string[] = [];
    let nullCount = 0;
    const measureColumns = (dv.metadata && dv.metadata.columns) || [];
    const metaObjects = (queryName: string): powerbi.DataViewObjects | undefined => {
        const m = measureColumns.find(c => c.queryName === queryName && c.objects);
        return m && m.objects;
    };

    groups.forEach((g, gi) => {
        const legendValue = hasLegend ? label(g.name as PrimitiveValue) : undefined;
        const groupId = hasLegend ? host.createSelectionIdBuilder().withSeries(valueCols, g).createSelectionId() : undefined;
        const colMeasures = g.values.filter(c => hasRole(c, "columnValues"));
        colMeasures.forEach((c, mi) => {
            const qn = c.source.queryName || c.source.displayName;
            if (columnMeasureNames.indexOf(c.source.displayName) < 0) columnMeasureNames.push(c.source.displayName);
            const values = new Map<string, Num[]>(); const rows = new Map<string, number[]>();
            panels.forEach(p => { values.set(p, blank()); rows.set(p, blankRows()); });
            for (let i = 0; i < n; i++) {
                const v = toNum(c.values[i]);
                if (v === null) nullCount++;
                values.get(rowPanel[i])[rowCat[i]] = v; rows.get(rowPanel[i])[rowCat[i]] = i;
            }
            const idx = columns.length;
            let name: string, colorObj: string | undefined, selector: powerbi.data.Selector;
            if (hasLegend) {
                name = colMeasures.length > 1 ? `${legendValue} \u00B7 ${c.source.displayName}` : legendValue;
                colorObj = mi === 0 ? objColor(g.objects, "columnColors", "fill") : undefined;
                selector = groupId.getSelector();
            } else {
                name = c.source.displayName;
                colorObj = objColor(c.source.objects || metaObjects(qn), "columnColors", "fill");
                selector = { metadata: qn };
            }
            let colr = colorObj;
            if (!colr) colr = hasLegend ? COLUMN_PALETTE[gi % COLUMN_PALETTE.length] : COLUMN_PALETTE[idx % COLUMN_PALETTE.length];
            if (hasLegend && mi > 0) {
                const base = objColor(g.objects, "columnColors", "fill") || COLUMN_PALETTE[gi % COLUMN_PALETTE.length];
                colr = shade(base, mi * 0.22);
            }
            columns.push({
                key: `c|${gi}|${qn}`, name, kind: "column", color: colr, style: "solid", format: c.source.format,
                measureName: c.source.displayName, legendValue, values, rows, selectionId: groupId, colorSelector: selector,
                groupIndex: gi, ownsColor: hasLegend ? mi === 0 : true
            });
        });
        g.values.forEach(c => {
            const isLine = hasRole(c, "lineValues"), isTip = hasRole(c, "tooltips");
            if (!isLine && !isTip) return;
            const qn = (c.source.queryName || c.source.displayName) + (isLine ? "|L" : "|T");
            const acc = isLine ? lineAcc : tipAcc;
            if (!acc.has(qn)) {
                const per = new Map<string, Num[][]>();
                panels.forEach(p => per.set(p, categories.map(() => [])));
                acc.set(qn, { col: c, per });
            }
            const a = acc.get(qn);
            for (let i = 0; i < n; i++) a.per.get(rowPanel[i])[rowCat[i]].push(toNum(c.values[i]));
        });
    });

    const mode = hasLegend ? opts.lineAggregation : "first";
    const lines: SeriesModel[] = [];
    lineAcc.forEach((a, k) => {
        const qn = a.col.source.queryName || a.col.source.displayName;
        const objs = a.col.source.objects || metaObjects(qn);
        const values = new Map<string, Num[]>(); const rows = new Map<string, number[]>();
        panels.forEach(p => {
            values.set(p, a.per.get(p).map(v => aggregate(v, mode)));
            rows.set(p, blankRows());
        });
        for (let i = 0; i < n; i++) rows.get(rowPanel[i])[rowCat[i]] = i;
        lineMeasureNames.push(a.col.source.displayName);
        const li = lines.length;
        lines.push({
            key: "l|" + k, name: a.col.source.displayName, kind: "line",
            color: objColor(objs, "lineColors", "fill") || LINE_PALETTE[li % LINE_PALETTE.length],
            style: objText(objs, "lineColors", "style") || (li === 0 ? "solid" : "dashed"),
            format: a.col.source.format, measureName: a.col.source.displayName, values, rows, colorSelector: { metadata: qn },
            groupIndex: -1, ownsColor: true
        });
    });
    const tooltips: TooltipField[] = [];
    tipAcc.forEach(a => {
        const values = new Map<string, Num[]>();
        panels.forEach(p => values.set(p, a.per.get(p).map(v => aggregate(v, mode))));
        tooltips.push({ name: a.col.source.displayName, format: a.col.source.format, values });
    });

    return {
        categories, categoryFull, isSpecial, categoryIsDate: isDateCol, continuous: toScale, slots, slotCount, panels, hasPanels: !!smCol, hasLegend, columns, lines, tooltips, categoryIds,
        categoryName: catCols.map(c => c.source.displayName).join(" \u00B7 "), legendName: hasLegend ? legendSource.displayName : "",
        smName: smCol ? smCol.source.displayName : "", columnMeasureNames, lineMeasureNames, nullCount,
        segmentId: (row: number, sm: SeriesModel) => {
            if (row < 0) return null;
            let b = catColForId(host.createSelectionIdBuilder(), row);
            if (smCol) b = b.withCategory(smCol, row);
            if (hasLegend && sm.groupIndex >= 0) b = b.withSeries(valueCols, groups[sm.groupIndex]);
            return b.createSelectionId();
        }
    };
}

/** Darkens (t > 0) a hex colour toward a deep green-grey. */
export function shade(hex: string, t: number): string {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
    if (!m) return hex;
    const v = parseInt(m[1], 16);
    const mix = (c: number, d: number) => Math.round(c + (d - c) * Math.min(1, t));
    const r = mix((v >> 16) & 255, 20), g = mix((v >> 8) & 255, 50), b = mix(v & 255, 40);
    return "#" + [r, g, b].map(x => x.toString(16).padStart(2, "0")).join("");
}
