"use strict";

const crypto = require("node:crypto");

const PUZZLES_PER_ROUND = 10;
const COINS_PER_ROUND = 10;
const COOLDOWN_MS = 24 * 60 * 60 * 1000;
const MIN_SOLVE_MS = Number(process.env.NEBULA_MIN_SOLVE_MS ?? 2000);
const PLAN_DAYS = 30;
const COIN_PRICES = { starter: 300, pro: 600 };

const randomInt = (min, max) => crypto.randomInt(min, max + 1);

function shuffle(items) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const other = randomInt(0, index);
    [copy[index], copy[other]] = [copy[other], copy[index]];
  }
  return copy;
}

const ODD_PAIRS = [["🍎", "🍏"], ["🐶", "🐱"], ["🌙", "☀️"], ["🔴", "🟠"], ["🚗", "🚕"], ["😀", "😐"], ["⭐", "🌟"], ["🐟", "🐠"]];
const BOT_DECOYS = ["👾", "🎃", "🐱", "🚀", "🍕", "⭐", "🎈", "🐸"];

// The answer never leaves the server: "one:<i>", "set:<i,j,...>" (sorted) or "order:<i,j,...>".
function createPuzzle() {
  const kind = randomInt(0, 3);
  if (kind === 0) {
    const [normal, odd] = shuffle(ODD_PAIRS[randomInt(0, ODD_PAIRS.length - 1)]);
    const position = randomInt(0, 8);
    const tiles = Array.from({ length: 9 }, (_, index) => (index === position ? odd : normal));
    return { mode: "one", prompt: "Klik op het plaatje dat anders is", tiles, answer: `one:${position}` };
  }
  if (kind === 1) {
    const bots = randomInt(3, 5);
    const tiles = shuffle([...Array(bots).fill("🤖"), ...Array.from({ length: 12 - bots }, () => BOT_DECOYS[randomInt(0, BOT_DECOYS.length - 1)])]);
    const hits = tiles.flatMap((tile, index) => (tile === "🤖" ? [index] : []));
    return { mode: "set", prompt: "Selecteer alle robots 🤖 en klik op Controleer", tiles, answer: `set:${hits.join(",")}` };
  }
  if (kind === 2) {
    const numbers = new Set();
    while (numbers.size < 5) numbers.add(randomInt(1, 99));
    const tiles = shuffle([...numbers]).map(String);
    const order = tiles.map((tile, index) => [Number(tile), index]).sort((a, b) => a[0] - b[0]).map(pair => pair[1]);
    return { mode: "order", prompt: "Klik de getallen van klein naar groot", tiles, answer: `order:${order.join(",")}` };
  }
  const a = randomInt(3, 12), b = randomInt(3, 12), c = randomInt(2, 20);
  const correct = a * b + c;
  const options = new Set([correct]);
  while (options.size < 4) options.add(correct + randomInt(-9, 9) || correct + 10);
  const tiles = shuffle([...options]).map(String);
  return { mode: "one", prompt: `${a} × ${b} + ${c} = ?`, tiles, answer: `one:${tiles.indexOf(String(correct))}` };
}

function publicPuzzle(puzzle) {
  return JSON.stringify({ mode: puzzle.mode, prompt: puzzle.prompt, tiles: puzzle.tiles });
}

function normaliseAnswer(mode, raw, tileCount) {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > tileCount) return null;
  if (!raw.every(value => Number.isInteger(value) && value >= 0 && value < tileCount)) return null;
  if (new Set(raw).size !== raw.length) return null;
  if (mode === "one") return raw.length === 1 ? `one:${raw[0]}` : null;
  if (mode === "set") return `set:${[...raw].sort((a, b) => a - b).join(",")}`;
  return `order:${raw.join(",")}`;
}

function readPublic(text) {
  try {
    const parsed = JSON.parse(text);
    return parsed && Array.isArray(parsed.tiles) ? parsed : null;
  } catch {
    return null;
  }
}

function issuePuzzle(database, userId, now) {
  const puzzle = createPuzzle();
  const text = publicPuzzle(puzzle);
  database.prepare("UPDATE users SET puzzle_answer = ?, puzzle_question = ?, puzzle_issued_at = ? WHERE id = ?")
    .run(puzzle.answer, text, now, userId);
  return text;
}

