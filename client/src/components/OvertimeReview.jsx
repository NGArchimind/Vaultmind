// Overtime Review — admin-only deep dive into logged overtime.
// Opened by clicking the Overtime card on Reports & Analytics (TimesheetReport.jsx).
//
// Read-only and client-side: uses the same /api/admin/timesheets data as the
// report (no new server calls, no database change). Overtime stays separate
// from normal hours, exactly as everywhere else — normal hours are only used
// here to show overtime as a share of time worked.
import React, { useState, useEffect, useCallback } from "react";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell,
} from "recharts";
import { api } from "../api/client";
import { datePreset, toCsv, downloadCsv, filterSummary, isoDate } from "../utils/reportExport";
import { DESIGN_GROUND, DESIGN_TEXT, TIMESHEETS_FULL, COMPARE_FULL } from "../constants";
import { DrillBreadcrumb } from "./timesheetDrill";

const OT_COLOR = "#8a6a3a"; // overtime amber — same as the rest of Timesheets

// ── Pure helpers ────────────────────────────────────────────────────────────────
const mins   = (e) => (e.hours || 0) * 60 + (e.minutes || 0);
const otMins = (e) => (e.overtime_hours || 0) * 60 + (e.overtime_minutes || 0);
const toH    = (m) => Math.round((m / 60) * 100) / 100;

function fmtMins(m) {
  if (!m) return "—";
  const h = Math.floor(m / 60), mm = Math.round(m % 60);
  if (mm === 0) return `${h}h`;
  if (h === 0) return `${mm}m`;
  return `${h}h ${mm}m`;
}

