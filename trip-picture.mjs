// Turns one trip into a picture to share. It is drawn on the phone and goes nowhere until he shares it.
import { NORTH, SHAPES, STEP, WEST } from './river-shapes.mjs';
import { weatherText } from './conditions.mjs';

const INK = '#17110f', MINT = '#7df0a3', PURPLE = '#5b36c9', CARD = '#e6fbe9', SOFT = '#3f4f45', LINE = '#a9cfb3', BROWN = '#4b2c20', CREAM = '#f8ecd9';
const WIDTH = 1080, EDGE = 48, PAD = 52, INNER = WIDTH - 2 * (EDGE + PAD);
const KNIT = '"Chalkstream Knit", sans-serif', PLAIN = 'ui-rounded, "SF Pro Rounded", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const FISH = 'M3 0h4v1h1v1h1V1h1V0h1v5h-1V4H9V3H8v1H7v1H3V4H2V3H1V2h1V1h1z';
const TOWNS = [['Salisbury', 51.070, -1.795, 'Hampshire Avon', 'Nadder', 'Bourne', 'Ebble', 'Wylye'], ['Winchester', 51.061, -1.311, 'Itchen'], ['Stockbridge', 51.113, -1.491, 'Test'], ['Ringwood', 50.846, -1.789, 'Hampshire Avon'], ['Pewsey', 51.340, -1.763, 'Hampshire Avon'],
  ['Amesbury', 51.172, -1.780, 'Hampshire Avon'], ['Fordingbridge', 50.927, -1.791, 'Hampshire Avon'], ['Warminster', 51.205, -2.180, 'Wylye'], ['Tisbury', 51.064, -2.080, 'Nadder'], ['Romsey', 50.989, -1.499, 'Test'], ['Andover', 51.208, -1.480], ['Alresford', 51.090, -1.163, 'Itchen'], ['Eastleigh', 50.968, -1.351, 'Itchen']];
export const SQUASH = Math.cos(51.1 * Math.PI / 180); // A step east covers less ground than a step south.

export const toMap = (latitude, longitude) => [(longitude - WEST) / STEP * SQUASH, (NORTH - latitude) / STEP];
export const fromMap = (x, y) => [NORTH - y * STEP, WEST + x / SQUASH * STEP];
// The square of map that shows a whole river with a little room round it.
export function mapView(river) {
  const all = (SHAPES[river] || Object.values(SHAPES).flat()).flat(), xs = all.filter((_, i) => i % 2 === 0).map(x => x * SQUASH), ys = all.filter((_, i) => i % 2);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], size = Math.max(right - left, bottom - top) * 1.24;
  return {x: (left + right - size) / 2, y: (top + bottom - size) / 2, size};
}
export function drawMap(pen, left, top, size, river, view = mapView(river), pin = null) {
  const scale = size / view.size, place = (x, y) => [left + (x - view.x) * scale, top + (y - view.y) * scale];
  pen.save(); pen.beginPath(); pen.rect(left, top, size, size); pen.clip(); pen.lineJoin = pen.lineCap = 'round';
  const trace = (lines, colour, width) => { pen.strokeStyle = colour; pen.lineWidth = width; pen.beginPath(); for (const line of lines) for (let i = 0; i < line.length; i += 2) pen[i ? 'lineTo' : 'moveTo'](...place(line[i] * SQUASH, line[i + 1])); pen.stroke(); };
  for (const [name, lines] of Object.entries(SHAPES)) if (name !== river) trace(lines, LINE, size / (name === 'streams' ? 110 : 70));
  if (SHAPES[river]) { trace(SHAPES[river], INK, size / 24); trace(SHAPES[river], PURPLE, size / 44); }
  pen.font = `600 ${Math.round(size / 17)}px ${PLAIN}`; pen.textBaseline = 'middle'; pen.lineWidth = size / 50;
  const taken = []; // Names already written. His river's towns go first, and any that would overlap are left out.
  for (const [name, latitude, longitude] of [...TOWNS].sort((a, b) => b.includes(river) - a.includes(river))) {
    const [x, y] = place(...toMap(latitude, longitude)), half = size / 80, text = pen.measureText(name).width;
    if (x < left + 8 || x > left + size - 8 || y < top + 14 || y > top + size - 14) continue;
    const before = x + text + 4 * half > left + size; if (before && x - text - 4 * half < left) continue;
    const from = before ? x - text - 3 * half : x - half, box = [from, from + text + 4 * half, y - size / 30, y + size / 30];
    if (taken.some(([a, b, c, d]) => a < box[1] && b > box[0] && c < box[3] && d > box[2])) continue; taken.push(box);
    pen.fillStyle = INK; pen.fillRect(x - half, y - half, 2 * half, 2 * half);
    pen.textAlign = before ? 'right' : 'left'; pen.strokeStyle = CARD; const at = before ? x - 2.5 * half : x + 2.5 * half; pen.strokeText(name, at, y); pen.fillText(name, at, y);
  }
  if (pin) {
    const [x, y] = place(...toMap(...pin)), r = size / 26; pen.beginPath(); pen.arc(x, y - 2.1 * r, r, Math.PI * .85, Math.PI * 2.15); pen.lineTo(x, y); pen.closePath();
    pen.strokeStyle = INK; pen.lineWidth = r * .7; pen.stroke(); pen.fillStyle = '#ffd84d'; pen.fill(); pen.beginPath(); pen.arc(x, y - 2.1 * r, r * .38, 0, Math.PI * 2); pen.fillStyle = INK; pen.fill();
  }
  pen.restore();
}
export const pinOf = trip => Number.isFinite(trip.latitude) && Number.isFinite(trip.longitude) ? [trip.latitude, trip.longitude] : null;

