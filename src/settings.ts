/*
 *  Combo chart - format pane model (formatting model API).
 *  Global font family on the Text card (default Calibri); every text area has its own
 *  font family / size / bold / italic, and uses the global family unless overridden.
 */
"use strict";

import powerbi from "powerbi-visuals-api";
import { formattingSettings } from "powerbi-visuals-utils-formattingmodel";

import SimpleCard = formattingSettings.SimpleCard;
import Slice = formattingSettings.Slice;

export const MIN_FONT = 8;
export const DEFAULT_FONT = "Calibri";
export const DEFAULT_FONT_CSS = "Calibri, \"Segoe UI\", Arial, sans-serif";
export const TEXT_DARK = "#252423";
export const TEXT_SOFT = "#4A5852";

/** Corporate greens / greys. Column series cycle through these, lines through LINE_PALETTE. */
export const COLUMN_PALETTE = ["#006341", "#5FA88A", "#A9CDBB", "#7F8C86", "#2E7D5B", "#C9D6CF", "#94A39C", "#D7E6DE", "#3F5E52", "#B5C4BC"];
export const LINE_PALETTE = ["#3B4A45", "#8A9A93", "#C98A1A", "#4A5A6E", "#004B32", "#9C6B3F"];

function range(min: number, max: number): powerbi.visuals.NumUpDownFormat {
    return { minValue: { type: powerbi.visuals.ValidatorType.Min, value: min }, maxValue: { type: powerbi.visuals.ValidatorType.Max, value: max } };
}
function num(name: string, displayName: string, value: number, min: number, max: number, description?: string): formattingSettings.NumUpDown {
    return new formattingSettings.NumUpDown({ name, displayName, value, description, options: range(min, max) });
}
function toggle(name: string, displayName: string, value: boolean, description?: string): formattingSettings.ToggleSwitch {
    return new formattingSettings.ToggleSwitch({ name, displayName, value, description });
}
function color(name: string, displayName: string, value: string, description?: string): formattingSettings.ColorPicker {
    return new formattingSettings.ColorPicker({ name, displayName, value: { value }, description });
}
function text(name: string, displayName: string, value: string, placeholder = "", description?: string): formattingSettings.TextInput {
    return new formattingSettings.TextInput({ name, displayName, value, placeholder, description });
}
function dropdown(name: string, displayName: string, items: powerbi.IEnumMember[], index = 0, description?: string): formattingSettings.ItemDropdown {
    return new formattingSettings.ItemDropdown({ name, displayName, items, value: items[index], description });
}
export function enumValue(d: formattingSettings.ItemDropdown, fallback: string): string {
    return d && d.value && d.value.value !== undefined ? String(d.value.value) : fallback;
}

/** Per-area font: "override global" toggle + family / size / bold / italic. */
export interface AreaFont { override: formattingSettings.ToggleSwitch; control: formattingSettings.FontControl; slices: Slice[]; }
function areaFont(prefix: string, size: number, bold = false): AreaFont {
    const override = toggle(prefix + "OverrideFont", "Override global font family", false,
        "Off: this text uses the Global font family from the Text card. On (or pick a font other than Calibri): use this card's font family.");
    const control = new formattingSettings.FontControl({
        name: prefix + "Font",
        displayName: "Font",
        fontFamily: new formattingSettings.FontPicker({ name: prefix + "FontFamily", value: DEFAULT_FONT }),
        fontSize: new formattingSettings.NumUpDown({ name: prefix + "FontSize", value: size, options: range(MIN_FONT, 48) }),
        bold: new formattingSettings.ToggleSwitch({ name: prefix + "Bold", value: bold }),
        italic: new formattingSettings.ToggleSwitch({ name: prefix + "Italic", value: false })
    });
    return { override, control, slices: [override, control] };
}

