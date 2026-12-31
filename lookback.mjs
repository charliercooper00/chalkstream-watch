// Turns the diary into pictures: a year of catches, a month calendar and simple comparisons.
import { trend } from './conditions.mjs';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad = number => String(number).padStart(2, '0');
const plural = (count, one, many = one + 's') => `${count} ${count === 1 ? one : many}`;
const fish = trips => trips.reduce((sum, trip) => sum + trip.catch_count, 0);

export function yearsOf(trips) { return [...new Set(trips.map(trip => Number(trip.fishing_date.slice(0, 4))))].sort((a, b) => a - b); }
export function yearSummary(trips, year) {
  const chosen = trips.filter(trip => trip.fishing_date.startsWith(`${year}-`));
  const best = chosen.reduce((top, trip) => trip.catch_count > (top?.catch_count || 0) ? trip : top, null);
  const months = MONTHS.map((name, i) => { const list = chosen.filter(trip => Number(trip.fishing_date.slice(5, 7)) === i + 1); return {name, trips: list.length, fish: fish(list)}; });
  return {trips: chosen, fish: fish(chosen), best, months};
}
// Average catch per trip in each group, largest first unless an order is given. Trips without an answer are left out.
export function compare(trips, groupOf, order) {
  const groups = new Map();
  for (const trip of trips) { const name = groupOf(trip); if (name) groups.set(name, [...(groups.get(name) || []), trip]); }
  const rows = [...groups].map(([name, list]) => ({name, trips: list.length, average: Math.round(fish(list) / list.length * 10) / 10}));
  return rows.sort(order ? (a, b) => order.indexOf(a.name) - order.indexOf(b.name) : (a, b) => b.average - a.average || b.trips - a.trips);
}
export function waterOf(trip) { const river = trip.conditions?.river || []; return trend(river.find(reading => reading.kind === 'level') || river[0] || {}); }
export function skyOf(trip) { const cloud = trip.conditions?.weather?.cloud_percent; return cloud == null ? '' : cloud < 30 ? 'clear' : cloud < 75 ? 'some cloud' : 'overcast'; }
// Weeks start on Monday; null fills the days before the 1st.
export function monthDays(year, month) {
  const blanks = (new Date(Date.UTC(year, month, 1)).getUTCDay() + 6) % 7, days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return [...Array(blanks).fill(null), ...Array.from({length: days}, (_, i) => `${year}-${pad(month + 1)}-${pad(i + 1)}`)];
}

// How many trips with conditions are needed before comparing them says anything at all.
const ENOUGH = 5;

