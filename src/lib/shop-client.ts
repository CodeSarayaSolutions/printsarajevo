'use client'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

let client: SupabaseClient<any, "printsarajevo"> | undefined
export function shopClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key) return null
  client ??= createClient(url, key, {
    auth: { storageKey: 'printsarajevo-account' },
    db: { schema: 'printsarajevo' },
  })
  return client
}

export async function ownerSession() {
  const db = shopClient()
  if (!db) return null
  const { data, error } = await db.auth.getSession()
  if (error) throw new Error('Prijava nije dostupna. Pokušaj ponovo.')
  return data.session
}

export async function shopHeaders(): Promise<Record<string,string>> {
  const session = await ownerSession()
  return session ? { Authorization: 'Bearer ' + session.access_token } : {}
}

export const orderStatuses: Record<string, string> = {
  pending: 'Na čekanju', confirmed: 'Potvrđeno', processing: 'U obradi',
  printing: 'U izradi', quality_check: 'Kontrola', shipped: 'Poslano',
  delivered: 'Dostavljeno', cancelled: 'Otkazano', refunded: 'Refundirano',
}

export const money = (value: number) => new Intl.NumberFormat('bs-BA', { style: 'currency', currency: 'BAM' }).format(value)

export async function bookmarkDesign(code: string, title: string) {
  const session=await ownerSession()
  if(!session)return
  const url=new URL(location.href)
  url.searchParams.delete('cartId')
  url.searchParams.set('code',code)
  const {error}=await shopClient()!.from('saved_designs').upsert({
    user_id:session.user.id,href:url.pathname+url.search,title,updated_at:new Date().toISOString(),
  })
  if(error)throw new Error('Dizajn je sačuvan, ali povezivanje s računom nije uspjelo.')
}
