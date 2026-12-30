# Mobile Compute Grid v2 — Heavy Worker for Hugging Face Spaces (Docker SDK, 16GB RAM)
# HF Space settings: SDK = Docker. Secrets me GRID_ROOM aur GRID_PIN set karo
# (Controller screen par dikhte hain). Space chalte hi worker room me jud jayega.
FROM python:3.11-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY worker.py .

# HF Spaces ek HTTP port expect karta hai; worker MQTT-only hai,
# isliye chhota health server background me chalega.
RUN printf 'import os\nfrom http.server import HTTPServer, BaseHTTPRequestHandler\nclass H(BaseHTTPRequestHandler):\n    def do_GET(self):\n        self.send_response(200); self.end_headers(); self.wfile.write(b"grid heavy worker running")\n    def log_message(self, *a): pass\nHTTPServer(("0.0.0.0", int(os.environ.get("PORT", "7860"))), H).serve_forever()\n' > health.py

ENV PORT=7860
EXPOSE 7860

CMD ["sh", "-c", "python health.py & exec python worker.py"]
