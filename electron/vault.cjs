// Local "vault" storage for the desktop app.
//
// Every key the dashboard saves becomes one readable JSON file inside a normal
// folder on disk (default: ~/Crupids Dashboard), the same idea as an Obsidian
// vault. Keys with a "prefix:rest" shape get their own sub-folder, e.g.
//   goals:2026-12-01       -> goals/2026-12-01.json
//   reflection:2026-12-01  -> reflection/2026-12-01.json
//   habits_v1              -> habits_v1.json

const fs = require('node:fs');
const path = require('node:path');

const EXT = '.json';

function encodePart(part) {
  // Keep names readable; only escape characters that are unsafe in file names.
  return part.replace(/[%/\\:*?"<>|\x00-\x1f]/g, (c) =>
    '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'),
  ).replace(/^\./, '%2E');
}

function decodePart(part) {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

function keyToRelPath(key) {
  const idx = key.indexOf(':');
  if (idx > 0) {
    return path.join(encodePart(key.slice(0, idx)), encodePart(key.slice(idx + 1)) + EXT);
  }
  return encodePart(key) + EXT;
}

function isDataFile(name) {
  return name.endsWith(EXT) && !name.startsWith('.');
}

class Vault {
  constructor(dir) {
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true });
  }

  fileFor(key) {
    return path.join(this.dir, keyToRelPath(String(key)));
  }

  /** Returns { key: jsonString } for everything in the folder. */
  loadAll() {
    const out = {};
    const readInto = (file, key) => {
      try {
        const raw = fs.readFileSync(file, 'utf8');
        // Re-serialise compactly; the dashboard stores JSON strings.
        out[key] = JSON.stringify(JSON.parse(raw));
      } catch (err) {
        console.warn('[vault] skipped unreadable file', file, err.message);
      }
    };
    let entries = [];
    try {
      entries = fs.readdirSync(this.dir, { withFileTypes: true });
    } catch {
      return out;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(this.dir, entry.name);
      if (entry.isFile() && isDataFile(entry.name)) {
        readInto(full, decodePart(entry.name.slice(0, -EXT.length)));
      } else if (entry.isDirectory()) {
        const prefix = decodePart(entry.name);
        for (const sub of fs.readdirSync(full, { withFileTypes: true })) {
          if (sub.isFile() && isDataFile(sub.name)) {
            readInto(path.join(full, sub.name), `${prefix}:${decodePart(sub.name.slice(0, -EXT.length))}`);
          }
        }
      }
    }
    return out;
  }

  /** value is the JSON string the dashboard would have put in localStorage. */
  set(key, value) {
    const file = this.fileFor(key);
    let pretty = value;
    try {
      pretty = JSON.stringify(JSON.parse(value), null, 2);
    } catch {
      pretty = JSON.stringify(value);
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.tmp`);
    fs.writeFileSync(tmp, pretty + '\n', 'utf8');
    fs.renameSync(tmp, file);
  }

  remove(key) {
    const file = this.fileFor(key);
    fs.rmSync(file, { force: true });
    const dir = path.dirname(file);
    if (dir !== this.dir) {
      try {
        if (fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
      } catch {
        /* ignore */
      }
    }
  }

  isEmpty() {
    return Object.keys(this.loadAll()).length === 0;
  }

  copyTo(otherDir) {
    const other = new Vault(otherDir);
    for (const [k, v] of Object.entries(this.loadAll())) other.set(k, v);
    return other;
  }
}

module.exports = { Vault, keyToRelPath };
