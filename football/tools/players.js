#!/usr/bin/env node
/* Rebuilds football/quiz-players.js: today's club, position, country and shirt number
   for every player named in tools/stars.json, read from ESPN's current squad lists.

   Players move clubs, so run this again after a transfer window:

       node football/tools/players.js

   A player who is no longer in any of the leagues below is left out, with a warning.
   Needs Node 18+ and curl. No other dependencies.                                    */
'use strict';
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const API = 'https://site.api.espn.com/apis/site/v2/sports/soccer';
const LEAGUES = ['eng.1', 'esp.1', 'ger.1', 'ita.1', 'fra.1', 'por.1', 'ned.1', 'tur.1', 'usa.1', 'ksa.1'];
const CLUB_NAMES = {
  'Internazionale': 'Inter Milan', 'Inter Miami CF': 'Inter Miami', 'AS Roma': 'Roma', 'Chicago Fire FC': 'Chicago Fire',
  'Orlando City SC': 'Orlando City', 'Ajax Amsterdam': 'Ajax', 'FC Porto': 'Porto', 'LAFC': 'Los Angeles FC',
  'Brighton & Hove Albion': 'Brighton', 'Tottenham Hotspur': 'Tottenham',
};
const POS = { Forward: 'F', Midfielder: 'M', Defender: 'D', Goalkeeper: 'G' };

function get(url) {
  const out = execFileSync('curl', ['-sS', '--fail', '--compressed', '--max-time', '40', url], { maxBuffer: 64 * 1024 * 1024 });
  return JSON.parse(out.toString('utf8'));
}

const stars = JSON.parse(fs.readFileSync(path.join(__dirname, 'stars.json'), 'utf8'));
const everyone = [];
for (const lg of LEAGUES) {
  const teams = get(`${API}/${lg}/teams`).sports[0].leagues[0].teams;
  process.stdout.write(`${lg}: ${teams.length} squads `);
  for (const t of teams) {
    let roster;
    try { roster = get(`${API}/${lg}/teams/${t.team.id}/roster`); } catch (err) { process.stdout.write('x'); continue; }
    for (const a of roster.athletes || []) {
      everyone.push({
        espn: a.displayName, pos: (a.position || {}).name, country: a.citizenship,
        club: (roster.team || {}).displayName || t.team.displayName, num: a.jersey,
      });
    }
    process.stdout.write('.');
  }
  process.stdout.write('\n');
}

const out = [], missing = [];
for (const [espn, tier, fact, shown, where] of stars) {
  let hits = everyone.filter(p => p.espn === espn);
  if (where) hits = hits.filter(p => Object.keys(where).every(k => p[k] === where[k]));
  const p = hits[0];
  if (hits.length !== 1 || !POS[p.pos] || !p.country || !p.club) { missing.push(`${espn} (${hits.length} matches)`); continue; }
  const row = { n: shown || espn, p: POS[p.pos], c: p.country, k: CLUB_NAMES[p.club] || p.club, t: tier };
  if (p.num && /^\d+$/.test(String(p.num))) row.j = Number(p.num);
  if (fact) row.f = fact;
  out.push(row);
}

const today = new Date().toISOString().slice(0, 10);
const file = path.join(__dirname, '..', 'quiz-players.js');
fs.writeFileSync(file,
  '/* Made by tools/players.js from ESPN squad lists. Do not edit by hand: edit tools/stars.json and run the tool. */\n' +
  'window.FootballQuizData = window.FootballQuizData || {};\n' +
  `window.FootballQuizData.playersAsOf = ${JSON.stringify(today)};\n` +
  'window.FootballQuizData.players = [\n' + out.map(r => '  ' + JSON.stringify(r)).join(',\n') + '\n];\n');
console.log(`${out.length} players written to quiz-players.js (squads as of ${today})`);
if (missing.length) console.warn('Left out, not found exactly once: ' + missing.join('; '));
