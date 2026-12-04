// Helpers for the questionnaire schema (server/src/data/completeProfile.js).

/** Is a question answered? (used for the step check-marks) */
export function isAnswered(field, answers) {
  const v = answers[field.name];
  if (field.type === 'languagePairs') return v?.some((p) => p.from && p.to);
  if (field.type === 'income') return Boolean(v && answers[field.currencyField] && answers[field.periodField]);
  if (Array.isArray(v)) return v.length > 0;
  return v !== '' && v !== undefined && v !== null && v !== false;
}

/** Hidden follow-up questions (e.g. vehicle types only when "Do you own any vehicle?" = Yes). */
export const isVisible = (field, answers) => !field.showIf || answers[field.showIf[0]] === field.showIf[1];
