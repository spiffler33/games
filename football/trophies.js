/* Match Centre trophy finder.

   Type a player, a club, a country or a World Cup and see what they have won.

   Nothing here is written by hand. The page asks Wikipedia, live, in three steps:
     1. search for the name, keeping only footballers, football clubs, national
        teams and World Cups;
     2. find the "Honours" section of the chosen page (or, for a World Cup, the
        facts box at the top);
     3. tidy that section into plain lists and show it, with a link to the source.
   So it works for any name Wikipedia knows, and it is as up to date as Wikipedia. */
(() => {
  'use strict';

  const API = 'https://en.wikipedia.org/w/api.php';
  const D = window.FootballQuizData || {};
  const SHOW_FIRST = 12;                    // long lists start folded to this many lines
  // Finishing second or third is worth showing, but it is not a trophy: its number is drawn in grey, not gold.
  const NEAR = /runners?[- ]up|finalists?\b|(third|fourth|3rd|4th|2nd|second)[- ]place|(silver|bronze) medal/i;
  const KINDS = { p: 'Player', c: 'Club', n: 'Country', w: 'World Cup' };
  const TRY = [
    ['p', 'Lionel Messi', 'Messi'], ['p', 'Pelé', 'Pelé'], ['p', 'Luka Modrić', 'Modrić'], ['p', 'Cristiano Ronaldo', 'Ronaldo'],
    ['c', 'Real Madrid CF', 'Real Madrid'], ['c', 'FC Barcelona', 'Barcelona'],
    ['n', 'Brazil national football team', 'Brazil'], ['n', 'Spain national football team', 'Spain'],
    ['w', '2022 FIFA World Cup', '2022 World Cup'], ['w', '2026 FIFA World Cup', '2026 World Cup'],
  ];
  // Rows worth showing from the facts box of a tournament page, in this order.
  const CUP_ROWS = ['Champions', 'Runners-up', 'Third place', 'Fourth place', 'Top scorer(s)', 'Best player(s)', 'Best young player',
    'Best goalkeeper', 'Fair play award', 'Host country', 'Host countries', 'Dates', 'Teams', 'Matches played', 'Goals scored'];
  const PERSONAL = /^(individual|personal|awards?|orders?|decorations?|records?|state honou?rs|distinctions?|other|others|special awards?)\b/i;
  const HONOURS = /^(honou?rs|career honou?rs|honou?rs and achievements|honou?rs and awards|achievements|titles|trophies|awards and honou?rs)\b/i;

  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const tidy = s => String(s || '').replace(/[    ]/g, ' ').replace(/\s+/g, ' ').replace(/\s+([,.;:)\]])/g, '$1').replace(/([(\[])\s+/g, '$1').trim();
  const plainTitle = t => t.replace(/\s*\([^)]*\)$/, '');          // "Rodri (footballer, born 1996)" -> "Rodri"
  const toHash = (kind, title) => '#trophies/' + kind + '/' + encodeURIComponent(title.replace(/ /g, '_'));

  /* ---------------- asking Wikipedia ---------------- */
  const cache = new Map();
  async function wiki(params) {
    const url = API + '?' + new URLSearchParams(Object.assign({ format: 'json', origin: '*' }, params)).toString();
    if (cache.has(url)) return cache.get(url);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 15000);
    try {
      const res = await fetch(url, { signal: ctl.signal });
      if (res.status === 429) { const e = new Error('busy'); e.busy = true; throw e; }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const json = await res.json();
      if (json.error) { const e = new Error(json.error.code || 'error'); e.missing = /missing|invalid/.test(json.error.code || ''); throw e; }
      cache.set(url, json);
      return json;
    } finally {
      clearTimeout(timer);
    }
  }

  // What kind of thing is this page? Anything that is not football is thrown away.
  function kindOf(title, desc) {
    const d = (desc || '').toLowerCase();
    if (/^\d{4} fifa (women's )?world cup$/i.test(title)) return 'w';
    if (/american football|australian rules|gaelic|rugby|canadian football|futsal|beach soccer|video game|\bfilm\b|\bseason\b|rivalry|\bderby\b|stadium|training ground|academy|supporters/.test(d)) return '';
    if (/^(history|list|lists|timeline|records|statistics|career|outline) of\b|\b(season|rivalry|in european football|in international football|records and statistics|league record)\b/i.test(title)) return '';
    if (/national (association |under-\d+ )?(football|soccer) team/.test(d) || /national (under-\d+ )?(football|soccer) team$/i.test(title)) return 'n';
    if (/(football|soccer) (club|team)|sports club/.test(d) || /\b(f\.?c\.?|c\.?f\.?|a\.?f\.?c\.?)$/i.test(title)) return 'c';
    if (/football(er| player| manager| coach)|soccer (player|coach)/.test(d)) return 'p';
    return '';
  }

  async function search(q) {
    const found = [];
    const year = (q.match(/\b(19[3-9]\d|20\d\d)\b/) || [])[1];
    const cup = year && (D.balls || []).find(b => String(b.y) === year);
    const rest = q.replace(year || '', ' ').replace(/\b(the|fifa|world|cup|wc|football|soccer|mens|men's)\b/gi, ' ').trim();
    if (cup && (/world|cup|wc/i.test(q) || !rest)) {
      found.push({ kind: 'w', title: year + ' FIFA World Cup', desc: 'The World Cup held in ' + cup.host });
      if (!rest) return found;
    }
    const j = await wiki({ action: 'query', generator: 'search', gsrsearch: q + ' football', gsrlimit: '10', prop: 'description' });
    const pages = Object.values((j.query && j.query.pages) || {}).sort((a, b) => (a.index || 0) - (b.index || 0));
    for (const p of pages) {
      const kind = kindOf(p.title, p.description);
      if (kind && !found.some(f => f.title === p.title)) found.push({ kind, title: p.title, desc: p.description || '' });
    }
    return found;
  }

  /* ---------------- tidying Wikipedia's HTML ----------------
     The section arrives as HTML. It is read into a throwaway document, never put on
     the page as it is: only plain text is taken out of it, into a simple list of
     blocks (headings, labels, lists, tables, paragraphs).                           */
  const JUNK = 'style,link,script,sup.reference,.mw-editsection,.noprint,.hatnote,.navbox,.reflist,.mw-references-wrap,ol.references,' +
    'figure,img,.thumb,.sortkey,.mw-empty-elt,.shortdescription,.metadata,.ambox,.side-box,.sistersitebox,.gallery,audio,video,.mw-cite-backlink,.reference-text';

  function parse(html) {
    const doc = new DOMParser().parseFromString(html || '', 'text/html');
    // Footnote keys under a table ("s = shared record", a colour swatch) mean nothing once the marks are gone.
    doc.querySelectorAll('li').forEach(li => {
      const first = li.firstChild;
      const key = first && first.nodeType === 1 && first.tagName === 'SUP' && !first.classList.contains('reference');
      if (key || li.querySelector('.legend')) li.remove();
    });
    doc.querySelectorAll('th').forEach(c => {
      const pic = !c.textContent.trim() && c.querySelector('img[alt]');
      if (pic && pic.getAttribute('alt').trim()) c.appendChild(doc.createTextNode(pic.getAttribute('alt')));
    });
    doc.querySelectorAll(JUNK + ',sup,.legend').forEach(n => n.remove());
    doc.querySelectorAll('br').forEach(n => n.replaceWith(doc.createTextNode(', ')));
    return doc.querySelector('.mw-parser-output') || doc.body;
  }
  const text = n => tidy(n.textContent).replace(/(,\s*)+$/, '').replace(/^(,\s*)+/, '').replace(/,(\s*,)+/g, ',').replace(/,\s*\(/g, ' (');

  function listItems(list) {
    const items = [];
    for (const li of list.children) {
      if (li.tagName !== 'LI') continue;
      const own = li.cloneNode(true);
      own.querySelectorAll('ul,ol,dl').forEach(n => n.remove());
      const kids = [];
      for (const sub of li.children) if (/^(UL|OL)$/.test(sub.tagName)) kids.push(...listItems(sub));
      const x = text(own);
      if (x || kids.length) items.push({ x, kids });
    }
    return items;
  }

  // A table as rows of plain-text cells, with cells that span rows or columns copied into every place they cover.
  function tableGrid(table) {
    const grid = [], carry = [];
    for (const tr of table.querySelectorAll('tr')) {
      if (tr.closest('table') !== table) continue;
      const row = [];
      let c = 0;
      const fill = () => { while (carry[c] && carry[c].left > 0) { row[c] = { x: carry[c].x, h: carry[c].h, again: true }; carry[c].left--; c++; } };
      for (const cell of tr.children) {
        if (!/^(TD|TH)$/.test(cell.tagName)) continue;
        fill();
        const own = cell.cloneNode(true);
        own.querySelectorAll('li').forEach(li => li.appendChild(own.ownerDocument.createTextNode(', ')));
        const x = text(own), h = cell.tagName === 'TH';
        const rs = Math.min(+cell.getAttribute('rowspan') || 1, 200), cs = Math.min(+cell.getAttribute('colspan') || 1, 30);
        for (let k = 0; k < cs; k++) { row[c] = { x, h, again: k > 0 }; if (rs > 1) carry[c] = { left: rs - 1, x, h }; c++; }
      }
      fill();
      if (row.some(cell => cell && cell.x)) grid.push(row);
    }
    return grid;
  }

  function blocks(root) {
    const out = [];
    const walk = el => {
      for (const n of el.children) {
        const tag = n.tagName;
        if (tag === 'DIV' && n.classList.contains('mw-heading')) { const h = n.querySelector('h2,h3,h4,h5,h6'); if (h && text(h)) out.push({ t: 'h', lv: +h.tagName[1], x: text(h) }); }
        else if (/^H[2-6]$/.test(tag)) { if (text(n)) out.push({ t: 'h', lv: +tag[1], x: text(n) }); }
        else if (tag === 'P') {
          const x = text(n);
          if (!x) continue;
          const bold = [...n.querySelectorAll('b')].map(text).join(' ');
          out.push(bold && tidy(bold).replace(/:$/, '') === x.replace(/:$/, '') ? { t: 'label', x: x.replace(/:$/, '') } : { t: 'p', x });
        }
        else if (tag === 'DL') {
          for (const d of n.children) {
            if (d.tagName === 'DT' && text(d)) out.push({ t: 'label', x: text(d).replace(/:$/, '') });
            else if (d.tagName === 'DD') { if (d.querySelector('ul,ol,table,dl')) walk(d); else if (text(d)) out.push({ t: 'p', x: text(d) }); }
          }
        }
        else if (tag === 'UL' || tag === 'OL') { const items = listItems(n); if (items.length) out.push({ t: 'list', items }); }
        else if (tag === 'TABLE') {
          if (n.classList.contains('infobox')) continue;
          // Some tables are only there to put lists side by side: read the lists, not the table.
          const layout = n.getAttribute('role') === 'presentation' || n.classList.contains('multicol') ||
            (!n.classList.contains('wikitable') && !n.querySelector('th') && n.querySelector('ul,ol,dl'));
          if (layout) { walk(n); continue; }
          const cap = n.querySelector('caption');
          const grid = tableGrid(n);
          if (grid.length) out.push({ t: 'table', cap: cap && !/honou?rs$/i.test(text(cap)) ? text(cap) : '', grid });
        }
        else if (/^(DIV|SECTION|BLOCKQUOTE|CENTER|TBODY|THEAD|TR|TD|TH|SPAN)$/.test(tag)) walk(n);
      }
    };
    walk(root);
    return out;
  }

  // "La Liga: 2004–05, 2005–06" -> name, the seasons, and how many (only when it can be counted for sure).
  function line(x) {
    const cut = x.indexOf(':');
    let name = x, rest = '';
    if (cut > 0 && cut < 90 && cut < x.length - 1) { name = x.slice(0, cut).trim(); rest = x.slice(cut + 1).trim(); }
    let count = null;
    const said = name.match(/^(.*\S)\s*\((\d{1,3})\)$/);                 // "Winners (36)"
    if (said) { name = said[1]; count = +said[2]; }
    else if (rest) {
      const parts = rest.replace(/\s+and\s+/g, ', ').split(/\s*,\s*/).filter(Boolean);
      if (parts.length && parts.every(p => /^\d{4}(?:[–-]\d{2,4})?(?:\s*\((?:shared|s)\))?$/i.test(p))) count = parts.length;
    }
    return { name, rest, count };
  }

  // Parts of an honours section that only repeat the lists (or explain footnotes) are left out,
  // and so is running text: the lists and tables are the trophies.
  const SKIP = /^(chronology|summary|notes?|references|footnotes|see also|sources?|external links)\b/i;
  const depth = b => b.t === 'h' ? b.lv : b.t === 'label' ? 9 : 99;
  function prune(bl) {
    const hasData = bl.some(b => b.t === 'list' || b.t === 'table');
    const out = [];
    let skipping = false, at = 0;
    for (const b of bl) {
      if (b.t === 'h' || b.t === 'label') {
        if (skipping && depth(b) > at) continue;
        skipping = SKIP.test(b.x); at = depth(b);
        if (!skipping) out.push(b);
      } else if (!skipping && !(b.t === 'p' && (hasData || /^cite error/i.test(b.x)))) out.push(b);
    }
    return out;
  }
  // A heading or label with nothing under it is dropped.
  function dropEmpty(bl) {
    return bl.filter((b, i) => {
      if (b.t !== 'h' && b.t !== 'label') return true;
      for (let j = i + 1; j < bl.length; j++) {
        if (depth(bl[j]) <= depth(b)) return false;
        if (bl[j].t !== 'h' && bl[j].t !== 'label') return true;
      }
      return false;
    });
  }

  // A player's blocks, split into what was won with a team and what was won alone.
  // "Individual" (as a heading or a label) starts the personal part. A label-started part lasts
  // until the next heading; a heading-started part also keeps the smaller headings beneath it.
  function splitPlayer(bl) {
    const team = [], own = [];
    const plain = x => /^individual( honou?rs| awards)?$/i.test(x);
    const starts = bl.filter(b => b.t === 'label' && plain(b.x)).length;
    let personal = false, lv = 0, ctx = '';
    for (const b of bl) {
      if (b.t === 'h') {
        if (b.lv <= 2) continue;
        if (personal && lv && b.lv > lv) { own.push(b); continue; }
        personal = PERSONAL.test(b.x); lv = personal ? b.lv : 0;
        if (!personal) { ctx = b.x; team.push(b); } else if (!plain(b.x)) own.push(b);
        continue;
      }
      if (b.t === 'label' && !personal && PERSONAL.test(b.x)) {
        personal = true; lv = 0;
        if (starts > 1 && ctx) own.push({ t: 'h', lv: 3, x: ctx });
        else if (!plain(b.x)) own.push(b);
        continue;
      }
      (personal ? own : team).push(b);
    }
    return { team: dropEmpty(team), own: dropEmpty(own) };
  }

  /* ---------------- drawing ---------------- */
  let foldId = 0;
  function itemHTML(it, deep) {
    const l = line(it.x);
    const kids = it.kids && it.kids.length ? `<ul class="tf-list tf-sub">${it.kids.map(k => itemHTML(k, true)).join('')}</ul>` : '';
    return `<li${deep ? ' class="is-sub"' : ''}><div class="tf-line"><span class="tf-name">${esc(l.name)}</span>${l.count != null ? `<span class="tf-count${NEAR.test(l.name) ? ' is-near' : ''}" aria-label="${l.count} times">${l.count}</span>` : ''}</div>${l.rest ? `<p class="tf-years">${esc(l.rest)}</p>` : ''}${kids}</li>`;
  }
  function listHTML(items) {
    const id = 'tf-fold-' + (++foldId);
    const more = items.length > SHOW_FIRST + 2;
    const shown = more ? items.slice(0, SHOW_FIRST) : items;
    return `<ul class="tf-list">${shown.map(i => itemHTML(i)).join('')}</ul>` +
      (more ? `<ul class="tf-list" id="${id}" hidden>${items.slice(SHOW_FIRST).map(i => itemHTML(i)).join('')}</ul><button type="button" class="btn ghost tf-more" data-act="unfold" data-id="${id}">Show all ${items.length}</button>` : '');
  }
  function tableHTML(b) {
    const same = r => r.every(c => c && c.x === r[0].x);
    const isHead = r => r.length > 1 && r.every(c => c && c.h) && !same(r);
    let head = null;
    const rows = [];
    for (const r of b.grid) {
      if (!head && isHead(r)) { head = r.map(c => c.x); continue; }
      if (head && isHead(r) && r.map(c => c.x).join('|') === head.join('|')) continue;      // the header row again
      rows.push(r);
    }
    const medal = h => /^(1st|gold)/i.test(h) ? 'Winners' : /^(2nd|silver)/i.test(h) ? 'Runners-up' : /^(3rd|bronze)/i.test(h) ? 'Third place' : h;
    if (head) head = head.map(medal);
    const find = re => head ? head.findIndex(h => re.test(h)) : -1;
    const iName = Math.max(find(/competitions?|honou?rs?|troph(y|ies)|tournaments?|events?|^titles?$|cups?$/i), head ? 0 : -1);
    const iCount = find(/^(titles|winners?|wins|won|champions?|no\.? of titles)$/i), iType = find(/^(type|level|category|region)$/i);
    const blank = x => !x || /^[0\-–—]$/.test(x);
    let html = (b.cap ? `<p class="tf-cap">${esc(b.cap)}</p>` : '') + '<ul class="tf-list">';
    const label = x => { html += `</ul><p class="tf-label">${esc(x)}</p><ul class="tf-list">`; };
    let type = null;
    for (const r of rows) {
      if (same(r) && (r.length > 1 || r[0].h)) { if (r[0].x) label(r[0].x); continue; }       // one cell stretched right across: a heading
      if (!head) {
        const cells = r.filter(c => c && c.x && !c.again);
        if (cells.length) html += `<li><div class="tf-line"><span class="tf-name">${esc(cells[0].x)}</span></div>${cells.length > 1 ? `<p class="tf-years">${esc(cells.slice(1).map(c => c.x).join(', '))}</p>` : ''}</li>`;
        continue;
      }
      if (iType !== -1 && iType !== iName && r[iType] && r[iType].x && r[iType].x !== type) { type = r[iType].x; label(type); }
      const name = r[iName] ? r[iName].x : '';
      if (!name || /^total$/i.test(name)) continue;
      const count = iCount !== -1 && r[iCount] && iCount !== iName ? r[iCount].x : '';
      const chip = count && count.length <= 4 && !blank(count);
      const rest = r.map((c, i) => {
        if (!c || blank(c.x) || c.again || i === iName || i === iType || (i === iCount && chip)) return '';
        return /^(seasons?|years?|editions?)$/i.test(head[i] || '') || !head[i] ? c.x : head[i] + ': ' + c.x;
      }).filter(Boolean);
      html += `<li><div class="tf-line"><span class="tf-name">${esc(name)}</span>${chip ? `<span class="tf-count">${esc(count)}</span>` : ''}</div>${rest.map(x => `<p class="tf-years">${esc(x)}</p>`).join('')}</li>`;
    }
    return (html + '</ul>').replace(/<ul class="tf-list"><\/ul>/g, '');
  }
  function blocksHTML(bl) {
    return bl.map(b => b.t === 'h' ? (b.lv <= 2 ? '' : `<h4 class="tf-h">${esc(b.x)}</h4>`)
      : b.t === 'label' ? `<p class="tf-label">${esc(b.x)}</p>`
      : b.t === 'list' ? listHTML(b.items)
      : b.t === 'table' ? tableHTML(b)
      : `<p class="tf-p">${esc(b.x)}</p>`).join('');
  }

  // The facts box at the top of a World Cup page: champions, top scorer and so on.
  function cupFacts(root) {
    const box = root.querySelector('table.infobox');
    const rows = [];
    if (!box) return rows;
    for (const tr of box.querySelectorAll('tr')) {
      const th = tr.querySelector('th'), td = tr.querySelector('td');
      if (!th || !td) continue;
      const loose = x => x.toLowerCase().replace(/[\u2010-\u2015]/g, '-').replace(/\(s\)/g, '').replace(/\s+/g, ' ').trim().replace(/s$/, '');
      const k = CUP_ROWS.find(r => loose(r) === loose(text(th))), own = td.cloneNode(true);
      own.querySelectorAll('li').forEach(li => li.appendChild(own.ownerDocument.createTextNode(', ')));
      const v = text(own);
      if (k && v && !rows.some(r => r[2] === k)) rows.push([text(th), v, k]);
    }
    return rows.sort((a, b) => CUP_ROWS.indexOf(a[2]) - CUP_ROWS.indexOf(b[2]));
  }

  async function sectionOf(title, index) {
    const j = await wiki({ action: 'parse', page: title, prop: 'text', section: String(index), redirects: '1', disablelimitreport: '1', disableeditsection: '1' });
    return { title: j.parse.title, root: parse(j.parse.text['*']) };
  }

  async function lookUp(kind, title) {
    if (kind === 'w') { const top = await sectionOf(title, 0); return { kind, title: top.title, facts: cupFacts(top.root) }; }
    const meta = await wiki({ action: 'parse', page: title, prop: 'sections', redirects: '1' });
    const real = meta.parse.title, secs = meta.parse.sections || [];
    const sec = secs.find(x => +x.toclevel === 1 && HONOURS.test(x.line)) || secs.find(x => HONOURS.test(x.line));
    if (!sec) return { kind, title: real, none: true, all: [] };
    const bl = prune(blocks((await sectionOf(title, sec.index)).root));
    return kind === 'p' ? Object.assign({ kind, title: real, all: bl }, splitPlayer(bl)) : { kind, title: real, all: dropEmpty(bl.filter(x => !(x.t === 'h' && x.lv <= 2))) };
  }

  /* ---------------- screens ---------------- */
  let path = '', token = 0;
  const descs = new Map();          // short descriptions seen in search results, by title
  const V = { q: '', busy: false, results: null, error: '', entity: null };

  const kindChip = k => `<span class="kind kind-${k}">${KINDS[k] || ''}</span>`;
  const sorry = e => e && e.busy ? 'Wikipedia is busy right now. Wait a few seconds, then try again.'
    : 'That did not load. Check the internet connection, then try again.';

  function names() {
    const set = new Set();
    for (const p of (D.players || []).concat(D.icons || [])) { set.add(p.n); set.add(p.c); if (typeof p.k === 'string') set.add(p.k); else (p.k || []).forEach(k => set.add(k)); }
    for (const b of D.balls || []) set.add(b.y + ' World Cup');
    return [...set].sort((a, b) => a.localeCompare(b));
  }

  function searchBox() {
    return `<form class="tf-form" data-form="find" autocomplete="off">
        <label class="tf-lab" for="tf-q">Type a player, a club, a country or a World Cup</label>
        <div class="tf-row"><input id="tf-q" name="q" type="search" list="tf-names" value="${esc(V.q)}" placeholder="Messi, Brazil, 2022" enterkeyhint="search" autocapitalize="words" spellcheck="false">
        <button class="btn" type="submit">Find</button></div>
        <datalist id="tf-names">${names().map(n => `<option value="${esc(n)}">`).join('')}</datalist>
      </form>`;
  }

  function viewHome() {
    let body;
    if (V.busy) body = `<p class="tf-wait">Looking for “${esc(V.q)}”</p>`;
    else if (V.error) body = `<p class="warn">${esc(V.error)}</p>`;
    else if (V.results && !V.results.length) body = `<p class="tf-none">Nothing in football matches “${esc(V.q)}”. Check the spelling, or try the full name.</p>`;
    else if (V.results) body = `<p class="note">Which one did you mean?</p><ul class="tf-results">${V.results.map(r =>
      `<li><a href="${toHash(r.kind, r.title)}">${kindChip(r.kind)}<span class="tf-rname">${esc(plainTitle(r.title))}</span>${r.desc ? `<span class="tf-rdesc">${esc(r.desc)}</span>` : ''}</a></li>`).join('')}</ul>`;
    else body = `<p class="note">Or tap one to try it.</p><div class="tf-chips">${TRY.map(t => `<a class="chip" href="${toHash(t[0], t[1])}">${esc(t[2])}</a>`).join('')}</div>`;
    return `<div class="qz"><section class="qz-card"><h2>Trophy finder</h2>
      <p>Find out what they have won: league titles, cups, World Cups and personal awards.</p>
      ${searchBox()}${body}</section>
      <p class="note">The lists come straight from Wikipedia, so they cover any player, club or country it knows and change when it does.</p></div>`;
  }

  function viewEntity() {
    const E = V.entity, back = `<p class="crumb"><a href="#trophies${V.q ? '/find/' + encodeURIComponent(V.q) : ''}">${V.q ? 'Back to the list' : 'Find another'}</a></p>`;
    if (!E || E.loading) return `<div class="qz">${back}<section class="qz-card"><p class="tf-wait">Opening the trophy cabinet</p></section></div>`;
    if (E.error) return `<div class="qz">${back}<section class="qz-card"><p class="warn">${esc(E.error)}</p><button type="button" class="btn" data-act="retry">Try again</button></section></div>`;
    const name = plainTitle(E.title), desc = descs.get(E.title) || '';
    const head = `<div class="tf-head"><h2>${esc(name)}</h2>${kindChip(E.kind)}</div>${desc ? `<p class="tf-desc">${esc(desc)}</p>` : ''}`;
    const url = 'https://en.wikipedia.org/wiki/' + encodeURIComponent(E.title.replace(/ /g, '_'));
    const source = `<p class="note tf-src">From the Wikipedia page “<a href="${url}" target="_blank" rel="noopener">${esc(E.title)}</a>”, shared under the CC BY-SA 4.0 licence. If something looks wrong or out of date, that is what Wikipedia says today.</p>`;
    let body;
    if (E.kind === 'w') {
      body = E.facts.length ? `<dl class="story tf-facts">${E.facts.map(f => `<div><dt>${esc(f[0])}</dt><dd>${esc(f[1])}</dd></div>`).join('')}</dl>`
        : `<p>Wikipedia has no facts box for this one.</p>`;
    } else if (E.none || !E.all.some(b => b.t === 'list' || b.t === 'table' || b.t === 'p')) {
      body = `<p>Wikipedia does not list any trophies for ${esc(name)} yet.</p>`;
    } else if (E.kind === 'p' && (E.team.length || E.own.length)) {
      body = (E.team.length ? `<h3 class="tf-part">Won with a team</h3>${blocksHTML(E.team)}` : '') +
             (E.own.length ? `<h3 class="tf-part">Won on their own</h3>${blocksHTML(E.own)}` : '') +
             (!E.team.length ? `<p class="note">Wikipedia lists no team trophies for ${esc(name)}.</p>` : '') +
             (!E.own.length ? `<p class="note">Wikipedia lists no personal awards for ${esc(name)}.</p>` : '');
    } else body = `<h3 class="tf-part">Trophies</h3>${blocksHTML(E.all)}`;
    return `<div class="qz">${back}<section class="qz-card">${head}${body}</section>${source}</div>`;
  }

  function draw() {
    const el = $('trophies-root');
    if (!el) return;
    foldId = 0;
    const keep = document.activeElement && document.activeElement.id === 'tf-q' ? [document.activeElement.selectionStart, document.activeElement.value] : null;
    el.innerHTML = V.entity ? viewEntity() : viewHome();
    if (keep && $('tf-q')) { const i = $('tf-q'); i.value = keep[1]; i.focus(); try { i.setSelectionRange(keep[0], keep[0]); } catch (e) { /* not every input type allows it */ } }
  }

  async function runSearch(q) {
    const mine = ++token;
    V.q = q; V.entity = null; V.results = null; V.error = ''; V.busy = true;
    draw();
    try {
      const found = await search(q);
      if (mine !== token) return;
      for (const f of found) if (f.desc) descs.set(f.title, f.desc);
      if (found.length === 1) { V.q = ''; V.busy = false; location.replace(toHash(found[0].kind, found[0].title)); return; }
      V.results = found;
    } catch (e) {
      if (mine !== token) return;
      V.error = sorry(e);
    }
    V.busy = false;
    draw();
  }

  async function openEntity(kind, title) {
    const mine = ++token;
    V.entity = { kind, title, loading: true };
    draw();
    try {
      const E = await lookUp(kind, title);
      if (mine !== token) return;
      if (descs.has(title) && !descs.has(E.title)) descs.set(E.title, descs.get(title));
      V.entity = E;
    } catch (e) {
      if (mine !== token) return;
      V.entity = { kind, title, error: e && e.missing ? 'Wikipedia has no page with that name.' : sorry(e) };
    }
    draw();
  }

  function route() {
    const p = path.split('/').filter(Boolean).map(s => { try { return decodeURIComponent(s); } catch (e) { return s; } });
    if (KINDS[p[0]] && p[1]) {
      const title = p.slice(1).join('/').replace(/_/g, ' ');
      if (V.entity && V.entity.title && (V.entity.title === title || V.entity.asked === title) && V.entity.kind === p[0] && !V.entity.error) { draw(); return; }
      openEntity(p[0], title).then(() => { if (V.entity) V.entity.asked = title; });
    } else if (p[0] === 'find' && p[1]) {
      const q = p.slice(1).join('/');
      if (V.q === q && (V.results || V.busy) && !V.entity) { draw(); return; }
      if (V.q === q && V.results) { V.entity = null; draw(); return; }
      runSearch(q);
    } else {
      token++;
      V.entity = null; V.busy = false;
      if (!p.length) { V.q = ''; V.results = null; V.error = ''; }
      draw();
    }
  }

  document.addEventListener('submit', e => {
    if (!e.target.matches || !e.target.matches('#trophies-root [data-form="find"]')) return;
    e.preventDefault();
    const q = tidy(e.target.elements.q.value).slice(0, 80);
    if (q.length < 2) return;
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    location.hash = '#trophies/find/' + encodeURIComponent(q);
  });
  document.addEventListener('click', e => {
    const el = e.target.closest ? e.target.closest('#trophies-root [data-act]') : null;
    if (!el) return;
    const act = el.getAttribute('data-act');
    if (act === 'unfold') { const more = $(el.getAttribute('data-id')); if (more) more.hidden = false; el.remove(); }
    else if (act === 'retry' && V.entity) openEntity(V.entity.kind, V.entity.title);
  });

  window.FootballTrophies = {
    // Called by app.js whenever the Trophies tab is showing. sub is the part of the address after "#trophies/".
    render(sub) { path = sub || ''; route(); },
    // The tidying steps, exposed so they can be tested on saved Wikipedia pages.
    _parts: { parse, blocks, prune, dropEmpty, splitPlayer, cupFacts, line, kindOf, tableGrid },
  };
})();
