/**
 * Stage 2: convert the raw legacy tables in `dash_legacy` (built by
 * importLegacySql.js) into the app database `dash`, in MERN shape.
 *
 *   table `project_applications`  → collection `projectApplications`
 *   column `created_at`           → field `createdAt`
 *   `id` (MySQL)                  → `legacyId`; `_id` is a new ObjectId
 *   `user_id = 446`               → `userId: ObjectId(<user 446>)`
 *   tinyint(1) 0/1                → false/true
 *   null values                   → field omitted
 *
 * A link whose target row no longer exists on the live site (deleted
 * record) becomes `<name>LegacyId: <old number>` instead, so nothing is lost.
 * Links to `applicants` always use `applicantLegacyId`: that table's data
 * was not exported (918 MB of scraped Upwork profiles).
 *
 * Spatie role tables are folded in: users get `roles: [names]`, roles get
 * `permissions: [names]`. Laravel-internal tables are skipped.
 *
 * Usage:
 *   npm run convert:legacy                  convert everything
 *   npm run convert:legacy -- users roles   only these source tables
 *
 * Re-runnable: documents are matched by `legacyId` and REPLACED with fresh
 * data from dash_legacy, keeping their `_id`. Documents created in the new
 * app (no legacyId) are never touched. Tables without an `id` column
 * (pages, settings) are emptied and reloaded.
 */
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import {
  COLLECTION_NAMES,
  REFS,
  POLYMORPHIC,
  BOOLEANS,
  RENAME,
  DROP,
  JSON_TEXT,
  camel,
  collectionName,
  legacyName,
  isEmptyRef,
} from './legacyMap.js';

const SOURCE_DB = 'dash_legacy';


// Laravel internals, or folded into other collections (Spatie pivots).
const SKIP = new Set([
  'migrations', 'jobs', 'failed_jobs', 'sessions', 'password_resets', 'personal_access_tokens',
  'model_has_roles', 'model_has_permissions', 'role_has_permissions',
]);


