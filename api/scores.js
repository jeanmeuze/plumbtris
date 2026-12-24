import { guard, json } from './_db.js';

const top = (sql) => sql`
  select id, name, score, level, best_combo as combo from plumbtris_games
  where finished_at is not null order by score desc, finished_at asc limit 20`;
// Het spel-id blijft privé: de client krijgt enkel te zien welke rij de zijne is.
const view = (rows, mine) => rows.map(({ id, ...r }) => ({ ...r, me: id === mine }));

export const GET = guard(async (sql) => json({ scores: view(await top(sql)) }));

export const POST = guard(async (sql, req) => {
  const b = await req.json().catch(() => null);
  const int = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;
  const name = typeof b?.name === 'string' ? b.name.normalize('NFC').replace(/[^\p{L}\p{N} ._\-!?]/gu, '').trim().slice(0, 14) : '';
  const okId = typeof b?.id === 'string' && /^[0-9a-f-]{36}$/i.test(b.id);
  if (!name || !okId || !int(b.score, 5e7) || !int(b.level, 200) || !int(b.flows, 1e5) || !int(b.combo, 1e4) || !int(b.biggest, 144) || !int(b.cleared, 1e6)) {
    return json({ error: 'Ongeldige score' }, 400);
  }
  // Eenvoudige plausibiliteitstoets: level volgt uit opgeruimde buizen, en opruimen kost tijd.
  if (b.level !== 1 + Math.floor(b.cleared / 40) || (b.score > 5000 && b.flows === 0 && b.cleared === 0)) return json({ error: 'Score klopt niet' }, 422);
  const rows = await sql`
    update plumbtris_games set finished_at = now(), name = ${name}, score = ${b.score}, level = ${b.level},
      flows = ${b.flows}, best_combo = ${b.combo}, biggest = ${b.biggest}
    where id = ${b.id} and finished_at is null and extract(epoch from now() - started_at) > ${b.cleared * 0.12}
    returning id`;
  if (!rows.length) return json({ error: 'Score al ingediend of spel verlopen' }, 409);
  const [{ rank }] = await sql`select count(*)::int + 1 as rank from plumbtris_games where finished_at is not null and score > ${b.score}`;
  return json({ rank, scores: view(await top(sql), b.id) });
});
