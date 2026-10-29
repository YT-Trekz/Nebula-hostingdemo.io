"use strict";

const express = require('express')
const app = express()
const port = process.env.PORT || 4000 

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { promisify } = require("node:util");
const { DatabaseSync } = require("node:sqlite");
const { PLANS, RUNTIMES } = require("./lib/plans");
const botFiles = require("./lib/botfiles");
const { readZip, ZipError } = require("./lib/zip");
const { BotRunner } = require("./lib/runner");
const coins = require("./lib/coins");

const scrypt = promisify(crypto.scrypt);
const PASSWORD_LENGTH_MIN = 12;
const PASSWORD_LENGTH_MAX = 128;
const UPLOAD_BODY_BYTES = 1.5 * 1024 * 1024;
const BLOCKED_ENV = new Set(["PATH", "PATHEXT", "SYSTEMROOT", "COMSPEC", "WINDIR", "NODE_OPTIONS", "PYTHONPATH", "PYTHONHOME", "PYTHONSTARTUP"]);
const ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const BOT_COLUMNS = "id, name, runtime, state, created_at AS createdAt, entry_file AS entryFile, auto_restart AS autoRestart";
const ZIP_BODY_BYTES = 14 * 1024 * 1024;
const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_ATTEMPTS = 5;
const MAX_BODY_BYTES = 8 * 1024;
const APP_ROOT = __dirname;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function createDatabase(databasePath) {
  fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  const database = new DatabaseSync(databasePath);
  database.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash BLOB NOT NULL,
      password_salt BLOB NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY,
      token_hash TEXT NOT NULL UNIQUE,
      csrf_token TEXT NOT NULL,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
    CREATE TABLE IF NOT EXISTS bots (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      runtime TEXT NOT NULL,
      state TEXT NOT NULL CHECK (state IN ('stopped', 'running')),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS bots_user ON bots(user_id, id DESC);
    CREATE TABLE IF NOT EXISTS activity (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      bot_name TEXT NOT NULL,
      message TEXT NOT NULL,
      detail TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS activity_user ON activity(user_id, id DESC);
  `);
  const hasColumn = (table, column) => database.prepare(`PRAGMA table_info(${table})`).all().some(row => row.name === column);
  if (!hasColumn("users", "plan")) database.exec("ALTER TABLE users ADD COLUMN plan TEXT NOT NULL DEFAULT 'free'");
  if (!hasColumn("bots", "entry_file")) database.exec("ALTER TABLE bots ADD COLUMN entry_file TEXT NOT NULL DEFAULT ''");
  if (!hasColumn("bots", "auto_restart")) database.exec("ALTER TABLE bots ADD COLUMN auto_restart INTEGER NOT NULL DEFAULT 0");
  if (!hasColumn("bots", "env")) database.exec("ALTER TABLE bots ADD COLUMN env TEXT NOT NULL DEFAULT '{}'");
  coins.initialiseCoins(database);
  database.exec(`
    UPDATE bots SET runtime = 'Python 3' WHERE runtime LIKE 'Python%';
    UPDATE bots SET runtime = 'Node.js' WHERE runtime LIKE 'Node%';
    UPDATE bots SET state = 'stopped';
  `);
  return database;
}

function sendJson(response, status, payload, headers = {}) {
  response.writeHead(status, {
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    ...headers
  });
  response.end(JSON.stringify(payload));
}

function readJson(request, limit = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let body = "";
    request.on("data", chunk => {
      size += chunk.length;
      if (size > limit) {
        reject(new HttpError(413, "Verzoek is te groot."));
        request.destroy();
        return;
      }
      body += chunk;
    });
    request.on("end", () => {
      if (!body) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(body);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          throw new Error("Expected a JSON object");
        }
        resolve(parsed);
      } catch {
        reject(new HttpError(400, "Ongeldig verzoek."));
      }
    });
    request.on("error", reject);
  });
}

function cookieValue(request, name) {
  const cookies = request.headers.cookie || "";
  for (const cookie of cookies.split(";")) {
    const separator = cookie.indexOf("=");
    if (separator < 0) continue;
    if (cookie.slice(0, separator).trim() === name) {
      return cookie.slice(separator + 1).trim();
    }
  }
  return "";
}

function sessionCookie(token, maxAge) {
  return `nebula_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}`;
}

function safeEqual(left, right) {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length
    && crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function normalizeEmail(value) {
  if (typeof value !== "string") throw new HttpError(400, "Vul een geldig e-mailadres in.");
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpError(400, "Vul een geldig e-mailadres in.");
  }
  return email;
}

function validatePassword(value) {
  if (typeof value !== "string" || value.length < PASSWORD_LENGTH_MIN || value.length > PASSWORD_LENGTH_MAX) {
    throw new HttpError(400, `Je wachtwoord moet ${PASSWORD_LENGTH_MIN} tot ${PASSWORD_LENGTH_MAX} tekens bevatten.`);
  }
  return value;
}

async function passwordHash(password, salt) {
  return scrypt(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
}

function parseOrigin(request) {
  const origin = request.headers.origin;
  if (!origin) return;
  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    throw new HttpError(403, "Ongeldige oorsprong.");
  }
  if (parsed.host !== request.headers.host || !["http:", "https:"].includes(parsed.protocol)) {
    throw new HttpError(403, "Verzoek geweigerd.");
  }
}

function makeActivity(database, userId, botName, message, detail) {
  database.prepare(
    "INSERT INTO activity (user_id, bot_name, message, detail, created_at) VALUES (?, ?, ?, ?, ?)"
  ).run(userId, botName, message, detail, new Date().toISOString());
}

function createAppServer(options = {}) {
  const databasePath = options.databasePath || path.join(APP_ROOT, "data", "nebula.sqlite");
  const database = createDatabase(databasePath);
  const attempts = new Map();
  const botsRoot = path.join(path.dirname(path.resolve(databasePath)), "bots");
  const runBots = options.runBots === true;
  const pendingRestarts = new Map();
  const restartHistory = new Map();
  const cancelRestart = botId => {
    clearTimeout(pendingRestarts.get(botId));
    pendingRestarts.delete(botId);
  };
  const runner = new BotRunner({
    onExit(botId, code, signal, requested) {
      const bot = database.prepare("SELECT user_id, name, auto_restart FROM bots WHERE id = ?").get(botId);
      if (!bot) return;
      database.prepare("UPDATE bots SET state = 'stopped' WHERE id = ?").run(botId);
      if (requested) return;
      makeActivity(database, bot.user_id, bot.name, "Bot gestopt", signal ? `Signaal ${signal}` : `Afgesloten met exitcode ${code}`);
      if (!bot.auto_restart || closing) return;
      const now = Date.now();
      const recent = (restartHistory.get(botId) || []).filter(time => now - time < 10 * 60 * 1000);
      if (recent.length >= 5) {
        makeActivity(database, bot.user_id, bot.name, "Automatisch herstarten gestopt", "Te vaak gecrasht in 10 minuten");
        return;
      }
      recent.push(now);
      restartHistory.set(botId, recent);
      cancelRestart(botId);
      runner.appendLog(botId, "system", "Automatisch herstarten over 3 seconden...");
      pendingRestarts.set(botId, setTimeout(() => {
        pendingRestarts.delete(botId);
        const fresh = database.prepare(`SELECT ${BOT_COLUMNS}, env FROM bots WHERE id = ?`).get(botId);
        if (!fresh || closing || runner.isRunning(botId)) return;
        database.prepare("UPDATE bots SET state = 'running' WHERE id = ?").run(botId);
        runner.start({
          id: botId,
          runtime: fresh.runtime,
          directory: botDirectory(botId),
          entryFile: fresh.entryFile,
          env: { ...JSON.parse(fresh.env || "{}"), BOT_NAME: fresh.name }
        }).then(() => {
          makeActivity(database, bot.user_id, bot.name, "Bot automatisch herstart", fresh.entryFile);
        }).catch(() => {
          database.prepare("UPDATE bots SET state = 'stopped' WHERE id = ?").run(botId);
        });
      }, 3000));
    }
  });
  let closing = false;

  const botDirectory = botId => path.join(botsRoot, String(botId), "files");
  const planOf = user => PLANS[user.plan] || PLANS.free;

  function ownedBot(session, id) {
    const bot = database.prepare(`SELECT ${BOT_COLUMNS}, env FROM bots WHERE id = ? AND user_id = ?`).get(Number(id), session.user_id);
    if (!bot) throw new HttpError(404, "Bot niet gevonden.");
    return bot;
  }

  function publicBot(bot) {
    const { env, ...rest } = bot;
    return { ...rest, envKeys: Object.keys(JSON.parse(env || "{}")), hasEntry: Boolean(rest.entryFile) };
  }

  function userStorage(userId, exceptBotId) {
    let total = 0;
    for (const row of database.prepare("SELECT id FROM bots WHERE user_id = ?").all(userId)) {
      if (row.id !== exceptBotId) total += botFiles.storageUsed(botDirectory(row.id));
    }
    return total;
  }

  function usage(userId) {
    const counts = database.prepare(
      "SELECT COUNT(*) AS bots, COALESCE(SUM(state = 'running'), 0) AS running FROM bots WHERE user_id = ?"
    ).get(userId);
    return { bots: counts.bots, running: counts.running, storageBytes: userStorage(userId) };
  }

  function filePath(url) {
    return botFiles.normalizePath(url.searchParams.get("path"));
  }

  function currentSession(request) {
    const token = cookieValue(request, "nebula_session");
    if (!/^[a-f0-9]{64}$/.test(token)) return null;
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    const session = database.prepare(`
      SELECT sessions.id, sessions.csrf_token, sessions.expires_at,
             users.id AS user_id, users.email, users.plan, users.plan_expires_at
      FROM sessions JOIN users ON users.id = sessions.user_id
      WHERE sessions.token_hash = ?
    `).get(tokenHash);
    if (!session) return null;
    if (session.expires_at <= Date.now()) {
      database.prepare("DELETE FROM sessions WHERE id = ?").run(session.id);
      return null;
    }
    if (session.plan !== "free" && session.plan_expires_at > 0 && session.plan_expires_at <= Date.now()) {
      database.prepare("UPDATE users SET plan = 'free', plan_expires_at = 0 WHERE id = ?").run(session.user_id);
      makeActivity(database, session.user_id, "Account", "Abonnement verlopen", "Je bent terug op Gratis");
      session.plan = "free";
    }
    return session;
  }

  function requireSession(request) {
    const session = currentSession(request);
    if (!session) throw new HttpError(401, "Log opnieuw in om verder te gaan.");
    return session;
  }

  function requireCsrf(request, session) {
    const supplied = request.headers["x-csrf-token"];
    if (typeof supplied !== "string" || !safeEqual(supplied, session.csrf_token)) {
      throw new HttpError(403, "Sessie verlopen. Vernieuw de pagina en probeer opnieuw.");
    }
  }

  function checkRateLimit(request, key) {
    const ip = request.socket.remoteAddress || "local";
    const mapKey = `${key}:${ip}`;
    const now = Date.now();
    const record = attempts.get(mapKey);
    if (record && now - record.startedAt < LOGIN_WINDOW_MS && record.count >= MAX_LOGIN_ATTEMPTS) {
      throw new HttpError(429, "Te veel pogingen. Probeer het over 15 minuten opnieuw.");
    }
    if (!record || now - record.startedAt >= LOGIN_WINDOW_MS) {
      attempts.set(mapKey, { startedAt: now, count: 1 });
    } else {
      record.count += 1;
    }
  }

  function resetRateLimit(request, key) {
    attempts.delete(`${key}:${request.socket.remoteAddress || "local"}`);
  }

  function establishSession(userId) {
    const token = crypto.randomBytes(32).toString("hex");
    const csrfToken = crypto.randomBytes(32).toString("hex");
    database.prepare(
      "INSERT INTO sessions (token_hash, csrf_token, user_id, expires_at) VALUES (?, ?, ?, ?)"
    ).run(
      crypto.createHash("sha256").update(token).digest("hex"),
      csrfToken,
      userId,
      Date.now() + SESSION_DURATION_MS
    );
    database.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(Date.now());
    return { token, csrfToken };
  }

  async function handleApi(request, response, url) {
    const method = request.method;
    const route = url.pathname;

    if (method === "GET" && route === "/api/session") {
      const session = currentSession(request);
      sendJson(response, 200, {
        authenticated: Boolean(session),
        user: session ? { email: session.email, plan: planOf(session).id, planExpiresAt: session.plan !== "free" ? session.plan_expires_at : 0 } : null,
        csrfToken: session ? session.csrf_token : null
      });
      return;
    }

    if (method === "POST") parseOrigin(request);

    if (method === "POST" && route === "/api/register") {
      checkRateLimit(request, "register");
      const body = await readJson(request);
      const email = normalizeEmail(body.email);
      const password = validatePassword(body.password);
      const salt = crypto.randomBytes(16);
      const hash = await passwordHash(password, salt);
      let user;
      try {
        user = database.prepare(
          "INSERT INTO users (email, password_hash, password_salt, created_at) VALUES (?, ?, ?, ?)"
        ).run(email, hash, salt, new Date().toISOString());
      } catch (error) {
        if (error.errcode === 2067) {
          throw new HttpError(409, "Er bestaat al een account met dit e-mailadres.");
        }
        throw error;
      }
      resetRateLimit(request, "register");
      const session = establishSession(Number(user.lastInsertRowid));
      sendJson(response, 201, { user: { email }, csrfToken: session.csrfToken }, {
        "Set-Cookie": sessionCookie(session.token, SESSION_DURATION_MS / 1000)
      });
      return;
    }

    if (method === "POST" && route === "/api/login") {
      checkRateLimit(request, "login");
      const body = await readJson(request);
      const email = normalizeEmail(body.email);
      if (typeof body.password !== "string" || body.password.length > PASSWORD_LENGTH_MAX) {
        throw new HttpError(401, "E-mailadres of wachtwoord is onjuist.");
      }
      const user = database.prepare(
        "SELECT id, email, password_hash, password_salt FROM users WHERE email = ?"
      ).get(email);
      const salt = user ? user.password_salt : Buffer.alloc(16);
      const expectedHash = user ? user.password_hash : Buffer.alloc(64);
      const actualHash = await passwordHash(body.password, salt);
      if (!user || !crypto.timingSafeEqual(expectedHash, actualHash)) {
        throw new HttpError(401, "E-mailadres of wachtwoord is onjuist.");
      }
      resetRateLimit(request, "login");
      const session = establishSession(user.id);
      sendJson(response, 200, { user: { email }, csrfToken: session.csrfToken }, {
        "Set-Cookie": sessionCookie(session.token, SESSION_DURATION_MS / 1000)
      });
      return;
    }

    if (method === "POST" && route === "/api/logout") {
      const session = requireSession(request);
      requireCsrf(request, session);
      database.prepare("DELETE FROM sessions WHERE id = ?").run(session.id);
      sendJson(response, 200, { ok: true }, { "Set-Cookie": sessionCookie("", 0) });
      return;
    }

    if (method === "GET" && route === "/api/bots") {
      const session = requireSession(request);
      const bots = database.prepare(
        `SELECT ${BOT_COLUMNS} FROM bots WHERE user_id = ? ORDER BY id DESC`
      ).all(session.user_id);
      sendJson(response, 200, { bots });
      return;
    }

    if (method === "POST" && route === "/api/bots") {
      const session = requireSession(request);
      requireCsrf(request, session);
      const body = await readJson(request);
      if (typeof body.name !== "string") throw new HttpError(400, "Vul een naam in voor je bot.");
      const name = body.name.trim();
      if (!name || name.length > 40) throw new HttpError(400, "De botnaam moet 1 tot 40 tekens bevatten.");
      const runtimes = new Set(RUNTIMES);
      if (typeof body.runtime !== "string" || !runtimes.has(body.runtime)) {
        throw new HttpError(400, "Kies een ondersteunde programmeertaal.");
      }
      const plan = planOf(session);
      const count = database.prepare("SELECT COUNT(*) AS count FROM bots WHERE user_id = ?").get(session.user_id);
      if (count.count >= plan.maxBots) {
        throw new HttpError(409, `Je ${plan.name}-abonnement heeft maximaal ${plan.maxBots} bots. Upgrade bij Abonnement.`);
      }
      const entryFile = body.runtime === "Node.js" ? "index.js" : "main.py";
      const result = database.prepare(
        "INSERT INTO bots (user_id, name, runtime, state, created_at, entry_file) VALUES (?, ?, ?, 'stopped', ?, ?)"
      ).run(session.user_id, name, body.runtime, new Date().toISOString(), entryFile);
      const botId = Number(result.lastInsertRowid);
      fs.mkdirSync(botDirectory(botId), { recursive: true });
      const starter = body.runtime === "Node.js"
        ? "console.log(`${process.env.BOT_NAME || 'Mijn bot'} is gestart!`);\nsetInterval(() => console.log('Ik leef nog:', new Date().toLocaleTimeString()), 5000);\n"
        : "import os, time\nprint(f\"{os.environ.get('BOT_NAME', 'Mijn bot')} is gestart!\")\nwhile True:\n    time.sleep(5)\n    print('Ik leef nog:', time.strftime('%H:%M:%S'))\n";
      botFiles.writeFile(botDirectory(botId), entryFile, Buffer.from(starter), plan.storageBytes, 0);
      makeActivity(database, session.user_id, name, "Bot toegevoegd", `Startbestand ${entryFile} aangemaakt`);
      const bot = database.prepare(`SELECT ${BOT_COLUMNS} FROM bots WHERE id = ?`).get(botId);
      sendJson(response, 201, { bot });
      return;
    }

    const botMatch = route.match(/^\/api\/bots\/(\d+)(?:\/([a-z/]+))?$/);
    if (botMatch) {
      const session = requireSession(request);
      const sub = botMatch[2] || "";
      const isWrite = method === "POST";
      if (isWrite) requireCsrf(request, session);
      const bot = ownedBot(session, botMatch[1]);
      const directory = botDirectory(bot.id);

      if (method === "GET" && sub === "") {
        sendJson(response, 200, { bot: publicBot(bot), storageBytes: botFiles.storageUsed(directory), running: runner.isRunning(bot.id) });
        return;
      }
      if (method === "GET" && sub === "files") {
        sendJson(response, 200, { files: botFiles.listFiles(directory) });
        return;
      }
      if (method === "GET" && sub === "files/content") {
        sendJson(response, 200, botFiles.readFileForView(directory, filePath(url)));
        return;
      }
      if (method === "GET" && sub === "stats") {
        sendJson(response, 200, runner.getStats(bot.id));
        return;
      }
      if (method === "GET" && sub === "logs") {
        sendJson(response, 200, { logs: runner.getLogs(bot.id), running: runner.isRunning(bot.id), stats: runner.getStats(bot.id) });
        return;
      }
      if (method === "POST" && sub === "files") {
        const body = await readJson(request, UPLOAD_BODY_BYTES);
        const relative = botFiles.normalizePath(body.path);
        let buffer;
        if (typeof body.content === "string" && body.encoding === "base64") {
          if (!/^[A-Za-z0-9+/]*={0,2}$/.test(body.content)) throw new HttpError(400, "Ongeldige bestandsinhoud.");
          buffer = Buffer.from(body.content, "base64");
        } else if (typeof body.content === "string") {
          buffer = Buffer.from(body.content, "utf8");
        } else {
          throw new HttpError(400, "Ongeldige bestandsinhoud.");
        }
        const plan = planOf(session);
        botFiles.writeFile(directory, relative, buffer, plan.storageBytes, userStorage(session.user_id, bot.id));
        sendJson(response, 201, { ok: true, path: relative });
        return;
      }
      if (method === "POST" && sub === "files/delete") {
        const body = await readJson(request);
        const relative = botFiles.normalizePath(body.path);
        botFiles.deleteFile(directory, relative);
        sendJson(response, 200, { ok: true });
        return;
      }
      if (method === "POST" && sub === "settings") {
        const body = await readJson(request);
        const name = typeof body.name === "string" ? body.name.trim() : bot.name;
        if (!name || name.length > 40) throw new HttpError(400, "De botnaam moet 1 tot 40 tekens bevatten.");
        const entryFile = typeof body.entryFile === "string" ? botFiles.normalizePath(body.entryFile.trim()) : bot.entryFile;
        const existing = JSON.parse(bot.env || "{}");
        let env = existing;
        if (body.env !== undefined) {
          if (!Array.isArray(body.env) || body.env.length > 30) throw new HttpError(400, "Maximaal 30 omgevingsvariabelen.");
          env = {};
          for (const item of body.env) {
            const key = item && typeof item.key === "string" ? item.key.trim() : "";
            if (!ENV_KEY.test(key) || BLOCKED_ENV.has(key.toUpperCase())) throw new HttpError(400, `Ongeldige variabelenaam: ${key || "(leeg)"}`);
            if (item.value === null && Object.hasOwn(existing, key)) env[key] = existing[key];
            else if (typeof item.value === "string" && item.value.length <= 2000) env[key] = item.value;
            else throw new HttpError(400, `Ongeldige waarde voor ${key}.`);
          }
        }
        database.prepare("UPDATE bots SET name = ?, entry_file = ?, env = ?, auto_restart = ? WHERE id = ?")
          .run(name, entryFile, JSON.stringify(env), typeof body.autoRestart === "boolean" ? Number(body.autoRestart) : bot.autoRestart, bot.id);
        sendJson(response, 200, { bot: publicBot(ownedBot(session, bot.id)) });
        return;
      }
      if (method === "POST" && (sub === "state" || sub === "restart")) {
        const body = await readJson(request);
        const action = sub === "restart" ? "restart" : body.action;
        if (!["start", "stop", "restart"].includes(action)) throw new HttpError(400, "Kies starten of stoppen.");
        cancelRestart(bot.id);
        restartHistory.delete(bot.id);
        if (action !== "start") {
          await runner.stop(bot.id);
          database.prepare("UPDATE bots SET state = 'stopped' WHERE id = ?").run(bot.id);
          if (action === "stop") makeActivity(database, session.user_id, bot.name, "Bot gestopt", "Handmatig gestopt");
        }
        if (action !== "stop") {
          //if (!runBots) throw new HttpError(403, "Bots draaien alleen als de server op 127.0.0.1 luistert.");
          if (!bot.entryFile) throw new HttpError(400, "Stel eerst een startbestand in bij Instellingen.");
          const entryPath = botFiles.normalizePath(bot.entryFile);
          if (!botFiles.listFiles(directory).some(file => file.path === entryPath)) {
            throw new HttpError(400, `Startbestand ${entryPath} bestaat niet. Upload het bij Bestanden.`);
          }
          const plan = planOf(session);
          const running = database.prepare("SELECT COUNT(*) AS count FROM bots WHERE user_id = ? AND state = 'running' AND id != ?").get(session.user_id, bot.id);
          if (running.count >= plan.maxRunning) {
            throw new HttpError(409, `Je ${plan.name}-abonnement laat maximaal ${plan.maxRunning} draaiende bot(s) toe.`);
          }
          database.prepare("UPDATE bots SET state = 'running' WHERE id = ?").run(bot.id);
          try {
            await runner.start({
              id: bot.id,
              runtime: bot.runtime,
              directory,
              entryFile: entryPath,
              env: { ...JSON.parse(bot.env || "{}"), BOT_NAME: bot.name }
            });
          } catch (error) {
            database.prepare("UPDATE bots SET state = 'stopped' WHERE id = ?").run(bot.id);
            throw new HttpError(500, error.message);
          }
          makeActivity(database, session.user_id, bot.name, "Bot gestart", `${bot.runtime}: ${entryPath}`);
        }
        const fresh = database.prepare(`SELECT ${BOT_COLUMNS} FROM bots WHERE id = ?`).get(bot.id);
        sendJson(response, 200, { bot: fresh });
        return;
      }
      if (method === "POST" && sub === "zip") {
        const body = await readJson(request, ZIP_BODY_BYTES);
        if (typeof body.content !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(body.content)) throw new HttpError(400, "Ongeldig zip-bestand.");
        let entries;
        try {
          entries = readZip(Buffer.from(body.content, "base64"), botFiles.MAX_FILE_BYTES);
        } catch (error) {
          if (error instanceof ZipError) throw new HttpError(400, error.message);
          throw error;
        }
        const ignored = new Set(["node_modules", ".git", ".pylibs", "__pycache__", "__MACOSX"]);
        entries = entries.filter(entry => !entry.name.split("/").some(part => ignored.has(part)));
        const roots = new Set(entries.map(entry => entry.name.split("/")[0]));
        const strip = roots.size === 1 && entries.every(entry => entry.name.includes("/"))
          && entries.some(entry => ["package.json", "requirements.txt", "index.js", "main.py", "bot.py"].includes(entry.name.slice(entry.name.indexOf("/") + 1)));
        const plan = planOf(session);
        const others = userStorage(session.user_id, bot.id);
        let written = 0;
        const skipped = [];
        for (const entry of entries) {
          const name = strip ? entry.name.slice(entry.name.indexOf("/") + 1) : entry.name;
          let relative;
          try {
            relative = botFiles.normalizePath(name);
          } catch {
            skipped.push(name);
            continue;
          }
          const data = entry.read();
          if (!data) { skipped.push(name); continue; }
          botFiles.writeFile(directory, relative, data, plan.storageBytes, others);
          written += 1;
        }
        makeActivity(database, session.user_id, bot.name, "Zip uitgepakt", `${written} bestand(en)`);
        sendJson(response, 201, { written, skipped: skipped.slice(0, 20), skippedCount: skipped.length });
        return;
      }
      if (method === "POST" && sub === "install") {
        //if (!runBots) throw new HttpError(403, "Installeren werkt alleen als de server op 127.0.0.1 luistert.");
        const manifest = bot.runtime === "Node.js" ? "package.json" : "requirements.txt";
        const hasManifest = botFiles.listFiles(directory).some(file => file.path === manifest);
        try {
          await runner.install({ id: bot.id, runtime: bot.runtime, directory, hasManifest });
        } catch (error) {
          throw new HttpError(400, error.message);
        }
        makeActivity(database, session.user_id, bot.name, "Pakketten geïnstalleerd", manifest);
        sendJson(response, 200, { ok: true });
        return;
      }
      if (method === "POST" && sub === "delete") {
        cancelRestart(bot.id);
        await runner.stop(bot.id);
        database.prepare("DELETE FROM bots WHERE id = ?").run(bot.id);
        fs.rmSync(path.join(botsRoot, String(bot.id)), { recursive: true, force: true });
        makeActivity(database, session.user_id, bot.name, "Bot verwijderd", "Bestanden zijn gewist");
        sendJson(response, 200, { ok: true });
        return;
      }
      throw new HttpError(404, "Pagina niet gevonden.");
    }

    if (method === "GET" && route === "/api/account") {
      const session = requireSession(request);
      sendJson(response, 200, {
        email: session.email,
        plan: planOf(session).id,
        planExpiresAt: session.plan !== "free" ? session.plan_expires_at : 0,
        coins: coins.coinState(database, session.user_id).coins,
        plans: Object.values(PLANS),
        usage: usage(session.user_id)
      });
      return;
    }

    function assertPlanFits(session, target) {
      const current = usage(session.user_id);
      if (current.bots > target.maxBots) throw new HttpError(409, `Verwijder eerst bots: ${target.name} staat maximaal ${target.maxBots} bots toe.`);
      if (current.running > target.maxRunning) throw new HttpError(409, `Stop eerst bots: ${target.name} staat maximaal ${target.maxRunning} draaiende bot(s) toe.`);
      if (current.storageBytes > target.storageBytes) throw new HttpError(409, "Je gebruikt meer opslag dan dit abonnement toestaat.");
    }

    if (method === "POST" && route === "/api/plan") {
      const session = requireSession(request);
      requireCsrf(request, session);
      const body = await readJson(request);
      const target = typeof body.plan === "string" && Object.hasOwn(PLANS, body.plan) ? PLANS[body.plan] : null;
      if (!target) throw new HttpError(400, "Onbekend abonnement.");
      assertPlanFits(session, target);
      database.prepare("UPDATE users SET plan = ?, plan_expires_at = 0 WHERE id = ?").run(target.id, session.user_id);
      makeActivity(database, session.user_id, "Account", "Abonnement gewijzigd", `Nu ${target.name} (demo, geen betaling)`);
      sendJson(response, 200, { plan: target.id });
      return;
    }

    if (method === "GET" && route === "/api/coins") {
      const session = requireSession(request);
      sendJson(response, 200, coins.coinState(database, session.user_id));
      return;
    }

    if (method === "POST" && route === "/api/coins/answer") {
      const session = requireSession(request);
      requireCsrf(request, session);
      const body = await readJson(request);
      const result = coins.submitAnswer(database, session.user_id, body.answer);
      if (result.error) throw new HttpError(result.status, result.error);
      if (result.completed) makeActivity(database, session.user_id, "Account", "Coins verdiend", `+${result.reward} coins voor 10 opgeloste puzzels`);
      sendJson(response, 200, { ...result, state: coins.coinState(database, session.user_id) });
      return;
    }

    if (method === "POST" && route === "/api/coins/buy") {
      const session = requireSession(request);
      requireCsrf(request, session);
      const body = await readJson(request);
      const price = typeof body.plan === "string" && Object.hasOwn(coins.COIN_PRICES, body.plan) ? coins.COIN_PRICES[body.plan] : 0;
      if (!price) throw new HttpError(400, "Dit abonnement kun je niet met coins kopen.");
      const target = PLANS[body.plan];
      const rank = { free: 0, starter: 1, pro: 2 };
      const now = Date.now();
      const activeExpiry = session.plan !== "free" ? session.plan_expires_at : 0;
      if (rank[session.plan] > rank[target.id]) throw new HttpError(409, `Je hebt al een hoger abonnement (${planOf(session).name}).`);
      if (session.plan === target.id && activeExpiry === 0 && session.plan !== "free") throw new HttpError(409, `Je hebt ${target.name} al zonder einddatum.`);
      assertPlanFits(session, target);
      const base = session.plan === target.id ? Math.max(now, activeExpiry) : now;
      const expires = base + coins.PLAN_DAYS * 24 * 60 * 60 * 1000;
      const paid = database.prepare("UPDATE users SET coins = coins - ? WHERE id = ? AND coins >= ?").run(price, session.user_id, price);
      if (paid.changes !== 1) throw new HttpError(402, `Je hebt ${price} coins nodig voor ${target.name}.`);
      database.prepare("UPDATE users SET plan = ?, plan_expires_at = ? WHERE id = ?").run(target.id, expires, session.user_id);
      makeActivity(database, session.user_id, "Account", "Abonnement gekocht met coins", `${target.name} voor ${coins.PLAN_DAYS} dagen (-${price} coins)`);
      sendJson(response, 200, { plan: target.id, expiresAt: expires, state: coins.coinState(database, session.user_id) });
      return;
    }

    if (method === "POST" && route === "/api/account/password") {
      const session = requireSession(request);
      requireCsrf(request, session);
      checkRateLimit(request, "password");
      const body = await readJson(request);
      const newPassword = validatePassword(body.newPassword);
      if (typeof body.currentPassword !== "string" || body.currentPassword.length > PASSWORD_LENGTH_MAX) {
        throw new HttpError(401, "Huidig wachtwoord is onjuist.");
      }
      const user = database.prepare("SELECT password_hash, password_salt FROM users WHERE id = ?").get(session.user_id);
      const actual = await passwordHash(body.currentPassword, user.password_salt);
      if (!crypto.timingSafeEqual(user.password_hash, actual)) throw new HttpError(401, "Huidig wachtwoord is onjuist.");
      const salt = crypto.randomBytes(16);
      const hash = await passwordHash(newPassword, salt);
      database.prepare("UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?").run(hash, salt, session.user_id);
      database.prepare("DELETE FROM sessions WHERE user_id = ? AND id != ?").run(session.user_id, session.id);
      resetRateLimit(request, "password");
      makeActivity(database, session.user_id, "Account", "Wachtwoord gewijzigd", "Andere sessies zijn uitgelogd");
      sendJson(response, 200, { ok: true });
      return;
    }

    if (method === "GET" && route === "/api/activity") {
      const session = requireSession(request);
      const limit = Math.min(Math.max(Number.parseInt(url.searchParams.get("limit") || "8", 10) || 8, 1), 50);
      const activity = database.prepare(`
        SELECT id, bot_name AS botName, message, detail, created_at AS createdAt
        FROM activity WHERE user_id = ? ORDER BY id DESC LIMIT ?
      `).all(session.user_id, limit);
      sendJson(response, 200, { activity });
      return;
    }

    throw new HttpError(404, "Pagina niet gevonden.");
  }


  function serveStatic(response, pathname) {
    const fileByRoute = new Map([
      ["/", ["dashboard.html", "text/html; charset=utf-8"]],
      ["/index.html", ["dashboard.html", "text/html; charset=utf-8"]],
      ["/login.html", ["login.html", "text/html; charset=utf-8"]],
      ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
      ["/styles.css", ["styles.css", "text/css; charset=utf-8"]]
    ]);
    const target = fileByRoute.get(pathname);
    if (!target) {
      sendJson(response, 404, { error: "Pagina niet gevonden." });
      return;
    }
    const [fileName, contentType] = target;
    const filePath = path.join(APP_ROOT, fileName);
    fs.readFile(filePath, (error, content) => {
      if (error) {
        console.error(`Static file error (${fileName}):`, error.message);
        response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
        response.end("De pagina kon niet worden geladen.");
        return;
      }
      response.writeHead(200, {
        "Cache-Control": "no-cache",
        "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
        "Content-Type": contentType,
        "Referrer-Policy": "strict-origin-when-cross-origin",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY"
      });
      response.end(content);
    });
  }

  const server = http.createServer((request, response) => {
    const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
    Promise.resolve()
      .then(() => url.pathname.startsWith("/api/")
        ? handleApi(request, response, url)
        : serveStatic(response, url.pathname))
      .catch(error => {
        if (response.headersSent || response.destroyed) return;
        if (error instanceof HttpError || error instanceof botFiles.FileError) {
          sendJson(response, error.status, { error: error.message });
          return;
        }
        console.error("Request error:", error);
        sendJson(response, 500, { error: "Er ging iets mis. Probeer het opnieuw." });
      });
  });

  server.on("close", () => {
    closing = true;
    for (const botId of [...pendingRestarts.keys()]) cancelRestart(botId);
    runner.stopAllSync();
    database.close();
  });
  return server;
}

// Zorg ervoor dat je eventuele andere imports (zoals createAppServer) bovenaan laat staan!
// Bijvoorbeeld: const { createAppServer } = require('./path/to/server');

// Laat je imports (zoals createAppServer) hier netjes bovenaan staan!
// Bijvoorbeeld: const { createAppServer } = require('./path/to/server');

if (require.main === module) {
  const port = Number.parseInt(process.env.PORT || "3000", 10);
  
  // Render vereist ALTIJD 0.0.0.0 om poorten te scannen. We dwingen dit hier af voor de server.
  const host = process.env.RENDER ? "0.0.0.0" : (process.env.HOST || "127.0.0.1");
  const loopback = ["127.0.0.1", "::1", "localhost"].includes(host);
  
  const server = createAppServer({ databasePath: process.env.DATABASE_PATH, runBots: loopback });

  // CONTROLE: Als de server stiekem al luistert (omdat createAppServer al .listen() aanroept),
  // dan gaan we hem niet nóg een keer proberen te starten om EADDRINUSE te voorkomen.
  if (server && typeof server.listening === 'boolean' && server.listening) {
    console.log(`Nebula draait al via interne configuratie op poort ${port}`);
  } else if (server && typeof server.listen === 'function') {
    server.listen(port, host, () => {
      console.log(`Nebula handmatig gestart op http://${host}:${port}`);
      console.log(loopback
        ? "Let op: bots draaien echt op deze pc, zonder sandbox, met jouw gebruikersrechten."
        : "Bots starten is uitgeschakeld omdat de server niet op localhost luistert.");
    });
  }

  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => {
      if (server && typeof server.close === 'function') {
        server.close(() => process.exit(0));
      } else {
        process.exit(0);
      }
    });
  }
}


//app.get('/', (req, res) => {
//  res.send('Hello World!')
//})

//app.listen(port, () => {
//  console.log(`Example app listening on port ${port}`)
//})


module.exports = { createAppServer };
