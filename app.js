/* Japanese Core 500 tutor. Plain JS, no build step, no server, no accounts.
   Progress is stored per person in this browser's localStorage. */
(function () {
  'use strict';
  const VOCAB = window.JT_VOCAB, READINGS = window.JT_READINGS, KANA = window.JT_KANA, SCENES = window.JT_SCENES, PLAN = window.JT_PLAN;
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
    settings: { newPerDay: PLAN.newPerDay, romaji: 'auto', furigana: true, autoplay: true, rate: 0.9, includeReserve: false },
    cards: {}, introduced: {}, scenes: {}, lesson: null, notes: {}, kanaRows: [], daily: {}, created: Date.now(),
  });
  function loadProfile(id) {
    pid = id; const stored = LS.get('jt.p.' + id, {});
    // Lessons got longer when conversations were added. 8 was the old default, so it moves to the new one, once.
    if (stored.settings && !stored.scenes && stored.settings.newPerDay === 8) stored.settings.newPerDay = PLAN.newPerDay;
    P = Object.assign(defaults(), stored);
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
  function speak(text, slow, opts) {
    try { speakUnsafe(text, slow, opts || {}); } catch (e) { ttsStatus = 'error: ' + (e && e.message); audioToast("Audio didn't play.", voiceHelp()); }
  }
  function speakUnsafe(text, slow, opts) {
    if (!('speechSynthesis' in window)) { ttsStatus = 'not supported'; return audioToast('This browser has no speech output.'); }
    const synth = window.speechSynthesis;
    if (!jaVoice) pickVoice();
    const u = new SpeechSynthesisUtterance(text.replace(/[〜~]/g, ''));
    u.lang = 'ja-JP'; if (jaVoice) u.voice = jaVoice;
    u.rate = slow ? 0.6 : P.settings.rate; u.volume = 1; u.pitch = opts.pitch || 1;
    if (opts.onEnd) u.onend = opts.onEnd;
    lastUtter = u; window._jtUtter = u; // keep a reference so it isn't garbage-collected
    let started = false;
    u.onstart = () => { started = true; ttsStatus = 'working'; };
    u.onerror = e => { if (e.error === 'interrupted' || e.error === 'canceled') return; ttsStatus = 'error: ' + e.error; audioToast('No audio (' + e.error + ').', voiceHelp()); };
    const go = () => { if (lastUtter !== u) return; synth.resume(); synth.speak(u); };
    if (synth.speaking || synth.pending) { synth.cancel(); setTimeout(go, 120); } else if (Date.now() - stoppedAt < 120) setTimeout(go, 120); else go();
    setTimeout(() => { if (!started && lastUtter === u) { ttsStatus = 'no sound started'; audioToast("Audio didn't play.", voiceHelp()); } }, 2500);
  }
  // Stop anything playing or queued, including a conversation that is playing line by line (playToken).
  let playToken = 0, stoppedAt = 0;
  function stopAudio() {
    playToken++; lastUtter = null;
    const synth = window.speechSynthesis;
    if (synth && (synth.speaking || synth.pending)) { synth.cancel(); stoppedAt = Date.now(); }
  }
  function voiceHelp() {
    if (/iPhone|iPad|iPod/.test(navigator.userAgent)) return 'On iPhone: turn off the silent switch and raise the volume. If still silent: Settings, Accessibility, Spoken Content, Voices, add a Japanese voice.';
    if (/Android/.test(navigator.userAgent)) return 'On Android: Settings, search "Text-to-speech", make sure Speech Services by Google is the engine and Japanese voice data is installed.';
    return 'Check that a Japanese voice is installed.';
  }

  /* ---------- speech recognition + approximate grading ---------- */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const readingKeys = Object.keys(READINGS).sort((a, b) => b.length - a.length);
  // Speech recognition writes numbers as digits (2人, 3時); the lessons write them in kanji.
  function kanjiNumber(d) {
    let n = +d, out = ''; if (!n || n > 99999) return d;
    for (const [v, k] of [[10000, '万'], [1000, '千'], [100, '百'], [10, '十'], [1, '']]) {
      const q = Math.floor(n / v); n %= v;
      if (q) out += (q === 1 && v > 1 && v < 10000 ? '' : '一二三四五六七八九'[q - 1]) + k;
    }
    return out;
  }
  function norm(s) {
    s = (s || '').normalize('NFKC').toLowerCase().replace(/\d+/g, kanjiNumber);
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
        const out = document.getElementById('heard'); if (!out || !b.isConnected) return; // moved on already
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
  // First tries only, kept apart for today's new items (n) and older ones (r): [right, tried]. Retries never count.
  function recordTry(kind, ok) {
    const a = daily().acc = daily().acc || { n: [0, 0], r: [0, 0] };
    a[kind][1]++; if (ok) a[kind][0]++;
  }
  // The last lesson day's first-try accuracy sets today's share of new items: one low mark or two, see PLAN.pace.
  function newItemPace() {
    const time = k => { const [y, m, d] = k.split('-'); return +new Date(y, m - 1, d); };
    const last = Object.keys(P.daily).filter(k => k !== today() && P.daily[k].acc).sort((a, b) => time(b) - time(a))[0];
    if (!last) return { share: 1, low: [] };
    const acc = P.daily[last].acc, below = (t, min) => t[1] >= PLAN.pace.minTries && t[0] / t[1] < min;
    const low = [below(acc.n, PLAN.pace.newAtLeast) && 'n', below(acc.r, PLAN.pace.reviewAtLeast) && 'r'].filter(Boolean);
    return { share: [1, PLAN.pace.oneLow, PLAN.pace.bothLow][low.length], low, acc };
  }
  const paceNote = p => 'Last lesson, first try: ' + p.low.map(k => `${p.acc[k][0]} of ${p.acc[k][1]} ${k === 'n' ? 'recalls of new items' : 'reviews'} right`).join(' and ')
    + (p.share ? '. Fewer new items today so they stick.' : '. No new items today, so the ones you have can stick.');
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
    const due = dueCards().length, saved = savedLesson(), scene = saved ? null : todaysScene();
    const room = Math.min(1, Math.max(0, 2 - due / PLAN.reviewCap)), pace = newItemPace(); // fewer new items while reviews are piled up, or after a shaky lesson
    const newLeft = Math.max(0, Math.round(P.settings.newPerDay * Math.min(room, pace.share)) - daily().newItems), nextItems = pickNew(newLeft, scene);
    const learned = learnedCount(), next = nextNew(1)[0], reviews = Math.min(due, PLAN.reviewCap);
    const kanaH = hiraLearned(), kanaK = P.kanaRows.filter(r => r[0] === 'K').length;
    const steps = { reviews: reviews && `${reviews} review${reviews === 1 ? '' : 's'}`, new: nextItems.length && `${nextItems.length} new words and phrases`, quick: 0,
      sentences: nextItems.length && 'Hear and say each one in a sentence', conversation: scene && `Conversation: ${scene.title}`, recall: nextItems.length && 'Say the new ones from memory' };
    const plan = PLAN.order.filter(k => steps[k]);
    const started = daily().reviews || daily().newItems || daily().scene;
    h(`<header><h1>${esc(profName())}</h1><button class="link" id="switch">Switch person</button></header>
      <main>
      <section class="card">
        <h2>Today's lesson</h2>
        ${saved ? `<p>You stopped partway: ${saved.total - saved.queue.length} of ${saved.total} done.</p><button class="big primary" id="resume">Continue lesson</button>`
          : plan.length ? `<ol class="plan">${plan.map(k => `<li>${esc(steps[k])}</li>`).join('')}</ol>
            ${due > reviews ? `<p class="muted small">${due - reviews} more reviews will wait here for after the lesson.${room < 1 ? ' New items are reduced until the pile shrinks.' : ''}</p>` : ''}
            ${pace.share < 1 ? `<p class="muted small">${paceNote(pace)}</p>` : ''}
            <button class="big primary" id="go">${started ? 'Keep going' : 'Start lesson'}</button>`
          : next ? `<p class="muted small">You've finished today's lesson. Stopping here is fine; you can also keep going.</p>
            <button class="big primary" id="more">Learn the next 5</button>`
          : '<p>Every item on the path is introduced. Reviews and conversations will come back as they fall due.</p>'}
      </section>
      <section class="card">
        <h2>Conversations</h2>
        <p>${SCENES.filter(x => P.scenes[x.id]).length} of ${SCENES.length} practiced</p>
        <p class="muted small">One a day, built from Core 500 words. Each comes back later with less help.</p>
        <button id="scenes">Practice any conversation</button>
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
    const go = document.getElementById('go'); if (go) go.onclick = () => startLesson(nextItems, scene);
    const resume = document.getElementById('resume'); if (resume) resume.onclick = () => { S = P.lesson.state; audioWarned = false; nextStep(); };
    document.getElementById('scenes').onclick = screenScenes;
    const more = document.getElementById('more'); if (more) more.onclick = () => startLesson(nextNew(5), null);
    document.getElementById('browse').onclick = screenBrowse;
    document.getElementById('kana').onclick = screenKana;
    document.getElementById('settings').onclick = screenSettings;
  }

  /* ---------- session ---------- */
  // S.queue holds the steps left; each step carries its section (sec). S.main marks the daily lesson, which is saved after
  // every step so it can be continued later the same day.
  let S = null;
  const SECTIONS = { reviews: 'Reviews', new: 'New', quick: 'Quick recall', sentences: 'In a sentence', conversation: 'Conversation', recall: 'From memory' };
  const makeSession = (queue, main) => ({ queue, total: queue.length, done: 0, again: 0, missed: [], main: !!main });
  function savedLesson() {
    const l = P.lesson; return l && l.day === today() && l.state && l.state.queue.length ? l.state : null;
  }
  // Up to a share of the new items comes from today's conversation; the rest is strictly by frequency.
  function pickNew(n, scene) {
    const allowed = new Set(nextNew(VOCAB.length).map(v => v.id));
    const fromScene = scene ? scene.items.filter(id => allowed.has(id)).slice(0, Math.floor(n * PLAN.fromConversation)).map(id => BY_ID[id]) : [];
    return fromScene.concat(nextNew(VOCAB.length).filter(v => !fromScene.includes(v)).slice(0, n - fromScene.length)).sort((a, b) => a.step - b.step);
  }
  function startLesson(newItems, scene) {
    const steps = {
      reviews: dueCards(PLAN.reviewCap).map(id => ({ kind: 'card', id })),
      new: newItems.map(v => ({ kind: 'intro', id: v.id })),
      sentences: Array.from({ length: PLAN.sentencePasses }, () => shuffle(newItems.map(v => ({ kind: 'sentence', id: v.id })))).flat(),
      quick: newItems.map(v => ({ kind: 'quick', id: v.id })),
      conversation: scene ? sceneSteps(scene) : [],
      recall: shuffle(newItems.map(v => ({ kind: 'card', id: v.id + ':speak' }))), // Listen and Read cards start tomorrow
    };
    audioWarned = false;
    S = makeSession(PLAN.order.flatMap(sec => (sec === 'quick' ? shuffle(steps.quick.slice()) : steps[sec]).map(x => Object.assign({}, x, { sec }))), true);
    nextStep();
  }
  // Put a step back n places from now, but never in the middle of a conversation.
  function requeue(step, n) {
    let i = Math.min(S.queue.length, n);
    while (i > 0 && i < S.queue.length && S.queue[i - 1].scene && S.queue[i].scene) i++;
    S.queue.splice(i, 0, step); S.total++;
  }
  function nextStep() {
    const step = S.queue.shift();
    if (!step) return screenDone();
    S.cur = step;
    if (S.main) { P.lesson = { day: today(), state: Object.assign({}, S, { queue: [step].concat(S.queue), cur: null }) }; save(); }
    if (step.scene) return sceneStep(step);
    if (step.kind === 'fix') return fixItem(step);
    if (step.kind === 'sentence') return sentenceStep(BY_ID[step.id]);
    if (step.kind === 'quick') return quickStep(BY_ID[step.id], step);
    if (step.kind === 'intro') return screenIntro(BY_ID[step.id]);
    const [vid, type] = step.id.split(':');
    if (vid === 'k') return kanaCard(step.id);
    const v = BY_ID[vid];
    if (!v || !P.cards[step.id]) return nextStep();
    if (!P.introduced[v.id]) { P.introduced[v.id] = Date.now(); }
    reviewCard(v, type, step.id);
  }
  const progressBar = () => `<div class="bar thin" role="progressbar" aria-label="Session progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${S ? Math.round((S.total - S.queue.length) / Math.max(1, S.total) * 100) : 0}"><i style="width:${S ? ((S.total - S.queue.length) / Math.max(1, S.total) * 100).toFixed(0) : 0}%"></i></div>`;
  const topBar = () => `<header><button class="link" id="quit">✕ ${S && S.main ? 'Pause' : 'End'}</button>${progressBar()}${S && S.cur && S.cur.sec ? `<span class="sec">${SECTIONS[S.cur.sec]}</span>` : ''}</header>`;
  function wireQuit() { document.getElementById('quit').onclick = () => { stopAudio(); save(); screenHome(); }; }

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
        requeue({ kind: 'intro', id: v.id, sec: 'new' }, Math.min(3, S.queue.filter(s => s.kind === 'intro').length)); save(); return nextStep();
      }
      introduce(v, n === 'known'); daily().newItems++;
      const sid = v.id + ':speak';
      if (n === 'known') S.queue = S.queue.filter(s => s.scene || !(s.id === v.id || s.id.startsWith(v.id + ':')));
      else if (!S.queue.some(s => s.id === sid)) requeue({ kind: 'card', id: sid, sec: 'recall' }, S.queue.length);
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
    const kana = cid.startsWith('k:'), last = P.cards[cid].last;
    if (!kana && !(last && new Date(last).toDateString() === new Date().toDateString())) recordTry(S.cur && S.cur.sec === 'recall' ? 'n' : 'r', g > 1);
    grade(P.cards[cid], g);
    daily().reviews++; S.done++;
    if (g === 1) { S.again++; requeue({ kind: 'card', id: cid, sec: S.cur && S.cur.sec }, 4); if (!kana) fixNext({ id: cid.split(':')[0] }); }
    save(); nextStep();
  }
  function screenDone() {
    const main = S.main, left = dueCards().length;
    if (main) P.lesson = null;
    S = null; save();
    h(`<header><h1>${main ? 'Lesson done' : 'Practice done'}</h1></header><main>
      <p>Today: ${daily().newItems} new items, ${daily().reviews} cards${daily().scene ? ', 1 conversation' : ''}.</p>
      <p class="muted">Everything comes back when you're about to forget it. Coming back tomorrow matters more than doing more today.</p>
      <button class="big primary" id="home">Home</button>
      ${main && !left && newItemPace().share === 1 && nextNew(1).length ? '<button class="big" id="more">Learn the next 5</button>' : ''}</main>`);
    document.getElementById('home').onclick = screenHome;
    const more = document.getElementById('more'); if (more) more.onclick = () => startLesson(nextNew(5), null);
  }

  /* ---------- after a miss: hear it, say it together, say it alone. The missed step itself comes back a few steps later ---------- */
  function fixNext(what) { // queued as a step, so pausing here and continuing later doesn't repeat the missed one
    if (!PLAN.missRoutine.length) return;
    S.queue.unshift(Object.assign({ kind: 'fix', sec: S.cur && S.cur.sec }, what)); S.total++;
  }
  function fixItem(step) {
    const v = BY_ID[step.id];
    fixScreen({ html: `<div class="jp huge">${wordHTML(v, P.settings.furigana)}</div>`, romaji: v.romaji, en: v.meaning, target: v, play: slow => speak(v.kana, slow) });
  }
  const FIX = {
    hear: ['Listen first. No need to speak yet.', 'Next: say it together'],
    together: ['Say it along with the audio.', 'Next: say it alone'],
    alone: ['Now say it on your own, from memory.', 'Done'],
  };
  function fixScreen(x, i = 0) {
    const name = PLAN.missRoutine[i], alone = name === 'alone', last = i === PLAN.missRoutine.length - 1;
    h(`${topBar()}<main><p class="tag">Fix it · ${i + 1} of ${PLAN.missRoutine.length}</p><p class="center">${FIX[name][0]}</p>
      ${alone ? '' : x.html + (showRomaji() ? `<div class="romaji">${esc(x.romaji)}</div>` : '')}
      <div class="meaning${alone ? ' big' : ''}">${esc(x.en)}</div>
      ${alone ? micWidget() : '<div class="row center"><button class="play-lg" id="play">🔊 Play</button><button id="slow" aria-label="Play slowly">🐢 Slow</button></div>'}
      <div class="actions"><button class="big primary" id="next">${last ? 'Done' : FIX[name][1]}</button></div></main>`);
    wireQuit();
    if (alone) wireMic(x.target);
    else { document.getElementById('play').onclick = () => x.play(); document.getElementById('slow').onclick = () => x.play(true); x.play(); }
    document.getElementById('next').onclick = () => { stopAudio(); if (last) nextStep(); else fixScreen(x, i + 1); };
  }

  /* ---------- quick recall of a new item: English to Japanese, not graded into the schedule ---------- */
  function quickStep(v, step) {
    if (!P.introduced[v.id]) return nextStep();
    h(`${topBar()}<main><p class="tag">Say it in Japanese before you look</p>
      <div class="meaning big">${esc(v.meaning)}</div>${v.reg && v.reg !== 'any' ? `<p class="muted small center">(${esc(v.reg)})</p>` : ''}
      ${micWidget()}
      <div id="answer" hidden><hr><div class="jp huge">${wordHTML(v, P.settings.furigana)}</div>${showRomaji() ? `<div class="romaji">${esc(v.romaji)}</div>` : ''}
        <div class="row center"><button id="play">🔊 Play</button><button id="slow" aria-label="Play slowly">🐢 Slow</button></div></div>
      <div class="actions">
        <div class="grades two" id="grades" hidden><button data-ok="0" class="again">Missed it<small>try again soon</small></button><button data-ok="1" class="good">Said it<small>next</small></button></div>
        <button class="big primary" id="reveal">Show answer</button>
      </div></main>`);
    wireQuit(); wireSaidIt(v, () => speak(v.kana), () => speak(v.kana, true), ok => {
      if (!step.retry) recordTry('n', ok);
      if (!ok) { requeue(Object.assign({}, step, { retry: true }), 3); fixNext({ id: v.id }); }
    });
  }
  // Shared by quick recall and conversation answers: reveal, suggest from the speech check, then Missed it / Said it.
  function wireSaidIt(target, play, slow, onResult, onReveal) {
    let score = null;
    wireMic(target, x => { score = x; });
    document.getElementById('play').onclick = play;
    document.getElementById('slow').onclick = slow;
    document.getElementById('reveal').onclick = () => {
      document.getElementById('answer').hidden = false; document.getElementById('grades').hidden = false; document.getElementById('reveal').hidden = true;
      if (onReveal) onReveal();
      if (score != null) $app.querySelector(`[data-ok="${score >= 0.6 ? 1 : 0}"]`).classList.add('suggest');
      if (P.settings.autoplay) play();
    };
    on('#grades button', 'click', e => { onResult(e.currentTarget.dataset.ok === '1'); save(); nextStep(); });
  }

  /* ---------- a new item in its sentence ---------- */
  function sentenceStep(v) {
    if (!P.introduced[v.id]) return nextStep();
    const kana = v.exRuby.map(([a, r]) => r || a).join('');
    h(`${topBar()}<main><p class="tag">Listen, then say the whole sentence</p>
      <div class="example"><div class="jp">${exHTML(v, P.settings.furigana)}</div></div>
      <div class="row center"><button class="play-lg" id="play">🔊 Play</button><button id="slow" aria-label="Play slowly">🐢 Slow</button></div>
      ${micWidget()}
      <details class="center"><summary>Show the meaning</summary><p>${esc(v.exEn)}</p><p class="muted small"><span class="jp">${esc(written(v))}</span>: ${esc(v.meaning)}</p></details>
      <div class="actions"><button class="big primary" id="next">Next</button></div></main>`);
    wireQuit();
    document.getElementById('play').onclick = () => speak(v.ex);
    document.getElementById('slow').onclick = () => speak(v.ex, true);
    document.getElementById('next').onclick = nextStep;
    wireMic({ kana, kanji: v.ex });
    if (P.settings.autoplay) speak(v.ex);
  }

  /* ---------- conversations: practice the real exchange, not only the words in it ---------- */
  const SCENE_BY_ID = Object.fromEntries(SCENES.map(x => [x.id, x]));
  const atOrLast = (list, i) => list[Math.min(i, list.length - 1)];
  const PARTNER = { pitch: 0.8 }; // a lower voice for the other person
  // One conversation a day: the one most overdue, otherwise the next new one.
  function todaysScene() {
    if (daily().scene || !PLAN.order.includes('conversation')) return null;
    const due = SCENES.filter(x => P.scenes[x.id] && P.scenes[x.id].due <= endOfToday()).sort((a, b) => P.scenes[a.id].due - P.scenes[b.id].due);
    return due[0] || SCENES.find(x => !P.scenes[x.id]) || null;
  }
  function sceneSteps(scene, full) {
    const run = full ? PLAN.conversationRuns[0] : atOrLast(PLAN.conversationRuns, (P.scenes[scene.id] || { runs: 0 }).runs);
    const mine = scene.lines.map((l, i) => l.who === 'Y' ? i : -1).filter(i => i >= 0), sec = 'conversation';
    const steps = run.rounds.flatMap(kind => kind === 'listen' ? [{ scene: scene.id, kind, sec }]
      : mine.map(line => ({ scene: scene.id, kind, line, sec, hide: run.hidePartnerText })));
    return steps.concat({ scene: scene.id, kind: 'finish', sec });
  }
  function sceneStep(step) {
    const scene = SCENE_BY_ID[step.scene]; stopAudio();
    if (!scene) return nextStep();
    ({ listen: sceneListen, repeat: sceneRepeat, hint: sceneAnswer, answer: sceneAnswer, fix: sceneFix, finish: sceneFinish })[step.kind](scene, step);
  }
  const say = (l, slow) => speak(l.jp, slow, l.who === 'P' ? PARTNER : null);
  const lineJP = l => `<span class="jp">${rubyHTML(l.ruby, P.settings.furigana)}</span>`;
  const sceneHead = (scene, tag) => `<p class="tag"><b>${esc(scene.title)}</b> · ${esc(scene.place)}</p><p class="tag">${tag}</p>`;

  function sceneListen(scene) {
    h(`${topBar()}<main>${sceneHead(scene, 'Listen to the whole conversation. Work out what you can before showing the English.')}
      <div class="row center"><button class="play-lg" id="play">🔊 Play all</button><button id="en" aria-pressed="false">Show English</button></div>
      <div class="chat" id="chat">${scene.lines.map((l, i) => `<button class="bubble ${l.who === 'Y' ? 'me' : ''}" data-l="${i}"><small>${l.who === 'Y' ? 'You' : 'Them'}</small>${lineJP(l)}<span class="en" hidden>${esc(l.en)}</span></button>`).join('')}</div>
      <p class="muted small center">Tap a line to hear it again.</p>
      <div class="actions"><button class="big primary" id="next">Next: your turn</button></div></main>`);
    wireQuit();
    const mark = i => $app.querySelectorAll('.bubble').forEach(b => b.classList.toggle('on', +b.dataset.l === i));
    const playFrom = (i, token) => {
      if (token !== playToken) return; mark(i);
      if (i < scene.lines.length) speak(scene.lines[i].jp, false, { pitch: scene.lines[i].who === 'P' ? PARTNER.pitch : 1, onEnd: () => setTimeout(() => playFrom(i + 1, token), 350) });
    };
    document.getElementById('play').onclick = () => playFrom(0, ++playToken);
    on('.bubble', 'click', e => { playToken++; const i = +e.currentTarget.dataset.l; mark(i); say(scene.lines[i]); });
    document.getElementById('en').onclick = e => {
      const show = e.currentTarget.getAttribute('aria-pressed') !== 'true';
      e.currentTarget.setAttribute('aria-pressed', show); e.currentTarget.textContent = show ? 'Hide English' : 'Show English';
      $app.querySelectorAll('.bubble .en').forEach(x => { x.hidden = !show; });
    };
    document.getElementById('next').onclick = () => { stopAudio(); nextStep(); };
    if (P.settings.autoplay) playFrom(0, ++playToken);
  }
  function sceneRepeat(scene, step) {
    const l = scene.lines[step.line];
    h(`${topBar()}<main>${sceneHead(scene, 'Your line. Listen, then say it the same way.')}
      <div class="line">${lineJP(l)}</div>
      ${showRomaji() ? `<div class="romaji">${esc(l.romaji)}</div>` : ''}<div class="meaning">${esc(l.en)}</div>
      <div class="row center"><button class="play-lg" id="play">🔊 Play</button><button id="slow" aria-label="Play slowly">🐢 Slow</button></div>
      ${micWidget()}
      <div class="actions"><button class="big primary" id="next">Next</button></div></main>`);
    wireQuit();
    document.getElementById('play').onclick = () => say(l);
    document.getElementById('slow').onclick = () => say(l, true);
    document.getElementById('next').onclick = nextStep;
    wireMic({ kana: l.kana, kanji: l.jp });
    if (P.settings.autoplay) say(l);
  }
  function sceneFix(scene, step) {
    const l = scene.lines[step.line];
    fixScreen({ html: `<div class="line">${lineJP(l)}</div>`, romaji: l.romaji, en: l.en, target: { kana: l.kana, kanji: l.jp }, play: slow => say(l, slow) });
  }
  const lineHint = l => l.kana.slice(0, Math.ceil(l.kana.length / 3)) + '…';
  // Used for two rounds: 'hint' shows how your line starts, 'answer' shows only its meaning.
  function sceneAnswer(scene, step) {
    const l = scene.lines[step.line], before = scene.lines[step.line - 1];
    const partner = before && before.who === 'P' ? before : null;
    h(`${topBar()}<main>${sceneHead(scene, partner ? 'Listen and answer in Japanese.' : 'You speak first.')}
      ${partner ? `<div class="chat"><button class="bubble" id="partner"><small>Them · tap to hear again</small>${step.hide ? '<span id="ptext" class="muted">🔊 Listen only</span>' : lineJP(partner)}</button></div>` : ''}
      <div class="cue"><small>Your answer means</small><div>${esc(l.en)}</div>${step.kind === 'hint' ? `<small>It starts</small><div class="jp">${esc(lineHint(l))}</div>` : ''}</div>
      ${micWidget()}
      <div id="answer" hidden><hr><div class="line">${lineJP(l)}</div>${showRomaji() ? `<div class="romaji">${esc(l.romaji)}</div>` : ''}
        <div class="row center"><button id="play">🔊 Play</button><button id="slow" aria-label="Play slowly">🐢 Slow</button></div>
        ${partner ? `<p class="muted small center">They said: ${esc(partner.en)}</p>` : ''}</div>
      <div class="actions">
        <div class="grades two" id="grades" hidden><button data-ok="0" class="again">Missed it<small>try again soon</small></button><button data-ok="1" class="good">Said it<small>next line</small></button></div>
        <button class="big primary" id="reveal">Show answer</button>
      </div></main>`);
    wireQuit();
    if (partner) { document.getElementById('partner').onclick = () => say(partner); say(partner); }
    wireSaidIt({ kana: l.kana, kanji: l.jp }, () => say(l), () => say(l, true), ok => { // a missed line comes back at the end of its round, until it is said
      if (ok) return;
      if (step.kind === 'answer' && !S.missed.includes(step.line)) S.missed.push(step.line); // only the from-memory round decides when it returns
      S.queue.splice(S.queue.findIndex(x => x.kind !== step.kind), 0, Object.assign({}, step)); S.total++;
      fixNext({ scene: scene.id, line: step.line });
    }, () => { const pt = document.getElementById('ptext'); if (pt) pt.outerHTML = lineJP(partner); });
  }
  function sceneFinish(scene) {
    const mine = scene.lines.filter(l => l.who === 'Y').length, missed = S.missed.length;
    h(`${topBar()}<main><p class="tag"><b>${esc(scene.title)}</b></p>
      <p class="center">You said ${mine - missed} of ${mine} lines on the first try.</p>
      <section class="card"><h2>Now do it for real</h2><p>${esc(scene.real)}</p>
        <p class="muted small">If someone else at home is learning too, run the conversation once together and swap roles.</p></section>
      <div class="chat">${scene.lines.map(l => `<div class="bubble ${l.who === 'Y' ? 'me' : ''}"><small>${l.who === 'Y' ? 'You' : 'Them'}</small>${lineJP(l)}<span class="en">${esc(l.en)}</span></div>`).join('')}</div>
      <div class="actions"><button class="big primary" id="next">${S.queue.length ? 'Next' : 'Finish'}</button></div></main>`);
    wireQuit();
    document.getElementById('next').onclick = () => {
      const c = P.scenes[scene.id] || { runs: 0, last: '' };
      if (c.last !== today()) { // extra practice on the same day doesn't move the schedule
        const hard = missed / mine > PLAN.conversationRetryAbove;
        c.due = Date.now() + (hard ? 1 : atOrLast(PLAN.conversationGaps, c.runs)) * DAY;
        if (!hard) c.runs++;
        c.last = today(); P.scenes[scene.id] = c;
      }
      daily().scene = daily().scene || scene.id; S.missed = [];
      save(); nextStep();
    };
  }
  function screenScenes() {
    h(`<header><button class="link" id="back">‹ Home</button><h1>Conversations</h1></header><main>
      <p class="muted small">Your lesson picks one a day. Tap any to practice it in full now.</p>
      ${SCENES.map(x => `<button class="big pick scene" data-s="${x.id}"><b>${esc(x.title)}</b><small>${esc(x.place)}${P.scenes[x.id] ? ' · practiced' : ''}</small></button>`).join('')}</main>`);
    document.getElementById('back').onclick = screenHome;
    on('[data-s]', 'click', e => { audioWarned = false; S = makeSession(sceneSteps(SCENE_BY_ID[e.currentTarget.dataset.s], true)); nextStep(); });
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
      S = makeSession(shuffle(r.chars.map(c => ({ kind: 'card', id: 'k:' + c.ch }))));
      nextStep();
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
      <p class="muted small">Each new item is repeated through the lesson, then adds 3 review cards (listen, read, speak). If reviews pile up, the app slows new items down by itself.</p>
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
