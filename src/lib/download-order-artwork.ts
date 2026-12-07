'use client'

// Store the original design plus its inline images, print files and previews.
// Legacy storage URLs may only be read through this app's artwork endpoint.
export async function downloadOrderArtwork(id:string, artwork:unknown){
  const {default:JSZip}=await import('jszip')
  const zip=new JSZip()
  const used=new Set<string>()
  const types:Record<string,string>={'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/svg+xml':'svg','application/pdf':'pdf','image/gif':'gif','image/tiff':'tif'}
  async function collect(value:unknown,name:string):Promise<void>{
    if(value&&typeof value==='object'){
      for(const [k,v] of Object.entries(value))await collect(v,name+'-'+k.replace(/[^\w-]/g,'_').slice(0,35))
      return
    }
    if(typeof value!=='string'||used.has(value))return
    const inline=/^data:([\w/+.-]+);base64,([a-zA-Z0-9+/=\s]+)$/.exec(value)
    if(inline&&types[inline[1]]){
      used.add(value);zip.file('artwork/'+name.slice(-100)+'-'+used.size+'.'+types[inline[1]],inline[2],{base64:true})
    }else if(value.startsWith('/api/bsc/file?')){
      const response=await fetch(value)
      if(!response.ok)throw Error('Datoteka nije dostupna.')
      const blob=await response.blob()
      const extension=types[blob.type]||'bin'
      used.add(value);zip.file('artwork/'+name.slice(-100)+'-'+used.size+'.'+extension,await blob.arrayBuffer())
    }
  }
  zip.file('design.json',JSON.stringify(artwork,null,2))
  await collect(artwork,'design')
  const blob=await zip.generateAsync({type:'blob'})
  const url=URL.createObjectURL(blob)
  const link=document.createElement('a')
  link.href=url;link.download='printsarajevo-'+id+'.zip';link.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}

