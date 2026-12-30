#!/usr/bin/env python3
"""Master-First P2P Overflow launcher: pehle Master 12GB local, sirf deficit layers doston par."""
import json, math, os, socket, struct, subprocess, sys, urllib.request

BASE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(BASE)
CONFIG = os.path.join(BASE, "config.json")
WORKERS = os.path.join(BASE, "workers.json")
MODELS = os.path.join(ROOT, "models")
LLAMA_SERVER = os.path.join(ROOT, "llama.cpp", "build", "bin", "llama-server")

def load(path, default):
    try:
        with open(path) as f: return json.load(f)
    except Exception: return default

def save(path, data):
    with open(path, "w") as f: json.dump(data, f, indent=2)

def auto_master_gb():
    try:
        for line in open("/proc/meminfo"):
            if line.startswith("MemTotal"):
                return max(1.0, int(line.split()[1]) / 1048576 - 4.0)
    except Exception: pass
    return 12.0

def gguf_block_count(path):
    """Pure-python GGUF header parse: block_count (total layers)."""
    with open(path, "rb") as f:
        magic, version, n_tensors, n_kv = struct.unpack("<IIQQ", f.read(24))
        if magic != 0x46554747: raise ValueError("GGUF file nahi hai")
        def read_str():
            n = struct.unpack("<Q", f.read(8))[0]
            return f.read(n).decode("utf-8", "ignore")
        sizes = {0:1,1:1,2:2,3:2,4:4,5:4,6:4,7:1,10:8,11:8,12:8}
        for _ in range(n_kv):
            key = read_str()
            vtype = struct.unpack("<I", f.read(4))[0]
            if vtype == 8:
                val = read_str()
            elif vtype == 9:
                etype = struct.unpack("<I", f.read(4))[0]
                count = struct.unpack("<Q", f.read(8))[0]
                if etype == 8:
                    for _ in range(count): read_str()
                else:
                    f.seek(count * sizes.get(etype, 1), 1)
                val = None
            elif vtype in sizes:
                raw = f.read(sizes[vtype])
                fmt = {4:"<I",5:"<i",10:"<Q",11:"<q"}.get(vtype)
                val = struct.unpack(fmt, raw)[0] if fmt else None
            else:
                raise ValueError(f"unknown GGUF type {vtype}")
            if key.endswith(".block_count") and isinstance(val, int):
                return val
    return None

def port_open(host, port=50052, timeout=2):
    try:
        with socket.create_connection((host, port), timeout=timeout): return True
    except Exception: return False

def launch(model_path):
    cfg = load(CONFIG, {})
    master_gb = float(cfg.get("master_usable_gb") or auto_master_gb())
    kv = float(cfg.get("kv_reserve_gb", 1.5))
    size_gb = os.path.getsize(model_path) / (1024 ** 3)
    layers = gguf_block_count(model_path) or 32
    budget = master_gb - kv
    deficit = max(0.0, size_gb - budget)
    workers = load(WORKERS, [])
    online = [w for w in workers if port_open(w["ip"], int(w.get("port", 50052)))]
    offline = [w for w in workers if w not in online]
    print("\n===== Master-First Summary =====")
    print(f"Model        : {os.path.basename(model_path)}  {size_gb:.2f} GB, {layers} layers")
    if deficit == 0:
        print(f"Master local : {size_gb:.2f} GB, {layers}/{layers} layers (100% local, no network)")
        print("Overflow P2P : 0 GB, 0 layers")
        cmd = [LLAMA_SERVER, "-m", model_path, "-ngl", "0", "-c", "2048",
               "--host", "0.0.0.0", "--port", "8080"]
    else:
        total_worker = sum(float(w["usable_gb"]) for w in online)
        if total_worker < deficit:
            print(f"RUKO: deficit {deficit:.2f} GB hai, online workers sirf {total_worker:.2f} GB. Aur dost jodo.")
            return
        overflow = math.ceil((deficit / size_gb) * layers)
        local_layers = layers - overflow
        ratios = ",".join(str(int(float(w["usable_gb"]))) for w in online)
        rpc = ",".join(f'{w["ip"]}:{int(w.get("port",50052))}' for w in online)
        print(f"Master local : {budget:.2f} GB weights, {local_layers}/{layers} layers")
        print(f"Overflow P2P : {deficit:.2f} GB, {overflow} layers")
        for w in online:
            share = deficit * float(w["usable_gb"]) / total_worker
            print(f"  - {w['ip']}:50052  usable {w['usable_gb']}GB  hissa ~{share:.2f}GB")
        for w in offline:
            print(f"  - {w['ip']} OFFLINE, skip")
        cmd = [LLAMA_SERVER, "-m", model_path, "--rpc", rpc, "-ngl", str(overflow),
               "--tensor-split", ratios, "-c", "2048", "--host", "0.0.0.0", "--port", "8080"]
    print("Live URL     : http://127.0.0.1:8080")
    print("Command      :", " ".join(cmd))
    if input("Launch karun? [y/N] ").strip().lower() == "y":
        subprocess.run(cmd)

def menu():
    os.makedirs(MODELS, exist_ok=True)
    while True:
        print("\n1) Model launch  2) Dost add  3) Dost remove  4) Dost list  5) GGUF download  6) Config  0) Band")
        c = input("Chuno: ").strip()
        if c == "0": break
        elif c == "1":
            models = [f for f in os.listdir(MODELS) if f.endswith(".gguf")]
            if not models: print("models/ me koi .gguf nahi"); continue
            for i, m in enumerate(models): print(i, m)
            launch(os.path.join(MODELS, models[int(input("Number: "))]))
        elif c == "2":
            w = load(WORKERS, [])
            w.append({"ip": input("Dost IP: ").strip(), "port": 50052,
                      "usable_gb": float(input("Usable GB: "))})
            save(WORKERS, w); print("Add ho gaya")
        elif c == "3":
            w = load(WORKERS, [])
            for i, x in enumerate(w): print(i, x)
            w.pop(int(input("Number: "))); save(WORKERS, w)
        elif c == "4":
            for x in load(WORKERS, []):
                print(x, "ONLINE" if port_open(x["ip"]) else "offline")
        elif c == "5":
            url = input("Hugging Face .gguf URL: ").strip()
            dest = os.path.join(MODELS, url.split("/")[-1].split("?")[0])
            print("Download:", dest); urllib.request.urlretrieve(url, dest); print("Ho gaya")
        elif c == "6":
            cfg = load(CONFIG, {"master_usable_gb": 12.0, "kv_reserve_gb": 1.5})
            print("Abhi:", cfg, "| auto-detect:", round(auto_master_gb(), 1), "GB")
            v = input("Master usable GB (khali = auto): ").strip()
            cfg["master_usable_gb"] = float(v) if v else None
            save(CONFIG, cfg)

if __name__ == "__main__":
    if len(sys.argv) > 1: launch(sys.argv[1])
    else: menu()
