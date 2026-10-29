"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, before, test } = require("node:test");
process.env.NEBULA_MIN_SOLVE_MS = "0";
const { createAppServer } = require("../server");
const { DatabaseSync } = require("node:sqlite");

let server;
let dataDirectory;
let baseUrl;

before(async () => {
  dataDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "nebula-test-"));
  server = createAppServer({ databasePath: path.join(dataDirectory, "test.sqlite"), runBots: true });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  if (dataDirectory) fs.rmSync(dataDirectory, { recursive: true, force: true });
});

async function request(route, { method = "GET", cookie, csrf, body } = {}) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  if (csrf) headers["X-CSRF-Token"] = csrf;
  if (body) headers["Content-Type"] = "application/json";
  const response = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  });
  const payload = await response.json();
  const setCookie = response.headers.get("set-cookie");
  return { response, payload, cookie: setCookie ? setCookie.split(";")[0] : cookie };
}

const password = "correct horse battery";

async function register(email) {
  const result = await request("/api/register", { method: "POST", body: { email, password } });
  assert.equal(result.response.status, 201);
  const call = (route, options = {}) => request(route, { ...options, cookie: result.cookie, csrf: result.payload.csrfToken });
  return { ...result, call };
}

async function waitFor(check, timeout = 8000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const value = await check();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw new Error("Timed out");
}

test("accounts, sessions, isolation and plan limits", async () => {
  const email = "jamie@example.nl";
  const user = await register(email);
  assert.match(user.response.headers.get("set-cookie"), /HttpOnly/);

  const noCsrf = await request("/api/bots", {
    method: "POST", cookie: user.cookie, body: { name: "No CSRF", runtime: "Python 3" }
  });
  assert.equal(noCsrf.response.status, 403);

  const created = await user.call("/api/bots", { method: "POST", body: { name: "Bot 1", runtime: "Python 3" } });
  assert.equal(created.response.status, 201);
  assert.equal(created.payload.bot.entryFile, "main.py");

  const fourth = await user.call("/api/bots", { method: "POST", body: { name: "Bot 2", runtime: "Node.js" } });
  assert.equal(fourth.response.status, 409);

  assert.equal((await user.call("/api/plan", { method: "POST", body: { plan: "starter" } })).response.status, 200);
  for (let index = 2; index <= 5; index += 1) {
    const extra = await user.call("/api/bots", { method: "POST", body: { name: `Bot ${index}`, runtime: "Node.js" } });
    assert.equal(extra.response.status, 201);
  }
  const sixth = await user.call("/api/bots", { method: "POST", body: { name: "Bot 6", runtime: "Node.js" } });
  assert.equal(sixth.response.status, 409);
  const downgrade = await user.call("/api/plan", { method: "POST", body: { plan: "free" } });
  assert.equal(downgrade.response.status, 409);
  assert.equal((await user.call("/api/plan", { method: "POST", body: { plan: "gold" } })).response.status, 400);

  const other = await register("alex@example.nl");
  assert.deepEqual((await other.call("/api/bots")).payload.bots, []);
  const hidden = await other.call(`/api/bots/${created.payload.bot.id}/files`);
  assert.equal(hidden.response.status, 404);

  const wrong = await user.call("/api/account/password", {
    method: "POST", body: { currentPassword: "not the password", newPassword: "another long password" }
  });
  assert.equal(wrong.response.status, 401);
  const changed = await user.call("/api/account/password", {
    method: "POST", body: { currentPassword: password, newPassword: "another long password" }
  });
  assert.equal(changed.response.status, 200);
  const login = await request("/api/login", { method: "POST", body: { email, password: "another long password" } });
  assert.equal(login.response.status, 200);
  assert.equal((await request("/api/bots", { cookie: login.cookie })).payload.bots.length, 5);
  assert.equal((await user.call("/api/logout", { method: "POST", body: {} })).response.status, 200);
  assert.equal((await request("/api/bots", { cookie: user.cookie })).response.status, 401);
});

