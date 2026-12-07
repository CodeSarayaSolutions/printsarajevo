import { Suspense } from 'react'
import Editor from '@/editors/bsc/editor'
export default function Page() { return <Suspense fallback={<p>Učitavanje editora…</p>}><Editor /></Suspense> }
