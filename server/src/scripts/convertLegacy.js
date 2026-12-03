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

const SOURCE_DB = 'dash_legacy';

// Laravel internals, or folded into other collections (Spatie pivots).
const SKIP = new Set([
  'migrations', 'jobs', 'failed_jobs', 'sessions', 'password_resets', 'personal_access_tokens',
  'model_has_roles', 'model_has_permissions', 'role_has_permissions',
]);

const COLLECTION_NAMES = {
  assessment_user: 'assessmentUsers',
  un_subscribe_mails: 'unsubscribeMails',
};

// table.column → referenced table. Verified against the data and legacy models.
const REFS = {
  'annotations.answer_folder_id': 'folders',
  'annotations.question_folder_id': 'folders',
  'annotation_questions.annotation_id': 'annotations',
  'answers.assessment_result_id': 'assessment_results',
  'answers.question_id': 'questions',
  'applicants.user_id': 'users',
  'assessments.created_by': 'users',
  'assessment_results.assessment_id': 'assessments',
  'assessment_user.user_id': 'users',
  'assessment_user.assessment_id': 'assessments',
  'assigned_applicants.applicant_id': 'applicants',
  'assigned_applicants.project_mapping_id': 'project_mappings',
  'assigned_applicants.assigned_user_id': 'users',
  'audio.user_id': 'users',
  'audio_comments.audio_text_id': 'audio_texts',
  'audio_regions.audio_text_id': 'audio_texts',
  'audio_texts.user_id': 'users',
  'audio_texts.folder_id': 'folders',
  'categories.assessment_id': 'assessments',
  'compaign_mails.user_mail_list_id': 'user_mail_lists',
  'compaign_mails.created_by': 'users',
  'documents.user_id': 'users',
  'documents.folder_id': 'folders',
  'documents.remark_id': 'project_remarks',
  'email_campaign_reports.email_campaign_id': 'compaign_mails',
  'email_campaign_reports.user_id': 'users',
  'folders.user_id': 'users',
  'folders.assign_user_id': 'users',
  'folders.project_id': 'projects',
  'folders.quality_assurance_id': 'users',
  'folders.language_id': 'transcribe_languages',
  'folders.parent_id': 'folders',
  'images.user_id': 'users',
  'images.folder_id': 'folders',
  'images.remark_id': 'project_remarks',
  'invites.user_id': 'users',
  'invoices.user_id': 'users',
  'messages.room_id': 'rooms',
  'messages.user_id': 'users',
  'messages.participant_id': 'participants',
  'music.user_id': 'users',
  'participants.room_id': 'rooms',
  'participants.user_id': 'users',
  'payments.user_id': 'users',
  'payments.plan_id': 'subscription_plans',
  'payouts.user_id': 'users',
  'projects.user_id': 'users',
  'projects.assessment_id': 'assessments',
  'project_applications.user_id': 'users',
  'project_applications.project_id': 'projects',
  'project_questions.project_id': 'projects',
  'project_registration_answers.project_id': 'projects',
  'project_registration_answers.question_id': 'project_questions',
  'project_remarks.project_id': 'projects',
  'questions.category_id': 'categories',
  'question_options.question_id': 'questions',
  'referrals.referrer_id': 'users',
  'referrals.referred_id': 'users',
  'rooms.user_id': 'users',
  'rooms.applicant_id': 'applicants',
  'room_statistics.room_id': 'rooms',
  'room_statistics.user_id': 'users',
  'similar_images.image_id': 'images',
  'studios.user_id': 'users',
  'subscribers.user_id': 'users',
  'subscribers.plan_id': 'subscription_plans',
  'supports.user_id': 'users',
  'text_models.user_id': 'users',
  'text_models.folder_id': 'folders',
  'text_models.remark_id': 'project_remarks',
  'transcribe_results.user_id': 'users',
  'transcribe_results.remark_id': 'project_remarks',
  'transcribe_results.image_id': 'images',
  'transcribe_results.text_model_id': 'text_models',
  'transcription_histories.audio_region_id': 'audio_regions',
  'transcription_histories.user_id': 'users',
  'twilio_phone_numbers.user_id': 'users',
  'twilio_sms_messages.user_id': 'users',
  'un_subscribe_mails.user_id': 'users',
  'upwork_contracts.user_id': 'users',
  'upwork_contracts.applicant_id': 'applicants',
  'upwork_jobs.user_id': 'users',
  'users.plan_id': 'subscription_plans',
  'users.referred_by': 'users',
  'user_activities.user_id': 'users',
  'user_information.user_id': 'users',
  'user_mail_lists.created_by': 'users',
  'videos.user_id': 'users',
  'videos.folder_id': 'folders',
  'videos.remark_id': 'project_remarks',
  'voiceover_results.user_id': 'users',
};

// Polymorphic links: <prefix>_type + <prefix>_id.
const POLYMORPHIC = {
  notifications: { prefix: 'notifiable', types: { 'App\\Models\\User': 'users' } },
};

// tinyint(1) columns → booleans (from the dump's CREATE TABLE statements).
const BOOLEANS = new Set([
  'assigned_applicants.invite_status', 'audio.public', 'messages.has_attachments',
  'messages.is_system_message', 'messages.is_edited', 'music.public', 'participants.is_team_member',
  'payment_platforms.enabled', 'payment_platforms.subscriptions_enabled', 'prepaid_plans.featured',
  'projects.default', 'subscription_plans.featured', 'subscription_plans.free',
  'twilio_phone_numbers.beta', 'twilio_phone_numbers.in_locality', 'twilio_phone_numbers.mms_capable',
  'twilio_phone_numbers.sms_capable', 'twilio_phone_numbers.voice_capable',
  'twilio_phone_numbers.fax_capable', 'twilio_phone_numbers.voice_caller_id_lookup',
  'users.google2fa_enabled', 'vendors.enabled',
]);

const RENAME = { 'users.google2fa_enabled': 'twoFactorEnabled' };

// Encrypted with Laravel's APP_KEY — unusable outside Laravel.
const DROP = new Set(['users.google2fa_secret']);

// Text columns that always hold JSON.
const JSON_TEXT = new Set(['notifications.data']);

// ------------------------------------------------------------------ helpers
const camel = (s) => s.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
const collectionName = (table) => COLLECTION_NAMES[table] || camel(table);
const legacyName = (field) => `${field.replace(/Id$/, '')}LegacyId`;
const isEmptyRef = (v) => v === null || v === undefined || v === '' || v === 0 || v === '0';

async function main() {
  const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  await mongoose.connect(env.mongoUri);
  const target = mongoose.connection.db;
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
