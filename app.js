// Mobile Compute Grid v2 — Hybrid Worker Architecture
// Controller + mobile-browser workers + heavy-gpu-16gb (Python/Colab/HF Space) workers
// Transport: MQTT over secure WebSocket, topic grid/<ROOM>/<PIN>/#
const q = new URLSearchParams(location.search), role = q.get('role') || 'controller';
const rnd = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');
let room = q.get('room') || rnd(8), pin = q.get('pin') || String(100000 + Math.floor(Math.random() * 900000));
const base = `grid/${room}/${pin}`, app = document.getElementById('app');
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let client, workers = new Map(), rr = 0, taskSeq = 0;
const HEAVY_KINDS = new Set(['video', 'image', 'heavy', 'video-scene']);
const LIGHT_KINDS = new Set(['text', 'qwen', 'summary', 'compute', 'ffmpeg']);
function connect(onmsg) {
  client = mqtt.connect('wss://broker.emqx.io:8084/mqtt', { clientId: 'grid-' + rnd(10), clean: true, reconnectPeriod: 3000 });
  client.on('connect', () => { client.subscribe(base + '/#'); log('Connected ✓ Room ' + room); });
  client.on('message', (t, m) => { try { onmsg(t, JSON.parse(m.toString())); } catch (e) {} });
}
function log(s) { const e = document.getElementById('log'); if (e) e.textContent = s + '\n' + e.textContent; }

