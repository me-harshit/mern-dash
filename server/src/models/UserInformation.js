import mongoose from 'mongoose';

/**
 * `userInformation` — the long "complete your profile" questionnaire (legacy `user_information`).
 * Converted fields are camelCase (stateProvince, bornCity, …); everything else is kept (strict: false).
 */
const userInformationSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    legacyId: Number,
  },
  { timestamps: true, collection: 'userInformation', strict: false }
);

// Fields counted by legacy UserUsageYearlyService::userInformationPercentage. Legacy divides these 21 fields
// by 19, so it could show >100%; the result is capped at 100 here.
const COUNTED = [
  'gender', 'hasPet', 'date', 'hasTranslationExperience', 'englishLearningAge', 'spentTimeCountry',
  'linguistics', 'education', 'residencyYears', 'address', 'primaryLanguage', 'raceAndEthnicity',
  'androidFunctionality', 'countryYouLived', 'englishSkills', 'bornCity', 'stateProvince',
];
// These count when not null (legacy `!== null`), even when "0".
const COUNTED_NOT_NULL = ['familyParticipation', 'workingCompany'];

export function completionPercentage(info) {
  if (!info) return 0;
  const truthy = (v) => v !== undefined && v !== null && v !== '' && v !== '0' && v !== 0 && v !== false;
  let filled = COUNTED.filter((k) => truthy(info[k])).length;
  filled += COUNTED_NOT_NULL.filter((k) => info[k] !== undefined && info[k] !== null).length;
  return Math.min(100, Math.round((filled / 19) * 100 * 100) / 100);
}

export const UserInformation = mongoose.model('UserInformation', userInformationSchema);
