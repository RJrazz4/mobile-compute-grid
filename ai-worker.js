// ai-worker.js v4 — chunk execution (Mode A/B/C) + Dost Phone Bada Model API
// Bada model (5GB-class) ek baar download hokar browser Cache me rehta hai,
// phir Master MQTT API se chat call karta hai, tokens stream hokar wapas jaate hain.
import { pipeline, env, TextStreamer } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.3.3/dist/transformers.min.js';
env.allowLocalModels = false;
env.useBrowserCache = true; // model files Cache Storage me — dobara download nahi
const cache = {};

// Bade se chhota fallback chain: phone RAM/cache kam pade to khud neeche utrega
const BIG_CHAIN = [
  'onnx-community/Qwen2.5-7B-Instruct',   // ~4.7GB q4 (5GB-class)
  'onnx-community/Qwen2.5-3B-Instruct',   // ~1.9GB q4
  'onnx-community/Qwen2.5-1.5B-Instruct', // ~1.0GB q4
  'onnx-community/Qwen2.5-0.5B-Instruct', // ~0.4GB q4
];
let loadedBig = null; // {model, pipe}

async function getPipe(task, model, progress) {
  const key = task + '/' + model; if (cache[key]) return cache[key];
  const device = navigator.gpu ? 'webgpu' : 'wasm';
  const big = /7B|3B/.test(model);
  progress({ type: 'status', msg: 'Model load: ' + model + ' (' + device + ')', percent: 5 });
  try {
    cache[key] = await pipeline(task, model, { device, dtype: 'q4',
      progress_callback: p => { if (p.status === 'progress')
        progress({ type: 'download', file: p.file, percent: Math.min(90, Math.round(p.progress || 0)) }); } });
  } catch (e) {
    if (device !== 'wasm') { progress({ type: 'status', msg: 'WebGPU fail, WASM fallback' });
      cache[key] = await pipeline(task, model, { device: 'wasm', dtype: big ? 'q4' : 'q8' }); }
    else throw e;
  }
  return cache[key];
}

// Bada model load karo; fail (RAM/cache) ho to chain me neeche wala try karo
async function loadBig(want, progress) {
  if (loadedBig && (!want || loadedBig.model === want)) return loadedBig;
  const start = Math.max(0, BIG_CHAIN.indexOf(want));
  const chain = BIG_CHAIN.slice(start >= 0 ? start : 0);
  let lastErr;
  for (const model of chain) {
    try {
      progress({ type: 'status', msg: '⬇ Model download/cache: ' + model + ' (pehli baar time lagega, screen ON rakho)' });
      const pipe = await getPipe('text-generation', model, progress);
      loadedBig = { model, pipe };
      progress({ type: 'model-ready', model, percent: 100,
        msg: '✅ Model taiyaar: ' + model + (model !== want ? ' (bada wala phone par nahi chala, ye fallback chala)' : '') });
      return loadedBig;
    } catch (e) {
      lastErr = e; delete cache['text-generation/' + model];
      progress({ type: 'status', msg: '⚠ ' + model + ' load fail (' + String(e?.message || e).slice(0, 120) + ') — chhota model try kar raha' });
    }
  }
  throw lastErr || new Error('Koi model load nahi hua');
}

const blobToDataURL = b => new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); });

async function renderFrames(d, progress) { // Mode B: apna frame range, Canvas render
  const { frameStart, frameEnd, prompt } = d, total = frameEnd - frameStart + 1, frames = [];
  const cv = new OffscreenCanvas(320, 180), ctx = cv.getContext('2d'), t0 = performance.now();
  const seed = [...(prompt || 'grid')].reduce((s, c) => s + c.charCodeAt(0), 0);
  for (let f = frameStart; f <= frameEnd; f++) {
    const t = f / 30, hue = (seed + f * 2) % 360;
    const g = ctx.createLinearGradient(0, 0, 320, 180);
    g.addColorStop(0, `hsl(${hue},80%,${25 + 20 * Math.sin(t)}%)`);
    g.addColorStop(1, `hsl(${(hue + 90) % 360},80%,15%)`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, 320, 180);
    ctx.fillStyle = '#fff'; ctx.beginPath();
    ctx.arc(160 + 110 * Math.sin(t), 90 + 45 * Math.cos(t * 1.3), 26, 0, 7); ctx.fill();
    ctx.font = 'bold 20px system-ui'; ctx.fillText('Frame ' + f, 12, 30);
    ctx.font = '13px system-ui'; ctx.fillText((prompt || '').slice(0, 42), 12, 168);
    frames.push(await blobToDataURL(await cv.convertToBlob({ type: 'image/webp', quality: .75 })));
    if (f % 5 === 0 || f === frameEnd) {
      const done = f - frameStart + 1, secs = (performance.now() - t0) / 1000;
      progress({ type: 'progress', percent: Math.round(done / total * 100), speed: done / Math.max(secs, .01) });
    }
  }
  return frames;
}