function initialiseCoins(database) {
  const columns = new Set(database.prepare("PRAGMA table_info(users)").all().map(column => column.name));
  const add = (name, definition) => {
    if (!columns.has(name)) database.exec(`ALTER TABLE users ADD COLUMN ${name} ${definition}`);
  };
  add("coins", "INTEGER NOT NULL DEFAULT 0");
  add("puzzle_solved", "INTEGER NOT NULL DEFAULT 0");
  add("puzzle_answer", "TEXT NOT NULL DEFAULT ''");
  add("puzzle_question", "TEXT NOT NULL DEFAULT ''");
  add("puzzle_issued_at", "INTEGER NOT NULL DEFAULT 0");
  add("puzzle_cooldown_until", "INTEGER NOT NULL DEFAULT 0");
  add("plan_expires_at", "INTEGER NOT NULL DEFAULT 0");
}

function coinState(database, userId, now = Date.now()) {
  let user = database.prepare("SELECT coins, puzzle_solved, puzzle_question, puzzle_cooldown_until, plan, plan_expires_at FROM users WHERE id = ?").get(userId);
  const coolingDown = user.puzzle_cooldown_until > now;
  let puzzle = readPublic(user.puzzle_question);
  if (!coolingDown && !puzzle) puzzle = readPublic(issuePuzzle(database, userId, now));
  return {
    coins: user.coins,
    solved: coolingDown ? PUZZLES_PER_ROUND : user.puzzle_solved,
    target: PUZZLES_PER_ROUND,
    reward: COINS_PER_ROUND,
    cooldownUntil: coolingDown ? user.puzzle_cooldown_until : 0,
    puzzle: coolingDown ? null : puzzle,
    prices: COIN_PRICES,
    planDays: PLAN_DAYS,
    planExpiresAt: user.plan !== "free" ? user.plan_expires_at : 0
  };
}

// Returns { correct, completed, reward } and always rotates the puzzle.
function submitAnswer(database, userId, rawAnswer, now = Date.now()) {
  const user = database.prepare(
    "SELECT puzzle_solved, puzzle_answer, puzzle_question, puzzle_issued_at, puzzle_cooldown_until FROM users WHERE id = ?"
  ).get(userId);
  if (user.puzzle_cooldown_until > now) return { error: "Je moet nog even wachten op de volgende ronde.", status: 429 };
  const shown = readPublic(user.puzzle_question);
  if (!user.puzzle_answer || !shown) return { error: "Er is geen puzzel actief. Laad de pagina opnieuw.", status: 409 };
  if (now - user.puzzle_issued_at < MIN_SOLVE_MS) return { error: "Niet zo snel. Neem even de tijd om te denken.", status: 429 };

  const normalised = normaliseAnswer(shown.mode, rawAnswer, shown.tiles.length);
  const correct = normalised !== null && normalised === user.puzzle_answer;
  const next = createPuzzle();
  const issue = [next.answer, publicPuzzle(next), now, userId];

  if (!correct) {
    database.prepare("UPDATE users SET puzzle_answer = ?, puzzle_question = ?, puzzle_issued_at = ? WHERE id = ?").run(...issue);
    return { correct: false, completed: false, reward: 0 };
  }
  const solved = user.puzzle_solved + 1;
  if (solved >= PUZZLES_PER_ROUND) {
    database.prepare(
      `UPDATE users SET coins = coins + ?, puzzle_solved = 0, puzzle_answer = '', puzzle_question = '',
       puzzle_cooldown_until = ? WHERE id = ?`
    ).run(COINS_PER_ROUND, now + COOLDOWN_MS, userId);
    return { correct: true, completed: true, reward: COINS_PER_ROUND };
  }
  database.prepare("UPDATE users SET puzzle_solved = ?, puzzle_answer = ?, puzzle_question = ?, puzzle_issued_at = ? WHERE id = ?")
    .run(solved, ...issue);
  return { correct: true, completed: false, reward: 0 };
}

module.exports = {
  COIN_PRICES, PLAN_DAYS, PUZZLES_PER_ROUND, COOLDOWN_MS,
  createPuzzle, initialiseCoins, coinState, submitAnswer
};
