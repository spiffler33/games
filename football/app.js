/* Match Centre: fetches this season's scores and draws the page.

   Where the numbers come from, in order:
     1. Live, straight from ESPN's public scoreboard feed, every time the page opens.
     2. If a phone cannot reach ESPN, the backup copy saved in data/ (see tools/snapshot.js).
   shape.js turns ESPN's data into the tidy shape drawn here.                          */
(() => {
  'use strict';

  const S = window.FootballShape;
  const API = 'https://site.api.espn.com/apis';
  const LEAGUES = [
    { key: 'ucl',    slug: 'uefa.champions', name: 'Champions League', short: 'Champions' },
    { key: 'pl',     slug: 'eng.1',          name: 'Premier League',   short: 'Premier' },
    { key: 'laliga', slug: 'esp.1',          name: 'La Liga',          short: 'La Liga' },
  ];
  // Two more tabs that are not scores: the quiz corner (quiz.js) and the trophy finder (trophies.js).
  const TABS = LEAGUES.concat([{ key: 'quiz', name: 'Quiz', short: 'Quiz' }, { key: 'trophies', name: 'Trophies', short: 'Trophies' }]);
  const EXTRA = { quiz: () => window.FootballQuiz, trophies: () => window.FootballTrophies };
  const VIEWS = ['matches', 'table', 'scorers'];
  const SCORERS_SHORT = 20;
  const SEASON = S.seasonOf(new Date());
  const SEASON_MONTHS = S.seasonMonths(SEASON);
  const DAY = 864e5;

  const state = { league: 'ucl', view: 'matches', mode: 'results', team: {}, allScorers: {}, sub: '' };
  const store = {};          // what we know about each competition
  const painted = {};        // last HTML written into each container

  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const settle = p => p.then(value => ({ ok: true, value }), error => ({ ok: false, error }));

  const DAY_FMT = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  const TIME_FMT = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true });
  const dayKey = ts => { const d = new Date(ts); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };

  /* ---------------- fetching ---------------- */
  async function getJSON(url, tries) {
    let lastErr;
    for (let i = 0; i < tries; i++) {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 15000);
      try {
        const res = await fetch(url, { signal: ctl.signal });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return await res.json();
      } catch (err) {
        lastErr = err;
        if (i < tries - 1) await sleep(600);
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastErr;
  }

  function monthsNearNow() {
    const out = new Set();
    for (const off of [-1.5 * DAY, 0, 1.5 * DAY]) {
      const d = new Date(Date.now() + off);
      const key = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      if (SEASON_MONTHS.includes(key)) out.add(key);
    }
    return [...out];
  }

  async function fetchLive(lg, months, wantScorers) {
    const base = `${API}/site/v2/sports/soccer/${lg.slug}`;
    const [mres, tres, sres] = await Promise.all([
      Promise.all(months.map(mo => settle(getJSON(`${base}/scoreboard?dates=${mo}&limit=300`, 2)).then(r => ({ mo, r })))),
      settle(getJSON(`${API}/v2/sports/soccer/${lg.slug}/standings?season=${SEASON}`, 2)),
      wantScorers ? settle(getJSON(`${base}/statistics?season=${SEASON}`, 2)) : Promise.resolve(null),
    ]);
    return { mres, tres, sres, good: mres.filter(x => x.r.ok).length, asked: months.length };
  }

  function fetchSaved(key) {
    return settle(getJSON(`data/${key}.json`, 1)).then(r => {
      const d = r.ok ? r.value : null;
      return d && d.season === SEASON && Array.isArray(d.matches) && d.matches.length ? d : null;
    });
  }

  function applyLive(L, live) {
    if (L.source !== 'live') L.months = {};
    for (const { mo, r } of live.mres) if (r.ok) L.months[mo] = S.shapeMonth(r.value, SEASON);
    L.partial = live.good < live.asked;
    L.matches = S.mergeMatches(Object.values(L.months));
    const table = live.tres.ok ? S.shapeTable(live.tres.value) : [];
    if (table.length) { L.table = table; L.tableOfficial = true; }
    else if (!L.tableOfficial) L.table = S.tableFromResults(L.matches);
    const scorers = live.sres && live.sres.ok ? S.shapeScorers(live.sres.value) : null;
    if (scorers) { L.scorers = scorers; L.scorersOfficial = true; }
    else if (!L.scorersOfficial) L.scorers = S.scorersFromResults(L.matches);
    L.source = 'live'; L.liveFailed = false; L.loaded = true; L.updated = Date.now();
  }

  function applySaved(L, snap) {
    L.months = { saved: snap.matches };
    L.matches = snap.matches;
    L.table = snap.table || S.tableFromResults(snap.matches);
    L.scorers = snap.scorers || S.scorersFromResults(snap.matches);
    L.tableOfficial = false; L.scorersOfficial = false; L.partial = false;
    L.source = 'saved'; L.savedAt = snap.savedAt || 0; L.loaded = true;
  }

  function indexTeams(L, key) {
    L.teams = new Map();
    for (const m of L.matches) for (const s of [m.home, m.away]) if (!L.teams.has(s.id)) L.teams.set(s.id, s);
    if (state.team[key] && !L.teams.has(state.team[key])) state.team[key] = '';
  }

  function load(key, opts) {
    const L = store[key] || (store[key] = {
      months: {}, matches: [], teams: new Map(), table: null, tableOfficial: false, scorers: null, scorersOfficial: false,
      source: '', savedAt: 0, loaded: false, loading: false, failed: false, partial: false, liveFailed: false, updated: 0, tried: 0,
    });
    if (L.loading) return L.promise;
    const lg = LEAGUES.find(x => x.key === key);
    const light = !!(opts && opts.light) && L.source === 'live';     // light = only the months around today
    L.loading = true; L.failed = false; L.tried = Date.now();
    render();

    L.promise = (async () => {
      const liveP = fetchLive(lg, light ? monthsNearNow() : SEASON_MONTHS, !(light && L.scorers));
      let savedP = null;                       // the saved copy is only fetched if it is needed
      const saved = () => savedP || (savedP = fetchSaved(key));

      // First visit: if live scores are slow, show the saved copy while we wait.
      if (!L.loaded) {
        const first = await Promise.race([liveP.then(() => 'live'), sleep(2500).then(() => 'slow')]);
        if (first === 'slow') {
          const snap = await saved();
          if (snap) { applySaved(L, snap); indexTeams(L, key); render(); }
        }
      }

      const live = await liveP;
      if (L.source === 'live') {
        if (live.good) applyLive(L, live); else L.liveFailed = true;
      } else if (live.good === live.asked) {
        applyLive(L, live);
      } else {
        const snap = await saved();
        if (snap) { if (L.source !== 'saved') applySaved(L, snap); L.liveFailed = true; }
        else if (live.good) applyLive(L, live);
        else L.failed = true;
      }
      if (L.loaded) indexTeams(L, key);
    })().catch(() => { if (!L.loaded) L.failed = true; else L.liveFailed = true; }).then(() => { L.loading = false; render(); });
    return L.promise;
  }

  /* ---------------- drawing ---------------- */
  const kit = (t, small) => `<span class="kit${small ? ' sm' : ''}" style="--c1:${t ? t.c1 : '#8a968f'};--c2:${t ? t.c2 : '#ffffff'}" aria-hidden="true"></span>`;

  function paint(id, html) {
    if (painted[id] === html) return;
    painted[id] = html;
    $(id).innerHTML = html;
  }

  function statusText(m) {
    const s = m.sname;
    if (/POSTPON/.test(s)) return 'Postponed';
    if (/CANCEL/.test(s)) return 'Cancelled';
    if (/ABANDON/.test(s)) return 'Abandoned';
    if (m.state === 'in') return s === 'STATUS_HALFTIME' ? 'Half time' : 'Live ' + (m.clock || '');
    if (m.state === 'post') {
      if (s === 'STATUS_FINAL_AET') return 'After extra time';
      if (s === 'STATUS_FINAL_PEN') return 'After penalties';
      return m.done ? 'Full time' : (m.sdetail || 'Finished');
    }
    return m.timeValid ? TIME_FMT.format(m.ts) : 'Time to be confirmed';
  }

  function scorerLine(m, k) {
    const parts = m.goals[k].map(g =>
      `<span class="g"><b>${esc(g.name)}</b> ${g.mins.map(x => esc(x.t) + (x.pen ? ' (pen)' : '')).join(', ')}${g.og ? ' (own goal)' : ''}</span>`);
    for (const r of m.reds[k]) parts.push(`<span class="g"><i class="card" role="img" aria-label="Red card"></i><b>${esc(r.name)}</b> ${esc(r.t)}</span>`);
    return parts.length ? `<p class="m-goals">${parts.join('')}</p>` : '';
  }

  function matchHTML(m) {
    const scored = (m.state === 'in' || (m.state === 'post' && m.done)) && m.home.score != null && m.away.score != null;
    const over = m.state === 'post' && m.done && scored;
    const draw = over && !m.home.winner && !m.away.winner;
    const extra = [S.STAGES[m.stage] || '', m.note].filter(Boolean).join(', ') || (draw ? 'Draw' : '');
    const status = statusText(m);
    const soft = m.state === 'pre' && !/^\d/.test(status);
    const team = (t, o) => {
      const cls = over && t.winner ? ' is-win' : over && o.winner ? ' is-lose' : '';
      const pens = t.pens != null && o.pens != null ? `<small>(${t.pens})</small>` : '';
      return `<div class="m-team${cls}">${kit(t)}<span class="m-name">${esc(t.name)}</span>${scored ? `<span class="m-score">${t.score}${pens}</span>` : ''}</div>`;
    };
    return `<article class="m is-${m.state}">
      <div class="m-meta"><span class="m-status${soft ? ' soft' : ''}">${m.state === 'in' ? '<span class="dot"></span>' : ''}${esc(status)}</span><span class="m-extra">${esc(extra)}</span></div>
      ${team(m.home, m.away)}${scorerLine(m, 'home')}
      ${team(m.away, m.home)}${scorerLine(m, 'away')}
    </article>`;
  }

  function dayGroups(list, newestFirst) {
    const groups = new Map();
    for (const m of list) {
      const k = dayKey(m.ts);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(m);
    }
    const keys = [...groups.keys()].sort((x, y) => newestFirst ? y - x : x - y);
    const now = Date.now(), t0 = dayKey(now), tm = dayKey(now - DAY), tp = dayKey(now + DAY);
    return keys.map(k => {
      const ms = groups.get(k).sort((x, y) => x.ts - y.ts);
      const rel = k === t0 ? 'Today' : k === tm ? 'Yesterday' : k === tp ? 'Tomorrow' : '';
      return `<div class="day"><h3 class="day-h">${esc(DAY_FMT.format(ms[0].ts))}${rel ? `<span class="rel">${rel}</span>` : ''}</h3><div class="sheet">${ms.map(matchHTML).join('')}</div></div>`;
    }).join('');
  }

  function matchesHTML(L, key) {
    const team = state.team[key] || '';
    const mine = team ? L.matches.filter(m => m.home.id === team || m.away.id === team) : L.matches;
    const live = mine.filter(m => m.state === 'in');
    const results = mine.filter(m => m.state === 'post');
    const coming = mine.filter(m => m.state === 'pre');
    const teams = [...L.teams.values()].sort((x, y) => x.name.localeCompare(y.name));
    const tname = team && L.teams.get(team) ? L.teams.get(team).name : '';

    let html = `<div class="tools">
      <div class="seg" role="group" aria-label="Which matches">
        <button type="button" data-mode="results" aria-pressed="${state.mode === 'results'}">Results <small>${results.length + live.length}</small></button>
        <button type="button" data-mode="coming" aria-pressed="${state.mode === 'coming'}">Coming up <small>${coming.length}</small></button>
      </div>
      <label class="pick">Team
        <select id="team-pick">
          <option value="">All teams</option>
          ${teams.map(t => `<option value="${esc(t.id)}"${t.id === team ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}
        </select>
      </label>
    </div>`;
    if (L.partial) html += `<p class="warn gap">Some matches did not load. Tap Refresh to try again.</p>`;

    if (state.mode === 'results') {
      if (live.length) html += `<div class="day"><h3 class="day-h">Being played now<span class="rel live">Live</span></h3><div class="sheet">${live.sort((x, y) => x.ts - y.ts).map(matchHTML).join('')}</div></div>`;
      if (results.length) html += dayGroups(results, true);
      else if (!live.length) html += `<div class="state gap"><p>${tname ? esc(tname) + ' have not played a match yet this season.' : 'No matches have been played yet this season.'}</p><p>Look in Coming up to see when the first ones kick off.</p></div>`;
    } else {
      if (coming.length) html += dayGroups(coming, false);
      else html += `<div class="state gap"><p>${tname ? 'No more matches on the calendar for ' + esc(tname) + ' yet.' : 'No more matches on the calendar yet.'}</p></div>`;
    }
    return html;
  }

  function tableHTML(L, key) {
    const rows = L.table || [];
    if (!rows.length) return `<div class="state"><p>The table has not started yet.</p></div>`;
    const zones = [];
    for (const r of rows) if (r.zone && !zones.includes(r.zone)) zones.push(r.zone);
    const palette = ['z-a', 'z-b', 'z-c', 'z-d'];
    let n = 0;
    const zclass = {};
    for (const z of zones) zclass[z] = /relegat|eliminat/i.test(z) ? 'z-x' : palette[Math.min(n++, palette.length - 1)];
    const sel = state.team[key] || '';
    const body = rows.map(r => {
      const t = L.teams.get(r.id);
      return `<tr class="${r.zone ? zclass[r.zone] : ''}${r.id === sel ? ' is-sel' : ''}">
        <td class="pos">${r.rank}</td>
        <td class="tm"><button type="button" data-team="${esc(r.id)}" title="See ${esc(r.name)}'s matches">${kit(t, true)}<span>${esc(r.short)}</span></button></td>
        <td class="n">${r.P}</td><td class="n opt">${r.W}</td><td class="n opt">${r.D}</td><td class="n opt">${r.L}</td>
        <td class="gd">${r.GD > 0 ? '+' + r.GD : r.GD}</td><td class="pts">${r.Pts}</td>
      </tr>`;
    }).join('');
    return `<div class="tbl-wrap"><table class="tbl">
      <thead><tr><th class="pos" scope="col"><span aria-label="Position">#</span></th><th class="tm" scope="col">Team</th>
      <th class="n" scope="col"><abbr title="Played">P</abbr></th><th class="n opt" scope="col"><abbr title="Won">W</abbr></th><th class="n opt" scope="col"><abbr title="Drawn">D</abbr></th><th class="n opt" scope="col"><abbr title="Lost">L</abbr></th>
      <th class="gd" scope="col"><abbr title="Goal difference">GD</abbr></th><th class="pts" scope="col"><abbr title="Points">Pts</abbr></th></tr></thead>
      <tbody>${body}</tbody></table></div>
      ${zones.length ? `<ul class="legend">${zones.map(z => `<li class="${zclass[z]}"><i></i>${esc(z)}</li>`).join('')}</ul>` : ''}
      <p class="note">P played, W won, D drawn, L lost, GD goal difference (goals scored minus goals let in), Pts points. A win is 3 points and a draw is 1.</p>
      <p class="note">Tap a team to see just its matches.</p>`;
  }

  function scorersHTML(L, key) {
    const all = L.scorers || [];
    if (!all.length) return `<div class="state"><p>Nobody has scored yet this season.</p></div>`;
    const list = state.allScorers[key] ? all : all.slice(0, SCORERS_SHORT);
    let rank = 0, prev = null;
    const items = list.map((p, i) => {
      if (p.goals !== prev) { rank = i + 1; prev = p.goals; }
      const t = L.teams.get(p.teamId);
      const games = p.apps != null ? `, ${p.apps} ${p.apps === 1 ? 'match' : 'matches'}` : '';
      return `<li class="${rank === 1 ? 'is-top' : ''}">
        <span class="sc-rank">${rank}</span>
        <span><span class="sc-name">${esc(p.name)}</span><span class="sc-team">${kit(t, true)}<span>${esc(p.team)}${games}</span></span></span>
        <span class="sc-goals" aria-label="${p.goals} goals">${p.goals}</span>
      </li>`;
    }).join('');
    const more = all.length > SCORERS_SHORT
      ? `<button class="btn ghost more" type="button" id="more-scorers">${state.allScorers[key] ? 'Show only the top ' + SCORERS_SHORT : 'Show all ' + all.length + ' scorers'}</button>` : '';
    return `<ol class="sc">${items}</ol>${more}<p class="note">Goals scored in this competition this season. Own goals do not count for the scorer.</p>`;
  }

  function render() {
    const key = state.league, L = store[key];
    document.body.dataset.view = state.view;
    document.body.dataset.tab = EXTRA[key] ? key : 'scores';
    document.body.dataset.kind = EXTRA[key] ? 'extra' : 'scores';
    for (const b of $('tabs').children) { const on = b.dataset.league === key; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; }
    for (const b of $('views').children) b.setAttribute('aria-selected', b.dataset.view === state.view);
    if (EXTRA[key]) {
      $('updated').textContent = '';
      paint('notice', '');
      const page = EXTRA[key]();
      if (page) page.render(state.sub);
      return;
    }

    const upd = $('updated');
    if (!L || !L.loaded) upd.textContent = '';
    else if (L.loading) upd.textContent = 'Checking for new scores';
    else if (L.source === 'saved') upd.textContent = 'Saved scores';
    else if (L.liveFailed) upd.textContent = 'Could not update. Scores from ' + TIME_FMT.format(L.updated);
    else upd.textContent = 'Updated ' + TIME_FMT.format(L.updated);

    let notice = '';
    if (L && L.loaded && L.source === 'saved' && L.liveFailed && !L.loading) {
      const when = L.savedAt ? `${DAY_FMT.format(L.savedAt)} at ${TIME_FMT.format(L.savedAt)}` : 'an earlier day';
      notice = `<p class="warn">Live scores did not load, so these are the scores saved on ${esc(when)}. <button class="btn ghost" type="button" data-retry>Try again</button></p>`;
    }
    paint('notice', notice);

    if (!L || (L.loading && !L.loaded)) {
      const wait = `<div class="state"><p>Getting the scores</p></div>`;
      paint('matches', wait); paint('table', wait); paint('scorers', wait);
      return;
    }
    if (!L.loaded) {
      const fail = `<div class="state"><p>The scores did not load. Check the internet connection, then try again.</p><p><button class="btn" type="button" data-retry>Try again</button></p></div>`;
      paint('matches', fail); paint('table', fail); paint('scorers', fail);
      return;
    }
    paint('matches', matchesHTML(L, key));
    paint('table', tableHTML(L, key));
    paint('scorers', scorersHTML(L, key));
  }

  /* ---------------- moving around ---------------- */
  function toTop() {
    const y = document.querySelector('.bar').getBoundingClientRect().top + window.scrollY;
    if (window.scrollY > y) window.scrollTo(0, y);
  }
  function saveHash() {
    const h = EXTRA[state.league]
      ? '#' + state.league + (state.sub ? '/' + state.sub : '')
      : '#' + state.league + (state.view !== 'matches' ? '/' + state.view : '');
    if (location.hash !== h) history.replaceState(null, '', h);
  }
  function readHash() {
    const parts = location.hash.replace(/^#/, '').split('/'), lg = parts[0], view = parts[1];
    if (EXTRA[lg]) { state.league = lg; state.sub = parts.slice(1).join('/'); return; }
    if (LEAGUES.some(x => x.key === lg)) state.league = lg;
    if (VIEWS.includes(view)) state.view = view;
  }
  function show(change) {
    Object.assign(state, change);
    saveHash();
    if (EXTRA[state.league]) { render(); return; }
    const L = store[state.league];
    if (!L || (!L.loaded && !L.loading)) load(state.league); else render();
  }

  $('season').textContent = `${SEASON}–${String((SEASON + 1) % 100).padStart(2, '0')} season`;
  $('tabs').innerHTML = TABS.map(l => `<button class="tab" role="tab" type="button" data-league="${l.key}"><span class="t-full">${esc(l.name)}</span><span class="t-short">${esc(l.short)}</span></button>`).join('');

  $('tabs').addEventListener('click', e => {
    const b = e.target.closest('[data-league]');
    if (b && (b.dataset.league !== state.league || state.sub)) { show({ league: b.dataset.league, sub: '' }); toTop(); }
  });
  $('tabs').addEventListener('keydown', e => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const i = TABS.findIndex(l => l.key === state.league);
    const next = TABS[(i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length].key;
    show({ league: next, sub: '' });
    $('tabs').querySelector(`[data-league="${next}"]`).focus();
  });
  $('views').addEventListener('click', e => {
    const b = e.target.closest('[data-view]');
    if (b && b.dataset.view !== state.view) { show({ view: b.dataset.view }); toTop(); }
  });
  $('refresh').addEventListener('click', () => { if (!EXTRA[state.league]) load(state.league); });

  document.addEventListener('click', e => {
    const mode = e.target.closest('[data-mode]');
    if (mode) { show({ mode: mode.dataset.mode }); return; }
    const team = e.target.closest('#table [data-team]');
    if (team) {
      const id = team.dataset.team;
      state.team[state.league] = state.team[state.league] === id ? '' : id;
      show({ view: 'matches', mode: 'results' });
      toTop();
      return;
    }
    if (e.target.closest('#more-scorers')) { state.allScorers[state.league] = !state.allScorers[state.league]; render(); return; }
    if (e.target.closest('[data-retry]') && !EXTRA[state.league]) load(state.league);
  });
  document.addEventListener('change', e => {
    if (e.target.id === 'team-pick') { state.team[state.league] = e.target.value; render(); }
  });
  window.addEventListener('hashchange', () => { readHash(); show({}); if (EXTRA[state.league]) toTop(); });

  // While a match is on (or about to start), look for new goals every minute.
  setInterval(() => {
    if (document.hidden) return;
    const L = store[state.league];
    if (!L || !L.loaded || L.loading) return;
    const now = Date.now();
    const busy = L.matches.some(m => m.state === 'in' || (m.state === 'pre' && m.timeValid && m.ts < now + 5 * 60e3 && m.ts > now - 4 * 3600e3));
    if (busy && (L.source === 'live' || now - L.tried > 5 * 60e3)) load(state.league, { light: true });
  }, 60000);
  // Coming back to the page after a while: fetch again.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    const L = store[state.league];
    if (!L || !L.loaded || L.loading) return;
    const age = Date.now() - L.tried;
    if (age > 5 * 60e3) load(state.league, { light: age < 30 * 60e3 });
  });

  readHash();
  show({});
})();
