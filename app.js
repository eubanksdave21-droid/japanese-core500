/* Japanese Core 500 tutor. Plain JS, no build step, no server, no accounts.
   Progress is stored per person in this browser's localStorage. */
(function () {
  'use strict';
  const VOCAB = window.JT_VOCAB, READINGS = window.JT_READINGS, KANA = window.JT_KANA;
  const BY_ID = Object.fromEntries(VOCAB.map(v => [v.id, v]));
  const CORE = VOCAB.filter(v => v.set === 'core');
  const DAY = 86400000, MIN = 60000;
  const $app = document.getElementById('app');

  /* ---------- storage ---------- */
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { localStorage.setItem(k, JSON.stringify(v)); },
  };
  let profiles = LS.get('jt.profiles', []);
  let P = null, pid = null; // current profile data and id
  const defaults = () => ({
    settings: { newPerDay: 8, romaji: 'auto', furigana: true, autoplay: true, rate: 0.9, includeReserve: false },
    cards: {}, introduced: {}, notes: {}, kanaRows: [], daily: {}, created: Date.now(),
  });
  function loadProfile(id) {
    pid = id; P = Object.assign(defaults(), LS.get('jt.p.' + id, {}));
    P.settings = Object.assign(defaults().settings, P.settings);
    LS.set('jt.last', id);
  }
  const save = () => LS.set('jt.p.' + pid, P);
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };
  const endOfToday = () => { const d = new Date(); d.setHours(23, 59, 59, 999); return d.getTime(); };
  const daily = () => (P.daily[today()] = P.daily[today()] || { newItems: 0, reviews: 0 });

  /* ---------- helpers ---------- */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const rubyHTML = (segs, show) => segs.map(([s, r]) => r && show ? `<ruby>${esc(s)}<rt>${esc(r)}</rt></ruby>` : esc(s)).join('');
  const written = v => v.kanji || v.kana;
  const wordHTML = (v, furi) => v.ruby ? rubyHTML(v.ruby, furi) : esc(v.kana);
  const exHTML = (v, furi) => rubyHTML(v.exRuby, furi);
  const hiraLearned = () => P.kanaRows.filter(r => r[0] === 'H').length;
  const showRomaji = () => P.settings.romaji === 'on' || (P.settings.romaji === 'auto' && hiraLearned() < KANA.hira.length);
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  function h(html) { $app.innerHTML = html; window.scrollTo(0, 0); }
  function on(sel, ev, fn) { $app.querySelectorAll(sel).forEach(el => el.addEventListener(ev, fn)); }

  /* ---------- audio (browser text to speech) ---------- */
  let jaVoice = null, voiceCount = 0, lastUtter = null, ttsStatus = 'not tried yet';
  function pickVoice() {
    const all = speechSynthesis.getVoices(); voiceCount = all.length;
    const vs = all.filter(v => /^ja/i.test(v.lang.replace('_', '-')));
    const pref = ['Kyoko', 'O-ren', 'Otoya', 'Hattori', 'Google', 'Nanami', 'Haruka'];
    jaVoice = vs.sort((a, b) => score(b) - score(a))[0] || null;
    function score(v) { const i = pref.findIndex(p => v.name.includes(p)); return (i < 0 ? 0 : 10 - i) + (v.localService ? 2 : 0); }
  }
  if ('speechSynthesis' in window) { pickVoice(); speechSynthesis.addEventListener && speechSynthesis.addEventListener('voiceschanged', pickVoice); }
  // Short one-line notice; tapping it shows the details (if any), tapping again closes it.
  function toast(msg, detail) {
    let t = document.getElementById('toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    const hide = () => { t.className = ''; };
    t.innerHTML = esc(msg) + (detail ? ' <u>How to fix</u>' : '');
    t.onclick = () => {
      if (detail && !t._open) { t._open = true; clearTimeout(t._h); t.innerHTML = esc(detail) + '<small>Tap to close</small>'; }
      else hide();
    };
    t._open = false; t.className = 'show'; clearTimeout(t._h); t._h = setTimeout(hide, detail ? 5000 : 4000);
  }
  // Audio problems are reported once until the next session, not on every card.
  let audioWarned = false;
  function audioToast(msg, detail) { if (audioWarned) return; audioWarned = true; toast(msg, detail); }
  // Mobile browsers are fussy: cancel() right before speak() can swallow the new utterance (iOS Safari),
  // utterances can be garbage-collected before they play (Chrome Android), and the engine can get stuck paused.
  // Never let an audio failure stop the screen from working: every screen calls speak() before wiring its buttons.
  function speak(text, slow) {
    try { speakUnsafe(text, slow); } catch (e) { ttsStatus = 'error: ' + (e && e.message); audioToast("Audio didn't play.", voiceHelp()); }
  }
  function speakUnsafe(text, slow) {
    if (!('speechSynthesis' in window)) { ttsStatus = 'not supported'; return audioToast('This browser has no speech output.'); }
    const synth = window.speechSynthesis;
    if (!jaVoice) pickVoice();
    const u = new SpeechSynthesisUtterance(text.replace(/[〜~]/g, ''));
    u.lang = 'ja-JP'; if (jaVoice) u.voice = jaVoice;
    u.rate = slow ? 0.6 : P.settings.rate; u.volume = 1; u.pitch = 1;
    lastUtter = u; window._jtUtter = u; // keep a reference so it isn't garbage-collected
    let started = false;
    u.onstart = () => { started = true; ttsStatus = 'working'; };
    u.onerror = e => { if (e.error === 'interrupted' || e.error === 'canceled') return; ttsStatus = 'error: ' + e.error; audioToast('No audio (' + e.error + ').', voiceHelp()); };
    const go = () => { synth.resume(); synth.speak(u); };
    if (synth.speaking || synth.pending) { synth.cancel(); setTimeout(go, 120); } else go();
    setTimeout(() => { if (!started && lastUtter === u) { ttsStatus = 'no sound started'; audioToast("Audio didn't play.", voiceHelp()); } }, 2500);
  }
  function voiceHelp() {
    if (/iPhone|iPad|iPod/.test(navigator.userAgent)) return 'On iPhone: turn off the silent switch and raise the volume. If still silent: Settings, Accessibility, Spoken Content, Voices, add a Japanese voice.';
    if (/Android/.test(navigator.userAgent)) return 'On Android: Settings, search "Text-to-speech", make sure Speech Services by Google is the engine and Japanese voice data is installed.';
    return 'Check that a Japanese voice is installed.';
  }

  /* ---------- speech recognition + approximate grading ---------- */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const readingKeys = Object.keys(READINGS).sort((a, b) => b.length - a.length);
  function norm(s) {
    s = (s || '').normalize('NFKC').toLowerCase();
    for (const k of readingKeys) if (s.includes(k)) s = s.split(k).join(READINGS[k]);
    s = s.replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
    return s.replace(/[\s、。，．,.!?！？「」『』…・〜~ー-]/g, '');
  }
  function lev(a, b) {
    const m = a.length, n = b.length, d = Array.from({ length: m + 1 }, (_, i) => [i]);
    for (let j = 1; j <= n; j++) d[0][j] = j;
    for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[m][n];
  }
  function similarity(heard, v) {
    const targets = [v.kana, v.kanji].filter(Boolean).map(norm);
    let best = 0;
    for (const hd of heard) {
      const x = norm(hd);
      for (const t of targets) {
        if (!t || !x) continue;
        if (x === t || (t.length >= 3 && x.includes(t))) return 1;
        best = Math.max(best, 1 - lev(x, t) / Math.max(x.length, t.length));
      }
    }
    return best;
  }
  function listen(onDone) {
    if (!SR) return onDone({ error: 'unsupported' });
    const r = new SR();
    r.lang = 'ja-JP'; r.interimResults = false; r.maxAlternatives = 5; r.continuous = false;
    let got = false;
    r.onresult = e => { got = true; const alts = []; for (const res of e.results) for (const a of res) alts.push(a.transcript); onDone({ alts }); };
    r.onerror = e => { got = true; onDone({ error: e.error }); };
    r.onend = () => { if (!got) onDone({ error: 'no-speech' }); };
    try { r.start(); } catch (e) { onDone({ error: 'start' }); }
    return r;
  }
  function micWidget(v, onScore) {
    // returns html; wire with wireMic
    return SR ? `<button class="mic" id="mic">🎤 Tap and say it</button><div id="heard" class="heard"></div>`
      : `<p class="muted small">Speech check isn't available in this browser. Say it out loud, then grade yourself. (Works in Chrome on Android and Safari on iPhone.)</p>`;
  }
  function wireMic(v, onScore) {
    const b = document.getElementById('mic'); if (!b) return;
    b.onclick = () => {
      b.disabled = true; b.textContent = '🎙 Listening...';
      listen(res => {
        b.disabled = false; b.textContent = '🎤 Try again';
        const out = document.getElementById('heard');
        if (res.error) {
          const msg = { 'not-allowed': 'Microphone permission was blocked. Allow it in your browser settings.', 'no-speech': "Didn't hear anything. Try again a little louder.", 'network': 'Speech check needs an internet connection.', unsupported: 'Not supported here.' }[res.error] || ('Speech check error: ' + res.error);
          out.innerHTML = `<span class="bad">${esc(msg)}</span>`; return;
        }
        const s = similarity(res.alts, v);
        const label = s >= 0.85 ? ['good', 'Sounds right'] : s >= 0.6 ? ['ok', 'Close'] : ['bad', "Didn't match"];
        out.innerHTML = `<span class="${label[0]}">${label[1]} (${Math.round(s * 100)}%)</span><br><span class="muted small">Heard: ${esc(res.alts[0] || '')}</span>`;
        onScore && onScore(s);
      });
    };
  }

  /* ---------- spaced repetition (SM-2 style) ---------- */
  function newCard() { return { due: Date.now(), ivl: 0, ease: 2.5, reps: 0, lapses: 0 }; }
  function grade(c, g) { // g: 1 again, 2 hard, 3 good, 4 easy
    const now = Date.now();
    if (g === 1) { c.lapses++; c.reps = 0; c.ease = Math.max(1.3, c.ease - 0.2); c.ivl = 0; c.due = now + 10 * MIN; }
    else {
      if (c.reps === 0) c.ivl = g === 2 ? 0.5 : g === 3 ? 1 : 4;
      else if (c.reps === 1) c.ivl = g === 2 ? 2 : g === 3 ? 3 : 6;
      else c.ivl = c.ivl * (g === 2 ? 1.2 : g === 3 ? c.ease : c.ease * 1.3);
      c.ease = Math.max(1.3, c.ease + (g === 2 ? -0.15 : g === 4 ? 0.15 : 0));
      c.ivl = Math.min(c.ivl * (0.95 + Math.random() * 0.1), 365);
      c.reps++; c.due = now + c.ivl * DAY;
    }
    c.last = now;
    return c;
  }
  const ivlLabel = (c, g) => { const t = grade(Object.assign({}, c), g); const d = (t.due - Date.now()) / DAY; return d < 1 / 24 ? '10m' : d < 1 ? Math.round(d * 24) + 'h' : d < 30 ? Math.round(d) + 'd' : Math.round(d / 30) + 'mo'; };

  function introduce(v, alreadyKnown) {
    if (P.introduced[v.id]) return;
    P.introduced[v.id] = Date.now();
    for (const k of ['listen', 'read', 'speak']) {
      const c = newCard();
      if (alreadyKnown) { c.reps = 2; c.ivl = 7; c.due = Date.now() + (3 + Math.random() * 7) * DAY; }
      else if (k !== 'speak') c.due = endOfToday() + 1; // first shown tomorrow, so today isn't the same item three times
      P.cards[v.id + ':' + k] = c;
    }
  }
  function pathItems() { return P.settings.includeReserve ? VOCAB : CORE; }
  function nextNew(n) { return pathItems().filter(v => !P.introduced[v.id]).slice(0, n); }
  function dueCards(limit) {
    const end = endOfToday();
    return Object.entries(P.cards).filter(([, c]) => c.due <= end).sort((a, b) => a[1].due - b[1].due).slice(0, limit || 9999).map(([id]) => id);
  }
  const learnedCount = () => CORE.filter(v => P.introduced[v.id]).length;
  const matureCount = () => CORE.filter(v => { const c = P.cards[v.id + ':speak']; return c && c.ivl >= 21; }).length;

  /* ---------- screens ---------- */
  function screenProfiles() {
    h(`<header><h1>日本語 Core 500</h1></header>
      <main><p class="muted">Who's studying?</p>
      <div class="list">${profiles.map(p => `<button class="big pick" data-id="${p.id}">${esc(p.name)}</button>`).join('')}</div>
      <form id="addp" class="row"><input id="pname" placeholder="Add a person (name)" maxlength="30" autocomplete="off"><button>Add</button></form>
      <p class="muted small">Progress is saved on this phone, separately for each person. Nothing is uploaded. Use Settings, Back up, to move progress to another phone.</p></main>`);
    on('.pick', 'click', e => { loadProfile(e.currentTarget.dataset.id); screenHome(); });
    document.getElementById('addp').onsubmit = e => {
      e.preventDefault(); const name = document.getElementById('pname').value.trim(); if (!name) return;
      const id = 'p' + Date.now().toString(36); profiles.push({ id, name }); LS.set('jt.profiles', profiles);
      loadProfile(id); save(); screenHome();
    };
  }
  const profName = () => (profiles.find(p => p.id === pid) || {}).name || '';

  function screenHome() {
    const due = dueCards().length, newLeft = Math.max(0, P.settings.newPerDay - daily().newItems);
    const nextItems = nextNew(newLeft), learned = learnedCount();
    const next = nextNew(1)[0];
    const kanaH = hiraLearned(), kanaK = P.kanaRows.filter(r => r[0] === 'K').length;
    h(`<header><h1>${esc(profName())}</h1><button class="link" id="switch">Switch person</button></header>
      <main>
      <section class="card">
        <h2>Today</h2>
        <p><b>${due}</b> reviews due · <b>${nextItems.length}</b> new item${nextItems.length === 1 ? '' : 's'}</p>
        ${due + nextItems.length ? `<button class="big primary" id="go">${due ? 'Start session' : 'Start lesson'}</button>`
          : next ? `<p class="muted small">You've finished today's ${P.settings.newPerDay} new items and all reviews. Stopping here is fine; you can also keep going.</p>
            <button class="big primary" id="more">Learn the next 5</button>`
          : '<p>Every item on the path is introduced. Reviews will come back as they fall due.</p>'}
      </section>
      <section class="card">
        <h2>The path</h2>
        <div class="bar"><i style="width:${(learned / CORE.length * 100).toFixed(1)}%"></i></div>
        <p>${learned} of ${CORE.length} introduced (${CORE.filter(v => P.introduced[v.id] && v.type === 'phrase').length} phrases, ${CORE.filter(v => P.introduced[v.id] && v.type !== 'phrase').length} words) · ${matureCount()} solid (21+ day interval)</p>
        ${next ? `<p class="muted small">Next up #${next.step}: ${esc(written(next))} (${esc(next.meaning)}) · ${esc(next.theme)}</p>` : ''}
        <button id="browse">See the whole path</button>
      </section>
      <section class="card">
        <h2>Reading</h2>
        <p>Hiragana: ${kanaH}/${KANA.hira.length} groups · Katakana: ${kanaK}/${KANA.kata.length} groups</p>
        <p class="muted small">${kanaH < KANA.hira.length ? 'Learn hiragana first. Romaji hides automatically once all hiragana groups are in your reviews.' : 'Kanji are taught through the words: every word written with kanji gets a reading card.'}</p>
        <button id="kana">Learn kana</button>
      </section>
      <nav class="row"><button id="settings">Settings</button></nav>
      </main>`);
    document.getElementById('switch').onclick = () => { if (window.speechSynthesis) speechSynthesis.cancel(); screenProfiles(); };
    const go = document.getElementById('go'); if (go) go.onclick = () => startSession(nextItems);
    const more = document.getElementById('more'); if (more) more.onclick = () => startSession(nextNew(5));
    document.getElementById('browse').onclick = screenBrowse;
    document.getElementById('kana').onclick = screenKana;
    document.getElementById('settings').onclick = screenSettings;
  }

  /* ---------- session ---------- */
  let S = null;
  function startSession(newItems) {
    S = { queue: [], done: 0, again: 0, total: 0 }; audioWarned = false;
    const due = dueCards(200);
    // Anki style: reviews first, then each new item as one flip card. Like Anki's "bury siblings",
    // a new item gets only one more card today (Say it, after a short gap); Listen and Read start tomorrow.
    S.queue = due.map(id => ({ kind: 'card', id }));
    const later = [];
    newItems.forEach(v => { S.queue.push({ kind: 'intro', id: v.id }); later.push({ kind: 'card', id: v.id + ':speak' }); });
    S.queue = S.queue.concat(shuffle(later));
    S.total = S.queue.length;
    nextStep();
  }
  function nextStep() {
    const step = S.queue.shift();
    if (!step) return screenDone();
    if (step.kind === 'intro') return screenIntro(BY_ID[step.id]);
    const [vid, type] = step.id.split(':');
    if (vid === 'k') return kanaCard(step.id);
    const v = BY_ID[vid];
    if (!v || !P.cards[step.id]) return nextStep();
    if (!P.introduced[v.id]) { P.introduced[v.id] = Date.now(); }
    reviewCard(v, type, step.id);
  }
  const progressBar = () => `<div class="bar thin" role="progressbar" aria-label="Session progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${S ? Math.round((S.total - S.queue.length) / Math.max(1, S.total) * 100) : 0}"><i style="width:${S ? ((S.total - S.queue.length) / Math.max(1, S.total) * 100).toFixed(0) : 0}%"></i></div>`;
  const topBar = () => `<header><button class="link" id="quit">✕ End</button>${progressBar()}</header>`;
  function wireQuit() { document.getElementById('quit').onclick = () => { save(); screenHome(); }; }

  // A new item is shown as a flashcard: Japanese and audio on the front, meaning and context on the back.
  function screenIntro(v) {
    const furi = P.settings.furigana, romaji = showRomaji(), kind = v.type === 'phrase' ? 'phrase' : 'word';
    const img = 'https://www.google.com/search?tbm=isch&q=' + encodeURIComponent(written(v).replace(/[〜~]/g, ''));
    h(`${topBar()}<main>
      <p class="tag"><span class="new">New ${kind}</span> · #${v.step} · ${esc(v.theme)}${v.reg && v.reg !== 'any' ? ' · ' + esc(v.reg) : ''}</p>
      <div class="jp huge">${wordHTML(v, furi)}</div>
      ${v.kanji ? `<div class="jp sub">${esc(v.kana)}</div>` : ''}
      <div class="row center"><button id="play">🔊 Play</button><button id="slow" aria-label="Play slowly">🐢 Slow</button></div>
      <p class="muted small center" id="fronthint">Listen, say it out loud, then guess what it means.</p>
      <div id="answer" hidden>
        <hr>
        ${romaji ? `<div class="romaji">${esc(v.romaji)}</div>` : ''}
        <div class="meaning">${esc(v.meaning)}</div>
        <div class="example"><div class="jp">${exHTML(v, furi)}</div><div class="muted">${esc(v.exEn)}</div>
          <div class="row center"><button id="playex">🔊 Sentence</button></div></div>
        ${micWidget(v)}
        <details class="mine"><summary>Make it yours</summary>
          <p class="muted small">Fluent Forever tip: tie it to your own memory or a picture, not to English.</p>
          <textarea id="note" placeholder="A personal memory, a place, a picture you imagine...">${esc(P.notes[v.id] || '')}</textarea>
          <a href="${img}" target="_blank" rel="noopener">Look at Japanese image results for ${esc(written(v))}</a>
        </details>
        ${v.ep ? `<p class="muted small">Japanese Made Easy podcast: ${esc(v.ep)}</p>` : ''}
      </div>
      <div class="actions">
        <div class="grades three" id="grades" hidden>
          <button data-n="again" class="again">Again<small>show soon</small></button>
          <button data-n="good" class="good">Got it<small>quiz me later</small></button>
          <button data-n="known">Know it<small>skip ahead</small></button>
        </div>
        <button class="big primary" id="reveal">Show answer</button>
      </div>
      </main>`);
    wireQuit();
    document.getElementById('play').onclick = () => speak(v.kana);
    document.getElementById('slow').onclick = () => speak(v.kana, true);
    document.getElementById('playex').onclick = () => speak(v.ex);
    wireMic(v);
    if (P.settings.autoplay) speak(v.kana);
    document.getElementById('reveal').onclick = () => {
      document.getElementById('answer').hidden = false; document.getElementById('grades').hidden = false;
      document.getElementById('reveal').hidden = true; document.getElementById('fronthint').hidden = true;
    };
    const keepNote = () => { const t = document.getElementById('note').value.trim(); if (t) P.notes[v.id] = t; else delete P.notes[v.id]; };
    on('#grades button', 'click', e => {
      const n = e.currentTarget.dataset.n; keepNote();
      if (n === 'again') { // not learned yet: see the same new card again after a few others
        S.queue.splice(Math.min(S.queue.length, 3), 0, { kind: 'intro', id: v.id }); S.total++; save(); return nextStep();
      }
      introduce(v, n === 'known'); daily().newItems++;
      const sid = v.id + ':speak';
      if (n === 'known') S.queue = S.queue.filter(s => !(s.kind === 'card' && s.id.startsWith(v.id + ':')));
      else if (!S.queue.some(s => s.id === sid)) { S.queue.push({ kind: 'card', id: sid }); S.total++; }
      save(); nextStep();
    });
  }

  function reviewCard(v, type, cid) {
    const c = P.cards[cid], furi = P.settings.furigana;
    let prompt = '';
    if (type === 'listen') prompt = `<p class="tag">Listen · what does it mean?</p><div class="row center"><button class="play-lg" id="play">🔊 Play</button><button id="slow" aria-label="Play slowly">🐢 Slow</button></div>`;
    if (type === 'read') prompt = `<p class="tag">Read it · say it out loud, recall the meaning</p><div class="jp huge">${esc(written(v))}</div>${micWidget(v)}`;
    if (type === 'speak') prompt = `<p class="tag">Say it in Japanese</p><div class="meaning big">${esc(v.meaning)}</div>
      <div class="muted">Context: ${esc(v.exEn)}</div>${v.reg && v.reg !== 'any' ? `<div class="muted small">(${esc(v.reg)})</div>` : ''}${micWidget(v)}`;
    h(`${topBar()}<main>${prompt}
      <div id="answer" hidden>
        <hr><div class="jp huge">${wordHTML(v, furi)}</div>${v.kanji ? `<div class="jp sub">${esc(v.kana)}</div>` : ''}
        ${showRomaji() ? `<div class="romaji">${esc(v.romaji)}</div>` : ''}<div class="meaning">${esc(v.meaning)}</div>
        <div class="example"><div class="jp">${exHTML(v, furi)}</div><div class="muted">${esc(v.exEn)}</div></div>
        <div class="row center"><button id="play2">🔊 Word</button><button id="playex">🔊 Sentence</button></div>
        ${P.notes[v.id] ? `<p class="note">📝 ${esc(P.notes[v.id])}</p>` : ''}
      </div>
      <div class="actions">
        <p class="tag" id="gradehint" hidden>How well did you know it?</p>
        <div class="grades" id="grades" hidden>
          <button data-g="1" class="again">Again<small>${ivlLabel(c, 1)}</small></button>
          <button data-g="2">Hard<small>${ivlLabel(c, 2)}</small></button>
          <button data-g="3" class="good">Good<small>${ivlLabel(c, 3)}</small></button>
          <button data-g="4">Easy<small>${ivlLabel(c, 4)}</small></button>
        </div>
        <button class="big primary" id="reveal">Show answer</button>
      </div>
      </main>`);
    wireQuit();
    const p = document.getElementById('play'); if (p) { p.onclick = () => speak(v.kana); document.getElementById('slow').onclick = () => speak(v.kana, true); speak(v.kana); }
    let speechScore = null;
    wireMic(v, s => { speechScore = s; });
    document.getElementById('reveal').onclick = () => {
      document.getElementById('answer').hidden = false; document.getElementById('reveal').hidden = true;
      document.getElementById('grades').hidden = false; document.getElementById('gradehint').hidden = false;
      if (type !== 'listen' && P.settings.autoplay) speak(v.kana);
      if (speechScore != null) { // suggest a grade from the approximate speech score; the learner decides
        const g = speechScore >= 0.85 ? 3 : speechScore >= 0.6 ? 2 : 1;
        const b = $app.querySelector(`.grades [data-g="${g}"]`); if (b) b.classList.add('suggest');
      }
    };
    document.getElementById('play2').onclick = () => speak(v.kana);
    document.getElementById('playex').onclick = () => speak(v.ex);
    on('.grades button', 'click', e => finishCard(cid, +e.currentTarget.dataset.g));
  }
  function finishCard(cid, g) {
    grade(P.cards[cid], g);
    daily().reviews++; S.done++;
    if (g === 1) { S.again++; S.queue.splice(Math.min(S.queue.length, 4), 0, { kind: 'card', id: cid }); S.total++; }
    save(); nextStep();
  }
  function screenDone() {
    S = null; save();
    h(`<header><h1>Session done</h1></header><main>
      <p>${daily().reviews} reviews and ${daily().newItems} new items today.</p>
      <p class="muted">Reviews come back when you're about to forget them. Coming back tomorrow matters more than doing more today.</p>
      <button class="big primary" id="home">Home</button>
      ${nextNew(1).length ? '<button class="big" id="more">Learn the next 5</button>' : ''}</main>`);
    document.getElementById('home').onclick = screenHome;
    const more = document.getElementById('more'); if (more) more.onclick = () => startSession(nextNew(5));
  }

  /* ---------- kana ---------- */
  const allKana = () => KANA.hira.concat(KANA.kata);
  const kanaById = Object.fromEntries(allKana().flatMap(r => r.chars.map(c => ['k:' + c.ch, c])));
  function screenKana() {
    const row = (r) => {
      const has = P.kanaRows.includes(r.id);
      return `<div class="kanarow ${has ? 'has' : ''}"><div><b>${esc(r.name)}</b> <span class="jp">${r.chars.map(c => esc(c.ch)).join(' ')}</span></div>
        ${has ? '<span class="muted small">in reviews</span>' : `<button data-r="${r.id}">Learn</button>`}</div>`;
    };
    h(`<header><button class="link" id="back">‹ Home</button><h1>Kana</h1></header><main>
      <p class="muted small">Learn one or two groups a day. Each character joins your daily reviews.</p>
      <h2>Hiragana</h2>${KANA.hira.map(row).join('')}
      <h2>Katakana</h2><p class="muted small">Used mostly for foreign words. Start after hiragana.</p>${KANA.kata.map(row).join('')}
      </main>`);
    document.getElementById('back').onclick = screenHome;
    on('[data-r]', 'click', e => kanaIntro(allKana().find(r => r.id === e.currentTarget.dataset.r)));
  }
  function kanaIntro(r) {
    h(`<header><button class="link" id="back">‹ Kana</button><h1>${esc(r.name)}</h1></header><main>
      <p class="muted small">Tap each to hear it. Then add the group to your reviews.</p>
      <div class="kanagrid">${r.chars.map(c => `<button class="kana" data-say="${esc(c.ch)}"><span class="jp">${esc(c.ch)}</span><small>${esc(c.ro)}</small></button>`).join('')}</div>
      <button class="big primary" id="add">Add to my reviews and practice now</button></main>`);
    document.getElementById('back').onclick = screenKana;
    on('[data-say]', 'click', e => { const ch = e.currentTarget.dataset.say; if (!/[っッー]/.test(ch) || ch.length > 1) speak(ch); });
    document.getElementById('add').onclick = () => {
      if (!P.kanaRows.includes(r.id)) P.kanaRows.push(r.id);
      r.chars.forEach(c => { if (!P.cards['k:' + c.ch]) P.cards['k:' + c.ch] = newCard(); });
      save();
      S = { queue: shuffle(r.chars.map(c => ({ kind: 'card', id: 'k:' + c.ch }))), done: 0, again: 0 };
      S.total = S.queue.length; nextStep();
    };
  }
  function kanaCard(cid) {
    const k = kanaById[cid]; const c = P.cards[cid];
    if (!k || !c) return nextStep();
    // distractors: sounds from groups this person has added (same script first), never the same sound
    const script = cid.match(/[\u30a0-\u30ff]/) ? KANA.kata : KANA.hira;
    const mine = script.filter(r => P.kanaRows.includes(r.id)).flatMap(r => r.chars);
    const ros = [...new Set(mine.concat(script.flatMap(r => r.chars)).map(x => x.ro))].filter(ro => ro !== k.ro && !/\(/.test(ro));
    const near = [...new Set(mine.map(x => x.ro))].filter(ro => ro !== k.ro && !/\(/.test(ro));
    const pool = shuffle(near).slice(0, 3); for (const ro of ros) { if (pool.length >= 3) break; if (!pool.includes(ro)) pool.push(ro); }
    const opts = shuffle(pool.concat([k.ro]));
    h(`${topBar()}<main><p class="tag">Which sound?</p><div class="jp huge">${esc(k.ch)}</div>
      <div class="choices">${opts.map(o => `<button data-o="${esc(o)}">${esc(o)}</button>`).join('')}</div></main>`);
    wireQuit();
    on('[data-o]', 'click', e => {
      const right = e.currentTarget.dataset.o === k.ro;
      $app.querySelectorAll('[data-o]').forEach(b => { b.disabled = true; if (b.dataset.o === k.ro) b.classList.add('good'); });
      if (!right) e.currentTarget.classList.add('again');
      if (k.ch.length === 1 && !/[っッー]/.test(k.ch) || k.ch.length > 1) speak(k.ch);
      setTimeout(() => finishCard(cid, right ? 3 : 1), right ? 600 : 1400);
    });
  }

  /* ---------- browse the path ---------- */
  function screenBrowse() {
    const items = pathItems();
    let html = '', lastTheme = '';
    items.forEach((v, i) => {
      if (i % 50 === 0) html += `<h3>Steps ${i + 1} to ${Math.min(items.length, i + 50)}${v.set === 'reserve' ? ' (reserve)' : ''}</h3>`;
      const st = P.introduced[v.id] ? '✓' : '';
      html += `<div class="pathrow ${st ? 'has' : ''}"><span class="n">${v.step}</span><span class="jp">${esc(written(v))}</span><span class="m">${esc(v.meaning)}</span>
        ${st ? '<span class="ok">✓</span>' : `<button class="tiny" data-know="${v.id}">I know it</button>`}</div>`;
    });
    h(`<header><button class="link" id="back">‹ Home</button><h1>The path</h1></header><main>
      <p class="muted small">Ordered by how often words come up in real everyday Japanese conversation (NINJAL CEJC corpus), with phrases mixed in from day one. "I know it" skips the lesson but still checks you in a week.</p>
      ${html}</main>`);
    document.getElementById('back').onclick = screenHome;
    on('[data-know]', 'click', e => { const v = BY_ID[e.currentTarget.dataset.know]; introduce(v, true); save(); e.currentTarget.outerHTML = '<span class="ok">✓</span>'; });
  }

  /* ---------- settings ---------- */
  function screenSettings() {
    const s = P.settings;
    h(`<header><button class="link" id="back">‹ Home</button><h1>Settings</h1></header><main>
      <label>New items per day <select id="npd">${[3, 5, 8, 10, 15, 20].map(n => `<option ${n === s.newPerDay ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <p class="muted small">Each new item adds 3 cards (listen, read, speak). 8 a day is about 250 days for the core 500.</p>
      <label>Romaji <select id="rom"><option value="auto">Until hiragana is learned</option><option value="on">Always</option><option value="off">Never</option></select></label>
      <label><input type="checkbox" id="furi" ${s.furigana ? 'checked' : ''}> Show furigana (kana over kanji) on answers</label>
      <label><input type="checkbox" id="auto" ${s.autoplay ? 'checked' : ''}> Play audio automatically</label>
      <label>Speech speed <input type="range" id="rate" min="0.5" max="1.2" step="0.1" value="${s.rate}"></label>
      <label><input type="checkbox" id="res" ${s.includeReserve ? 'checked' : ''}> Continue into the 156 reserve words after the core 500</label>
      <h2>Audio check</h2>
      <p class="muted small">Japanese voice: ${jaVoice ? esc(jaVoice.name) + ' (' + esc(jaVoice.lang) + ')' : 'none found'} · voices on device: ${voiceCount} · last result: ${esc(ttsStatus)}</p>
      <button id="testv">🔊 Test audio</button>
      ${jaVoice ? '' : `<p class="muted small">${esc(voiceHelp())}</p>`}
      <p class="muted small">Speech check: ${SR ? 'available' : 'not available in this browser'}. It's approximate: it checks that the right words were recognized, not your accent or pitch.</p>
      <h2>Back up</h2>
      <div class="row"><button id="exp">Download my progress</button><label class="filebtn">Restore from file<input type="file" id="imp" accept=".json,application/json"></label></div>
      <h2>About</h2>
      <p class="muted small">Example sentences and furigana were machine-written and not yet checked by a native speaker. Report anything odd. Audio is your phone's built-in Japanese voice.</p>
      <button class="link danger" id="del">Delete ${esc(profName())}'s progress</button>
      </main>`);
    document.getElementById('rom').value = s.romaji;
    document.getElementById('back').onclick = () => { save(); screenHome(); };
    document.getElementById('npd').onchange = e => { s.newPerDay = +e.target.value; save(); };
    document.getElementById('rom').onchange = e => { s.romaji = e.target.value; save(); };
    document.getElementById('furi').onchange = e => { s.furigana = e.target.checked; save(); };
    document.getElementById('auto').onchange = e => { s.autoplay = e.target.checked; save(); };
    document.getElementById('testv').onclick = () => { speak('こんにちは。日本語の練習をしましょう。'); setTimeout(screenSettings, 3000); };
    document.getElementById('rate').onchange = e => { s.rate = +e.target.value; save(); speak('こんにちは'); };
    document.getElementById('res').onchange = e => { s.includeReserve = e.target.checked; save(); };
    document.getElementById('exp').onclick = () => {
      const blob = new Blob([JSON.stringify({ app: 'jt-core500', name: profName(), data: P })], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `japanese-progress-${profName()}-${today()}.json`; a.click();
    };
    document.getElementById('imp').onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      try {
        const j = JSON.parse(await f.text()); if (j.app !== 'jt-core500' || !j.data) throw 0;
        if (!confirm(`Replace ${profName()}'s progress with the backup of ${j.name}?`)) return;
        P = Object.assign(defaults(), j.data); save(); screenHome();
      } catch (err) { alert("That file isn't a progress backup from this app."); }
    };
    document.getElementById('del').onclick = () => {
      if (!confirm(`Delete all of ${profName()}'s progress on this phone? This can't be undone.`)) return;
      localStorage.removeItem('jt.p.' + pid); profiles = profiles.filter(p => p.id !== pid); LS.set('jt.profiles', profiles); screenProfiles();
    };
  }

  /* ---------- boot ---------- */
  const last = LS.get('jt.last', null);
  if (last && profiles.some(p => p.id === last)) { loadProfile(last); screenHome(); } else screenProfiles();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  window.JT_DEBUG = { similarity, norm, grade };
})();
