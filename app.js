// Mobile Compute Grid v3 — TRUE Multi-Mobile Simultaneous Execution Engine
// Split (weighted) -> Parallel Run on ALL phones at same timestamp -> Auto-Merge in order
// No round-robin, no single-device routing. Transport: MQTT/WSS grid/<ROOM>/<PIN>/#
const q = new URLSearchParams(location.search), role = q.get('role') || 'controller';
const rnd = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');
let room = q.get('room') || rnd(8), pin = q.get('pin') || String(100000 + Math.floor(Math.random() * 900000));
const base = `grid/${room}/${pin}`, app = document.getElementById('app');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let client;
function connect(onmsg, onstate) {
  // Auto-reconnect: connection toote to khud wapas judega, dobara Start nahi dabana.
  // clientId fixed rakho taaki reconnect par wahi pehchan rahe.
  const cid = 'grid-' + (localStorage.getItem('grid-cid') || (() => { const v = rnd(10); localStorage.setItem('grid-cid', v); return v; })());
  client = mqtt.connect('wss://broker.emqx.io:8084/mqtt', {
    clientId: cid, clean: true, reconnectPeriod: 2000, connectTimeout: 10000, keepalive: 30
  });
  client.on('connect', () => { client.subscribe(base + '/#'); log('Connected ✓ Room ' + room); onstate?.('connected'); });
  client.on('reconnect', () => { log('Reconnect ho raha hai…'); onstate?.('reconnecting'); });
  client.on('offline', () => { log('Offline — net aate hi khud jud jayega'); onstate?.('offline'); });
  client.on('close', () => onstate?.('reconnecting'));
  client.on('error', () => onstate?.('reconnecting'));
  client.on('message', (t, m) => { try { onmsg(t, JSON.parse(m.toString())); } catch (e) {} });
  // Net wapas aaye / page foreground aaye to turant reconnect try karo (wait mat karo)
  addEventListener('online', () => { if (client && !client.connected) client.reconnect(); });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && client && !client.connected) client.reconnect();
  });
  return client;
}
function log(s) { const e = document.getElementById('log'); if (e) e.textContent = s + '\n' + e.textContent; }
const pub = (sub, obj) => client?.publish(base + '/' + sub, JSON.stringify(obj));

