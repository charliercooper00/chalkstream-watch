// A pin for a trip, from the phone's location or a tap on a small map of the rivers. The position goes only into the trip.
import { drawMap, fromMap, mapView, SQUASH, toMap } from './trip-picture.mjs';
import { SHAPES, STEP } from './river-shapes.mjs';

const METRES = STEP * 111320, CLOSE = 3000; // Metres in one step of the map, and the furthest a pin can be from its river.
// How far a point is from each river, nearest first.
export function riversNear(latitude, longitude) {
  const [x, y] = toMap(latitude, longitude);
  return Object.entries(SHAPES).filter(([name]) => name !== 'streams').map(([river, lines]) => {
    let best = Infinity;
    for (const line of lines) for (let i = 0; i + 3 < line.length; i += 2) {
      const ax = line[i] * SQUASH, ay = line[i + 1], dx = line[i + 2] * SQUASH - ax, dy = line[i + 3] - ay, along = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      best = Math.min(best, Math.hypot(x - ax - along * dx, y - ay - along * dy));
    }
    return {river, metres: Math.round(best * METRES)};
  }).sort((a, b) => a.metres - b.metres);
}
export const nearRiver = (pin, river) => riversNear(...pin).find(item => item.river === river).metres <= CLOSE;
export function metresApart(a, b) { const [ax, ay] = toMap(...a), [bx, by] = toMap(...b); return Math.hypot(ax - bx, ay - by) * METRES; }
// A saved place close enough to a pin to be the same spot.
export function placeAt(pin, places = {}) {
  const near = Object.entries(places).map(([name, at]) => [name, metresApart(pin, at)]).filter(([, metres]) => metres <= 250).sort((a, b) => a[1] - b[1]);
  return near[0]?.[0] || '';
}

export function whereAmI() {
  return new Promise((done, fail) => {
    if (!navigator.geolocation) { fail(new Error('This phone cannot share its location here. Tap the map instead.')); return; }
    navigator.geolocation.getCurrentPosition(({coords}) => done({pin: [coords.latitude, coords.longitude], within: Math.round(coords.accuracy)}),
      ({code}) => fail(new Error(code === 1 ? 'Location is switched off for this app. Allow it in your phone settings, or tap the map instead.' : 'Your location could not be found. Try again in the open, or tap the map instead.')),
      {enableHighAccuracy: true, timeout: 20000, maximumAge: 30000});
  });
}

// The map in the form. Tap to place the pin, drag to move the map, and use the buttons to zoom.
export function pinMap(canvas, changed) {
  let river = '', pin = null, view = null, start = null;
  const draw = () => { if (!view || !canvas.clientWidth) return; const size = Math.round(canvas.clientWidth * Math.min(devicePixelRatio || 1, 3)); canvas.width = canvas.height = size; drawMap(canvas.getContext('2d'), 0, 0, size, river, view, pin); };
  const at = event => { const box = canvas.getBoundingClientRect(); return [view.x + (event.clientX - box.left) / box.width * view.size, view.y + (event.clientY - box.top) / box.height * view.size]; };
  const around = (x, y, size) => { view = {x: x - size / 2, y: y - size / 2, size}; };
  canvas.addEventListener('pointerdown', event => { start = {x: event.clientX, y: event.clientY, view: {...view}, moved: false}; canvas.setPointerCapture(event.pointerId); });
  canvas.addEventListener('pointermove', event => {
    if (!start) return; const dx = event.clientX - start.x, dy = event.clientY - start.y; start.moved ||= Math.hypot(dx, dy) > 8;
    if (start.moved) { const scale = start.view.size / canvas.clientWidth; view = {...start.view, x: start.view.x - dx * scale, y: start.view.y - dy * scale}; draw(); }
  });
  canvas.addEventListener('pointerup', event => { if (start && !start.moved) changed(fromMap(...at(event)).map(value => Number(value.toFixed(5)))); start = null; });
  canvas.addEventListener('pointercancel', () => { start = null; });
  new ResizeObserver(draw).observe(canvas);
  return {
    show(nextRiver, nextPin, move) {
      if (nextRiver !== river || !view || move) { view = mapView(nextRiver); if (nextPin) around(...toMap(...nextPin), 160); }
      river = nextRiver; pin = nextPin; draw();
    },
    zoom(by) { const size = Math.max(40, Math.min(3600, view.size * by)), middle = pin && by < 1 ? toMap(...pin) : [view.x + view.size / 2, view.y + view.size / 2]; around(...middle, size); draw(); },
  };
}
