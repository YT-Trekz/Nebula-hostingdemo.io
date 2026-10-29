"use strict";

const zlib = require("node:zlib");

const MAX_ENTRIES = 500;

class ZipError extends Error {}

function readZip(buffer, maxFileBytes) {
  let end = -1;
  for (let index = buffer.length - 22; index >= Math.max(0, buffer.length - 22 - 65535); index -= 1) {
    if (buffer.readUInt32LE(index) === 0x06054b50) { end = index; break; }
  }
  if (end < 0) throw new ZipError("Dit is geen geldig zip-bestand.");
  const count = buffer.readUInt16LE(end + 10);
  let offset = buffer.readUInt32LE(end + 16);
  if (count === 0xffff || offset === 0xffffffff) throw new ZipError("Zip64-bestanden worden niet ondersteund.");
  if (count > MAX_ENTRIES) throw new ZipError(`Het zip-bestand bevat meer dan ${MAX_ENTRIES} items.`);

  const entries = [];
  for (let index = 0; index < count; index += 1) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== 0x02014b50) throw new ZipError("Beschadigd zip-bestand.");
    const flags = buffer.readUInt16LE(offset + 8);
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const size = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString("utf8", offset + 46, offset + 46 + nameLength);
    offset += 46 + nameLength + extraLength + commentLength;
    if (name.endsWith("/")) continue;
    entries.push({ name, flags, method, compressedSize, size, localOffset });
  }

  return entries.map(entry => ({
    name: entry.name,
    read() {
      if (entry.flags & 1) throw new ZipError("Zip-bestanden met een wachtwoord worden niet ondersteund.");
      if (entry.size > maxFileBytes) return null;
      const header = entry.localOffset;
      if (header + 30 > buffer.length || buffer.readUInt32LE(header) !== 0x04034b50) throw new ZipError("Beschadigd zip-bestand.");
      const start = header + 30 + buffer.readUInt16LE(header + 26) + buffer.readUInt16LE(header + 28);
      const data = buffer.subarray(start, start + entry.compressedSize);
      if (entry.method === 0) return data;
      if (entry.method === 8) {
        try {
          return zlib.inflateRawSync(data, { maxOutputLength: maxFileBytes });
        } catch {
          return null;
        }
      }
      throw new ZipError("Dit zip-bestand gebruikt een niet-ondersteunde compressie.");
    }
  }));
}

module.exports = { readZip, ZipError };
