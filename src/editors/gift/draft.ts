import { bookmarkDesign } from '@/lib/shop-client'
import { storeArtwork } from '@/lib/artwork'

export const cloudDrafts = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL)
export const readImage = (file: File) => storeArtwork(file, file.name)
const draftApi = (product: string, code: string) => '/api/gift/drafts?' + new URLSearchParams({ product, code })
function openDrafts(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('printsarajevo-gift-drafts', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('drafts')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export function draftLink(code: string) {
  const url = new URL(window.location.href)
  url.searchParams.delete('cartId')
  url.searchParams.set('code', code)
  return url.href
}

export async function saveDraft<T>(product: string, design: T, current: string | null) {
  const code = current || crypto.randomUUID()
  if (cloudDrafts) {
    const response = await fetch(draftApi(product, code), {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(design),
    })
    if (!response.ok) throw Error('Dizajn se nije mogao sačuvati.')
  } else {
    const db = await openDrafts()
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('drafts', 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onabort = () => reject(tx.error)
        tx.objectStore('drafts').put(design, product + '/' + code)
      })
    } finally { db.close() }
  }
  if (!new URLSearchParams(window.location.search).has('cartId')) {
    window.history.replaceState(window.history.state, '', draftLink(code))
  }
  await bookmarkDesign(code, document.querySelector('main h1, h1')?.textContent || product)
  return code
}

export async function readDraft<T>(product: string, code: string): Promise<T | undefined> {
  if (cloudDrafts) {
    const response = await fetch(draftApi(product, code), { cache: 'no-store' })
    if (response.ok) return response.json()
    if (response.status !== 404) throw Error('Dizajn se nije mogao otvoriti.')
  }
  const db = await openDrafts()
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const req = db.transaction('drafts').objectStore('drafts').get(product + '/' + code)
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  } finally { db.close() }
}

