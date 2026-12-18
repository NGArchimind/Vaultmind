// Shared date-range preset buttons for the timesheet reports (Reports & Analytics,
// Overtime Review, Fee Review). "All time" clears both dates. The preset that
// matches the current From/To is highlighted so the active range is obvious.
import React from "react";
import { datePreset } from "../utils/reportExport";
import { DESIGN_TEXT, TIMESHEETS_FULL } from "../constants";

const DEFAULT_PRESETS = [
  ["This week", "week"], ["Month", "month"], ["Quarter", "quarter"], ["Year", "year"], ["All time", "all"],
];

function rangeFor(key) {
  return key === "all" ? { from: "", to: "" } : datePreset(key);
}

// Compact date-only filter bar for drill-down pages (a person / project / week
// view already picks who or what, so only the date range needs to change there).
export function DateRangeBar({ from, to, onChange, presets }) {
  const inp = { padding: "6px 10px", fontSize: 12, border: "1px solid #d0d8de", background: "#fff", color: DESIGN_TEXT, fontFamily: "Inter, Arial, sans-serif" };
  return (
    <div className="no-print" style={{ background: "#fff", border: "1px solid #dde4e8", padding: "12px 18px", marginBottom: 16, display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
      <span style={{ fontSize: 12, color: "#6a8a9a", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em" }}>Dates</span>
      <DatePresets from={from} to={to} onChange={onChange} presets={presets} />
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ fontSize: 12, color: "#8a9aa8" }}>From</span>
        <input type="date" value={from} onChange={e => onChange(e.target.value, to)} style={inp} />
        <span style={{ fontSize: 12, color: "#8a9aa8" }}>to</span>
        <input type="date" value={to} onChange={e => onChange(from, e.target.value)} style={inp} />
      </div>
    </div>
  );
}

export default function DatePresets({ from, to, onChange, presets = DEFAULT_PRESETS }) {
  return (
    <div style={{ display: "flex", gap: 4 }}>
      {presets.map(([label, key]) => {
        const r = rangeFor(key);
        const active = (from || "") === r.from && (to || "") === r.to;
        return (
          <button key={key} type="button" onClick={() => onChange(r.from, r.to)}
            style={{
              padding: "6px 10px", fontSize: 12, cursor: "pointer", fontFamily: "Inter, Arial, sans-serif",
              border: `1px solid ${active ? TIMESHEETS_FULL : "#d0d8de"}`,
              background: active ? TIMESHEETS_FULL : "#f4f7f9",
              color: active ? "#fff" : DESIGN_TEXT,
              fontWeight: active ? 600 : 400,
            }}>
            {label}
          </button>
        );
      })}
    </div>
  );
}
