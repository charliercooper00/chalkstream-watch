import test from 'node:test';
import assert from 'node:assert/strict';
import { londonTime, missingConditions, riverReadings, summariseWeather, trend, tripWindow, weatherText, weatherUrl } from '../conditions.mjs';

const HOUR = 3600000, iso = time => new Date(time).toISOString();
const trip = {fishing_date: '2026-06-10', start_time: '10:00:00', end_time: '13:00:00', river: 'Test', location: 'Secret pool', notes: 'private'};

test('UK clock times allow for summer time', () => {
  assert.equal(iso(londonTime('2026-06-10', '10:00:00')), '2026-06-10T09:00:00.000Z');
  assert.equal(iso(londonTime('2026-12-10', '10:00')), '2026-12-10T10:00:00.000Z');
});
test('missing times are assumed and a night trip ends the next day', () => {
  assert.equal(tripWindow(trip).assumed, false);
  const day = tripWindow({...trip, start_time: null, end_time: null});
  assert.equal(day.assumed, true); assert.equal(day.end - day.start, 8 * HOUR);
  const night = tripWindow({...trip, start_time: '21:00', end_time: '01:30'});
  assert.equal(night.end - night.start, 4.5 * HOUR);
});
test('the weather service is sent a river and dates, never what someone typed', () => {
  const url = weatherUrl(trip, Date.parse('2026-06-11'));
  assert.ok(url.startsWith('https://api.open-meteo.com/')); assert.ok(url.includes('start_date=2026-06-08&end_date=2026-06-10'));
  assert.ok(!/secret|private/i.test(url));
  assert.ok(weatherUrl(trip, Date.parse('2026-12-11')).startsWith('https://archive-api.open-meteo.com/'));
});

function weather(change = {}) {
  const from = Date.parse('2026-06-08T00:00Z') / 1000, time = Array.from({length: 72}, (_, i) => from + i * 3600), fill = value => time.map(() => value);
  return {hourly: {time, temperature_2m: fill(14), precipitation: fill(0.5), cloud_cover: fill(80), pressure_msl: fill(1012.4), wind_speed_10m: fill(7.6), wind_direction_10m: time.map((_, i) => i % 2 ? 350 : 10), wind_gusts_10m: fill(15), ...change}};
}
test('weather is summarised over the trip only', () => {
  const result = summariseWeather(weather(), tripWindow(trip));
  assert.equal(result.rain_mm, 1.5); assert.equal(result.rain_before_mm, 24);
  assert.equal(result.temperature_c, 14); assert.equal(result.wind_mph, 8); assert.equal(result.pressure_hpa, 1012);
  assert.ok(result.wind_degrees === 0 || result.wind_degrees === 360, 'north, not south');
  assert.equal(weatherText(result), '14°C, overcast, 1.5 mm rain, 8 mph wind from N');
});
test('incomplete weather is not stored as if it were complete', () => {
  const data = weather(); data.hourly.temperature_2m[59] = null; // 11:00 UTC on 10 June.
  assert.equal(summariseWeather(data, tripWindow(trip)), null);
  assert.equal(summariseWeather({}, tripWindow(trip)), null);
});

const readings = (from, to, value) => Array.from({length: (to - from) / HOUR + 1}, (_, i) => ({observed_at: iso(from + i * HOUR), value: value(from + i * HOUR)}));
const day = Date.parse('2026-06-10T00:00Z');
const station = extra => ({river: 'Test', station: 'Wherwell', parameter: 'level', history: readings(day - 48 * HOUR, day + 20 * HOUR, time => time < day ? 0.2 : 0.25), ...extra});
test('river readings come from the right river and time, with the change since the day before', () => {
  const found = riverReadings({stations: [station(), station({river: 'Itchen'}), station({statistic: 'daily mean'})]}, trip);
  assert.deepEqual(found, [{station: 'Wherwell', kind: 'level', value: 0.25, unit: 'm', change: 0.05}]);
  assert.equal(trend(found[0]), 'rising');
});
test('a gauge that has not reported past the end of the trip is left out', () => {
  assert.deepEqual(riverReadings({stations: [station({history: readings(day, day + 10 * HOUR, () => 1)})]}, trip), []);
  assert.deepEqual(riverReadings({stations: [station({history: []})]}, trip), []);
});
test('conditions wait for the trip to end, then fill in gaps without repeating work', async () => {
  const snapshot = {stations: [station()]}, get = async () => weather(), after = day + 24 * HOUR;
  assert.equal(await missingConditions(trip, snapshot, day + 10 * HOUR, get), null);
  const first = await missingConditions(trip, snapshot, after, async () => { throw new Error('offline'); });
  assert.equal(first.weather, undefined); assert.equal(first.river.length, 1);
  const second = await missingConditions({...trip, conditions: first}, snapshot, after, get);
  assert.equal(second.weather.source, 'Open-Meteo'); assert.equal(second.river.length, 1);
  assert.equal(await missingConditions({...trip, conditions: second}, {stations: []}, after, async () => { throw new Error('not needed'); }), null);
  assert.ok(JSON.stringify(second).length < 1000);
});
