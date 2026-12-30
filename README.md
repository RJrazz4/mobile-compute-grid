# Mobile Compute Grid v4 — Dost Phone 5GB Model API

Live: https://rjrazz4.github.io/mobile-compute-grid/

## Rasta (dost ka phone = model server, Master = API caller)

1. **Master** apne phone par Controller link khole — Room ID + PIN khud banta hai.
2. **Dost** ko "Copy Friend Worker Link" / WhatsApp se link bhejo. Dost link khole,
   **Start Worker** dabaye (screen ON rahegi, connection toote to khud wapas judega).
3. Dost **⬇ Model Download + Cache karo** dabaye — ya Master Controller ke
   "🔌 Dost Phone API" card se **Dost Phone Par Model Download/Cache Karo** dabaye.
   Model ek baar download hokar phone ke browser Cache me rehta hai,
   dobara download nahi hota (cache saaf karne par phir hoga).
4. Master **API Call Bhejo** dabaye — prompt MQTT se dost phone jayega,
   wahi phone model chala kar jawab token-by-token stream karega.

## Models (bade se chhota, auto-fallback)

| Model | Size (q4) | Note |
|---|---|---|
| Qwen2.5-7B-Instruct | ~4.7GB (5GB-class) | Pehla try |
| Qwen2.5-3B-Instruct | ~1.9GB | 7B fail ho to khud ye |
| Qwen2.5-1.5B-Instruct | ~1.0GB | Uske baad ye |
| Qwen2.5-0.5B-Instruct | ~0.4GB | Aakhri fallback |

Sach seema: iPhone Safari tab ki RAM seema hoti hai — 7B har iPhone par
chalna pakka nahi. Isiliye fallback chain hai: jo sabse bada model phone
par load ho jaye, API wahi chalegi aur Controller par asal model naam
dikhega. Screen band/lock karne par iPhone process rok deta hai —
dost ki screen ON rehni chahiye (wake-lock laga hai, Auto-Lock = Never
sabse pakka).

## API Endpoint (MQTT/WSS)

- Broker: `wss://broker.emqx.io:8084/mqtt`
- Request topic: `grid/<ROOM>/<PIN>/api-request`
- Preload topic: `grid/<ROOM>/<PIN>/api-preload`
- Response topic: `grid/<ROOM>/<PIN>/api-response`

Request payload:

```json
{ "reqId": "r1", "prompt": "Namaste, ek line me jawab do",
  "model": "onnx-community/Qwen2.5-7B-Instruct", "max_tokens": 256 }
```

Response stream: `{type:"token", delta:"..."}` kai baar, phir
`{type:"result", result:"...", model:"...", ms:1234}`.
Controller page par `window.GridAPI.chat(prompt)` bhi milta hai, aur
"Copy API Code (JS)" button ready code deta hai.

## Baaki modes

- Mode A/B/C simultaneous cluster (sab phones ek saath split-parallel-merge)
- `p2p-termux/` — Android Master-First RAM pooling (llama.cpp RPC)
- `python-worker/` + `colab_worker.ipynb` — cloud/Colab heavy worker
