import InquiryForm from '@/components/InquiryForm'
import Link from 'next/link'
export default function Business() {
 return <main className="content-page split"><section><h1>Print za<br/><span style={{color:'var(--acid)'}}>tvoju firmu.</span></h1><p className="mb-5 text-xl">Trebaš majice za tim, poklone za klijente ili print za poslovni prostor? Navedi proizvode, količine i željeni rok za ponudu.</p><Link className="text-link" href="/proizvodi">Pogledaj proizvode ↗</Link></section><InquiryForm/></main>
}