if (role === 'worker') {
  const wid = 'w-' + rnd(6); let busy = false, worker;
  app.innerHTML = `<div class="card"><h2>Worker Mode</h2><p>Room <b>${esc(room)}</b> · PIN <b>${esc(pin)}</b></p>
  <button id="start">▶ Start Worker</button><pre id="log"></pre></div>`;
  document.getElementById('dim').onclick = () => document.getElementById('dim').style.display = 'none';
  document.getElementById('start').onclick = async () => {
    try { await navigator.wakeLock?.request('screen'); } catch (e) {}
    document.getElementById('dim').style.display = 'block';
    worker = new Worker('ai-worker.js', { type: 'module' });
    worker.onmessage = e => {
      const d = e.data; log(JSON.stringify(d));
      if (d.type === 'result' || d.type === 'error') busy = false;
      client?.publish(base + '/progress', JSON.stringify({ wid, ...d }));
    };
    connect((t, d) => { if (t === base + '/task' && d.target === wid && !busy) { busy = true; worker.postMessage(d); } });
    const hb = () => client?.connected && client.publish(base + '/heartbeat', JSON.stringify({
      wid, type: 'mobile-browser', os: navigator.userAgent,
      cores: navigator.hardwareConcurrency || 0,
      ram_gb: navigator.deviceMemory || 0,
      webgpu: !!navigator.gpu, gpu: navigator.gpu ? 'WebGPU' : 'WASM',
      busy, ts: Date.now()
    }));
    setInterval(hb, 5000); setTimeout(hb, 1500); log('Worker ' + wid + ' ready');
  };
} else {
  const link = () => `${location.origin}${location.pathname}?role=worker&room=${room}&pin=${pin}`;
  const queue = [];           // pending batch jobs {id,kind,prompt}
  const results = new Map();  // id -> {kind,prompt,result,media,ms,wid}
  app.innerHTML = `<div class="card"><h2>Controller</h2><p>Room <b>${room}</b> · PIN <b>${pin}</b></p>
  <button id="copy">Copy Friend Worker Link</button>
  <button id="wa">Share on WhatsApp</button>
  <p style="font-size:14px;opacity:.85">Heavy worker (Colab / HF Space) ke liye env: <code>GRID_ROOM=${room} GRID_PIN=${pin}</code></p></div>
  <div class="card"><h3>Live Stats</h3><pre id="stats">Workers: 0</pre><h3>Workers</h3><pre id="workers">Koi worker nahi…</pre></div>
  <div class="card"><h3>Task</h3>
  <select id="kind">
    <option value="text">Text Generation — SmolLM2-360M (mobile)</option>
    <option value="qwen">Text Generation — Qwen2.5-0.5B (mobile)</option>
    <option value="summary">Summarization (mobile)</option>
    <option value="compute">Custom JS Compute test (mobile)</option>
    <option value="ffmpeg">FFmpeg light task (mobile)</option>
    <option value="video">Video scene — heavy GPU 16GB</option>
    <option value="image">Image generation — heavy GPU 16GB</option>
    <option value="heavy">Heavy AI task — heavy GPU 16GB</option>
  </select>
  <textarea id="prompt" rows="4" placeholder="Prompt / text likho">Ek line me batao: phone se AI chalana kyun khaas hai?</textarea>
  <label><input type="checkbox" id="useSpace" style="width:auto"> HF Space fallback use karo</label>
  <input id="spaceUrl" placeholder="HF Space API URL (https://…/run/predict)">
  <button id="send">Task Bhejo</button></div>
  <div class="card"><h3>Task Splitter / Batch Queue</h3>
  <p style="font-size:14px;opacity:.85">Har line = ek job (jaise 5 video scenes / 5 prompts). Sab connected workers par parallel chalega, heavy → 16GB worker, light → mobile.</p>
  <textarea id="batch" rows="6" placeholder="Scene 1: …&#10;Scene 2: …&#10;Scene 3: …"></textarea>
  <button id="sendBatch">Batch Chalao (parallel)</button>
  <pre id="queueState">Queue khaali hai</pre></div>
  <div class="card"><h3>Results</h3><div id="results">Abhi koi result nahi</div></div>
  <div class="card"><h3>Log</h3><pre id="log"></pre></div>`;

  document.getElementById('copy').onclick = async () => { await navigator.clipboard.writeText(link()); log('Link copy ho gaya'); };
  document.getElementById('wa').onclick = () => open('https://wa.me/?text=' + encodeURIComponent('Mera worker bano, link kholo aur Start Worker dabao: ' + link()));

  connect((t, d) => {
    if (t === base + '/heartbeat') { workers.set(d.wid, { ...d, seen: Date.now() }); render(); pump(); }
    if (t === base + '/progress') {
      log('[' + d.wid + '] ' + JSON.stringify(d).slice(0, 400));
      if (d.type === 'result' || d.type === 'error') {
        const w = workers.get(d.wid); if (w) w.busy = false;
        results.set(d.id, { ...results.get(d.id), result: d.result || ('ERROR: ' + d.error), media: d.media || null, ms: d.ms, wid: d.wid, done: true });
        renderResults(); render(); pump();
      }
    }
  });

  function freshWorkers() {
    const now = Date.now();
    for (const [k, v] of workers) if (now - v.seen > 16000) workers.delete(k);
    return [...workers.values()];
  }
  function render() {
    const list = freshWorkers();
    const cores = list.reduce((s, w) => s + (+w.cores || 0), 0);
    const ram = list.reduce((s, w) => s + (+w.ram_gb || 0), 0);
    const heavy = list.filter(w => w.type === 'heavy-gpu-16gb').length;
    document.getElementById('stats').textContent =
      `Workers: ${list.length} (mobile ${list.length - heavy} · heavy-gpu-16gb ${heavy}) · Total cores: ${cores} · Total RAM: ~${ram} GB · Queue pending: ${queue.length}`;
    document.getElementById('workers').textContent = list.length
      ? list.map(w => `${w.wid} · ${w.type || 'mobile-browser'} · ${w.busy ? 'BUSY' : 'IDLE'} · cores ${w.cores} · RAM ${w.ram_gb || '?'}GB · GPU ${w.gpu || (w.webgpu ? 'WebGPU' : 'no')}\n${w.os || ''}`).join('\n\n')
      : 'Koi worker nahi…';
    document.getElementById('queueState').textContent = queue.length
      ? `Queue me ${queue.length} job worker ka intezaar kar rahe hain` : 'Queue khaali hai';
  }
  setInterval(render, 5000);

  // Auto-route: heavy kinds -> heavy-gpu-16gb only; light kinds -> mobile first, heavy as overflow
  function pickWorker(kind) {
    const idle = freshWorkers().filter(w => !w.busy);
    if (!idle.length) return null;
    let pool;
    if (HEAVY_KINDS.has(kind)) pool = idle.filter(w => w.type === 'heavy-gpu-16gb');
    else pool = idle.filter(w => w.type !== 'heavy-gpu-16gb');
    if (!pool.length && LIGHT_KINDS.has(kind)) pool = idle; // overflow to heavy if no mobile free
    if (!pool.length) return null;
    return pool[rr++ % pool.length];
  }
  function dispatch(job) {
    const target = pickWorker(job.kind);
    if (!target) { queue.push(job); render(); return false; }
    target.busy = true;
    results.set(job.id, { kind: job.kind, prompt: job.prompt, done: false });
    client.publish(base + '/task', JSON.stringify({ id: job.id, target: target.wid, kind: job.kind, prompt: job.prompt }));
    log(`Task ${job.id} (${job.kind}) → ${target.wid} [${target.type || 'mobile-browser'}]`);
    render(); return true;
  }
  function pump() { // dispatch queued jobs as workers free up
    for (let i = queue.length - 1; i >= 0; i--) {
      const job = queue[i];
      if (pickWorker(job.kind)) { queue.splice(i, 1); dispatch(job); }
    }
    render();
  }
  function renderResults() {
    const el = document.getElementById('results');
    if (!results.size) { el.textContent = 'Abhi koi result nahi'; return; }
    el.innerHTML = [...results.entries()].map(([id, r]) => {
      const dl = r.done
        ? (r.media
          ? `<a href="${esc(r.media)}" download="grid-result-${id}"><button>⬇ Media Download (Task ${id})</button></a>`
          : `<button data-dl="${id}">⬇ Result Download (Task ${id})</button>`)
        : '<i>chal raha hai…</i>';
      return `<div class="card"><b>Task ${id}</b> · ${esc(r.kind || '')} ${r.wid ? '· ' + esc(r.wid) : ''} ${r.ms ? '· ' + r.ms + 'ms' : ''}
        <pre>${esc(r.prompt || '')}</pre><pre>${esc(r.result || '')}</pre>${dl}</div>`;
    }).join('');
    el.querySelectorAll('[data-dl]').forEach(b => b.onclick = () => {
      const r = results.get(+b.dataset.dl);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([r.result || ''], { type: 'text/plain' }));
      a.download = `grid-result-${b.dataset.dl}.txt`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    });
  }

  document.getElementById('send').onclick = async () => {
    const kind = document.getElementById('kind').value, prompt = document.getElementById('prompt').value;
    if (document.getElementById('useSpace').checked) {
      const url = document.getElementById('spaceUrl').value.trim(); if (!url) return log('Space URL daalo');
      log('Space ko bhej raha…');
      try {
        const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: [prompt] }) });
        log('Space result: ' + JSON.stringify(await r.json()));
      } catch (e) { log('Space error: ' + e.message); }
      return;
    }
    if (!dispatch({ id: ++taskSeq, kind, prompt }))
      log(HEAVY_KINDS.has(kind)
        ? 'Heavy worker nahi juda — Colab/HF Space worker chalao, job queue me hai'
        : 'Koi idle worker nahi — dost ko link bhejo, job queue me hai');
  };

  document.getElementById('sendBatch').onclick = () => {
    const kind = document.getElementById('kind').value;
    const lines = document.getElementById('batch').value.split('\n').map(s => s.trim()).filter(Boolean);
    if (!lines.length) return log('Batch me kam se kam ek line likho');
    let sent = 0;
    for (const prompt of lines) if (dispatch({ id: ++taskSeq, kind, prompt })) sent++;
    log(`Batch: ${lines.length} job, ${sent} turant parallel gaye, ${lines.length - sent} queue me`);
    renderResults();
  };
}
