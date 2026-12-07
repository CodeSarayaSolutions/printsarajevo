'use client'

import Link from 'next/link'
import { Package } from 'lucide-react'
import {
  type ClassifiedEditorError,
  userMessageForModelFatal,
} from '@/editors/gift/editor-model-errors'

interface EditorModelFatalFallbackProps {
  error?: ClassifiedEditorError | null
  className?: string
  onRetry?: () => void
}

export function EditorModelFatalFallback({
  error = null,
  className = '',
  onRetry,
}: EditorModelFatalFallbackProps) {
  const copy = userMessageForModelFatal(error)

  return (
    <div
      className={`flex min-h-[280px] flex-col items-center justify-center rounded-xl border border-gray-700/60 bg-gray-900/95 px-6 py-10 text-center ${className}`}
      role="alert"
    >
      <Package className="mb-4 h-10 w-10 text-purple-400/80" aria-hidden />
      <h3 className="text-lg font-semibold text-white">{copy.title}</h3>
      <p className="mt-2 max-w-md text-sm text-gray-300">{copy.body}</p>
      <p className="mt-4 max-w-lg text-sm text-gray-400">
        Žao nam je — 3D uređivač trenutno ne radi kako treba. Slobodno pogledaj našu ponudu
        proizvoda; personalizaciju možeš nastaviti kasnije ili na drugom uređaju.
      </p>
      {copy.hint ? (
        <p className="mt-2 text-xs text-gray-500">{copy.hint}</p>
      ) : null}
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        {onRetry ? (
          <button
            type="button"
            onClick={onRetry}
            className="rounded-lg bg-purple-600 px-4 py-2 text-sm font-medium text-white hover:bg-purple-500 transition-colors"
          >
            Pokušaj ponovo
          </button>
        ) : null}
        <Link
          href="/studio/gift"
          className="rounded-lg border border-gray-600 px-4 py-2 text-sm text-gray-200 hover:border-purple-500 hover:text-white transition-colors"
        >
          Odaberi proizvod
        </Link>
        <Link
          href="/#proizvodi"
          className="rounded-lg bg-gray-700 px-4 py-2 text-sm font-medium text-white hover:bg-gray-600 transition-colors"
        >
          Pogledaj proizvode
        </Link>
      </div>
    </div>
  )
}
