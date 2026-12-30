# Local P2P 12GB+ Cluster (Termux + llama.cpp RPC)

Asli Physical RAM Pooling: pehle Master phone ka ~12GB local RAM bharta hai,
usse bade model ka sirf deficit hissa doston ke phone par jata hai.
Barabar split nahi, `-ngl 99` nahi. Tailscale ya 5GHz hotspot LAN par chalao.

## Hotspot LAN rasta (VPN nahi chahiye) — sabse aasan
Dono phone ek hi hotspot par hon to Tailscale/VPN ki zaroorat nahi, dost hata bhi de to farak nahi.
1. Master phone par hotspot ON karo (5GHz ho to behtar, speed zyada). Mobile data ON rakho.
2. Dost ka phone usi hotspot se jodo.
3. Dost (Android/Termux) par neeche wala Friend Worker 1-line command chalao — rpc-server port 50052 par khul jayega.
4. Master par `python3 p2p-termux/cluster.py` chalao, menu me **7) Hotspot LAN scan** chuno —
   dost ka IP khud mil jayega, haath se IP likhna nahi padega. Usable GB poochhega (khali chhoda to 4GB).
5. Phir menu me 1) Model launch — pehle Master ka RAM bharega, sirf ghata hissa dost par jayega.
6. Result Master ke browser me: http://127.0.0.1:8080

Dhyaan: iPhone par Termux/rpc-server nahi chalta — iPhone browser worker banta hai
(Controller ka Worker link kholo, ek baar Start Worker dabao). Browser worker me screen
ON rehti hai (wake-lock), connection toote to khud wapas jud jata hai, dobara link nahi
kholna padta. Screen haath se band/lock karoge to iPhone process rok dega — unlock karte
hi khud reconnect ho jayega. Charger lagakar rakho.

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
