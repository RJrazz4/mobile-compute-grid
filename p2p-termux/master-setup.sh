#!/data/data/com.termux/files/usr/bin/bash
set -e
echo "== P2P Master Setup (16GB phone) =="
pkg update -y && pkg install -y git cmake clang make python curl
if [ ! -d llama.cpp ]; then git clone https://github.com/ggml-org/llama.cpp; fi
cd llama.cpp
cmake -B build -DGGML_RPC=ON -DCMAKE_BUILD_TYPE=Release
cmake --build build --target llama-server -j"$(nproc)"
cd ..
mkdir -p models
command -v termux-wake-lock >/dev/null && termux-wake-lock || true
echo "Master taiyaar. Ab chalao: python3 p2p-termux/cluster.py"
echo "Model models/ folder me rakho ya cluster.py se download karo."
