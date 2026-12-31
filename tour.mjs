// A short tour of the buttons: once on the first visit to each tab, and again from Help.
const TOURS = {
  rivers: [
    ['#refresh', 'Refresh', 'Get the newest readings. They are collected about once an hour.'],
    ['#filters', 'Pick a river', 'Show one river on its own. The app remembers your choice.'],
    ['.rain', 'Rain on the way', 'The next five days, in millimetres, and whether the river is likely to rise.'],
    ['.sewage', 'Sewage', 'See if a storm overflow is discharging into the river, or has in the last two days. Tap it for where and when.'],
    ['.gauge summary', 'How the river is doing', 'See if it is rising, steady or falling, and if it is low, normal or high. Tap a gauge for a bigger chart.'],
    ['#view-rivers .segments', 'Look further back', 'Change every chart to 24 hours, 7 days or 28 days.'],
    ['.tabs a[href="#diary"]', 'Your fishing diary', 'Log your trips here. Only you can see them.'],
    ['#view-rivers .help', 'Need a hand?', 'Tap Help to see this again.'],
  ],
  diary: [
    ['#new-trip', 'Log a trip', 'It works with no signal, and you can pin where you fished. Your trip is sent when you are back online.'],
    ['#trip-list .trip, #no-trips', 'Your trips', 'They appear here. Weather and river levels are added for you. Tap Edit to change a trip or add photos, or Share to make a picture of it.'],
    ['#signed-in .segments', 'Look back', 'See your year, and what the river and weather were like on your best days.'],
    ['#export-panel', 'Keep a copy', 'Save your diary as a spreadsheet now and then.'],
    ['#account-panel', 'Your account', 'Change your password or sign out here.'],
  ],
  signIn: [['#sign-in', 'Sign in', 'Use the email and password you were given. You need signal the first time.']],
};
const SEEN = 'chalkstream-tours', $ = id => document.getElementById(id);
const tour = $('tour'), help = $('help'), spot = tour.querySelector('.tour-spot'), bubble = tour.querySelector('.tour-bubble');
let steps = [], at = 0;

const visible = selector => [...document.querySelectorAll(selector)].find(node => node.getClientRects().length);
function seen() { try { return JSON.parse(localStorage.getItem(SEEN)) || []; } catch { return null; } }
function markSeen(name) { try { localStorage.setItem(SEEN, JSON.stringify([...new Set([...(seen() || []), name])])); } catch { /* It may be offered again. */ } }
function currentTour() { return $('view-diary').hidden ? 'rivers' : $('signed-in').hidden ? 'signIn' : 'diary'; }

function place() {
  const target = tour.open && visible(steps[at][0]); if (!target) return;
  const box = target.getBoundingClientRect(), gap = 6, wide = document.documentElement.clientWidth, tall = innerHeight;
  const left = Math.max(4, box.left - gap), top = Math.max(4, box.top - gap), right = Math.min(wide - 4, box.right + gap), bottom = Math.min(tall - 4, box.bottom + gap);
  Object.assign(spot.style, {left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px`});
  const {offsetWidth: w, offsetHeight: h} = bubble, middle = (left + right) / 2, below = tall - bottom > h + 24;
  const x = Math.min(Math.max(12, middle - w / 2), wide - w - 12), y = below ? bottom + 14 : Math.max(12, top - h - 14);
  Object.assign(bubble.style, {left: `${x}px`, top: `${y}px`});
  bubble.classList.toggle('below', below); bubble.style.setProperty('--point', `${Math.min(Math.max(24, middle - x), w - 24)}px`);
}
function show() {
  const [selector, title, text] = steps[at], last = at === steps.length - 1;
  $('tour-title').textContent = title; $('tour-text').textContent = text;
  $('tour-count').textContent = steps.length > 1 ? `${at + 1} of ${steps.length}` : '';
  $('tour-next').textContent = last ? 'Got it' : 'Next'; $('tour-skip').hidden = last;
  visible(selector)?.scrollIntoView({block: 'center'}); place();
  // On a small screen, move the page up to make room for the words.
  const top = spot.getBoundingClientRect().top; if (!bubble.classList.contains('below') && top < bubble.offsetHeight + 26) { scrollBy(0, top - 12); place(); } $('tour-next').focus({preventScroll: true});
}
function next() {
  // Something on the page may have gone since the tour began, for example after signing out.
  do at++; while (at < steps.length && !visible(steps[at][0]));
  if (at < steps.length) show(); else tour.close();
}
function begin(name) {
  steps = TOURS[name].filter(([selector]) => visible(selector)); if (!steps.length || tour.open) return;
  markSeen(name); at = 0; tour.showModal(); show();
}
function offer() {
  const name = currentTour(), done = seen();
  if (!done || done.includes(name) || name === 'signIn' || document.querySelector('dialog[open]') || !$('trip-panel').hidden) return;
  if (name === 'rivers' && !visible('.gauge')) return;
  begin(name);
}

$('tour-next').addEventListener('click', next); spot.addEventListener('click', next);
$('tour-skip').addEventListener('click', () => tour.close());
tour.addEventListener('close', () => scrollTo(0, 0));
addEventListener('resize', place); addEventListener('scroll', place, {passive: true});
for (const button of document.querySelectorAll('.help')) button.addEventListener('click', () => help.showModal());
$('help-close').addEventListener('click', () => help.close());
$('help-tour').addEventListener('click', () => { help.close(); if (!$('trip-panel').hidden) $('cancel-edit').click(); begin(currentTour()); });
addEventListener('hashchange', () => { tour.close(); help.close(); setTimeout(offer); });
// The readings and the login arrive after the page does.
new MutationObserver(() => setTimeout(offer)).observe($('results'), {childList: true});
new MutationObserver(() => setTimeout(offer)).observe($('signed-in'), {attributeFilter: ['hidden']});
offer();
