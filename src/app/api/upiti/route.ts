import { createClient } from '@supabase/supabase-js'
import { gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import type { CartItem } from '@/lib/cart'

const limit=50*1024*1024
const failure=(error:string,status:number)=>Response.json({error},{status})
type Inquiry={id:string;kind:'cart'|'business';name:string;company:string;email:string;message:string;items:CartItem[]}
function valid(q:Inquiry) {
  const string=(s:unknown,n:number)=>typeof s==='string' && s.length<=n
  return q && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(q.id)
    && string(q.name,120) && q.name.trim() && string(q.email,254) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(q.email)
    && string(q.company,150) && string(q.message,3000) && Array.isArray(q.items)
    && ((q.kind==='business' && q.company.trim() && q.message.trim() && !q.items.length) ||
      (q.kind==='cart' && q.items.length>0 && q.items.length<=150 && q.items.every(i=>i && string(i.title,200)
        && string(i.editor,100) && Number.isSafeInteger(i.quantity) && i.quantity>0 && i.quantity<=1000000
        && Number.isFinite(i.unitPrice) && i.unitPrice>=0 && i.design!=null)))
}
export async function POST(req:Request) {
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL, key=process.env.SUPABASE_SERVICE_ROLE_KEY
 if(!url||!key)return failure('Slanje upita još nije aktivirano. Tvoj dizajn ostaje u korpi.',503)
 if(!req.body)return failure('Nedostaju podaci.',400)
 const reader=req.body.getReader(), chunks:Uint8Array[]=[]
 let bytes=0,q:Inquiry
 try {
   while(true){const part=await reader.read();if(part.done)break;bytes+=part.value.length
     if(bytes>limit){await reader.cancel();return failure('Upit prelazi 50 MB. Pošalji artikle u manjim grupama.',413)}
     chunks.push(part.value)}
   q=JSON.parse(Buffer.concat(chunks).toString('utf8'))
   if(!valid(q))return failure('Provjeri kontakt podatke i sadržaj upita.',400)
 } catch {return failure('Podaci nisu ispravni.',400)}
 const client=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false},db:{schema:'printsarajevo'}})
 const requests=client.from('inquiries')
 const success=()=>Response.json({id:q.id})
 const unavailable=()=>failure('Upit nije potvrđen. Pokušaj ponovo.',503)
 const {data:prior,error:readError}=await requests.select('id').eq('id',q.id).maybeSingle()
 if(readError)return unavailable()
 if(prior)return success()
 let path:string|null=null
 if(q.items.length && process.env.NEXT_PUBLIC_ARTWORK_STORAGE==='bucket'){
   const data=gzipSync(JSON.stringify(q.items))
   const hash=createHash('sha256').update(data).digest('hex')
   path='inquiries/'+q.id+'/'+hash+'.json.gz'
   const {error}=await client.storage.from('printsarajevo3d').upload(path,data,{contentType:'application/gzip',upsert:false})
   if(error && !['409','Duplicate','ResourceAlreadyExists'].includes(String(error.statusCode)) && !/already exists/i.test(error.message))return unavailable()
 }
 const {error}=await requests.insert({id:q.id,kind:q.kind,customer_name:q.name.trim(),email:q.email.trim(),company:q.company.trim(),message:q.message.trim(),artwork_path:path,
   items:path ? q.items.map(i=>({title:i.title,quantity:i.quantity,editor:i.editor,estimated_unit_price:i.unitPrice})) : q.items})
 if(error && error.code!=='23505')return unavailable()
 return success()
}