// Split text into lines that fit, keeping his own line breaks and cutting very long words. Extra lines end in "…".
export function wrap(text, width, most, measure) {
  const lines = [];
  for (const part of text.trim().split(/\n+/)) {
    let line = '';
    for (let word of part.trim().split(/\s+/)) {
      if (line && measure(`${line} ${word}`) <= width) { line += ` ${word}`; continue; }
      if (line) lines.push(line);
      while (measure(word) > width) { let cut = word.length - 1; while (cut > 1 && measure(word.slice(0, cut)) > width) cut--; lines.push(word.slice(0, cut)); word = word.slice(cut); }
      line = word;
    }
    if (line) lines.push(line);
  }
  if (lines.length <= most) return lines;
  const kept = lines.slice(0, most); let last = kept[most - 1]; while (last && measure(last + '…') > width) last = last.slice(0, -1);
  kept[most - 1] = last.trimEnd() + '…'; return kept;
}
// What the picture says, given what he chose to show.
export function pictureText(trip, {place = true, notes = true} = {}) {
  return {
    day: new Date(trip.fishing_date + 'T12:00:00Z').toLocaleDateString('en-GB', {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'}),
    caught: String(trip.catch_count), species: trip.species || '', place: place && trip.location || '', method: trip.method || '',
    notes: notes && trip.notes || '', weather: weatherText(trip.conditions?.weather),
  };
}

// The part of a photo to use: all of it, unless it is so tall that the top and bottom must go.
export function photoCrop(width, height, across, tallest) {
  const high = Math.min(tallest, Math.round(across * height / width)), used = high / across * width;
  return {top: (height - used) / 2, used, high};
}

let logo = null;
async function getLogo() {
  if (!logo) { const image = new Image(); image.src = './icons/icon-192.png'; await image.decode(); logo = image; }
  return logo;
}
async function getPhoto(url) { const image = new Image(); image.src = url; try { await image.decode(); } catch { throw new Error('That photo could not be opened.'); } return image; }
// show.photo is the address of a photo already on the phone.
export async function tripPicture(trip, show = {}) {
  const [badge, photo] = await Promise.all([getLogo().catch(() => null), show.photo ? getPhoto(show.photo) : null, document.fonts.load(`80px ${KNIT}`, trip.river).catch(() => {})]);
  const say = pictureText(trip, show), canvas = document.createElement('canvas'), pen = canvas.getContext('2d'), left = EDGE + PAD, map = show.map !== false;
  const font = (size, weight = 400, family = PLAIN) => { pen.font = `${weight} ${size}px ${family}`; }, fit = (size, weight, width, most, text) => { font(size, weight); return text ? wrap(text, width, most, value => pen.measureText(value).width) : []; };
  const crop = photo && photoCrop(photo.naturalWidth, photo.naturalHeight, INNER, 1000), above = crop ? crop.high + 40 : 0;
  const mapSize = 460, beside = map ? INNER - mapSize - 36 : INNER;
  const facts = [say.species, say.place, say.method].flatMap((text, i) => fit(38, i ? 500 : 700, beside, 2, text).map(line => [line, i ? 500 : 700]));
  const notes = fit(38, 400, INNER, 9, say.notes), weather = fit(30, 500, INNER, 2, say.weather);
  const middle = Math.max(map ? mapSize : 0, 210 + facts.length * 50);
  const cardHeight = PAD + 96 + 58 + 30 + above + middle + (notes.length ? 44 + notes.length * 52 : 0) + (weather.length ? 44 + weather.length * 42 : 0) + PAD;
  canvas.width = WIDTH; canvas.height = EDGE + cardHeight + 150;

  pen.fillStyle = BROWN; pen.fillRect(0, 0, WIDTH, canvas.height); pen.strokeStyle = '#563526'; pen.lineWidth = 6;
  for (let y = -20; y < canvas.height; y += 24) { pen.beginPath(); for (let x = 0; x <= WIDTH + 14; x += 14) pen.lineTo(x, y + (x / 14 % 2 ? 14 : 0)); pen.stroke(); }
  // Stitched corners, like the cards in the app.
  const block = (colour, inset) => { pen.fillStyle = colour; for (const [x, y] of [[0, 24], [12, 12], [24, 0]]) pen.fillRect(EDGE + inset + x, EDGE + inset + y, WIDTH - 2 * (EDGE + inset + x), cardHeight - 2 * (inset + y)); };
  block(INK, 0); block(CARD, 12);
  const dots = y => { pen.fillStyle = LINE; for (let x = left; x < left + INNER - 6; x += 20) pen.fillRect(x, y, 10, 8); };

  pen.textBaseline = 'alphabetic'; pen.textAlign = 'left'; pen.fillStyle = INK; let size = 92; do font(size -= 4, 400, KNIT); while (pen.measureText(trip.river).width > INNER);
  let y = EDGE + PAD + 76; pen.fillText(trip.river, left, y);
  y += 62; font(36, 500); pen.fillStyle = SOFT; pen.fillText(say.day, left, y); y += 46;
  if (crop) { pen.fillRect(left, y, INNER, crop.high); pen.drawImage(photo, 0, crop.top, photo.naturalWidth, crop.used, left, y, INNER, crop.high); pen.strokeStyle = INK; pen.lineWidth = 10; pen.strokeRect(left + 5, y + 5, INNER - 10, crop.high - 10); y += above; }
  if (map) { drawMap(pen, left + INNER - mapSize, y, mapSize, trip.river, mapView(trip.river), show.place !== false ? pinOf(trip) : null); }
  font(190, 800); pen.fillStyle = PURPLE; pen.fillText(say.caught, left - 6, y + 148); const number = pen.measureText(say.caught).width;
  pen.save(); pen.translate(left + number + 16, y + 34); pen.scale(9, 9); pen.fillStyle = INK; pen.fill(new Path2D(FISH)); pen.restore();
  font(40, 700); pen.fillStyle = INK; pen.fillText('caught', left + number + 18, y + 140);
  facts.forEach(([line, weight], i) => { font(38, weight); pen.fillText(line, left, y + 222 + i * 50); });
  y += middle;
  if (notes.length) { dots(y + 16); font(38); pen.fillStyle = INK; notes.forEach((line, i) => pen.fillText(line, left, y + 76 + i * 52)); y += 44 + notes.length * 52; }
  if (weather.length) { dots(y + 16); font(30, 500); pen.fillStyle = SOFT; weather.forEach((line, i) => pen.fillText(line, left, y + 70 + i * 42)); }
  const foot = EDGE + cardHeight + 24; if (badge) { pen.imageSmoothingEnabled = false; pen.drawImage(badge, EDGE, foot, 96, 96); }
  pen.fillStyle = CREAM; font(34, 700); pen.fillText('Chalkstream Watch', EDGE + 118, foot + 46);
  font(24); const credit = [map && 'Rivers: Environment Agency, OGL v3', weather.length && 'Weather: Open-Meteo.com'].filter(Boolean).join('. '); pen.fillText(credit, EDGE + 118, foot + 82);
  return new Promise((done, fail) => canvas.toBlob(blob => blob ? done(blob) : fail(new Error('The picture could not be made.')), 'image/png'));
}
