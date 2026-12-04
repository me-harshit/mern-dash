import mongoose from 'mongoose';
import { User } from '../models/User.js';
import { UserInformation, completionPercentage } from '../models/UserInformation.js';
import { ApiError, asyncHandler } from '../utils/ApiError.js';
import { COUNTRIES } from '../data/countries.js';
import { COMPLETE_PROFILE_STEPS, allFields, optionValue } from '../data/completeProfile.js';
import { parseKnownLanguages } from './account.controller.js';

/**
 * Complete Profile questionnaire — legacy UserDashboardController::completeProfile / completeProfileStore.
 * Questions come from data/completeProfile.js.
 */

const db = () => mongoose.connection.db;

async function languageIds() {
  const rows = await db()
    .collection('transcribeLanguages')
    .find({}, { projection: { _id: 0, legacyId: 1, language: 1, languageFlag: 1 } })
    .sort({ legacyId: 1 })
    .toArray();
  return rows.map((l) => ({ id: String(l.legacyId), language: l.language, flag: l.languageFlag }));
}

/* ------------------------------------------------------------------ reading legacy formats */

// Legacy array columns hold JSON strings ('["LENOVO"]'); new saves hold real arrays.
function readArray(v) {
  if (Array.isArray(v)) return v.map(String);
  if (typeof v !== 'string' || !v) return [];
  try {
    const parsed = JSON.parse(v);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

// Legacy language_pairs = PHP serialize([['from'=>'4','to'=>'4','reverse'=>false], …]); new saves = array.
export function readLanguagePairs(v) {
  if (Array.isArray(v)) return v.map((p) => ({ from: String(p.from ?? ''), to: String(p.to ?? ''), reverse: Boolean(p.reverse) }));
  if (typeof v !== 'string' || !v) return [];
  const pairs = [];
  const re = /s:4:"from";(?:s:\d+:"([^"]*)"|i:(\d+)|N);s:2:"to";(?:s:\d+:"([^"]*)"|i:(\d+)|N);s:7:"reverse";b:([01]);/g;
  let m;
  while ((m = re.exec(v))) pairs.push({ from: m[1] ?? m[2] ?? '', to: m[3] ?? m[4] ?? '', reverse: m[5] === '1' });
  return pairs;
}

const isoDate = (d) => {
  if (!d) return '';
  const date = new Date(d);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
};

function answersFrom(info, user) {
  const a = {};
  for (const f of allFields()) {
    const v = info?.[f.name];
    if (f.type === 'checkboxes') a[f.name] = readArray(v);
    else if (f.type === 'languagePairs') a[f.name] = readLanguagePairs(v);
    else if (f.type === 'languages') a[f.name] = parseKnownLanguages(user.language);
    else if (f.type === 'check') a[f.name] = v === '1' || v === 1 || v === true;
    else if (f.type === 'date') a[f.name] = isoDate(v);
    else a[f.name] = v === undefined || v === null ? '' : String(v).trim();
  }
  return a;
}

/* ------------------------------------------------------------------ GET */

// GET /api/account/complete-profile → { steps, answers, languages, countries }
export const getCompleteProfile = asyncHandler(async (req, res) => {
  const [info, languages] = await Promise.all([UserInformation.findOne({ userId: req.user._id }).lean(), languageIds()]);
  res.json({
    steps: COMPLETE_PROFILE_STEPS,
    answers: answersFrom(info, req.user),
    languages,
    countries: COUNTRIES,
    completionPercentage: completionPercentage(info),
  });
});

/* ------------------------------------------------------------------ PUT */

const blank = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

// PUT /api/account/complete-profile — JSON body keyed by field name.
export const saveCompleteProfile = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const langIds = new Set((await languageIds()).map((l) => l.id));
  const errors = {};
  const set = {};
  const unset = {};
  const err = (name, msg) => (errors[name] = [msg]);
  let knownLanguages = null;

  for (const f of allFields()) {
    const v = body[f.name];
    const allowed = f.options === 'countries' ? COUNTRIES : Array.isArray(f.options) ? f.options.map(optionValue) : null;

    if (f.required && blank(v)) {
      err(f.name, `The ${f.label.toLowerCase()} field is required.`);
      continue;
    }

    switch (f.type) {
      case 'languages': {
        const ids = Array.isArray(v) ? [...new Set(v.map(String))] : [];
        if (ids.some((id) => !langIds.has(id))) err(f.name, 'The selected language is invalid.');
        else knownLanguages = ids;
        break;
      }
      case 'language':
        if (!langIds.has(String(v))) err(f.name, 'The selected language is invalid.');
        else set[f.name] = String(v);
        break;
      case 'languagePairs': {
        const pairs = Array.isArray(v) ? v : [];
        const clean = pairs.map((p) => ({ from: String(p?.from ?? ''), to: String(p?.to ?? ''), reverse: Boolean(p?.reverse) }));
        if (clean.some((p) => !langIds.has(p.from) || !langIds.has(p.to))) err(f.name, 'Every language pair needs a "from" and a "to" language.');
        else set[f.name] = clean;
        break;
      }
      case 'checkboxes': {
        const vals = Array.isArray(v) ? [...new Set(v.map(String))] : [];
        if (vals.some((x) => !allowed.includes(x))) err(f.name, 'The selected option is invalid.');
        else if (vals.length) set[f.name] = vals;
        else unset[f.name] = '';
        break;
      }
      case 'check':
        if (v === true || v === '1' || v === 1) set[f.name] = '1';
        else unset[f.name] = '';
        break;
      case 'date': {
        if (blank(v)) unset[f.name] = '';
        else {
          const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00.000Z`) : null;
          if (!d || Number.isNaN(d.getTime()) || d > new Date() || d.getUTCFullYear() < 1900) err(f.name, 'Please enter a valid date of birth.');
          else set[f.name] = d;
        }
        break;
      }
      case 'income': {
        if (blank(v)) unset[f.name] = '';
        else if (!/^\d{1,12}(\.\d{1,2})?$/.test(String(v).trim())) err(f.name, 'The household income must be a number.');
        else set[f.name] = String(v).trim();
        break;
      }
      default: {
        // select | radio | text
        if (blank(v)) unset[f.name] = '';
        else if (typeof v !== 'string' && typeof v !== 'number') err(f.name, 'The value is invalid.');
        else {
          const s = String(v).trim();
          if (allowed && !allowed.includes(s)) err(f.name, 'The selected option is invalid.');
          else if (s.length > 255) err(f.name, 'The value may not be greater than 255 characters.');
          else set[f.name] = s;
        }
      }
    }
  }

  if (Object.keys(errors).length) throw new ApiError(422, 'Please check the highlighted answers.', errors);

  const update = { $set: { ...set, userId: req.user._id } };
  if (Object.keys(unset).length) update.$unset = unset;
  const info = await UserInformation.findOneAndUpdate({ userId: req.user._id }, update, {
    upsert: true,
    new: true,
    lean: true,
    strict: false,
  });

  // legacy also writes the known languages to users.language (JSON string, same as the edit-profile page)
  const user = await User.findById(req.user._id);
  user.language = JSON.stringify(knownLanguages);
  await user.save();

  res.json({
    message: 'Profile has been updated successfully',
    answers: answersFrom(info, user),
    completionPercentage: completionPercentage(info),
    user,
  });
});