const middle = values => { const list = [...values].sort((a, b) => a - b), half = list.length / 2; return list.length % 2 ? list[Math.floor(half)] : (list[half - 1] + list[half]) / 2; };
// What was different about the days with most fish on one river. The best third by fish, or null when the catches are too alike.
export const BEST_NEEDS = 8;
export function bestDays(trips) {
  const known = trips.filter(trip => trip.conditions?.weather || trip.conditions?.river?.length);
  if (known.length < BEST_NEEDS) return {known: known.length, rows: null};
  const mark = [...known].sort((a, b) => b.catch_count - a.catch_count)[Math.round(known.length / 3) - 1].catch_count;
  const best = known.filter(trip => trip.catch_count >= mark && trip.catch_count > 0), rest = known.filter(trip => !best.includes(trip));
  if (!best.length || best.length > known.length / 2) return {known: known.length, rows: []};
  // Levels at two gauges cannot be compared, so use the one most trips have.
  const seen = new Map(); for (const trip of known) for (const reading of trip.conditions.river || []) if (reading.kind === 'level') seen.set(reading.station, (seen.get(reading.station) || 0) + 1);
  const gauge = [...seen].sort((a, b) => b[1] - a[1])[0]?.[0], weather = name => trip => trip.conditions.weather?.[name];
  const rows = [
    [gauge && `Level at ${gauge}`, trip => trip.conditions.river?.find(reading => reading.station === gauge && reading.kind === 'level')?.value, value => `${value.toFixed(2)} m`],
    ['Air temperature', weather('temperature_c'), value => `${Math.round(value)}°C`],
    ['Cloud', weather('cloud_percent'), value => `${Math.round(value)}%`],
    ['Wind', weather('wind_mph'), value => `${Math.round(value)} mph`],
    ['Rain in the 2 days before', weather('rain_before_mm'), value => `${value.toFixed(1)} mm`],
  ].flatMap(([name, read, show]) => {
    const [mine, others] = [best, rest].map(list => list.map(read).filter(Number.isFinite));
    return name && mine.length >= 2 && others.length >= 2 ? [{name, best: show(middle(mine)), rest: show(middle(others))}] : [];
  });
  return {known: known.length, best: best.length, rest: rest.length, from: mark, rows};
}
const FISH = 'M3 0h4v1h1v1h1V1h1V0h1v5h-1V4H9V3H8v1H7v1H3V4H2V3H1V2h1V1h1z';
const make = (tag, text = '', className = '') => { const node = document.createElement(tag); node.textContent = text; if (className) node.className = className; return node; };
function button(text, className, label, action) { const node = make('button', text, className); node.type = 'button'; node.setAttribute('aria-label', label); node.addEventListener('click', action); return node; }
function fishIcon() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  svg.setAttribute('viewBox', '0 0 12 5'); svg.setAttribute('aria-hidden', 'true'); path.setAttribute('d', FISH); svg.append(path); return svg;
}
function bars(title, rows, note) {
  const panel = make('section', '', 'panel'), list = make('ul', '', 'bars'), most = Math.max(...rows.map(row => row.average), 1);
  for (const row of rows) {
    const item = make('li'), name = make('span', row.name[0].toUpperCase() + row.name.slice(1), 'bar-name'), track = make('span', '', 'bar-track'), bar = make('span', '', 'bar');
    name.append(make('small', plural(row.trips, 'trip'))); bar.style.width = `${row.average / most * 85}%`;
    track.append(bar, make('strong', String(row.average))); item.append(name, track); list.append(item);
  }
  panel.append(make('h3', title), make('p', note, 'muted'), list); return panel;
}

// Uses every year, because one season rarely has enough trips.
function bestPanels(trips) {
  const rivers = [...new Set(trips.map(trip => trip.river))].map(river => [river, bestDays(trips.filter(trip => trip.river === river))]).sort((a, b) => b[1].known - a[1].known);
  const ready = rivers.filter(([, found]) => found.rows);
  if (!ready.length) {
    const panel = make('section', '', 'panel'), [river, found] = rivers[0];
    panel.append(make('h3', 'Best days'), make('p', `This will show the river level and weather when you caught most. It needs ${BEST_NEEDS} trips on one river with conditions saved. ${river} has ${found.known} so far.`, 'muted')); return [panel];
  }
  return ready.map(([river, found]) => {
    const panel = make('section', '', 'panel'); panel.append(make('h3', `Best days: ${river}`));
    if (!found.rows.length) { panel.append(make('p', 'Your catches are too alike so far to pick out the best days.', 'muted')); return panel; }
    const table = make('table', '', 'best-days'), head = make('tr');
    head.append(make('td'), ...[`Best ${found.best}`, `Other ${found.rest}`].map(text => { const cell = make('th', text); cell.scope = 'col'; return cell; })); table.append(head);
    for (const row of found.rows) { const line = make('tr'), name = make('th', row.name); name.scope = 'row'; line.append(name, make('td', row.best), make('td', row.rest)); table.append(line); }
    panel.append(make('p', `Your best days are the ${found.best} trips with ${found.from} or more fish, from all years. Each figure is the middle one. A few trips can mislead.`, 'muted'), table); return panel;
  });
}

