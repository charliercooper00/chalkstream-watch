import { config } from './config.js';
import { editableFields, openQueue, readAll, sendTrip, sessionState, syncPending, tripFromForm, tripsToCsv } from './diary-core.mjs';

const $ = id => document.getElementById(id);
const status = text => { $('private-status').textContent = text; };
const formData = form => Object.fromEntries(new FormData(form).entries());
let client, queue, user = null, live = false, syncing = false, connecting = null, stationNames = new Map();
let tripRefresh = 0;
let editing = null; // The trip being corrected in the form, or null when adding a new one.
// Who was last signed in here, so trips can be logged while an expired login cannot be renewed.
const OWNER_KEY = 'chalkstream-diary-owner';
const AUTH_KEY = 'chalkstream-auth';
function remembered() { try { const saved = JSON.parse(localStorage.getItem(OWNER_KEY)); return saved?.id ? saved : null; } catch { return null; } }
function remember(owner) { try { owner ? localStorage.setItem(OWNER_KEY, JSON.stringify({id: owner.id, email: owner.email})) : localStorage.removeItem(OWNER_KEY); } catch { /* Offline sign-in memory is optional. */ } }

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
  $('queue-status').textContent = pending.length ? `${pending.length} trip(s) waiting to sync on this device.` : 'No trips waiting to sync.';
  return pending;
}
async function refreshTrips() {
  if (!user) return;
  const owner = user.id, refresh = ++tripRefresh;
  const pending = await refreshQueue();
  if (!user || user.id !== owner || refresh !== tripRefresh) return;
  const clock = value => value ? value.slice(0, 5) : '?';
  const times = trip => trip.start_time || trip.end_time ? ` · ${clock(trip.start_time)}–${clock(trip.end_time)}` : '';
  const describe = trip => `${trip.fishing_date}${times(trip)} · ${trip.river} · ${trip.location || 'Location not specified'} · ${trip.catch_count} caught${trip.species ? ' · ' + trip.species : ''}${trip.method ? ' · ' + trip.method : ''}${trip.notes ? ' · ' + trip.notes : ''}`;
  const waiting = () => pending.map(trip => row(describe(trip) + ' (waiting to sync)', ['Edit', async () => startEdit(trip, true)], ['Delete', () => deleteTrip(trip, true)]));
  const list = $('trip-list'); list.replaceChildren(...waiting());
  if (!live) return;
  const data = await readTrips();
  if (!user || user.id !== owner || refresh !== tripRefresh) return;
  list.replaceChildren(...waiting(), ...data.filter(trip => !pending.some(p => p.id === trip.id)).map(trip => row(describe(trip), ['Edit', async () => startEdit(trip, false)], ['Delete', () => deleteTrip(trip, false)])));
}
function readTrips() {
  return readAll(async (from, to) => check(await client.from('fishing_trips').select('id,fishing_date,start_time,end_time,river,location,species,catch_count,method,notes').order('fishing_date', {ascending:false}).order('id').range(from, to)));
}
function startEdit(trip, waiting) {
  if (!waiting && !live) throw new Error('Editing a synced trip needs a connection.');
  editing = {id: trip.id, waiting};
  const form = $('trip-form');
  for (const [name, value] of Object.entries(editableFields(trip))) form.elements[name].value = name.endsWith('_time') ? (value || '').slice(0, 5) : value ?? '';
  showEditing(); form.scrollIntoView({block: 'start'}); form.elements.fishing_date.focus({preventScroll: true});
}
function stopEdit() { editing = null; $('trip-form').reset(); showEditing(); }
function showEditing() {
  $('trip-heading').textContent = editing ? 'Edit a fishing trip' : 'Log a fishing trip';
  $('save-trip').textContent = editing ? 'Save changes' : 'Save trip';
  $('cancel-edit').hidden = !editing;
}
async function updateTrip(id, fields) {
  const changed = check(await client.from('fishing_trips').update(fields).eq('id', id).select('id'));
  if (!changed.length) throw new Error('That trip no longer exists in your diary.');
}
async function saveEdit(trip) {
  if (syncing) throw new Error('Trips are syncing. Try again in a moment.');
  const stillWaiting = (await queue.forUser(user.id)).some(item => item.id === trip.id);
  if (stillWaiting) await queue.replace({...trip, edited: true});
  else if (live) await updateTrip(trip.id, editableFields(trip));
  else throw new Error('Editing a synced trip needs a connection. Your changes are still in the form.');
}
async function deleteTrip(trip, waiting) {
  if (syncing) throw new Error('Trips are syncing. Try again in a moment.');
  if (!waiting && !live) throw new Error('Deleting a synced trip needs a connection.');
  if (!confirm(`Delete the trip on ${trip.fishing_date} (${trip.river})? This cannot be undone.`)) return;
  if (waiting) await queue.remove(trip.id);
  // A trip may have reached the diary even if it still looked unsent here, so remove both when possible.
  if (live) check(await client.from('fishing_trips').delete().eq('id', trip.id));
  if (editing?.id === trip.id) stopEdit();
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
    content = JSON.stringify({exported_at: new Date().toISOString(), display_name: profile?.display_name || '', trips: trips.map(({user_id, edited, ...trip}) => trip), favourites}, null, 2);
    type = 'application/json';
  }
  if (!user || user.id !== owner) throw new Error('Account changed; export stopped.');
  const file = new File([content], `fishing-diary-${new Date().toISOString().slice(0, 10)}.${format}`, {type});
  // Home screen apps have no downloads list, so offer the share sheet (Save to Files, email) there.
  if (matchMedia('(display-mode: standalone)').matches && navigator.canShare?.({files: [file]})) {
    try { await navigator.share({files: [file]}); return; } catch (error) { if (error.name === 'AbortError') return; }
  }
  const link = document.createElement('a'); link.href = URL.createObjectURL(file); link.download = file.name;
  link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  status(`Exported ${trips.length} trip(s).`);
}
async function sync() {
  if (!user || syncing || !live) return;
  syncing = true; const owner = user.id;
  try {
    const sent = await syncPending(queue, owner, async trip => {
      if (!user || user.id !== owner) throw new Error('Account changed; sync stopped.');
      await sendTrip(trip, async record => check(await client.from('fishing_trips').upsert(record, {onConflict:'id', ignoreDuplicates:true})), updateTrip);
    });
    if (user && user.id === owner) { if (sent) status(`${sent} trip(s) synced to your diary.`); await refreshTrips(); }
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
async function showSession(next) {
  user = next.user; live = next.live;
  if (live) remember(user);
  if (!user && editing) stopEdit();
  $('sign-in').hidden = !!user; $('signed-in').hidden = !user;
  $('trip-list').replaceChildren(); $('favourite-list').replaceChildren();
  if (!user) { status('Sign in with your invitation.'); return; }
  $('account-name').textContent = user.email || 'Signed in';
  status(live ? 'Signed in. Your diary and favourites are private to your account.' : 'No connection. New trips are saved on this device and will sync when you are back online.');
  await refreshQueue();
  if (live) { await sync(); await refreshFavourites(); }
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
  queue = await openQueue();
  $('account-area').hidden = false;
  try {
    const snapshot = await (await fetch('data/snapshot.json')).json();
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
    if (!user) return; const pending = await queue.forUser(user.id);
    if (pending.length && !confirm(`Signing out removes ${pending.length} unsynced trip(s) from this device. Continue?`)) return;
    if (!live) {
      // The server cannot be told without signal, but this device must still forget the login.
      // Reloading also stops any login renewal that is still being retried.
      for (const trip of pending) await queue.remove(trip.id);
      localStorage.removeItem(AUTH_KEY); remember(null); location.reload(); return;
    }
    check(await client.auth.signOut({scope:'local'}));
    remember(null);
    for (const trip of pending) await queue.remove(trip.id);
    await showSession({user: null, live: false});
  } catch(e) { report(e); } });
  $('profile-form').addEventListener('submit', async event => { event.preventDefault(); try { check(await client.from('profiles').upsert({id:user.id, display_name:formData(event.currentTarget).display_name})); status('Display name saved.'); } catch(e) { report(e); } });
  $('password-form').addEventListener('submit', async event => { event.preventDefault(); const form = event.currentTarget, button = form.querySelector('button'); button.disabled = true; $('password-status').textContent = 'Saving password…'; try { check(await client.auth.updateUser({password:formData(form).password})); form.reset(); $('password-status').textContent = 'Password saved successfully.'; } catch(e) { $('password-status').textContent = 'Password was not saved: ' + (e.message || 'Please try again.'); } finally { button.disabled = false; } });
  $('favourite-form').addEventListener('submit', async event => { event.preventDefault(); try { check(await client.from('favourites').upsert({user_id:user.id, station_key:formData(event.currentTarget).station}, {onConflict:'user_id,station_key', ignoreDuplicates:true})); await refreshFavourites(); } catch(e) { report(e); } });
  $('trip-form').addEventListener('submit', async event => { event.preventDefault(); try {
    if (!user) throw new Error('Sign in first.');
    const form=event.currentTarget; const f=formData(form); const trip = tripFromForm(f, editing?.id || crypto.randomUUID(), user.id);
    if (editing) { await saveEdit(trip); stopEdit(); status('Changes saved.'); }
    else { await queue.add(trip); form.reset(); }
    await refreshQueue();
    try { await refreshTrips(); } catch { status('Trip saved on this device; online diary is unavailable.'); }
    if (live) sync().catch(() => status('Trip saved on this device; sync will retry when available.'));
  } catch(e) { report(e); } });
  $('cancel-edit').addEventListener('click', stopEdit);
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
