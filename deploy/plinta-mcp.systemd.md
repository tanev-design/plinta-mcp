# Running `plinta-mcp` + Local `llama-server` on Linux (`systemd`)

`plinta-mcp` uses **stdio** transport, so Hermes Agent / OpenClaw spawn it as a supervised child process with zero open network ports. For a 24/7 appliance (such as NVIDIA Jetson / DGX Spark or an Ubuntu home server), pair it with a `systemd` unit for your local OpenAI-compatible `llama-server`.

## Example `/etc/systemd/system/llama-server.service`

```ini
[Unit]
Description=Local llama.cpp OpenAI-compatible server
After=network.target

[Service]
Type=simple
User=agent
WorkingDirectory=/opt/ai
ExecStart=/opt/ai/llama-server \
  -m /opt/ai/models/model.gguf \
  --alias local-agent \
  --host 127.0.0.1 --port 8081 \
  --load-mode none --lazy-mode on \
  --fit on --fit-target 1024 \
  -fa on -c 65536 -ctk q8_0 -ctv q8_0 \
  --jinja --no-reasoning-preserve
Restart=on-failure
RestartSec=5
Nice=5
MemoryMax=20G

[Install]
WantedBy=multi-user.target
```

## Operational Checks

```bash
# Reload and enable
sudo systemctl daemon-reload
sudo systemctl enable --now llama-server

# Inspect live status and logs
systemctl status llama-server
journalctl -u llama-server -n 100 --no-pager

# Quick health check before running evals
curl -fsS http://127.0.0.1:8081/health
python3 evals/run_eval.py --base-url http://127.0.0.1:8081/v1 --model local-agent
```
