# Digital Mix Combo by Abenathi

A general-purpose combo chart for Power BI. It draws **columns** (stacked, clustered or 100% stacked) and/or **lines** (optional area fill and smoothing). Lines can sit on the column axis or on a secondary axis. The X-axis takes text, numbers, dates and hierarchies. Optional "special categories" such as YTD, Total, QTD or FY can break the lines, sit on their own scale or colour, and be pinned first or last. With no special labels set, it is a plain combo chart.

The name shown in Power BI's Visualizations pane is **Digital Mix Combo by Abenathi**.

A prebuilt `.pbiviz` is attached to the [v1.1.0.0 release](https://github.com/nation633/digital-mix-combo/releases/tag/v1.1.0.0) and also kept in `packages/`. Import it with **Visualizations > ... > Import a visual from a file**.

| | |
|---|---|
| Display name | Digital Mix Combo by Abenathi |
| GUID | `DigitalMixComboC623AC2CE2D04F3D88AF92655EF33F46` (unchanged, so this version updates 1.0.0.0) |
| Version | 1.1.0.0 |
| API | powerbi-visuals-api 5.11.0, built with powerbi-visuals-tools 6.2.0 |
| Package | `packages/DigitalMixComboC623AC2CE2D04F3D88AF92655EF33F46.1.1.0.0.pbiviz` |

## What changed in 1.1.0.0

- **YTD is no longer built in.** It is one of the *Special categories*. *Break lines at special categories* defaults to **off**, with no labels set. To get the 1.0 behaviour: Special categories, *Special category labels* = `YTD`, *Break lines* on. Format-pane settings from 1.0 (the old "YTD & chart" card) are not carried over, because the objects were renamed.
- New column modes, area / smooth lines, reference lines, X-axis types and label handling, per-measure number formats, legend sort and auto-hide.

## Field wells

| Well | Kind | Max | What to bind |
|---|---|---|---|
| **X-axis** | Grouping | up to 4 fields | Any category: text, number, date, or a hierarchy (Year > Quarter, ...). Power BI's sort order is kept. |
| **Column y-axis** | Measure | many | Optional. Each measure is a series: a stacked segment, a clustered bar, or a 100% share. |
| **Line y-axis** | Measure | many | Optional. Each measure is a line (column axis or secondary axis). |
| **Column legend** | Grouping | 1 | Optional. Splits columns by legend value. Bind one column measure for the usual case. With several column measures, each legend value x measure becomes a series (named `Value · Measure`). |
| **Small multiples** | Grouping | 1 | Optional. One panel per value, in a grid. |
| **Tooltips** | Measure | many | Optional extra measures shown in the hover tooltip. |

Columns only, lines only, or both all work. Drill-down is enabled on the X-axis.

## Format pane

| Card | Settings |
|---|---|
| **Text** | Global font family (default Calibri). Each card can override it. |
| **Special categories** | *Special category labels*: comma-separated list (`YTD, Total, QTD, FY`). *Match*: ignore case (default) or exact. *Break lines at special categories* (default off). *Line value at a special category*: hide, or an unconnected marker. *Position*: keep Power BI's order, pin first, pin last. *Special columns on their own scale* (marked ≈). *Different colour for special columns* + colour (shades of one colour across the stack). Special labels are drawn bold. |
| **Columns** | *Column mode*: stacked / clustered / 100% stacked. Column gap %, gap inside a cluster, white line between stacked segments, top corner radius. |
| **Column colours** | One picker per column measure, or per legend value when a legend is bound. |
| **Lines** | Width, markers and size, **Smooth lines**, **Area fill** + opacity, and *Line value when Column legend is bound* (Auto / Sum / First). |
| **Line colours & styles** | Colour and Solid / Dashed / Dotted per line. |
| **Column data labels** | Show; **Show totals on stacked columns**; segment values; share % in 100% stacks; auto contrast; colour; font. |
| **Line data labels** | Show; position (auto / above / below); line colour; font. |
| **Number format** | *Display units* defaults to **each measure's own Power BI format string** (currency, %, decimals). Override with Auto / None / Thousands / Millions / Billions (the measure's currency symbol is kept). Automatic or fixed decimal places; suffix. |
| **X-axis** | Show; font; colour; **Axis type** (categorical or continuous); **Hierarchy / several fields** (join all levels, or deepest level only); label angle; **Long labels** (auto = wrap then rotate, wrap, shorten with …); **Many categories** (thin the labels, or scroll horizontally with a minimum width per category); title. |
| **Y-axis** | Show; font; colour; start at zero; gridlines; titles; **Lines plotted on** (auto / same axis / secondary); secondary axis labels and title. |
| **Reference lines** | Up to three constant lines: value, label, colour, axis (primary or secondary), style; label font. Lines extend the axis so they stay visible. |
| **Legend** | Show; **hide when there is only one series** (default on); position; **sort** (data order / A to Z / Z to A); font; colour. |
| **Small multiples** | Columns in grid (0 = auto); shared or independent y-axis; gap; panel titles with font and colour; panel border. |
| **Plot area** | Background; border. |

