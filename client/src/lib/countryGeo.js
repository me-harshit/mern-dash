/**
 * Stored country names (legacy config/countries.php spellings + free-text variants found in the data)
 * → Natural Earth / world-atlas names used by the map. Names not listed here are used as-is.
 * Territories without their own shape map to the country that owns them (Hawaii → USA, Réunion → France).
 * Value null = no shape at map scale (still counted in the list).
 */
export const COUNTRY_ALIASES = {
  // spelling / naming differences
  Afganistan: 'Afghanistan',
  'Antigua and Barbuda': 'Antigua and Barb.',
  'Bosnia and Herzegovina': 'Bosnia and Herz.',
  'British Indian Ocean Territory': 'Br. Indian Ocean Ter.',
  'Cape Verde': 'Cabo Verde',
  'Cayman Islands': 'Cayman Is.',
  'Central African Republic': 'Central African Rep.',
  'Cook Islands': 'Cook Is.',
  'Cote Divoire': "Côte d'Ivoire",
  Curaco: 'Curaçao',
  'Czech Republic': 'Czechia',
  'Dominican Republic': 'Dominican Rep.',
  'East Timor': 'Timor-Leste',
  'Equatorial Guinea': 'Eq. Guinea',
  'Falkland Islands': 'Falkland Is.',
  'Faroe Islands': 'Faeroe Is.',
  'French Polynesia': 'Fr. Polynesia',
  'French Southern Territory': 'Fr. S. Antarctic Lands',
  'Great Britain': 'United Kingdom',
  Macau: 'Macao',
  'Marshall Islands': 'Marshall Is.',
  Nambia: 'Namibia',
  'Palau Island': 'Palau',
  Phillipines: 'Philippines',
  'Pitcairn Island': 'Pitcairn Is.',
  'Republic of Montenegro': 'Montenegro',
  'Republic of Serbia': 'Serbia',
  'St Barthelemy': 'St-Barthélemy',
  'St Helena': 'Saint Helena',
  'St Kitts-Nevis': 'St. Kitts and Nevis',
  Nevis: 'St. Kitts and Nevis',
  'St Lucia': 'Saint Lucia',
  'St Maarten': 'Sint Maarten',
  'St Pierre and Miquelon': 'St. Pierre and Miquelon',
  'St Vincent and Grenadines': 'St. Vin. and Gren.',
  'Sao Tome and Principe': 'São Tomé and Principe',
  'Solomon Islands': 'Solomon Is.',
  Swaziland: 'eSwatini',
  'Turks and Caicos Islands': 'Turks and Caicos Is.',
  'United Arab Erimates': 'United Arab Emirates',
  'United States': 'United States of America',
  US: 'United States of America',
  USA: 'United States of America',
  Uraguay: 'Uruguay',
  'Vatican City State': 'Vatican',
  'Virgin Islands (Britain)': 'British Virgin Is.',
  'Virgin Islands (USA)': 'U.S. Virgin Is.',
  'Wallis and Futana Island': 'Wallis and Futuna Is.',
  Zaire: 'Dem. Rep. Congo',
  // territories drawn as part of another shape
  Hawaii: 'United States of America',
  'Midway Islands': 'United States of America',
  'Wake Island': 'United States of America',
  Saipan: 'N. Mariana Is.',
  Tahiti: 'Fr. Polynesia',
  'Canary Islands': 'Spain',
  'Channel Islands': 'Jersey',
  'French Guiana': 'France',
  Guadeloupe: 'France',
  Martinique: 'France',
  Mayotte: 'France',
  Reunion: 'France',
  Bonaire: 'Curaçao',
  'St Eustatius': 'Curaçao',
  'Netherland Antilles': 'Curaçao',
  // no shape at this scale
  'Christmas Island': 'Indian Ocean Ter.',
  'Cocos Island': 'Indian Ocean Ter.',
  Gibraltar: null,
  Tokelau: null,
  Tuvalu: null,
};

/** Map name for a stored country (undefined = use the stored name, null = not drawable). */
export function geoName(country) {
  const c = String(country || '').trim();
  return Object.hasOwn(COUNTRY_ALIASES, c) ? COUNTRY_ALIASES[c] : c;
}