export const DISPLAY_UNITS: powerbi.IEnumMember[] = [
    { value: "measure", displayName: "Measure's own format (default)" },
    { value: "auto", displayName: "Auto (K / M / bn)" }, { value: "none", displayName: "None (full numbers)" },
    { value: "K", displayName: "Thousands" }, { value: "M", displayName: "Millions" }, { value: "B", displayName: "Billions" }
];
const COLUMN_MODES: powerbi.IEnumMember[] = [
    { value: "stacked", displayName: "Stacked" }, { value: "clustered", displayName: "Clustered" }, { value: "stacked100", displayName: "100% stacked" }
];
const MATCH_MODES: powerbi.IEnumMember[] = [
    { value: "ignoreCase", displayName: "Ignore upper / lower case" }, { value: "exact", displayName: "Exact match (case-sensitive)" }
];
const PIN_MODES: powerbi.IEnumMember[] = [
    { value: "none", displayName: "Keep the order Power BI sends" }, { value: "first", displayName: "Pin first" }, { value: "last", displayName: "Pin last" }
];
const SPECIAL_LINE_MODES: powerbi.IEnumMember[] = [
    { value: "hide", displayName: "Hide (no line point there)" },
    { value: "point", displayName: "Unconnected marker there" }
];
const LINE_AGG: powerbi.IEnumMember[] = [
    { value: "auto", displayName: "Auto (same in every group, else sum)" },
    { value: "sum", displayName: "Sum of legend groups" },
    { value: "first", displayName: "First legend group" }
];
const LINE_AXIS: powerbi.IEnumMember[] = [
    { value: "auto", displayName: "Auto (per line: right axis only when its scale differs a lot)" },
    { value: "primary", displayName: "Same axis as columns" },
    { value: "secondary", displayName: "Secondary axis (right)" }
];
const REF_AXIS: powerbi.IEnumMember[] = [
    { value: "primary", displayName: "Primary axis" }, { value: "secondary", displayName: "Secondary axis (when shown)" }
];
export const LINE_STYLES: powerbi.IEnumMember[] = [
    { value: "solid", displayName: "Solid" }, { value: "dashed", displayName: "Dashed" }, { value: "dotted", displayName: "Dotted" }
];
const LEGEND_POS: powerbi.IEnumMember[] = [
    { value: "top", displayName: "Top" }, { value: "bottom", displayName: "Bottom" },
    { value: "left", displayName: "Left" }, { value: "right", displayName: "Right" }
];
const LEGEND_SORT: powerbi.IEnumMember[] = [
    { value: "data", displayName: "Data order (as sorted in Power BI)" }, { value: "az", displayName: "A to Z" }, { value: "za", displayName: "Z to A" }
];
const LABEL_ANGLE: powerbi.IEnumMember[] = [
    { value: "auto", displayName: "Auto" }, { value: "0", displayName: "Horizontal" },
    { value: "45", displayName: "45\u00B0" }, { value: "90", displayName: "Vertical" }
];
const LABEL_OVERFLOW: powerbi.IEnumMember[] = [
    { value: "auto", displayName: "Auto (wrap, then rotate)" }, { value: "wrap", displayName: "Wrap onto lines" }, { value: "truncate", displayName: "Shorten with \u2026" }
];
const CROWDED: powerbi.IEnumMember[] = [
    { value: "thin", displayName: "Fit to width (thin the labels)" }, { value: "scroll", displayName: "Scroll horizontally" }
];
const AXIS_TYPE: powerbi.IEnumMember[] = [
    { value: "categorical", displayName: "Categorical (equal spacing)" }, { value: "continuous", displayName: "Continuous (dates / numbers to scale)" }
];
const HIERARCHY: powerbi.IEnumMember[] = [
    { value: "concat", displayName: "Join all levels (Q1 \u00B7 Jan)" }, { value: "deepest", displayName: "Deepest level only" }
];
const SM_SCALE: powerbi.IEnumMember[] = [
    { value: "shared", displayName: "Shared (same y-axis in every panel)" },
    { value: "independent", displayName: "Independent (each panel fits its data)" }
];
const LINE_LABEL_POS: powerbi.IEnumMember[] = [
    { value: "auto", displayName: "Auto (above, else below)" }, { value: "above", displayName: "Above" }, { value: "below", displayName: "Below" }
];

class TextCard extends SimpleCard {
    globalFontFamily = new formattingSettings.FontPicker({
        name: "globalFontFamily", displayName: "Global font family", value: DEFAULT_FONT,
        description: "Applies to every text element. Each card can override it."
    });
    name = "text"; displayName = "Text";
    slices: Slice[] = [this.globalFontFamily];
}

class SpecialCard extends SimpleCard {
    labels = text("specialLabels", "Special category labels", "", "e.g. YTD, Total, QTD, FY",
        "Comma-separated category labels that get special treatment. Leave empty for a plain combo chart.");
    matchMode = dropdown("matchMode", "Match", MATCH_MODES, 0);
    breakLines = toggle("breakLines", "Break lines at special categories", false, "Lines stop before a special category and restart after it instead of connecting through it.");
    lineMode = dropdown("lineMode", "Line value at a special category", SPECIAL_LINE_MODES, 0);
    pin = dropdown("pin", "Position", PIN_MODES, 0);
    ownScale = toggle("ownScale", "Special columns on their own scale", false, "Draws special columns scaled to their own maximum (marked with \u2248) so the other columns stay readable.");
    useColor = toggle("useColor", "Different colour for special columns", false, "Special columns use shades of one colour instead of the series colours.");
    color = color("color", "Special column colour", "#2E4A3F");
    name = "special"; displayName = "Special categories";
    slices: Slice[] = [this.labels, this.matchMode, this.breakLines, this.lineMode, this.pin, this.ownScale, this.useColor, this.color];
}

