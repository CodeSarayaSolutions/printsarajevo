import { readFile, writeFile } from 'node:fs/promises'
import { parseEnv } from 'node:util'
import { createClient } from '@supabase/supabase-js'

const source = new URL('../../bscprint/.env', import.meta.url)
const target = new URL('../.env', import.meta.url)
const names = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY']
async function configure() {
  const values = parseEnv(await readFile(source, 'utf8'))
  if (names.some(name => !values[name])) throw Error('The source environment is missing a required Supabase variable.')
  const client = createClient(values[names[0]], values[names[2]], {db:{schema:'printsarajevo'},auth:{persistSession:false}})
  const catalog = createClient(values[names[0]], values[names[1]], {db:{schema:'printsarajevo'},auth:{persistSession:false}})
  const [inquiries, bucket, products] = await Promise.all([
    client.from('inquiries').select('id').limit(0),
    client.storage.getBucket('printsarajevo3d'),
    catalog.from('gift_catalog').select('slug').limit(1),
  ])
  if (inquiries.error || bucket.error || bucket.data?.public || products.error || !products.data?.length)
    throw Error('Run the migration and expose the printsarajevo schema in Supabase Data API settings first.')
  await writeFile(target,names.map(name => name+'='+values[name]).join('\n')+'\n',{flag:'wx',mode:0o600})
  console.log('Created .env with the three Supabase settings. Restart the development server or rebuild for production.')
}
configure().catch(error => {
  console.error(error.code==='EEXIST' ? 'An .env file already exists. Its values were preserved.' : error.message)
  process.exitCode=1
})

