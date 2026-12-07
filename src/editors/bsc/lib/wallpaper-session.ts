const TAB_KEY = 'printsarajevo-wallpaper-draft-id'
let connection: Promise<IDBDatabase> | undefined

function database() {
  if (!connection) connection = new Promise((resolve, reject) => {
    const request = indexedDB.open('printsarajevo-wallpaper', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('drafts')
    request.onerror = () => { connection = undefined; reject(request.error) }
    request.onsuccess = () => resolve(request.result)
  })
  return connection
}

export async function clearWallpaperSession(): Promise<void> {
  const id = sessionStorage.getItem(TAB_KEY)
  sessionStorage.removeItem(TAB_KEY)
  if (!id) return
  const db = await database()
  db.transaction('drafts','readwrite').objectStore('drafts').delete(id)
}

export async function readWallpaperSessionRaw(): Promise<string | null> {
  const id = sessionStorage.getItem(TAB_KEY)
  if (!id) return null
  const db = await database()
  return new Promise((resolve,reject) => {
    const request = db.transaction('drafts').objectStore('drafts').get(id)
    request.onsuccess = () => resolve(request.result ?? null)
    request.onerror = () => reject(request.error)
  })
}

export async function writeWallpaperSessionRaw(json: string): Promise<void> {
  let id = sessionStorage.getItem(TAB_KEY)
  if (!id) { id = crypto.randomUUID(); sessionStorage.setItem(TAB_KEY,id) }
  const db = await database()
  return new Promise((resolve,reject) => {
    const tx = db.transaction('drafts','readwrite')
    tx.objectStore('drafts').put(json,id)
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
    tx.onerror = () => reject(tx.error)
  })
}
