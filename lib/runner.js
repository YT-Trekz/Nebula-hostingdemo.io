"use strict";

const os = require("node:os");
const { spawn, spawnSync, execFile } = require("node:child_process");

const MAX_LOG_LINES = 400;
const MAX_LINE_LENGTH = 2000;
const INHERITED_ENV = [
  "PATH", "PATHEXT", "SystemRoot", "SYSTEMROOT", "windir", "TEMP", "TMP",
  "USERPROFILE", "APPDATA", "LOCALAPPDATA", "HOME", "LANG", "ComSpec"
];

function findPython() {
  const candidates = process.platform === "win32"
    ? [["py", ["-3"]], ["python", []], ["python3", []]]
    : [["python3", []], ["python", []]];
  for (const [command, args] of candidates) {
    const result = spawnSync(command, [...args, "--version"], { windowsHide: true, timeout: 5000 });
    if (!result.error && result.status === 0) return { command, args };
  }
  return null;
}

const SAMPLE_INTERVAL_MS = 4000;
const CPU_COUNT = Math.max(1, os.cpus().length);

function parsePsTime(text) {
  const [days, rest] = text.includes("-") ? text.split("-") : [0, text];
  const parts = rest.split(":").map(Number);
  while (parts.length < 3) parts.unshift(0);
  return ((Number(days) * 24 + parts[0]) * 3600 + parts[1] * 60 + parts[2]) * 1000;
}

// Resolves to Map<pid, { ppid, memoryBytes, cpuMs }> for every process on the machine.
function readProcessTable() {
  return new Promise(resolve => {
    const win = process.platform === "win32";
    const [command, args] = win
      ? ["powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
        "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,WorkingSetSize,KernelModeTime,UserModeTime | ConvertTo-Json -Compress"]]
      : ["ps", ["-A", "-o", "pid=,ppid=,rss=,time="]];
    execFile(command, args, { windowsHide: true, timeout: 15000, maxBuffer: 16 * 1024 * 1024 }, (error, stdout) => {
      const table = new Map();
      if (error) return resolve(table);
      try {
        if (win) {
          for (const row of [].concat(JSON.parse(stdout))) {
            table.set(row.ProcessId, {
              ppid: row.ParentProcessId,
              memoryBytes: Number(row.WorkingSetSize) || 0,
              cpuMs: (Number(row.KernelModeTime) + Number(row.UserModeTime)) / 10000
            });
          }
        } else {
          for (const line of stdout.split("\n")) {
            const [pid, ppid, rss, time] = line.trim().split(/\s+/);
            if (time) table.set(Number(pid), { ppid: Number(ppid), memoryBytes: Number(rss) * 1024, cpuMs: parsePsTime(time) });
          }
        }
      } catch { /* leave table empty */ }
      resolve(table);
    });
  });
}

class BotRunner {
  constructor({ onExit }) {
    this.processes = new Map();
    this.logs = new Map();
    this.stats = new Map();
    this.onExit = onExit;
    this.python = undefined;
    this.sampling = false;
    this.sampler = null;
  }

  ensureSampler() {
    if (this.sampler) return;
    this.sampler = setInterval(() => this.sample(), SAMPLE_INTERVAL_MS);
    this.sampler.unref();
    this.sample();
  }

  async sample() {
    if (this.sampling || this.processes.size === 0) return;
    this.sampling = true;
    try {
      const table = await readProcessTable();
      const children = new Map();
      for (const [pid, info] of table) {
        if (!children.has(info.ppid)) children.set(info.ppid, []);
        children.get(info.ppid).push(pid);
      }
      const now = Date.now();
      for (const [id, entry] of this.processes) {
        let memoryBytes = 0;
        let cpuMs = 0;
        const seen = new Set();
        const queue = [entry.child.pid];
        while (queue.length) {
          const pid = queue.pop();
          if (seen.has(pid)) continue;
          seen.add(pid);
          const info = table.get(pid);
          if (info) { memoryBytes += info.memoryBytes; cpuMs += info.cpuMs; }
          queue.push(...(children.get(pid) || []));
        }
        if (seen.size === 1 && !table.has(entry.child.pid)) continue;
        const previous = entry.lastSample;
        let cpuPercent = this.stats.get(id)?.cpuPercent ?? 0;
        if (previous && now > previous.at && cpuMs >= previous.cpuMs) {
          cpuPercent = Math.min(100, ((cpuMs - previous.cpuMs) / (now - previous.at) / CPU_COUNT) * 100);
        }
        entry.lastSample = { at: now, cpuMs };
        this.stats.set(id, { cpuPercent, memoryBytes, processes: seen.size });
      }
    } finally {
      this.sampling = false;
    }
  }

  getStats(botId) {
    const entry = this.processes.get(botId);
    if (!entry) return { running: false, uptimeMs: 0, cpuPercent: 0, memoryBytes: 0, processes: 0 };
    const sampled = this.stats.get(botId) || { cpuPercent: 0, memoryBytes: 0, processes: 1 };
    return { running: true, uptimeMs: Date.now() - entry.startedAt, ...sampled };
  }

  isRunning(botId) {
    return this.processes.has(botId);
  }

  getLogs(botId) {
    return this.logs.get(botId) || [];
  }

  appendLog(botId, stream, text) {
    const lines = this.logs.get(botId) || [];
    for (const raw of String(text).split(/\r?\n/)) {
      if (!raw) continue;
      lines.push({ time: new Date().toISOString(), stream, text: raw.slice(0, MAX_LINE_LENGTH) });
    }
    if (lines.length > MAX_LOG_LINES) lines.splice(0, lines.length - MAX_LOG_LINES);
    this.logs.set(botId, lines);
  }

