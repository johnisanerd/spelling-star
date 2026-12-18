// Background thread that runs the Kokoro neural voice on this device.
// The model (about 92 MB, or 325 MB for the faster graphics-chip version) is
// downloaded once from Hugging Face and then kept in the browser's cache.
import { KokoroTTS, TextSplitterStream } from './vendor/kokoro-1.2.1.web.js';

const MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX';
let tts = null;
let loading = null;
const queue = []; // [{ id, text, voice, speed, priority }], highest priority first
let busy = false;

function post(msg, transfer) { self.postMessage(msg, transfer || []); }

// "Say it now" (2) jumps to the very front; "soon" (1) goes after those;
// background work (0) waits at the back.
function enqueue(job) {
  if (job.priority >= 2) { queue.unshift(job); return; }
  const i = queue.findIndex((j) => j.priority < job.priority);
  if (i === -1) queue.push(job); else queue.splice(i, 0, job);
}

async function load({ device, dtype, voice }) {
  const files = {};
  let lastPct = -1;
  try {
    tts = await KokoroTTS.from_pretrained(MODEL, {
      device,
      dtype,
      progress_callback: (p) => {
        if (p.status === 'progress' && p.file) {
          files[p.file] = [p.loaded || 0, p.total || 0];
          const vals = Object.values(files);
          const total = vals.reduce((a, [, t]) => a + t, 0);
          const loaded = vals.reduce((a, [l]) => a + l, 0);
          const pct = total ? Math.floor((loaded / total) * 100) : 0;
          if (pct !== lastPct) { lastPct = pct; post({ type: 'progress', pct }); }
        }
      },
    });
    // Warm up so the first real word comes back quickly.
    await tts.generate('Hello.', { voice: voice || 'af_heart' });
    post({ type: 'ready', device, dtype });
  } catch (err) {
    tts = null;
    post({ type: 'error', message: String((err && err.message) || err) });
  }
  pump();
}

async function pump() {
  if (busy || !tts) return;
  const job = queue.shift();
  if (!job) return;
  busy = true;
  const t0 = performance.now();
  try {
    // Split into sentences ourselves: kokoro-js 1.2.1's stream() never closes the
    // splitter when given a plain string, so its last sentence would hang.
    const splitter = new TextSplitterStream();
    splitter.push(job.text);
    splitter.close();
    for await (const part of tts.stream(splitter, { voice: job.voice, speed: job.speed })) {
      const data = new Float32Array(part.audio.audio); // copy, then hand it over
      post({ type: 'chunk', id: job.id, audio: data, sr: part.audio.sampling_rate }, [data.buffer]);
    }
    post({ type: 'done', id: job.id, ms: Math.round(performance.now() - t0) });
  } catch (err) {
    post({ type: 'genError', id: job.id, message: String((err && err.message) || err) });
  }
  busy = false;
  pump();
}

self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'load') {
    if (!loading) loading = load(m);
  } else if (m.type === 'gen') {
    enqueue({ id: m.id, text: m.text, voice: m.voice, speed: m.speed, priority: m.priority || 0 });
    pump();
  } else if (m.type === 'promote') {
    const i = queue.findIndex((j) => j.id === m.id);
    if (i >= 0) {
      const job = queue.splice(i, 1)[0];
      job.priority = Math.max(job.priority, m.priority || 0);
      enqueue(job);
    }
  } else if (m.type === 'clear') {
    // Drop background work that hasn't started; tell the page so it can forget it.
    const dropped = queue.splice(0).map((j) => j.id); // (anything already playing finishes)
    if (dropped.length) post({ type: 'dropped', ids: dropped });
  }
};
