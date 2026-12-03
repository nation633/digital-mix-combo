/*
 *  Value / label formatting. Uses each field's own Power BI format string (currency, %, decimals, dates)
 *  through the Power BI value formatter; display units can override it.
 */
"use strict";

import { valueFormatter } from "powerbi-visuals-utils-formattingutils";
type IValueFormatter = ReturnType<typeof valueFormatter.create>;

export type Unit = "measure" | "auto" | "none" | "K" | "M" | "B";

const PLAIN_NUMBER = /^[#,0.]*$/;
const PLAIN_PERCENT = /^[#,0.]*%$/;
const GENERIC = "#,0.##";

export function isPercentFormat(f?: string): boolean { return !!f && f.indexOf("%") >= 0; }

export class Formatter {
    private cache = new Map<string, IValueFormatter>();
    constructor(private locale: string) { }

    private get(key: string, make: () => IValueFormatter): IValueFormatter {
        let f = this.cache.get(key);
        if (!f) { f = make(); this.cache.set(key, f); }
        return f;
    }
    private plain(format: string): IValueFormatter {
        return this.get("p|" + format, () => valueFormatter.create({ format, cultureSelector: this.locale, allowFormatBeautification: false }));
    }
    private safe(fn: () => string, fallback: string): string {
        try { const s = fn(); return s === undefined || s === null ? fallback : s; } catch (e) { return fallback; }
    }

    /** Full-precision text (tooltips): the field's own format string. */
    full(v: number | null, format?: string): string {
        if (v === null || v === undefined) return "(Blank)";
        return this.safe(() => this.plain(format || GENERIC).format(v), String(v));
    }

    /**
     * Data-label / axis text. `unit` "measure" keeps the format string as is; the others override the display units.
     * `ref` is the magnitude used to pick the unit in "auto" (axis maximum, or the label's own value).
     * `decimals` < 0 means automatic precision.
     */
    value(v: number, format: string | undefined, unit: Unit, ref: number, decimals: number, compact = false): string {
        if (unit === "measure" || isPercentFormat(format)) {
            if (isPercentFormat(format) && decimals >= 0 && unit !== "measure") {
                return this.safe(() => this.plain("0" + (decimals > 0 ? "." + "0".repeat(decimals) : "") + "%").format(v), String(v));
            }
            return this.full(v, format);
        }
        const fmt = format || "#,0";
        let scale = 0;
        if (unit === "auto") { const a = Math.abs(ref); scale = a >= 1e9 ? 1e9 : a >= 1e6 ? 1e6 : a >= (compact ? 1e3 : 1e4) ? 1e3 : 0; }
        else if (unit === "K") scale = 1e3; else if (unit === "M") scale = 1e6; else if (unit === "B") scale = 1e9;
        if (v === 0) scale = 0;
        const auto = decimals < 0;
        const key = `u|${fmt}|${scale}|${decimals}`;
        const text = this.safe(() => this.get(key, () => valueFormatter.create({ format: fmt, value: scale, cultureSelector: this.locale, precision: auto ? 1 : decimals })).format(v), String(v));
        return auto ? text.replace(/(\d)\.0+(?!\d)/, "$1") : text;
    }

    /** Axis tick text; adds just enough decimals for the tick step. */
    tick(v: number, format: string | undefined, unit: Unit, ref: number, decimals: number, step: number): string {
        const need = (x: number): number => { for (let k = 0; k <= 6; k++) { const y = x * Math.pow(10, k); if (Math.abs(y - Math.round(y)) < 1e-6 * Math.max(1, Math.abs(y))) return k; } return 6; };
        const d = step > 0 ? need(step) : 0;
        const dPct = step > 0 ? need(step * 100) : 0;
        if (unit === "measure" || (unit === "none" && !format)) {
            if (!format || PLAIN_NUMBER.test(format)) return this.safe(() => this.plain("#,0" + (d ? "." + "0".repeat(d) : "")).format(v), String(v));
            if (PLAIN_PERCENT.test(format)) { const dp = dPct; return this.safe(() => this.plain("0" + (dp ? "." + "0".repeat(dp) : "") + "%").format(v), String(v)); }
        }
        if (isPercentFormat(format)) {
            const dp = dPct;
            return this.safe(() => this.plain("0" + (dp ? "." + "0".repeat(dp) : "") + "%").format(v), String(v));
        }
        return this.value(v, format, unit, ref, decimals);
    }

    /** X-axis category text: dates and numbers use the column's own format. */
    category(v: unknown, format?: string): string {
        if (v === null || v === undefined || v === "") return "(Blank)";
        if (v instanceof Date) return this.safe(() => valueFormatter.format(v, format || "d", false, this.locale), v.toLocaleDateString());
        if (typeof v === "number") {
            if (!format) return Number.isInteger(v) ? String(v) : this.safe(() => this.plain(GENERIC).format(v), String(v));
            return this.safe(() => this.plain(format).format(v), String(v));
        }
        return String(v);
    }
}
