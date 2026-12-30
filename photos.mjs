// Trip photos: made small on the phone, kept there until sent, then stored privately online.
export const MOST = 3;
const LONG_SIDE = 1600, BUCKET = 'trip-photos';

export function smaller(width, height, longest = LONG_SIDE) {
  const scale = Math.min(1, longest / Math.max(width, height));
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
}
export const photoPath = photo => `${photo.user_id}/${photo.trip}_${photo.id}.jpg`;
export function readName(name) { const match = /^([0-9a-f-]{36})_([0-9a-f-]{36})\.jpg$/.exec(name); return match && {trip: match[1], id: match[2]}; }

// Drawing the photo again also leaves out hidden details, such as where it was taken.
export async function shrink(file) {
  const url = URL.createObjectURL(file), image = new Image();
  try {
    image.src = url;
    try { await image.decode(); } catch { throw new Error('That photo could not be opened. Try a JPEG or a screenshot of it.'); }
    const canvas = document.createElement('canvas'); [canvas.width, canvas.height] = smaller(image.naturalWidth, image.naturalHeight);
    const pen = canvas.getContext('2d'); pen.fillStyle = '#fff'; pen.fillRect(0, 0, canvas.width, canvas.height); pen.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.8, 0.65, 0.5, 0.35]) {
      const blob = await new Promise(done => canvas.toBlob(done, 'image/jpeg', quality));
      if (blob && blob.size < 900000) return await blob.arrayBuffer();
    }
    throw new Error('That photo is too big to save.');
  } finally { URL.revokeObjectURL(url); }
}

// The online copies. Listing the owner's folder is enough to know which photo belongs to which trip.
export function onlinePhotos(client) {
  const files = client.storage.from(BUCKET), check = ({data, error}) => { if (error) throw error; return data; };
  return {
    async list(owner) {
      const all = [];
      for (;;) {
        const page = check(await files.list(owner, {limit: 1000, offset: all.length, sortBy: {column: 'created_at', order: 'asc'}}));
        all.push(...page); if (page.length < 1000) return all.map(file => readName(file.name)).filter(Boolean).map(photo => ({...photo, user_id: owner}));
      }
    },
    async send(photo) {
      const {error} = await files.upload(photoPath(photo), new Blob([photo.bytes], {type: 'image/jpeg'}), {contentType: 'image/jpeg'});
      // An earlier attempt may have arrived without this phone hearing back.
      if (error && String(error.statusCode) !== '409') throw error;
    },
    async fetch(photo) { return check(await files.download(photoPath(photo))).arrayBuffer(); },
    async remove(photos) { if (photos.length) check(await files.remove(photos.map(photoPath))); },
  };
}

// Photos on this phone and online, joined into one list per trip. A photo waiting to be sent is always kept.
export function joinPhotos(kept, online) {
  const byTrip = new Map(), add = photo => { const list = byTrip.get(photo.trip) || []; if (!list.some(p => p.id === photo.id)) list.push(photo); byTrip.set(photo.trip, list); };
  const local = new Map(kept.map(photo => [photo.id, photo]));
  for (const photo of online || []) add(local.get(photo.id) || photo);
  for (const photo of kept) if (!photo.sent || !online) add(photo);
  return byTrip;
}
