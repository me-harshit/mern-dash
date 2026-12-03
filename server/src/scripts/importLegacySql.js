/**
 * Stage 1 of the Laravel → MERN data move: load a phpMyAdmin / mysqldump
 * export (.sql or .sql.gz) straight into MongoDB — no MySQL server needed.
 *
 * Every SQL table becomes a collection of the same name in the target
 * database (default `dash_legacy`), with values typed from the CREATE TABLE:
 *   int/decimal/float → Number, datetime/timestamp/date → Date (UTC),
 *   JSON columns → parsed objects, everything else → String, NULL → null.
 * Rows with an `id` column get `_id = id`, so legacy foreign keys
 * (user_id, project_id, …) can be joined directly.
 *
 * This is the raw source for scripts/convertLegacy.js, which converts it into
 * the app database (dash). The app itself never connects here.
 *
 * Usage:
 *   npm run import:legacy -- <path/to/dump.sql.gz> [--db dash_legacy] [--skip t1,t2] [--add]
 *
 * Default: the whole target database is dropped and rebuilt from the dump.
 * --add: keep the database; only the tables contained in this dump are
 * dropped and reloaded (for exporting big tables separately).
 */
import fs from 'node:fs';
import zlib from 'node:zlib';
import mongoose from 'mongoose';
import { env } from '../config/env.js';

const args = process.argv.slice(2);
const argVal = (flag) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
};
const VALUE_FLAGS = new Set(['--db', '--skip']);
const file = args.find((a, i) => !a.startsWith('--') && !VALUE_FLAGS.has(args[i - 1]));
const targetDb = argVal('--db') || 'dash_legacy';
const skip = new Set((argVal('--skip') || '').split(',').map((s) => s.trim()).filter(Boolean));
const ADD = args.includes('--add');
const BATCH = 1000;

if (!file || !fs.existsSync(file)) {
  console.error('Usage: npm run import:legacy -- <path/to/dump.sql[.gz]> [--db dash_legacy] [--skip t1,t2]');
  process.exit(1);
}

// ---------------------------------------------------------------- statements
/** Yields complete SQL statements (comments stripped) from a stream. */
async function* statements(stream) {
  let buf = '';
  let inStr = false; // inside '...'
  let esc = false;
  let start = 0; // start of current statement in buf
  for await (const chunk of stream) {
    buf += chunk;
    let i = start;
    for (; i < buf.length; i++) {
      const c = buf[i];
      if (inStr) {
        if (esc) esc = false;
        else if (c === '\\') esc = true;
        else if (c === "'") inStr = false;
        continue;
      }
      // skip whitespace / comments between statements
      if (i === start) {
        if (c === ' ' || c === '\n' || c === '\r' || c === '\t') { start++; continue; }
        if (c === '-' && buf[i + 1] === '-') {
          const nl = buf.indexOf('\n', i);
          if (nl < 0) break; // need more data
          start = i = nl; start++; continue;
        }
        if (c === '/' && buf[i + 1] === '*') {
          const end = buf.indexOf('*/', i);
          if (end < 0) break;
          start = i = end + 1; start++;
          continue;
        }
        if (c === ';') { start++; continue; }
      }
      if (c === "'") inStr = true;
      else if (c === ';') {
        yield buf.slice(start, i);
        start = i + 1;
      }
    }
    // keep only the unfinished statement; rescan it from its start next chunk
    buf = buf.slice(start);
    start = 0;
    inStr = false;
    esc = false;
  }
  if (buf.trim()) yield buf;
}

