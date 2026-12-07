import { Suspense } from 'react'
import Editor from '@/editors/bsc/editor-2d'
export default function Page() { return <Suspense fallback={<p>Učitavanje editora…</p>}><Editor /></Suspense> }