if (role === 'worker') {
  // wid fixed: disconnect/reconnect par bhi wahi worker pehchana jayega
  const wid = localStorage.getItem('grid-wid') || (() => { const v = 'w-' + rnd(6); localStorage.setItem('grid-wid', v); return v; })();
  let busy = false, worker, cur = null, started = false, wakeSentinel = null;
  let modelReady = null, storageGB = null;
  app.innerHTML = `<div class="card"><h2>Worker Mode</h2><p>Room <b>${esc(room)}</b> · PIN <b>${esc(pin)}</b></p>
  <p>Ek baar Start dabao — screen on rahegi, connection toote to khud wapas jud jayega. Dobara link kholna nahi padega.</p>
  <button id="start">▶ Start Worker</button>
  <h3>🧠 Bada Model API (dost phone = server)</h3>
  <p>Ek baar model download hokar phone ke cache me rahega. Phir Master MQTT API se is phone ko chat call karega, jawab yahi phone process karke bhejega. Screen ON rakho.</p>
  <select id="bigModel">
    <option value="onnx-community/Qwen2.5-7B-Instruct">Qwen2.5-7B q4 (~4.7GB, 5GB-class)</option>
    <option value="onnx-community/Qwen2.5-3B-Instruct">Qwen2.5-3B q4 (~1.9GB)</option>
    <option value="onnx-community/Qwen2.5-1.5B-Instruct">Qwen2.5-1.5B q4 (~1.0GB)</option>
  </select>
  <button id="preload">⬇ Model Download + Cache karo</button>
  <p id="storageInfo" style="font-size:14px;opacity:.85"></p><pre id="log"></pre></div>`;
  const dim = document.getElementById('dim'), dimStatus = document.getElementById('dimStatus');
  const setStatus = s => { if (dimStatus) dimStatus.textContent = s; };
  // Dim par tap = sirf dim hatao, worker band NAHI hota, wake-lock chalta rehta hai
  dim.onclick = () => { dim.style.display = 'none'; };

  // Screen-on wake-lock: chhute hi khud dobara maango (foreground aane par bhi)
  async function keepScreenOn() {
    if (!started || document.hidden) return;
    try {
      if (wakeSentinel && !wakeSentinel.released) return;
      wakeSentinel = await navigator.wakeLock?.request('screen');
      wakeSentinel?.addEventListener('release', () => { wakeSentinel = null; setTimeout(keepScreenOn, 1000); });
      if (wakeSentinel) log('Screen-on lock ON ✓');
    } catch (e) {
      // iPhone purana Safari / lock fail: sach batao, jhootha daava nahi
      log('Wake-lock nahi mila — Settings me Auto-Lock = Never kar do, screen on rahegi');
      setStatus('⚠ Screen khud on rakho (Auto-Lock: Never) — worker chal raha hai');
    }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) keepScreenOn(); });
  setInterval(keepScreenOn, 15000); // lock chhut gaya ho to wapas pakdo

  async function refreshStorage() {
    try { await navigator.storage?.persist?.();
      const e = await navigator.storage?.estimate?.();
      if (e) { storageGB = { used: +(e.usage/1e9).toFixed(2), quota: +(e.quota/1e9).toFixed(2) };
        document.getElementById('storageInfo').textContent =
          `Cache storage: ${storageGB.used}GB use / ${storageGB.quota}GB quota` +
          (modelReady ? ` · ✅ Model taiyaar: ${modelReady}` : ''); }
    } catch (e) {}
  }
  function ensureWorker() {
    if (worker) return worker;
    worker = new Worker('ai-worker.js', { type: 'module' });
    worker.onmessage = e => {
      const d = e.data;
      if (d.type !== 'token') log((d.msg || JSON.stringify(d)).slice(0, 300));
      if (d.type === 'model-ready') { modelReady = d.model; refreshStorage(); }
      if (d.type === 'result' || d.type === 'error') { busy = false; cur = null; refreshStorage(); }
      pub(d.api ? 'api-response' : 'progress', { wid, ...d });
    };
    return worker;
  }
  document.getElementById('preload').onclick = async () => {
    if (busy) return log('Pehle chal raha kaam khatm hone do');
    await refreshStorage();
    busy = true; cur = 'preload';
    log('⬇ Model download shuru — screen ON rakho, pehli baar time lagega…');
    ensureWorker().postMessage({ kind: 'preload', api: true, reqId: 'preload-' + wid,
      model: document.getElementById('bigModel').value });
  };
  refreshStorage();
  document.getElementById('start').onclick = async () => {
    if (started) { dim.style.display = 'block'; return; } // dobara Start = kuch band nahi hoga
    started = true;
    document.getElementById('start').textContent = '✓ Worker chal raha hai';
    dim.style.display = 'block'; setStatus('Jud raha hai…');
    await keepScreenOn();
    ensureWorker();
    const hb = () => client?.connected && pub('heartbeat', {
      wid, type: 'mobile-browser', os: navigator.userAgent,
      cores: navigator.hardwareConcurrency || 4,
      ram_gb: navigator.deviceMemory || 0,
      webgpu: !!navigator.gpu, gpu: navigator.gpu ? 'WebGPU' : 'WASM',
      busy, chunkId: cur, ts: Date.now(), modelReady, storageGB, api: !!modelReady
    });
    connect((t, d) => {
      if (t === base + '/task' && d.target === wid && !busy) { busy = true; cur = d.chunkId; ensureWorker().postMessage(d); }
      // Dost Phone API: Master ka chat call / preload order (target na ho to koi bhi idle worker)
      if (t === base + '/api-request' && (!d.target || d.target === wid) && !busy) {
        busy = true; cur = d.reqId;
        ensureWorker().postMessage({ ...d, kind: 'api-chat', api: true });
      }
      if (t === base + '/api-preload' && (!d.target || d.target === wid) && !busy) {
        busy = true; cur = 'preload';
        ensureWorker().postMessage({ ...d, kind: 'preload', api: true });
      }
    }, state => {
      if (state === 'connected') { setStatus('✓ Connected — kaam chal raha hai, screen on rahegi'); hb(); keepScreenOn(); }
      else setStatus('↻ Connection toota — khud wapas jud raha hai, kuch mat dabao…');
    });
    setInterval(hb, 2500); setTimeout(hb, 1200); log('Worker ' + wid + ' ready');
  };
} else {
  const link = () => `${location.origin}${location.pathname}?role=worker&room=${room}&pin=${pin}`;
  const workers = new Map();      // wid -> {...heartbeat, seen, progress, speed, chunkId}
  let jobSeq = 0, job = null;     // active simultaneous job
  // job = {id, mode, kind, chunks:[{index,total,prompt,frameStart,frameEnd,wid,attempt,status,percent,result,frames,ms}], startedAt, merged}
  // pipeline job extra: items[], stageBusy{1,2,3}, stageWid{1,2,3}

  app.innerHTML = `<div class="card"><h2>Controller — Simultaneous Cluster</h2><p>Room <b>${room}</b> · PIN <b>${pin}</b></p>
  <button id="copy">Copy Friend Worker Link</button>
  <button id="wa">Share on WhatsApp</button>
  <p style="font-size:14px;opacity:.85">Heavy worker env: <code>GRID_ROOM=${room} GRID_PIN=${pin}</code></p></div>
  <div class="card"><h3>📊 Live Multi-Phone Sync Dashboard</h3>
  <div id="cluster">0 Phones Active — Total Combined Speed: 0</div>
  <div class="bar master"><i id="masterBar" style="width:0%"></i></div><div id="masterTxt">Master Progress: 0%</div>
  <div id="phones"><i>Koi phone nahi juda… dost ko link bhejo</i></div></div>
  <div class="card"><h3>🚀 Simultaneous Job (sab phones ek saath)</h3>
  <select id="mode">
    <option value="A">Mode A — Parallel AI / HF Batch Split</option>
    <option value="B">Mode B — Parallel Video/Frame Render Cluster</option>
    <option value="C">Mode C — Live Pipeline (Stage1→Phone1, Stage2→Phone2, Stage3→Phone3)</option>
  </select>
  <select id="kind">
    <option value="text">Text — SmolLM2-360M</option>
    <option value="qwen">Text — Qwen2.5-0.5B</option>
    <option value="summary">Summarization</option>
    <option value="compute">Custom JS Compute</option>
  </select>
  <label>Total frames (Mode B) <input id="frames" type="number" value="90" min="3" max="900"></label>
  <textarea id="prompt" rows="7" placeholder="Mode A/C: har line = ek item, ya bada text paste karo (auto-split hoga)&#10;Mode B: scene description likho">Scene 1: subah ka suraj, pahad
Scene 2: nadi kinare gaon
Scene 3: raat me taare</textarea>
  <label><input type="checkbox" id="useSpace" style="width:auto"> HF Space fallback (koi phone na ho to)</label>
  <input id="spaceUrl" placeholder="HF Space API URL (https://…/run/predict)">
  <button id="send">⚡ Sab Phones Par Ek Saath Chalao</button></div>
  <div class="card"><h3>🔌 Dost Phone API — 5GB Model (Master yahan se chalao)</h3>
  <p style="font-size:14px;opacity:.85">API endpoint (MQTT/WSS): <code>wss://broker.emqx.io:8084/mqtt</code><br>
  Request topic: <code>${base}/api-request</code> · Response: <code>${base}/api-response</code><br>
  <span id="apiTarget">Target: koi worker nahi juda</span></p>
  <select id="apiModel">
    <option value="onnx-community/Qwen2.5-7B-Instruct">Qwen2.5-7B q4 (~4.7GB)</option>
    <option value="onnx-community/Qwen2.5-3B-Instruct">Qwen2.5-3B q4 (~1.9GB)</option>
    <option value="onnx-community/Qwen2.5-1.5B-Instruct">Qwen2.5-1.5B q4 (~1.0GB)</option>
  </select>
  <button id="apiPreload">⬇ Dost Phone Par Model Download/Cache Karo</button>
  <textarea id="apiPrompt" rows="4" placeholder="API prompt likho — jawab dost ke phone par process hokar stream hoga">Ek line me batao: tum kis phone par chal rahe ho?</textarea>
  <label>Max tokens <input id="apiTokens" type="number" value="256" min="16" max="512"></label>
  <button id="apiSend">🔌 API Call Bhejo (dost phone process karega)</button>
  <pre id="apiOut">API jawab yahan stream hoga…</pre>
  <button id="apiCopy">Copy API Code (JS)</button></div>
  <div class="card"><h3>🧩 Auto-Merged Result (original order)</h3><div id="merged"><i>Abhi koi job nahi</i></div></div>
  <div class="card"><h3>Log</h3><pre id="log"></pre></div>`;

  document.getElementById('copy').onclick = async () => { await navigator.clipboard.writeText(link()); log('Link copy ho gaya'); };
  document.getElementById('wa').onclick = () => open('https://wa.me/?text=' + encodeURIComponent('Mera worker bano, link kholo aur Start Worker dabao: ' + link()));

  // ---- weighted split: faster phone = bigger chunk ----
  function weight(w) {
    let x = (+w.cores || 4) * (w.webgpu ? 1.6 : 1) * (1 + Math.min(+w.ram_gb || 0, 16) / 16);
    if (/iPhone/.test(w.os || '')) x *= 1.35;              // Apple silicon boost
    if (w.type === 'heavy-gpu-16gb') x *= 3;
    if (w.measured) x *= Math.max(.4, Math.min(2.5, w.measured / 10)); // measured tok/s ya fps
    return x;
  }
  const alive = () => [...workers.values()].filter(w => Date.now() - w.seen <= 8000);
  const idleAlive = () => alive().filter(w => !w.busy);

  // contiguous weighted partition of `items` (array) across workers, order preserved
  function weightedSplit(items, ws) {
    const totalW = ws.reduce((s, w) => s + weight(w), 0);
    const chunks = []; let idx = 0;
    ws.forEach((w, i) => {
      const left = items.length - idx, leftPhones = ws.length - i;
      let take = i === ws.length - 1 ? left : Math.max(1, Math.round(items.length * weight(w) / totalW));
      take = Math.min(take, left - (leftPhones - 1)); if (take < 1) take = 1;
      chunks.push({ wid: w.wid, items: items.slice(idx, idx + take), start: idx });
      idx += take;
    });
    return chunks.filter(c => c.items.length);
  }
  function weightedRanges(total, ws) { // frame ranges, weighted, contiguous
    const totalW = ws.reduce((s, w) => s + weight(w), 0);
    const out = []; let start = 1;
    ws.forEach((w, i) => {
      const left = total - start + 1, leftPhones = ws.length - i;
      let take = i === ws.length - 1 ? left : Math.max(1, Math.round(total * weight(w) / totalW));
      take = Math.min(take, left - (leftPhones - 1)); if (take < 1) take = 1;
      out.push({ wid: w.wid, frameStart: start, frameEnd: start + take - 1 });
      start += take;
    });
    return out;
  }

  function dispatchChunk(c, dispatchTs) {
    const w = workers.get(c.wid); if (w) { w.busy = true; w.chunkId = c.chunkId; w.percent = 0; }
    c.status = 'running'; c.sentAt = Date.now();
    pub('task', { id: job.id, jobId: job.id, chunkId: c.chunkId, index: c.index, total: c.total,
      attempt: c.attempt, target: c.wid, mode: job.mode, kind: c.kind || job.kind,
      prompt: c.prompt, frameStart: c.frameStart, frameEnd: c.frameEnd,
      stage: c.stage || 0, dispatchTs });
    log(`⚡ chunk ${c.index + 1}/${c.total} → ${c.wid} (attempt ${c.attempt}) @${dispatchTs}`);
  }

  function startJob() {
    const mode = document.getElementById('mode').value;
    const kind = document.getElementById('kind').value;
    const text = document.getElementById('prompt').value.trim();
    const ws = idleAlive();
    if (!ws.length) return spaceFallback(text);
    job = { id: ++jobSeq, mode, kind, chunks: [], startedAt: Date.now(), merged: null };
    const dispatchTs = Date.now(); // SAME timestamp for every chunk = simultaneous fan-out
    if (mode === 'B') {
      const total = Math.max(3, Math.min(900, +document.getElementById('frames').value || 90));
      const ranges = weightedRanges(total, ws);
      job.chunks = ranges.map((r, i) => ({ chunkId: job.id + '-' + i, index: i, total: ranges.length,
        wid: r.wid, attempt: 1, status: 'pending', percent: 0, prompt: text,
        frameStart: r.frameStart, frameEnd: r.frameEnd, kind: 'frames' }));
    } else if (mode === 'C') {
      const items = splitItems(text);
      job.items = items.map((p, i) => ({ index: i, prompt: p, stage: 1, result: null, done: false }));
      job.stageWid = {}; job.stageBusy = {};
      ws.slice(0, 3).forEach((w, i) => job.stageWid[i + 1] = w.wid);
      // fewer than 3 phones: stages share phones, still concurrent per item flow
      for (let s = 1; s <= 3; s++) if (!job.stageWid[s]) job.stageWid[s] = ws[(s - 1) % ws.length].wid;
      job.chunks = job.items.map(it => ({ chunkId: job.id + '-p' + it.index, index: it.index,
        total: items.length, wid: null, attempt: 1, status: 'pending', percent: 0, prompt: it.prompt, stage: 1 }));
      pumpPipeline(dispatchTs); render(); return;
    } else { // Mode A
      const items = splitItems(text);
      const parts = weightedSplit(items, ws);
      job.chunks = parts.map((p, i) => ({ chunkId: job.id + '-' + i, index: i, total: parts.length,
        wid: p.wid, attempt: 1, status: 'pending', percent: 0,
        prompt: p.items.join('\n'), itemStart: p.start, itemCount: p.items.length }));
    }
    job.chunks.forEach(c => dispatchChunk(c, dispatchTs)); // fan-out, no waiting, no rotation
    log(`🚀 Job ${job.id} Mode ${mode}: ${job.chunks.length} chunks, ${ws.length} phones, ek hi timestamp ${dispatchTs}`);
    render();
  }
  function splitItems(text) {
    let items = text.split('\n').map(s => s.trim()).filter(Boolean);
    if (items.length < 2) items = text.split(/(?<=[.!?।])\s+/).map(s => s.trim()).filter(Boolean);
    return items.length ? items : [text];
  }
  // Pipeline: har stage alag phone, alag item ek saath process hota hai
  function pumpPipeline(dispatchTs = Date.now()) {
    if (!job || job.mode !== 'C') return;
    for (let stage = 1; stage <= 3; stage++) {
      if (job.stageBusy[stage]) continue;
      const it = job.items.find(x => !x.done && x.stage === stage && !x.running);
      if (!it) continue;
      const wid = job.stageWid[stage], w = workers.get(wid);
      if (!w || Date.now() - w.seen > 8000 || w.busy) continue;
      it.running = true; job.stageBusy[stage] = it.index;
      const c = job.chunks[it.index];
      Object.assign(c, { wid, stage, status: 'running', percent: 0,
        prompt: stage === 1 ? it.prompt : it.result, kind: stage === 2 ? job.kind : 'compute' });
      dispatchChunk(c, dispatchTs);
    }
  }

  async function spaceFallback(text) {
    if (!document.getElementById('useSpace').checked) return log('Koi idle phone nahi — dost ko link bhejo');
    const url = document.getElementById('spaceUrl').value.trim(); if (!url) return log('Space URL daalo');
    log('Space fallback ko bhej raha…');
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: [text] }) });
      document.getElementById('merged').innerHTML = '<pre>' + esc(JSON.stringify(await r.json())) + '</pre>';
    } catch (e) { log('Space error: ' + e.message); }
  }
  document.getElementById('send').onclick = startJob;

  // ---- Dost Phone API (Master side) ----
  const apiCalls = new Map(); let apiSeq = 0;
  const apiWorker = () => alive().find(w => w.modelReady && !w.busy) || idleAlive()[0] || alive()[0];
  function apiCall(prompt, opts = {}) {
    return new Promise((resolve, reject) => {
      const w = apiWorker();
      if (!w) return reject(new Error('Koi dost phone nahi juda'));
      const reqId = 'api-' + Date.now() + '-' + (++apiSeq);
      apiCalls.set(reqId, { resolve, reject, text: '', onToken: opts.onToken });
      pub('api-request', { reqId, target: w.wid, prompt,
        messages: opts.messages, model: opts.model || document.getElementById('apiModel').value,
        max_tokens: opts.max_tokens || +document.getElementById('apiTokens').value || 256 });
      log('🔌 API call → ' + w.wid + ' (' + reqId + ')');
      setTimeout(() => { if (apiCalls.has(reqId)) { apiCalls.delete(reqId);
        reject(new Error('API timeout — dost phone screen ON hai?')); } }, 600000);
    });
  }
  window.GridAPI = { chat: (prompt, opts) => apiCall(prompt, opts),
    endpoint: { broker: 'wss://broker.emqx.io:8084/mqtt',
      requestTopic: base + '/api-request', responseTopic: base + '/api-response' } };
  document.getElementById('apiPreload').onclick = () => {
    const w = apiWorker(); if (!w) return log('Koi dost phone nahi juda — link bhejo');
    pub('api-preload', { reqId: 'preload-' + w.wid, target: w.wid,
      model: document.getElementById('apiModel').value });
    log('⬇ Preload order → ' + w.wid + ' (dost screen ON rakhe)');
  };
  document.getElementById('apiSend').onclick = async () => {
    const out = document.getElementById('apiOut'); out.textContent = '⏳ Dost phone process kar raha…\n';
    try { await apiCall(document.getElementById('apiPrompt').value,
      { onToken: t => out.textContent += t }); }
    catch (e) { out.textContent += '\n⚠ ' + e.message; }
  };
  document.getElementById('apiCopy').onclick = async () => {
    const code = `// Dost Phone API — MQTT endpoint\nconst c = mqtt.connect('wss://broker.emqx.io:8084/mqtt');\nc.on('connect', () => {\n  c.subscribe('${base}/api-response');\n  c.publish('${base}/api-request', JSON.stringify({\n    reqId: 'r1', prompt: 'Namaste, ek line me jawab do',\n    model: 'onnx-community/Qwen2.5-7B-Instruct', max_tokens: 256 }));\n});\nc.on('message', (t, m) => { const d = JSON.parse(m);\n  if (d.type === 'token') process.stdout.write(d.delta);\n  if (d.type === 'result') console.log('\\nDONE', d.model, d.ms + 'ms'); });`;
    await navigator.clipboard.writeText(code); log('API code copy ho gaya');
  };

  connect((t, d) => {
    if (t === base + '/api-response') {
      const call = apiCalls.get(d.reqId);
      if (d.type === 'model-ready') log('✅ Dost phone model taiyaar: ' + d.model);
      if (d.type === 'download') log('⬇ Dost phone download: ' + (d.file || '') + ' ' + d.percent + '%');
      if (call && d.type === 'token') { call.text += d.delta; call.onToken?.(d.delta); }
      if (call && d.type === 'result') { apiCalls.delete(d.reqId); call.resolve(d.result);
        log('🔌 API jawab pura (' + d.model + ', ' + d.ms + 'ms)'); }
      if (call && d.type === 'error') { apiCalls.delete(d.reqId); call.reject(new Error(d.error)); }
      render(); return;
    }
    if (t === base + '/heartbeat') {
      const old = workers.get(d.wid) || {};
      workers.set(d.wid, { ...old, ...d, seen: Date.now() });
      render(); recover(); if (job?.mode === 'C') pumpPipeline();
    }
    if (t === base + '/progress' && job && d.jobId === job.id) {
      const c = job.chunks.find(x => x.chunkId === d.chunkId);
      const w = workers.get(d.wid);
      if (!c || d.attempt !== c.attempt) return; // stale attempt (reassigned) ignore
      if (d.percent != null) { c.percent = d.percent; if (w) w.percent = d.percent; }
      if (d.speed != null && w) { w.speed = d.speed; w.measured = d.speed; }
      if (d.type === 'result' || d.type === 'error') {
        if (w) { w.busy = false; w.percent = 100; }
        if (job.mode === 'C') {
          const it = job.items[c.index];
          it.running = false; job.stageBusy[c.stage] = null;
          if (d.type === 'error') { it.done = true; c.status = 'error'; c.result = 'ERROR: ' + d.error; }
          else if (c.stage < 3) { it.result = d.result; it.stage = c.stage + 1; c.percent = Math.round(c.stage / 3 * 100); }
          else { it.done = true; it.result = d.result; c.status = 'done'; c.percent = 100; c.result = d.result; c.ms = d.ms; }
          pumpPipeline();
        } else {
          c.status = d.type === 'error' ? 'error' : 'done'; c.percent = 100;
          c.result = d.result || ('ERROR: ' + d.error); c.frames = d.frames || null; c.ms = d.ms;
        }
        maybeMerge();
      }
      render();
    }
  });

  // ---- Auto-Recovery: heartbeat >8s band = chunk pending, baaki phones ko turant reassign ----
  function recover() {
    if (!job) return;
    const now = Date.now();
    for (const c of job.chunks) {
      if (c.status !== 'running') continue;
      const w = workers.get(c.wid);
      if (w && now - w.seen <= 8000) continue;
      log(`♻️ ${c.wid} heartbeat band (>8s) — chunk ${c.index + 1} pending, reassign kar raha`);
      c.status = 'pending'; c.percent = 0;
      if (job.mode === 'C') {
        const it = job.items[c.index]; it.running = false; job.stageBusy[c.stage] = null;
        const alt = idleAlive().find(x => x.wid !== c.wid);
        if (alt) job.stageWid[c.stage] = alt.wid;
        c.attempt++; pumpPipeline(); continue;
      }
      const alt = idleAlive().filter(x => x.wid !== c.wid)
        .sort((a, b) => weight(b) - weight(a))[0];
      if (alt) { c.wid = alt.wid; c.attempt++; dispatchChunk(c, Date.now()); }
      // alt na mile to pending rahega, naya heartbeat aate hi recover() phir chalega
    }
    // pending chunks jinka worker mar gaya tha, naye idle phone ko do
    for (const c of job.chunks) {
      if (c.status !== 'pending' || job.mode === 'C') continue;
      const alt = idleAlive()[0];
      if (alt) { c.wid = alt.wid; c.attempt++; dispatchChunk(c, Date.now()); }
    }
  }
  setInterval(() => { recover(); render(); }, 1000);

  // ---- Auto-Merge original order me ----
  function maybeMerge() {
    if (!job || job.merged) return;
    const done = job.mode === 'C' ? job.items.every(x => x.done)
      : job.chunks.every(c => c.status === 'done' || c.status === 'error');
    if (!done) return;
    job.merged = true;
    const secs = ((Date.now() - job.startedAt) / 1000).toFixed(1);
    const el = document.getElementById('merged');
    if (job.mode === 'B') {
      const frames = job.chunks.slice().sort((a, b) => a.frameStart - b.frameStart)
        .flatMap(c => c.frames || []);
      el.innerHTML = `<p>✅ ${frames.length} frames merge ho gaye (${secs}s, ${job.chunks.length} phones parallel)</p>
        <div id="strip">${frames.slice(0, 30).map(f => `<img src="${f}" style="width:31%;margin:1%">`).join('')}</div>
        <button id="dlVideo">⬇ Merged Video (WebM) Download</button>
        <button id="dlFrames">⬇ Frames HTML Download</button>`;
      document.getElementById('dlFrames').onclick = () => download(
        '<html><body>' + frames.map(f => `<img src="${f}" style="width:320px">`).join('') + '</body></html>',
        'grid-frames.html', 'text/html');
      document.getElementById('dlVideo').onclick = () => mergeVideo(frames);
    } else {
      const parts = (job.mode === 'C' ? job.items : job.chunks)
        .slice().sort((a, b) => a.index - b.index).map(x => x.result || '');
      const text = parts.join('\n\n');
      el.innerHTML = `<p>✅ ${parts.length} chunks merge ho gaye original order me (${secs}s)</p><pre>${esc(text)}</pre>
        <button id="dlText">⬇ Merged Result Download</button>`;
      document.getElementById('dlText').onclick = () => download(text, 'grid-merged.txt', 'text/plain');
    }
    log('🧩 Auto-merge pura — ' + secs + 's');
  }
  function download(content, name, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type })); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  async function mergeVideo(frames) { // frames -> WebM controller phone par hi
    try {
      const cv = document.createElement('canvas'); cv.width = 320; cv.height = 180;
      const ctx = cv.getContext('2d'), rec = new MediaRecorder(cv.captureStream(12));
      const parts = []; rec.ondataavailable = e => parts.push(e.data);
      rec.onstop = () => { const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob(parts, { type: 'video/webm' }));
        a.download = 'grid-merged.webm'; a.click(); };
      rec.start();
      for (const f of frames) {
        const img = new Image(); img.src = f; await img.decode();
        ctx.drawImage(img, 0, 0, 320, 180);
        await new Promise(r => setTimeout(r, 84));
      }
      rec.stop();
    } catch (e) { log('Video merge fail: ' + e.message + ' — Frames HTML download use karo'); }
  }

  // ---- Sync Dashboard ----
  function render() {
    const list = alive(), now = Date.now();
    const speed = list.reduce((s, w) => s + (+w.speed || 0), 0);
    document.getElementById('cluster').textContent =
      `${list.length} Phones Active — Total Combined Speed: ${speed ? speed.toFixed(1) + ' tok/fps' : '—'} · Cores ${list.reduce((s, w) => s + (+w.cores || 0), 0)}`;
    document.getElementById('phones').innerHTML = list.length ? list.map(w => {
      const c = job?.chunks.find(x => x.wid === w.wid && x.status === 'running');
      const pct = c ? (c.percent || 0) : (w.busy ? (w.percent || 0) : 100);
      return `<div class="phone"><b>${esc(w.wid)}</b> ${esc(w.type || 'mobile-browser')} · ${w.busy ? 'BUSY' : 'IDLE'}
        · cores ${w.cores} · ${w.webgpu ? 'WebGPU' : 'WASM'} · weight ${weight(w).toFixed(1)}
        <br>Chunk: ${c ? (c.index + 1) + '/' + c.total + (c.frameStart ? ` (frames ${c.frameStart}-${c.frameEnd})` : '') + (c.stage ? ' stage ' + c.stage : '') : '—'}
        · Speed: ${w.speed ? (+w.speed).toFixed(1) + ' tok/fps' : '—'}${w.modelReady ? '<br>🧠 API Model: ' + esc(w.modelReady) : ''}${w.storageGB ? ' · Cache ' + w.storageGB.used + '/' + w.storageGB.quota + 'GB' : ''} · heartbeat ${Math.round((now - w.seen) / 1000)}s pehle
        <div class="bar"><i style="width:${pct}%"></i></div>${pct}%</div>`;
    }).join('') : '<i>Koi phone nahi juda… dost ko link bhejo</i>';
    let master = 0;
    if (job) {
      master = job.mode === 'C'
        ? Math.round(job.items.reduce((s, x) => s + (x.done ? 100 : (x.stage - 1) / 3 * 100), 0) / Math.max(1, job.items.length))
        : Math.round(job.chunks.reduce((s, c) => s + (c.percent || 0), 0) / Math.max(1, job.chunks.length));
    }
    document.getElementById('masterBar').style.width = master + '%';
    document.getElementById('masterTxt').textContent = 'Master Progress: ' + master + '%';
    const at = document.getElementById('apiTarget'), aw = apiWorker();
    if (at) at.textContent = aw ? `Target: ${aw.wid}${aw.modelReady ? ' · ✅ ' + aw.modelReady : ' · model cache nahi hai, pehle preload karo'}` : 'Target: koi worker nahi juda';
  }
  render();
}