// Local-safe Monday (never via toISOString — UTC would shift the day in BST).
function isoMonday(dateStr) {
  const d = new Date(dateStr + "T12:00:00");
  const day = d.getDay();
  d.setDate(d.getDate() - day + (day === 0 ? -6 : 1));
  return isoDate(d);
}
function weekShort(monStr) {
  return new Date(monStr + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}
function dayLabel(dateStr) {
  return new Date(dateStr + "T12:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}
function projectLabel(e) {
  if (e.project_id) return e.projects?.job_number ? `${e.projects.job_number} — ${e.projects.name}` : (e.projects?.name || "Project");
  return e.category ? e.category.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase()) : "Other";
}

// Per-person overtime stats. `all` = every entry in scope (for % of hours);
// returns rows sorted by total overtime, people with no overtime left out.
function personStats(all) {
  const g = {};
  all.forEach(e => {
    const p = (g[e.user_id] ||= { userId: e.user_id, ot: 0, normal: 0, weeks: {}, projects: {} });
    p.normal += mins(e);
    const o = otMins(e);
    if (o > 0) {
      p.ot += o;
      const w = isoMonday(e.entry_date);
      p.weeks[w] = (p.weeks[w] || 0) + o;
      const pl = projectLabel(e);
      p.projects[pl] = (p.projects[pl] || 0) + o;
    }
  });
  return Object.values(g)
    .filter(p => p.ot > 0)
    .map(p => {
      const weekList = Object.entries(p.weeks).sort((a, b) => b[1] - a[1]);
      const projList = Object.entries(p.projects).sort((a, b) => b[1] - a[1]);
      const weeksWithOt = weekList.length;
      return {
        userId: p.userId,
        ot: p.ot,
        normal: p.normal,
        weeksWithOt,
        avgPerWeek: weeksWithOt ? p.ot / weeksWithOt : 0,
        peakWeek: weekList[0] ? { week: weekList[0][0], mins: weekList[0][1] } : null,
        pctOfHours: p.normal ? Math.round((p.ot / p.normal) * 100) : null,
        mainProject: projList[0] ? projList[0][0] : "—",
      };
    })
    .sort((a, b) => b.ot - a.ot);
}

function otByWeek(entries) {
  const g = {};
  entries.forEach(e => { const o = otMins(e); if (o > 0) { const w = isoMonday(e.entry_date); g[w] = (g[w] || 0) + o; } });
  return Object.keys(g).sort().map(w => ({ key: w, label: weekShort(w), hours: toH(g[w]) }));
}

function otByProject(entries) {
  const g = {};
  entries.forEach(e => { const o = otMins(e); if (o > 0) { const k = projectLabel(e); g[k] = (g[k] || 0) + o; } });
  return Object.entries(g).sort((a, b) => b[1] - a[1]).map(([name, m]) => ({ name, mins: m, hours: toH(m) }));
}

// ── Styles / building blocks ────────────────────────────────────────────────────
const selStyle = { padding: "6px 10px", fontSize: 12, border: "1px solid #d0d8de", background: "#fff", color: DESIGN_TEXT, fontFamily: "Inter, Arial, sans-serif" };
const thStyle  = { padding: "10px 14px", fontSize: 11, fontWeight: 700, color: "#6a8a9a", textTransform: "uppercase", letterSpacing: "0.07em", textAlign: "left", borderBottom: "2px solid #dde4e8", background: DESIGN_GROUND };
const tdStyle  = { padding: "10px 14px", fontSize: 13, color: DESIGN_TEXT, borderBottom: "1px solid #eef2f4" };
const panel    = { background: "#fff", border: "1px solid #dde4e8", padding: "20px 20px 12px" };
const h3Style  = { margin: "0 0 16px", fontSize: 13, fontWeight: 700, color: DESIGN_TEXT, textTransform: "uppercase", letterSpacing: "0.06em" };
const tableH3  = { margin: 0, padding: "16px 20px", fontSize: 13, fontWeight: 700, color: DESIGN_TEXT, textTransform: "uppercase", letterSpacing: "0.06em", borderBottom: "1px solid #eef2f4" };
const right    = { textAlign: "right" };

function Card({ label, value, sub, color }) {
  return (
    <div style={{ flex: 1, minWidth: 160, background: "#fff", border: "1px solid #dde4e8", padding: "18px 22px" }}>
      <div style={{ fontSize: 11, fontWeight: 700, color: "#8a9aa8", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 8 }}>{label}</div>
      <div style={{ fontSize: 28, fontWeight: 300, color: color || DESIGN_TEXT, letterSpacing: "0.01em" }}>{value}</div>
      {sub && <div style={{ fontSize: 12, color: "#8a9aa8", marginTop: 4 }}>{sub}</div>}
    </div>
  );
}

const HoursTooltip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div style={{ background: "#fff", border: "1px solid #dde4e8", padding: "10px 14px", fontSize: 12, boxShadow: "0 2px 8px rgba(0,0,0,0.1)" }}>
      <p style={{ margin: "0 0 4px", fontWeight: 700, color: DESIGN_TEXT }}>{p.fullLabel || label}</p>
      <p style={{ margin: 0, color: OT_COLOR }}>Overtime: <strong>{payload[0].value}h</strong></p>
    </div>
  );
};

