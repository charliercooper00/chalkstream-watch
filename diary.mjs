import { config } from './config.js';
import { missingConditions, riverText, weatherText, weatherUrl } from './conditions.mjs';
import { renderLookback } from './lookback.mjs';
import { joinPhotos, MOST, onlinePhotos, shrink } from './photos.mjs';
import { problemEmail } from './report.mjs';
import { nearRiver, pinMap, placeAt, riversNear, whereAmI } from './place-pin.mjs';
import { pinOf, tripPicture } from './trip-picture.mjs';
import { editableFields, openQueue, readAll, sameOuting, sameSpelling, sendTrip, sessionState, syncPending, tripFromForm, tripsToCsv, SPECIES, usedBefore } from './diary-core.mjs';

const $ = id => document.getElementById(id);
const status = text => { $('private-status').textContent = text; };
const formData = form => Object.fromEntries(new FormData(form).entries());
let client, queue, user = null, live = false, syncing = false, connecting = null, stationNames = new Map();
let shown = []; // Every trip on screen, waiting ones first, as [trip, waiting].
let tripRefresh = 0, snapshot = null, filling = false;
const weatherTried = new Set(); // One request per trip each time the app is opened.
let online = null, photos = new Map(); // Online photo files, and every known photo by trip.
let draft = [], preparing = Promise.resolve(); // Photos in the trip form.
const photoUrls = new Map();
let editing = null; // The trip being corrected in the form, or null when adding a new one.
// Who was last signed in here, so trips can be logged while an expired login cannot be renewed.
const OWNER_KEY = 'chalkstream-diary-owner';
const AUTH_KEY = 'chalkstream-auth';
function remembered() { try { const saved = JSON.parse(localStorage.getItem(OWNER_KEY)); return saved?.id ? saved : null; } catch { return null; } }
function remember(owner) { try { if (owner) localStorage.setItem(OWNER_KEY, JSON.stringify({id: owner.id, email: owner.email})); else for (const key of [OWNER_KEY, LISTS_KEY, HELP_KEY]) localStorage.removeItem(key); } catch { /* Offline sign-in memory is optional. */ } }

