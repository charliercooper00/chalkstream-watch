"use strict";
const RIVERS = ["All", "Hampshire Avon", "Nadder", "Wylye", "Bourne", "Ebble", "Test", "Itchen"];
const elements = {filters: document.getElementById("filters"), results: document.getElementById("results"), updated: document.getElementById("updated"), warning: document.getElementById("snapshot-warning")};
let snapshot = null;
let selected = "All";
let chartDays = 7;
let loadedAt = 0;
function el(tag, text, className) { const node = document.createElement(tag); if (text != null) node.textContent = text; if (className) node.className = className; return node; }
function dateText(value) { const date = new Date(value); return Number.isNaN(date.valueOf()) ? "Unknown time" : date.toLocaleString("en-GB", {dateStyle:"medium", timeStyle:"short", timeZone:"Europe/London"}) + " UK"; }
// EA Hydrology timestamps without an offset are documented as GMT year-round.
function chartTime(value, station) { return Date.parse(station.source === "EA Hydrology API" && !/(?:[zZ]|[+-]\d\d:\d\d)$/.test(value) ? value + "Z" : value); }
function sourceTime(value, station) { const time = chartTime(value, station); return Number.isFinite(time) ? dateText(time) : "Unknown time"; }
function historyChart(station, days) {
  const container = el("div", null, "history");
  const history = Array.isArray(station.history) ? station.history : [];
  const end = Date.parse(snapshot.generated_at), start = end - days * 86400000;
  const points = history.map(r => ({t: chartTime(r.observed_at,station), raw: r.observed_at, v: r.value})).filter(r => Number.isFinite(r.t) && Number.isFinite(r.v) && r.t >= start && r.t <= end).sort((a,b) => a.t-b.t);
  if (!points.length) { container.append(el("p", station.history_problem || "No observations in this period.", "muted")); return container; }
  if (station.history_problem) container.append(el("p", station.history_problem, "muted"));
  const values=points.map(p=>p.v), min=Math.min(...values), max=Math.max(...values), pad=Math.max((max-min)*0.12, 0.01), low=min-pad, high=max+pad;
  const width=400, height=160, left=49, right=10, top=12, bottom=25;
  const x=t=>left+(t-start)/(end-start)*(width-left-right), y=v=>top+(high-v)/(high-low)*(height-top-bottom);
  const ns="http://www.w3.org/2000/svg", svg=document.createElementNS(ns,"svg");
  const gapHours=station.period_seconds === 86400 ? 36 : 0.75;
  svg.setAttribute("viewBox",`0 0 ${width} ${height}`); svg.setAttribute("role","img"); svg.setAttribute("aria-label",`${days}-day ${station.statistic || station.parameter} chart for ${station.station}, ${points.length} readings, minimum ${min}, maximum ${max} ${station.unit}. Gaps are not connected.`);
  function svgEl(tag, attrs, text) {const n=document.createElementNS(ns,tag); for(const [key,val] of Object.entries(attrs)) n.setAttribute(key,val); if(text!=null)n.textContent=text; svg.append(n);}
  for(let i=0;i<3;i++){const v=low+(high-low)*i/2, yy=y(v); svgEl("line",{x1:left,x2:width-right,y1:yy,y2:yy,stroke:"#d9e4dd"}); svgEl("text",{x:left-5,y:yy+4,"text-anchor":"end",class:"axis"},v.toFixed(2));}
  let d="", previous=null; for(const p of points){ d += `${previous===null || p.t-previous>gapHours*3600000?'M':'L'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)} `; previous=p.t; } svgEl("path",{d,fill:"none",stroke:"#1d685b","stroke-width":"2"});
  if(points.length===1) svgEl("circle",{cx:x(points[0].t),cy:y(points[0].v),r:3,fill:"#1d685b"});
  svgEl("text",{x:left,y:height-5,class:"axis"},new Date(start).toLocaleDateString("en-GB",{day:"numeric",month:"short",timeZone:"UTC"}));
  svgEl("text",{x:width-right,y:height-5,"text-anchor":"end",class:"axis"},new Date(end).toLocaleDateString("en-GB",{day:"numeric",month:"short",timeZone:"UTC"}));
  container.append(svg,el("p",`${points.length} readings · ${station.unit === 'm3/s' ? 'm³/s' : station.unit} · ${sourceTime(points[0].raw,station)} to ${sourceTime(points[points.length-1].raw,station)}. Gaps over ${gapHours === 36 ? '36 hours' : '45 minutes'} are not connected.`,"muted")); return container;
}
function card(station) {
  const node = el("article", null, "card"); node.stationData = station; const top = el("div", null, "card-top"); const title = el("div");
  title.append(el("div", station.river, "river"), el("h3", station.station));
  const reading = station.measurement;
  const status = Freshness.reading(station, reading ? chartTime(reading.observed_at, station) : NaN, Date.now());
  top.append(title, el("span", status.label, "badge " + status.kind)); node.append(top);
  const value = el("p", null, "value"); value.textContent = reading ? String(reading.value) + " " : "— "; value.append(el("small", reading ? (station.unit === "m3/s" ? "m³/s" : station.unit) : "no reading")); node.append(value);
  node.append(el("p", station.statistic === "daily mean" ? "Daily mean flow · EA Hydrology archive" : station.source ? "15-minute flow · EA Hydrology" : station.parameter === "flow" ? "Flow rate" : "River level"));
  node.append(el("p", reading ? (station.statistic === "daily mean" ? "Water day begins " : "Observed ") + sourceTime(reading.observed_at,station) : (station.problem || "No reading returned"), "muted"));
  if (station.statistic === "daily mean") node.append(el("p", "Daily mean covers 09:00 GMT to 09:00 GMT the following day.", "muted"));
  if (reading && station.problem) node.append(el("p", station.problem, "muted"));
  if (reading && station.source) node.append(el("p", "Quality: " + (reading.quality || "not supplied") + (reading.completeness ? " · " + reading.completeness : ""), "muted"));
  const details = el("details",null,"history-details"); details.append(el("summary","View history"),historyChart(station,chartDays)); node.append(details);
  const source = el("a", station.source ? "Measurement details ↗" : "Station details ↗"); source.href = station.source ? station.measure_id : "https://environment.data.gov.uk/flood-monitoring/id/stations/" + encodeURIComponent(station.station_id); source.target = "_blank"; source.rel = "noopener noreferrer"; node.append(source); return node;
}
function render() {
  elements.filters.replaceChildren();
  for (const river of RIVERS) { const button = el("button", river); button.type="button"; button.setAttribute("aria-pressed", String(river === selected)); button.addEventListener("click", () => {selected = river; render(); const active = [...elements.filters.children].find(x => x.textContent === river); active?.focus();}); elements.filters.append(button); }
  const records = snapshot.stations.filter(s => selected === "All" || s.river === selected);
  elements.results.replaceChildren(...records.map(card)); if (!records.length) elements.results.append(el("p", "No stations available for this river."));
}
function showWarning() { const text = Freshness.snapshotWarning(snapshot.generated_at, Date.now()); elements.warning.textContent = text; elements.warning.hidden = !text; }
async function init() {
  try { const response = await fetch("data/snapshot.json", {cache:"no-cache"}); if (!response.ok) throw new Error("Snapshot not available"); const data=await response.json(); if (!Array.isArray(data.stations)) throw new Error("Invalid snapshot"); const changed = snapshot?.generated_at !== data.generated_at; snapshot=data; loadedAt=Date.now(); elements.updated.textContent="Snapshot collected " + dateText(data.generated_at) + "; readings may be older."; showWarning(); if (changed) render(); }
  catch (error) { if (snapshot) { showWarning(); return; } elements.updated.textContent="Data unavailable"; elements.results.replaceChildren(el("p", "The monitoring snapshot could not be loaded. Please try again later."));}
}
init();
// An app opened from the home screen can resume without reloading, so check again when it returns.
document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - loadedAt > 600000) init(); });
if ("serviceWorker" in navigator) navigator.serviceWorker.register("./service-worker.js").catch(() => {});
document.querySelectorAll("[name=history-window]").forEach(button => button.addEventListener("change", event => { chartDays=Number(event.target.value); document.querySelectorAll(".card").forEach(node => { const details=node.querySelector("details"); if(details && node.stationData) details.querySelector(".history").replaceWith(historyChart(node.stationData,chartDays)); }); }));
