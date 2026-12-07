'use client'
import { useCallback, useLayoutEffect, useRef } from 'react'

type ExitGuard = { changed(): boolean; discard(): Promise<void> | void }
let active: ExitGuard | undefined
export const currentEditor = () => active

// Editors update their design objects immutably. Only compare their contents when leaving,
// so moving a slider never serializes image data and undoing an edit can return to clean.
export function useEditorExit(fields: readonly unknown[], discard?: ExitGuard['discard']) {
  const baseline = useRef(fields)
  const restoring = useRef(false)
  useLayoutEffect(() => {
    if (restoring.current) {
      baseline.current = fields
      restoring.current = false
    }
    const guard: ExitGuard = {
      changed: () => fields.some((value, i) => !Object.is(value, baseline.current[i]) &&
        JSON.stringify(value) !== JSON.stringify(baseline.current[i])),
      discard: () => discard?.(),
    }
    active = guard
    return () => { if (active === guard) active = undefined }
  })
  return {
    acceptLoadedDesign: useCallback(() => { restoring.current = true }, []),
    acceptSavedDesign: () => { baseline.current = fields },
  }
}

/** Opening a form is clean until a field differs from its initial value. */
export function usePendingFormChanges(open: boolean, value: unknown) {
  const initial = useRef<string | undefined>(undefined)
  const serialized = open ? JSON.stringify(value) : undefined
  useLayoutEffect(() => {
    if (!open) initial.current = undefined
    else initial.current ??= serialized
  }, [open, serialized])
  return open && initial.current !== undefined && initial.current !== serialized
}
