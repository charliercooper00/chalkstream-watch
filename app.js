"use strict";
const RIVERS = ["All", "Hampshire Avon", "Nadder", "Wylye", "Bourne", "Ebble", "Test", "Itchen"];
const elements = {filters: document.getElementById("filters"), results: document.getElementById("results"), updated: document.getElementById("updated"), warning: document.getElementById("snapshot-warning")};
let snapshot = null;
let selected = "All";
try { const saved = localStorage.getItem("chalkstream-river"); if (RIVERS.includes(saved)) selected = saved; } catch { /* Start with every river. */ }
const openGauges = new Set();
let chartDays = 7;
let loadedAt = 0;
function el(tag, text, className) { const node = document.createElement(tag); if (text != null) node.textContent = text; if (className) node.className = className; return node; }
function dateText(value) { const date = new Date(value); return Number.isNaN(date.valueOf()) ? "Unknown time" : date.toLocaleString("en-GB", {dateStyle:"medium", timeStyle:"short", timeZone:"Europe/London"}) + " UK"; }
// EA Hydrology timestamps without an offset are documented as GMT year-round.
function chartTime(value, station) { return Date.parse(station.source === "EA Hydrology API" && !/(?:[zZ]|[+-]\d\d:\d\d)$/.test(value) ? value + "Z" : value); }
function sourceTime(value, station) { const time = chartTime(value, station); return Number.isFinite(time) ? dateText(time) : "Unknown time"; }
// The collector records the kind of failure for debugging; people only need to know what is missing.
function plain(problem) { return (problem || "").replace(/: \w*(Error|Exception)\b/, ""); }
function historyChart(station, days) {
  const container = el("div", null, "history");
  const history = Array.isArray(station.history) ? station.history : [];
  const end = Date.parse(snapshot.generated_at), start = end - days * 86400000;
  const points = history.map(r => ({t: chartTime(r.observed_at,station), raw: r.observed_at, v: r.value})).filter(r => Number.isFinite(r.t) && Number.isFinite(r.v) && r.t >= start && r.t <= end).sort((a,b) => a.t-b.t);
  if (!points.length) { container.append(el("p", plain(station.history_problem) || "No readings in this period.", "muted")); return container; }
  if (station.history_problem) container.append(el("p", plain(station.history_problem), "muted"));
  const values=points.map(p=>p.v), min=Math.min(...values), max=Math.max(...values), pad=Math.max((max-min)*0.12, 0.01), low=min-pad, high=max+pad;
  const width=400, height=160, left=49, right=10, top=12, bottom=25;
  const x=t=>left+(t-start)/(end-start)*(width-left-right), y=v=>top+(high-v)/(high-low)*(height-top-bottom);
  const ns="http://www.w3.org/2000/svg", svg=document.createElementNS(ns,"svg");
  const gapHours=station.period_seconds === 86400 ? 36 : 0.75;
  svg.setAttribute("viewBox",`0 0 ${width} ${height}`); svg.setAttribute("role","img"); svg.setAttribute("aria-label",`${days}-day ${station.statistic || station.parameter} chart for ${station.station}, ${points.length} readings, minimum ${min}, maximum ${max} ${station.unit}. Gaps are not connected.`);
  function svgEl(tag, attrs, text) {const n=document.createElementNS(ns,tag); for(const [key,val] of Object.entries(attrs)) n.setAttribute(key,val); if(text!=null)n.textContent=text; svg.append(n);}
  for(let i=0;i<3;i++){const v=low+(high-low)*i/2, yy=y(v); svgEl("line",{x1:left,x2:width-right,y1:yy,y2:yy,class:"grid-line"}); svgEl("text",{x:left-5,y:yy+4,"text-anchor":"end",class:"axis"},v.toFixed(2));}
  let d="", previous=null; for(const p of points){ d += `${previous===null || p.t-previous>gapHours*3600000?'M':'L'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)} `; previous=p.t; } svgEl("path",{d,class:"line"});
  if(points.length===1) svgEl("circle",{cx:x(points[0].t),cy:y(points[0].v),r:3,class:"dot"});
  svgEl("text",{x:left,y:height-5,class:"axis"},new Date(start).toLocaleDateString("en-GB",{day:"numeric",month:"short",timeZone:"UTC"}));
  svgEl("text",{x:width-right,y:height-5,"text-anchor":"end",class:"axis"},new Date(end).toLocaleDateString("en-GB",{day:"numeric",month:"short",timeZone:"UTC"}));
  container.append(svg,el("p",`${points.length} readings · ${station.unit === 'm3/s' ? 'm³/s' : station.unit} · ${sourceTime(points[0].raw,station)} to ${sourceTime(points[points.length-1].raw,station)}. Gaps over ${gapHours === 36 ? '36 hours' : '45 minutes'} are not connected.`,"muted")); return container;
}
const SVG = "http://www.w3.org/2000/svg";
// A small outline of the chosen period. The full chart, with its scale and gaps explained, is one tap away.
function sparkline(station, days) {
  const svg = document.createElementNS(SVG, "svg"); svg.setAttribute("class", "spark"); svg.setAttribute("viewBox", "0 0 100 40"); svg.setAttribute("preserveAspectRatio", "none"); svg.setAttribute("aria-hidden", "true");
  const end = Date.parse(snapshot.generated_at), start = end - days * 86400000;
  const all = (station.history || []).map(r => ({t: chartTime(r.observed_at, station), v: r.value})).filter(r => r.t >= start && r.t <= end && Number.isFinite(r.v)).sort((a, b) => a.t - b.t);
  if (all.length < 2) return svg;
  const low = Math.min(...all.map(p => p.v)), range = Math.max(Math.max(...all.map(p => p.v)) - low, 0.02), step = Math.ceil(all.length / 150);
  const gap = (station.period_seconds === 86400 ? 36 : Math.max(0.75, step * 0.5)) * 3600000;
  let d = "", previous = null;
  for (const [i, p] of all.entries()) { if (i % step && i !== all.length - 1) continue; d += `${previous === null || p.t - previous > gap ? "M" : "L"}${((p.t - start) / (end - start) * 100).toFixed(1)},${(37 - (p.v - low) / range * 34).toFixed(1)}`; previous = p.t; }
  const path = document.createElementNS(SVG, "path"); path.setAttribute("d", d); path.setAttribute("class", "line"); svg.append(path); return svg;
}
// EA names include equipment labels and capitals that mean nothing on the bank.
function gaugeName(name) { const text = String(name || "Gauge").replace(/ (WITS|Nivus USGS|Summed Flow)$/i, ""); return text === text.toUpperCase() ? text.toLowerCase().replace(/\b[a-z]/g, letter => letter.toUpperCase()) : text; }
function kind(station) { return station.statistic === "daily mean" ? "Daily average flow" : station.parameter === "flow" ? "Flow" : "Level"; }
function unit(station) { return station.unit === "m3/s" ? "m³/s" : station.unit === "mASD" ? "m" : station.unit || ""; }
// Each gauge's number on the public "Check for flooding" site (RLOIid in the EA station catalogue).
// Separate flow gauges share the page of the level gauge at the same site. Testwood and the combined
// Allbrook and Highbridge flow have no page of their own.
const GAUGE_PAGES = {
  "43165": 3374, "43113": 3325, "432130": 3325, "43108": 3330, "43109": 3329, "432210": 3329, "43111": 3327, "43116": 3322, "432310": 3322,
  "43157": 3311, "43158": 3310, "432420": 3309, "43120": 3318, "432520": 3318, "43177": 3371,
  E13810: 1161, E13533: 9219, E13363: 9207, "3101SE": 1054, E12450: 1052, E12430: 1048,
};
function gauge(station) {
  const key = station.station_id + kind(station), node = el("details", null, "gauge"); node.stationData = station; node.open = openGauges.has(key);
  const reading = station.measurement, status = Freshness.reading(station, reading ? chartTime(reading.observed_at, station) : NaN, Date.now());
  const summary = el("summary"), title = el("span"); title.append(el("span", gaugeName(station.station), "gauge-name"), el("span", kind(station), "gauge-kind"));
  const old = /^(Over|Time|Unavailable)/.test(status.label);
  const points = (station.history || []).map(r => ({t: chartTime(r.observed_at, station), v: r.value})).filter(p => Number.isFinite(p.t) && Number.isFinite(p.v)).sort((a, b) => a.t - b.t);
  // An old reading says nothing about the river today.
  const trend = old ? "" : Freshness.trend(station, points), height = old ? "" : Freshness.height(station);
  if (trend || height) {
    const state = el("span", null, "gauge-state");
    if (trend) { const arrow = el("span", {Rising: "▲", Falling: "▼", Steady: "▬"}[trend], "arrow"); arrow.setAttribute("aria-hidden", "true"); state.append(arrow, el("span", trend)); }
    if (height) state.append(el("span", station.season ? `${height} for ${station.season.when.split(" ")[1].slice(0, 3)}` : height, "height " + height.toLowerCase()));
    title.append(state);
  }
  if (status.kind) title.append(el("span", status.label, "badge"));
  const value = el("span", reading ? String(reading.value) : "–", "reading"); value.append(el("small", reading ? unit(station) : "no reading"));
  summary.append(title, sparkline(station, chartDays), value); node.append(summary);
  const body = el("div", null, "gauge-body"); node.append(body);
  // Charts are drawn only when opened, which keeps the page quick on a phone.
  const fill = () => {
    body.replaceChildren(historyChart(station, chartDays));
    body.append(el("p", reading ? (station.statistic === "daily mean" ? "Water day begins " : "Observed ") + sourceTime(reading.observed_at, station) : (plain(station.problem) || "No reading returned")));
    const range = station.typical_range;
    if (range) body.append(el("p", `Normal range here: ${range.low.toFixed(2)} to ${range.high.toFixed(2)} m`));
    const season = station.season;
    if (season) body.append(el("p", `Normal for ${season.when}: ${season.low} to ${season.high} m³/s, from records since ${season.since}`));
    if (station.statistic === "daily mean") body.append(el("p", "Covers 09:00 GMT to 09:00 GMT the following day.", "muted"));
    if (reading && station.problem) body.append(el("p", plain(station.problem), "muted"));
    if (reading && station.source) body.append(el("p", "Quality: " + (reading.quality || "not supplied") + (reading.completeness ? " · " + reading.completeness : ""), "muted"));
    const page = GAUGE_PAGES[station.station_id];
    if (page) { const link = el("a", "Environment Agency page for this gauge"); link.href = "https://check-for-flooding.service.gov.uk/station/" + page; link.target = "_blank"; link.rel = "noopener noreferrer"; body.append(link); }
  };
  node.addEventListener("toggle", () => { if (node.open) { openGauges.add(key); fill(); } else openGauges.delete(key); });
  return node;
}
// Rain so far and to come. Bars share one scale, so rivers and days can be compared.
function rainForecast(river) {
  const rain = snapshot.rain, days = rain?.rivers?.[river]; if (!days) return null;
  const rainDays = Freshness.rainOutlook(days, new Date().toLocaleDateString("en-CA", {timeZone: "Europe/London"})); if (!rainDays.ahead.length) return null;
  const most = Math.max(10, ...Object.values(rain.rivers).flat().map(day => day.mm)), box = el("div", null, "rain"), head = el("p", null, "rain-head"), list = el("ol");
  head.append(el("b", "Rain forecast"), el("span", rainDays.before === null ? "" : `Last 2 days: ${rainDays.before} mm`));
  for (const day of rainDays.ahead) {
    const item = el("li"), plot = el("span", null, "rain-plot"), bar = el("span", null, "rain-bar"); bar.style.height = `${day.mm / most * 100}%`; plot.append(bar);
    if (day.chance != null) item.title = `${day.chance}% chance of rain`;
    item.append(plot, el("strong", day.mm < 0.2 ? "Dry" : day.mm < 10 ? String(day.mm) : String(Math.round(day.mm))), el("span", day.name)); list.append(item);
  }
  box.append(head, list);
  const outlook = Freshness.riverOutlook(snapshot.outlook?.[river], new Date().toLocaleDateString("en-CA", {timeZone: "Europe/London"}));
  if (outlook) { const line = el("p", null, "outlook"); line.append(el("b", "River: "), outlook[0].toLowerCase() + outlook.slice(1)); box.append(line); }
  if (Date.now() - Date.parse(rain.made_at) > 86400000) box.append(el("p", "Forecast from " + dateText(rain.made_at), "badge"));
  return box;
}
// Storm overflows on this river. Closed, it is one line; opened, it lists which and when.
function sewagePanel(river) {
  const record = snapshot.sewage?.[river], state = Freshness.sewage(record, Date.now()); if (!state) return null;
  const node = el("details", null, "sewage"), summary = el("summary"), line = el("span"); line.append(el("b", "Sewage: "), state.text);
  if (state.kind === "running" || state.kind === "recent") node.classList.add(state.kind);
  summary.append(line); node.append(summary); node.open = openSewage.has(river); node.addEventListener("toggle", () => { if (node.open) openSewage.add(river); else openSewage.delete(river); });
  const list = el("ul");
  for (const event of [...state.running, ...state.stopped]) {
    const item = el("li"), from = event.start ? shortTime(event.start) : "an unknown time"; item.append(el("b", event.name), el("span", event.end ? `${from} to ${shortTime(event.end)}` : `Since ${from}`)); list.append(item);
  }
  if (list.children.length) node.append(list);
  node.append(el("p", `${record.watched} storm overflow${record.watched === 1 ? "" : "s"} watched on this river and its streams${record.offline ? `, and ${record.offline} not reporting` : ""}. Checked ${shortTime(record.checked)}.`));
  node.append(el("p", "This does not show how much came out, or whether the water is clean or safe. Farm runoff and treated wastewater are not covered.", "muted"));
  const link = el("a", `${record.company}'s live map`); link.href = record.company === "Southern Water" ? "https://www.southernwater.co.uk/rivers-and-seas-watch" : "https://www.wessexwater.co.uk/coast-and-rivers-watch-map"; link.target = "_blank"; link.rel = "noopener noreferrer"; node.append(link);
  return node;
}
function waterPanel(river) {
  const record = snapshot.water?.[river], state = Freshness.water(record, Date.now()); if (!state) return null;
  const node = el("section", null, "water"), line = el("p"); line.append(el("b", "Water: "), `${state.text} at ${record.place}`); node.append(line);
  if (state.kind !== "fine") {
    node.classList.add("warm");
    const advice = el("p", state.kind === "warm" ? "Above 19°C, the Environment Agency says to consider not fishing for salmon, trout and grayling. " : `It reached ${record.warmest.toFixed(1)}°C on ${shortTime(record.warmest_at)}. Above 19°C, the Environment Agency says to consider not fishing for salmon, trout and grayling. `);
    const link = el("a", "Their advice"); link.href = "https://ifm.org.uk/wp-content/uploads/2025/08/Fishing-during-hot-weather.pdf"; link.target = "_blank"; link.rel = "noopener noreferrer"; advice.append(link); node.append(advice);
  }
  node.append(el("p", `Measured ${shortTime(record.observed_at)}`, "muted"));
  return node;
}
const shortTime = value => new Date(value).toLocaleString("en-GB", {weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London"});
const openSewage = new Set();
function render() {
  elements.filters.replaceChildren();
  for (const river of RIVERS) { const button = el("button", river); button.type="button"; button.setAttribute("aria-pressed", String(river === selected)); button.addEventListener("click", () => {selected = river; saveRiver(river); render(); const active = [...elements.filters.children].find(x => x.textContent === river); active?.focus();}); elements.filters.append(button); }
  const order = station => (station.parameter === "level" ? 0 : station.statistic === "daily mean" ? 2 : 1);
  const groups = RIVERS.filter(river => river !== "All" && (selected === "All" || river === selected)).map(river => {
    const records = snapshot.stations.filter(s => s.river === river).sort((a, b) => order(a) - order(b)); if (!records.length) return null;
    const group = el("section", null, "river-group"), list = el("div", null, "gauges"); list.append(...records.map(gauge)); const rain = rainForecast(river); group.append(el("h3", river), ...[rain, waterPanel(river), sewagePanel(river)].filter(Boolean), list); return group;
  }).filter(Boolean);
  elements.results.replaceChildren(...(groups.length ? groups : [el("p", "No gauges available for this river.")]));
}
function saveRiver(river) { try { localStorage.setItem("chalkstream-river", river); } catch { /* Remembering the choice is optional. */ } }
function showWarning() { const text = Freshness.snapshotWarning(snapshot.generated_at, Date.now()); elements.warning.textContent = text; elements.warning.hidden = !text; }
async function init() {
  try { const response = await fetch("data/snapshot.json", {cache:"no-cache"}); if (!response.ok) throw new Error("Snapshot not available"); const data=await response.json(); if (!Array.isArray(data.stations)) throw new Error("Invalid snapshot"); const changed = snapshot?.generated_at !== data.generated_at; snapshot=data; loadedAt=Date.now(); elements.updated.textContent="Collected " + dateText(data.generated_at); showWarning(); if (changed) render(); }
  catch (error) { if (snapshot) { showWarning(); return; } elements.updated.textContent="Readings unavailable"; elements.results.replaceChildren(el("p", "The monitoring snapshot could not be loaded. Please try again later."));}
}
init();
// An app opened from the home screen can resume without reloading, so check again when it returns.
document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - loadedAt > 600000) init(); });
if ("serviceWorker" in navigator) {
  const updating = Boolean(navigator.serviceWorker.controller);
  // A new release has been saved. Show it now, unless a trip is being written; then it waits for the next visit.
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (updating && document.getElementById("trip-panel").hidden) location.reload(); });
  navigator.serviceWorker.register("./service-worker.js").catch(() => {});
}
document.querySelectorAll("[name=history-window]").forEach(button => button.addEventListener("change", event => { chartDays = Number(event.target.value); if (snapshot) render(); }));

// Two views share one page, so both are saved for use without signal.
function showView(isDiary) {
  document.getElementById("view-rivers").hidden = isDiary; document.getElementById("view-diary").hidden = !isDiary;
  for (const link of document.querySelectorAll(".tabs a")) { if ((link.hash === "#diary") === isDiary) link.setAttribute("aria-current", "page"); else link.removeAttribute("aria-current"); }
}
function followHash(event) {
  const cameFrom = event?.oldURL || "";
  // Sign-in links from emails arrive with their own #... details, which belong to the diary.
  if (location.hash === "#rivers") showView(false); else if (location.hash === "#diary" || /access_token|error/.test(location.hash)) showView(true); else if (cameFrom.endsWith("#diary")) showView(false); else return;
  scrollTo(0, 0);
}
window.addEventListener("hashchange", followHash);
followHash();
