#!/data/data/com.termux/files/usr/bin/bash
set -e
echo "== P2P Worker Setup (dost ka phone) =="
pkg update -y && pkg install -y git cmake clang make
if [ ! -d llama.cpp ]; then git clone https://github.com/ggml-org/llama.cpp; fi
cd llama.cpp
cmake -B build -DGGML_RPC=ON -DCMAKE_BUILD_TYPE=Release
cmake --build build --target rpc-server -j"$(nproc)"
TOTAL_MB=$(awk '/MemTotal/{print int($2/1024)}' /proc/meminfo)
USABLE_MB=${1:-$(( TOTAL_MB - 4096 ))}
[ "$USABLE_MB" -lt 1024 ] && USABLE_MB=1024
ARGS="-H 0.0.0.0 -p 50052"
if ./build/bin/rpc-server --help 2>&1 | grep -q -- '--mem'; then ARGS="$ARGS --mem $USABLE_MB"; fi
command -v termux-wake-lock >/dev/null && termux-wake-lock || true
IP=$(ip -4 addr show 2>/dev/null | awk '/inet /{print $2}' | cut -d/ -f1 | grep -v '^127\.' | head -1)
echo "----------------------------------------"
echo "Worker IP : ${IP:-<tailscale/wifi IP dekho>}"
echo "Port      : 50052"
echo "Usable RAM: $((USABLE_MB/1024)) GB (${USABLE_MB} MB)"
echo "Master ko ye batao: ${IP:-IP}:50052  usable $((USABLE_MB/1024))GB"
echo "----------------------------------------"
exec ./build/bin/rpc-server $ARGS