const view = {year: null, month: null, day: null};
export function renderLookback(root, trips, card) {
  const again = change => { Object.assign(view, change); renderLookback(root, trips, card); };
  const years = yearsOf(trips);
  if (!years.length) { root.replaceChildren(make('p', 'Your catches will appear here once you have logged a trip.', 'muted')); return; }
  if (!years.includes(view.year)) Object.assign(view, {year: years.at(-1), month: null, day: null});
  const summary = yearSummary(trips, view.year);
  if (view.month === null) view.month = summary.months.findLastIndex(month => month.trips);

  const head = make('div', '', 'year-head'), place = years.indexOf(view.year);
  const step = (text, label, to) => { const node = button(text, '', label, () => again({year: to, month: null, day: null})); node.disabled = !to; return node; };
  head.append(step('‹', 'Earlier year', years[place - 1]), make('h3', String(view.year)), step('›', 'Later year', years[place + 1]));

  const tiles = make('dl', '', 'tiles');
  for (const [name, value] of [['Trips', summary.trips.length], ['Fish', summary.fish], ['Best trip', summary.best?.catch_count ?? 0]]) { const tile = make('div'); tile.append(make('dt', name), make('dd', String(value))); tiles.append(tile); }

  const chart = make('section', '', 'panel'), columns = make('div', '', 'months'), most = Math.max(...summary.months.map(month => month.fish), 1);
  summary.months.forEach((month, i) => {
    const node = button('', 'month', `${month.name}: ${plural(month.trips, 'trip')}, ${month.fish} fish`, () => again({month: i, day: null}));
    node.setAttribute('aria-pressed', String(i === view.month));
    const column = make('span', '', 'column'); column.style.height = `${month.fish / most * 100}%`;
    const plot = make('span', '', 'plot'); plot.append(make('b', month.trips ? String(month.fish) : ''), column);
    node.append(plot, make('span', month.name[0], 'month-name')); columns.append(node);
  });
  chart.append(make('h3', 'Fish by month'), make('p', 'Tap a month to see its days.', 'muted'), columns);

  const calendar = make('section', '', 'panel'), grid = make('div', '', 'days');
  for (const name of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']) grid.append(make('span', name, 'weekday'));
  for (const date of monthDays(view.year, view.month)) {
    const on = date ? summary.trips.filter(trip => trip.fishing_date === date) : [];
    if (!on.length) { grid.append(make('span', date ? String(Number(date.slice(8))) : '', 'day')); continue; }
    const caught = fish(on), node = button(String(Number(date.slice(8))), caught ? 'day trip-day' : 'day trip-day blank', `${Number(date.slice(8))} ${MONTHS[view.month]}: ${plural(on.length, 'trip')}, ${caught} fish`, () => again({day: view.day === date ? null : date}));
    node.setAttribute('aria-pressed', String(view.day === date)); node.append(fishIcon(), make('b', String(caught))); grid.append(node);
  }
  const month = summary.months[view.month];
  calendar.append(make('h3', month.name), make('p', month.trips ? `${plural(month.trips, 'trip')}, ${month.fish} fish. Tap a fish to open the trip.` : 'No trips this month.', 'muted'), grid);

  const opened = make('ul', '', 'trips'); opened.append(...summary.trips.filter(trip => trip.fishing_date === view.day).map(card));
  const parts = [head, tiles, chart, calendar, opened, bars('By river', compare(summary.trips, trip => trip.river), 'Average fish per trip.')];
  for (const [title, groupOf, order, what] of [['By water', waterOf, ['rising', 'steady', 'falling'], 'river levels'], ['By sky', skyOf, ['clear', 'some cloud', 'overcast'], 'weather']]) {
    const known = summary.trips.filter(groupOf).length;
    if (known >= ENOUGH) parts.push(bars(title, compare(summary.trips, groupOf, order), `Average fish per trip, from the ${known} trips with ${what}. A few trips can mislead.`));
  }
  parts.push(...bestPanels(trips));
  const focus = root.contains(document.activeElement) ? document.activeElement.getAttribute('aria-label') : null;
  root.replaceChildren(...parts);
  if (focus) [...root.querySelectorAll('button')].find(node => node.getAttribute('aria-label') === focus)?.focus({preventScroll: true});
}
