/**
 * Build a small development database from the converted app DB.
 *
 *   dash (full converted live data)  ──copy subset──▶  dash_dev (MONGO_URI)
 *
 * Because it copies converted documents, dash_dev has exactly the same shape as dash: switching
 * MONGO_URI between the two just works.
 *
 * What goes in:
 *  - every collection + its indexes (empty ones too), so the structure matches dash;
 *  - REFERENCE collections in full (languages, roles, settings, projects, assessments, …);
 *  - SEED_ACCOUNTS: fixed dev logins built from real records, "newEmail=source:role" comma-separated. `source` is
 *    an email (that user's record, renamed) or a role name (the first active user with that role, anonymised).
 *    e.g. admin@gts.ai=admin@example.com:admin,user@gts.ai=you@example.com:user,qc@gts.ai=quality_assurance:quality_assurance
 *  - the accounts in SEED_USERS (kept as-is, optional);
 *  - SEED_SAMPLE_USERS extra real users with data in many modules, ANONYMISED (name/email/phone/address/photo),
 *    for realistic edge cases;
 *  - the data linked to those users, found through the converter's link map (legacyMap.REFS), following links
 *    a few levels deep (folders → images → …), at most SEED_MAX_PER_COLLECTION documents per collection.
 * Never copied (structure only): tokens, OTPs, mail campaigns / mailing lists, scraped Upwork data.
 *
 * SEED_PASSWORD (if set) becomes the password of every seeded user.
 * SEED_PROJECTS=false leaves projects and all project work data (folders, uploads, transcripts, annotations, …) empty
 * and clears users' project permissions — switch MONGO_URI to dash to test with real project data.
 *
 * Usage:  npm run seed:dev            (drops and rebuilds the MONGO_URI database)
 * Refuses to run when MONGO_URI points at dash or dash_legacy.
 */
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';
import { REFS, POLYMORPHIC, collectionName, camel } from './legacyMap.js';

const SOURCE_DB = env.convertTargetDb; // "dash"
const SEED_USERS = (process.env.SEED_USERS || '')
  .split(',')
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);
const SAMPLE_USERS = Number(process.env.SEED_SAMPLE_USERS ?? 5);
const MAX_PER_COLLECTION = Number(process.env.SEED_MAX_PER_COLLECTION ?? 300);
const MAX_DEPTH = 4;
const SEED_PROJECTS = !['false', '0', 'no'].includes(String(process.env.SEED_PROJECTS ?? 'true').toLowerCase());
const SEED_ACCOUNTS = (process.env.SEED_ACCOUNTS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)
  .map((s) => {
    const [email, rest = ''] = s.split('=');
    const [source, role] = rest.split(':');
    return { email: email.trim().toLowerCase(), source: (source || '').trim().toLowerCase(), role: (role || 'user').trim() };
  });

// Projects and the work done in them (skipped when SEED_PROJECTS=false).
const PROJECT_DATA = new Set([
  'projects', 'projectApplications', 'projectQuestions', 'projectRegistrationAnswers', 'projectRemarks', 'projectMappings',
  'folders', 'images', 'similarImages', 'videos', 'documents', 'textModels', 'transcribeResults', 'audioTexts', 'audioRegions',
  'audioComments', 'transcriptionHistories', 'saveTranscribes', 'annotations', 'annotationQuestions',
]);

// Lookup / configuration data the pages need — copied whole.
const FULL = new Set([
  'transcribeLanguages', 'voiceoverLanguages', 'voices', 'roles', 'permissions', 'settings', 'pages', 'faqs', 'blogs',
  'categories', 'vendors', 'paymentPlatforms', 'prices', 'subscriptionPlans', 'prepaidPlans', 'useCases',
  'projects', 'projectQuestions', 'projectMappings', 'assessments', 'questions', 'questionOptions',
]);

