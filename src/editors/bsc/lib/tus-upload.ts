/**
 * Resumable (TUS) upload to self-hosted Supabase Storage.
 *
 * Uses the tus-js-client library to break large files (up to 5 GB)
 * into 6 MB chunks and send them with resume-on-failure support.
 *
 * The TUS endpoint is: {SUPABASE_URL}/storage/v1/upload/resumable
 */

import * as tus from 'tus-js-client'

/** 6 MB per chunk — balances reliability vs. number of requests. */
const CHUNK_SIZE = 6 * 1024 * 1024

export interface TusUploadOptions {
  /** The File or Blob to upload. */
  file: File
  /** Supabase storage bucket name (e.g. '2dmodel'). */
  bucket: string
  /** Object path inside the bucket (e.g. 'graphics/photo-171234.jpg'). */
  objectPath: string
  /** MIME content type. */
  contentType: string
  /** Path-scoped Supabase signed upload token. */
  authToken?: string
  /** Called repeatedly with progress 0 → 1. */
  onProgress?: (fraction: number) => void
  /** Called on unrecoverable error. */
  onError?: (err: Error) => void
  /** Called when upload is fully complete. */
  onSuccess?: () => void
}

export interface TusUploadHandle {
  /** Abort the in-flight upload. */
  abort: () => void
}

/**
 * Start a resumable TUS upload to Supabase Storage.
 *
 * Returns a handle with an `abort()` method to cancel mid-flight.
 */
export function startTusUpload(opts: TusUploadOptions): TusUploadHandle {
  const { file, bucket, objectPath, contentType, authToken, onProgress, onError, onSuccess } = opts

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!.replace(/\/+$/, '')
  if (!authToken) throw new Error('Nedostaje potpis za slanje datoteke.')

  const upload = new tus.Upload(file, {
    endpoint: `${supabaseUrl}/storage/v1/upload/resumable/sign`,
    retryDelays: [0, 1000, 3000, 5000, 10000],
    chunkSize: CHUNK_SIZE,
    headers: {
      'x-signature': authToken,
      apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,

    },
    uploadDataDuringCreation: true,
    removeFingerprintOnSuccess: true,
    metadata: {
      bucketName: bucket,
      objectName: objectPath,
      contentType,
      cacheControl: '3600',
    },
    onError(err) {
      console.error('[TUS] Upload error:', err)
      onError?.(err)
    },
    onProgress(bytesUploaded, bytesTotal) {
      const fraction = bytesTotal > 0 ? bytesUploaded / bytesTotal : 0
      onProgress?.(fraction)
    },
    onSuccess() {
      onProgress?.(1)
      onSuccess?.()
    },
  })

  upload.start()

  return {
    abort: () => {
      try {
        upload.abort(true)
      } catch {
        // Already finished or cleaned up
      }
    },
  }
}
