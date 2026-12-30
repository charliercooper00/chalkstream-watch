// The weather and river levels during a trip. Only the river's fixed coordinates and the dates
// are sent to the weather service, never the location, catch or notes someone typed.
const MINUTE = 60000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const round = (value, places = 0) => Number(value.toFixed(places));
const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;

// One point on each river, near the gauges the app follows. The weather model's squares are several km across.
export const RIVER_POINTS = {
  'Hampshire Avon': [51.12, -1.79], Nadder: [51.07, -1.97], Wylye: [51.13, -1.98], Bourne: [51.14, -1.72],
  Ebble: [51.03, -1.86], Test: [51.11, -1.49], Itchen: [51.05, -1.31],
};

// A UK clock time as an instant, allowing for British Summer Time.
export function londonTime(date, time) {
  const guess = Date.parse(`${date}T${time.slice(0, 5)}:00Z`);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'}).formatToParts(guess).map(part => [part.type, part.value]));
  return guess - (Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:00Z`) - guess);
}

// When the trip happened. Missing times fall back to daytime, or three hours beside the time given.
export function tripWindow({fishing_date, start_time, end_time}) {
  if (!start_time && !end_time) return {start: londonTime(fishing_date, '09:00'), end: londonTime(fishing_date, '17:00'), assumed: true};
  let start = start_time ? londonTime(fishing_date, start_time) : null, end = end_time ? londonTime(fishing_date, end_time) : null;
  if (start === null) return {start: end - 3 * HOUR, end, assumed: true};
  if (end === null) return {start, end: start + 3 * HOUR, assumed: true};
  if (end < start) end += DAY; // An evening trip that finished after midnight.
  return {start, end, assumed: false};
}

const WEATHER = 'temperature_2m,precipitation,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m';
export function weatherUrl(trip, now) {
  const point = RIVER_POINTS[trip.river]; if (!point) return null;
  const {start, end} = tripWindow(trip), date = time => new Date(time).toISOString().slice(0, 10);
  // Recent weeks come from the forecast service, which keeps about three months. Older ones are in its archive.
  const base = now - start < 80 * DAY ? 'https://api.open-meteo.com/v1/forecast' : 'https://archive-api.open-meteo.com/v1/archive';
  return `${base}?latitude=${point[0]}&longitude=${point[1]}&start_date=${date(start - 2 * DAY)}&end_date=${date(end + HOUR)}&hourly=${WEATHER}&wind_speed_unit=mph&timeformat=unixtime&timezone=GMT`;
}

// Hourly values become one summary. Rain and gusts describe the hour before their time stamp.
export function summariseWeather({hourly}, {start, end}) {
  const times = (hourly?.time || []).map(seconds => seconds * 1000);
  const pick = (name, from, to) => times.flatMap((time, i) => time >= from && time <= to && Number.isFinite(hourly[name]?.[i]) ? [hourly[name][i]] : []);
  const from = Math.floor(start / HOUR) * HOUR, to = Math.ceil(end / HOUR) * HOUR, hours = (to - from) / HOUR;
  const during = name => pick(name, from, to), temperatures = during('temperature_2m');
  if (temperatures.length < hours + 1) return null; // Not complete yet, so try again another time.
  const average = (name, places) => { const values = during(name); return values.length ? round(mean(values), places) : null; };
  const total = values => round(values.reduce((sum, value) => sum + value, 0), 1);
  const rain = pick('precipitation', from + 1, to), before = pick('precipitation', from - 2 * DAY + 1, from), gusts = pick('wind_gusts_10m', from + 1, to);
  const angles = during('wind_direction_10m').map(degrees => degrees * Math.PI / 180);
  return {
    temperature_c: average('temperature_2m', 1), wind_mph: average('wind_speed_10m', 0), gust_mph: gusts.length ? round(Math.max(...gusts)) : null,
    // Averaged as compass directions, so that 350 and 10 degrees make north and not south.
    wind_degrees: angles.length ? round((Math.atan2(mean(angles.map(Math.sin)), mean(angles.map(Math.cos))) * 180 / Math.PI + 360) % 360) % 360 : null,
    cloud_percent: average('cloud_cover', 0), pressure_hpa: average('pressure_msl', 0),
    rain_mm: rain.length ? total(rain) : null, rain_before_mm: before.length >= 44 ? total(before) : null,
    source: 'Open-Meteo',
  };
}

// The app's own readings go back 28 days. A gauge counts only once it has reported past the end of the trip.
export function riverReadings(snapshot, trip) {
  const {start, end} = tripWindow(trip);
  return (snapshot?.stations || []).filter(station => station.river === trip.river && station.statistic !== 'daily mean').flatMap(station => {
    const readings = (station.history || []).map(row => ({time: Date.parse(/(Z|[+-]\d\d:\d\d)$/.test(row.observed_at) ? row.observed_at : row.observed_at + 'Z'), value: row.value}));
    const between = (from, to) => readings.filter(row => row.time >= from - 30 * MINUTE && row.time <= to + 30 * MINUTE).map(row => row.value);
    const during = between(start, end), dayBefore = between(start - DAY, end - DAY);
    if (!during.length || readings.at(-1).time < end) return [];
    const value = mean(during), plain = station.station.replace(/ (WITS|Nivus USGS|Summed Flow)$/i, '');
    const name = plain === plain.toUpperCase() ? plain.toLowerCase().replace(/\b[a-z]/g, letter => letter.toUpperCase()) : plain;
    return [{station: name, kind: station.parameter, value: round(value, 3), unit: station.parameter === 'level' ? 'm' : 'm³/s', change: dayBefore.length ? round(value - mean(dayBefore), 3) : null}];
  });
}

export function trend({kind, value, change}) {
  if (change === null || change === undefined) return '';
  if (Math.abs(change) < (kind === 'level' ? 0.01 : Math.abs(value) * 0.03)) return 'steady';
  return change > 0 ? 'rising' : 'falling';
}
export function compass(degrees) { return ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(degrees / 45) % 8]; }

export function weatherText(weather) {
  if (!weather) return '';
  const sky = weather.cloud_percent === null ? '' : weather.cloud_percent < 30 ? 'clear' : weather.cloud_percent < 75 ? 'some cloud' : 'overcast';
  const rain = weather.rain_mm === null ? '' : weather.rain_mm < 0.1 ? 'dry' : `${weather.rain_mm} mm rain`;
  const wind = weather.wind_mph === null ? '' : `${weather.wind_mph} mph wind` + (weather.wind_degrees === null ? '' : ` from ${compass(weather.wind_degrees)}`);
  return [`${Math.round(weather.temperature_c)}°C`, sky, rain, wind].filter(Boolean).join(', ');
}
export function riverText(reading) {
  return `${reading.station} ${reading.kind} ${reading.value} ${reading.unit}` + (trend(reading) && `, ${trend(reading)}`);
}

// What should be added to a trip now, or null when nothing has changed.
export async function missingConditions(trip, snapshot, now, getWeather) {
  const saved = trip.conditions || {}, window = tripWindow(trip);
  if (window.end > now) return null;
  const river = riverReadings(snapshot, trip), next = {...saved};
  if (river.length > (saved.river?.length || 0)) next.river = river;
  if (!saved.weather) {
    const weather = await getWeather(trip).then(data => summariseWeather(data, window)).catch(() => null);
    if (weather) next.weather = weather;
  }
  if (window.assumed) next.times_assumed = true;
  return next.weather === saved.weather && next.river === saved.river ? null : next;
}