self.onmessage = async e => {
  const d = e.data, t0 = performance.now();
  const progress = x => self.postMessage({ id: d.id, jobId: d.jobId, chunkId: d.chunkId,
    index: d.index, attempt: d.attempt, reqId: d.reqId, api: !!d.api, ...x });
  try {
    // ---- Dost Phone API: bada model preload/cache ----
    if (d.kind === 'preload') {
      const { model } = await loadBig(d.model, progress);
      progress({ type: 'result', result: 'Model cache taiyaar: ' + model, model,
        ms: Math.round(performance.now() - t0), percent: 100 });
      return;
    }
    // ---- Dost Phone API: chat completion, token streaming ----
    if (d.kind === 'api-chat') {
      const { model, pipe } = await loadBig(d.model, progress);
      const messages = d.messages?.length ? d.messages
        : [{ role: 'user', content: String(d.prompt || '') }];
      let text = '', tokens = 0;
      const streamer = new TextStreamer(pipe.tokenizer, {
        skip_prompt: true, skip_special_tokens: true,
        callback_function: t => { text += t; tokens++;
          progress({ type: 'token', delta: t, model }); }
      });
      const r = await pipe(messages, {
        max_new_tokens: Math.max(16, Math.min(512, +d.max_tokens || 256)),
        do_sample: false, streamer });
      const final = text || r[0].generated_text.at(-1)?.content || '';
      const ms = Math.round(performance.now() - t0);
      progress({ type: 'result', result: final, model, ms, percent: 100,
        speed: tokens / Math.max(ms / 1000, .01) });
      return;
    }
    let out, frames = null, units = 0;
    if (d.kind === 'frames') { frames = await renderFrames(d, progress); units = frames.length;
      out = `Frames ${d.frameStart}-${d.frameEnd} render ho gaye (${frames.length})`; }
    else if (d.kind === 'compute') { // pipeline stage 1/3 + compute test
      progress({ type: 'progress', percent: 40 });
      const text = String(d.prompt || '');
      if (d.stage === 1) out = text.split('\n').map(s => s.trim()).filter(Boolean)
        .map(s => '• ' + s).join('\n');                       // Stage 1: structure
      else if (d.stage === 3) out = text.replace(/\n{3,}/g, '\n\n').trim() + '\n— Grid Pipeline ✓'; // Stage 3: polish
      else { let s = 0; for (let i = 0; i < 5e7; i++) s += Math.sqrt(i);
        out = 'JS compute done, sum=' + s.toFixed(2) + (text ? '\n' + text : ''); }
      units = out.split(/\s+/).length;
    }
    else if (d.kind === 'summary') {
      const p = await getPipe('summarization', 'Xenova/distilbart-cnn-6-6', progress);
      progress({ type: 'progress', percent: 70 });
      out = (await p(d.prompt, { max_new_tokens: 80 }))[0].summary_text;
      units = out.split(/\s+/).length;
    } else { // text / qwen, multi-line chunk: har line alag, order same
      const model = d.kind === 'qwen' ? 'onnx-community/Qwen2.5-0.5B-Instruct' : 'HuggingFaceTB/SmolLM2-360M-Instruct';
      const p = await getPipe('text-generation', model, progress);
      const lines = String(d.prompt || '').split('\n').filter(Boolean), outs = [];
      for (let i = 0; i < lines.length; i++) {
        const r = await p([{ role: 'user', content: lines[i] }], { max_new_tokens: 128, do_sample: false });
        outs.push(r[0].generated_text.at(-1)?.content || JSON.stringify(r[0].generated_text));
        progress({ type: 'progress', percent: 60 + Math.round((i + 1) / lines.length * 40) });
      }
      out = outs.join('\n\n'); units = out.split(/\s+/).length;
    }
    const ms = Math.round(performance.now() - t0);
    progress({ type: 'result', result: out, frames, ms, percent: 100,
      speed: units / Math.max(ms / 1000, .01) }); // tok/s ya fps
  } catch (err) {
    progress({ type: 'error', error: String(err?.message || err), ms: Math.round(performance.now() - t0) });
  }
};
