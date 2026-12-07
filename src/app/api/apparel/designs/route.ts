import { createClient } from '@supabase/supabase-js';

function database() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { db: { schema: 'printsarajevo' }, auth: { persistSession: false } });
}

const validCode = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);

const fail = (status: number) => Response.json({ success: false }, { status });

export async function GET(request: Request) {
  const code = new URL(request.url).searchParams.get('code');
  if (!validCode(code)) return fail(400);
  const db = database();
  if (!db) return fail(503);
  const { data, error } = await db.from('apparel_designs').select('design_data').eq('code', code).maybeSingle();
  if (error || !data) return fail(error ? 503 : 404);
  return Response.json({success: true, design: data}, {headers:{'Cache-Control':'no-store'}});
}

async function save(request: Request, update: boolean) {
  const db = database();
  if (!db) return fail(503);
  let body;
  try { body = await request.json(); } catch { return fail(400); }
  if (!body?.designData || typeof body.designData !== 'object' || Array.isArray(body.designData)) return fail(400);
  if (JSON.stringify(body.designData).length > 32 * 1024 * 1024) return fail(413);
  if (update && !validCode(body.code)) return fail(400);
  const table = db.from('apparel_designs');
  const fields = {design_data: body.designData, updated_at: new Date().toISOString()};
  const mutation = update ? table.update(fields).eq('code',body.code) : table.insert(fields);
  const { data, error } = await mutation.select('code').maybeSingle();
  if (error || !data) return fail(error ? 503 : 404);
  return Response.json({success:true, code:data.code});
}

export const POST = (request: Request) => save(request,false);
export const PATCH = (request: Request) => save(request,true);
