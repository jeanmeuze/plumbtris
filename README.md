# PlumbTris

Een 3D-blokkenspel met buizen. Verbind de koude linkerwand met de warme rechterwand en het water spoelt het hele netwerk weg.

## Spelregels

- Elk blok wordt ter plekke gemaakt: willekeurige vorm (1 tot 5 cellen) en willekeurige openingen, nooit doodlopend.
- Een netwerk dat beide wanden raakt, verdwijnt. Open uiteinden (lekken) spuiten het blok ernaast mee weg.
- Een nieuwe doorstroming binnen 6 blokken verlengt je reeks en verhoogt de vermenigvuldiger.
- Goud verbindt met elke buur, rood blaast 3×3 op.
- De spelleider geeft vaker een passend blok als je bord hoog staat of als het lang droog blijft.

Spiegelen en doorspoelen zijn voorlopig verborgen. Zet ze terug met `FEATURES` in `src/engine.js`.

## Ontwikkelen

```bash
npm install
npm run dev        # http://localhost:5173, inclusief de functies uit /api
npm test           # regels van de spelmotor
npm run simulate   # bots meten de moeilijkheidsgraad
```

Voor het scorebord is `DATABASE_URL` (Neon Postgres) nodig; haal die lokaal op met `vercel env pull .env.local`. De tabel wordt vanzelf aangemaakt. Zonder databank blijft het spel gewoon speelbaar.

## Opbouw

| Bestand | Rol |
| --- | --- |
| `src/engine.js` | Spelregels en blokgenerator, zonder DOM |
| `src/render.js` | three.js-weergave, effecten |
| `src/main.js` | Besturing, HUD, schermen |
| `src/audio.js` | Gesynthetiseerd geluid en muziek |
| `src/bot.js` | Bot voor de menudemo en de simulatie |
| `api/` | Vercel-functies voor de highscores |

De server controleert scores op plausibiliteit, maar het spel draait in de browser: het scorebord is niet fraudebestendig.
