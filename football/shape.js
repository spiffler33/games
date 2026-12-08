/* Turns ESPN's scoreboard data into the small, tidy shape the Match Centre page draws.
   Used in two places so the logic lives once:
     - index.html (in the browser, on live data)
     - tools/snapshot.js (in Node, to save a backup copy into data/)            */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FootballShape = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Champions League rounds, by ESPN's name for them. League-phase games need no label.
  const STAGES = {
    'league-phase': '', 'knockout-round-playoffs': 'Knockout play-offs', 'round-of-16': 'Round of 16',
    'quarterfinals': 'Quarter-finals', 'semifinals': 'Semi-finals', 'final': 'Final',
  };

  // A season runs July to June: in December 2026 this gives 2026 (the 2026-27 season).
  function seasonOf(date) {
    return date.getUTCMonth() >= 6 ? date.getUTCFullYear() : date.getUTCFullYear() - 1;
  }
  // The twelve months of a season as ESPN wants them: '202607' ... '202706'.
  function seasonMonths(season) {
    return Array.from({ length: 12 }, (_, i) => {
      const y = season + (i >= 6 ? 1 : 0), m = (6 + i) % 12 + 1;
      return `${y}${String(m).padStart(2, '0')}`;
    });
  }

  const hex = (c, fallback) => /^[0-9a-f]{6}$/i.test(c || '') ? '#' + c : fallback;

  function side(c) {
    const t = c.team || {};
    return {
      id: String(t.id),
      name: t.displayName || t.name || 'Unknown team',
      short: t.shortDisplayName || t.displayName || t.name || '?',
      c1: hex(t.color, '#8a968f'),
      c2: hex(t.alternateColor, '#ffffff'),
      score: c.score != null && c.score !== '' ? Number(c.score) : null,
      winner: c.winner === true,
      pens: c.shootoutScore != null ? Number(c.shootoutScore) : null,
    };
  }

  function shapeMatch(e) {
    const c = (e.competitions || [])[0];
    if (!c) return null;
    const cs = c.competitors || [];
    const h = cs.find(x => x.homeAway === 'home') || cs[0];
    const a = cs.find(x => x.homeAway === 'away') || cs[1];
    if (!h || !a || h === a) return null;
    const st = c.status || e.status || {}, ty = st.type || {};
    const m = {
      id: String(e.id),
      ts: Date.parse(e.date),
      timeValid: c.timeValid !== false,
      state: ty.state === 'in' || ty.state === 'post' ? ty.state : 'pre',
      done: ty.completed === true,
      sname: ty.name || '',
      sdetail: ty.shortDetail || ty.detail || '',
      clock: st.displayClock || '',
      stage: (e.season && e.season.slug) || '',
      note: ((c.notes || [])[0] || {}).headline || '',
      home: side(h), away: side(a),
      goals: { home: [], away: [] },
      reds: { home: [], away: [] },
    };
    if (!isFinite(m.ts)) return null;
    for (const d of c.details || []) {
      if (d.shootout) continue;                      // penalty shoot-out kicks are not goals
      const who = (d.athletesInvolved || [])[0] || {};
      const name = who.displayName || who.fullName || who.shortName || '';
      const k = String((d.team || {}).id) === m.home.id ? 'home' : 'away';
      const min = String((d.clock || {}).displayValue || '').replace(/'\+(\d+)'?/, "+$1'");
      if (d.scoringPlay) {
        // ESPN files an own goal under the team that benefits, which is where it is shown.
        const og = d.ownGoal === true;
        const key = (who.id || name) + '|' + og;
        let g = m.goals[k].find(x => x.key === key);
        if (!g) { g = { key, aid: who.id ? String(who.id) : '', name: name || 'Goal', og, mins: [] }; m.goals[k].push(g); }
        g.mins.push({ t: min, pen: d.penaltyKick === true });
      } else if (d.redCard === true) {
        m.reds[k].push({ name, t: min });
      }
    }
    return m;
  }

  // One month of ESPN's scoreboard -> matches of this season only.
  function shapeMonth(json, season) {
    const events = (json && json.events) || [];
    const mine = events.filter(e => e.season && Number(e.season.year) === season);
    return (mine.length || !events.length ? mine : events).map(shapeMatch).filter(Boolean);
  }

  function mergeMatches(lists) {
    const seen = new Set();
    return lists.flat().filter(m => !seen.has(m.id) && seen.add(m.id)).sort((x, y) => x.ts - y.ts);
  }

  function shapeTable(json) {
    const rows = [];
    for (const ch of (json && json.children) || []) {
      for (const en of (ch.standings && ch.standings.entries) || []) {
        const s = {};
        for (const x of en.stats || []) s[x.name] = Number(x.value) || 0;
        const t = en.team || {};
        rows.push({
          id: String(t.id), name: t.displayName || '?', short: t.shortDisplayName || t.displayName || '?',
          rank: s.rank || 0, P: s.gamesPlayed || 0, W: s.wins || 0, D: s.ties || 0, L: s.losses || 0,
          GF: s.pointsFor || 0, GA: s.pointsAgainst || 0, GD: s.pointDifferential || 0, Pts: s.points || 0,
          zone: (en.note && en.note.description) || '',
        });
      }
    }
    if (rows.every(r => r.rank > 0)) rows.sort((x, y) => x.rank - y.rank);
    else rows.forEach((r, i) => { r.rank = i + 1; });
    return rows;
  }

  // Backup only: work the table out from the results if ESPN's own table does not load.
  function tableFromResults(matches) {
    const t = new Map();
    const row = s => t.get(s.id) || t.set(s.id, { id: s.id, name: s.name, short: s.short, rank: 0, P: 0, W: 0, D: 0, L: 0, GF: 0, GA: 0, GD: 0, Pts: 0, zone: '' }).get(s.id);
    for (const m of matches) {
      row(m.home); row(m.away);
      if (!(m.state === 'post' && m.done) || m.home.score == null || m.away.score == null) continue;
      if (STAGES[m.stage]) continue;                 // knockout ties do not count towards a table
      for (const [x, y] of [[m.home, m.away], [m.away, m.home]]) {
        const r = row(x);
        r.P++; r.GF += x.score; r.GA += y.score; r.GD = r.GF - r.GA;
        if (x.score > y.score) { r.W++; r.Pts += 3; } else if (x.score === y.score) { r.D++; r.Pts++; } else r.L++;
      }
    }
    const rows = [...t.values()].sort((x, y) => y.Pts - x.Pts || y.GD - x.GD || y.GF - x.GF || x.name.localeCompare(y.name));
    rows.forEach((r, i) => { r.rank = i + 1; });
    return rows;
  }

  function shapeScorers(json) {
    const s = ((json && json.stats) || []).find(x => x.name === 'goalsLeaders');
    if (!s) return null;
    const out = (s.leaders || []).map(l => {
      const a = l.athlete || {}, t = a.team || {};
      const apps = (a.statistics || []).find(x => x.name === 'appearances');
      return { name: a.displayName || a.shortName || '?', teamId: String(t.id || ''), team: t.displayName || '', goals: Number(l.value) || 0, apps: apps ? Number(apps.value) : null };
    }).filter(x => x.goals > 0);
    return out.length ? out : null;
  }

  // Backup only: count goals from the match list if ESPN's own scorer list does not load.
  function scorersFromResults(matches) {
    const tally = new Map();
    for (const m of matches) {
      if (m.state === 'pre') continue;
      for (const k of ['home', 'away']) for (const g of m.goals[k]) {
        if (g.og) continue;
        const key = g.aid || g.name;
        const r = tally.get(key) || tally.set(key, { name: g.name, teamId: m[k].id, team: m[k].name, goals: 0, apps: null }).get(key);
        r.goals += g.mins.length; r.teamId = m[k].id; r.team = m[k].name;
      }
    }
    return [...tally.values()].sort((x, y) => y.goals - x.goals || x.name.localeCompare(y.name)).slice(0, 50);
  }

  return { STAGES, seasonOf, seasonMonths, shapeMatch, shapeMonth, mergeMatches, shapeTable, tableFromResults, shapeScorers, scorersFromResults };
});
