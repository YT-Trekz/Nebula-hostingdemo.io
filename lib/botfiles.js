"use strict";

const fs = require("node:fs");
const path = require("node:path");

const MAX_FILE_BYTES = 1024 * 1024;
const MAX_VIEW_BYTES = 256 * 1024;
const MAX_FILES = 300;
const MAX_DEPTH = 4;
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
const SEGMENT = /^[A-Za-z0-9_][A-Za-z0-9._ -]{0,63}$|^\.env$/;

class FileError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function normalizePath(value) {
  if (typeof value !== "string" || !value || value.length > 200) {
    throw new FileError(400, "Ongeldige bestandsnaam.");
  }
  const segments = value.replace(/\\/g, "/").split("/");
  if (segments.length > MAX_DEPTH + 1) throw new FileError(400, "Mappen zitten te diep genest.");
  for (const segment of segments) {
    if (!SEGMENT.test(segment) || RESERVED.test(segment) || /[. ]$/.test(segment)) {
      throw new FileError(400, `Ongeldige bestandsnaam: ${segment || "(leeg)"}`);
    }
  }
  return segments.join("/");
}

function resolveInside(root, relativePath) {
  const target = path.resolve(root, ...relativePath.split("/"));
  const relation = path.relative(root, target);
  if (!relation || relation.startsWith("..") || path.isAbsolute(relation)) {
    throw new FileError(400, "Ongeldig pad.");
  }
  return target;
}

function listFiles(root) {
  const files = [];
  const walk = (directory, prefix, depth) => {
    let entries;
    try {
      entries = fs.readdirSync(directory, { withFileTypes: true });
    } catch (error) {
      if (error.code === "ENOENT") return;
      throw error;
    }
    for (const entry of entries) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      const full = path.join(directory, entry.name);
      if (depth === 0 && entry.isDirectory() && (entry.name === "node_modules" || entry.name === ".pylibs")) continue;
      if (entry.isDirectory() && depth < MAX_DEPTH) {
        walk(full, relative, depth + 1);
      } else if (entry.isFile()) {
        const stat = fs.statSync(full);
        files.push({ path: relative, size: stat.size, modifiedAt: stat.mtime.toISOString() });
      }
    }
  };
  walk(root, "", 0);
  return files.sort((a, b) => a.path.localeCompare(b.path, "nl"));
}

function storageUsed(root) {
  return listFiles(root).reduce((total, file) => total + file.size, 0);
}

function writeFile(root, relativePath, buffer, storageLimit, otherUsage) {
  if (buffer.length > MAX_FILE_BYTES) throw new FileError(413, "Een bestand mag maximaal 1 MB zijn.");
  const target = resolveInside(root, relativePath);
  const existing = listFiles(root);
  const previous = existing.find(file => file.path === relativePath);
  if (!previous && existing.length >= MAX_FILES) {
    throw new FileError(409, `Een bot kan maximaal ${MAX_FILES} bestanden bevatten.`);
  }
  const used = existing.reduce((total, file) => total + file.size, 0) - (previous ? previous.size : 0);
  if (used + otherUsage + buffer.length > storageLimit) {
    throw new FileError(409, "Onvoldoende opslagruimte in je abonnement.");
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, buffer);
}

function readFileForView(root, relativePath) {
  const target = resolveInside(root, relativePath);
  let stat;
  try {
    stat = fs.statSync(target);
  } catch {
    throw new FileError(404, "Bestand niet gevonden.");
  }
  if (!stat.isFile()) throw new FileError(404, "Bestand niet gevonden.");
  if (stat.size > MAX_VIEW_BYTES) return { path: relativePath, size: stat.size, viewable: false, reason: "Bestand is te groot om te bekijken." };
  const buffer = fs.readFileSync(target);
  if (buffer.includes(0)) return { path: relativePath, size: stat.size, viewable: false, reason: "Binair bestand kan niet worden getoond." };
  return { path: relativePath, size: stat.size, viewable: true, content: buffer.toString("utf8") };
}

function deleteFile(root, relativePath) {
  const target = resolveInside(root, relativePath);
  try {
    fs.unlinkSync(target);
  } catch (error) {
    if (error.code === "ENOENT") throw new FileError(404, "Bestand niet gevonden.");
    throw error;
  }
  let directory = path.dirname(target);
  while (directory !== root) {
    try {
      fs.rmdirSync(directory);
    } catch {
      break;
    }
    directory = path.dirname(directory);
  }
}

module.exports = { FileError, normalizePath, listFiles, storageUsed, writeFile, readFileForView, deleteFile, MAX_FILE_BYTES, MAX_FILES };
