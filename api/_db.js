import { neon } from '@neondatabase/serverless';

let ready;
export async function db() {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) return null;
  const sql = neon(url);
  ready ??= (async () => {
    await sql`create table if not exists plumbtris_games (
      id uuid primary key default gen_random_uuid(),
      started_at timestamptz not null default now(),
      finished_at timestamptz,
      name text, score integer, level integer, flows integer, best_combo integer, biggest integer)`;
    await sql`create index if not exists plumbtris_top on plumbtris_games (score desc) where finished_at is not null`;
  })().catch((e) => { ready = undefined; throw e; });
  await ready;
  return sql;
}
export const json = (data, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store' } });
export const guard = (fn) => async (req) => {
  try {
    const sql = await db();
    if (!sql) return json({ error: 'Geen databank gekoppeld' }, 503);
    return await fn(sql, req);
  } catch (e) {
    console.error(e);
    return json({ error: 'Databankfout' }, 500);
  }
};