  command(runtime, entryFile) {
    if (runtime === "Node.js") return { command: process.execPath, args: [entryFile] };
    if (this.python === undefined) this.python = findPython();
    if (!this.python) return null;
    return { command: this.python.command, args: [...this.python.args, "-u", entryFile] };
  }

  async start({ id, runtime, directory, entryFile, env }) {
    if (this.processes.has(id)) return;
    const resolved = this.command(runtime, entryFile);
    if (!resolved) {
      throw new Error("Python is niet gevonden op deze computer. Installeer Python 3 en probeer het opnieuw.");
    }
    const environment = {};
    for (const name of INHERITED_ENV) {
      if (process.env[name] !== undefined) environment[name] = process.env[name];
    }
    if (runtime === "Python 3") environment.PYTHONPATH = ".pylibs";
    Object.assign(environment, env, { PYTHONUNBUFFERED: "1", PYTHONIOENCODING: "utf-8", NODE_ENV: "production" });

    this.logs.set(id, []);
    this.appendLog(id, "system", `Start: ${runtime} ${entryFile}`);
    const child = spawn(resolved.command, resolved.args, {
      cwd: directory,
      env: environment,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"]
    });
    let exitResolve;
    const exited = new Promise(resolve => { exitResolve = resolve; });
    const entry = { child, exited, startedAt: Date.now(), stopRequested: false };
    this.processes.set(id, entry);
    this.stats.delete(id);
    this.ensureSampler();

    child.stdout.on("data", chunk => this.appendLog(id, "stdout", chunk));
    child.stderr.on("data", chunk => this.appendLog(id, "stderr", chunk));
    child.once("close", (code, signal) => {
      const current = this.processes.get(id) === entry;
      if (current) { this.processes.delete(id); this.stats.delete(id); }
      this.appendLog(id, "system", `Proces gestopt (${signal || `exitcode ${code}`}).`);
      exitResolve();
      if (current || entry.spawnFailed !== true) this.onExit(id, code, signal, entry.stopRequested);
    });

    await new Promise((resolve, reject) => {
      child.once("spawn", resolve);
      child.once("error", error => {
        entry.spawnFailed = true;
        if (this.processes.get(id) === entry) this.processes.delete(id);
        this.appendLog(id, "system", `Starten mislukt: ${error.message}`);
        reject(new Error("De bot kon niet worden gestart."));
      });
    });
    await Promise.race([exited, new Promise(resolve => setTimeout(resolve, 400))]);
  }

  install({ id, runtime, directory, hasManifest }) {
    if (this.processes.has(id)) return Promise.reject(new Error("Stop de bot eerst voordat je pakketten installeert."));
    if (this.installing?.has(id)) return Promise.reject(new Error("Installatie loopt al."));
    let command;
    let args;
    if (runtime === "Node.js") {
      const comspec = process.env.ComSpec || "cmd.exe";
      [command, args] = process.platform === "win32"
        ? [comspec, ["/d", "/s", "/c", "npm install --omit=dev --no-audit --no-fund && npm rebuild"]]
        : ["sh", ["-c", "npm install --omit=dev --no-audit --no-fund && npm rebuild"]];
    } else {
      if (this.python === undefined) this.python = findPython();
      if (!this.python) return Promise.reject(new Error("Python is niet gevonden op deze computer."));
      command = this.python.command;
      args = [...this.python.args, "-m", "pip", "install", "--no-input", "--target", ".pylibs", "-r", "requirements.txt"];
    }
    if (!hasManifest) {
      return Promise.reject(new Error(runtime === "Node.js" ? "Upload eerst een package.json." : "Upload eerst een requirements.txt."));
    }
    this.installing = this.installing || new Set();
    this.installing.add(id);
    this.logs.set(id, []);
    this.appendLog(id, "system", "Pakketten installeren...");
    const environment = {};
    for (const name of INHERITED_ENV) if (process.env[name] !== undefined) environment[name] = process.env[name];
    return new Promise((resolve, reject) => {
      const child = spawn(command, args, { cwd: directory, env: environment, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
      const timer = setTimeout(() => this.kill(child), 180000);
      child.stdout.on("data", chunk => this.appendLog(id, "stdout", chunk));
      child.stderr.on("data", chunk => this.appendLog(id, "stderr", chunk));
      child.once("error", error => {
        clearTimeout(timer);
        this.installing.delete(id);
        reject(new Error(`Installeren mislukt: ${error.message}`));
      });
      child.once("close", code => {
        clearTimeout(timer);
        this.installing.delete(id);
        this.appendLog(id, "system", code === 0 ? "Installatie klaar." : `Installatie mislukt (exitcode ${code}).`);
        if (code === 0) resolve();
        else reject(new Error("Installeren mislukt. Bekijk de console."));
      });
    });
  }

  async stop(botId) {
    const entry = this.processes.get(botId);
    if (!entry) return;
    entry.stopRequested = true;
    this.kill(entry.child);
    await Promise.race([entry.exited, new Promise(resolve => setTimeout(resolve, 5000))]);
  }

  kill(child) {
    if (process.platform === "win32") {
      spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    } else {
      child.kill("SIGKILL");
    }
  }

  stopAllSync() {
    for (const { child } of this.processes.values()) {
      if (process.platform === "win32") {
        spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
      } else {
        child.kill("SIGKILL");
      }
    }
  }
}

module.exports = { BotRunner };
