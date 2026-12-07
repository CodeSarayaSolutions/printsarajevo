import type { Metadata } from 'next'
import { Toaster } from 'react-hot-toast'
import Nav from '@/components/Nav'
import './base.css'
import './studio.css'

export const metadata: Metadata = {title: 'Print Sarajevo | Tvoja ideja. Tvoj dizajn.', description:'Dizajniraj majice, šolje, promo artikle, slike na platnu i tapete.'}
export default function Layout({children}:{children:React.ReactNode}) {
  return <html lang="bs" data-scroll-behavior="smooth"><body><Nav/>{children}<Toaster position="bottom-center"/></body></html>
}