class ColumnsCard extends SimpleCard {
    mode = dropdown("mode", "Column mode", COLUMN_MODES, 0);
    columnGap = num("columnGap", "Column gap (%)", 35, 0, 90, "Gap between categories as a % of the category width.");
    clusterGap = num("clusterGap", "Gap inside a cluster (px)", 2, 0, 20);
    segmentBorder = toggle("segmentBorder", "White line between stacked segments", true);
    cornerRadius = num("cornerRadius", "Top corner radius (px)", 0, 0, 12);
    name = "columns"; displayName = "Columns";
    slices: Slice[] = [this.mode, this.columnGap, this.clusterGap, this.segmentBorder, this.cornerRadius];
}

/** Per-series colour slices are added at runtime (one ColorPicker per series, with a selector). */
export class ColumnColorsCard extends SimpleCard {
    name = "columnColors"; displayName = "Column colours";
    slices: Slice[] = [];
}
export class LineColorsCard extends SimpleCard {
    name = "lineColors"; displayName = "Line colours & styles";
    slices: Slice[] = [];
}

class LinesCard extends SimpleCard {
    lineWidth = num("lineWidth", "Line width (px)", 2, 1, 10);
    showMarkers = toggle("showMarkers", "Show markers", true);
    markerSize = num("markerSize", "Marker radius (px)", 3, 1, 12);
    smooth = toggle("smooth", "Smooth lines", false);
    area = toggle("area", "Area fill under lines", false);
    areaOpacity = num("areaOpacity", "Area opacity (%)", 18, 2, 100);
    lineAggregation = dropdown("lineAggregation", "Line value when Column legend is bound", LINE_AGG, 0);
    name = "lines"; displayName = "Lines";
    slices: Slice[] = [this.lineWidth, this.showMarkers, this.markerSize, this.smooth, this.area, this.areaOpacity, this.lineAggregation];
}

class ColumnLabelsCard extends SimpleCard {
    show = toggle("show", "Column data labels", true);
    topLevelSlice = this.show;
    showTotals = toggle("showTotals", "Show totals on stacked columns", true);
    showSegments = toggle("showSegments", "Segment values (inside column / above bar)", true);
    percent100 = toggle("percent100", "Show share % in 100% stacks", true);
    autoContrast = toggle("autoContrast", "Auto contrast inside segments", true);
    font = areaFont("columnLabel", 10);
    color = color("color", "Colour", TEXT_DARK);
    name = "columnLabels"; displayName = "Column data labels";
    slices: Slice[] = [this.showTotals, this.showSegments, this.percent100, this.autoContrast, ...this.font.slices, this.color];
}

class LineLabelsCard extends SimpleCard {
    show = toggle("show", "Line data labels", true);
    topLevelSlice = this.show;
    position = dropdown("position", "Position", LINE_LABEL_POS, 0);
    useSeriesColor = toggle("useSeriesColor", "Use line colour", true);
    font = areaFont("lineLabel", 10);
    color = color("color", "Colour (when not using line colour)", TEXT_DARK);
    name = "lineLabels"; displayName = "Line data labels";
    slices: Slice[] = [this.position, this.useSeriesColor, ...this.font.slices, this.color];
}

class NumbersCard extends SimpleCard {
    displayUnits = dropdown("displayUnits", "Display units", DISPLAY_UNITS, 0,
        "Default: every measure uses its own Power BI format string (currency, %, decimals). Pick a unit to override it.");
    autoDecimals = toggle("autoDecimals", "Automatic decimal places", true, "Applies when display units override the measure's format.");
    decimals = num("decimals", "Decimal places", 1, 0, 6);
    suffix = text("suffix", "Suffix", "", "e.g. units", "Added after data labels (not tooltips).");
    name = "numbers"; displayName = "Number format";
    slices: Slice[] = [this.displayUnits, this.autoDecimals, this.decimals, this.suffix];
}

