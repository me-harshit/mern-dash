/**
 * Legacy MySQL → MongoDB naming and link map, shared by convertLegacy.js (dash_legacy → dash)
 * and seedDev.js (dash → dash_dev). Change it here and both stay in sync.
 */

export const COLLECTION_NAMES = {
  assessment_user: 'assessmentUsers',
  un_subscribe_mails: 'unsubscribeMails',
};

// table.column → referenced table. Verified against the data and legacy models.
export const REFS = {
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
export const POLYMORPHIC = {
  notifications: { prefix: 'notifiable', types: { 'App\\Models\\User': 'users' } },
};

// tinyint(1) columns → booleans (from the dump's CREATE TABLE statements).
export const BOOLEANS = new Set([
  'assigned_applicants.invite_status', 'audio.public', 'messages.has_attachments',
  'messages.is_system_message', 'messages.is_edited', 'music.public', 'participants.is_team_member',
  'payment_platforms.enabled', 'payment_platforms.subscriptions_enabled', 'prepaid_plans.featured',
  'projects.default', 'subscription_plans.featured', 'subscription_plans.free',
  'twilio_phone_numbers.beta', 'twilio_phone_numbers.in_locality', 'twilio_phone_numbers.mms_capable',
  'twilio_phone_numbers.sms_capable', 'twilio_phone_numbers.voice_capable',
  'twilio_phone_numbers.fax_capable', 'twilio_phone_numbers.voice_caller_id_lookup',
  'users.google2fa_enabled', 'vendors.enabled',
]);

export const RENAME = { 'users.google2fa_enabled': 'twoFactorEnabled' };

// Encrypted with Laravel's APP_KEY — unusable outside Laravel.
export const DROP = new Set(['users.google2fa_secret']);

// Text columns that always hold JSON.
export const JSON_TEXT = new Set(['notifications.data']);

// ------------------------------------------------------------------ helpers
export const camel = (s) => s.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
export const collectionName = (table) => COLLECTION_NAMES[table] || camel(table);
export const legacyName = (field) => `${field.replace(/Id$/, '')}LegacyId`;
export const isEmptyRef = (v) => v === null || v === undefined || v === '' || v === 0 || v === '0';
