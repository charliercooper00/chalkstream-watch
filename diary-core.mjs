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
    const request = indexedDB.open("chalkstream-private-outbox", 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore("trips", {keyPath: "id"});
      store.createIndex("user_id", "user_id");
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      function transact(mode, operation) {
        return new Promise((done, fail) => {
          const tx = db.transaction("trips", mode);
          const req = operation(tx.objectStore("trips"));
          let result;
          req.onsuccess = () => { result = req.result; };
          tx.oncomplete = () => done(result);
          tx.onerror = () => fail(tx.error);
          tx.onabort = () => fail(tx.error || new Error("Storage transaction aborted"));
        });
      }
      resolve({
        add: trip => transact("readwrite", s => s.add(trip)),
        forUser: id => transact("readonly", s => s.index("user_id").getAll(id)),
        remove: id => transact("readwrite", s => s.delete(id)),
      });
    };
  });
}
