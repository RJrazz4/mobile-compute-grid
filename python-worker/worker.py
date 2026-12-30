#!/usr/bin/env python3
"""
Mobile Compute Grid v2 — Heavy Python Worker (16GB RAM / GPU)
Connects to the SAME MQTT room as browser workers and advertises
type="heavy-gpu-16gb" so the Controller auto-routes heavy video/AI
tasks here and lightweight text/JS tasks to mobile-browser workers.

Run (HF Space / Colab / any machine):
    GRID_ROOM=<ROOM_ID> GRID_PIN=<PIN> python worker.py

Env:
    GRID_ROOM, GRID_PIN   required (Controller screen par dikhte hain)
    GRID_WORKER_ID        optional, default py-<random>
    GRID_MODEL            optional HF text model for kind=text/heavy
    MQTT_BROKER           default broker.emqx.io
    MQTT_PORT             default 8084 (secure WebSocket)
"""
import json
import os
import platform
import random
import string
import threading
import time

import paho.mqtt.client as mqtt

ROOM = os.environ.get("GRID_ROOM", "").strip()
PIN = os.environ.get("GRID_PIN", "").strip()
if not ROOM or not PIN:
    raise SystemExit("GRID_ROOM aur GRID_PIN env set karo (Controller screen se lo)")

WID = os.environ.get("GRID_WORKER_ID") or "py-" + "".join(
    random.choices(string.ascii_uppercase + string.digits, k=6)
)
BASE = f"grid/{ROOM}/{PIN}"
BROKER = os.environ.get("MQTT_BROKER", "broker.emqx.io")
PORT = int(os.environ.get("MQTT_PORT", "8084"))
MODEL = os.environ.get("GRID_MODEL", "HuggingFaceTB/SmolLM2-360M-Instruct")

busy = threading.Lock()
_pipe = None


def ram_gb():
    try:
        import psutil
        return round(psutil.virtual_memory().total / 1e9)
    except Exception:
        try:
            return round(os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES") / 1e9)
        except Exception:
            return 16


def gpu_name():
    try:
        import torch
        if torch.cuda.is_available():
            return torch.cuda.get_device_name(0)
    except Exception:
        pass
    return "CPU"


def publish(client, suffix, payload):
    client.publish(f"{BASE}/{suffix}", json.dumps(payload))


def heartbeat(client):
    while True:
        if client.is_connected():
            publish(client, "heartbeat", {
                "wid": WID,
                "type": "heavy-gpu-16gb",
                "os": f"Python {platform.python_version()} · {platform.system()} {platform.machine()}",
                "cores": os.cpu_count() or 0,
                "ram_gb": ram_gb(),
                "webgpu": False,
                "gpu": gpu_name(),
                "busy": busy.locked(),
                "ts": int(time.time() * 1000),
            })
        time.sleep(5)


def get_pipe(progress):
    """Lazy-load HF pipeline once; GPU if available, else CPU."""
    global _pipe
    if _pipe is not None:
        return _pipe
    progress({"type": "status", "msg": f"Model load: {MODEL} ({gpu_name()})"})
    from transformers import pipeline
    try:
        import torch
        device = 0 if torch.cuda.is_available() else -1
    except Exception:
        device = -1
    _pipe = pipeline("text-generation", model=MODEL, device=device)
    return _pipe


def run_task(client, task):
    tid, kind, prompt = task.get("id"), task.get("kind", "heavy"), task.get("prompt", "")

    def progress(d):
        publish(client, "progress", {"wid": WID, "id": tid, **d})

    t0 = time.time()
    try:
        if kind in ("video", "video-scene", "image"):
            # Heavy media hook: plug your video/image model here
            # (e.g. diffusers pipeline) and return media as a URL or
            # data: URI in "media" — Controller shows a download button.
            progress({"type": "status", "msg": f"Heavy {kind} task mila: {prompt[:80]}"})
            result = (
                f"[{kind}] prompt receive ho gaya 16GB worker par. "
                "worker.py ke run_task() me apna video/image model jodo, "
                "media URL/data-URI return karo to Controller par download button aayega."
            )
            progress({"type": "result", "result": result, "media": None,
                      "ms": int((time.time() - t0) * 1000)})
        elif kind == "compute":
            s = sum(i ** 0.5 for i in range(50_000_000))
            progress({"type": "result", "result": f"Python compute done, sum={s:.2f}",
                      "ms": int((time.time() - t0) * 1000)})
        else:  # text / qwen / summary / heavy / ffmpeg-light fallback
            pipe = get_pipe(progress)
            out = pipe([{"role": "user", "content": prompt}],
                       max_new_tokens=256, do_sample=False)
            gen = out[0]["generated_text"]
            text = gen[-1]["content"] if isinstance(gen, list) else str(gen)
            progress({"type": "result", "result": text,
                      "ms": int((time.time() - t0) * 1000)})
    except Exception as e:  # noqa: BLE001 - report, never crash the worker
        progress({"type": "error", "error": str(e),
                  "ms": int((time.time() - t0) * 1000)})


def on_connect(client, userdata, flags, reason_code, properties=None):
    print(f"[{WID}] Connected, room {ROOM}, type heavy-gpu-16gb, GPU {gpu_name()}, RAM ~{ram_gb()}GB")
    client.subscribe(f"{BASE}/task")


def on_message(client, userdata, msg):
    try:
        task = json.loads(msg.payload.decode())
    except Exception:
        return
    if task.get("target") != WID:
        return
    if not busy.acquire(blocking=False):
        return  # already busy; Controller queue dusre worker ko degi
    def _run():
        try:
            run_task(client, task)
        finally:
            busy.release()
    threading.Thread(target=_run, daemon=True).start()


def main():
    client = mqtt.Client(
        mqtt.CallbackAPIVersion.VERSION2,
        client_id="grid-" + WID,
        transport="websockets",
    )
    client.tls_set()  # wss://broker.emqx.io:8084/mqtt
    client.ws_set_options(path="/mqtt")
    client.on_connect = on_connect
    client.on_message = on_message
    client.reconnect_delay_set(min_delay=2, max_delay=30)
    client.connect(BROKER, PORT, keepalive=30)
    threading.Thread(target=heartbeat, args=(client,), daemon=True).start()
    client.loop_forever()


if __name__ == "__main__":
    main()