// ---------------------------------------------------------------- schema
function parseCreate(sql) {
  const name = sql.match(/CREATE TABLE `([^`]+)`/)[1];
  const cols = {};
  for (const line of sql.split('\n')) {
    const m = line.match(/^\s*`([^`]+)`\s+([a-z]+)(\(([^)]*)\))?/i);
    if (!m) continue;
    const base = m[2].toLowerCase();
    let kind = 'string';
    if (/^(tinyint|smallint|mediumint|int|integer|bigint|decimal|numeric|float|double|real|year)$/.test(base)) kind = 'number';
    else if (/^(datetime|timestamp|date)$/.test(base)) kind = 'date';
    else if (base === 'json' || /json_valid\(`/i.test(line)) kind = 'json';
    else if (base === 'bit') kind = 'number';
    cols[m[1]] = kind;
  }
  return { name, cols };
}

// ---------------------------------------------------------------- values
const UNESCAPE = { n: '\n', r: '\r', t: '\t', 0: '\0', Z: '\x1a', b: '\b' };

/** Parses `(v,v,…),(v,…)` from position i; returns array of row arrays. */
function parseTuples(s, i) {
  const rows = [];
  const n = s.length;
  while (i < n) {
    while (i < n && s[i] !== '(') i++;
    if (i >= n) break;
    i++; // past (
    const row = [];
    for (;;) {
      while (s[i] === ' ' || s[i] === '\n' || s[i] === '\r' || s[i] === '\t') i++;
      let c = s[i];
      if (c === '_' && s.startsWith('_binary', i)) { i += 7; while (s[i] === ' ') i++; c = s[i]; }
      if (c === "'") {
        let out = '';
        let segStart = ++i;
        for (;;) {
          const ch = s[i];
          if (ch === '\\') {
            out += s.slice(segStart, i);
            const nx = s[i + 1];
            out += UNESCAPE[nx] ?? nx;
            i += 2;
            segStart = i;
          } else if (ch === "'") {
            if (s[i + 1] === "'") { out += s.slice(segStart, i) + "'"; i += 2; segStart = i; continue; }
            out += s.slice(segStart, i);
            i++;
            break;
          } else i++;
        }
        row.push(out);
      } else {
        let j = i;
        while (j < n && s[j] !== ',' && s[j] !== ')') j++;
        const tok = s.slice(i, j).trim();
        i = j;
        if (/^null$/i.test(tok)) row.push(null);
        else if (/^0x[0-9a-f]*$/i.test(tok)) row.push(Buffer.from(tok.slice(2), 'hex').toString('utf8'));
        else row.push({ raw: tok }); // unquoted literal (number / true / false)
      }
      while (s[i] === ' ' || s[i] === '\n' || s[i] === '\r') i++;
      if (s[i] === ',') { i++; continue; }
      if (s[i] === ')') { i++; break; }
      throw new Error(`Unexpected '${s[i]}' at ${i}`);
    }
    rows.push(row);
    while (i < n && s[i] !== ',' && s[i] !== '(') i++;
  }
  return rows;
}

function toDate(v) {
  if (v === null || v === '' || v.startsWith('0000-00-00')) return null;
  const iso = v.length <= 10 ? `${v}T00:00:00Z` : `${v.replace(' ', 'T')}Z`;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? v : d;
}

function toJson(v) {
  if (v === null || v === '') return null;
  try {
    let out = JSON.parse(v);
    // some Laravel columns were JSON-encoded twice ("\"[...]\"")
    if (typeof out === 'string' && /^\s*[[{]/.test(out)) {
      try { out = JSON.parse(out); } catch { /* keep string */ }
    }
    return out;
  } catch {
    return v;
  }
}

function convert(val, kind) {
  if (val === null) return null;
  const raw = typeof val === 'object' ? val.raw : val;
  switch (kind) {
    case 'number': {
      if (raw === '') return null;
      const num = Number(raw);
      return Number.isNaN(num) ? raw : num;
    }
    case 'date': return toDate(String(raw));
    case 'json': return toJson(String(raw));
    default: return String(raw);
  }
}

// ---------------------------------------------------------------- main
async function main() {
  const started = Date.now();
  await mongoose.connect(env.mongoUri);
  const db = mongoose.connection.useDb(targetDb, { useCache: false }).db;
  if (!ADD) await db.dropDatabase();
  console.log(`[mongo] ${ADD ? 'adding tables to' : 'rebuilding'} "${targetDb}" from ${file}`);

  let stream = fs.createReadStream(file);
  if (file.endsWith('.gz')) stream = stream.pipe(zlib.createGunzip());
  stream.setEncoding('utf8');

  const tables = new Map(); // name -> { cols, count }
  const pending = new Map(); // name -> docs[]
  const order = [];

  const flush = async (name) => {
    const docs = pending.get(name);
    if (!docs?.length) return;
    pending.set(name, []);
    try {
      await db.collection(name).insertMany(docs, { ordered: false });
    } catch (err) {
      const ok = err.result?.insertedCount ?? 0;
      console.warn(`  ! ${name}: ${docs.length - ok} rows rejected (${err.writeErrors?.[0]?.errmsg || err.message})`);
    }
  };

  for await (const stmt of statements(stream)) {
    if (stmt.startsWith('CREATE TABLE')) {
      const { name, cols } = parseCreate(stmt);
      tables.set(name, { cols, count: 0 });
      order.push(name);
      if (!skip.has(name)) {
        if (ADD) await db.collection(name).drop().catch(() => {}); // replace just this table
        await db.createCollection(name);
      }
    } else if (stmt.startsWith('INSERT INTO')) {
      const name = stmt.match(/^INSERT INTO `([^`]+)`/)[1];
      if (skip.has(name)) continue;
      const t = tables.get(name);
      const colList = stmt.match(/^INSERT INTO `[^`]+` \(([^)]*)\)/);
      const names = colList
        ? colList[1].split(',').map((c) => c.trim().replace(/`/g, ''))
        : Object.keys(t.cols);
      const valuesAt = stmt.indexOf('VALUES') + 6;
      const docs = pending.get(name) || [];
      for (const row of parseTuples(stmt, valuesAt)) {
        const doc = {};
        names.forEach((c, k) => { doc[c] = convert(row[k], t.cols[c]); });
        if (doc.id !== undefined && doc.id !== null) doc._id = doc.id;
        docs.push(doc);
        t.count++;
      }
      pending.set(name, docs);
      if (docs.length >= BATCH) await flush(name);
    }
    // ALTER TABLE (keys/auto-increment), SET, COMMIT etc. are ignored.
  }
  for (const name of pending.keys()) await flush(name);

  // Summary
  console.log('\n table                                    rows in dump   docs in mongo');
  let total = 0;
  for (const name of order) {
    if (skip.has(name)) { console.log(` ${name.padEnd(40)} (skipped)`); continue; }
    const inMongo = await db.collection(name).countDocuments();
    total += inMongo;
    const flag = inMongo !== tables.get(name).count ? '  <-- mismatch' : '';
    console.log(` ${name.padEnd(40)} ${String(tables.get(name).count).padStart(12)} ${String(inMongo).padStart(15)}${flag}`);
  }
  console.log(`\nDone: ${order.length - skip.size} collections, ${total} documents in "${targetDb}" (${((Date.now() - started) / 1000).toFixed(1)}s).`);
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error('[import] fatal:', err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