function check(result) { if (result.error) throw result.error; return result.data; }
function report(error) { status('Could not complete that action. ' + (error.message || 'Please try again.')); }
function row(text, ...actions) {
  const li = document.createElement('li'); li.textContent = text;
  for (const [buttonText, action] of actions) { const button = document.createElement('button'); button.type = 'button'; button.textContent = buttonText; button.addEventListener('click', () => action().catch(report)); li.append(button); }
  return li;
}
async function refreshQueue() {
  if (!user) return;
  const owner = user.id; const pending = await queue.forUser(owner);
  if (!user || user.id !== owner) return [];
  const unsent = (await queue.photos.forUser(owner)).filter(photo => !photo.sent).length;
  if (!user || user.id !== owner) return [];
  const count = (n, name) => n ? [`${n} ${name}${n === 1 ? '' : 's'}`] : [], waiting = pending.length + unsent;
  $('queue-status').textContent = `${[...count(pending.length, 'trip'), ...count(unsent, 'photo')].join(' and ')} waiting to sync`;
  $('queue-row').hidden = !waiting; $('diary-count').hidden = !waiting; $('diary-count').textContent = waiting;
  return pending;
}
async function refreshTrips() {
  if (!user) return;
  const owner = user.id, refresh = ++tripRefresh;
  const pending = await refreshQueue();
  if (!user || user.id !== owner || refresh !== tripRefresh) return;
  const list = $('trip-list'), waiting = pending.map(trip => [trip, true]);
  const show = items => { shown = items; list.replaceChildren(...items.map(item => tripCard(...item))); $('no-trips').hidden = items.length > 0; showLookback(); };
  const kept = await queue.photos.forUser(owner); if (!user || user.id !== owner || refresh !== tripRefresh) return;
  photos = joinPhotos(kept, null);
  show(waiting);
  if (!live) return;
  // Trips still show if the photos cannot be listed.
  const [data, stored] = await Promise.all([readTrips(), online.list(owner).catch(() => null)]);
  if (!user || user.id !== owner || refresh !== tripRefresh) return;
  keepLists([...pending, ...data]);
  photos = joinPhotos(kept, stored);
  if (stored) for (const photo of kept) if (photo.sent && !stored.some(p => p.id === photo.id)) queue.photos.remove(photo.id).catch(() => {});
  show([...waiting, ...data.filter(trip => !pending.some(p => p.id === trip.id)).map(trip => [trip, false])]);
  fillConditions(data).catch(() => { /* Weather and levels are extras; the next visit tries again. */ });
}
function showLookback() {
  const chosen = document.querySelector('[name=diary-view]:checked').value === 'lookback';
  $('lookback').hidden = !chosen; $('trips-view').hidden = chosen;
  if (chosen) renderLookback($('lookback'), shown.map(([trip]) => trip), trip => tripCard(trip, shown.find(([item]) => item === trip)[1]));
}
function tripCard(trip, waiting) {
  const make = (tag, text, className) => { const node = document.createElement(tag); node.textContent = text; if (className) node.className = className; return node; };
  const card = make('li', '', waiting ? 'trip waiting' : 'trip'), top = make('div', '', 'trip-top'), where = make('div', ''), clock = value => value ? value.slice(0, 5) : '?';
  const day = new Date(trip.fishing_date + 'T12:00:00Z').toLocaleDateString('en-GB', {weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'});
  where.append(make('strong', trip.river), make('p', day + (trip.start_time || trip.end_time ? `, ${clock(trip.start_time)} to ${clock(trip.end_time)}` : ''), 'muted'));
  top.append(where, make('div', `${trip.catch_count} caught`, 'trip-catch')); card.append(top);
  const details = [trip.location, trip.species, trip.method].filter(Boolean).join(' · ');
  if (details) card.append(make('p', details));
  if (pinOf(trip)) { const link = make('a', 'Open the pin in maps'); link.href = `https://www.google.com/maps/search/?api=1&query=${pinOf(trip).join()}`; link.target = '_blank'; link.rel = 'noopener noreferrer'; const line = make('p'); line.append(link); card.append(line); }
  if (trip.notes) card.append(make('p', trip.notes, 'notes'));
  const weather = weatherText(trip.conditions?.weather), river = trip.conditions?.river || [];
  if (weather || river.length) {
    const box = make('div', '', 'conditions');
    if (weather) box.append(make('p', weather));
    for (const reading of river) box.append(make('p', riverText(reading)));
    card.append(box);
  }
  const pictures = photos.get(trip.id) || [];
  if (pictures.length) { const box = make('div', '', 'photos'); box.append(...pictures.map((photo, i) => thumbnail(photo, `Photo ${i + 1}, ${trip.river}, ${day}`))); card.append(box); }
  if (waiting) card.append(make('p', 'Waiting to sync', 'badge'));
  const actions = make('div', '', 'trip-actions');
  for (const [text, action] of [['Edit', async () => startEdit(trip, waiting)], ['Share', () => openPicture(trip)], ['Delete', () => deleteTrip(trip, waiting)]]) {
    const button = make('button', text); button.type = 'button'; button.setAttribute('aria-label', `${text} trip on ${day}, ${trip.river}`); button.addEventListener('click', () => action().catch(report)); actions.append(button);
  }
  card.append(actions); return card;
}
// A photo is fetched once, when its trip is first on screen, then kept on the phone for use without signal.
const onScreen = new IntersectionObserver(entries => { for (const {isIntersecting, target} of entries) if (isIntersecting) { onScreen.unobserve(target); target.load(); } }, {rootMargin: '300px'});
async function photoUrl(photo) {
  if (photoUrls.has(photo.id)) return photoUrls.get(photo.id);
  let bytes = photo.bytes;
  if (!bytes) {
    if (!live) throw new Error('This photo needs a connection the first time.');
    const owner = user.id; bytes = await online.fetch(photo);
    if (user?.id !== owner) throw new Error('Account changed.');
    photo.bytes = bytes; queue.photos.replace({...photo, sent: true}).catch(() => { /* It can be fetched again. */ });
  }
  if (!photoUrls.has(photo.id)) photoUrls.set(photo.id, URL.createObjectURL(new Blob([bytes], {type: 'image/jpeg'})));
  return photoUrls.get(photo.id);
}
function thumbnail(photo, label, action = () => openPhoto(photo, label)) {
  const button = document.createElement('button'), image = document.createElement('img'); button.type = 'button'; button.className = 'photo'; image.alt = label; button.append(image);
  button.load = () => photoUrl(photo).then(url => { image.src = url; }).catch(() => { button.classList.add('missing'); });
  button.addEventListener('click', () => action().catch(report)); onScreen.observe(button); return button;
}
let viewed = null;
async function openPhoto(photo, label) {
  const image = $('photo-view').querySelector('img'); image.src = await photoUrl(photo); image.alt = label; viewed = photo; $('photo-view').showModal();
}
// A picture of one trip to share. It is made again when a tick changes, and is ready before Share is tapped, as phones require.
let pictured = null;
async function openPicture(trip) {
  pictured = {trip, file: null, photo: null}; $('picture-note').textContent = ''; $('picture-view').querySelector('img').removeAttribute('src');
  $('picture-view').querySelector('[name=place]').parentElement.hidden = !trip.location && !pinOf(trip); $('picture-view').querySelector('[name=notes]').parentElement.hidden = !trip.notes;
  // One photo at a time, and none until he picks it.
  const list = photos.get(trip.id) || []; $('picture-photos').hidden = !list.length;
  $('picture-photos').querySelector('.photos').replaceChildren(...list.map((photo, i) => {
    const button = thumbnail(photo, `Photo ${i + 1}`, () => {
      pictured.photo = pictured.photo === photo ? null : photo;
      for (const other of $('picture-photos').querySelectorAll('button')) other.setAttribute('aria-pressed', String(other === button && pictured.photo === photo));
      return drawPicture();
    }); button.setAttribute('aria-pressed', 'false'); return button;
  }));
  $('picture-view').showModal(); await drawPicture();
}
async function drawPicture() {
  const mine = pictured, show = Object.fromEntries([...$('picture-view').querySelectorAll('input')].map(input => [input.name, input.checked])), turn = mine.turn = (mine.turn || 0) + 1;
  mine.file = null; $('picture-share').disabled = true; $('picture-note').textContent = '';
  try {
    if (mine.photo) show.photo = await photoUrl(mine.photo);
    const blob = await tripPicture(mine.trip, show); if (pictured !== mine || mine.turn !== turn) return;
    mine.file = new File([blob], `fishing-${mine.trip.river.toLowerCase().replaceAll(' ', '-')}-${mine.trip.fishing_date}.png`, {type: 'image/png'});
    const image = $('picture-view').querySelector('img'); URL.revokeObjectURL(image.src); image.src = URL.createObjectURL(blob);
    image.alt = `${mine.trip.river}, ${mine.trip.catch_count} caught`; $('picture-share').disabled = false;
  } catch (error) { if (pictured === mine && mine.turn === turn) $('picture-note').textContent = error.message; }
}
function forgetPicture() { const image = $('picture-view').querySelector('img'); URL.revokeObjectURL(image.src); image.removeAttribute('src'); pictured = null; }
function forgetPhotos() { if ($('picture-view').open) $('picture-view').close(); for (const url of photoUrls.values()) URL.revokeObjectURL(url); photoUrls.clear(); photos = new Map(); if ($('photo-view').open) $('photo-view').close(); $('photo-view').querySelector('img').removeAttribute('src'); viewed = null; }
function showDraft() {
  $('draft-photos').replaceChildren(...draft.map((photo, i) => {
    const box = document.createElement('div'), remove = document.createElement('button'), name = `Photo ${i + 1}`; box.className = 'draft'; remove.type = 'button'; remove.textContent = 'Remove'; remove.setAttribute('aria-label', `Remove photo ${i + 1}`);
    remove.addEventListener('click', () => { draft = draft.filter(p => p !== photo); $('photo-note').textContent = ''; showDraft(); }); box.append(thumbnail(photo, name), remove); return box;
  }));
  $('add-photo').hidden = draft.length >= MOST;
}
async function addPhotos(files) {
  const note = $('photo-note'), list = draft, room = MOST - draft.length; note.textContent = 'Preparing photo…';
  try {
    for (const file of files.slice(0, room)) {
      const bytes = await shrink(file); if (draft !== list) return; // The form was closed meanwhile.
      list.push({id: crypto.randomUUID(), bytes, sent: false});
    }
    note.textContent = files.length > room ? `A trip can have up to ${MOST} photos.` : '';
  } catch (error) { note.textContent = error.message; }
  if (draft === list) showDraft();
}
// Save the form's photos with their trip: new ones wait here until sent, and removed ones go from both places.
async function saveDraft(trip, chosen) {
  const before = photos.get(trip.id) || [];
  await removePhotos(before.filter(photo => !chosen.some(p => p.id === photo.id)));
  for (const photo of chosen) if (!before.some(p => p.id === photo.id)) await queue.photos.add({...photo, trip: trip.id, user_id: user.id});
}
async function removePhotos(list) {
  if (live) await online.remove(list.filter(photo => photo.sent !== false));
  for (const photo of list) await queue.photos.remove(photo.id);
}
async function sendPhotos(owner) {
  let sent = 0;
  for (const photo of await queue.photos.forUser(owner)) {
    if (photo.sent) continue;
    if (!user || user.id !== owner) throw new Error('Account changed; sync stopped.');
    await online.send(photo); await queue.photos.replace({...photo, sent: true}); sent++;
  }
  return sent;
}
function readTrips() {
  return readAll(async (from, to) => check(await client.from('fishing_trips').select('*').order('fishing_date', {ascending:false}).order('id').range(from, to)));
}
// Add the weather and river levels to finished trips that lack them, including older ones.
async function fillConditions(trips) {
  if (filling || !live) return;
  filling = true; const owner = user.id; let filled = 0;
  try {
    for (const trip of trips) {
      if (!('conditions' in trip)) return; // The database has not been given the new column yet.
      const next = await missingConditions(trip, snapshot, Date.now(), async () => {
        const key = [trip.id, trip.river, trip.fishing_date, trip.start_time, trip.end_time].join();
        if (weatherTried.has(key)) throw new Error('Already tried');
        weatherTried.add(key);
        const response = await fetch(weatherUrl(trip, Date.now()), {signal: AbortSignal.timeout(20000), referrerPolicy: 'no-referrer'});
        if (!response.ok) throw new Error('Weather unavailable');
        return response.json();
      });
      if (!user || user.id !== owner || !live) return;
      if (!next) continue;
      // Matching the time and place too means a trip edited meanwhile keeps its own conditions.
      let update = client.from('fishing_trips').update({conditions: next}).eq('id', trip.id).eq('river', trip.river).eq('fishing_date', trip.fishing_date);
      for (const name of ['start_time', 'end_time']) update = trip[name] ? update.eq(name, trip[name]) : update.is(name, null);
      filled += check(await update.select('id')).length;
    }
  } finally { filling = false; if (filled && user?.id === owner) await refreshTrips(); }
}
function startEdit(trip, waiting) {
  if (!waiting && !live) throw new Error('Editing a synced trip needs a connection.');
  editing = {id: trip.id, waiting, before: trip};
  const form = $('trip-form');
  for (const [name, value] of Object.entries(editableFields(trip))) form.elements[name].value = name.endsWith('_time') ? (value || '').slice(0, 5) : value ?? '';
  openForm(trip);
}
// Fish and places are picked from lists so they are spelled the same each time. The lists are kept
// on this device because trips are often logged without signal, and are removed on signing out.
const LISTS_KEY = 'chalkstream-diary-lists', OTHER = '\n'; // A line break cannot be typed in these boxes.
function keepLists(trips) { try { localStorage.setItem(LISTS_KEY, JSON.stringify({owner: user.id, ...usedBefore(trips)})); } catch { /* The lists are a convenience. */ } }
function lists() {
  const now = usedBefore(shown.map(([trip]) => trip)); let kept = {};
  try { kept = JSON.parse(localStorage.getItem(LISTS_KEY)) || {}; } catch { /* Start again from the trips on screen. */ }
  if (kept.owner !== user?.id) kept = {};
  const join = (a = [], b = []) => b.reduce((all, name) => all.includes(sameSpelling(name, all)) ? all : [...all, name], [...a]);
  const river = $('trip-form').elements.river.value;
  return {pins: {...kept.pins?.[river], ...now.pins[river]}, places: join(now.places[river], kept.places?.[river]), fish: [...SPECIES, ...join(now.species, kept.species)]};
}
function fillChoice(id, names, value, other) {
  const select = $(`${id}-choice`), input = $(`${id}-other`).querySelector('input'), match = sameSpelling(value, names);
  const options = match && !names.includes(match) ? [match, ...names] : names;
  select.replaceChildren(new Option('Not noted', ''), ...options.map(name => new Option(name, name)), new Option(other, OTHER));
  select.value = match; input.value = ''; showOther(id);
}
function showOther(id, focus) {
  const box = $(`${id}-other`); box.hidden = $(`${id}-choice`).value !== OTHER;
  if (focus && !box.hidden) box.querySelector('input').focus();
}
function fillPlaces(value) { fillChoice('place', lists().places, value, 'Add a new place…'); }
// The pin lives in two hidden boxes of the form, so it is saved with everything else.
let map = null;
function formPin() { const {latitude, longitude} = $('trip-form').elements; return latitude.value ? [Number(latitude.value), Number(longitude.value)] : null; }
function setPin(pin, note = '', move = false) {
  const {latitude, longitude, river} = $('trip-form').elements; [latitude.value, longitude.value] = pin || ['', ''];
  $('pin-note').textContent = note || (pin ? 'Pin saved with this trip.' : ''); $('pin-remove').hidden = !pin;
  if (!$('pin-box').hidden) map.show(river.value, pin, move);
}
function showMap(open) {
  $('pin-box').hidden = !open; $('pin-map').setAttribute('aria-expanded', String(open)); $('pin-map').textContent = open ? 'Close the map' : 'Choose on a map';
  if (open) { map ??= pinMap($('pin-canvas'), pin => nearRiver(pin, $('trip-form').elements.river.value) ? setPin(pin) : setPin(formPin(), 'That is too far from the river. Tap closer to it.')); map.show($('trip-form').elements.river.value, formPin(), true); }
}
async function pinHere() {
  const button = $('pin-here'), form = $('trip-form').elements, was = editing, trip = draft; button.disabled = true; $('pin-note').textContent = 'Finding you…';
  try {
    const {pin, within} = await whereAmI(); if (draft !== trip || editing !== was) return; // The form was closed meanwhile.
    const near = riversNear(...pin), river = was ? near.find(item => item.river === form.river.value) : near[0];
    if (river.metres > 3000) { $('pin-note').textContent = `You are ${Math.round(river.metres / 1000)} km from ${was ? 'this river' : 'these rivers'}. Choose the spot on the map instead.`; return; }
    if (form.river.value !== river.river) { form.river.value = river.river; fillPlaces(''); }
    const known = lists(), place = !chosen('place', known.places) && placeAt(pin, known.pins); if (place) fillPlaces(place);
    showMap(true); setPin(pin.map(value => Number(value.toFixed(5))), `Pinned on the ${river.river}, to within about ${within} m. Tap the map to move it.`, true);
  } catch (error) { if (draft === trip) $('pin-note').textContent = error.message; }
  finally { button.disabled = false; }
}
// A place he has pinned before brings its pin with it.
function placeChosen() { showOther('place', true); const pin = lists().pins[$('place-choice').value]; if (pin && !formPin()) setPin(pin, 'Using the pin from your last trip here.', true); }
function riverChosen() { fillPlaces(''); const pin = formPin(); setPin(pin && nearRiver(pin, $('trip-form').elements.river.value) ? pin : null, '', true); }
function chosen(id, names) { const value = $(`${id}-choice`).value; return value === OTHER ? sameSpelling($(`${id}-other`).querySelector('input').value, names) : value; }
function openForm(trip = {}) {
  fillPlaces(trip.location || ''); fillChoice('fish', lists().fish, trip.species || '', 'Other…');
  showMap(false); setPin(pinOf(trip));
  draft = [...(photos.get(trip.id) || [])]; $('photo-note').textContent = ''; showDraft();
  showEditing(); $('trip-panel').hidden = false; $('new-trip').hidden = true;
  $('trip-panel').scrollIntoView({block: 'start'});
}
function newTrip() {
  editing = null; const form = $('trip-form'); form.reset();
  const now = new Date(); form.elements.fishing_date.value = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-');
  openForm();
}
function closeForm() { editing = null; draft = []; $('trip-form').reset(); $('trip-panel').hidden = true; $('new-trip').hidden = false; scrollTo(0, 0); }
function showEditing() {
  $('trip-heading').textContent = editing ? 'Edit trip' : 'Log a trip';
  $('save-trip').textContent = editing ? 'Save changes' : 'Save trip';
}
async function updateTrip(id, fields) {
  const changed = check(await client.from('fishing_trips').update(fields).eq('id', id).select('id'));
  if (!changed.length) throw new Error('That trip no longer exists in your diary.');
}
async function saveEdit(trip) {
  if (syncing) throw new Error('Trips are syncing. Try again in a moment.');
  const stillWaiting = (await queue.forUser(user.id)).some(item => item.id === trip.id);
  if (stillWaiting) await queue.replace({...trip, edited: true});
  else if (live) await updateTrip(trip.id, {...editableFields(trip), ...(editing.before.conditions && !sameOuting(editing.before, trip) ? {conditions: null} : {})});
  else throw new Error('Editing a synced trip needs a connection. Your changes are still in the form.');
}
async function deleteTrip(trip, waiting) {
  if (syncing) throw new Error('Trips are syncing. Try again in a moment.');
  if (!waiting && !live) throw new Error('Deleting a synced trip needs a connection.');
  if (!confirm(`Delete the trip on ${trip.fishing_date} (${trip.river})? This cannot be undone.`)) return;
  await removePhotos(photos.get(trip.id) || []);
  if (waiting) await queue.remove(trip.id);
  // A trip may have reached the diary even if it still looked unsent here, so remove both when possible.
  if (live) check(await client.from('fishing_trips').delete().eq('id', trip.id));
  if (editing?.id === trip.id) closeForm();
  status('Trip deleted.');
  await refreshTrips();
}
async function exportDiary(format) {
  if (!live) throw new Error('Exporting your diary needs a connection.');
  const owner = user.id;
  const pending = await queue.forUser(owner), synced = await readTrips();
  const trips = [...pending.filter(p => !synced.some(s => s.id === p.id)).map(trip => ({...trip, synced: false})), ...synced.map(trip => ({...trip, synced: true}))];
  let content = tripsToCsv(trips), type = 'text/csv';
  if (format === 'json') {
    const favourites = check(await client.from('favourites').select('station_key,created_at').order('created_at'));
    const profile = check(await client.from('profiles').select('display_name').maybeSingle());
    content = JSON.stringify({exported_at: new Date().toISOString(), display_name: profile?.display_name || '', trips: trips.map(({user_id, created_at, edited, ...trip}) => trip), favourites}, null, 2);
    type = 'application/json';
  }
  if (!user || user.id !== owner) throw new Error('Account changed; export stopped.');
  if (await handOver(new File([content], `fishing-diary-${new Date().toISOString().slice(0, 10)}.${format}`, {type}))) status(`Exported ${trips.length} ${trips.length === 1 ? 'trip' : 'trips'}.`);
}
// True when the browser saves the file itself, so the page should say so.
async function handOver(file) {
  // Home screen apps have no downloads list, so offer the share sheet (Save to Files, email) there.
  if (matchMedia('(display-mode: standalone)').matches && navigator.canShare?.({files: [file]})) {
    try { await navigator.share({files: [file]}); return false; } catch (error) { if (error.name === 'AbortError') return false; }
  }
  const link = document.createElement('a'); link.href = URL.createObjectURL(file); link.download = file.name;
  link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  return true;
}
async function sync() {
  if (!user || syncing || !live) return;
  syncing = true; const owner = user.id;
  try {
    const sent = await syncPending(queue, owner, async trip => {
      if (!user || user.id !== owner) throw new Error('Account changed; sync stopped.');
      await sendTrip(trip, async record => check(await client.from('fishing_trips').upsert(record, {onConflict:'id', ignoreDuplicates:true})), updateTrip);
    });
    const pictures = await sendPhotos(owner);
    if (user && user.id === owner) { if (pictures && !sent) status(pictures === 1 ? 'Photo saved to your diary.' : `${pictures} photos saved to your diary.`); if (sent) status(sent === 1 ? 'Trip synced to your diary.' : `${sent} trips synced to your diary.`); await refreshTrips(); }
  } finally { syncing = false; }
}
async function refreshFavourites() {
  if (!user || !live) return;
  const owner = user.id;
  const data = check(await client.from('favourites').select('station_key').order('created_at'));
  if (!user || user.id !== owner) return;
  const list = $('favourite-list'); list.replaceChildren();
  for (const fav of data) list.append(row(stationNames.get(fav.station_key) || fav.station_key, ['Remove', async () => {
    check(await client.from('favourites').delete().eq('user_id', user.id).eq('station_key', fav.station_key)); await refreshFavourites();
  }]));
}
// Where problems are sent is kept in the database, not in the public code, and remembered for use without signal.
const HELP_KEY = 'chalkstream-help-email';
function showReport() {
  let address = ''; try { address = user ? localStorage.getItem(HELP_KEY) || '' : ''; } catch { /* Shown after the next sign-in. */ }
  $('help-report').hidden = !address; $('help-report-note').hidden = !!user; return address;
}
async function refreshReport() {
  const owner = user.id, {data, error} = await client.from('app_settings').select('value').eq('name', 'help_email').maybeSingle();
  if (error || user?.id !== owner) return; // The setting may not have been added yet.
  try { if (data) localStorage.setItem(HELP_KEY, data.value); else localStorage.removeItem(HELP_KEY); } catch { /* Optional. */ }
  showReport();
}
async function reportProblem() {
  const release = (await caches.keys().catch(() => [])).find(key => key.startsWith('chalkstream-shell-'))?.slice(18, 25);
  location.href = problemEmail(showReport(), {release, collected: snapshot?.generated_at, tab: $('view-diary').hidden ? 'Rivers' : 'Diary', online: navigator.onLine, waiting: (await queue.forUser(user.id)).length, device: navigator.userAgent}, new Date());
}
async function showSession(next) {
  user = next.user; live = next.live;
  if (live) remember(user);
  if (!user) { closeForm(); $('diary-count').hidden = true; }
  showReport(); $('sign-in').hidden = !!user; $('signed-in').hidden = !user;
  if (!user) forgetPhotos();
  shown = []; $('trip-list').replaceChildren(); $('lookback').replaceChildren(); $('favourite-list').replaceChildren();
  if (!user) { status('Sign in with your invitation.'); return; }
  $('account-name').textContent = user.email || 'Signed in';
  status(live ? 'Private to your account.' : 'No connection. New trips are saved on this device and will sync when you are back online.');
  await refreshQueue();
  if (live) { await sync(); await refreshFavourites(); refreshReport().catch(() => {}); }
  await refreshTrips();
}
// Check the login again, for example when signal returns. One check runs at a time.
function connect() {
  connecting ??= (async () => {
    const next = sessionState(await client.auth.getSession().then(({data, error}) => ({session: data.session, error})), remembered());
    if (!next.user) remember(null);
    await showSession(next);
  })().finally(() => { connecting = null; });
  return connecting;
}

async function start() {
  if (!config.supabaseUrl || !config.publishableKey) { status('Accounts, diary and favourites are being prepared and are not available yet.'); return; }
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(config.supabaseUrl) || config.publishableKey.startsWith('sb_secret_')) throw new Error('Invalid public account configuration.');
  const { createClient } = await import('./vendor/supabase-js-2.57.4.mjs');
  client = createClient(config.supabaseUrl, config.publishableKey, {auth: {storageKey: AUTH_KEY}});
  queue = await openQueue(); online = onlinePhotos(client);
  $('account-area').hidden = false;
  try {
    snapshot = await (await fetch('data/snapshot.json')).json();
    const select = $('favourite-form').elements.station;
    for (const station of snapshot.stations) {
      const key = `${station.source || 'EA flood-monitoring'}:${station.station_id}`;
      if (stationNames.has(key)) continue;
      const name = `${station.river} · ${station.station}`; stationNames.set(key,name);
      const option = document.createElement('option'); option.value = key; option.textContent = name; select.append(option);
    }
  } catch { status('Station list unavailable; diary entries can still be recorded.'); }
  $('sign-in').addEventListener('submit', async event => { event.preventDefault(); const form = event.currentTarget; try { const f=formData(form); check(await client.auth.signInWithPassword(f)); form.reset(); } catch(e) { report(e); } });
  $('sign-out').addEventListener('click', async () => { try {
    if (!user) return; const pending = await queue.forUser(user.id), pictures = await queue.photos.forUser(user.id);
    if (!$('queue-row').hidden && !confirm(`Signing out removes ${$('queue-status').textContent.replace(' waiting to sync', '')} not yet synced from this phone. Continue?`)) return;
    if (!live) {
      // The server cannot be told without signal, but this device must still forget the login.
      // Reloading also stops any login renewal that is still being retried.
      for (const trip of pending) await queue.remove(trip.id);
      for (const photo of pictures) await queue.photos.remove(photo.id);
      localStorage.removeItem(AUTH_KEY); remember(null); location.reload(); return;
    }
    check(await client.auth.signOut({scope:'local'}));
    remember(null);
    for (const trip of pending) await queue.remove(trip.id);
    for (const photo of pictures) await queue.photos.remove(photo.id);
    await showSession({user: null, live: false});
  } catch(e) { report(e); } });
  $('profile-form').addEventListener('submit', async event => { event.preventDefault(); try { check(await client.from('profiles').upsert({id:user.id, display_name:formData(event.currentTarget).display_name})); status('Display name saved.'); } catch(e) { report(e); } });
  $('password-form').addEventListener('submit', async event => { event.preventDefault(); const form = event.currentTarget, button = form.querySelector('button'); button.disabled = true; $('password-status').textContent = 'Saving password…'; try { check(await client.auth.updateUser({password:formData(form).password})); form.reset(); $('password-status').textContent = 'Password saved successfully.'; } catch(e) { $('password-status').textContent = 'Password was not saved: ' + (e.message || 'Please try again.'); } finally { button.disabled = false; } });
  $('favourite-form').addEventListener('submit', async event => { event.preventDefault(); try { check(await client.from('favourites').upsert({user_id:user.id, station_key:formData(event.currentTarget).station}, {onConflict:'user_id,station_key', ignoreDuplicates:true})); await refreshFavourites(); } catch(e) { report(e); } });
  $('trip-form').addEventListener('submit', async event => { event.preventDefault(); $('save-trip').disabled = true; try {
    await preparing;
    if (!user) throw new Error('Sign in first.');
    const form=$('trip-form'), chosenPhotos = draft; const f=formData(form), known=lists(); f.location = chosen('place', known.places); f.species = chosen('fish', known.fish);
    const trip = tripFromForm(f, editing?.id || crypto.randomUUID(), user.id);
    if (editing) { await saveEdit(trip); await saveDraft(trip, chosenPhotos); closeForm(); status('Changes saved.'); }
    else { await queue.add(trip); closeForm(); await saveDraft(trip, chosenPhotos).catch(() => { throw new Error('The trip is saved, but this phone had no room for the photo.'); }); status(live ? 'Trip saved.' : 'Trip saved on this phone. It will sync when you are back online.'); }
    await refreshQueue();
    try { await refreshTrips(); } catch { status('Trip saved on this device; online diary is unavailable.'); }
    if (live) sync().catch(() => status('Saved on this device; sync will retry when available.'));
  } catch(e) { report(e); } finally { $('save-trip').disabled = false; } });
  $('add-photo').querySelector('input').addEventListener('change', event => { const files = [...event.target.files]; event.target.value = ''; preparing = preparing.then(() => addPhotos(files)); });
  $('picture-close').addEventListener('click', () => $('picture-view').close()); $('picture-view').addEventListener('close', forgetPicture);
  for (const input of $('picture-view').querySelectorAll('input')) input.addEventListener('change', drawPicture);
  $('picture-share').addEventListener('click', async () => { try { if (pictured?.file) await handOver(pictured.file); } catch (e) { $('picture-note').textContent = e.message; } });
  $('photo-close').addEventListener('click', () => $('photo-view').close());
  $('photo-share').addEventListener('click', async () => { try { const blob = await (await fetch(await photoUrl(viewed))).blob(); await handOver(new File([blob], `fishing-photo-${viewed.id.slice(0, 8)}.jpg`, {type: 'image/jpeg'})); } catch (e) { report(e); } });
  for (const choice of document.querySelectorAll('[name=diary-view]')) choice.addEventListener('change', showLookback);
  $('trip-form').elements.river.addEventListener('change', riverChosen);
  $('pin-here').addEventListener('click', pinHere); $('pin-map').addEventListener('click', () => showMap($('pin-box').hidden));
  $('pin-in').addEventListener('click', () => map.zoom(0.5)); $('pin-out').addEventListener('click', () => map.zoom(2)); $('pin-remove').addEventListener('click', () => setPin(null));
  $('place-choice').addEventListener('change', placeChosen); $('fish-choice').addEventListener('change', () => showOther('fish', true));
  $('help-report').addEventListener('click', () => reportProblem().catch(report));
  $('new-trip').addEventListener('click', newTrip);
  $('cancel-edit').addEventListener('click', closeForm);
  $('sync-trips').addEventListener('click', () => (live ? sync() : connect()).catch(report));
  for (const format of ['csv', 'json']) $(`export-${format}`).addEventListener('click', () => exportDiary(format).catch(report));
  window.addEventListener('online', () => connect().catch(report));
  document.addEventListener('visibilitychange', () => { if (!document.hidden && user && !live) connect().catch(report); });
  client.auth.onAuthStateChange((event, session) => { setTimeout(() => {
    if (session) showSession({user: session.user, live: true}).catch(report);
    // A missing session at startup may only mean there is no signal; connect() works out which.
    else if (event === 'SIGNED_OUT') { remember(null); showSession({user: null, live: false}).catch(report); }
  }, 0); });
  // Renewing an expired login can take many seconds to fail, so show the trip form straight away.
  if (remembered()) await showSession({user: remembered(), live: false});
  await connect();
}
start().catch(report);
