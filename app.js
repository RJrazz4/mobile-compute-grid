const q=new URLSearchParams(location.search),role=q.get('role')||'controller';
const rnd=n=>[...crypto.getRandomValues(new Uint8Array(n))].map(b=>'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b%32]).join('');
let room=q.get('room')||rnd(8),pin=q.get('pin')||String(100000+Math.floor(Math.random()*900000));
const base=`grid/${room}/${pin}`,app=document.getElementById('app');
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
let client,workers=new Map(),rr=0,taskSeq=0;
function connect(onmsg){client=mqtt.connect('wss://broker.emqx.io:8084/mqtt',{clientId:'grid-'+rnd(10),clean:true,reconnectPeriod:3000});
client.on('connect',()=>{client.subscribe(base+'/#');log('Connected ✓ Room '+room)});
client.on('message',(t,m)=>{try{onmsg(t,JSON.parse(m.toString()))}catch(e){}})}
function log(s){const e=document.getElementById('log');if(e)e.textContent=s+'\n'+e.textContent}
if(role==='worker'){
 const wid='w-'+rnd(6);let busy=false,worker;
 app.innerHTML=`<div class="card"><h2>Worker Mode</h2><p>Room <b>${esc(room)}</b> · PIN <b>${esc(pin)}</b></p>
 <button id="start">▶ Start Worker</button><pre id="log"></pre></div>`;
 document.getElementById('dim').onclick=()=>document.getElementById('dim').style.display='none';
 document.getElementById('start').onclick=async()=>{
  try{await navigator.wakeLock?.request('screen')}catch(e){}
  document.getElementById('dim').style.display='block';
  worker=new Worker('ai-worker.js',{type:'module'});
  worker.onmessage=e=>{const d=e.data;log(JSON.stringify(d));
   if(d.type==='result'||d.type==='error')busy=false;
   client?.publish(base+'/progress',JSON.stringify({wid,...d}))};
  connect((t,d)=>{if(t===base+'/task'&&d.target===wid&&!busy){busy=true;worker.postMessage(d)}});
  const hb=()=>client?.connected&&client.publish(base+'/heartbeat',JSON.stringify({wid,os:navigator.userAgent,cores:navigator.hardwareConcurrency||0,webgpu:!!navigator.gpu,busy,ts:Date.now()}));
  setInterval(hb,5000);setTimeout(hb,1500);log('Worker '+wid+' ready')};
}else{
 const link=()=>`${location.origin}${location.pathname}?role=worker&room=${room}&pin=${pin}`;
 app.innerHTML=`<div class="card"><h2>Controller</h2><p>Room <b>${room}</b> · PIN <b>${pin}</b></p>
 <button id="copy">Copy Friend Worker Link</button>
 <button id="wa">Share on WhatsApp</button></div>
 <div class="card"><h3>Workers</h3><pre id="workers">Koi worker nahi…</pre></div>
 <div class="card"><h3>Task</h3>
 <select id="kind"><option value="text">Text Generation — SmolLM2-360M</option>
 <option value="qwen">Text Generation — Qwen2.5-0.5B</option>
 <option value="summary">Summarization</option><option value="compute">Custom JS Compute test</option></select>
 <textarea id="prompt" rows="4" placeholder="Prompt / text likho">Ek line me batao: phone se AI chalana kyun khaas hai?</textarea>
 <label><input type="checkbox" id="useSpace" style="width:auto"> HF Space fallback use karo</label>
 <input id="spaceUrl" placeholder="HF Space API URL (https://…/run/predict)">
 <button id="send">Task Bhejo</button><pre id="log"></pre></div>`;
 document.getElementById('copy').onclick=async()=>{await navigator.clipboard.writeText(link());log('Link copy ho gaya')};
 document.getElementById('wa').onclick=()=>open('https://wa.me/?text='+encodeURIComponent('Mera worker bano, link kholo aur Start Worker dabao: '+link()));
 connect((t,d)=>{
  if(t===base+'/heartbeat'){workers.set(d.wid,{...d,seen:Date.now()});render()}
  if(t===base+'/progress')log('['+d.wid+'] '+JSON.stringify(d))});
 function render(){const now=Date.now();for(const[k,v]of workers)if(now-v.seen>16000)workers.delete(k);
  document.getElementById('workers').textContent=workers.size?[...workers.values()].map(w=>`${w.wid} · ${w.busy?'BUSY':'IDLE'} · cores ${w.cores} · WebGPU ${w.webgpu?'yes':'no'}\n${w.os}`).join('\n\n'):'Koi worker nahi…'}
 setInterval(render,5000);
 document.getElementById('send').onclick=async()=>{
  const kind=document.getElementById('kind').value,prompt=document.getElementById('prompt').value;
  if(document.getElementById('useSpace').checked){
   const url=document.getElementById('spaceUrl').value.trim();if(!url)return log('Space URL daalo');
   log('Space ko bhej raha…');
   try{const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({data:[prompt]})});
   log('Space result: '+JSON.stringify(await r.json()))}catch(e){log('Space error: '+e.message)}return}
  const idle=[...workers.values()].filter(w=>!w.busy);
  if(!idle.length)return log('Koi idle worker nahi — dost ko link bhejo ya Space fallback on karo');
  const target=idle[rr++%idle.length].wid;
  client.publish(base+'/task',JSON.stringify({id:++taskSeq,target,kind,prompt}));
  log('Task '+taskSeq+' → '+target)};
}
