(() => {
  'use strict';

  // ---------------------------------------------------------------------------
  // Storage keys and config
  // ---------------------------------------------------------------------------
  const DATA_KEY = 'spellingStar.data.v1';
  const AUTH_KEY = 'spellingStar.auth';
  const SETTINGS_KEY = 'spellingStar.settings';
  const cfg = window.SPELLING_CONFIG || {};

  // ---------------------------------------------------------------------------
  // Small helpers
  // ---------------------------------------------------------------------------
  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Lowercase, trim, collapse spaces, and turn iPad "smart" apostrophes into plain ones.
  const norm = (s) => String(s).replace(/[‘’ʼ]/g, "'").trim().replace(/\s+/g, ' ').toLowerCase();
  const clean = (s) => String(s).replace(/[‘’ʼ]/g, "'").trim().replace(/\s+/g, ' ');
  const pad = (n) => String(n).padStart(2, '0');
  const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const grade = (p) => (p >= 90 ? 'g-great' : p >= 70 ? 'g-good' : 'g-try');
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  function readJSON(key, fallback) {
    try {
      const v = JSON.parse(localStorage.getItem(key));
      return v ?? fallback;
    } catch {
      return fallback;
    }
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function shake(el) {
    if (!el) return;
    el.classList.remove('shake');
    void el.offsetWidth; // restart the animation
    el.classList.add('shake');
  }

  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 3000);
  }

  // ---------------------------------------------------------------------------
  // Screens
  // ---------------------------------------------------------------------------
  const SCREENS = ['login', 'home', 'quiz', 'results', 'progress', 'settings'];
  function show(name) {
    SCREENS.forEach((s) => { $('#' + s).hidden = s !== name; });
    window.scrollTo(0, 0);
    if (name === 'home') renderHome();
    if (name === 'progress') renderProgress();
    if (name === 'settings') renderSettings();
  }
  document.addEventListener('click', (e) => {
    const go = e.target.closest('[data-go]');
    if (go) show(go.dataset.go);
  });

  // ---------------------------------------------------------------------------
  // Settings
  // ---------------------------------------------------------------------------
  const DEFAULT_SETTINGS = { voice: '', rate: 0.85, sounds: true, autoSentence: false };
  const settings = { ...DEFAULT_SETTINGS, ...readJSON(SETTINGS_KEY, {}) };
  const saveSettings = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));

  // ---------------------------------------------------------------------------
  // Progress data. Only test sessions are stored; word stats are worked out
  // from them, so backups from two devices can be merged safely.
  // ---------------------------------------------------------------------------
  let data = loadData();
  function loadData() {
    const d = readJSON(DATA_KEY, null);
    if (d && Array.isArray(d.sessions)) return { version: 1, sessions: d.sessions };
    return { version: 1, sessions: [] };
  }
  const saveData = () => localStorage.setItem(DATA_KEY, JSON.stringify(data));

  function totals() {
    let wins = 0;
    let losses = 0;
    data.sessions.forEach((s) => { wins += s.correct; losses += s.total - s.correct; });
    return { tests: data.sessions.length, wins, losses };
  }

  // word (lowercase) -> { word, wins, losses, streak }
  function wordStats() {
    const stats = new Map();
    data.sessions
      .slice()
      .sort((a, b) => a.at - b.at)
      .forEach((s) => s.results.forEach((r) => {
        const k = norm(r.w);
        const st = stats.get(k) || { word: r.w, wins: 0, losses: 0, streak: 0 };
        if (r.ok) { st.wins++; st.streak++; } else { st.losses++; st.streak = 0; }
        st.word = r.w;
        stats.set(k, st);
      }));
    return stats;
  }

  function sessionsByDay() {
    const m = new Map();
    data.sessions.forEach((s) => {
      const k = dayKey(new Date(s.at));
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(s);
    });
    return m;
  }

  function dayStreak() {
    const days = new Set(data.sessions.map((s) => dayKey(new Date(s.at))));
    const d = new Date();
    if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1); // today isn't over yet
    let n = 0;
    while (days.has(dayKey(d))) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }

  // ---------------------------------------------------------------------------
  // Word lists (words.txt)
  // ---------------------------------------------------------------------------
  let lists = [];            // [{ name, words: [{ word, sentence }] }]
  let wordIndex = new Map(); // lowercase word -> { word, sentence }

  function parseWords(text) {
    const out = [];
    let cur = null;
    const add = (word, sentence) => {
      word = clean(word);
      if (!word) return;
      if (!cur) { cur = { name: 'My words', words: [] }; out.push(cur); }
      if (!cur.words.some((w) => norm(w.word) === norm(word))) cur.words.push({ word, sentence: clean(sentence || '') });
    };
    text.split(/\r?\n/).forEach((raw) => {
      const line = raw.trim();
      if (!line) return;
      if (line.startsWith('##')) {
        cur = { name: line.replace(/^#+/, '').trim() || 'Words', words: [] };
        out.push(cur);
        return;
      }
      if (line.startsWith('#')) return;
      if (line.includes('|')) {
        const [w, ...rest] = line.split('|');
        add(w, rest.join('|'));
      } else {
        line.split(/[,;\t]/).forEach((w) => add(w.replace(/^\d+[.)]\s*/, ''), ''));
      }
    });
    return out.filter((l) => l.words.length);
  }

  async function loadWords() {
    const res = await fetch('words.txt', { cache: 'no-store' });
    if (!res.ok) throw new Error(`Could not load the word list (error ${res.status}).`);
    lists = parseWords(await res.text());
    wordIndex = new Map();
    lists.forEach((l) => l.words.forEach((w) => {
      const k = norm(w.word);
      const prev = wordIndex.get(k);
      if (!prev || (!prev.sentence && w.sentence)) wordIndex.set(k, w);
    }));
  }

  // ---------------------------------------------------------------------------
  // Speech
  // ---------------------------------------------------------------------------
  const synth = 'speechSynthesis' in window ? window.speechSynthesis : null;
  let voices = [];
  const PREFERRED = ['Samantha', 'Ava', 'Allison', 'Google US English', 'Microsoft Aria', 'Microsoft Jenny', 'Susan', 'Karen', 'Moira'];

  function loadVoices() {
    if (!synth) return;
    voices = synth.getVoices().filter((v) => /^en([-_]|$)/i.test(v.lang));
    if (!$('#settings').hidden) renderSettings();
  }
  function currentVoice() {
    if (!voices.length) return null;
    const chosen = voices.find((v) => v.name === settings.voice);
    if (chosen) return chosen;
    for (const p of PREFERRED) {
      const v = voices.find((x) => x.name.includes(p) && /en[-_]US/i.test(x.lang)) || voices.find((x) => x.name.includes(p));
      if (v) return v;
    }
    return voices.find((v) => /en[-_]US/i.test(v.lang)) || voices[0];
  }
  // Speak one or more pieces of text, in order. Must run inside a tap/keypress
  // the first time, or iPads stay silent.
  function say(texts, rateMul = 1) {
    if (!synth) { toast("This browser can't read words out loud."); return; }
    synth.cancel();
    const v = currentVoice();
    [].concat(texts).forEach((text) => {
      const u = new SpeechSynthesisUtterance(text);
      if (v) { u.voice = v; u.lang = v.lang; } else { u.lang = 'en-US'; }
      u.rate = Math.max(0.3, settings.rate * rateMul);
      synth.speak(u);
    });
  }
  if (synth) {
    loadVoices();
    if (typeof synth.addEventListener === 'function') synth.addEventListener('voiceschanged', loadVoices);
    else synth.onvoiceschanged = loadVoices;
  }

  // ---------------------------------------------------------------------------
  // Sounds (generated, no files needed)
  // ---------------------------------------------------------------------------
  let audioCtx;
  function tones(notes) {
    if (!settings.sounds) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      let t = audioCtx.currentTime + 0.01;
      notes.forEach(([freq, dur]) => {
        const o = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        o.type = 'triangle';
        o.frequency.value = freq;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.22, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g).connect(audioCtx.destination);
        o.start(t);
        o.stop(t + dur + 0.05);
        t += dur * 0.85;
      });
    } catch { /* sound is optional */ }
  }
  const soundRight = () => tones([[659, 0.12], [988, 0.22]]);
  const soundWrong = () => tones([[262, 0.18], [196, 0.3]]);
  const soundDone = () => tones([[523, 0.12], [659, 0.12], [784, 0.12], [1047, 0.35]]);

  // ---------------------------------------------------------------------------
  // Login
  // ---------------------------------------------------------------------------
  async function sha256(text) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  const isAuthed = () => !!cfg.passwordHash && localStorage.getItem(AUTH_KEY) === cfg.passwordHash;

  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const pw = $('#password').value;
    if (!window.crypto || !crypto.subtle) { toast('Please open the site with https://'); return; }
    const salt = cfg.salt || '';
    const candidates = [pw, pw.trim()];
    for (const c of candidates) {
      const h = await sha256(salt + c);
      if (h === cfg.passwordHash) {
        localStorage.setItem(AUTH_KEY, h);
        $('#password').value = '';
        $('#login-error').hidden = true;
        await enterApp();
        return;
      }
    }
    $('#login-error').hidden = false;
    shake($('.login-card'));
    $('#password').select();
  });

  async function enterApp() {
    try {
      await loadWords();
      $('#words-error').hidden = true;
    } catch (err) {
      $('#words-error').textContent = err.message;
      $('#words-error').hidden = false;
    }
    show('home');
  }

  // ---------------------------------------------------------------------------
  // Home
  // ---------------------------------------------------------------------------
  const PRAISE = ['Great job!', 'Awesome!', 'You got it!', 'Nailed it!', 'Super speller!', 'Perfect!', 'Way to go!', 'Brilliant!'];

  function trickyWords(stats) {
    return [...stats.entries()]
      .filter(([, s]) => s.losses > 0 && s.streak < 2)
      .sort((a, b) => (b[1].losses - b[1].wins) - (a[1].losses - a[1].wins) || b[1].losses - a[1].losses)
      .slice(0, 10)
      .map(([k, s]) => wordIndex.get(k) || { word: s.word, sentence: '' });
  }

  function listCard({ title, tag, words, featured, stats, emoji }) {
    const mastered = words.filter((w) => (stats.get(norm(w.word)) || {}).streak >= 2).length;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'list-card' + (featured ? ' featured' : '');
    btn.innerHTML = `
      <span class="lc-emoji" aria-hidden="true">${emoji}</span>
      <span class="lc-body">
        ${tag ? `<span class="lc-tag">${esc(tag)}</span>` : ''}
        <span class="lc-title">${esc(title)}</span>
        <span class="lc-sub">${plural(words.length, 'word')} · ${mastered} mastered ⭐</span>
        <span class="lc-bar"><span style="width:${pct(mastered, words.length)}%"></span></span>
      </span>
      <span class="lc-go" aria-hidden="true">▶</span>`;
    btn.addEventListener('click', () => startQuiz(title, words));
    return btn;
  }

  function renderHome() {
    const t = totals();
    const stats = wordStats();
    const streak = dayStreak();
    $('#home-stats').innerHTML = [
      ['🔥', streak, streak === 1 ? 'day streak' : 'day streak'],
      ['📝', t.tests, 'tests taken'],
      ['✅', t.wins, 'words right'],
      ['❌', t.losses, 'words missed'],
    ].map(([i, n, l]) => `<div class="stat"><span class="stat-icon">${i}</span><b>${n}</b><span>${l}</span></div>`).join('');

    const today = sessionsByDay().get(dayKey(new Date())) || [];
    $('#today-line').textContent = today.length
      ? `You practiced ${today.length === 1 ? 'once' : today.length + ' times'} today. Keep it up! 🎉`
      : 'Ready to practice? Pick a list below.';

    const wrap = $('#list-cards');
    wrap.innerHTML = '';
    lists.forEach((l, i) => wrap.appendChild(listCard({
      title: l.name, tag: i === 0 ? 'This week' : '', words: l.words, featured: i === 0, stats, emoji: i === 0 ? '🌟' : '📘',
    })));
    const tricky = trickyWords(stats);
    if (tricky.length) {
      wrap.appendChild(listCard({ title: 'Tricky words', tag: 'Practice', words: tricky, stats, emoji: '🎯' }));
    }
    if (lists.length > 1) {
      const all = [...wordIndex.values()];
      wrap.appendChild(listCard({ title: 'All my words', tag: 'Review', words: all, stats, emoji: '📚' }));
    }
  }

  // ---------------------------------------------------------------------------
  // Quiz
  // ---------------------------------------------------------------------------
  let quiz = null;
  let lastQuiz = null; // { name, words } for "Take it again"

  function startQuiz(name, words) {
    if (!words.length) return;
    lastQuiz = { name, words };
    quiz = {
      name,
      queue: shuffle(words).map((w) => ({ word: w.word, sentence: w.sentence || '', retry: false })),
      index: 0,
      results: [],
      combo: 0,
      bestCombo: 0,
      startedAt: Date.now(),
      state: 'answering',
    };
    show('quiz');
    showWord();
  }

  const current = () => quiz.queue[quiz.index];

  function sayWord(mul = 1) {
    const it = current();
    const parts = [it.word];
    if (settings.autoSentence && it.sentence && mul === 1) parts.push(it.sentence, it.word);
    say(parts, mul);
  }

  function showWord() {
    const item = current();
    quiz.state = 'answering';
    const input = $('#answer');
    input.value = '';
    input.readOnly = false;
    input.className = 'answer';
    $('#feedback').hidden = true;
    $('#feedback').innerHTML = '';
    $('#check-btn').hidden = false;
    $('#sentence-btn').hidden = !item.sentence;
    $('#quiz-label').textContent = item.retry ? 'Second chance! Listen and spell:' : 'Listen and spell:';
    $('#quiz-count').textContent = `${quiz.index + 1} / ${quiz.queue.length}`;
    $('#progress-fill').style.width = pct(quiz.index, quiz.queue.length) + '%';
    input.focus();
    sayWord();
  }

  // Mark the letters of the correct word she left out or got wrong.
  function diffHtml(correct, typed) {
    const a = correct.split('');
    const b = norm(typed).split('');
    const al = a.map((c) => c.toLowerCase());
    const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
    for (let i = a.length - 1; i >= 0; i--) {
      for (let j = b.length - 1; j >= 0; j--) {
        dp[i][j] = al[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    const keep = new Array(a.length).fill(false);
    let i = 0;
    let j = 0;
    while (i < a.length && j < b.length) {
      if (al[i] === b[j]) { keep[i] = true; i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) i++; else j++;
    }
    return a.map((c, k) => (keep[k] ? esc(c) : `<mark>${esc(c)}</mark>`)).join('');
  }

  function showCombo() {
    const el = $('#combo');
    if (quiz.combo >= 3) {
      el.textContent = `🔥 ${quiz.combo} in a row!`;
      el.classList.remove('pop');
      void el.offsetWidth;
      el.classList.add('pop');
    } else {
      el.textContent = '';
    }
  }

  $('#answer-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!quiz) return;
    if (quiz.state === 'correct') { next(); return; }
    if (quiz.state !== 'answering') return;

    const input = $('#answer');
    const typed = input.value;
    if (!typed.trim()) { shake(input); sayWord(); return; }

    const item = current();
    const ok = norm(typed) === norm(item.word);
    input.readOnly = true;
    $('#check-btn').hidden = true;

    if (!item.retry) {
      quiz.results.push({ w: item.word, ok, t: ok ? undefined : clean(typed) });
      if (!ok) quiz.queue.push({ ...item, retry: true });
    } else {
      const r = quiz.results.find((x) => x.w === item.word);
      if (r) r.fixed = ok;
    }

    const fb = $('#feedback');
    fb.hidden = false;
    if (ok) {
      quiz.combo++;
      quiz.bestCombo = Math.max(quiz.bestCombo, quiz.combo);
      soundRight();
      input.classList.add('right');
      const capTip = clean(typed) !== item.word && /[A-Z]/.test(item.word)
        ? `<p class="fb-tip">Tip: <b>${esc(item.word)}</b> starts with a capital letter.</p>` : '';
      fb.innerHTML = `<div class="fb right">
          <div class="fb-title">✅ ${PRAISE[Math.floor(Math.random() * PRAISE.length)]}</div>
          ${capTip}
          <button type="button" class="btn success big" id="next-btn">Continue</button>
        </div>`;
      quiz.state = 'correct';
      $('#next-btn').addEventListener('click', next);
      input.focus();
    } else {
      quiz.combo = 0;
      soundWrong();
      input.classList.add('wrong');
      fb.innerHTML = `<div class="fb wrong">
          <div class="fb-title">Not quite!</div>
          <p class="fb-row">You typed: <span class="typed">${esc(clean(typed))}</span></p>
          <p class="fb-row">The right spelling: <span class="word-diff">${diffHtml(item.word, typed)}</span>
            <button type="button" class="btn icon small" id="spell-btn" aria-label="Spell it out loud">🔊</button></p>
          <form id="retype-form" autocomplete="off">
            <label for="retype">Type it the right way to keep going:</label>
            <div class="retype-row">
              <input id="retype" class="answer small" type="text" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false">
              <button class="btn primary" type="submit">Go</button>
            </div>
          </form>
        </div>`;
      quiz.state = 'retype';
      const spellOut = () => say([`${item.word} is spelled`, item.word.toUpperCase().split('').join(', ')], 0.85);
      $('#spell-btn').addEventListener('click', spellOut);
      $('#retype-form').addEventListener('submit', (ev) => {
        ev.preventDefault();
        const r = $('#retype');
        if (norm(r.value) === norm(item.word)) next();
        else { shake(r); r.select(); }
      });
      $('#retype').focus();
      spellOut();
    }
    showCombo();
  });

  function next() {
    if (!quiz) return;
    quiz.index++;
    if (quiz.index >= quiz.queue.length) finish();
    else showWord();
  }

  $('#say-btn').addEventListener('click', () => { sayWord(); $('#answer').focus(); });
  $('#slow-btn').addEventListener('click', () => { say(current().word, 0.6); $('#answer').focus(); });
  $('#sentence-btn').addEventListener('click', () => {
    const it = current();
    say([it.sentence, it.word]);
    $('#answer').focus();
  });
  $('#quit-btn').addEventListener('click', () => {
    if (!quiz) return;
    if (quiz.results.length === 0 || confirm('Stop this test? It won\'t be saved.')) {
      if (synth) synth.cancel();
      quiz = null;
      show('home');
    }
  });

  function finish() {
    const r = quiz.results;
    const correct = r.filter((x) => x.ok).length;
    const session = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
      at: quiz.startedAt,
      end: Date.now(),
      list: quiz.name,
      total: r.length,
      correct,
      bestCombo: quiz.bestCombo,
      results: r,
    };
    data.sessions.push(session);
    saveData();
    quiz = null;
    renderResults(session);
    show('results');
  }

  // ---------------------------------------------------------------------------
  // Results
  // ---------------------------------------------------------------------------
  function renderResults(s) {
    const p = pct(s.correct, s.total);
    const stars = p >= 90 ? 3 : p >= 70 ? 2 : p >= 50 ? 1 : 0;
    $('#result-stars').innerHTML = [0, 1, 2].map((i) => `<span class="${i < stars ? 'on' : ''}" style="animation-delay:${i * 0.2}s">★</span>`).join('');
    $('#result-score').textContent = `${s.correct} / ${s.total}`;
    $('#result-msg').textContent =
      p === 100 ? "Perfect score! You're a Spelling Star! 🌟"
        : p >= 90 ? 'Amazing work! 🎉'
          : p >= 70 ? 'Nice job! Keep practicing. 👍'
            : p >= 50 ? 'Good effort! Practice the tricky ones. 💪'
              : 'Every try makes you better. Let\'s practice! 💪';
    const mins = Math.max(1, Math.round((s.end - s.at) / 60000));
    $('#result-extra').textContent = `${p}% · ${plural(mins, 'minute')}${s.bestCombo >= 3 ? ` · best streak ${s.bestCombo} in a row 🔥` : ''}`;
    $('#result-list').innerHTML = s.results.map((r) => `<li class="${r.ok ? 'ok' : 'miss'}">
        <span>${r.ok ? '✅' : '❌'} <b>${esc(r.w)}</b></span>
        ${r.ok ? '' : `<span class="muted">you typed “${esc(r.t || '')}”${r.fixed ? ' · got it on the 2nd try' : ''}</span>`}
      </li>`).join('');
    const missed = s.results.filter((r) => !r.ok).map((r) => wordIndex.get(norm(r.w)) || { word: r.w, sentence: '' });
    const pm = $('#practice-missed-btn');
    pm.hidden = !missed.length;
    pm.onclick = () => startQuiz('Missed words', missed);
    soundDone();
    if (p >= 90) confetti();
  }
  $('#again-btn').addEventListener('click', () => { if (lastQuiz) startQuiz(lastQuiz.name, lastQuiz.words); });

  function confetti() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const box = $('#confetti');
    const colors = ['#6c5ce7', '#00b894', '#fdcb6e', '#e17055', '#0984e3', '#fd79a8'];
    for (let i = 0; i < 90; i++) {
      const c = document.createElement('i');
      c.style.left = Math.random() * 100 + 'vw';
      c.style.background = colors[i % colors.length];
      c.style.animationDelay = Math.random() * 0.8 + 's';
      c.style.animationDuration = 2.2 + Math.random() * 1.6 + 's';
      c.style.transform = `rotate(${Math.random() * 360}deg)`;
      box.appendChild(c);
    }
    setTimeout(() => { box.innerHTML = ''; }, 4800);
  }

  // ---------------------------------------------------------------------------
  // Progress
  // ---------------------------------------------------------------------------
  let calMonth = null;
  let selectedDay = null;
  let showAllWords = false;

  function renderProgress() {
    if (!calMonth) { const n = new Date(); calMonth = new Date(n.getFullYear(), n.getMonth(), 1); }
    if (!selectedDay) selectedDay = dayKey(new Date());
    const t = totals();
    const best = data.sessions.reduce((m, s) => Math.max(m, pct(s.correct, s.total)), 0);
    const days = sessionsByDay().size;
    $('#progress-tiles').innerHTML = [
      ['📝', t.tests, 'tests taken'],
      ['📆', days, 'days practiced'],
      ['🔥', dayStreak(), 'day streak'],
      ['✅', t.wins, 'words right'],
      ['❌', t.losses, 'words missed'],
      ['🎯', pct(t.wins, t.wins + t.losses) + '%', 'right overall'],
      ['🏆', best + '%', 'best score'],
    ].map(([i, n, l]) => `<div class="stat"><span class="stat-icon">${i}</span><b>${n}</b><span>${l}</span></div>`).join('');
    renderCalendar();
    renderDayDetail();
    renderTrend();
    renderWordTable();
  }

  function renderCalendar() {
    const byDay = sessionsByDay();
    const y = calMonth.getFullYear();
    const mo = calMonth.getMonth();
    $('#cal-title').textContent = calMonth.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    const startDow = new Date(y, mo, 1).getDay();
    const daysIn = new Date(y, mo + 1, 0).getDate();
    const todayK = dayKey(new Date());
    let html = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => `<div class="cal-dow">${d}</div>`).join('');
    for (let i = 0; i < startDow; i++) html += '<div class="cal-cell empty"></div>';
    let monthTests = 0;
    let monthDays = 0;
    let monthRight = 0;
    let monthTotal = 0;
    for (let d = 1; d <= daysIn; d++) {
      const k = `${y}-${pad(mo + 1)}-${pad(d)}`;
      const ss = byDay.get(k) || [];
      let cls = 'cal-cell';
      let inner = `<span class="cal-num">${d}</span>`;
      if (ss.length) {
        monthTests += ss.length;
        monthDays++;
        ss.forEach((s) => { monthRight += s.correct; monthTotal += s.total; });
        const bestP = Math.max(...ss.map((s) => pct(s.correct, s.total)));
        cls += ' has ' + grade(bestP);
        inner += `<span class="cal-badge">${ss.length}</span><span class="cal-score">${bestP}%</span>`;
      }
      if (k === todayK) cls += ' today';
      if (k === selectedDay) cls += ' selected';
      html += `<button type="button" class="${cls}" data-day="${k}" aria-label="${k}: ${plural(ss.length, 'test')}">${inner}</button>`;
    }
    $('#cal-grid').innerHTML = html;
    $('#cal-summary').textContent = monthTests
      ? `This month: ${plural(monthTests, 'test')} on ${plural(monthDays, 'day')}, ${pct(monthRight, monthTotal)}% of words right`
      : 'No tests this month yet.';
  }

  function renderDayDetail() {
    const ss = (sessionsByDay().get(selectedDay) || []).slice().sort((a, b) => a.at - b.at);
    const [y, m, d] = selectedDay.split('-').map(Number);
    const label = new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
    if (!ss.length) {
      $('#day-detail').innerHTML = `<h3>${esc(label)}</h3><p class="muted">No tests on this day.</p>`;
      return;
    }
    $('#day-detail').innerHTML = `<h3>${esc(label)}</h3>` + ss.map((s) => {
      const p = pct(s.correct, s.total);
      const missed = s.results.filter((r) => !r.ok);
      const time = new Date(s.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
      return `<div class="session-row">
          <span class="pill ${grade(p)}">${p}%</span>
          <span><b>${esc(s.list)}</b> · ${s.correct}/${s.total} right · ${esc(time)}</span>
          ${missed.length ? `<span class="muted">Missed: ${missed.map((r) => `${esc(r.w)} <i>(${esc(r.t || '')})</i>`).join(', ')}</span>` : '<span class="muted">No misses! 🌟</span>'}
        </div>`;
    }).join('');
  }

  function renderTrend() {
    const last = data.sessions.slice().sort((a, b) => a.at - b.at).slice(-20);
    if (!last.length) { $('#trend').innerHTML = '<p class="muted">Take a test to see your scores here.</p>'; return; }
    $('#trend').innerHTML = last.map((s) => {
      const p = pct(s.correct, s.total);
      const when = new Date(s.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      return `<div class="bar-wrap" title="${esc(when)} · ${esc(s.list)} · ${p}%">
          <span class="bar-val">${p}</span>
          <div class="bar ${grade(p)}" style="height:${Math.max(p, 3)}%"></div>
          <span class="bar-lbl">${esc(when)}</span>
        </div>`;
    }).join('');
  }

  function renderWordTable() {
    const rows = [...wordStats().values()].sort((a, b) =>
      pct(a.wins, a.wins + a.losses) - pct(b.wins, b.wins + b.losses) || b.losses - a.losses || a.word.localeCompare(b.word));
    const shown = showAllWords ? rows : rows.slice(0, 15);
    $('#word-rows').innerHTML = shown.length
      ? shown.map((w) => `<tr><td><b>${esc(w.word)}</b></td><td>${w.wins}</td><td>${w.losses}</td><td>${w.streak >= 2 ? '⭐' : ''}</td></tr>`).join('')
      : '<tr><td colspan="4" class="muted">No words yet.</td></tr>';
    const more = $('#show-all-words');
    more.hidden = rows.length <= 15;
    more.textContent = showAllWords ? 'Show fewer' : `Show all ${rows.length} words`;
  }

  $('#show-all-words').addEventListener('click', () => { showAllWords = !showAllWords; renderWordTable(); });
  $('#cal-grid').addEventListener('click', (e) => {
    const cell = e.target.closest('[data-day]');
    if (!cell) return;
    selectedDay = cell.dataset.day;
    renderCalendar();
    renderDayDetail();
  });
  $('#cal-prev').addEventListener('click', () => { calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() - 1, 1); renderCalendar(); });
  $('#cal-next').addEventListener('click', () => { calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 1); renderCalendar(); });

  // ---------------------------------------------------------------------------
  // Settings screen
  // ---------------------------------------------------------------------------
  function renderSettings() {
    const sel = $('#voice-select');
    const cur = currentVoice();
    sel.innerHTML = voices.length
      ? voices.map((v) => `<option value="${esc(v.name)}"${cur && v.name === cur.name ? ' selected' : ''}>${esc(v.name)} (${esc(v.lang)})</option>`).join('')
      : '<option value="">Default voice</option>';
    $('#rate').value = settings.rate;
    $('#rate-val').textContent = `(${Number(settings.rate).toFixed(2)}×)`;
    $('#auto-sentence').checked = settings.autoSentence;
    $('#sounds').checked = settings.sounds;
    $('#no-speech').hidden = !!synth;
  }
  $('#voice-select').addEventListener('change', (e) => { settings.voice = e.target.value; saveSettings(); say('Hello! Let\'s practice spelling.'); });
  $('#rate').addEventListener('input', (e) => { settings.rate = Number(e.target.value); $('#rate-val').textContent = `(${settings.rate.toFixed(2)}×)`; saveSettings(); });
  $('#rate').addEventListener('change', () => say('beautiful'));
  $('#auto-sentence').addEventListener('change', (e) => { settings.autoSentence = e.target.checked; saveSettings(); });
  $('#sounds').addEventListener('change', (e) => { settings.sounds = e.target.checked; saveSettings(); if (settings.sounds) soundRight(); });
  $('#test-voice').addEventListener('click', () => say(['Spell the word: friend.', 'My best friend sits next to me at lunch.', 'friend']));

  $('#export-btn').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `spelling-progress-${dayKey(new Date())}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  $('#import-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const incoming = JSON.parse(await file.text());
      if (!incoming || !Array.isArray(incoming.sessions)) throw new Error('bad file');
      const valid = incoming.sessions.filter((s) => s && s.id && s.at && Array.isArray(s.results));
      const have = new Set(data.sessions.map((s) => s.id));
      const added = valid.filter((s) => !have.has(s.id));
      data.sessions = data.sessions.concat(added).sort((a, b) => a.at - b.at);
      saveData();
      toast(`Loaded ${plural(added.length, 'new test')} from the backup.`);
    } catch {
      toast("That file isn't a Spelling Star backup.");
    }
  });

  $('#logout-btn').addEventListener('click', () => {
    localStorage.removeItem(AUTH_KEY);
    show('login');
  });
  $('#reset-btn').addEventListener('click', () => {
    if (!confirm('Erase ALL tests and scores on this device? This cannot be undone. (Download a backup first if you want to keep them.)')) return;
    if (!confirm('Are you sure? Everything will be erased.')) return;
    data = { version: 1, sessions: [] };
    saveData();
    toast('Progress erased.');
  });

  // ---------------------------------------------------------------------------
  // Start
  // ---------------------------------------------------------------------------
  if (!cfg.passwordHash) {
    document.body.innerHTML = '<p style="padding:2rem;font:18px system-ui">The site is missing its password setup (config.js). See the README.</p>';
    return;
  }
  if (isAuthed()) enterApp();
  else show('login');
})();
