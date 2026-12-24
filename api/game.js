import { guard, json } from './_db.js';

// Start van een spel: geeft een eenmalig id waarmee later één score kan worden ingediend.
export const POST = guard(async (sql) => {
  await sql`delete from plumbtris_games where finished_at is null and started_at < now() - interval '1 day'`;
  const [row] = await sql`insert into plumbtris_games default values returning id`;
  return json({ id: row.id });
});
