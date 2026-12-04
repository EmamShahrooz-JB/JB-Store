#!/usr/bin/env node
// Run JB-Store as ONE app (Altare.gg start command / `npm start` at the repository root).
//
//   migrations  python -m alembic upgrade head            (once, retried while the database wakes up)
//   api         uvicorn app.main:app on 127.0.0.1:$JB_API_PORT (default 8000) — private to this app
//   worker      python -m app.workers.worker              (job queue, heartbeats)
//   web         next start on 0.0.0.0:$PORT               (the only public port; proxies /api, /uploads, /health to api)
//
// api and worker are restarted with back-off if they stop; if web stops, everything stops so the platform restarts the app.
// Built by deploy/altare/build.mjs. Every setting comes from the environment (see docs/DEPLOY_ALTARE.md).
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const BACKEND = path.join(ROOT, "backend");
const FRONTEND = path.join(ROOT, "frontend");
const runtime = JSON.parse(fs.readFileSync(path.join(ROOT, ".altare", "runtime.json"), "utf8"));
const PY = runtime.python.includes("/") ? path.join(ROOT, runtime.python) : runtime.python;
const PORT = process.env.PORT || "3000";
const API_PORT = process.env.JB_API_PORT || "8000";

const log = (...a) => console.log("[jb-start]", ...a);

function pickUploadDir() {
  if (process.env.UPLOAD_DIR) return process.env.UPLOAD_DIR;
  for (const dir of ["/data/uploads", path.join(ROOT, "backend", "var", "uploads")]) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.accessSync(dir, fs.constants.W_OK);
      return dir;
    } catch { /* try the next one */ }
  }
  return path.join(ROOT, "backend", "var", "uploads");
}

const env = {
  ...process.env,
  PYTHONPATH: [path.join(ROOT, runtime.pydeps), process.env.PYTHONPATH].filter(Boolean).join(path.delimiter),
  PYTHONUNBUFFERED: "1",
  PYTHONNOUSERSITE: "1",
  UPLOAD_DIR: pickUploadDir(),
  BACKEND_INTERNAL_URL: process.env.BACKEND_INTERNAL_URL || `http://127.0.0.1:${API_PORT}`,
  BOT_API_URL: `http://127.0.0.1:${API_PORT}`,
  NEXT_TELEMETRY_DISABLED: "1",
};
log(`python=${path.relative(ROOT, PY) || PY} uploads=${env.UPLOAD_DIR} web=:${PORT} api=127.0.0.1:${API_PORT}`);

const children = new Map();
let stopping = false;

function prefixed(stream, name, out) {
  let buf = "";
  stream.on("data", (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      out.write(`[${name}] ${buf.slice(0, i)}\n`);
      buf = buf.slice(i + 1);
    }
  });
  stream.on("end", () => buf && out.write(`[${name}] ${buf}\n`));
}

function start(name, cmd, args, cwd, { critical = false } = {}) {
  let delay = 1000;
  const launch = () => {
    if (stopping) return;
    const startedAt = Date.now();
    const child = spawn(cmd, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    children.set(name, child);
    prefixed(child.stdout, name, process.stdout);
    prefixed(child.stderr, name, process.stderr);
    child.on("exit", (code, signal) => {
      children.delete(name);
      if (stopping) return;
      log(`${name} exited (code=${code} signal=${signal})`);
      if (critical) return shutdown(code || 1);
      if (Date.now() - startedAt > 60_000) delay = 1000;
      log(`restarting ${name} in ${delay / 1000}s`);
      setTimeout(launch, delay);
      delay = Math.min(delay * 2, 30_000);
    });
  };
  launch();
}

function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  log("stopping…");
  for (const child of children.values()) child.kill("SIGTERM");
  const force = setTimeout(() => {
    for (const child of children.values()) child.kill("SIGKILL");
    process.exit(code);
  }, 10_000);
  force.unref();
  const check = setInterval(() => {
    if (children.size === 0) {
      clearInterval(check);
      process.exit(code);
    }
  }, 200);
}
process.on("SIGTERM", () => shutdown(0));
process.on("SIGINT", () => shutdown(0));

function migrate() {
  for (let attempt = 1; attempt <= 5; attempt++) {
    log(`migrations (attempt ${attempt})`);
    const r = spawnSync(PY, ["-m", "alembic", "upgrade", "head"], { cwd: BACKEND, env, stdio: "inherit" });
    if (r.status === 0) return;
    spawnSync("sleep", [String(3 * attempt)]);
  }
  log("migrations failed; not starting");
  process.exit(1);
}

function waitForApi(timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve) => {
    const tick = () => {
      const req = http.get({ host: "127.0.0.1", port: API_PORT, path: "/health", timeout: 2000 }, (res) => {
        res.resume();
        resolve(true);
      });
      req.on("error", () => (Date.now() > deadline ? resolve(false) : setTimeout(tick, 500)));
      req.on("timeout", () => req.destroy());
    };
    tick();
  });
}

migrate();
start("api", PY, ["-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", API_PORT, "--proxy-headers"], BACKEND);
start("worker", PY, ["-m", "app.workers.worker"], BACKEND);
const apiUp = await waitForApi(60_000);
log(apiUp ? "api is up" : "api not answering yet; starting web anyway");
if (["true", "1", "yes"].includes((env.BOTS_ENABLED || "").toLowerCase())) {
  for (const [platform, tokenKey] of [["telegram", "TG_BOT_TOKEN"], ["bale", "BALE_BOT_TOKEN"]]) {
    if (env[tokenKey]) start(`${platform}-bot`, PY, ["-m", "app.bots.worker", platform], BACKEND);
  }
}
start("web", process.execPath, [path.join(FRONTEND, "node_modules", "next", "dist", "bin", "next"), "start", "-H", "0.0.0.0", "-p", PORT],
  FRONTEND, { critical: true });