test("zip upload and automatic restart", async () => {
  const user = await register("zip@example.nl");
  const bot = (await user.call("/api/bots", { method: "POST", body: { name: "Zippy", runtime: "Node.js" } })).payload.bot;
  const base = `/api/bots/${bot.id}`;

  const crc32 = data => {
    let crc = -1;
    for (const byte of data) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
    return (crc ^ -1) >>> 0;
  };
  const files = { "proj/package.json": "{}", "proj/index.js": "console.log('boom'); process.exit(1);", "proj/node_modules/x/y.js": "1", "proj/../evil.js": "2" };
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const nameBuffer = Buffer.from(name);
    const data = Buffer.from(text);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuffer.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt32LE(crc32(data), 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuffer.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuffer, data);
    centrals.push(central, nameBuffer);
    offset += 30 + nameBuffer.length + data.length;
  }
  const centralBuffer = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(centralBuffer.length, 12);
  end.writeUInt32LE(offset, 16);
  const zip = Buffer.concat([...locals, centralBuffer, end]);

  const result = await user.call(`${base}/zip`, { method: "POST", body: { content: zip.toString("base64") } });
  assert.equal(result.response.status, 201);
  assert.equal(result.payload.written, 2);
  assert.deepEqual((await user.call(`${base}/files`)).payload.files.map(file => file.path).sort(), ["index.js", "package.json"]);
  assert.equal((await user.call(`${base}/zip`, { method: "POST", body: { content: "AAAA" } })).response.status, 400);

  await user.call(`${base}/settings`, { method: "POST", body: { autoRestart: true } });
  assert.equal((await user.call(`${base}/state`, { method: "POST", body: { action: "start" } })).response.status, 200);
  await waitFor(async () => (await user.call(`${base}/logs`)).payload.logs.some(line => line.text.includes("Automatisch herstarten")));
  await user.call(`${base}/state`, { method: "POST", body: { action: "stop" } });
});

function solve(database, email) {
  const [mode, list] = database.prepare("SELECT puzzle_answer FROM users WHERE email = ?").get(email).puzzle_answer.split(":");
  return { mode, answer: list.split(",").map(Number) };
}

test("puzzles earn coins, cooldown and coin purchases", async () => {
  const user = await register("coins@example.nl");
  const reader = new DatabaseSync(path.join(dataDirectory, "test.sqlite"));
  let state = (await user.call("/api/coins")).payload;
  assert.equal(state.coins, 0);
  assert.equal(state.solved, 0);
  assert.ok(["one", "set", "order"].includes(state.puzzle.mode));
  assert.ok(state.puzzle.tiles.length >= 5);
  assert.equal(state.puzzle.answer, undefined);

  const wrong = await user.call("/api/coins/answer", { method: "POST", body: { answer: "abc" } });
  assert.equal(wrong.payload.correct, false);
  assert.equal(wrong.payload.state.solved, 0);
  const outOfRange = await user.call("/api/coins/answer", { method: "POST", body: { answer: [99] } });
  assert.equal(outOfRange.payload.correct, false);

  for (let index = 1, checkedReversed = false; index <= 10; index += 1) {
    const { mode, answer } = solve(reader, "coins@example.nl");
    const body = { answer: mode === "set" ? [...answer].reverse() : answer };
    if (!checkedReversed && mode === "order") {
      checkedReversed = true;
      const reversed = await user.call("/api/coins/answer", { method: "POST", body: { answer: [...answer].reverse() } });
      assert.equal(reversed.payload.correct, false);
      index -= 1;
      continue;
    }
    const result = await user.call("/api/coins/answer", { method: "POST", body });
    assert.equal(result.payload.correct, true);
    assert.equal(result.payload.completed, index === 10);
  }
  state = (await user.call("/api/coins")).payload;
  assert.equal(state.coins, 10);
  assert.equal(state.puzzle, null);
  assert.ok(state.cooldownUntil > Date.now() + 23 * 3600 * 1000);
  assert.equal((await user.call("/api/coins/answer", { method: "POST", body: { answer: [0] } })).response.status, 429);
  reader.close();

  assert.equal((await user.call("/api/coins/buy", { method: "POST", body: { plan: "starter" } })).response.status, 402);
  assert.equal((await user.call("/api/coins/buy", { method: "POST", body: { plan: "free" } })).response.status, 400);

  const database = new DatabaseSync(path.join(dataDirectory, "test.sqlite"));
  database.prepare("UPDATE users SET coins = 1500 WHERE email = ?").run("coins@example.nl");
  const bought = await user.call("/api/coins/buy", { method: "POST", body: { plan: "starter" } });
  assert.equal(bought.response.status, 200);
  assert.equal(bought.payload.state.coins, 1200);
  const first = bought.payload.expiresAt;
  const extended = await user.call("/api/coins/buy", { method: "POST", body: { plan: "starter" } });
  assert.ok(extended.payload.expiresAt > first + 29 * 24 * 3600 * 1000);
  assert.equal((await user.call("/api/account")).payload.plan, "starter");

  assert.equal((await user.call("/api/coins/buy", { method: "POST", body: { plan: "pro" } })).response.status, 200);
  assert.equal((await user.call("/api/coins/buy", { method: "POST", body: { plan: "starter" } })).response.status, 409);

  database.prepare("UPDATE users SET plan_expires_at = ? WHERE email = ?").run(Date.now() - 1000, "coins@example.nl");
  database.close();
  assert.equal((await user.call("/api/account")).payload.plan, "free");
});

