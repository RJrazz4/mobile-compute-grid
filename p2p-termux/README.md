# Local P2P 12GB+ Cluster (Termux + llama.cpp RPC)

Asli Physical RAM Pooling: pehle Master phone ka ~12GB local RAM bharta hai,
usse bade model ka sirf deficit hissa doston ke phone par jata hai.
Barabar split nahi, `-ngl 99` nahi. Tailscale ya 5GHz hotspot LAN par chalao.

## Master (mera 16GB phone) — 1 line
```bash
curl -fsSL https://raw.githubusercontent.com/RJrazz4/mobile-compute-grid/main/p2p-termux/master-setup.sh | bash
```
Phir: `python3 p2p-termux/cluster.py` — dost add karo, model chuno, launch.
Live: http://127.0.0.1:8080

## Friend Worker (dost ka phone) — 1 line
```bash
curl -fsSL https://raw.githubusercontent.com/RJrazz4/mobile-compute-grid/main/p2p-termux/worker-setup.sh | bash
```
Screen par IP + usable GB aayega, woh Master ko bata do. Phone foreground rakho,
charger lagao, wake-lock on rahega.

## RAM hisaab
- Master 16GB − 4GB OS = ~12GB usable, KV reserve 1.5GB, weights budget 10.5GB
- Dost 8GB − 4GB = ~4GB, dost 12GB − 4GB = ~8GB
- Model 14GB ho to deficit 3.5GB, sirf utni layers P2P par
