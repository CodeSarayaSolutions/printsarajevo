import { createClient } from '@supabase/supabase-js';

export async function storeArtwork(blob: Blob, name: string): Promise<string> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key || process.env.NEXT_PUBLIC_ARTWORK_STORAGE !== "bucket") {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }
  const response = await fetch('/api/bsc/upload/presign', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ folder: 'graphics', originalName: name, fileSize: blob.size, maxSizeMB: 100 }),
  });
  if (!response.ok) throw new Error('Priprema datoteke nije uspjela.');
  const { bucket, path, token, publicUrl } = await response.json();
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await client.storage.from(bucket).uploadToSignedUrl(path, token, blob, { contentType: blob.type });
  if (error) throw error;
  return publicUrl;
}