// Secrets, third-party personal data, or irrelevant for building pages — structure only.
const SKIP = new Set([
  'refreshTokens', 'passwordResets', 'otpMessages', 'twilioSmsMessages', 'twilioPhoneNumbers',
  'emailCampaignReports', 'compaignMails', 'userMailLists', 'unsubscribeMails', 'clientInfo',
  'upworkJobs', 'upworkContracts', 'upworkScrapingSessions', 'applicants',
]);

// Modules used to pick "interesting" sample users (collection → user field).
const SAMPLE_SIGNALS = [
  ['userInformation', 'userId'], ['invoices', 'userId'], ['folders', 'userId'], ['projectApplications', 'userId'],
  ['notifications', 'notifiableId'], ['supports', 'userId'], ['referrals', 'referrerId'], ['assessmentResults', 'userId'],
];

// Link edges in converted names: { from: collection, field, to: collection }
function edges() {
  const out = Object.entries(REFS).map(([key, to]) => {
    const [table, column] = key.split('.');
    return { from: collectionName(table), field: camel(column), to: collectionName(to) };
  });
  for (const [table, { prefix, types }] of Object.entries(POLYMORPHIC)) {
    for (const to of Object.values(types)) out.push({ from: collectionName(table), field: `${prefix}Id`, to: collectionName(to) });
  }
  return out;
}

function anonymise(u) {
  const n = u.legacyId ?? String(u._id).slice(-6);
  const copy = { ...u, name: `Sample User ${n}`, email: `sample-${n}@example.test` };
  if (copy.phoneNumber) copy.phoneNumber = `+1555${String(n).padStart(7, '0')}`;
  if (copy.address) copy.address = `${n} Sample Street`;
  delete copy.profilePhotoPath;
  delete copy.twoFactorEnabled;
  return copy;
}

