/* Floor 600 — the lift. Plain JavaScript, no build step. */
(function () {
  "use strict";

  var F = window.F600;
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var KEY = "floor600.v1";
  var REDUCED = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------- saved on this device only ---------- */
  var BLANK = { name: "", cabin: "", best: {}, coins: 0 };
  var S = (function () {
    try {
      var j = JSON.parse(localStorage.getItem(KEY) || "{}");
      return { name: j.name || "", cabin: j.cabin || "", best: j.best || {}, coins: j.coins || 0 };
    } catch (e) { return JSON.parse(JSON.stringify(BLANK)); }
  })();
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* private mode: play on without saving */ } }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function shuffle(a) {
    a = a.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function glyph(name) {
    return '<svg class="glyph" viewBox="0 0 48 48" aria-hidden="true">' + (F.GLYPH[name] || "") + "</svg>";
  }
  function book(id) { for (var i = 0; i < F.BOOKS.length; i++) if (F.BOOKS[i].id === id) return F.BOOKS[i]; return null; }
  function god(id) { for (var i = 0; i < F.GODS.length; i++) if (F.GODS[i].id === id) return F.GODS[i]; return null; }

  /* ---------- floors ---------- */
  var FLOORS = {
    sky:      { btn: "R",   name: "Roof observatory", bar: "The roof", level: 601 },
    olympus:  { btn: "600", name: "Olympus",          level: 600 },
    market:   { btn: "M",   name: "Market",           level: 0.5 },
    lobby:    { btn: "L",   name: "Lobby",            level: 0 },
    arena:    { btn: "A",   name: "Arena",            level: -1 },
    world:    { btn: "W",   name: "World room",       level: -2 },
    basement: { btn: "B",   name: "Basement",         level: -3 }
  };
  F.BOOKS.forEach(function (b) {
    if (b.status === "read") FLOORS[b.id] = { btn: String(b.n), name: b.title, bar: b.short || b.title, level: b.n };
  });

  var READ = F.BOOKS.filter(function (b) { return b.status === "read"; });
  var BEADS = [], TOTALS = { trial: F.TRIAL.length, sorter: F.SORTER.length };
  READ.forEach(function (b) {
    BEADS.push({ key: b.id, label: b.bead.name, glyph: b.bead.glyph, color: b.bead.color });
    TOTALS[b.id] = b.quiz.length;
  });
  BEADS.push({ key: "trial", label: "Owl", glyph: "owl", color: "#B39CF0" });
  BEADS.push({ key: "sorter", label: "Scroll", glyph: "scroll", color: "#7CC4FF" });
  function passMark(key) { return Math.ceil(TOTALS[key] * 0.7); }
  function hasBead(key) { return (S.best[key] || 0) >= passMark(key); }
  function rank() {
    var r = F.RANKS[0][1];
    F.RANKS.forEach(function (x) { if (S.coins >= x[0]) r = x[1]; });
    return r;
  }

  /* ---------- the button panel ---------- */
  function keyLink(id, face, label) {
    return '<a class="key" href="#' + id + '" data-floor="' + id + '"><span class="key-face">' + face + '</span><span class="key-name">' + label + "</span></a>";
  }
  function renderPanel() {
    var top = keyLink("sky", "R", "Roof") + keyLink("olympus", "600", "Olympus");
    var sealed = "", read = "";
    F.BOOKS.forEach(function (b) {
      if (b.status === "read") { read += keyLink(b.id, b.n, b.short || b.title); return; }
      var cls = b.status === "reading" ? "is-sealed is-reading" : "is-sealed";
      sealed += '<button type="button" class="key ' + cls + '" data-act="sealed" data-id="' + b.id + '">' +
        '<span class="key-face">' + b.n + '</span><span class="key-name">' + (b.status === "reading" ? "Reading now" : "Sealed") + "</span></button>";
    });
    var ground = keyLink("market", "M", "Market") + keyLink("lobby", "L", "Lobby") + keyLink("arena", "A", "Arena") +
      keyLink("world", "W", "World room") + keyLink("basement", "B", "Basement");
    $("#panel").innerHTML =
      '<div class="panel-head"><p class="panel-title">Which floor?</p>' +
      '<button type="button" class="panel-close" data-act="close-panel">Close</button></div>' +
      '<div class="keys">' + top + "</div>" +
      '<p class="keys-label">The Heroes of Olympus</p><div class="keys">' + sealed + "</div>" +
      '<p class="keys-label">Percy Jackson and the Olympians</p><div class="keys">' + read + "</div>" +
      '<p class="keys-label">Rooms</p><div class="keys">' + ground + "</div>";
  }
  function openPanel(open) {
    $("#panel").classList.toggle("is-open", open);
    $("#scrim").hidden = !open;
    $("#call").setAttribute("aria-expanded", open ? "true" : "false");
    if (open) { var cur = $('#panel [aria-current="page"]') || $("#panel .key"); if (cur) cur.focus(); }
  }

  var toastTimer;
  function toast(msg) {
    var t = $("#toast"); t.textContent = msg; t.classList.add("is-up");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove("is-up"); }, 6000);
  }

  /* ---------- shared pieces ---------- */
  function head(num, title, line, extra) {
    return '<header class="head"><p class="head-num" aria-hidden="true">' + num + "</p><h1>" + title + "</h1>" +
      (extra ? '<p class="head-year">' + extra + "</p>" : "") +
      (line ? '<p class="head-line">' + line + "</p>" : "") + "</header>";
  }
  function asks(list, cls) {
    return list.map(function (x) {
      var body = Array.isArray(x[1]) ? x[1].map(function (p) { return "<p>" + p + "</p>"; }).join("") : "<p>" + x[1] + "</p>";
      return '<details class="ask ' + (cls || "") + '"><summary>' + x[0] + '</summary><div class="ask-a">' + body + "</div></details>";
    }).join("");
  }
  function facts(list) {
    return '<ul class="facts">' + list.map(function (x) { return "<li><b>" + x[0] + "</b>" + x[1] + "</li>"; }).join("") + "</ul>";
  }

  /* ---------- lobby ---------- */
  var lastFortune = -1;
  function burst() {
    var rays = "";
    for (var i = 0; i <= 24; i++) {
      var a = Math.PI * (i / 24), x = 380 - Math.cos(a) * 520, y = 420 - Math.sin(a) * 520;
      rays += '<line x1="380" y1="420" x2="' + x.toFixed(1) + '" y2="' + y.toFixed(1) + '" stroke="currentColor" stroke-width="' + (i % 2 ? 2 : 5) + '"/>';
    }
    return '<svg class="hero-burst" viewBox="0 0 760 420" aria-hidden="true">' + rays + "</svg>";
  }
  function viewLobby() {
    var d = new Date(), dayN = d.getFullYear() * 372 + d.getMonth() * 31 + d.getDate();
    var fact = F.FACTS[dayN % F.FACTS.length];
    var who = S.name
      ? '<p class="hero-sub">Going up, ' + esc(S.name) + '?</p>'
      : '<p class="hero-sub">Going up?</p>';
    var form = S.name
      ? '<div class="who"><button type="button" class="linkish" data-act="change-name">Change the name on the lift</button></div>'
      : '<form class="who" data-form="name"><label for="nm">Who is riding the lift today?</label>' +
        '<input id="nm" name="nm" maxlength="24" autocomplete="off" placeholder="Your name">' +
        '<button class="go" type="submit">Save my name</button></form>';

    var beads = BEADS.map(function (b) {
      var won = hasBead(b.key);
      return '<li class="bead' + (won ? " is-won" : "") + '" style="--bead:' + b.color + '"><span class="bead-dot">' + glyph(b.glyph) + "</span>" +
        b.label + '<span class="sr">' + (won ? " bead, won" : " bead, not won yet") + "</span></li>";
    }).join("");
    var wonN = BEADS.filter(function (b) { return hasBead(b.key); }).length;
    var claimed = S.cabin && god(S.cabin)
      ? god(S.cabin).name
      : '<a href="#arena/claim">Find out</a>';
    var reading = F.BOOKS.filter(function (b) { return b.status === "reading"; })[0];

    return '<section class="hero">' + burst() + "<h1>Floor 600</h1>" + who +
      '<p class="hero-lead">This lift stops at every Percy Jackson book you have read, and at a few rooms full of the things those books were built from. <span class="on-small">Press Floors, then pick a button.</span><span class="on-wide">Pick a lift button to ride.</span></p>' +
      form + "</section>" +

      '<section class="slab"><h2>The Oracle’s fact for today</h2>' +
      '<p class="oracle-fact">' + fact[0] + "</p>" +
      '<div class="row"><a class="quiet" href="#' + fact[1] + '">Go to where it comes from</a>' +
      '<button type="button" class="go" data-act="oracle">Ask the Oracle for a fortune</button></div>' +
      '<p class="oracle-says" id="fortune" aria-live="polite" hidden></p></section>' +

      '<section class="slab"><h2>Your camp necklace</h2>' +
      '<p class="slab-note">At camp, everyone gets a new bead each summer. Here you win one for every quiz you pass. You have ' + wonN + " of " + BEADS.length + ".</p>" +
      '<ul class="necklace">' + beads + "</ul>" +
      '<dl class="tally"><div><dt>Golden drachmas</dt><dd>' + S.coins + "</dd></div>" +
      "<div><dt>Rank</dt><dd>" + rank() + "</dd></div>" +
      "<div><dt>Claimed by</dt><dd>" + claimed + "</dd></div></dl>" +
      '<div class="row"><a class="go" href="#arena">Go to the arena</a></div></section>' +

      (reading ? '<section class="slab sealed-floor"><h2>Floor ' + reading.n + " is sealed</h2>" +
        '<p class="slab-note">You are reading ' + reading.title + ". Nothing about it lives in this building yet, so nothing here can spoil it. When you finish, tell Papa, and floor " + reading.n + " will open.</p></section>" : "") +

      '<section class="slab"><h2>It began as a bedtime story</h2>' +
      "<p>Rick Riordan used to teach the Greek myths at school. One night his son Haley asked for a bedtime story about the gods, and when the real myths ran out, Rick invented a new hero: a twelve-year-old called Percy Jackson. The story took three nights to tell. When it was over, Haley told his dad to write it down.</p>" +
      "<p>Haley found reading hard. That is why Percy does too, and why it never stops Percy from being the hero.</p>" +
      "<p>There is a television series as well, and each season tells one book. Season three, The Titan’s Curse, arrived in November 2026.</p></section>" +

      '<p style="text-align:center"><button type="button" class="linkish" data-act="reset">Clear my beads and start again</button></p>';
  }

  /* ---------- book floors ---------- */
  function viewBook(b) {
    var best = S.best[b.id] || 0, bead = BEADS.filter(function (x) { return x.key === b.id; })[0];
    var status = hasBead(b.id)
      ? "You have this bead. Your best score is " + best + " out of " + TOTALS[b.id] + "."
      : (best ? "Your best so far is " + best + " out of " + TOTALS[b.id] + ". You need " + passMark(b.id) + " for the bead."
              : TOTALS[b.id] + " questions. Get " + passMark(b.id) + " right and the bead is yours.");
    return head(b.n, b.title, b.line, "Book " + b.n + ", first published in " + b.year) +
      '<section class="slab"><h2>Do you remember?</h2><p class="slab-note">Say your answer out loud, then tap to check.</p>' + asks(b.remember) + "</section>" +
      '<section class="slab"><h2>The old myths inside this book</h2><p class="slab-note">Rick Riordan did not invent these. He borrowed them from stories thousands of years old.</p>' + asks(b.myths) + "</section>" +
      '<section class="slab"><h2>Places you could really visit</h2>' + facts(b.places) + "</section>" +
      '<section class="slab"><h2>Win the ' + bead.label.toLowerCase() + ' bead</h2><p class="slab-note">' + status + "</p>" +
      '<a class="go" href="#' + b.id + '/quiz">' + (best ? "Play the quiz again" : "Start the quiz") + "</a></section>";
  }

  /* ---------- quizzes ---------- */
  var Q = null;
  var YES = ["Yes.", "Right.", "You remembered.", "Exactly.", "Spot on."];
  function makeItems(list) {
    return list.map(function (x) {
      var opts = x.o.map(function (t, i) { return { t: t, ok: i === 0 }; });
      return { q: x.q, opts: shuffle(opts), why: x.why };
    });
  }
  function startQuiz(kind, id) {
    var items, title, back, key = null;
    if (kind === "book") {
      var b = book(id); items = shuffle(makeItems(b.quiz)); title = b.title; back = "#" + id; key = id;
    } else if (kind === "trial") {
      items = shuffle(makeItems(F.TRIAL)); title = "The Olympian trial"; back = "#arena"; key = "trial";
    } else if (kind === "mix") {
      var all = [];
      F.BOOKS.forEach(function (bk) { if (bk.quiz) all = all.concat(bk.quiz); });
      items = makeItems(shuffle(all).slice(0, 10)); title = "Lightning round"; back = "#arena";
    } else {
      items = shuffle(F.SORTER).map(function (x) {
        return { q: x.s, why: x.why, opts: [{ t: "Ancient myth", ok: x.a === "myth" }, { t: "Rick made it up", ok: x.a === "rick" }] };
      });
      title = "Myth, or Rick?"; back = "#arena"; key = "sorter";
    }
    Q = { kind: kind, id: id || kind, key: key, title: title, back: back, items: items, i: 0, marks: [], picked: null, done: false, newBead: false };
  }
  function viewQuiz() {
    if (Q.done) return viewScore();
    var it = Q.items[Q.i], n = Q.items.length, answered = Q.picked !== null;
    var pips = Q.items.map(function (_, k) {
      var c = k < Q.marks.length ? (Q.marks[k] ? " is-yes" : " is-no") : (k === Q.i ? " is-now" : "");
      return '<i class="pip' + c + '"></i>';
    }).join("");
    var two = Q.kind === "sorter";
    var opts = it.opts.map(function (o, k) {
      var cls = "opt";
      if (answered) {
        if (o.ok) cls += " is-right";
        else if (k === Q.picked) cls += " is-picked-wrong";
        else cls += " is-dim";
      }
      return '<button type="button" class="' + cls + '" data-act="pick" data-i="' + k + '"' + (answered ? " disabled" : "") + ">" +
        (two ? "" : '<span class="opt-key" aria-hidden="true">' + "ABCD".charAt(k) + "</span>") + "<span>" + o.t + "</span></button>";
    }).join("");
    var after = "";
    if (answered) {
      var ok = it.opts[Q.picked].ok, right = it.opts.filter(function (o) { return o.ok; })[0].t;
      after = '<div class="after" id="after" tabindex="-1">' +
        '<p class="verdict ' + (ok ? "is-yes" : "is-no") + '">' + (ok ? YES[Q.i % YES.length] : (two ? "Not this time. " + right + "." : "Not this time. It was: " + right + ".")) + "</p>" +
        "<p>" + it.why + "</p>" +
        '<div class="row"><button type="button" class="go" data-act="next">' + (Q.i + 1 < n ? "Next question" : "See my score") + "</button></div></div>";
    }
    return '<section class="slab" aria-live="polite">' +
      '<div class="quiz-top"><span>' + Q.title + "</span><span>" + (Q.i + 1) + " of " + n + "</span></div>" +
      '<div class="pips" aria-hidden="true">' + pips + "</div>" +
      (two ? '<p class="slab-note">Thousands of years old, or invented for the books?</p><h2 class="sorter-s">' + it.q + "</h2>"
           : '<h2 class="quiz-q">' + it.q + "</h2>") +
      '<div class="opts' + (two ? " opts-two" : "") + '">' + opts + "</div>" + after + "</section>" +
      '<p style="text-align:center"><a class="linkish" href="' + Q.back + '">Leave the quiz</a></p>';
  }
  function finishQuiz() {
    var got = Q.marks.filter(Boolean).length;
    Q.done = true; Q.got = got;
    if (Q.key) {
      var had = hasBead(Q.key);
      if (got > (S.best[Q.key] || 0)) S.best[Q.key] = got;
      if (!had && hasBead(Q.key)) { Q.newBead = true; S.coins += 5; }
    }
    save();
  }
  function viewScore() {
    var n = Q.items.length, got = Q.got, r = got / n, msg;
    if (got === n) msg = "A perfect score. The Oracle is impressed.";
    else if (r >= 0.7) msg = "That is a pass, and a strong one.";
    else if (r >= 0.4) msg = "A good start. The answers stick much better the second time round.";
    else msg = "The first go is for finding out what is in there. Come back whenever you like.";
    var bead = Q.key ? BEADS.filter(function (x) { return x.key === Q.key; })[0] : null, beadLine = "";
    if (bead) {
      if (Q.newBead) beadLine = "<p><b>A new bead for your necklace: the " + bead.label.toLowerCase() + ".</b> Five extra drachmas, too.</p>";
      else if (hasBead(Q.key)) beadLine = "<p>You already hold the " + bead.label.toLowerCase() + " bead.</p>";
      else beadLine = "<p>The " + bead.label.toLowerCase() + " bead needs " + passMark(Q.key) + " right. You are " + (passMark(Q.key) - got) + " away.</p>";
    }
    return '<section class="slab"><div class="quiz-top"><span>' + Q.title + "</span></div>" +
      '<p class="score">' + got + " <small>out of " + n + "</small></p>" +
      "<p>" + msg + "</p>" + beadLine +
      "<p>You earned " + got + (got === 1 ? " drachma" : " drachmas") + ". You now have " + S.coins + ".</p>" +
      '<div class="row"><button type="button" class="go" data-act="again">Play again</button>' +
      '<a class="quiet" href="' + Q.back + '">' + (Q.kind === "book" ? "Back to floor " + book(Q.id).n : "Back to the arena") + "</a>" +
      '<a class="quiet" href="#lobby">See my necklace</a></div></section>';
  }

  /* ---------- who would claim you ---------- */
  var C = null;
  function startClaim() { C = { i: 0, pts: {}, result: null }; }
  function viewClaim() {
    if (C.result) {
      var g = god(C.result), r = F.CLAIM_R[C.result];
      var title = C.result === "artemis" ? "Artemis would ask you to join the Hunters" : g.name + " would claim you";
      return '<section class="slab"><div class="room-top">' + glyph(g.glyph) +
        "<div><h2>" + title + '</h2><p class="room-greek greek">' + g.greek + "</p></div></div>" +
        "<p>" + r.line + "</p>" +
        "<p><b>Cabin " + r.cabin + ".</b> You would share it with " + r.mates + ".</p>" +
        '<div class="row"><a class="go" href="#olympus">Visit ' + g.name + " on floor 600</a>" +
        '<button type="button" class="quiet" data-act="claim-again">Ask again</button></div></section>';
    }
    var q = F.CLAIM_Q[C.i], n = F.CLAIM_Q.length;
    var opts = q.o.map(function (o, k) {
      return '<button type="button" class="opt" data-act="claim-pick" data-i="' + k + '"><span class="opt-key" aria-hidden="true">' + "ABCDEF".charAt(k) + "</span><span>" + o[0] + "</span></button>";
    }).join("");
    return '<section class="slab"><div class="quiz-top"><span>Who would claim you?</span><span>' + (C.i + 1) + " of " + n + "</span></div>" +
      '<p class="slab-note">There are no right answers here. Pick the one that sounds most like you.</p>' +
      '<h2 class="quiz-q">' + q.q + '</h2><div class="opts">' + opts + "</div></section>" +
      '<p style="text-align:center"><a class="linkish" href="#arena">Back to the arena</a></p>';
  }
  function claimPick(k) {
    var add = F.CLAIM_Q[C.i].o[k][1];
    Object.keys(add).forEach(function (g) { C.pts[g] = (C.pts[g] || 0) + add[g]; });
    C.i++;
    if (C.i >= F.CLAIM_Q.length) {
      var top = 0, tied = [];
      Object.keys(C.pts).forEach(function (g) { if (C.pts[g] > top) top = C.pts[g]; });
      Object.keys(C.pts).forEach(function (g) { if (C.pts[g] === top) tied.push(g); });
      C.result = tied[Math.floor(Math.random() * tied.length)];
      S.cabin = C.result; save();
    }
  }

  /* ---------- arena ---------- */
  function tile(href, name, text, state, open) {
    return '<a class="game" href="' + href + '"><b>' + name + "</b><span>" + text + "</span><em" + (open ? ' class="is-open"' : "") + ">" + state + "</em></a>";
  }
  function bestLine(key) {
    var b = S.best[key] || 0;
    if (hasBead(key)) return ["Bead won. Best: " + b + " of " + TOTALS[key], false];
    return [b ? "Best: " + b + " of " + TOTALS[key] : "Not played yet", true];
  }
  function viewArena() {
    var s = bestLine("sorter"), t = bestLine("trial");
    var claim = S.cabin && god(S.cabin) ? ["Claimed by " + god(S.cabin).name, false] : ["Not claimed yet", true];
    var books = F.BOOKS.filter(function (b) { return b.quiz; }).map(function (b) {
      var l = bestLine(b.id);
      return tile("#" + b.id + "/quiz", b.title, "Ten questions from book " + b.n + ".", l[0], l[1]);
    }).join("");
    return head("A", "Arena", "No timers and no trick questions. Play anything as often as you like.") +
      '<section class="slab"><h2>Games</h2><div class="games">' +
      tile("#arena/claim", "Who would claim you?", "Seven questions about you. One god at the end.", claim[0], claim[1]) +
      tile("#arena/sorter", "Myth, or Rick?", "Twenty ideas. Which are thousands of years old, and which did Rick Riordan invent?", s[0], s[1]) +
      tile("#arena/trial", "The Olympian trial", "Fifteen questions on the old myths. No book knowledge needed.", t[0], t[1]) +
      tile("#arena/mix", "Lightning round", "Ten questions pulled from every book you have read. Different every time.", "For drachmas", true) +
      "</div></section>" +
      '<section class="slab"><h2>A quiz for every book</h2><p class="slab-note">Seven out of ten wins that book’s bead.</p><div class="games">' + books + "</div></section>";
  }

  /* ---------- olympus ---------- */
  function viewOlympus() {
    var cards = F.GODS.map(function (g) {
      return '<button type="button" class="god' + (S.cabin === g.id ? " is-mine" : "") + '" data-act="god" data-id="' + g.id + '">' + glyph(g.glyph) +
        '<span class="god-name">' + g.name + '</span><span class="god-greek" lang="el">' + g.greek + '</span><span class="god-job">' + g.job.split(/[,;]/)[0] + "</span></button>";
    }).join("");
    var mine = S.cabin && god(S.cabin)
      ? "<p>You were claimed by " + god(S.cabin).name + ". Their plaque has the brass frame.</p>"
      : "<p>Every camper finds out sooner or later.</p>";
    return head("600", "Olympus", "The twelve Olympians, with Hades and Hestia. Tap a plaque to step into that god’s room.") +
      '<div class="gods">' + cards + "</div>" +
      '<section class="slab" style="margin-top:18px"><h2>Who would claim you?</h2>' + mine +
      '<div class="row"><a class="go" href="#arena/claim">' + (S.cabin ? "Ask again" : "Find out") + "</a>" +
      '<a class="quiet" href="#world">Meet their cousins in the world room</a></div></section>';
  }
  function openGod(id) {
    var g = god(id), room = $("#room");
    room.innerHTML = '<div class="room-in"><div class="room-top">' + glyph(g.glyph) +
      '<div><h2 id="roomTitle">' + g.name + '</h2><p class="room-greek" lang="el">' + g.greek + "</p></div></div><dl>" +
      "<div><dt>Roman name</dt><dd>" + g.roman + "</dd></div>" +
      "<div><dt>In charge of</dt><dd>" + g.job + "</dd></div>" +
      "<div><dt>Look for</dt><dd>" + g.signs + "</dd></div>" +
      "<div><dt>In the myths</dt><dd>" + g.myth + "</dd></div>" +
      "<div><dt>In the books</dt><dd>" + g.books + "</dd></div>" +
      (g.cabin ? "<div><dt>Cabin at camp</dt><dd>Number " + g.cabin + "</dd></div>" : "") +
      '</dl><div class="row"><button type="button" class="go" data-act="close-room">Close</button></div></div>';
    if (room.showModal) room.showModal(); else room.setAttribute("open", "");
  }

  /* ---------- roof ---------- */
  function starSketch(c) {
    var lines = c.lines.map(function (l) {
      var a = c.stars[l[0]], b = c.stars[l[1]];
      return '<line x1="' + a[0] + '" y1="' + a[1] + '" x2="' + b[0] + '" y2="' + b[1] + '" stroke="#C9A24A" stroke-width="0.9" opacity=".8"/>';
    }).join("");
    var stars = c.stars.map(function (s) {
      return '<circle cx="' + s[0] + '" cy="' + s[1] + '" r="' + (1.1 + s[2] * 0.75) + '" fill="' + (s[2] === 3 ? "#FFE9A6" : "#fff") + '"/>';
    }).join("");
    return '<svg viewBox="0 0 100 100" role="img" aria-label="Star pattern of ' + c.name + '">' + lines + stars + "</svg>";
  }
  function viewSky() {
    var cards = F.SKY.map(function (c) {
      return '<li class="star-card">' + starSketch(c) + "<div><h3>" + c.name + "</h3><small>" + c.says + "</small><p>" + c.text + "</p></div></li>";
    }).join("");
    return head("R", "Roof observatory", "Step outside. Almost everything up here is named after someone you have already met.") +
      '<section class="slab"><h2>Nine pictures in the stars</h2><p class="slab-note">These are sketches to help you spot each shape, not exact maps. A bigger dot is a brighter star.</p><ul class="stars">' + cards + "</ul></section>" +
      '<section class="slab"><h2>More stories overhead</h2>' + asks(F.SKY_MORE) + "</section>" +
      '<section class="slab"><h2>The gods in space</h2>' + facts(F.SPACE.map(function (x) { return [x.t, x.p]; })) + "</section>";
  }

  /* ---------- market ---------- */
  function toGreek(str) {
    var s = String(str).toLowerCase(), out = "", i = 0;
    while (i < s.length) {
      var two = s.substr(i, 2);
      if (F.GREEK_PAIRS.hasOwnProperty(two)) { out += F.GREEK_PAIRS[two]; i += 2; continue; }
      var c = s.charAt(i);
      if (F.GREEK_ONE.hasOwnProperty(c)) out += F.GREEK_ONE[c];
      else if (c === " " || c === "-") out += c;
      i++;
    }
    out = out.replace(/σ(?=[\s-]|$)/g, "ς");
    return out.replace(/(^|[\s-])(\S)/g, function (m, a, b) { return a + b.toLocaleUpperCase("el"); });
  }
  var dayI = new Date().getDay();
  function dayCard() {
    var d = F.DAYS[dayI];
    return '<div class="daycard"><h3>' + d.en + "</h3><dl>" +
      "<dt>Belongs to</dt><dd>" + d.ruler + "</dd>" +
      "<dt>In French</dt><dd>" + d.fr + "</dd>" +
      "<dt>In Hindi</dt><dd>" + d.hi + "</dd></dl><p>" + d.note + "</p></div>";
  }
  function viewMarket() {
    var start = S.name || "Annabeth";
    var days = F.DAYS.map(function (d, i) {
      return '<button type="button" class="day" data-act="day" data-i="' + i + '" aria-pressed="' + (i === dayI) + '" aria-label="' + d.en + '">' + d.en.slice(0, 2) + "</button>";
    }).join("");
    return head("M", "Market", "Greek is hiding in your name, your week, your ears and your breakfast.") +
      '<section class="slab namer"><h2>Your name in Greek letters</h2>' +
      '<p class="slab-note">Type any name. Ancient Greek had no letter for some of our sounds, so this is the nearest match.</p>' +
      '<label for="namer" class="slab-note" style="display:block;margin-bottom:6px">Name</label>' +
      '<input id="namer" maxlength="28" autocomplete="off" value="' + esc(start) + '">' +
      '<p class="namer-out" id="namerOut" lang="el" aria-live="polite">' + esc(toGreek(start)) + "</p></section>" +
      '<section class="slab"><h2>Words with a myth inside</h2><p class="slab-note">Guess where each one comes from, then tap.</p><div class="words">' + asks(F.WORDS, "word") + "</div></section>" +
      '<section class="slab"><h2>Day decoder</h2><p class="slab-note">Every day of the week belongs to somebody. Pick a day.</p>' +
      '<div class="days">' + days + '</div><div id="dayCard">' + dayCard() + "</div></section>" +
      '<section class="slab"><h2>In your body, and in the lab</h2>' + facts(F.BODY) + "</section>" +
      '<section class="slab"><h2>On the sports field</h2>' + facts(F.SPORT) + "</section>" +
      '<section class="slab"><h2>On labels and badges</h2>' + facts(F.BRANDS) + "</section>";
  }

  /* ---------- world room ---------- */
  var jobI = 0;
  function jobCard() {
    var j = F.JOBS[jobI];
    return '<div class="pair"><div><small>Greece</small><b>' + j.greek + "</b></div><div><small>Rome</small><b>" + j.roman + "</b></div></div>" +
      '<ul class="kin">' + j.kin.map(function (k) { return "<li><small>" + k[0] + "</small><span><b>" + k[1] + "</b>, " + k[2] + "</span></li>"; }).join("") + "</ul>" +
      '<p class="aside">' + j.note + "</p>";
  }
  function viewWorld() {
    var chips = F.JOBS.map(function (j, i) {
      return '<button type="button" class="chip" data-act="job" data-i="' + i + '" aria-pressed="' + (i === jobI) + '">' + j.job + "</button>";
    }).join("");
    return head("W", "World room", "People everywhere looked up at the same sky and out at the same sea, and wondered who was in charge.") +
      '<section class="slab"><h2>Same job, different gods</h2><p class="slab-note">Pick a job and see who does it in other parts of the world.</p>' +
      '<div class="chips">' + chips + '</div><div id="jobCard" aria-live="polite">' + jobCard() + "</div>" +
      '<p class="slab-note" style="margin:16px 0 0">Many of these gods are still worshipped today. The Hindu tradition in India, Shinto in Japan and the Yoruba religion in West Africa are living faiths, not only old stories.</p></section>' +
      '<section class="slab"><h2>Stories that travelled</h2>' +
      asks(F.STORIES.map(function (s) { return [s.t, s.p]; })) + "</section>";
  }

  /* ---------- basement ---------- */
  function viewBasement() {
    var list = F.CREATURES.map(function (c) {
      var mood = "";
      if (c.mood === 0) mood = '<span class="friendly">Friend</span>';
      else { mood = '<span class="mood" role="img" aria-label="Trouble: ' + c.mood + ' out of 5">'; for (var i = 1; i <= 5; i++) mood += '<i class="' + (i <= c.mood ? "is-on" : "") + '"></i>'; mood += "</span>"; }
      return '<details class="ask beast"><summary><span class="beast-name">' + c.name + '</span><span class="beast-book">First met in book ' + c.book + "</span>" + mood + "</summary>" +
        '<div class="ask-a"><dl><div><dt>Looks like</dt><dd>' + c.looks + "</dd></div><div><dt>In the myths</dt><dd>" + c.myth + "</dd></div><div><dt>In the books</dt><dd>" + c.here + "</dd></div></dl></div></details>";
    }).join("");
    return head("B", "Basement", "The creature files. Everything down here has already been dealt with, so you are quite safe.") +
      '<section class="slab"><h2>Creature files</h2><p class="slab-note">The lightning marks show how much trouble each one caused.</p><div class="beasts">' + list + "</div></section>";
  }

  /* ---------- routing and the doors ---------- */
  var current = { floor: null, sub: "" };
  function parse() {
    var h = (location.hash || "#lobby").slice(1).split("/");
    var floor = h[0], sub = h[1] || "";
    if (!FLOORS[floor]) {
      var b = book(floor);
      if (b && b.status !== "read") sealedMsg(b);
      floor = current.floor || "lobby"; sub = "";
      if (history.replaceState) history.replaceState(null, "", "#" + floor);
    }
    return { floor: floor, sub: sub };
  }
  function sealedMsg(b) {
    toast(b.status === "reading"
      ? "Floor " + b.n + " is sealed while you read " + b.title + ". It opens when you finish. No spoilers before then."
      : "Floor " + b.n + " is sealed. It opens after you have read " + b.title + ".");
  }
  function view(r) {
    var b = book(r.floor);
    if (b) {
      if (r.sub === "quiz") { if (!Q || Q.id !== b.id || Q.kind !== "book") startQuiz("book", b.id); return viewQuiz(); }
      return viewBook(b);
    }
    if (r.floor === "arena") {
      if (r.sub === "claim") { if (!C) startClaim(); return viewClaim(); }
      if (r.sub === "trial" || r.sub === "mix" || r.sub === "sorter") { if (!Q || Q.kind !== r.sub) startQuiz(r.sub); return viewQuiz(); }
      return viewArena();
    }
    if (r.floor === "olympus") return viewOlympus();
    if (r.floor === "sky") return viewSky();
    if (r.floor === "market") return viewMarket();
    if (r.floor === "world") return viewWorld();
    if (r.floor === "basement") return viewBasement();
    return viewLobby();
  }
  function paint(r, keepScroll) {
    var f = FLOORS[r.floor];
    if (!r.sub || r.sub !== "quiz") { if (Q && Q.kind === "book") Q = null; }
    if (r.floor !== "arena" || !r.sub) { if (Q && Q.kind !== "book") Q = null; C = null; }
    document.body.setAttribute("data-floor", r.floor);
    var bk = book(r.floor);
    if (bk && bk.wall) { document.body.style.setProperty("--wall", bk.wall); document.body.style.setProperty("--wall-2", bk.wall2 || bk.wall); }
    else { document.body.style.removeProperty("--wall"); document.body.style.removeProperty("--wall-2"); }
    $("#dial").textContent = f.btn;
    $("#barName").textContent = f.bar || f.name;
    document.title = f.name + " – Floor 600";
    var theme = $('meta[name="theme-color"]'); if (theme) theme.setAttribute("content", "#14151F");
    $("#floor").innerHTML = view(r);
    var keys = document.querySelectorAll("#panel .key");
    for (var i = 0; i < keys.length; i++) {
      if (keys[i].getAttribute("data-floor") === r.floor) keys[i].setAttribute("aria-current", "page");
      else keys[i].removeAttribute("aria-current");
    }
    if (!keepScroll) window.scrollTo(0, 0);
    current = r;
  }
  var busy = false;
  function route() {
    var r = parse();
    openPanel(false);
    var room = $("#room"); if (room.open) room.close();
    var moving = current.floor && current.floor !== r.floor;
    if (!moving || REDUCED) { paint(r); focusFloor(); return; }
    if (busy) { paint(r); return; }
    busy = true;
    var up = FLOORS[r.floor].level > FLOORS[current.floor].level;
    document.body.classList.add(up ? "going-up" : "going-down", "doors-shut");
    setTimeout(function () {
      paint(r);
      document.body.classList.add("doors-open");
      document.body.classList.remove("doors-shut");
      setTimeout(function () {
        document.body.classList.remove("doors-open", "going-up", "going-down");
        busy = false; focusFloor();
      }, 380);
    }, 300);
  }
  function focusFloor() { try { $("#floor").focus({ preventScroll: true }); } catch (e) { /* older browsers */ } }
  function repaint() { paint(current, true); }

  /* ---------- events ---------- */
  document.addEventListener("click", function (e) {
    var key = e.target.closest ? e.target.closest("a.key") : null;
    if (key && key.getAttribute("data-floor") === current.floor && !current.sub) { openPanel(false); return; }
    var el = e.target.closest ? e.target.closest("[data-act]") : null;
    if (e.target.id === "scrim") { openPanel(false); return; }
    if (e.target.id === "call" ) { openPanel(!$("#panel").classList.contains("is-open")); return; }
    if (e.target.id === "room") { e.target.close(); return; }
    if (!el) return;
    var act = el.getAttribute("data-act"), i = +el.getAttribute("data-i");
    if (act === "close-panel") openPanel(false);
    else if (act === "sealed") sealedMsg(book(el.getAttribute("data-id")));
    else if (act === "change-name") { S.name = ""; save(); repaint(); var nm = $("#nm"); if (nm) nm.focus(); }
    else if (act === "oracle") {
      var k; do { k = Math.floor(Math.random() * F.FORTUNES.length); } while (k === lastFortune);
      lastFortune = k;
      var out = $("#fortune"); out.hidden = false; out.textContent = F.FORTUNES[k];
    }
    else if (act === "pick" && Q && Q.picked === null) {
      Q.picked = i;
      var ok = Q.items[Q.i].opts[i].ok;
      Q.marks.push(ok);
      if (ok) { S.coins += 1; save(); }
      repaint();
      var after = $("#after"); if (after) { try { after.focus({ preventScroll: true }); } catch (err) {} after.scrollIntoView({ block: "nearest", behavior: REDUCED ? "auto" : "smooth" }); }
    }
    else if (act === "next" && Q) {
      Q.i++; Q.picked = null;
      if (Q.i >= Q.items.length) finishQuiz();
      paint(current);
    }
    else if (act === "again" && Q) { startQuiz(Q.kind, Q.kind === "book" ? Q.id : undefined); paint(current); }
    else if (act === "claim-pick" && C) { claimPick(i); paint(current); }
    else if (act === "claim-again") { startClaim(); paint(current); }
    else if (act === "god") openGod(el.getAttribute("data-id"));
    else if (act === "close-room") $("#room").close();
    else if (act === "job") { jobI = i; repaint(); var chip = $('.chip[aria-pressed="true"]'); if (chip) chip.focus({ preventScroll: true }); }
    else if (act === "day") {
      dayI = i; $("#dayCard").innerHTML = dayCard();
      var ds = document.querySelectorAll(".day");
      for (var d = 0; d < ds.length; d++) ds[d].setAttribute("aria-pressed", d === i ? "true" : "false");
    }
    else if (act === "reset") {
      if (el.getAttribute("data-sure")) { S = JSON.parse(JSON.stringify(BLANK)); save(); repaint(); toast("Everything is cleared. A fresh start."); }
      else { el.setAttribute("data-sure", "1"); el.textContent = "Tap once more to clear everything"; }
    }
  });
  document.addEventListener("submit", function (e) {
    if (e.target.getAttribute("data-form") === "name") {
      e.preventDefault();
      var v = ($("#nm").value || "").replace(/\s+/g, " ").trim().slice(0, 24);
      if (v) { S.name = v; save(); repaint(); }
    }
  });
  document.addEventListener("input", function (e) {
    if (e.target.id === "namer") $("#namerOut").textContent = toGreek(e.target.value);
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") openPanel(false);
  });
  window.addEventListener("hashchange", route);

  renderPanel();
  paint(parse());
})();
