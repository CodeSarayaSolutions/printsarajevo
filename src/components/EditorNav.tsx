'use client'
import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { currentEditor } from '@/lib/editor-exit'

export default function EditorNav({ path }: { path: string }) {
  const router = useRouter()
  const dialog = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState(false)
  function back() {
    const navigation = (window as Window & { navigation?: { canGoBack: boolean } }).navigation
    if (navigation?.canGoBack ?? (window.history.length > 1)) router.back()
    else router.replace(path.startsWith('/studio/gift/') ? '/studio/gift' : '/proizvodi')
  }
  async function discard() {
    try {
      await currentEditor()?.discard()
      dialog.current?.close()
      back()
    } catch { setError(true) }
  }
  return <header className="brandnav inner-nav editor-nav">
    <span className="brand"><img src="/brand/wordmark.webp" alt="printsarajevo" /></span>
    <button type="button" className="acid navcta" onClick={() => {
      if (!currentEditor()?.changed()) return back()
      setError(false)
      dialog.current?.showModal()
    }}><ArrowLeft aria-hidden /> Nazad</button>
    <dialog ref={dialog} className="editor-leave" aria-labelledby="leave-title" aria-describedby="leave-description">
      <h2 id="leave-title">Odbaciti izmjene?</h2>
      <p id="leave-description">Ako se vratiš, izgubit ćeš nesačuvane izmjene dizajna.</p>
      {error && <p role="alert">Povratak nije uspio. Pokušaj ponovo.</p>}
      <div className="editor-leave-actions">
        <button type="button" className="acid action" autoFocus onClick={() => dialog.current?.close()}>Nastavi uređivanje</button>
        <button type="button" onClick={discard}>Odbaci i vrati se</button>
      </div>
    </dialog>
  </header>
}
