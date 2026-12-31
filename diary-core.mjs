import { riverText } from './conditions.mjs';

// Pending trips remain local until the authenticated owner's insert is confirmed.
export async function syncPending(store, userId, insert) {
  const pending = await store.forUser(userId);
  let sent = 0;
  for (const trip of pending) {
    if (trip.user_id !== userId) throw new Error("Queue owner mismatch");
    await insert(trip);
    await store.remove(trip.id);
    sent++;
  }
  return sent;
}

export function openQueue() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("chalkstream-private-outbox", 2);
    request.onupgradeneeded = event => {
      const added = event.oldVersion < 1 ? ["trips", "photos"] : ["photos"];
      for (const name of added) request.result.createObjectStore(name, {keyPath: "id"}).createIndex("user_id", "user_id");
    };
    request.onblocked = () => reject(new Error("Close other copies of this app, then open it again."));
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close(); // Lets a newer release open in another window.
      const box = name => {
        function transact(mode, operation) {
          return new Promise((done, fail) => {
            const tx = db.transaction(name, mode);
            const req = operation(tx.objectStore(name));
            let result;
            req.onsuccess = () => { result = req.result; };
            tx.oncomplete = () => done(result);
            tx.onerror = () => fail(tx.error);
            tx.onabort = () => fail(tx.error || new Error("Storage transaction aborted"));
          });
        }
        return {
          add: trip => transact("readwrite", s => s.add(trip)),
          replace: trip => transact("readwrite", s => s.put(trip)),
          forUser: id => transact("readonly", s => s.index("user_id").getAll(id)),
          remove: id => transact("readwrite", s => s.delete(id)),
        };
      };
      resolve({...box("trips"), photos: box("photos")});
    };
  });
}

// Decide what a session check means. An expired login cannot be renewed without signal, which is
// not the same as being signed out: the remembered owner can keep logging trips on this device.
export function sessionState({session, error}, remembered) {
  if (session?.user) return {user: session.user, live: true};
  const networkFailure = error && (error.name === 'AuthRetryableFetchError' || error.status === 0);
  if (networkFailure && remembered) return {user: remembered, live: false};
  return {user: null, live: false};
}

export function tripFromForm(fields, id, userId) {
  return {
    id, user_id: userId, fishing_date: fields.fishing_date,
    // Local UK clock times. Optional, so they are null rather than guessed when left blank.
    start_time: fields.start_time || null, end_time: fields.end_time || null,
    river: fields.river, location: fields.location, species: fields.species,
    catch_count: Number(fields.catch_count), method: fields.method, notes: fields.notes,
    latitude: fields.latitude ? Number(fields.latitude) : null, longitude: fields.longitude ? Number(fields.longitude) : null,
  };
}

export const SPECIES = ['Brown trout', 'Grayling', 'Rainbow trout', 'Sea trout', 'Salmon', 'Chub', 'Dace', 'Roach', 'Barbel', 'Perch', 'Pike'];

// Reuse the spelling already in a list, so "beat 1 " and "Beat 1" stay one place.
export function sameSpelling(text, known) {
  const tidy = (text || '').trim().replace(/\s+/g, ' ');
  return known.find(item => item.toLowerCase() === tidy.toLowerCase()) ?? tidy;
}
// The places used on each river and any extra fish, newest trip first. Built from the trips
// themselves, so correcting or deleting a mistyped entry also removes it from the lists.
export function usedBefore(trips) {
  const places = {}, species = [], pins = {};
  const add = (list, text) => { const name = sameSpelling(text, list); if (name && !list.includes(name)) list.push(name); };
  for (const trip of [...trips].sort((a, b) => b.fishing_date.localeCompare(a.fishing_date))) {
    add(places[trip.river] ??= [], trip.location);
    const place = sameSpelling(trip.location, places[trip.river]); if (place && Number.isFinite(trip.latitude)) (pins[trip.river] ??= {})[place] ??= [trip.latitude, trip.longitude];
    if (!SPECIES.includes(sameSpelling(trip.species, SPECIES))) add(species, trip.species);
  }
  return {places, species, pins};
}

// The parts of a trip that can be corrected later. Its id and owner never change.
export function editableFields({fishing_date, start_time, end_time, river, location, species, catch_count, method, notes, latitude, longitude}) {
  // A trip that has waited since before pins were added has none to send.
  return {fishing_date, start_time, end_time, river, location, species, catch_count, method, notes, ...(latitude === undefined ? {} : {latitude, longitude})};
}

// Conditions belong to a river and a time, so a trip moved to another needs them again.
export function sameOuting(a, b) {
  const time = value => value ? value.slice(0, 5) : null;
  return a.river === b.river && a.fishing_date === b.fishing_date && time(a.start_time) === time(b.start_time) && time(a.end_time) === time(b.end_time);
}

// Send a waiting trip. An earlier attempt may have been saved without this device hearing back, and
// inserting again then changes nothing, so a trip edited while it waited also needs an update.
export async function sendTrip(trip, insert, update) {
  const {edited, ...record} = trip;
  await insert(record);
  if (edited) await update(record.id, editableFields(record));
}

const WEATHER_COLUMNS = ['temperature_c', 'wind_mph', 'gust_mph', 'wind_degrees', 'cloud_percent', 'pressure_hpa', 'rain_mm', 'rain_before_mm'];
const COLUMNS = ['fishing_date', 'start_time', 'end_time', 'river', 'location', 'species', 'catch_count', 'method', 'notes', 'latitude', 'longitude', 'synced'];
export function tripsToCsv(trips) {
  const cell = value => { const text = value == null ? '' : String(value); return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text; };
  // The leading mark makes Excel read accented characters correctly.
  const river = trip => trip.conditions?.river?.map(riverText).join('; ');
  return '\uFEFF' + [[...COLUMNS, ...WEATHER_COLUMNS, 'river_conditions'], ...trips.map(trip => [...COLUMNS.map(name => name.endsWith('_time') ? trip[name]?.slice(0, 5) : trip[name]), ...WEATHER_COLUMNS.map(name => trip.conditions?.weather?.[name]), river(trip)])].map(row => row.map(cell).join(',')).join('\r\n') + '\r\n';
}

// The API returns at most 1,000 rows per request, so read until a short page arrives.
export async function readAll(readPage, size = 1000) {
  const rows = [];
  for (;;) {
    const page = await readPage(rows.length, rows.length + size - 1);
    rows.push(...page);
    if (page.length < size) return rows;
  }
}
