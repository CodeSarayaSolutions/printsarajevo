/**
 * Editor 3D pipeline error taxonomy — classify, log, and map to user-facing copy.
 */

export type EditorModelErrorCode =
  | 'MESHOPT_DECODER'
  | 'DRACO_DECODE'
  | 'NETWORK'
  | 'HTTP'
  | 'CORS'
  | 'PARSE'
  | 'WEBGL_CONTEXT_LOST'
  | 'DECAL_IMAGE'
  | 'UNKNOWN'

export type EditorModelErrorSource = 'local_gltf' | 'bucket_glb' | 'remote_url' | 'decal_texture'

export interface ClassifiedEditorError {
  code: EditorModelErrorCode
  source: EditorModelErrorSource
  message: string
  url?: string
  recoverable: boolean
  /** Suggested next step for the loader chain or UI */
  recovery?: 'try_local_fallback' | 'try_next_url' | 'retry' | 'browse_products' | 'none'
}

const MESHOPT_RE = /meshopt|EXT_meshopt_compression/i
const DRACO_RE = /draco|KHR_draco/i
const CORS_RE = /cors|cross-origin|tainted|SecurityError/i
const NETWORK_RE = /failed to fetch|network|load failed|ERR_|aborted/i

export function classifyGltfLoadError(
  error: unknown,
  url: string,
  source: EditorModelErrorSource = url.startsWith('/') ? 'local_gltf' : 'bucket_glb'
): ClassifiedEditorError {
  const message = error instanceof Error ? error.message : String(error)
  const lower = message.toLowerCase()

  if (MESHOPT_RE.test(message)) {
    return {
      code: 'MESHOPT_DECODER',
      source,
      message,
      url,
      recoverable: true,
      recovery: source === 'local_gltf' ? 'try_next_url' : 'try_local_fallback',
    }
  }

  if (DRACO_RE.test(message)) {
    return {
      code: 'DRACO_DECODE',
      source,
      message,
      url,
      recoverable: true,
      recovery: 'try_local_fallback',
    }
  }

  if (CORS_RE.test(message)) {
    return {
      code: 'CORS',
      source: 'decal_texture',
      message,
      url,
      recoverable: true,
      recovery: 'retry',
    }
  }

  if (/^https?:\/\//i.test(url) && /\b(404|403|401|410)\b/.test(message)) {
    return {
      code: 'HTTP',
      source,
      message,
      url,
      recoverable: true,
      recovery: 'try_local_fallback',
    }
  }

  if (NETWORK_RE.test(lower) || (source !== 'local_gltf' && !url.startsWith('/'))) {
    return {
      code: 'NETWORK',
      source,
      message,
      url,
      recoverable: true,
      recovery: source === 'local_gltf' ? 'browse_products' : 'try_local_fallback',
    }
  }

  if (/parse|json|gltf|glb|unexpected token/i.test(message)) {
    return {
      code: 'PARSE',
      source,
      message,
      url,
      recoverable: true,
      recovery: 'try_local_fallback',
    }
  }

  return {
    code: 'UNKNOWN',
    source,
    message,
    url,
    recoverable: true,
    recovery: 'try_local_fallback',
  }
}

export function classifyDecalImageError(url: string, message?: string): ClassifiedEditorError {
  const err = classifyGltfLoadError(new Error(message || 'Decal image failed'), url, 'decal_texture')
  return { ...err, code: 'DECAL_IMAGE', source: 'decal_texture', recovery: 'retry' }
}

export function logEditorModelError(err: ClassifiedEditorError, context?: string) {
  const tag = context ? `[editor-3d:${context}]` : '[editor-3d]'
  console.warn(tag, {
    code: err.code,
    source: err.source,
    recovery: err.recovery,
    url: err.url?.slice(0, 160),
    message: err.message.slice(0, 300),
  })
}

export function userMessageForModelFatal(err: ClassifiedEditorError | null): {
  title: string
  body: string
  hint?: string
} {
  if (!err) {
    return {
      title: '3D prikaz nije dostupan',
      body: 'Model se trenutno ne može učitati. Možeš nastaviti s dizajnom na drugom uređaju ili pregledati našu ponudu.',
      hint: 'Pokušaj osvježiti stranicu.',
    }
  }

  switch (err.code) {
    case 'NETWORK':
    case 'HTTP':
      return {
        title: 'Model se ne može preuzeti',
        body: 'Veza s poslužiteljem modela nije uspjela. Pokušavamo lokalnu rezervnu kopiju…',
        hint: err.url ? `Izvor: ${truncateUrl(err.url)}` : undefined,
      }
    case 'MESHOPT_DECODER':
    case 'DRACO_DECODE':
      return {
        title: 'Format modela nije podržan u pregledniku',
        body: 'Učitavamo rezervni lokalni model…',
        hint: 'Ako problem ostane, osvježi stranicu.',
      }
    case 'WEBGL_CONTEXT_LOST':
      return {
        title: 'Grafika je prekinuta',
        body: 'Preglednik je pauzirao 3D prikaz (često zbog memorije ili GPU-a). Osvježi stranicu i pokušaj ponovo.',
      }
    default:
      return {
        title: '3D prikaz nije dostupan',
        body: 'Nešto je pošlo po zlu pri učitavanju modela. Pokušavamo alternativu…',
        hint: err.message.slice(0, 120),
      }
  }
}

export function userMessageForDecalWarning(err: ClassifiedEditorError): string {
  if (err.code === 'CORS' || err.code === 'NETWORK') {
    return 'Slika je spremljena, ali pregled na majici može kasniti. Pokušaj ponovo učitati sliku ili osvježi stranicu.'
  }
  return 'Jedna slika za print nije mogla biti prikazana na modelu. Dizajn je i dalje spremljen.'
}

function truncateUrl(url: string, max = 48): string {
  if (url.length <= max) return url
  if (url.startsWith('data:')) return 'lokalna slika'
  try {
    const u = new URL(url)
    return `…${u.pathname.split('/').pop() || 'datoteka'}`
  } catch {
    return `${url.slice(0, max)}…`
  }
}