test("files, settings and running a real bot", async () => {
  const user = await register("runner@example.nl");
  const bot = (await user.call("/api/bots", { method: "POST", body: { name: "Runner", runtime: "Node.js" } })).payload.bot;
  const base = `/api/bots/${bot.id}`;

  const script = "console.log('hallo ' + process.env.GREETING);\nsetInterval(() => {}, 1000);\n";
  const upload = await user.call(`${base}/files`, {
    method: "POST",
    body: { path: "index.js", encoding: "base64", content: Buffer.from(script).toString("base64") }
  });
  assert.equal(upload.response.status, 201);
  await user.call(`${base}/files`, { method: "POST", body: { path: "lib/data.bin", encoding: "base64", content: Buffer.from([0, 1, 2]).toString("base64") } });

  for (const bad of ["../evil.js", "..\\evil.js", "C:/evil.js", "/etc/passwd", "a/../../b", "con.txt", "x."]) {
    const result = await user.call(`${base}/files`, { method: "POST", body: { path: bad, content: "x" } });
    assert.equal(result.response.status, 400, bad);
  }
  assert.equal((await user.call(`${base}/files/content?path=..%2Fserver.js`)).response.status, 400);

  const files = (await user.call(`${base}/files`)).payload.files.map(file => file.path);
  assert.deepEqual(files, ["index.js", "lib/data.bin"]);
  const viewed = (await user.call(`${base}/files/content?path=index.js`)).payload;
  assert.equal(viewed.content, script);
  assert.equal((await user.call(`${base}/files/content?path=lib/data.bin`)).payload.viewable, false);

  const settings = await user.call(`${base}/settings`, {
    method: "POST", body: { name: "Runner 2", entryFile: "index.js", env: [{ key: "GREETING", value: "wereld" }] }
  });
  assert.equal(settings.response.status, 200);
  assert.deepEqual(settings.payload.bot.envKeys, ["GREETING"]);
  const blocked = await user.call(`${base}/settings`, { method: "POST", body: { env: [{ key: "PATH", value: "x" }] } });
  assert.equal(blocked.response.status, 400);

  const started = await user.call(`${base}/state`, { method: "POST", body: { action: "start" } });
  assert.equal(started.response.status, 200);
  assert.equal(started.payload.bot.state, "running");
  await waitFor(async () => (await user.call(`${base}/logs`)).payload.logs.some(line => line.text === "hallo wereld"));
  const stats = await waitFor(async () => {
    const result = (await user.call(`${base}/stats`)).payload;
    return result.running && result.memoryBytes > 0 ? result : null;
  }, 20000);
  assert.ok(stats.uptimeMs >= 0);
  assert.ok(stats.cpuPercent >= 0 && stats.cpuPercent <= 100);

  const stopped = await user.call(`${base}/state`, { method: "POST", body: { action: "stop" } });
  assert.equal(stopped.payload.bot.state, "stopped");
  assert.equal((await user.call(`${base}/logs`)).payload.running, false);

  assert.equal((await user.call(`${base}/files/delete`, { method: "POST", body: { path: "index.js" } })).response.status, 200);
  const missing = await user.call(`${base}/state`, { method: "POST", body: { action: "start" } });
  assert.equal(missing.response.status, 400);

  const noManifest = await user.call(`${base}/install`, { method: "POST", body: {} });
  assert.equal(noManifest.response.status, 400);
  await user.call(`${base}/files`, { method: "POST", body: { path: "package.json", content: "{\"name\":\"x\",\"version\":\"1.0.0\"}" } });
  assert.equal((await user.call(`${base}/install`, { method: "POST", body: {} })).response.status, 200);

  assert.equal((await user.call(`${base}/delete`, { method: "POST", body: {} })).response.status, 200);
  assert.equal((await user.call(base)).response.status, 404);
});