class XAxisCard extends SimpleCard {
    show = toggle("show", "X-axis", true);
    topLevelSlice = this.show;
    font = areaFont("x", 11);
    color = color("color", "Label colour", TEXT_SOFT);
    axisType = dropdown("axisType", "Axis type", AXIS_TYPE, 0, "Continuous places single date / number categories to scale and keeps the Power BI order otherwise.");
    hierarchy = dropdown("hierarchy", "Hierarchy / several fields", HIERARCHY, 0);
    labelAngle = dropdown("labelAngle", "Label angle", LABEL_ANGLE, 0);
    overflow = dropdown("overflow", "Long labels", LABEL_OVERFLOW, 0);
    crowded = dropdown("crowded", "Many categories", CROWDED, 0);
    minStep = num("minStep", "Minimum width per category when scrolling (px)", 28, 8, 200);
    showTitle = toggle("showTitle", "Show title", false);
    titleText = text("titleText", "Title text", "", "Field name");
    name = "xAxis"; displayName = "X-axis";
    slices: Slice[] = [...this.font.slices, this.color, this.axisType, this.hierarchy, this.labelAngle, this.overflow, this.crowded, this.minStep, this.showTitle, this.titleText];
}

class YAxisCard extends SimpleCard {
    show = toggle("show", "Y-axis", true);
    topLevelSlice = this.show;
    font = areaFont("y", 10);
    color = color("color", "Label colour", TEXT_SOFT);
    startAtZero = toggle("startAtZero", "Start at zero", true);
    showGridlines = toggle("showGridlines", "Gridlines", true);
    gridColor = color("gridColor", "Gridline colour", "#E3EAE6");
    showTitle = toggle("showTitle", "Show title", false);
    titleText = text("titleText", "Title text", "", "Column measures");
    lineAxis = dropdown("lineAxis", "Lines plotted on", LINE_AXIS, 0);
    showSecondary = toggle("showSecondary", "Show secondary axis labels", true);
    secondaryTitleText = text("secondaryTitleText", "Secondary title text", "", "Line measures");
    name = "yAxis"; displayName = "Y-axis";
    slices: Slice[] = [...this.font.slices, this.color, this.startAtZero, this.showGridlines, this.gridColor, this.showTitle, this.titleText, this.lineAxis, this.showSecondary, this.secondaryTitleText];
}

const REF_COLORS = ["#C98A1A", "#7A2E2E", "#3F5E52"];
class RefLinesCard extends SimpleCard {
    show = toggle("show", "Reference lines", false);
    topLevelSlice = this.show;
    on1 = toggle("on1", "Line 1", false); value1 = num("value1", "Line 1 \u2013 value", 0, -1e15, 1e15); label1 = text("label1", "Line 1 \u2013 label", "Target", "Target"); color1 = color("color1", "Line 1 \u2013 colour", REF_COLORS[0]); axis1 = dropdown("axis1", "Line 1 \u2013 axis", REF_AXIS, 0); style1 = dropdown("style1", "Line 1 \u2013 style", LINE_STYLES, 1);
    on2 = toggle("on2", "Line 2", false); value2 = num("value2", "Line 2 \u2013 value", 0, -1e15, 1e15); label2 = text("label2", "Line 2 \u2013 label", "", "Label"); color2 = color("color2", "Line 2 \u2013 colour", REF_COLORS[1]); axis2 = dropdown("axis2", "Line 2 \u2013 axis", REF_AXIS, 0); style2 = dropdown("style2", "Line 2 \u2013 style", LINE_STYLES, 1);
    on3 = toggle("on3", "Line 3", false); value3 = num("value3", "Line 3 \u2013 value", 0, -1e15, 1e15); label3 = text("label3", "Line 3 \u2013 label", "", "Label"); color3 = color("color3", "Line 3 \u2013 colour", REF_COLORS[2]); axis3 = dropdown("axis3", "Line 3 \u2013 axis", REF_AXIS, 0); style3 = dropdown("style3", "Line 3 \u2013 style", LINE_STYLES, 1);
    font = areaFont("ref", 10);
    name = "refLines"; displayName = "Reference lines";
    slices: Slice[] = [this.on1, this.value1, this.label1, this.color1, this.axis1, this.style1,
        this.on2, this.value2, this.label2, this.color2, this.axis2, this.style2,
        this.on3, this.value3, this.label3, this.color3, this.axis3, this.style3, ...this.font.slices];
    /** Active reference lines. */
    lines(): { value: number; label: string; color: string; axis: string; style: string }[] {
        if (!this.show.value) return [];
        const o = [[this.on1, this.value1, this.label1, this.color1, this.axis1, this.style1], [this.on2, this.value2, this.label2, this.color2, this.axis2, this.style2], [this.on3, this.value3, this.label3, this.color3, this.axis3, this.style3]];
        return o.filter(r => (r[0] as formattingSettings.ToggleSwitch).value).map(r => ({
            value: Number((r[1] as formattingSettings.NumUpDown).value) || 0, label: ((r[2] as formattingSettings.TextInput).value || "") as string,
            color: ((r[3] as formattingSettings.ColorPicker).value || { value: "" }).value || REF_COLORS[0], axis: enumValue(r[4] as formattingSettings.ItemDropdown, "primary"), style: enumValue(r[5] as formattingSettings.ItemDropdown, "dashed")
        }));
    }
}

