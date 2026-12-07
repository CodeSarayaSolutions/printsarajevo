import { Suspense } from 'react';
import Editor from '@/editors/apparel/Editor';

export default function ApparelPage() {
  return <Suspense fallback={<p>Učitavanje uređivača…</p>}><Editor /></Suspense>;
}
