import 'server-only'
import { createClient } from '@supabase/supabase-js'

export function createSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Supabase nije konfigurisan.')
  return createClient(url, key, {
    db: { schema: 'printsarajevo' },
    auth: { persistSession: false, autoRefreshToken: false },
  })
}
