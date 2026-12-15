const NAME = 'jopa-output-collection-v1';
const STORE = 'outputs';
let connection;
function openCollection() {
  if (!connection) connection = new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, {keyPath: 'id'});
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); connection = undefined; };
      resolve(db);
    };
    request.onerror = () => { connection = undefined; reject(request.error); };
    request.onblocked = () => { connection = undefined; reject(new Error('Close another Jopa tab and retry.')); };
  });
  return connection;
}

async function run(mode, command) {
  const db = await openCollection();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const request = command(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error || request.error || new Error('Could not update your collection.'));
    tx.onerror = () => reject(tx.error || request.error);
  });
}

const FORMATS = {
  image: {'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif'},
  video: {'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'video/x-m4v': 'm4v', 'video/x-matroska': 'mkv', 'image/gif': 'gif', 'image/webp': 'webp'},
};
export async function saveToCollection({blob, title, kind, filename, source}) {
  const formats = Object.hasOwn(FORMATS, kind) ? FORMATS[kind] : null;
  const inputName = String(filename || '');
  const suffix = inputName.split('.').pop().toLowerCase();
  const type = (blob?.type || '').split(';')[0].toLowerCase();
  if (!(blob instanceof Blob) || !blob.size || !formats) throw new Error('No image or video to save.');
  const extension = Object.hasOwn(formats, type) ? formats[type] : (!type || type === 'application/octet-stream') && Object.values(formats).includes(suffix) ? suffix : '';
  if (!extension) throw new Error('Unsupported file type for Collection.');
  const name = inputName.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/\.[^.]*$/, '').slice(0, 100) || kind;
  const id = (globalThis.crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join(''));
  await run('readwrite', store => store.add({
    id, blob, title: String(title || kind).slice(0, 150), kind, filename: name + '.' + extension,
    source: String(source || '').slice(0, 80), createdAt: Date.now(), animatedImage: ['gif','webp'].includes(extension),
  }));
  return id;
}
export async function listCollection() {
  return (await run('readonly', store => store.getAll())).sort((a,b) => b.createdAt - a.createdAt);
}
export function removeFromCollection(id) { return run('readwrite', store => store.delete(id)); }
