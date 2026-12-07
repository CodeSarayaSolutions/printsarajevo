'use client'
import { shopClient, ownerSession } from './shop-client'

export type CartInput = {
  editor: string
  title: string
  quantity: number
  unitPrice: number
  preview?: string
  editHref?: string
  design: unknown
}
export type CartItem = CartInput & { id: string, createdAt: number }

let connection: Promise<IDBDatabase> | undefined
function database() {
  if (!connection) connection = new Promise((resolve, reject) => {
    const open = indexedDB.open('printsarajevo-cart', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('items', {keyPath: 'id'})
    open.onsuccess = () => resolve(open.result)
    open.onerror = () => { connection = undefined; reject(open.error) }
  })
  return connection
}
async function transact<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database()
  return new Promise((resolve, reject) => {
    const tx = db.transaction('items', mode)
    const request = operation(tx.objectStore('items'))
    tx.oncomplete = () => {
      if (mode === 'readwrite') window.dispatchEvent(new Event('cartchange'))
      resolve(request.result)
    }
    tx.onabort = () => reject(tx.error ?? new Error('Korpa se nije mogla sačuvati.'))
    tx.onerror = () => reject(tx.error)
  })
}
// Merge guest rows by their existing UUID so a retried sign-in cannot duplicate a design.
let pendingMerge: Promise<void> = Promise.resolve()
async function cartOwner() {
  const session = await ownerSession()
  if (!session) return null
  const uid = session.user.id
  const db = shopClient()!
  const merge = pendingMerge.then(async () => {
    const local = await transact<CartItem[]>('readonly', store => store.getAll())
    for (const item of local) {
      const { error } = await db.from('cart_items').upsert({ user_id: uid, id: item.id, item },
        { onConflict: 'user_id,id', ignoreDuplicates: true })
      if (error) throw new Error('Korpa nije sinhronizovana. Pokušaj ponovo.')
      await transact('readwrite', store => store.delete(item.id))
    }
  })
  pendingMerge = merge.catch(() => {})
  await merge
  return uid
}
async function writeItem(row: CartItem, update: boolean) {
  const customization=(row.design as {customization?:{productType?:string}} | null)?.customization
  const slug=row.editor==='majice'?'majice/shirt':row.editor==='print'?'print/'+customization?.productType:null
  const client=shopClient()
  if(slug && client){
    const {data}=await client.from('standard_products').select('price').eq('slug',slug).maybeSingle()
    if(data)row={...row,unitPrice:Number(data.price)}
  }
  const owner = await cartOwner()
  if (!owner) {
    await transact('readwrite', store => update ? store.put(row) : store.add(row))
  } else {
    const table = shopClient()!.from('cart_items')
    const { error } = update
      ? await table.update({item: row}).eq('user_id',owner).eq('id',row.id).select('id').single()
      : await table.insert({user_id:owner,id:row.id,item:row})
    if (error) throw new Error('Artikal nije sačuvan u korpi.')
    window.dispatchEvent(new Event('cartchange'))
  }
}
export async function addCartItem(item: CartInput) {
  const id = crypto.randomUUID()
  await writeItem({...item,id,createdAt:Date.now()},false)
  return id
}
export async function updateCartItem(id: string, item: CartInput) {
  const existing = await getCartItem(id)
  if (!existing) throw new Error('Artikal više nije u korpi.')
  await writeItem({...item,id,createdAt:existing.createdAt},true)
}
export async function getCartItem(id: string): Promise<CartItem | undefined> {
  const owner = await cartOwner()
  if (!owner) return transact('readonly', store => store.get(id))
  const {data,error} = await shopClient()!.from('cart_items').select('item').eq('user_id',owner).eq('id',id).maybeSingle()
  if (error) throw new Error('Korpa nije dostupna.')
  return data?.item
}
export async function listCartItems(): Promise<CartItem[]> {
  const owner = await cartOwner()
  let rows: CartItem[]
  if (owner) {
    const {data,error} = await shopClient()!.from('cart_items').select('item').eq('user_id',owner)
    if(error) throw new Error('Korpa nije dostupna.')
    rows = data.map(row=>row.item)
  } else rows=await transact('readonly',store=>store.getAll())
  return rows.sort((a,b)=>a.createdAt-b.createdAt)
}
export async function removeCartItem(id: string) {
  const owner = await cartOwner()
  if (!owner) return transact('readwrite',store=>store.delete(id))
  const {error}=await shopClient()!.from('cart_items').delete().eq('id',id).eq('user_id',owner)
  if(error) throw new Error('Artikal nije uklonjen.')
  window.dispatchEvent(new Event('cartchange'))
}
export async function countCartItems() {
  const owner=await cartOwner()
  if(!owner) return transact('readonly',store=>store.count())
  const {count,error}=await shopClient()!.from('cart_items').select('id',{head:true,count:'exact'}).eq('user_id',owner)
  if(error) throw new Error('Korpa nije dostupna.')
  return count ?? 0
}