async function main() {
  const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  await mongoose.connect(env.mongoUri);
  // Always convert into the full app DB (default "dash"), even when MONGO_URI points at the dev DB.
  const target = mongoose.connection.useDb(env.convertTargetDb, { useCache: false }).db;
  const source = mongoose.connection.useDb(SOURCE_DB, { useCache: false }).db;
  if (target.databaseName === SOURCE_DB) throw new Error('MONGO_URI must point to the app DB (dash), not dash_legacy');

  const allTables = (await source.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name).sort();
  const tables = allTables.filter((t) => !SKIP.has(t) && (!only.length || only.includes(t)));
  console.log(`[convert] ${SOURCE_DB} → ${target.databaseName}: ${tables.length} tables`);

  // Pass 1: legacy id → ObjectId for every table with an `id`, reusing
  // existing _ids in the target so re-runs keep references stable.
  const idMaps = {};
  for (const table of allTables.filter((t) => !SKIP.has(t))) {
    const map = new Map();
    const existing = await target.collection(collectionName(table))
      .find({ legacyId: { $exists: true } }, { projection: { legacyId: 1 } }).toArray();
    for (const d of existing) map.set(String(d.legacyId), d._id);
    for await (const row of source.collection(table).find({ id: { $exists: true } }, { projection: { id: 1 } })) {
      if (!map.has(String(row.id))) map.set(String(row.id), new mongoose.Types.ObjectId());
    }
    idMaps[table] = map;
  }

  // Spatie roles/permissions, folded into users and roles.
  const roleNames = new Map((await source.collection('roles').find().toArray()).map((r) => [r.id, r.name]));
  const permNames = new Map((await source.collection('permissions').find().toArray()).map((p) => [p.id, p.name]));
  const userRoles = new Map();
  for await (const l of source.collection('model_has_roles').find({ model_type: 'App\\Models\\User' })) {
    const name = roleNames.get(l.role_id);
    if (!name) continue;
    const list = userRoles.get(l.model_id) || [];
    if (!list.includes(name)) list.push(name);
    userRoles.set(l.model_id, list);
  }
  const rolePerms = new Map();
  for await (const l of source.collection('role_has_permissions').find()) {
    const name = permNames.get(l.permission_id);
    if (!name) continue;
    rolePerms.set(l.role_id, [...(rolePerms.get(l.role_id) || []), name]);
  }

  // Pass 2: convert and write.
  const report = [];
  for (const table of tables) {
    const coll = target.collection(collectionName(table));
    const poly = POLYMORPHIC[table];
    const unresolved = {};
    let written = 0;
    let ops = [];
    const hasId = !!(await source.collection(table).findOne({ id: { $exists: true } }));
    const isEmpty = !(await source.collection(table).estimatedDocumentCount());

    await coll.createIndex({ legacyId: 1 }, { unique: true, partialFilterExpression: { legacyId: { $exists: true } } })
      .catch(() => {}); // already exists
    if (!hasId && !isEmpty) await coll.deleteMany({ legacyId: { $exists: false } });

    const flush = async () => {
      if (!ops.length) return;
      if (hasId) await coll.bulkWrite(ops, { ordered: false });
      else await coll.insertMany(ops.map((o) => o.doc), { ordered: false });
      written += ops.length;
      ops = [];
    };

    for await (const row of source.collection(table).find().sort({ _id: 1 })) {
      const doc = {};
      if (hasId) {
        doc._id = idMaps[table].get(String(row.id));
        doc.legacyId = row.id;
      }
      for (const [col, raw] of Object.entries(row)) {
        if (col === '_id' || col === 'id') continue;
        const key = `${table}.${col}`;
        if (DROP.has(key)) continue;
        let value = raw;
        let field = RENAME[key] || camel(col);

        if (REFS[key] || (poly && col === `${poly.prefix}_id`)) {
          const refTable = REFS[key] || poly.types[row[`${poly.prefix}_type`]];
          if (isEmptyRef(value)) continue;
          const oid = refTable && idMaps[refTable]?.get(String(value));
          if (oid) value = oid;
          else {
            field = legacyName(field);
            value = /^\d+$/.test(String(value)) ? Number(value) : value;
            unresolved[field] = (unresolved[field] || 0) + 1;
          }
        } else if (poly && col === `${poly.prefix}_type` && typeof value === 'string') {
          value = value.split('\\').pop(); // App\Models\User → User
        } else if (BOOLEANS.has(key) && (value === 0 || value === 1)) {
          value = value === 1;
        } else if (JSON_TEXT.has(key) && typeof value === 'string') {
          try { value = JSON.parse(value); } catch { /* keep text */ }
        }
        if (value === null || value === undefined) continue;
        doc[field] = value;
      }

      if (table === 'users') {
        if (typeof doc.email === 'string') doc.email = doc.email.trim().toLowerCase();
        doc.roles = userRoles.get(row.id) || [];
        doc.twoFactorEnabled = !!doc.twoFactorEnabled;
      }
      if (table === 'roles') doc.permissions = rolePerms.get(row.id) || [];

      ops.push(hasId
        ? { replaceOne: { filter: { legacyId: doc.legacyId }, replacement: doc, upsert: true } }
        : { doc });
      if (ops.length >= 1000) await flush();
    }
    await flush();
    if (isEmpty) await target.createCollection(coll.collectionName).catch(() => {});

    const sourceCount = await source.collection(table).countDocuments();
    const targetCount = await coll.countDocuments({ ...(hasId ? { legacyId: { $exists: true } } : {}) });
    report.push({ table, collection: coll.collectionName, sourceCount, targetCount, written, unresolved });
    const miss = Object.entries(unresolved).map(([f, n]) => `${f}=${n}`).join(' ');
    console.log(
      `  ${table.padEnd(30)} → ${coll.collectionName.padEnd(28)} ${String(targetCount).padStart(7)}/${String(sourceCount).padEnd(7)}` +
      `${targetCount !== sourceCount ? ' MISMATCH' : ''}${miss ? `  deleted-target links kept as legacy ids: ${miss}` : ''}`
    );
  }

  const total = report.reduce((n, r) => n + r.targetCount, 0);
  const bad = report.filter((r) => r.targetCount !== r.sourceCount);
  console.log(`\nDone: ${report.length} collections, ${total} documents in "${target.databaseName}". ${bad.length ? `${bad.length} MISMATCHES` : 'All counts match.'}`);
  await mongoose.disconnect();
  process.exit(bad.length ? 1 : 0);
}

main().catch(async (err) => {
  console.error('[convert] fatal:', err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
