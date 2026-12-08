#!/usr/bin/env node
/* Saves a backup copy of this season's scores into football/data/.

   The Match Centre page normally fetches live scores straight from ESPN. If a
   phone cannot reach ESPN, the page falls back to these saved files instead of
   showing nothing. Re-run this any time to freshen the backup:

       node football/tools/snapshot.js

   Needs Node 18+ and curl. No other dependencies.                              */
'use strict';
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const S = require('../shape.js');

const API = 'https://site.api.espn.com/apis';
const LEAGUES = [
  { key: 'ucl',    slug: 'uefa.champions', name: 'Champions League' },
  { key: 'pl',     slug: 'eng.1',          name: 'Premier League' },
  { key: 'laliga', slug: 'esp.1',          name: 'La Liga' },
];
const OUT = path.join(__dirname, '..', 'data');
const SEASON = S.seasonOf(new Date());

function get(url) {
  const out = execFileSync('curl', ['-sS', '--fail', '--compressed', '--max-time', '40', url], { maxBuffer: 64 * 1024 * 1024 });
  return JSON.parse(out.toString('utf8'));
}
function tryGet(url) {
  try { return get(url); } catch (err) { console.warn('  could not fetch ' + url); return null; }
}

fs.mkdirSync(OUT, { recursive: true });
let failed = 0;
for (const lg of LEAGUES) {
  const base = `${API}/site/v2/sports/soccer/${lg.slug}`;
  const months = S.seasonMonths(SEASON).map(mo => tryGet(`${base}/scoreboard?dates=${mo}&limit=300`));
  if (months.some(m => m === null)) {
    console.error(`${lg.name}: a month of matches did not load, keeping the old backup`);
    failed++;
    continue;
  }
  const matches = S.mergeMatches(months.map(m => S.shapeMonth(m, SEASON)));
  if (!matches.length) {
    console.error(`${lg.name}: no matches came back, keeping the old backup`);
    failed++;
    continue;
  }
  const table = S.shapeTable(tryGet(`${API}/v2/sports/soccer/${lg.slug}/standings?season=${SEASON}`));
  const scorers = S.shapeScorers(tryGet(`${base}/statistics?season=${SEASON}`));
  const data = {
    key: lg.key, season: SEASON, savedAt: Date.now(),
    matches,
    table: table.length ? table : S.tableFromResults(matches), tableOfficial: table.length > 0,
    scorers: scorers || S.scorersFromResults(matches), scorersOfficial: !!scorers,
  };
  fs.writeFileSync(path.join(OUT, `${lg.key}.json`), JSON.stringify(data));
  const played = matches.filter(m => m.state === 'post' && m.done).length;
  console.log(`${lg.name}: ${matches.length} matches (${played} played), table of ${data.table.length}, ${data.scorers.length} scorers`);
}
process.exit(failed ? 1 : 0);
