// Natural voice: talks to the Kokoro background thread, caches the audio it
// makes, and plays it with Web Audio. If anything goes wrong, speak() returns
// false and the app uses the device's built-in voice instead.
(() => {
  'use strict';

  const VOICES = [
    { id: 'af_heart', name: 'Heart (American, warm)' },
    { id: 'af_bella', name: 'Bella (American, bright)' },
    { id: 'af_nicole', name: 'Nicole (American, soft)' },
    { id: 'am_michael', name: 'Michael (American)' },
    { id: 'am_puck', name: 'Puck (American, playful)' },
    { id: 'am_fenrir', name: 'Fenrir (American, deep)' },
    { id: 'bf_emma', name: 'Emma (British)' },
    { id: 'bm_george', name: 'George (British)' },
  ];

  let worker = null;
  let state = 'off'; // off | loading | ready | error
  let progress = 0;
  let errorMsg = '';
  let mode = null;
  const listeners = new Set();
  const cache = new Map(); // id -> { chunks: Float32Array[], sr, done, failed, waiters:Set }
  let ctx = null;
  let sources = [];
  let playToken = 0;
  let waiting = 0;
  const FIRST_WAIT_MS = 12000;

  const supported = () => typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined' && !!(window.AudioContext || window.webkitAudioContext);
  const hasWebGPU = () => !!navigator.gpu;
  const emit = () => listeners.forEach((fn) => { try { fn(status()); } catch { /* ignore */ } });
  const status = () => ({ state, progress, error: errorMsg, mode, busy: waiting > 0, warmed: warmIds.size - warmPending(), warmTotal: warmIds.size });

  // ---- Saved clips: finished audio is kept on the device (IndexedDB), so the
  // words are ready instantly next time the app opens.
  const DB_NAME = 'spellingStarVoice';
  const STORE = 'clips';
  let dbp = null;
  function db() {
    if (!('indexedDB' in window)) return Promise.resolve(null);
    if (!dbp) {
      dbp = new Promise((res) => {
        try {
          const r = indexedDB.open(DB_NAME, 1);
          r.onupgradeneeded = () => r.result.createObjectStore(STORE);
          r.onsuccess = () => res(r.result);
          r.onerror = () => res(null);
        } catch { res(null); }
      });
    }
    return dbp;
  }
  async function idbGet(id) {
    const d = await db();
    if (!d) return null;
    return new Promise((res) => {
      try {
        const q = d.transaction(STORE, 'readonly').objectStore(STORE).get(id);
        q.onsuccess = () => res(q.result || null);
        q.onerror = () => res(null);
      } catch { res(null); }
    });
  }
  async function idbPut(id, val) {
    const d = await db();
    if (!d) return;
    try { d.transaction(STORE, 'readwrite').objectStore(STORE).put(val, id); } catch { /* storage full or blocked */ }
  }
  function joinChunks(chunks) {
    const out = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
    let o = 0;
    chunks.forEach((c) => { out.set(c, o); o += c.length; });
    return out;
  }

  // ---- Warm-up: make every word ahead of time.
  const warmIds = new Set();
  const warmPending = () => [...warmIds].filter((id) => { const e = cache.get(id); return !e || (!e.done && !e.failed); }).length;
  let warmRun = 0;

  function audioCtx() {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    return ctx;
  }
  // iPads only allow sound after a tap, so wake the audio on every tap.
  function unlock() {
    const c = audioCtx();
    if (c.state === 'suspended') c.resume();
    if (!unlock.done) {
      unlock.done = true;
      const b = c.createBuffer(1, 1, 22050);
      const s = c.createBufferSource();
      s.buffer = b;
      s.connect(c.destination);
      s.start(0);
    }
  }
  ['pointerdown', 'keydown', 'touchend'].forEach((ev) => document.addEventListener(ev, unlock, { capture: true, passive: true }));

  function start({ fast = false, voice = 'af_heart' } = {}) {
    if (!supported()) { state = 'error'; errorMsg = 'This browser cannot run the natural voice.'; emit(); return; }
    const want = fast && hasWebGPU() ? 'webgpu' : 'wasm';
    if (worker && mode === want && state !== 'error') return;
    stopAll();
    if (worker) worker.terminate();
    cache.clear();
    mode = want;
    state = 'loading';
    progress = 0;
    errorMsg = '';
    worker = new Worker('js/tts-worker.js', { type: 'module' });
    worker.onmessage = onMsg;
    worker.onerror = (e) => { state = 'error'; errorMsg = e.message || 'The voice engine stopped.'; emit(); };
    worker.postMessage({ type: 'load', device: want, dtype: want === 'webgpu' ? 'fp32' : 'q8', voice });
    emit();
  }

  function stop() {
    stopAll();
    if (worker) worker.terminate();
    worker = null;
    cache.clear();
    state = 'off';
    emit();
  }

  function wake(e) { e.waiters.forEach((r) => r()); e.waiters.clear(); }

  function onMsg(ev) {
    const m = ev.data;
    if (m.type === 'progress') { progress = m.pct; emit(); return; }
    if (m.type === 'ready') { state = 'ready'; progress = 100; emit(); return; }
    if (m.type === 'error') { state = 'error'; errorMsg = m.message; emit(); return; }
    if (m.type === 'dropped') { m.ids.forEach((id) => { const e = cache.get(id); if (e && !e.chunks.length) cache.delete(id); }); return; }
    const e = cache.get(m.id);
    if (!e) return;
    if (m.type === 'chunk') { e.chunks.push(m.audio); e.sr = m.sr; }
    if (m.type === 'done') {
      e.done = true;
      if (e.chunks.length) idbPut(m.id, { sr: e.sr, audio: joinChunks(e.chunks) });
    }
    if (m.type === 'genError') e.failed = true;
    wake(e);
    if ((m.type === 'done' || m.type === 'genError') && warmIds.has(m.id)) emit();
  }

  const keyOf = (text, voice, speed) => `${voice}|${speed.toFixed(2)}|${text}`;

  // priority: 2 = say it now, 1 = soon, 0 = whenever
  function request(text, voice, speed, priority) {
    const id = keyOf(text, voice, speed);
    let e = cache.get(id);
    if (!e) {
      e = { chunks: [], sr: 24000, done: false, failed: false, waiters: new Set() };
      cache.set(id, e);
      worker.postMessage({ type: 'gen', id, text, voice, speed, priority });
    } else if (priority > 0 && !e.done && !e.chunks.length) {
      worker.postMessage({ type: 'promote', id, priority });
    }
    return e;
  }

  // Make audio ahead of time (for the next words in a test).
  function prefetch(texts, voice, speed, priority = 0) {
    if (!worker || (state !== 'ready' && state !== 'loading')) return;
    texts.filter(Boolean).forEach((t) => request(t, voice, speed, priority));
  }
  function clearQueue() { if (worker) worker.postMessage({ type: 'clear' }); }

  // Get every text ready, in order: load saved clips from the device, and queue
  // the rest to be made in the background (behind anything she asks for now).
  async function warm(texts, voice, speed) {
    if (!worker || (state !== 'ready' && state !== 'loading')) return;
    const run = ++warmRun;
    warmIds.clear();
    const list = [...new Set(texts.filter(Boolean))];
    list.forEach((t) => warmIds.add(keyOf(t, voice, speed)));
    emit();
    for (const t of list) {
      if (run !== warmRun || !worker) return;
      const id = keyOf(t, voice, speed);
      if (cache.has(id)) continue;
      const saved = await idbGet(id);
      if (run !== warmRun || !worker) return;
      if (cache.has(id)) continue;
      if (saved && saved.audio && saved.audio.length) {
        cache.set(id, { chunks: [saved.audio], sr: saved.sr || 24000, done: true, failed: false, waiters: new Set() });
      } else {
        request(t, voice, speed, 0);
      }
    }
    emit();
  }

  function stopAll() {
    playToken++;
    sources.forEach((s) => { try { s.stop(); } catch { /* already stopped */ } });
    sources = [];
    if (waiting) { waiting = 0; emit(); }
  }

  // Speak the texts in order. Returns false if the natural voice isn't ready,
  // so the caller can use the device voice. fallback(texts) speaks pieces that
  // fail or take too long with the device voice.
  function speak(texts, voice, speed, fallback) {
    if (state !== 'ready' || !worker) return false;
    stopAll();
    const token = playToken;
    const c = audioCtx();
    if (c.state === 'suspended') c.resume();
    const list = texts.filter(Boolean);
    // Ask for them last-to-first so the first one ends up at the front of the line.
    const entries = list.slice().reverse().map((t) => request(t, voice, speed, 2)).reverse();
    let at = 0;
    (async () => {
      for (let k = 0; k < entries.length; k++) {
        const e = entries[k];
        let i = 0;
        for (;;) {
          if (token !== playToken) return;
          if (i < e.chunks.length) {
            const data = e.chunks[i++];
            const buf = c.createBuffer(1, data.length, e.sr);
            buf.copyToChannel(data, 0);
            const src = c.createBufferSource();
            src.buffer = buf;
            src.connect(c.destination);
            at = Math.max(at, c.currentTime + 0.03);
            src.start(at);
            at += buf.duration;
            sources.push(src);
            continue;
          }
          if (e.failed) {
            if (fallback) fallback([list[k]]);
            cache.delete(keyOf(list[k], voice, speed));
            break;
          }
          if (e.done) break;
          waiting++; emit();
          // Never leave her in silence: if nothing has played yet and the voice
          // takes too long, say it with the device voice instead.
          const timedOut = await new Promise((r) => {
            const t = setTimeout(() => r(true), at === 0 ? FIRST_WAIT_MS : 20000);
            e.waiters.add(() => { clearTimeout(t); r(false); });
          });
          waiting = Math.max(0, waiting - 1); emit();
          if (token !== playToken) return;
          if (timedOut) {
            if (fallback) fallback(list.slice(k));
            return;
          }
        }
        at += 0.3; // short pause between pieces
      }
    })();
    return true;
  }

  window.NaturalVoice = {
    VOICES, start, stop, speak, prefetch, warm, clearQueue, stopAll, supported, hasWebGPU,
    status, onChange: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
  };
})();