Default style: corporate green `#006341`, soft greens and greys on a white background; no neon.

### X-axis behaviour

- **Order:** categories appear in the order Power BI sends them (use *Sort axis* or *Sort by column* in the model). Exceptions: *Continuous* sorts single date / number fields to scale, and the special-category *Position* pins them.
- **Dates and numbers:** labels use the field's own format string. *Continuous* places points to scale, so a missing stretch of dates leaves a gap. Special categories go in their own slots at the end (or start).
- **Hierarchies:** with Year > Quarter on the axis, categories are `2025 · Q1` (join) or `Q1` (deepest level). Identity always uses the full path, so repeated quarter names stay distinct and selection / cross-filtering works. The tooltip shows the full path.
- **Long labels and many categories:** *Auto* tries horizontal, then wrapped (up to 3 lines), then 45°, then 90°. If nothing fits, it thins the labels (special categories are always shown). *Scroll horizontally* keeps every label by giving each category at least the minimum width, and the visual scrolls sideways. In scroll mode the y-axis scrolls with the chart.

### Column modes and negatives

- **Stacked:** positives stack up and negatives stack down from a zero baseline. The total label shows the net value.
- **Clustered:** one bar per series, side by side. Labels sit above positive bars and below negative ones. No totals.
- **100% stacked:** each column is scaled to its absolute total. The axis is in %; segment labels show the share; the total label shows the actual total.
- The y-axis always includes zero when columns are drawn. For lines only, *Start at zero* decides.

## Build

```bash
npm install              # or reuse node_modules
npx tsc --noEmit -p .    # type check
npx pbiviz package       # -> dist/*.pbiviz
```

`capabilities.json` is generated by `python3 tools-gen-capabilities.py`. Re-run it after changing roles or objects.

## Import into Power BI

1. Power BI Desktop: Visualizations › … (Get more visuals) › **Import a visual from a file**, then select the `.pbiviz`.
2. Add the visual to a page. Bind an X-axis field plus Column y-axis and / or Line y-axis measures.
3. Optional: Format pane › *Special categories* › `YTD` (or `Total`, `QTD`, ...), and turn on *Break lines at special categories* to stop lines at those categories.
4. Organisation-wide: upload the same `.pbiviz` through the admin portal (Organisational visuals).

## Test harness (EXAMPLE DATA)

`npm test` runs `test/run-harness.mjs` with headless Chrome through puppeteer-core:

```bash
# Requires Chrome and puppeteer-core. Writes screenshots to a local output folder.
node test/run-harness.mjs ./harness-output
```

The harness loads the packaged bundle with a fake host. All data is synthetic and labelled EXAMPLE DATA. Scenarios:

- **Original YTD scenario:** Jan to Dec + YTD, P / PD / FD columns, TOTAL and YTD lines, legend, small multiples, nulls, YTD options, secondary axis, units, fonts, colours, responsive sizes, high contrast.
- **S1** sales by region (text categories, clustered, currency format).
- **S2** 90 daily dates: thinning, continuous gap, scroll mode, numeric categories.
- **S3** percentages, lines only; area fill and smoothing.
- **S4** negative profit: stacked, clustered, all-negative, lines.
- **S5** 100% stacked.
- **S6** a Total category (pinned, own scale, own colour, lines break).
- **S7** small multiples by product (stacked, clustered, 100%).
- Special-label options (list, exact vs ignore case, pinning, empty = plain chart), hierarchies, long labels (wrap / shorten / 45° / 90°), reference lines, legend auto-hide and sort.

Every scenario also checks for overlapping labels, clipping and NaN.

## Limitations

- Combining line values across legend groups is a heuristic (Auto / Sum / First).
- No cross-highlighting (`supportsHighlight` is false), no keyboard navigation, no localisation.
- Reference lines are constants set in the format pane (up to three); they cannot be bound to a measure.
- In *Continuous* mode only a single date / number X-axis field is placed to scale; with a hierarchy it falls back to categorical.
- In scroll mode the y-axis scrolls with the chart (it is not pinned).
- Labels that would collide are skipped. Priority: reference labels, totals, line labels, then segment values.
