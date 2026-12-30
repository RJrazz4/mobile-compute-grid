// ai-worker.js v3 — chunk execution: Mode A text/summary/compute, Mode B frames, Mode C pipeline stages
import { pipeline, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.3.3/dist/transformers.min.js';
env.allowLocalModels = false;
const cache = {};
async function getPipe(task, model, progress) {
  const key = task + '/' + model; if (cache[key]) return cache[key];
  const device = navigator.gpu ? 'webgpu' : 'wasm';
  progress({ type: 'status', msg: 'Model load: ' + model + ' (' + device + ')', percent: 5 });
  try {
    cache[key] = await pipeline(task, model, { device, dtype: device === 'webgpu' ? 'q4' : 'q8',
      progress_callback: p => { if (p.status === 'progress')
        progress({ type: 'download', file: p.file, percent: Math.min(60, Math.round((p.progress || 0) * .6)) }); } });
  } catch (e) {
    if (device !== 'wasm') { progress({ type: 'status', msg: 'WebGPU fail, WASM fallback' });
      cache[key] = await pipeline(task, model, { device: 'wasm', dtype: 'q8' }); }
    else throw e;
  }
  return cache[key];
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
    index: d.index, attempt: d.attempt, ...x });
  try {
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
