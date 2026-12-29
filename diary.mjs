import { config } from './config.js';
import { openQueue, syncPending } from './diary-core.mjs';

const $ = id => document.getElementById(id);
const status = text => { $('private-status').textContent = text; };
const formData = form => Object.fromEntries(new FormData(form).entries());
let client, queue, user = null, syncing = false, stationNames = new Map();
let tripRefresh = 0;

function check(result) { if (result.error) throw result.error; return result.data; }
function report(error) { status('Could not complete that action. ' + (error.message || 'Please try again.')); }
function row(text, buttonText, action) {
  const li = document.createElement('li'); li.textContent = text;
  if (action) { const button = document.createElement('button'); button.type = 'button'; button.textContent = buttonText; button.addEventListener('click', () => action().catch(report)); li.append(button); }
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
  const describe = trip => `${trip.fishing_date} · ${trip.river} · ${trip.location || 'Location not specified'} · ${trip.catch_count} caught${trip.species ? ' · ' + trip.species : ''}${trip.method ? ' · ' + trip.method : ''}${trip.notes ? ' · ' + trip.notes : ''}`;
  const list = $('trip-list'); list.replaceChildren(...pending.map(trip => row(describe(trip) + ' (waiting to sync)')));
  if (!navigator.onLine) return;
  const data = check(await client.from('fishing_trips').select('id,fishing_date,river,location,species,catch_count,method,notes').order('fishing_date', {ascending:false}));
  if (!user || user.id !== owner || refresh !== tripRefresh) return;
  list.replaceChildren(...pending.map(trip => row(describe(trip) + ' (waiting to sync)')), ...data.filter(trip => !pending.some(p => p.id === trip.id)).map(trip => row(describe(trip))));
}
async function sync() {
  if (!user || syncing || !navigator.onLine) return;
  syncing = true; const owner = user.id;
  try {
    await syncPending(queue, owner, async trip => {
      if (!user || user.id !== owner) throw new Error('Account changed; sync stopped.');
      check(await client.from('fishing_trips').upsert(trip, {onConflict:'id', ignoreDuplicates:true}));
    });
    if (user && user.id === owner) await refreshTrips();
  } finally { syncing = false; }
}
async function refreshFavourites() {
  if (!user || !navigator.onLine) return;
  const owner = user.id;
  const data = check(await client.from('favourites').select('station_key').order('created_at'));
  if (!user || user.id !== owner) return;
  const list = $('favourite-list'); list.replaceChildren();
  for (const fav of data) list.append(row(stationNames.get(fav.station_key) || fav.station_key, 'Remove', async () => {
    check(await client.from('favourites').delete().eq('user_id', user.id).eq('station_key', fav.station_key)); await refreshFavourites();
  }));
}
async function showSession(session) {
  user = session?.user || null;
  $('sign-in').hidden = !!user; $('signed-in').hidden = !user;
  $('trip-list').replaceChildren(); $('favourite-list').replaceChildren();
  if (!user) { status('Sign in with your invitation.'); return; }
  $('account-name').textContent = user.email || 'Signed in';
  status('Signed in. Your diary and favourites are private to your account.');
  await refreshQueue();
  if (navigator.onLine) { await sync(); await refreshFavourites(); }
  await refreshTrips();
}

async function start() {
  if (!config.supabaseUrl || !config.publishableKey) { status('Accounts, diary and favourites are being prepared and are not available yet.'); return; }
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(config.supabaseUrl) || config.publishableKey.startsWith('sb_secret_')) throw new Error('Invalid public account configuration.');
  const { createClient } = await import('./vendor/supabase-js-2.57.4.mjs');
  client = createClient(config.supabaseUrl, config.publishableKey);
  queue = await openQueue();
  $('account-area').hidden = false;
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./service-worker.js').catch(() => status('Offline app setup failed; keep this page open when offline.'));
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
    check(await client.auth.signOut({scope:'local'}));
    for (const trip of pending) await queue.remove(trip.id);
    await showSession(null);
  } catch(e) { report(e); } });
  $('profile-form').addEventListener('submit', async event => { event.preventDefault(); try { check(await client.from('profiles').upsert({id:user.id, display_name:formData(event.currentTarget).display_name})); status('Display name saved.'); } catch(e) { report(e); } });
  $('password-form').addEventListener('submit', async event => { event.preventDefault(); const form = event.currentTarget, button = form.querySelector('button'); button.disabled = true; $('password-status').textContent = 'Saving password…'; try { check(await client.auth.updateUser({password:formData(form).password})); form.reset(); $('password-status').textContent = 'Password saved successfully.'; } catch(e) { $('password-status').textContent = 'Password was not saved: ' + (e.message || 'Please try again.'); } finally { button.disabled = false; } });
  $('favourite-form').addEventListener('submit', async event => { event.preventDefault(); try { check(await client.from('favourites').upsert({user_id:user.id, station_key:formData(event.currentTarget).station}, {onConflict:'user_id,station_key', ignoreDuplicates:true})); await refreshFavourites(); } catch(e) { report(e); } });
  $('trip-form').addEventListener('submit', async event => { event.preventDefault(); try {
    if (!user) throw new Error('Sign in first.');
    const form=event.currentTarget; const f=formData(form); const trip={id:crypto.randomUUID(),user_id:user.id, fishing_date:f.fishing_date, river:f.river, location:f.location, species:f.species, catch_count:Number(f.catch_count), method:f.method, notes:f.notes};
    await queue.add(trip); form.reset(); await refreshQueue();
    try { await refreshTrips(); } catch { status('Trip saved on this device; online diary is unavailable.'); }
    if (navigator.onLine) sync().catch(() => status('Trip saved on this device; sync will retry when available.'));
  } catch(e) { report(e); } });
  $('sync-trips').addEventListener('click', () => sync().catch(report));
  window.addEventListener('online', () => sync().then(refreshFavourites).catch(report));
  client.auth.onAuthStateChange((_event, session) => { setTimeout(() => showSession(session).catch(report), 0); });
  const {data,error} = await client.auth.getSession(); if (error) throw error;
  await showSession(data.session);
}
start().catch(report);