async function main() {
  await mongoose.connect(env.mongoUri);
  const target = mongoose.connection.db;
  const source = mongoose.connection.useDb(SOURCE_DB, { useCache: false }).db;
  if ([SOURCE_DB, 'dash_legacy'].includes(target.databaseName)) {
    throw new Error(`MONGO_URI points at "${target.databaseName}" — seed:dev only writes to a separate dev DB (e.g. dash_dev).`);
  }
  console.log(`[seed] ${SOURCE_DB} → ${target.databaseName} (rebuilding)`);
  await target.dropDatabase();

  // 1. structure: every collection + its indexes
  const collections = (await source.listCollections().toArray()).map((c) => c.name).sort();
  for (const name of collections) {
    await target.createCollection(name);
    const indexes = (await source.collection(name).indexes()).filter((i) => i.name !== '_id_');
    for (const { key, name: idxName, v: _v, ns: _ns, ...opts } of indexes) {
      await target.collection(name).createIndex(key, { name: idxName, ...opts });
    }
  }

  const selected = new Map(); // collection → Map(idString → doc)
  const add = (col, docs) => {
    if (!selected.has(col)) selected.set(col, new Map());
    const m = selected.get(col);
    let added = 0;
    for (const d of docs) {
      if (m.size >= MAX_PER_COLLECTION && col !== 'users') break;
      const k = String(d._id);
      if (!m.has(k)) {
        m.set(k, d);
        added++;
      }
    }
    return added;
  };

  if (!SEED_PROJECTS) for (const c of PROJECT_DATA) FULL.delete(c), SKIP.add(c);

  // 2. reference data in full
  for (const name of collections.filter((c) => FULL.has(c))) {
    const docs = await source.collection(name).find().toArray();
    if (docs.length) await target.collection(name).insertMany(docs, { ordered: false });
  }

  // 3. users: named accounts + anonymised samples
  const users = source.collection('users');
  const named = await users.find({ email: { $in: SEED_USERS } }).toArray();
  const missing = SEED_USERS.filter((e) => !named.some((u) => u.email === e));
  if (missing.length) console.warn(`[seed] not found in ${SOURCE_DB}: ${missing.join(', ')}`);

  // fixed dev accounts (renamed copies of real records)
  const accounts = [];
  for (const a of SEED_ACCOUNTS) {
    const src = a.source.includes('@')
      ? await users.findOne({ email: a.source })
      : await users.findOne({ roles: a.source, status: { $ne: 'deactivated' } }, { sort: { legacyId: 1 } });
    if (!src) {
      console.warn(`[seed] SEED_ACCOUNTS: no source "${a.source}" for ${a.email}`);
      continue;
    }
    const base = a.source.includes('@') ? src : anonymise(src);
    accounts.push({ ...base, email: a.email, roles: [a.role], group: a.role, status: 'active', emailVerifiedAt: base.emailVerifiedAt || new Date() });
  }
  const accountIds = new Set(accounts.map((u) => String(u._id)));
  const keptNamed = named.filter((u) => !accountIds.has(String(u._id)) && !accounts.some((x) => x.email === u.email));

  let samples = [];
  if (SAMPLE_USERS > 0) {
    const score = new Map();
    for (const [col, field] of SAMPLE_SIGNALS) {
      for (const id of await source.collection(col).distinct(field)) {
        if (id instanceof mongoose.Types.ObjectId) score.set(String(id), (score.get(String(id)) || 0) + 1);
      }
    }
    const namedIds = new Set([...named, ...accounts].map((u) => String(u._id)));
    const ranked = [...score.entries()].filter(([id]) => !namedIds.has(id)).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    const candidates = await users
      .find({ _id: { $in: ranked.slice(0, SAMPLE_USERS * 4).map(([id]) => new mongoose.Types.ObjectId(id)) }, roles: 'user' })
      .toArray();
    const byId = new Map(candidates.map((u) => [String(u._id), u]));
    samples = ranked.map(([id]) => byId.get(id)).filter(Boolean).slice(0, SAMPLE_USERS).map(anonymise);
  }

  const seededUsers = [...accounts, ...keptNamed, ...samples];
  if (!SEED_PROJECTS) for (const u of seededUsers) delete u.projectPermission;
  if (env.seedPassword) {
    const hash = await bcrypt.hash(env.seedPassword, 10);
    for (const u of seededUsers) u.password = hash;
  }
  add('users', seededUsers);

  // 4. follow links from the selected documents (users → their data → its children …)
  const linkEdges = edges().filter((e) => !FULL.has(e.from) && !SKIP.has(e.from) && e.from !== 'users');
  for (let depth = 0; depth < MAX_DEPTH; depth++) {
    let grew = 0;
    for (const e of linkEdges) {
      const parents = selected.get(e.to);
      if (!parents?.size || (selected.get(e.from)?.size ?? 0) >= MAX_PER_COLLECTION) continue;
      const ids = [...parents.values()].map((d) => d._id);
      const docs = await source
        .collection(e.from)
        .find({ [e.field]: { $in: ids } })
        .sort({ _id: -1 })
        .limit(MAX_PER_COLLECTION)
        .toArray();
      grew += add(e.from, docs);
    }
    if (!grew) break;
  }

  // 5. write
  const report = [];
  for (const [col, docs] of selected) {
    if (docs.size) await target.collection(col).insertMany([...docs.values()], { ordered: false });
  }
  for (const name of collections) {
    const n = await target.collection(name).countDocuments();
    if (n) report.push(`${name}:${n}${FULL.has(name) ? ' (full)' : ''}`);
  }
  console.log(`[seed] accounts: ${accounts.map((u) => `${u.email} (${u.roles[0]})`).join(', ') || '-'}`);
  console.log(`[seed] users: ${keptNamed.map((u) => u.email).join(', ') || '-'} + ${samples.length} anonymised samples`);
  if (!SEED_PROJECTS) console.log('[seed] projects + project work data left empty (SEED_PROJECTS=false)');
  console.log(`[seed] ${collections.length} collections created; with data → ${report.join('  ')}`);
  console.log(`[seed] done${env.seedPassword ? ' — every seeded user has SEED_PASSWORD' : ''}.`);
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error('[seed] failed:', err.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
