#!/usr/bin/env node
// Build JB-Store as ONE app from the repository root (Altare.gg "Node.js" runtime, `npm run build`).
//
//   1. Python 3.13 for the FastAPI backend — a pinned, SHA-256-verified CPython build from
//      astral-sh/python-build-standalone (the Node image doesn't have to ship Python).
//      Falls back to the image's own python3 (>= 3.11) only if no pinned build fits this machine.
//   2. Backend dependencies -> .altare/pydeps (pip --target: relocatable, no venv paths).
//   3. Frontend: npm ci (dev deps included — Tailwind/TypeScript are needed to build) + next build.
//
// Everything lands in .altare/ (git-ignored) and frontend/.next. Run locally with `npm run build`.
// JB_BUILD_ONLY=python | frontend builds just one half (handy for local checks).
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const ALTARE = path.join(ROOT, ".altare");
const PY_HOME = path.join(ALTARE, "python");
const PY_DEPS = path.join(ALTARE, "pydeps");
const RUNTIME_FILE = path.join(ALTARE, "runtime.json");
const BACKEND = path.join(ROOT, "backend");
const FRONTEND = path.join(ROOT, "frontend");

const PBS_RELEASE = "20261201";
const PY_VERSION = "3.13.18";
const PBS = {
  "x64-gnu": ["x86_64-unknown-linux-gnu", "74476ed07c13f985dec8d55715c71154c1b2e88c9bcd0ef3c3ed39e8e14fef0c"],
  "x64-musl": ["x86_64-unknown-linux-musl", "d5c57c4009c94acf2d303a98b596f0b388081cefc438599b69332a15909b56d6"],
  "arm64-gnu": ["aarch64-unknown-linux-gnu", "2607b2f0e8ba0147d54cd84ae1f046d5acaadf3f0450322fac9e03b35e87d283"],
};

const log = (...a) => console.log("[jb-build]", ...a);

function run(cmd, args, opts = {}) {
  log("$", cmd, args.join(" "), opts.cwd ? `(in ${path.relative(ROOT, opts.cwd) || "."})` : "");
  const r = spawnSync(cmd, args, { stdio: "inherit", ...opts });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")} exited with ${r.status}`);
}

function pyVersion(bin) {
  const r = spawnSync(bin, ["-c", "import sys;print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
}

function platformKey() {
  if (process.platform !== "linux") return null;
  const header = process.report?.getReport?.().header ?? {};
  const libc = header.glibcVersionRuntime ? "gnu" : "musl";
  return `${process.arch}-${libc}`;
}

async function downloadVerified(url, sha256, dest) {
  log("downloading", url);
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const got = createHash("sha256").update(buf).digest("hex");
  if (got !== sha256) throw new Error(`checksum mismatch for ${path.basename(url)}: ${got}`);
  fs.writeFileSync(dest, buf);
  log("checksum ok", got.slice(0, 16) + "…");
}

async function ensurePython() {
  const pinned = path.join(PY_HOME, "bin", "python3");
  if (fs.existsSync(pinned) && pyVersion(pinned) === PY_VERSION) {
    log("python", PY_VERSION, "already present");
    return path.relative(ROOT, pinned);
  }
  const key = platformKey();
  const entry = key && PBS[key];
  if (entry) {
    const [triple, sha] = entry;
    const name = `cpython-${PY_VERSION}+${PBS_RELEASE}-${triple}-install_only.tar.gz`;
    const url = `https://github.com/astral-sh/python-build-standalone/releases/download/${PBS_RELEASE}/${encodeURIComponent(name)}`;
    const tmp = path.join(os.tmpdir(), name);
    try {
      await downloadVerified(url, sha, tmp);
      fs.rmSync(PY_HOME, { recursive: true, force: true });
      fs.mkdirSync(ALTARE, { recursive: true });
      run("tar", ["-xzf", tmp, "-C", ALTARE]); // the archive's top-level folder is python/
      fs.rmSync(tmp, { force: true });
      if (pyVersion(pinned) === PY_VERSION) return path.relative(ROOT, pinned);
      log("pinned python did not start on this machine; trying the system python");
    } catch (err) {
      log("pinned python unavailable:", err.message);
    }
  } else {
    log("no pinned python for", key || process.platform);
  }
  for (const bin of ["python3.13", "python3.12", "python3.11", "python3"]) {
    const v = pyVersion(bin);
    if (v && v.split(".").map(Number)[1] >= 11) {
      log("using system", bin, v);
      return bin;
    }
  }
  throw new Error("No usable Python 3.11+ found for the backend");
}

function resolvePy(py) {
  return py.includes("/") ? path.join(ROOT, py) : py;
}

async function buildPython() {
  const py = await ensurePython();
  const bin = resolvePy(py);
  fs.rmSync(PY_DEPS, { recursive: true, force: true });
  if (spawnSync(bin, ["-m", "pip", "--version"], { stdio: "ignore" }).status !== 0) {
    log("pip missing; bootstrapping with ensurepip");
    spawnSync(bin, ["-m", "ensurepip", "--upgrade"], { stdio: "inherit" });
  }
  run(bin, ["-m", "pip", "install", "--disable-pip-version-check", "--no-cache-dir", "--no-input",
    "--target", PY_DEPS, "-r", path.join(BACKEND, "requirements.txt")], { cwd: ROOT });
  // smoke test: the backend package and its drivers import with exactly these deps
  run(bin, ["-c", "import fastapi, uvicorn, sqlalchemy, asyncpg, redis, alembic; print('backend deps ok')"],
    { cwd: BACKEND, env: { ...process.env, PYTHONPATH: PY_DEPS, PYTHONNOUSERSITE: "1" } });
  return py;
}

function buildFrontend() {
  const env = { ...process.env, NEXT_TELEMETRY_DISABLED: "1" };
  run("npm", ["ci", "--include=dev", "--no-audit", "--no-fund"], { cwd: FRONTEND, env });
  run("npm", ["run", "build"], { cwd: FRONTEND, env });
}

const only = (process.env.JB_BUILD_ONLY || "").trim();
const started = Date.now();
try {
  fs.mkdirSync(ALTARE, { recursive: true });
  const prev = fs.existsSync(RUNTIME_FILE) ? JSON.parse(fs.readFileSync(RUNTIME_FILE, "utf8")) : {};
  let python = prev.python;
  if (only !== "frontend") python = await buildPython();
  if (only !== "python") buildFrontend();
  fs.writeFileSync(RUNTIME_FILE, JSON.stringify({ python, pydeps: path.relative(ROOT, PY_DEPS), builtAt: new Date().toISOString() }, null, 2));
  log(`done in ${Math.round((Date.now() - started) / 1000)}s`);
} catch (err) {
  console.error("[jb-build] FAILED:", err.message);
  process.exit(1);
}