class LegendCard extends SimpleCard {
    show = toggle("show", "Legend", true);
    topLevelSlice = this.show;
    autoHide = toggle("autoHide", "Hide when there is only one series", true);
    position = dropdown("position", "Position", LEGEND_POS, 0);
    sort = dropdown("sort", "Sort", LEGEND_SORT, 0);
    font = areaFont("legend", 11);
    color = color("color", "Text colour", TEXT_DARK);
    name = "legend"; displayName = "Legend";
    slices: Slice[] = [this.autoHide, this.position, this.sort, ...this.font.slices, this.color];
}

class SmallMultiplesCard extends SimpleCard {
    columns = num("columns", "Columns in grid (0 = auto)", 0, 0, 12);
    scale = dropdown("scale", "Y-axis scale", SM_SCALE, 0);
    gap = num("gap", "Gap between panels (px)", 12, 0, 60);
    showTitles = toggle("showTitles", "Panel titles", true);
    font = areaFont("smTitle", 12, true);
    titleColor = color("titleColor", "Title colour", "#004B32");
    showBorder = toggle("showBorder", "Panel border", true);
    borderColor = color("borderColor", "Panel border colour", "#D5E2DB");
    name = "smallMultiples"; displayName = "Small multiples";
    slices: Slice[] = [this.columns, this.scale, this.gap, this.showTitles, ...this.font.slices, this.titleColor, this.showBorder, this.borderColor];
}

class PlotAreaCard extends SimpleCard {
    background = color("background", "Background", "#FFFFFF");
    showBorder = toggle("showBorder", "Border", false);
    borderColor = color("borderColor", "Border colour", "#D5E2DB");
    name = "plotArea"; displayName = "Plot area";
    slices: Slice[] = [this.background, this.showBorder, this.borderColor];
}

export class VisualSettings extends formattingSettings.Model {
    text = new TextCard();
    special = new SpecialCard();
    columns = new ColumnsCard();
    columnColors = new ColumnColorsCard();
    lines = new LinesCard();
    lineColors = new LineColorsCard();
    columnLabels = new ColumnLabelsCard();
    lineLabels = new LineLabelsCard();
    numbers = new NumbersCard();
    xAxis = new XAxisCard();
    yAxis = new YAxisCard();
    refLines = new RefLinesCard();
    legend = new LegendCard();
    smallMultiples = new SmallMultiplesCard();
    plotArea = new PlotAreaCard();
    cards = [this.text, this.special, this.columns, this.columnColors, this.lines, this.lineColors, this.columnLabels, this.lineLabels,
        this.numbers, this.xAxis, this.yAxis, this.refLines, this.legend, this.smallMultiples, this.plotArea];
}

export interface FontSpec { family: string; size: number; bold: boolean; italic: boolean; }
export function cssStack(name: string): string {
    const fam = (name || "").trim() || DEFAULT_FONT;
    if (fam === DEFAULT_FONT) return DEFAULT_FONT_CSS;
    return fam.indexOf(",") >= 0 ? fam : `${fam}, ${DEFAULT_FONT_CSS}`;
}
/** Area font: uses the global family unless the area overrides it (toggle on, or a family other than Calibri/global picked). */
export function resolveFont(a: AreaFont, globalFamily: string): FontSpec {
    const card = (a.control.fontFamily.value || "").trim();
    const glob = (globalFamily || "").trim() || DEFAULT_FONT;
    const useCard = !!a.override.value || (!!card && card !== DEFAULT_FONT && card !== glob);
    return {
        family: cssStack(useCard ? card || DEFAULT_FONT : glob),
        size: Math.max(MIN_FONT, Number(a.control.fontSize.value) || MIN_FONT),
        bold: !!(a.control.bold && a.control.bold.value),
        italic: !!(a.control.italic && a.control.italic.value)
    };
}