function WeekChart({ data, height = 220 }) {
  return (
    <div style={panel}>
      <h3 style={h3Style}>Overtime by Week</h3>
      {data.length === 0 ? <p style={{ color: "#8a9aa8", fontSize: 13 }}>No overtime.</p> : (
        <ResponsiveContainer width="100%" height={height}>
          <BarChart data={data} margin={{ top: 0, right: 8, bottom: 0, left: -10 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#eef2f4" />
            <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#8a9aa8" }} />
            <YAxis tick={{ fontSize: 11, fill: "#8a9aa8" }} unit="h" />
            <Tooltip content={<HoursTooltip />} />
            <Bar dataKey="hours" fill={OT_COLOR} radius={[2, 2, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}

function ProjectTable({ rows, totalOt }) {
  if (!rows.length) return null;
  return (
    <div style={{ background: "#fff", border: "1px solid #dde4e8" }}>
      <h3 style={tableH3}>Overtime by Project</h3>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead><tr>
          <th style={thStyle}>Project / Category</th>
          <th style={{ ...thStyle, ...right }}>Overtime</th>
          <th style={{ ...thStyle, ...right }}>% of overtime</th>
        </tr></thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.name}>
              <td style={tdStyle}>{r.name}</td>
              <td style={{ ...tdStyle, ...right, fontWeight: 600, color: OT_COLOR }}>{fmtMins(r.mins)}</td>
              <td style={{ ...tdStyle, ...right, color: "#8a9aa8" }}>{totalOt ? `${Math.round((r.mins / totalOt) * 100)}%` : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Overtime entries list. Normal hours for that person on that day are shown
// for context (looked up from the full dataset).
function EntriesTable({ title, otEntries, allEntries, personName, showPerson }) {
  const dayNormal = {};
  allEntries.forEach(e => { const k = `${e.user_id}|${e.entry_date}`; dayNormal[k] = (dayNormal[k] || 0) + mins(e); });
  return (
    <div style={{ background: "#fff", border: "1px solid #dde4e8" }}>
      <h3 style={tableH3}>{title} <span style={{ fontWeight: 400, color: "#8a9aa8" }}>({otEntries.length})</span></h3>
      {otEntries.length === 0 ? <p style={{ color: "#8a9aa8", fontSize: 13, padding: "0 20px" }}>No overtime entries.</p> : (
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead><tr>
            <th style={thStyle}>Date</th>
            {showPerson && <th style={thStyle}>Person</th>}
            <th style={thStyle}>Project / Category</th>
            <th style={{ ...thStyle, ...right }}>Overtime</th>
            <th style={{ ...thStyle, ...right }}>Time worked that day</th>
            <th style={thStyle}>Notes</th>
          </tr></thead>
          <tbody>
            {otEntries.map((e, i) => (
              <tr key={e.id} style={{ background: i % 2 === 0 ? "#fff" : "#fafbfc" }}>
                <td style={{ ...tdStyle, color: "#6a8a9a", whiteSpace: "nowrap" }}>{dayLabel(e.entry_date)}</td>
                {showPerson && <td style={tdStyle}>{personName(e.user_id)}</td>}
                <td style={tdStyle}>{projectLabel(e)}</td>
                <td style={{ ...tdStyle, ...right, fontWeight: 600, color: OT_COLOR }}>{fmtMins(otMins(e))}</td>
                <td style={{ ...tdStyle, ...right, color: "#6a8a9a" }}>{fmtMins(dayNormal[`${e.user_id}|${e.entry_date}`] || 0)}</td>
                <td style={{ ...tdStyle, color: "#8a9aa8", fontSize: 12 }}>{e.notes || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────
// Props: onBack, initialFilters { user, project, from, to }
export default function OvertimeReview({ onBack, initialFilters = {} }) {
  const [users,    setUsers]    = useState([]);
  const [projects, setProjects] = useState([]);
  const [entries,  setEntries]  = useState([]);
  const [loading,  setLoading]  = useState(false);
  const [filterUser,    setFilterUser]    = useState(initialFilters.user || "");
  const [filterProject, setFilterProject] = useState(initialFilters.project || "");
  const [filterFrom,    setFilterFrom]    = useState(initialFilters.from ?? datePreset("quarter").from);
  const [filterTo,      setFilterTo]      = useState(initialFilters.to ?? datePreset("quarter").to);
  const [personId,      setPersonId]      = useState(null); // drilled-in person, or null

  useEffect(() => {
    Promise.all([api("/api/admin/users"), api("/api/projects")])
      .then(([usersRes, projRes]) => { setUsers(usersRes?.users || []); setProjects(projRes?.projects || []); })
      .catch(() => {});
  }, []);

  const fetchData = useCallback(() => {
    setLoading(true);
    const params = new URLSearchParams();
    if (filterUser)    params.set("user_id",    filterUser);
    if (filterProject) params.set("project_id", filterProject);
    if (filterFrom)    params.set("from",       filterFrom);
    if (filterTo)      params.set("to",         filterTo);
    api(`/api/admin/timesheets?${params}`)
      .then(data => setEntries(data || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [filterUser, filterProject, filterFrom, filterTo]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const userMap    = Object.fromEntries(users.map(u => [u.id, u.email]));
  const personName = (uid) => userMap[uid] || (uid ? uid.slice(0, 8) + "…" : "—");
  const shortName  = (uid) => personName(uid).split("@")[0];

  // ── Office-wide figures ─────────────────────────────────────────────────────
  const otEntries   = entries.filter(e => otMins(e) > 0).sort((a, b) => b.entry_date.localeCompare(a.entry_date));
  const totalOt     = otEntries.reduce((s, e) => s + otMins(e), 0);
  const totalNormal = entries.reduce((s, e) => s + mins(e), 0);
  const people      = personStats(entries);
  const staffLogged = new Set(entries.map(e => e.user_id)).size;
  const avgPerPerson = people.length ? totalOt / people.length : 0;
  const otPct       = totalNormal ? Math.round((totalOt / totalNormal) * 100) : 0;

  // Biggest single person-week
  const pw = {};
  otEntries.forEach(e => { const k = `${e.user_id}|${isoMonday(e.entry_date)}`; pw[k] = (pw[k] || 0) + otMins(e); });
  const peak = Object.entries(pw).sort((a, b) => b[1] - a[1])[0];
  const peakInfo = peak ? { userId: peak[0].split("|")[0], week: peak[0].split("|")[1], mins: peak[1] } : null;

  const personChart  = people.map(p => ({ name: shortName(p.userId), fullLabel: personName(p.userId), hours: toH(p.ot), userId: p.userId }));
  const weekChart    = otByWeek(entries);
  const projectRows  = otByProject(entries);

  // ── Exports ─────────────────────────────────────────────────────────────────
  const summaryText = filterSummary([
    filterUser ? personName(filterUser) : "All staff",
    filterProject ? (projects.find(p => String(p.id) === String(filterProject))?.name) : "All projects",
    (filterFrom && filterTo) ? `${filterFrom} → ${filterTo}` : null,
  ]);

  const handleCsv = () => {
    const scope = personId ? otEntries.filter(e => e.user_id === personId) : otEntries;
    const rows = scope.map(e => ({
      Date: e.entry_date,
      Person: personName(e.user_id),
      "Project / Category": projectLabel(e),
      "Overtime (hours)": toH(otMins(e)),
      Notes: e.notes || "",
    }));
    if (!rows.length) return;
    downloadCsv(`overtime-${isoDate(new Date())}.csv`, toCsv(rows));
  };

  const openPerson = (uid) => { if (uid) setPersonId(uid); };

  // ── Person detail ───────────────────────────────────────────────────────────
  const renderPerson = () => {
    const pAll = entries.filter(e => e.user_id === personId);
    const pOt  = otEntries.filter(e => e.user_id === personId);
    const st   = personStats(pAll)[0];
    const pProjects = otByProject(pAll);
    return (
      <>
        <DrillBreadcrumb rootLabel="Overtime" stack={[{ title: personName(personId) }]} onNavigate={() => setPersonId(null)} />
        <div style={{ marginTop: 16 }}>
          <h3 style={{ margin: "0 0 2px", fontSize: 18, fontWeight: 400, color: DESIGN_TEXT }}>{personName(personId)}</h3>
          <div style={{ fontSize: 12, color: "#8a9aa8", marginBottom: 16 }}>
            {(filterFrom && filterTo) ? `Within current filter: ${filterFrom} → ${filterTo}` : "All dates"}
            {(filterFrom || filterTo) && (
              <button onClick={() => { setFilterFrom(""); setFilterTo(""); }}
                style={{ marginLeft: 10, background: "none", border: "none", color: TIMESHEETS_FULL, fontSize: 12, cursor: "pointer", textDecoration: "underline", padding: 0 }}>
                view all dates
              </button>
            )}
          </div>
          {!st ? <p style={{ color: "#6a8a9a", fontSize: 13 }}>No overtime for this selection.</p> : (
            <>
              <div style={{ display: "flex", gap: 16, marginBottom: 20, flexWrap: "wrap" }}>
                <Card label="Total overtime" value={fmtMins(st.ot)} sub={`${pOt.length} entries`} color={OT_COLOR} />
                <Card label="Weeks with overtime" value={st.weeksWithOt} sub={`avg ${fmtMins(st.avgPerWeek)} per week`} />
                <Card label="Peak week" value={fmtMins(st.peakWeek?.mins)} sub={st.peakWeek ? `w/c ${weekShort(st.peakWeek.week)}` : null} color={OT_COLOR} />
                <Card label="Share of time worked" value={st.pctOfHours != null ? `${st.pctOfHours}%` : "—"} sub={`on top of ${fmtMins(st.normal)} normal`} />
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20, marginBottom: 20 }}>
                <WeekChart data={otByWeek(pAll)} height={200} />
                <ProjectTable rows={pProjects} totalOt={st.ot} />
              </div>
              <EntriesTable title="Overtime entries" otEntries={pOt} allEntries={entries} personName={personName} showPerson={false} />
            </>
          )}
        </div>
      </>
    );
  };

  // ── Render ──────────────────────────────────────────────────────────────────
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden", background: DESIGN_GROUND }}>
      <div className="no-print" style={{ background: TIMESHEETS_FULL, padding: "12px 40px", display: "flex", alignItems: "center", gap: 12, flexShrink: 0 }}>
        <span style={{ fontSize: 11, fontWeight: 500, color: "#fff", letterSpacing: ".16em", textTransform: "uppercase" }}>Timesheets</span>
        <span style={{ fontSize: 9, fontWeight: 500, color: "rgba(255,255,255,0.45)", letterSpacing: ".14em", textTransform: "uppercase" }}>— Overtime</span>
      </div>
      <div className="no-print" style={{ background: "#fff", borderBottom: "1px solid #dde4e8", padding: "16px 32px", flexShrink: 0, display: "flex", alignItems: "center", gap: 20 }}>
        <button onClick={onBack}
          style={{ background: "none", border: "none", color: TIMESHEETS_FULL, fontSize: 13, cursor: "pointer", fontWeight: 600, padding: 0 }}>
          ← Back to Reports
        </button>
        <h2 style={{ margin: 0, fontSize: 20, fontWeight: 300, color: DESIGN_TEXT }}>Overtime Review</h2>
        <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
          <button onClick={handleCsv} style={{ ...selStyle, cursor: "pointer" }}>Download CSV</button>
          <button onClick={() => window.print()} style={{ ...selStyle, cursor: "pointer", background: DESIGN_TEXT, color: "#fff", border: "none" }}>Export PDF</button>
        </div>
      </div>

      <div className="print-area" style={{ flex: 1, overflow: "auto", padding: "24px 32px" }}>
        <div style={{ display: "none" }} className="print-only-header">
          <h1 style={{ fontSize: 20, margin: "0 0 4px", color: DESIGN_TEXT }}>Archimind — Overtime Report</h1>
          <p style={{ fontSize: 12, color: "#6a8a9a", margin: "0 0 16px" }}>{summaryText} · Generated {isoDate(new Date())}</p>
        </div>

        {/* Filters — same as Reports & Analytics; kept visible in person view so dates can change */}
        <div className="no-print" style={{ background: "#fff", border: "1px solid #dde4e8", padding: "16px 20px", marginBottom: 24, display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
          <span style={{ fontSize: 12, color: "#6a8a9a", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em" }}>Filters</span>
          <select value={filterUser} onChange={e => { setFilterUser(e.target.value); setPersonId(null); }} style={selStyle}>
            <option value="">All staff</option>
            {users.map(u => <option key={u.id} value={u.id}>{u.email}</option>)}
          </select>
          <select value={filterProject} onChange={e => setFilterProject(e.target.value)} style={selStyle}>
            <option value="">All projects</option>
            {projects.map(p => <option key={p.id} value={p.id}>{p.job_number ? `${p.job_number} — ${p.name}` : p.name}</option>)}
          </select>
          <div style={{ display: "flex", gap: 4 }}>
            {[["This week", "week"], ["Month", "month"], ["Quarter", "quarter"], ["Year", "year"]].map(([label, key]) => (
              <button key={key} type="button"
                onClick={() => { const p = datePreset(key); setFilterFrom(p.from); setFilterTo(p.to); }}
                style={{ ...selStyle, cursor: "pointer", background: "#f4f7f9" }}>
                {label}
              </button>
            ))}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 12, color: "#8a9aa8" }}>From</span>
            <input type="date" value={filterFrom} onChange={e => setFilterFrom(e.target.value)} style={selStyle} />
            <span style={{ fontSize: 12, color: "#8a9aa8" }}>to</span>
            <input type="date" value={filterTo} onChange={e => setFilterTo(e.target.value)} style={selStyle} />
          </div>
          {(filterUser || filterProject) && (
            <button onClick={() => { setFilterUser(""); setFilterProject(""); setPersonId(null); }}
              style={{ background: "none", border: "none", color: COMPARE_FULL, fontSize: 12, cursor: "pointer", fontWeight: 600 }}>
              Clear filters
            </button>
          )}
          {loading && <span style={{ fontSize: 12, color: "#8a9aa8", fontStyle: "italic" }}>Loading…</span>}
        </div>

        {personId ? renderPerson() : (
          <>
            {/* Summary cards */}
            <div style={{ display: "flex", gap: 16, marginBottom: 28, flexWrap: "wrap" }}>
              <Card label="Total overtime" value={fmtMins(totalOt)} sub={`${otEntries.length} entries`} color={OT_COLOR} />
              <Card label="Staff with overtime" value={`${people.length} of ${staffLogged}`} sub="who logged time" />
              <Card label="Average per person" value={fmtMins(avgPerPerson)} sub="of those with overtime" color={OT_COLOR} />
              <Card label="Overtime vs normal" value={`${otPct}%`} sub={`on top of ${fmtMins(totalNormal)}`} />
              <Card label="Biggest single week" value={peakInfo ? fmtMins(peakInfo.mins) : "—"}
                sub={peakInfo ? `${shortName(peakInfo.userId)} · w/c ${weekShort(peakInfo.week)}` : null} color={OT_COLOR} />
            </div>

            {otEntries.length === 0 && !loading && (
              <p style={{ color: "#6a8a9a", fontSize: 13 }}>No overtime logged for the selected filters.</p>
            )}

            {otEntries.length > 0 && (
              <>
                {/* Charts */}
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20, marginBottom: 20 }}>
                  <div style={panel}>
                    <h3 style={h3Style}>Overtime by Person</h3>
                    <ResponsiveContainer width="100%" height={220}>
                      <BarChart data={personChart} margin={{ top: 0, right: 8, bottom: 0, left: -10 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#eef2f4" />
                        <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#8a9aa8" }} />
                        <YAxis tick={{ fontSize: 11, fill: "#8a9aa8" }} unit="h" />
                        <Tooltip content={<HoursTooltip />} />
                        <Bar dataKey="hours" fill={OT_COLOR} radius={[2, 2, 0, 0]} cursor="pointer"
                          onClick={(d) => openPerson(d?.userId ?? d?.payload?.userId)} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <WeekChart data={weekChart} />
                </div>

                <div style={{ ...panel, marginBottom: 20 }}>
                  <h3 style={h3Style}>Overtime by Project</h3>
                  <ResponsiveContainer width="100%" height={Math.max(120, Math.min(projectRows.length, 10) * 30 + 20)}>
                    <BarChart data={projectRows.slice(0, 10)} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#eef2f4" horizontal={false} />
                      <XAxis type="number" tick={{ fontSize: 11, fill: "#8a9aa8" }} unit="h" />
                      <YAxis type="category" dataKey="name" tick={{ fontSize: 11, fill: "#6a8a9a" }} width={200} />
                      <Tooltip content={<HoursTooltip />} />
                      <Bar dataKey="hours" radius={[0, 2, 2, 0]}>
                        {projectRows.slice(0, 10).map((_, i) => <Cell key={i} fill={OT_COLOR} fillOpacity={1 - i * 0.06} />)}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                {/* Per-person table — the key view */}
                <div style={{ background: "#fff", border: "1px solid #dde4e8", marginBottom: 20 }}>
                  <h3 style={tableH3}>Overtime by Person</h3>
                  <table style={{ width: "100%", borderCollapse: "collapse" }}>
                    <thead><tr>
                      <th style={thStyle}>Person</th>
                      <th style={{ ...thStyle, ...right }}>Total overtime</th>
                      <th style={{ ...thStyle, ...right }}>Weeks with OT</th>
                      <th style={{ ...thStyle, ...right }}>Avg per OT week</th>
                      <th style={thStyle}>Peak week</th>
                      <th style={{ ...thStyle, ...right }}>% of their hours</th>
                      <th style={thStyle}>Main project</th>
                    </tr></thead>
                    <tbody>
                      {people.map((p, i) => (
                        <tr key={p.userId} onClick={() => openPerson(p.userId)}
                          style={{ background: i % 2 === 0 ? "#fff" : "#fafbfc", cursor: "pointer" }}
                          onMouseEnter={(e) => e.currentTarget.style.background = "#f1f5f7"}
                          onMouseLeave={(e) => e.currentTarget.style.background = i % 2 === 0 ? "#fff" : "#fafbfc"}>
                          <td style={{ ...tdStyle, color: TIMESHEETS_FULL, fontWeight: 600 }}>{personName(p.userId)}<span style={{ color: "#8a9aa8", fontWeight: 400 }}> ›</span></td>
                          <td style={{ ...tdStyle, ...right, fontWeight: 700, color: OT_COLOR }}>{fmtMins(p.ot)}</td>
                          <td style={{ ...tdStyle, ...right }}>{p.weeksWithOt}</td>
                          <td style={{ ...tdStyle, ...right }}>{fmtMins(p.avgPerWeek)}</td>
                          <td style={{ ...tdStyle, color: "#6a8a9a" }}>{p.peakWeek ? `${fmtMins(p.peakWeek.mins)} · w/c ${weekShort(p.peakWeek.week)}` : "—"}</td>
                          <td style={{ ...tdStyle, ...right, color: "#6a8a9a" }}>{p.pctOfHours != null ? `${p.pctOfHours}%` : "—"}</td>
                          <td style={{ ...tdStyle, color: "#6a8a9a", fontSize: 12 }}>{p.mainProject}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr style={{ background: DESIGN_GROUND }}>
                        <td style={{ ...tdStyle, fontWeight: 700 }}>Total</td>
                        <td style={{ ...tdStyle, ...right, fontWeight: 700, color: OT_COLOR }}>{fmtMins(totalOt)}</td>
                        <td colSpan={2} style={tdStyle} />
                        <td style={tdStyle} />
                        <td style={{ ...tdStyle, ...right, fontWeight: 700, color: "#6a8a9a" }}>{otPct}%</td>
                        <td style={tdStyle} />
                      </tr>
                    </tfoot>
                  </table>
                </div>

                <EntriesTable title="All overtime entries" otEntries={otEntries} allEntries={entries} personName={personName} showPerson />
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
