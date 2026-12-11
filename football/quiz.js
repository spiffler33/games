/* Match Centre quiz corner.

   Two games:
     1. Win the World Cup balls. 23 quizzes of 10 questions, one for each World Cup
        ball from 1930 to 2026. Seven right wins the ball. Win all 23 to earn a star,
        then the cabinet empties and it starts again.
     2. Which footballer are you? A few questions with no right answers, then the
        footballer you play like, the club that would sign you and the country that
        would call you up.

   Questions are built fresh for every quiz from quiz-data.js (written by hand) and
   quiz-players.js (today's squads). Progress is saved on this device only.          */
(() => {
  'use strict';

  const D = window.FootballQuizData;
  const KEY = 'matchcentre.quiz.v1';
  const PER = 10, PASS = 7, TOTAL = D.balls.length;
  const POS = { F: 'forward', M: 'midfielder', D: 'defender', G: 'goalkeeper' };
  const WITH_THE = new Set(['USA', 'Netherlands', 'Ivory Coast', 'Czech Republic', 'Soviet Union']);
  const YES = ['Yes.', 'Right.', 'Spot on.', 'Exactly.', 'Goal!'];
  const REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------------- saved on this device only ---------------- */
  const blank = () => ({ best: {}, stars: 0, seen: [], scout: null });
  let S = (() => {
    try {
      const j = JSON.parse(localStorage.getItem(KEY) || '{}') || {};
      return { best: j.best && typeof j.best === 'object' ? j.best : {}, stars: j.stars | 0, seen: Array.isArray(j.seen) ? j.seen : [], scout: j.scout || null };
    } catch (e) { return blank(); }
  })();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* private mode: play on without saving */ } };

  /* ---------------- small helpers ---------------- */
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const the = c => (WITH_THE.has(c) ? 'the ' : '') + c;
  const won = k => (S.best[k] || 0) >= PASS;
  const wonCount = () => D.balls.filter((_, k) => won(k)).length;
  const nextBall = () => D.balls.findIndex((_, k) => !won(k));
  const levelOf = k => k < 8 ? 1 : k < 16 ? 2 : 3;      // later balls ask harder questions
  const longDate = iso => { const d = new Date(iso + 'T00:00:00Z'); return isFinite(d) ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d) : iso; };

  /* ---------------- the ball picture ----------------
     One plain football shape for all 23, in a different colour each. These are
     tokens to collect, not drawings of the real balls.                            */
  const BALL = (() => {
    const pt = (r, deg) => { const a = deg * Math.PI / 180; return [(24 + r * Math.cos(a)).toFixed(2), (24 + r * Math.sin(a)).toFixed(2)]; };
    const angles = [-90, -18, 54, 126, 198];
    let s = '<circle class="b-skin" cx="24" cy="24" r="21"/>' +
      '<polygon class="b-patch" points="' + angles.map(a => pt(8.5, a).join(',')).join(' ') + '"/>';
    for (const a of angles) {
      const [x1, y1] = pt(8.5, a), [x2, y2] = pt(14.5, a), l = pt(21, a - 23), r = pt(21, a + 23);
      s += `<line class="b-seam" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>` +
        `<path class="b-patch" d="M${x2},${y2} L${l.join(',')} A21 21 0 0 1 ${r.join(',')} Z"/>`;
    }
    return s + '<circle class="b-ring" cx="24" cy="24" r="21"/>';
  })();
  const ballColour = k => `hsl(${(k * 47 + 150) % 360} 60% 36%)`;
  const ball = (k, on, cls) => `<svg class="ball${on ? '' : ' is-off'}${cls ? ' ' + cls : ''}" viewBox="0 0 48 48" style="--ball:${ballColour(k)}" aria-hidden="true">${BALL}</svg>`;

  /* ---------------- building a quiz ---------------- */
  function tierPick(list, lv, used) {
    const r = Math.random();
    const want = lv === 1 ? 1 : lv === 2 ? (r < 0.65 ? 2 : 1) : (r < 0.5 ? 3 : r < 0.85 ? 2 : 1);
    let pool = list.filter(p => p.t === want && !used.has(p.n));
    if (!pool.length) pool = list.filter(p => p.t <= lv && !used.has(p.n));
    if (!pool.length) pool = list.filter(p => !used.has(p.n));
    const p = pick(pool);
    used.add(p.n);
    return p;
  }

  // Three wrong answers: never anyone who also fits the clue, and near misses first.
  function wrongPlayers(list, P, lv, fits, near) {
    const cands = shuffle(list.filter(x => x.n !== P.n && x.t <= Math.max(lv, P.t) && !fits(x)));
    const out = [];
    for (const test of near) { const x = cands.find(c => !out.includes(c) && test(c)); if (x) out.push(x); }
    for (const c of cands) { if (out.length >= 3) break; if (!out.includes(c)) out.push(c); }
    return out.slice(0, 3);
  }
  const answers = (right, wrong) => shuffle([{ t: right, ok: true }].concat(wrong.map(t => ({ t, ok: false }))));
  const clueList = lines => '<p class="q-lead">Who am I?</p><ul class="clues">' + lines.map(l => '<li>' + esc(l) + '</li>').join('') + '</ul>';

  function whoNow(lv, used) {
    const P = tierPick(D.players, lv, used);
    const wrong = wrongPlayers(D.players, P, lv, x => x.k === P.k && x.c === P.c,
      [x => x.k === P.k, x => x.c === P.c, x => x.p === P.p]);
    const lines = [`I am a ${POS[P.p]}.`, `My national team is ${the(P.c)}.`, `My club is ${P.k}.`];
    if (P.j != null) lines.push(`My shirt number is ${P.j}.`);
    return { html: clueList(lines), opts: answers(P.n, wrong.map(x => x.n)),
      why: P.f || `${P.n} is a ${POS[P.p]} for ${P.k} and ${the(P.c)}.` };
  }

  function whoIcon(lv, used) {
    const P = tierPick(D.icons, lv, used), club = P.k[0];
    const wrong = wrongPlayers(D.icons, P, lv, x => x.c === P.c && x.k.includes(club),
      [x => x.k.includes(club), x => x.c === P.c, x => x.p === P.p]);
    const lines = ['I am an icon of the game.', `I was a ${POS[P.p]}.`, `My national team was ${the(P.c)}.`, `My club was ${club}.`];
    return { html: clueList(lines), opts: answers(P.n, wrong.map(x => x.n)), why: P.f };
  }

  function whichClub(lv, used) {
    const P = tierPick(D.players, lv, used);
    const count = {};
    for (const x of D.players) count[x.k] = (count[x.k] || 0) + 1;
    const big = Object.keys(count).filter(c => count[c] >= 2 && c !== P.k);
    return { html: `<p class="q-text">Which club does ${esc(P.n)} play for?</p>`, opts: answers(P.k, shuffle(big).slice(0, 3)),
      why: (P.j != null ? `${P.n} wears number ${P.j} for ${P.k}. ` : '') + (P.f || '') };
  }

  function whichNation(lv, used) {
    const icon = Math.random() < 0.4;
    const P = tierPick(icon ? D.icons : D.players, lv, used);
    const count = {};
    for (const x of D.players.concat(D.icons)) count[x.c] = (count[x.c] || 0) + 1;
    const big = Object.keys(count).filter(c => count[c] >= 3 && c !== P.c);
    return { html: `<p class="q-text">Which national team ${icon ? 'did' : 'has'} ${esc(P.n)} ${icon ? 'play' : 'played'} for?</p>`,
      opts: answers(P.c, shuffle(big).slice(0, 3)),
      why: P.f || `${P.n} ${icon ? 'played' : 'has played'} for ${the(P.c)}.` };
  }

  // World Cup questions: ones not yet seen in this round of 23 come first.
  function worldCup(lv, n) {
    const pool = D.wc.filter(q => q.lv <= lv + 1);
    let fresh = pool.filter(q => !S.seen.includes(q.id));
    if (fresh.length < n) { S.seen = S.seen.filter(id => !pool.some(q => q.id === id)); fresh = pool; }
    const chosen = shuffle(fresh).sort((a, b) => Math.abs(a.lv - lv) - Math.abs(b.lv - lv)).slice(0, n);
    for (const q of chosen) S.seen.push(q.id);
    save();
    return chosen.map(q => ({ html: `<p class="q-text">${esc(q.q)}</p>`, opts: answers(q.o[0], q.o.slice(1)), why: q.why }));
  }

  function buildQuiz(k) {
    const lv = levelOf(k), used = new Set();
    const items = worldCup(lv, 3);
    for (const kind of ['now', 'now', 'now', 'icon', 'icon', 'club', 'nation']) {
      items.push(kind === 'now' ? whoNow(lv, used) : kind === 'icon' ? whoIcon(lv, used) : kind === 'club' ? whichClub(lv, used) : whichNation(lv, used));
    }
    return shuffle(items).slice(0, PER);
  }

  /* ---------------- screens ---------------- */
  let Q = null;      // the quiz being played
  let C = null;      // the "which footballer" game being played
  let path = '';

  const title = k => `${D.balls[k].name}, ${D.balls[k].y}`;

  function viewHome() {
    const n = wonCount(), nb = nextBall();
    const cells = D.balls.map((b, k) =>
      `<li><a class="cell${won(k) ? ' is-won' : ''}" href="#quiz/ball/${k}" aria-label="${esc(b.name)}, ${b.y}, ${won(k) ? 'won' : 'not won yet'}">${ball(k, won(k))}<span>${b.y}</span></a></li>`).join('');
    const stars = S.stars ? `<p class="stars" aria-label="${S.stars} World Cup ${S.stars === 1 ? 'star' : 'stars'}">${'★'.repeat(Math.min(S.stars, 12))}<small>${S.stars === 1 ? '1 star' : S.stars + ' stars'}</small></p>` : '';
    const main = nb === -1
      ? `<div class="done"><p class="done-big">All 23 balls are yours!</p><p>Teams wear a star on their shirt for every World Cup they win. You have earned one for winning every ball.</p>
         <button class="btn" type="button" data-act="collect">Collect my star and start again</button></div>`
      : `<a class="btn big" href="#quiz/ball/${nb}/play">Play for ball ${nb + 1}: ${esc(title(nb))}</a>`;
    const sc = S.scout;
    const scout = sc
      ? `<p>You play like <b>${esc(sc.player)}</b>. <b>${esc(sc.club)}</b> would sign you, and <b>${esc(sc.country)}</b> would call you up.</p>
         <a class="btn ghost" href="#quiz/scout">Ask again</a>`
      : `<p>${D.scout.questions.length} questions about how you play. At the end: the footballer you play like, the club that would sign you and the country that would call you up.</p>
         <a class="btn" href="#quiz/scout">Find out</a>`;
    return `<div class="qz">
      <section class="qz-card">
        <h2>Win all 23 World Cup balls</h2>
        <p>There have been 23 World Cups, and every one had its own ball. Each quiz has ${PER} questions. Get ${PASS} right and that ball is yours.</p>
        <p class="tally"><b>${n}</b> of ${TOTAL} won</p>${stars}
        ${main}
        <ol class="cabinet">${cells}</ol>
        <p class="note">Tap any ball to play for it. Win all 23 to earn a star, then start again.</p>
      </section>
      <section class="qz-card">
        <h2>Which footballer are you?</h2>
        ${scout}
      </section>
      <p class="note">Clubs and shirt numbers are from squad lists on ${esc(longDate(D.playersAsOf))}. Your balls and stars are saved on this device only.</p>
      <p class="qz-foot"><button type="button" class="linkish" data-act="reset">Clear my balls and stars</button></p>
    </div>`;
  }

  function viewBall(k) {
    const b = D.balls[k], best = S.best[k] || 0, nb = nextBall();
    const body = won(k)
      ? `<dl class="story"><div><dt>World Cup</dt><dd>${esc(b.host)}, ${b.y}</dd></div><div><dt>World champions</dt><dd>${esc(b.champ)}</dd></div></dl>
         <p>${esc(b.fact)}</p>
         <p class="note">You won this ball. Your best score is ${best} out of ${PER}.</p>
         <div class="row">${nb !== -1 ? `<a class="btn" href="#quiz/ball/${nb}/play">Play for ball ${nb + 1}</a>` : ''}<a class="btn ghost" href="#quiz/ball/${k}/play">Play this quiz again</a></div>`
      : `<p>The ball of the ${b.y} World Cup in ${esc(b.host)}.</p>
         <p>${PER} questions. Get ${PASS} right to win this ball and open its story.${best ? ` Your best so far is ${best}.` : ''}</p>
         <div class="row"><a class="btn" href="#quiz/ball/${k}/play">${best ? 'Try again' : 'Start the quiz'}</a></div>`;
    return `<div class="qz"><p class="crumb"><a href="#quiz">All the balls</a></p>
      <section class="qz-card"><div class="ball-top">${ball(k, won(k), 'big')}<div><p class="eyebrow">Ball ${k + 1} of ${TOTAL}</p><h2>${esc(b.name)}</h2></div></div>${body}</section></div>`;
  }

  function viewQuiz() {
    if (Q.done) return viewScore();
    const it = Q.items[Q.i], answered = Q.picked !== null;
    const pips = Q.items.map((_, i) => `<i class="pip${i < Q.marks.length ? (Q.marks[i] ? ' is-yes' : ' is-no') : i === Q.i ? ' is-now' : ''}"></i>`).join('');
    const opts = it.opts.map((o, i) => {
      const cls = !answered ? '' : o.ok ? ' is-right' : i === Q.picked ? ' is-wrong' : ' is-dim';
      return `<button type="button" class="opt${cls}" data-act="pick" data-i="${i}"${answered ? ' disabled' : ''}><span class="opt-key" aria-hidden="true">${'ABCD'.charAt(i)}</span><span>${esc(o.t)}</span></button>`;
    }).join('');
    let after = '';
    if (answered) {
      const ok = it.opts[Q.picked].ok, right = it.opts.find(o => o.ok).t;
      after = `<div class="after" id="qz-after" tabindex="-1">
        <p class="verdict ${ok ? 'is-yes' : 'is-no'}">${ok ? YES[Q.i % YES.length] : 'Not this time. It was: ' + esc(right) + '.'}</p>
        ${it.why ? `<p>${esc(it.why)}</p>` : ''}
        <button type="button" class="btn" data-act="next">${Q.i + 1 < Q.items.length ? 'Next question' : 'See my score'}</button></div>`;
    }
    return `<div class="qz"><section class="qz-card" aria-live="polite">
      <div class="quiz-top"><span>Ball ${Q.k + 1}: ${esc(title(Q.k))}</span><span>${Q.i + 1} of ${Q.items.length}</span></div>
      <div class="pips" aria-hidden="true">${pips}</div>
      ${it.html}
      <div class="opts">${opts}</div>${after}
    </section><p class="qz-foot"><a class="linkish" href="#quiz/ball/${Q.k}">Leave the quiz</a></p></div>`;
  }

  function finishQuiz() {
    const got = Q.marks.filter(Boolean).length, had = won(Q.k);
    Q.done = true; Q.got = got;
    if (got > (S.best[Q.k] || 0)) S.best[Q.k] = got;
    Q.newBall = !had && won(Q.k);
    save();
  }

  function viewScore() {
    const k = Q.k, b = D.balls[k], got = Q.got, nb = nextBall();
    let msg;
    if (got === PER) msg = 'A perfect ten. Not one wrong.';
    else if (got >= PASS) msg = 'That is a win.';
    else if (got >= 4) msg = `So close. You need ${PASS}, and you were ${PASS - got} away. The questions change every time, so have another go.`;
    else msg = `You need ${PASS} to win the ball. The questions change every time, so have another go.`;
    let prize = '';
    if (Q.newBall) {
      prize = `<div class="prize">${ball(k, true, 'big')}<div><p class="eyebrow">New ball won</p><h3>${esc(b.name)}</h3></div></div>
        <dl class="story"><div><dt>World Cup</dt><dd>${esc(b.host)}, ${b.y}</dd></div><div><dt>World champions</dt><dd>${esc(b.champ)}</dd></div></dl>
        <p>${esc(b.fact)}</p>`;
    } else if (won(k)) prize = `<p class="note">You already hold this ball.</p>`;
    const last = nb === -1;
    const buttons = got >= PASS
      ? (last ? `<a class="btn" href="#quiz">That is all 23! Go and collect your star</a>`
              : `<a class="btn" href="#quiz/ball/${nb}/play">Play for ball ${nb + 1}: ${esc(title(nb))}</a>`) +
        `<a class="btn ghost" href="#quiz">See all my balls</a>`
      : `<button type="button" class="btn" data-act="again">Try again</button><a class="btn ghost" href="#quiz">See all my balls</a>`;
    return `<div class="qz"><section class="qz-card">
      <div class="quiz-top"><span>Ball ${k + 1}: ${esc(title(k))}</span></div>
      <p class="score">${got}<small> out of ${PER}</small></p>
      <p>${msg}</p>${prize}
      <div class="row">${buttons}</div></section></div>`;
  }

  /* ---------------- which footballer are you? ---------------- */
  function bestMatch(list, traits) {
    let top = -1, tied = [];
    for (const x of list) {
      let sum = 0, size = 0;
      for (const t in x.w) { sum += x.w[t] * (traits[t] || 0); size += x.w[t] * x.w[t]; }
      const score = sum / Math.sqrt(size);       // how closely the answers point the same way as this profile
      if (score > top + 1e-9) { top = score; tied = [x]; } else if (Math.abs(score - top) <= 1e-9) tied.push(x);
    }
    return pick(tied);
  }

  function viewScout() {
    const T = D.scout;
    if (C.result) {
      const r = C.result;
      return `<div class="qz"><p class="crumb"><a href="#quiz">Back to the quiz page</a></p><section class="qz-card">
        <p class="eyebrow">Your scouting report</p>
        <div class="report"><div><p class="rep-k">You play like</p><h2>${esc(r.player.n)}</h2><p>${esc(r.player.line)}</p></div>
        <div><p class="rep-k">The club that would sign you</p><h2>${esc(r.club.n)}</h2><p>${esc(r.club.line)}</p></div>
        <div><p class="rep-k">The country that would call you up</p><h2>${esc(r.country.n)}</h2><p>${esc(r.country.line)}</p></div></div>
        <p class="note">This one is just for fun. Answer differently and the report changes.</p>
        <div class="row"><button type="button" class="btn" data-act="scout-again">Ask again</button><a class="btn ghost" href="#quiz">Back to the balls</a></div>
      </section></div>`;
    }
    const q = T.questions[C.i];
    const opts = q.o.map((o, i) => `<button type="button" class="opt" data-act="scout-pick" data-i="${i}"><span class="opt-key" aria-hidden="true">${'ABCDEF'.charAt(i)}</span><span>${esc(o[0])}</span></button>`).join('');
    return `<div class="qz"><section class="qz-card" aria-live="polite">
      <div class="quiz-top"><span>Which footballer are you?</span><span>${C.i + 1} of ${T.questions.length}</span></div>
      <p class="note">There are no right answers. Pick the one that sounds most like you.</p>
      <p class="q-text">${esc(q.q)}</p><div class="opts">${opts}</div>
    </section><p class="qz-foot"><a class="linkish" href="#quiz">Back to the quiz page</a></p></div>`;
  }

  function scoutPick(i) {
    const add = D.scout.questions[C.i].o[i][1];
    for (const t in add) C.traits[t] = (C.traits[t] || 0) + add[t];
    C.i++;
    if (C.i >= D.scout.questions.length) {
      C.result = { player: bestMatch(D.scout.players, C.traits), club: bestMatch(D.scout.clubs, C.traits), country: bestMatch(D.scout.countries, C.traits) };
      S.scout = { player: C.result.player.n, club: C.result.club.n, country: C.result.country.n };
      save();
    }
  }

  /* ---------------- drawing and routing ---------------- */
  function draw() {
    const el = $('quiz-root');
    if (!el) return;
    const p = path.split('/').filter(Boolean);
    const k = p[0] === 'ball' && /^\d+$/.test(p[1] || '') && +p[1] < TOTAL ? +p[1] : -1;
    let html;
    if (k !== -1 && p[2] === 'play') {
      if (!Q || Q.k !== k) Q = { k, items: buildQuiz(k), i: 0, marks: [], picked: null, done: false };
      C = null; html = viewQuiz();
    } else if (p[0] === 'scout') {
      if (!C) C = { i: 0, traits: {}, result: null };
      Q = null; html = viewScout();
    } else {
      Q = null; C = null; html = k !== -1 ? viewBall(k) : viewHome();
    }
    el.innerHTML = html;
  }

  function showAfter() {
    const a = $('qz-after');
    if (!a) return;
    try { a.focus({ preventScroll: true }); } catch (e) { /* older browsers */ }
    a.scrollIntoView({ block: 'nearest', behavior: REDUCED ? 'auto' : 'smooth' });
  }
  function toTop() {
    const bar = document.querySelector('.bar');
    if (!bar) return;
    const y = bar.getBoundingClientRect().top + window.scrollY;
    if (window.scrollY > y) window.scrollTo(0, y);
  }

  document.addEventListener('click', e => {
    const el = e.target.closest ? e.target.closest('#quiz-root [data-act]') : null;
    if (!el) return;
    const act = el.getAttribute('data-act'), i = +el.getAttribute('data-i');
    if (act === 'pick' && Q && Q.picked === null) {
      Q.picked = i; Q.marks.push(Q.items[Q.i].opts[i].ok);
      draw(); showAfter();
    } else if (act === 'next' && Q) {
      Q.i++; Q.picked = null;
      if (Q.i >= Q.items.length) finishQuiz();
      draw(); toTop();
    } else if (act === 'again' && Q) {
      Q = null; draw(); toTop();
    } else if (act === 'scout-pick' && C) {
      scoutPick(i); draw(); toTop();
    } else if (act === 'scout-again') {
      C = null; draw(); toTop();
    } else if (act === 'collect' && nextBall() === -1) {
      S.stars += 1; S.best = {}; S.seen = []; save(); draw(); toTop();
    } else if (act === 'reset') {
      if (el.getAttribute('data-sure')) { const keep = S.scout; S = blank(); S.scout = keep; save(); draw(); }
      else { el.setAttribute('data-sure', '1'); el.textContent = 'Tap once more to clear everything'; }
    }
  });

  window.FootballQuiz = {
    // Called by app.js whenever the Quiz tab is showing. sub is the part of the address after "#quiz/".
    render(sub) { path = sub || ''; draw(); },
  };
})();
