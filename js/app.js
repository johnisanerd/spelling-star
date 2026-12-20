(() => {
  'use strict';

  // ---------------------------------------------------------------------------
  // Storage keys and config
  // ---------------------------------------------------------------------------
  const DATA_KEY = 'spellingStar.data.v1';
  const AUTH_KEY = 'spellingStar.auth';
  const SETTINGS_KEY = 'spellingStar.settings';
  const SYNC_KEY = 'spellingStar.syncKey';      // proves the password to the progress sheet
  const SYNCED_KEY = 'spellingStar.synced';     // ids of tests the sheet has confirmed
  const SYNC_INFO_KEY = 'spellingStar.syncInfo';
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
  const SCREENS = ['login', 'home', 'quiz', 'mquiz', 'results', 'progress', 'settings'];
  let currentScreen = '';
  function show(name) {
    currentScreen = name;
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
  const DEFAULT_SETTINGS = { voice: '', rate: 0.85, sounds: true, autoSentence: false, mathLevel: 1, subject: 'spelling', engine: 'natural', kVoice: 'af_heart', fast: false };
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

  const kindOf = (s) => s.kind || 'spelling';
  function totals(kind) {
    let wins = 0;
    let losses = 0;
    let tests = 0;
    data.sessions.forEach((s) => {
      if (kind && kindOf(s) !== kind) return;
      tests++;
      wins += s.correct;
      losses += s.total - s.correct;
    });
    return { tests, wins, losses };
  }

  // topic id -> { right, missed } across all math tests
  function topicStats() {
    const m = {};
    MathGen.TOPICS.forEach((t) => { m[t.id] = { right: 0, missed: 0 }; });
    data.sessions.filter((s) => kindOf(s) === 'math').forEach((s) => s.results.forEach((r) => {
      if (!m[r.topic]) return;
      if (r.ok) m[r.topic].right++; else m[r.topic].missed++;
    }));
    return m;
  }

  // word (lowercase) -> { word, wins, losses, streak }
  function wordStats() {
    const stats = new Map();
    data.sessions
      .filter((s) => kindOf(s) === 'spelling')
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
  // Best first: downloaded Premium/Enhanced voices and Edge's "Natural" voices sound far less robotic.
  const QUALITY = [/premium/i, /enhanced/i, /natural/i, /neural/i, /online/i];
  const PREFERRED = ['Ava', 'Zoe', 'Evan', 'Allison', 'Nathan', 'Google US English', 'Microsoft Aria', 'Microsoft Jenny', 'Samantha', 'Susan', 'Karen', 'Moira'];

  function loadVoices() {
    if (!synth) return;
    voices = synth.getVoices().filter((v) => /^en([-_]|$)/i.test(v.lang));
    if (!$('#settings').hidden) renderSettings();
  }
  function currentVoice() {
    if (!voices.length) return null;
    const chosen = voices.find((v) => v.name === settings.voice);
    if (chosen) return chosen;
    for (const q of QUALITY) {
      const v = voices.find((x) => q.test(x.name) && /en[-_]US/i.test(x.lang)) || voices.find((x) => q.test(x.name));
      if (v) return v;
    }
    for (const p of PREFERRED) {
      const v = voices.find((x) => x.name.includes(p) && /en[-_]US/i.test(x.lang)) || voices.find((x) => x.name.includes(p));
      if (v) return v;
    }
    return voices.find((v) => /en[-_]US/i.test(v.lang)) || voices[0];
  }
  // Speak one or more pieces of text, in order. Must run inside a tap/keypress
  // the first time, or iPads stay silent.
  const NV = window.NaturalVoice;
  // Kokoro speed 1.0 is a normal pace; the slider's default (0.85) maps to it.
  const kSpeed = (mul) => Math.min(1.5, Math.max(0.5, (settings.rate / 0.85) * mul));
  function say(texts, rateMul = 1) {
    const list = [].concat(texts).filter(Boolean);
    if (settings.engine === 'natural' && NV && NV.speak(list, settings.kVoice, kSpeed(rateMul), (ts) => deviceSpeak(ts, rateMul))) {
      if (synth) synth.cancel();
      return;
    }
    deviceSay(list, rateMul);
  }
  // priority: 0 = whenever, 1 = soon (right after whatever is being said now)
  function prefetchSpeech(texts, priority = 0) {
    if (settings.engine === 'natural' && NV) NV.prefetch(texts, settings.kVoice, kSpeed(1), priority);
  }
  function stopSpeech() {
    if (synth) synth.cancel();
    if (NV) NV.stopAll();
  }
  function startNaturalVoice() {
    if (settings.engine === 'natural' && NV) {
      NV.start({ fast: settings.fast, voice: settings.kVoice });
      warmSpeech();
    }
  }
  // Make every word and sentence in the background, this week's list first,
  // so they all play instantly. Finished clips are saved on the device.
  function warmSpeech() {
    if (settings.engine !== 'natural' || !NV || !lists.length) return;
    const texts = [];
    lists.forEach((l) => l.words.forEach((w) => texts.push(w.word, w.sentence)));
    NV.warm(texts, settings.kVoice, kSpeed(1));
  }
  function deviceSay(texts, rateMul = 1) {
    if (NV) NV.stopAll();
    if (synth) synth.cancel();
    deviceSpeak(texts, rateMul);
  }
  // Queue texts on the device voice without stopping anything else.
  function deviceSpeak(texts, rateMul = 1) {
    if (!synth) { toast("This browser can't read words out loud."); return; }
    const v = currentVoice();
    texts.forEach((text) => {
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
  const syncOn = () => !!cfg.sheetsUrl;
  // With the progress sheet on, a device also needs the sync key, which only
  // a typed password can make, so older logins are asked for it once.
  const isAuthed = () => !!cfg.passwordHash && localStorage.getItem(AUTH_KEY) === cfg.passwordHash
    && (!syncOn() || !!localStorage.getItem(SYNC_KEY));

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
        localStorage.setItem(SYNC_KEY, await sha256('sync:' + salt + c));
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
    startNaturalVoice();
    try {
      await loadWords();
      warmSpeech();
      $('#words-error').hidden = true;
    } catch (err) {
      $('#words-error').textContent = err.message;
      $('#words-error').hidden = false;
    }
    show('home');
    syncNow({ pull: true });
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

  const statTiles = (rows) => rows.map(([i, n, l]) => `<div class="stat"><span class="stat-icon">${i}</span><b>${n}</b><span>${l}</span></div>`).join('');

  function renderHome() {
    const streak = dayStreak();
    const today = sessionsByDay().get(dayKey(new Date())) || [];
    $('#today-line').textContent = today.length
      ? `You practiced ${today.length === 1 ? 'once' : today.length + ' times'} today. Keep it up! 🎉`
      : 'Ready to practice? Pick something below.';

    const subject = settings.subject === 'math' ? 'math' : 'spelling';
    document.querySelectorAll('.subject-tabs .tab').forEach((b) => {
      const on = b.dataset.subject === subject;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on);
    });
    $('#spelling-home').hidden = subject !== 'spelling';
    $('#math-home').hidden = subject !== 'math';
    if (subject === 'math') { renderMathHome(streak); return; }

    const t = totals('spelling');
    const stats = wordStats();
    $('#home-stats').innerHTML = statTiles([
      ['🔥', streak, 'day streak'],
      ['📝', t.tests, 'spelling tests'],
      ['✅', t.wins, 'words right'],
      ['❌', t.losses, 'words missed'],
    ]);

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

  document.querySelectorAll('.subject-tabs .tab').forEach((b) => b.addEventListener('click', () => {
    settings.subject = b.dataset.subject;
    saveSettings();
    renderHome();
  }));
  document.querySelectorAll('.seg [data-level]').forEach((b) => b.addEventListener('click', () => {
    settings.mathLevel = Number(b.dataset.level);
    saveSettings();
    renderHome();
  }));

  // Weaker skills get picked more often in mixed practice.
  function mixWeights(ts) {
    const w = {};
    Object.entries(ts).forEach(([id, s]) => {
      const n = s.right + s.missed;
      const acc = n ? s.right / n : 0.6;
      w[id] = 1 + 3 * (1 - acc);
    });
    return w;
  }

  function topicCard({ title, tag, desc, emoji, featured, stat, onClick }) {
    const n = stat ? stat.right + stat.missed : 0;
    const p = pct(stat ? stat.right : 0, n);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'list-card' + (featured ? ' featured' : '');
    btn.innerHTML = `
      <span class="lc-emoji" aria-hidden="true">${emoji}</span>
      <span class="lc-body">
        ${tag ? `<span class="lc-tag">${esc(tag)}</span>` : ''}
        <span class="lc-title">${esc(title)}</span>
        <span class="lc-sub">${esc(desc)}${stat ? ` · ${n ? `${p}% right` : 'not tried yet'}` : ''}</span>
        ${stat ? `<span class="lc-bar"><span class="${n ? grade(p) : ''}" style="width:${p}%"></span></span>` : ''}
      </span>
      <span class="lc-go" aria-hidden="true">▶</span>`;
    btn.addEventListener('click', onClick);
    return btn;
  }

  function renderMathHome(streak) {
    const t = totals('math');
    $('#math-stats').innerHTML = statTiles([
      ['🔥', streak, 'day streak'],
      ['📝', t.tests, 'math tests'],
      ['✅', t.wins, 'problems right'],
      ['❌', t.losses, 'problems missed'],
    ]);
    const level = settings.mathLevel === 2 ? 2 : 1;
    document.querySelectorAll('.seg [data-level]').forEach((b) => b.classList.toggle('active', Number(b.dataset.level) === level));

    const ts = topicStats();
    const tried = MathGen.TOPICS.filter((tp) => ts[tp.id].right + ts[tp.id].missed >= 5);
    const weakest = tried.sort((a, b) => pct(ts[a.id].right, ts[a.id].right + ts[a.id].missed) - pct(ts[b.id].right, ts[b.id].right + ts[b.id].missed))[0];
    const wrap = $('#topic-cards');
    wrap.innerHTML = '';
    wrap.appendChild(topicCard({
      title: 'Mixed practice', tag: 'Start here', emoji: '🌈', featured: true,
      desc: weakest ? `A bit of everything, with extra ${weakest.name.toLowerCase()}` : 'A bit of everything',
      onClick: () => startMath('mixed'),
    }));
    MathGen.TOPICS.forEach((tp) => wrap.appendChild(topicCard({
      title: tp.name, desc: tp.desc, emoji: tp.emoji, stat: ts[tp.id], onClick: () => startMath(tp.id),
    })));
  }

  // ---------------------------------------------------------------------------
  // Math quiz
  // ---------------------------------------------------------------------------
  const M = window.MathGen;
  let mq = null;
  const topicName = (id) => (M.TOPICS.find((t) => t.id === id) || {}).name || 'Practice';

  function startMath(topic, questions, name) {
    const level = settings.mathLevel === 2 ? 2 : 1;
    const qs = questions || M.makeQuiz(topic, level, 10, mixWeights(topicStats()));
    const title = name || (topic === 'mixed' ? 'Mixed practice' : topicName(topic));
    lastQuiz = { kind: 'math', topic, name: title, questions: questions || null };
    mq = {
      topic, name: title, level,
      queue: qs.map((q) => ({ ...q, retry: false })),
      index: 0, results: [], combo: 0, bestCombo: 0, startedAt: Date.now(), state: 'answering', placed: [],
    };
    show('mquiz');
    showProblem();
    prefetchSpeech(mq.queue.filter((q) => q.listen).map((q) => q.say));
  }

  const curQ = () => mq.queue[mq.index];
  const sayQ = (q) => say(q.say || M.speakify(q.prompt));

  function showProblem() {
    const q = curQ();
    mq.state = 'answering';
    mq.placed = [];
    $('#mq-count').textContent = `${mq.index + 1} / ${mq.queue.length}`;
    $('#mq-fill').style.width = pct(mq.index, mq.queue.length) + '%';
    $('#mq-label').textContent = (q.retry ? 'Second chance! · ' : '') + topicName(q.topic);
    $('#mq-feedback').hidden = true;
    $('#mq-feedback').innerHTML = '';
    if (q.listen) {
      $('#mq-prompt').innerHTML = `<button class="btn speaker" id="mq-listen" type="button" aria-label="Hear it again">🔊</button><p>${M.mathHTML(q.prompt)}</p>`;
      $('#mq-listen').addEventListener('click', () => { say(q.say); focusAnswer(); });
      $('#mq-say').hidden = true;
    } else {
      $('#mq-prompt').innerHTML = `<p>${M.mathHTML(q.prompt)}</p>`;
      $('#mq-say').hidden = false;
    }
    const area = $('#mq-answer');
    if (q.type === 'input') renderInput(area, q);
    else if (q.type === 'choice') renderChoices(area, q);
    else renderOrder(area, q);
    if (q.listen) say(q.say);
    focusAnswer();
  }

  function focusAnswer() {
    const inp = $('#mq-input');
    if (inp && !inp.readOnly) inp.focus();
  }

  const KEYS = ['7', '8', '9', '⌫', '4', '5', '6', '/', '1', '2', '3', '.', '0', ' '];
  function renderInput(area, q) {
    area.innerHTML = `<form id="mq-form" class="mq-form" autocomplete="off">
        <input id="mq-input" class="answer" type="text" inputmode="none" autocomplete="off" autocorrect="off"
               autocapitalize="off" spellcheck="false" placeholder="${esc(q.placeholder || 'your answer')}" aria-label="Your answer">
        <div id="mq-preview" class="mq-preview" aria-hidden="true"></div>
        <div class="keypad">${KEYS.map((k) => `<button type="button" class="key${k === ' ' ? ' wide' : ''}" data-k="${k === ' ' ? 'space' : esc(k)}">${
          k === ' ' ? 'space <small>for 1 1/2</small>' : k === '/' ? '<b>/</b> <small>fraction</small>' : k === '.' ? '<b>.</b> <small>point</small>' : k}</button>`).join('')}</div>
        <button class="btn primary big" id="mq-check" type="submit">Check</button>
      </form>`;
    const inp = $('#mq-input');
    const preview = () => {
      const v = inp.value.trim();
      $('#mq-preview').innerHTML = /\//.test(v) ? M.mathHTML(v) : '';
    };
    inp.addEventListener('input', preview);
    area.querySelectorAll('.key').forEach((b) => {
      b.addEventListener('pointerdown', (e) => e.preventDefault()); // keep the cursor in the box
      b.addEventListener('click', () => {
        if (inp.readOnly) return;
        const k = b.dataset.k;
        if (k === '⌫') inp.value = inp.value.slice(0, -1);
        else inp.value += k === 'space' ? ' ' : k;
        preview();
        inp.focus();
      });
    });
    $('#mq-form').addEventListener('submit', (e) => {
      e.preventDefault();
      if (mq.state !== 'answering') { if (mq.state === 'feedback') nextProblem(); return; }
      if (!inp.value.trim()) { shake(inp); return; }
      const res = M.check(q, inp.value);
      if (res.invalid) {
        toast('Type a number like 3/4, 0.75 or 1 1/2');
        shake(inp);
        return;
      }
      inp.readOnly = true;
      inp.classList.add(res.ok ? 'right' : 'wrong');
      $('#mq-check').hidden = true;
      area.querySelector('.keypad').classList.add('done');
      answered(res.ok, inp.value.trim(), res);
    });
  }

  function renderChoices(area, q) {
    area.innerHTML = `<div class="choices ${q.layout || 'stack'}">${q.choices.map((c, i) =>
      `<button type="button" class="choice" data-i="${i}">${M.mathHTML(c.label)}</button>`).join('')}</div>`;
    area.querySelectorAll('.choice').forEach((b) => b.addEventListener('click', () => {
      if (mq.state !== 'answering') return;
      const c = q.choices[Number(b.dataset.i)];
      const ok = c.value === q.correct;
      area.querySelectorAll('.choice').forEach((x) => {
        x.disabled = true;
        if (q.choices[Number(x.dataset.i)].value === q.correct) x.classList.add('right');
      });
      if (!ok) b.classList.add('wrong');
      answered(ok, q.layout === 'signs' ? q.text.replace('☐', c.label) : c.label, {});
    }));
  }

  function renderOrder(area, q) {
    const draw = () => {
      const placed = mq.placed;
      const done = mq.state !== 'answering';
      area.innerHTML = `
        <div class="order-slots">${q.items.map((_, i) => {
          const it = placed[i] != null ? q.items[placed[i]] : null;
          return `<button type="button" class="slot${it ? ' filled' : ''}" data-slot="${i}" ${done ? 'disabled' : ''}>${it ? M.mathHTML(it.t) : `<span class="slot-n">${i + 1}</span>`}</button>${i < q.items.length - 1 ? '<span class="lt">&lt;</span>' : ''}`;
        }).join('')}</div>
        <p class="order-hint muted">${placed.length < q.items.length ? 'Tap the smallest one first. Tap a box to undo.' : 'Ready? Check your order.'}</p>
        <div class="chips">${q.items.map((it, i) => (placed.includes(i) ? '' : `<button type="button" class="chip" data-i="${i}" ${done ? 'disabled' : ''}>${M.mathHTML(it.t)}</button>`)).join('')}</div>
        <button class="btn primary big" id="order-check" type="button" ${placed.length < q.items.length || done ? 'hidden' : ''}>Check</button>`;
      area.querySelectorAll('.chip').forEach((b) => b.addEventListener('click', () => { mq.placed.push(Number(b.dataset.i)); draw(); }));
      area.querySelectorAll('.slot.filled').forEach((b) => b.addEventListener('click', () => { mq.placed.splice(Number(b.dataset.slot), 1); draw(); }));
      const chk = $('#order-check');
      if (chk) chk.addEventListener('click', () => {
        const vals = mq.placed.map((i) => q.items[i].v);
        const ok = vals.every((v, i) => i === 0 || M.cmp(vals[i - 1], v) < 0);
        mq.state = 'checked';
        draw();
        area.querySelector('.order-slots').classList.add(ok ? 'right' : 'wrong');
        answered(ok, mq.placed.map((i) => q.items[i].t).join(' < '), {});
      });
    };
    draw();
  }

  function answered(ok, typed, res) {
    const q = curQ();
    if (!q.retry) {
      mq.results.push({ topic: q.topic, q: q.text, a: q.answerText, ok, t: ok ? undefined : typed });
      if (!ok) mq.queue.push({ ...q, retry: true });
    } else {
      const r = mq.results.find((x) => x.q === q.text);
      if (r) r.fixed = ok;
    }
    mq.state = 'feedback';
    const fb = $('#mq-feedback');
    fb.hidden = false;
    if (ok) {
      mq.combo++;
      mq.bestCombo = Math.max(mq.bestCombo, mq.combo);
      soundRight();
      fb.innerHTML = `<div class="fb right">
          <div class="fb-title">✅ ${PRAISE[Math.floor(Math.random() * PRAISE.length)]}</div>
          ${res.tip ? `<p class="fb-tip">${M.mathHTML(res.tip)}</p>` : ''}
          ${q.listen ? `<p class="fb-row">You heard: <i>${esc(q.say)}</i></p>` : ''}
          <button type="button" class="btn success big" id="mq-next">Continue</button>
        </div>`;
    } else {
      mq.combo = 0;
      soundWrong();
      fb.innerHTML = `<div class="fb wrong">
          <div class="fb-title">Not quite!</div>
          ${res.why ? `<p class="fb-row"><b>${M.mathHTML(res.why)}</b></p>` : ''}
          ${q.listen ? `<p class="fb-row">You heard: <i>${esc(q.say)}</i></p>` : ''}
          <p class="fb-row">Answer: <span class="m-answer">${M.mathHTML(q.answerText)}</span></p>
          <div class="explain"><b>How to get it:</b> ${M.mathHTML(q.explain)}
            <button type="button" class="btn icon small" id="mq-explain-say" aria-label="Read the explanation">🔊</button></div>
          <button type="button" class="btn success big" id="mq-next">Got it, continue</button>
        </div>`;
      $('#mq-explain-say').addEventListener('click', () => say(M.speakify(q.explain)));
    }
    const combo = $('#mq-combo');
    combo.textContent = mq.combo >= 3 ? `🔥 ${mq.combo} in a row!` : '';
    if (mq.combo >= 3) { combo.classList.remove('pop'); void combo.offsetWidth; combo.classList.add('pop'); }
    $('#mq-next').addEventListener('click', nextProblem);
    $('#mq-next').focus();
  }

  function nextProblem() {
    if (!mq || mq.state !== 'feedback') return;
    mq.index++;
    if (mq.index >= mq.queue.length) finishMath();
    else { showProblem(); window.scrollTo(0, 0); }
  }

  $('#mq-say').addEventListener('click', () => { if (mq) sayQ(curQ()); });
  $('#mq-quit').addEventListener('click', () => {
    if (!mq) return;
    if (mq.results.length === 0 || confirm("Stop this practice? It won't be saved.")) {
      stopSpeech();
      mq = null;
      show('home');
    }
  });

  let lastMissed = [];
  function finishMath() {
    const r = mq.results;
    const correct = r.filter((x) => x.ok).length;
    const session = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
      kind: 'math', topic: mq.topic, level: mq.level,
      at: mq.startedAt, end: Date.now(), list: mq.name,
      total: r.length, correct, bestCombo: mq.bestCombo, results: r,
    };
    lastMissed = mq.queue.filter((q) => !q.retry && !r.find((x) => x.q === q.text).ok).map((q) => ({ ...q, retry: false }));
    data.sessions.push(session);
    saveData();
    mq = null;
    renderResults(session);
    show('results');
    syncNow();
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
    // Make the rest of the words and their sentences in the background.
    prefetchSpeech(quiz.queue.flatMap((q) => [q.word, q.sentence]));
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
    // Have this word's sentence and the next word ready first.
    const nextItem = quiz.queue[quiz.index + 1];
    prefetchSpeech([item.sentence, nextItem && nextItem.word], 1);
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
  $('#sentence-btn').addEventListener('click', () => {
    const it = current();
    say([it.sentence, it.word]);
    $('#answer').focus();
  });
  $('#quit-btn').addEventListener('click', () => {
    if (!quiz) return;
    if (quiz.results.length === 0 || confirm('Stop this test? It won\'t be saved.')) {
      stopSpeech();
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
    syncNow();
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
      p === 100 ? (s.kind === 'math' ? 'Perfect score! You\'re a Math Star! 🌟' : "Perfect score! You're a Spelling Star! 🌟")
        : p >= 90 ? 'Amazing work! 🎉'
          : p >= 70 ? 'Nice job! Keep practicing. 👍'
            : p >= 50 ? 'Good effort! Practice the tricky ones. 💪'
              : 'Every try makes you better. Let\'s practice! 💪';
    const mins = Math.max(1, Math.round((s.end - s.at) / 60000));
    $('#result-extra').textContent = `${p}% · ${plural(mins, 'minute')}${s.bestCombo >= 3 ? ` · best streak ${s.bestCombo} in a row 🔥` : ''}`;
    const second = (r) => (r.fixed ? ' · got it on the 2nd try' : '');
    if (s.kind === 'math') {
      $('#result-list').innerHTML = s.results.map((r) => `<li class="${r.ok ? 'ok' : 'miss'}">
          <span>${r.ok ? '✅' : '❌'} ${MathGen.mathHTML(r.ok && r.q.includes('☐') ? r.a : r.q)}</span>
          ${r.ok ? '' : `<span class="muted">answer ${MathGen.mathHTML(r.a)} · you put ${MathGen.mathHTML(r.t || '')}${second(r)}</span>`}
        </li>`).join('');
      const missedQs = lastMissed;
      $('#practice-missed-btn').textContent = 'Practice the missed problems';
      $('#practice-missed-btn').hidden = !missedQs.length;
      $('#practice-missed-btn').onclick = () => startMath('missed', missedQs.map((q) => ({ ...q })), 'Missed problems');
    } else {
      $('#result-list').innerHTML = s.results.map((r) => `<li class="${r.ok ? 'ok' : 'miss'}">
          <span>${r.ok ? '✅' : '❌'} <b>${esc(r.w)}</b></span>
          ${r.ok ? '' : `<span class="muted">you typed “${esc(r.t || '')}”${second(r)}</span>`}
        </li>`).join('');
      const missed = s.results.filter((r) => !r.ok).map((r) => wordIndex.get(norm(r.w)) || { word: r.w, sentence: '' });
      $('#practice-missed-btn').textContent = 'Practice the missed words';
      $('#practice-missed-btn').hidden = !missed.length;
      $('#practice-missed-btn').onclick = () => startQuiz('Missed words', missed);
    }
    $('#again-btn').textContent = s.kind === 'math' && lastQuiz && !lastQuiz.questions ? 'Practice more' : 'Take it again';
    shownResultId = s.id;
    renderResultSync();
    soundDone();
    if (p >= 90) confetti();
  }
  $('#again-btn').addEventListener('click', () => {
    if (!lastQuiz) return;
    if (lastQuiz.kind === 'math') {
      // Fresh problems for a skill; the same problems again for "missed" practice.
      if (lastQuiz.questions) startMath(lastQuiz.topic, lastQuiz.questions.map((q) => ({ ...q })), lastQuiz.name);
      else startMath(lastQuiz.topic);
    } else startQuiz(lastQuiz.name, lastQuiz.words);
  });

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
    const all = totals();
    const sp = totals('spelling');
    const ma = totals('math');
    const best = data.sessions.reduce((m, s) => Math.max(m, pct(s.correct, s.total)), 0);
    const days = sessionsByDay().size;
    $('#progress-tiles').innerHTML = statTiles([
      ['📝', all.tests, 'tests taken'],
      ['📆', days, 'days practiced'],
      ['🔥', dayStreak(), 'day streak'],
      ['🏆', best + '%', 'best score'],
      ['🔤✅', sp.wins, 'words right'],
      ['🔤❌', sp.losses, 'words missed'],
      ['🔢✅', ma.wins, 'problems right'],
      ['🔢❌', ma.losses, 'problems missed'],
    ]);
    renderCalendar();
    renderDayDetail();
    renderSkills();
    renderTrend();
    renderWordTable();
  }

  function renderSkills() {
    const ts = topicStats();
    const any = Object.values(ts).some((x) => x.right + x.missed);
    $('#skill-rows').innerHTML = any
      ? MathGen.TOPICS.map((tp) => {
        const x = ts[tp.id];
        const n = x.right + x.missed;
        const p = pct(x.right, n);
        return `<div class="skill-row">
            <span class="skill-name">${tp.emoji} ${esc(tp.name)}</span>
            <span class="skill-bar"><span class="${n ? grade(p) : ''}" style="width:${n ? Math.max(p, 4) : 0}%"></span></span>
            <span class="skill-num">${n ? `${p}% <small class="muted">(${x.right}✅ ${x.missed}❌)</small>` : '<small class="muted">not tried</small>'}</span>
          </div>`;
      }).join('')
      : '<p class="muted">Do some fractions &amp; decimals practice to see each skill here.</p>';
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
      ? `This month: ${plural(monthTests, 'test')} on ${plural(monthDays, 'day')}, ${pct(monthRight, monthTotal)}% of answers right`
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
          <span>${kindOf(s) === 'math' ? '🔢' : '🔤'} <b>${esc(s.list)}</b> · ${s.correct}/${s.total} right · ${esc(time)}</span>
          ${!missed.length ? '<span class="muted">No misses! 🌟</span>'
            : kindOf(s) === 'math'
              ? `<span class="muted">Missed:<br>${missed.map((r) => `• ${MathGen.mathHTML(r.q)} <i>(answer ${MathGen.mathHTML(r.a)}, put ${MathGen.mathHTML(r.t || '')})</i>`).join('<br>')}</span>`
              : `<span class="muted">Missed: ${missed.map((r) => `${esc(r.w)} <i>(${esc(r.t || '')})</i>`).join(', ')}</span>`}
        </div>`;
    }).join('');
  }

  function renderTrend() {
    const last = data.sessions.slice().sort((a, b) => a.at - b.at).slice(-20);
    if (!last.length) { $('#trend').innerHTML = '<p class="muted">Take a test to see your scores here.</p>'; return; }
    $('#trend').innerHTML = last.map((s) => {
      const p = pct(s.correct, s.total);
      const when = new Date(s.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      return `<div class="bar-wrap" title="${esc(when)} · ${kindOf(s) === 'math' ? 'Math' : 'Spelling'}: ${esc(s.list)} · ${p}%">
          <span class="bar-val">${p}</span>
          <div class="bar ${grade(p)}" style="height:${Math.max(p, 3)}%"></div>
          <span class="bar-lbl">${kindOf(s) === 'math' ? '🔢' : '🔤'}<br>${esc(when)}</span>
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
    document.querySelectorAll('input[name="engine"]').forEach((r) => { r.checked = r.value === settings.engine; });
    $('#nv-voice').innerHTML = NV.VOICES.map((v) => `<option value="${v.id}"${v.id === settings.kVoice ? ' selected' : ''}>${esc(v.name)}</option>`).join('');
    $('#nv-options').hidden = settings.engine !== 'natural';
    $('#nv-fast-row').hidden = !NV.hasWebGPU();
    $('#nv-fast').checked = settings.fast;
    renderVoiceStatus(NV.status());
    renderSyncStatus();
  }
  document.querySelectorAll('input[name="engine"]').forEach((r) => r.addEventListener('change', () => {
    settings.engine = r.value;
    saveSettings();
    if (settings.engine === 'natural') startNaturalVoice();
    renderSettings();
  }));
  $('#nv-voice').addEventListener('change', (e) => {
    settings.kVoice = e.target.value;
    saveSettings();
    say("Hi! I'll read your spelling words.");
    warmSpeech();
  });
  $('#nv-fast').addEventListener('change', (e) => {
    settings.fast = e.target.checked;
    saveSettings();
    startNaturalVoice();
    renderSettings();
  });
  $('#voice-select').addEventListener('change', (e) => { settings.voice = e.target.value; saveSettings(); deviceSay(['Hello! Let\'s practice spelling.']); });
  $('#rate').addEventListener('input', (e) => { settings.rate = Number(e.target.value); $('#rate-val').textContent = `(${settings.rate.toFixed(2)}×)`; saveSettings(); });
  $('#rate').addEventListener('change', () => { say('beautiful'); warmSpeech(); });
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
      const added = mergeSessions(incoming.sessions);
      toast(`Loaded ${plural(added, 'new test')} from the backup.`);
      syncNow();
    } catch {
      toast("That file isn't a Spelling Star backup.");
    }
  });

  $('#logout-btn').addEventListener('click', () => {
    localStorage.removeItem(AUTH_KEY);
    localStorage.removeItem(SYNC_KEY);
    show('login');
  });
  $('#reset-btn').addEventListener('click', () => {
    const ask = syncOn()
      ? 'Erase all tests and scores on this device? They stay in the progress sheet and come back the next time the app opens. To remove tests for good, delete their rows in the Google Sheet.'
      : 'Erase ALL tests and scores on this device? This cannot be undone. (Download a backup first if you want to keep them.)';
    if (!confirm(ask)) return;
    if (!confirm('Are you sure? Everything will be erased.')) return;
    data = { version: 1, sessions: [] };
    saveData();
    toast('Progress erased.');
  });

  // ---------------------------------------------------------------------------
  // Progress sheet sync (Google Sheet + Apps Script, see sheets/SETUP.md).
  // Tests are always saved on the device first; the sheet gets a copy, and on
  // start the app pulls the sheet's copy back so any device has the history.
  // ---------------------------------------------------------------------------
  const synced = new Set(readJSON(SYNCED_KEY, []));
  const sync = { busy: false, lastOk: readJSON(SYNC_INFO_KEY, {}).lastOk || 0, error: '' };
  let shownResultId = null;
  let syncChain = Promise.resolve();
  const saveSynced = () => localStorage.setItem(SYNCED_KEY, JSON.stringify([...synced]));
  const pendingSessions = () => data.sessions.filter((s) => !synced.has(s.id));

  // Adds sessions not already here; returns how many were added.
  function mergeSessions(list) {
    const valid = (Array.isArray(list) ? list : []).filter((s) => s && s.id && s.at && Array.isArray(s.results));
    const have = new Set(data.sessions.map((s) => s.id));
    const added = valid.filter((s) => !have.has(s.id) && have.add(s.id));
    if (added.length) {
      data.sessions = data.sessions.concat(added).sort((a, b) => a.at - b.at);
      saveData();
    }
    return added.length;
  }

  async function callSheet(action, extra = {}) {
    // text/plain keeps this a "simple" request: Apps Script can't answer a CORS preflight.
    const res = await fetch(cfg.sheetsUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ key: localStorage.getItem(SYNC_KEY), action, ...extra }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const out = await res.json();
    if (!out || !out.ok) throw new Error((out && out.error) || 'no answer');
    return out;
  }

  async function doSync(pull) {
    if (!syncOn() || !localStorage.getItem(SYNC_KEY)) return;
    if (!pull && !pendingSessions().length) return;
    if (navigator.onLine === false) { sync.error = 'offline'; renderSyncStatus(); return; }
    sync.busy = true;
    renderSyncStatus();
    try {
      if (pull) {
        const out = await callSheet('pull');
        const list = Array.isArray(out.sessions) ? out.sessions : [];
        list.forEach((s) => s && s.id && synced.add(s.id));
        saveSynced();
        if (mergeSessions(list)) {
          if (currentScreen === 'home') renderHome();
          if (currentScreen === 'progress') renderProgress();
        }
      }
      let pending = pendingSessions();
      while (pending.length) {
        const out = await callSheet('save', { sessions: pending.slice(0, 20) });
        (out.saved || []).forEach((id) => synced.add(id));
        saveSynced();
        const left = pendingSessions();
        if (left.length >= pending.length) throw new Error('the sheet did not take the tests');
        pending = left;
      }
      sync.lastOk = Date.now();
      sync.error = '';
      localStorage.setItem(SYNC_INFO_KEY, JSON.stringify({ lastOk: sync.lastOk }));
    } catch (err) {
      sync.error = (err && err.message) || String(err);
    } finally {
      sync.busy = false;
      renderSyncStatus();
    }
  }
  // One sync at a time; later calls wait their turn.
  function syncNow({ pull = false } = {}) {
    syncChain = syncChain.then(() => doSync(pull)).catch(() => {});
    return syncChain;
  }
  window.addEventListener('online', () => syncNow());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncNow(); });

  function syncErrorText(e) {
    if (e === 'wrong key') return "The sheet didn't accept the password. In the sheet, run Spelling Star → Set password… again.";
    if (e === 'not set up') return 'The sheet has no password yet. In the sheet, run Spelling Star → Set password….';
    if (e === 'offline') return 'No internet right now.';
    return `Couldn't reach the sheet (${e}).`;
  }
  function renderSyncStatus() {
    renderResultSync();
    const line = $('#sync-status');
    if (!line) return;
    $('#sync-now').hidden = !syncOn();
    if (!syncOn()) { line.textContent = 'Not set up. Progress is saved on this device only.'; return; }
    const n = pendingSessions().length;
    const time = sync.lastOk ? new Date(sync.lastOk).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '';
    if (sync.busy) line.textContent = 'Sending to the progress sheet…';
    else if (n) line.textContent = `${plural(n, 'test')} waiting to send.${sync.error ? ' ' + syncErrorText(sync.error) : ''}`;
    else if (sync.error) line.textContent = `All tests are saved. ${syncErrorText(sync.error)}`;
    else line.textContent = `All tests are saved to the progress sheet ✓${time ? ` (checked ${time})` : ''}`;
  }
  function renderResultSync() {
    const el = $('#result-sync');
    if (!el) return;
    if (!syncOn() || !shownResultId) { el.hidden = true; return; }
    el.hidden = false;
    el.textContent = synced.has(shownResultId) ? 'Saved to the progress sheet ✓'
      : sync.busy ? 'Saving to the progress sheet…'
        : 'Saved on this device. It will go to the progress sheet when the internet is back.';
  }
  $('#sync-now').addEventListener('click', () => syncNow({ pull: true }));

  // ---------------------------------------------------------------------------
  // Natural voice status (home banner, settings line, "thinking" speaker)
  // ---------------------------------------------------------------------------
  function voiceStatusText(st) {
    if (settings.engine !== 'natural') return 'Using the device voice.';
    if (st.state === 'loading') return st.progress < 100
      ? `Downloading the natural voice (one time only)… ${st.progress}%`
      : 'Warming up the natural voice…';
    if (st.state === 'ready') return `Natural voice is ready ✨ (${st.mode === 'webgpu' ? 'fast mode, graphics chip' : 'standard mode'})`;
    if (st.state === 'error') return `Natural voice couldn't start here, so the device voice is being used. (${st.error})`;
    return 'Natural voice is off.';
  }
  function renderVoiceStatus(st) {
    const home = $('#voice-status');
    const warming = st.state === 'ready' && st.warmTotal > 0 && st.warmed < st.warmTotal;
    const show = settings.engine === 'natural' && (st.state === 'loading' || warming);
    home.hidden = !show;
    if (show) {
      const text = warming ? `Getting the words ready to read aloud… ${st.warmed} of ${st.warmTotal}` : voiceStatusText(st);
      const pctDone = warming ? pct(st.warmed, st.warmTotal) : st.progress;
      home.innerHTML = `🎙️ ${esc(text)} <small>(you can start anytime)</small><span class="vs-bar"><span style="width:${pctDone}%"></span></span>`;
    }
    const line = $('#nv-status');
    if (line) line.textContent = voiceStatusText(st);
    document.body.classList.toggle('voice-busy', !!st.busy);
  }
  if (NV) NV.onChange(renderVoiceStatus);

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
