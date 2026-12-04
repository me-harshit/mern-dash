/**
 * "Complete Profile" questionnaire — port of legacy resources/views/user/dashboard/complete-profile.blade.php.
 * One schema drives both the API validation and the React form (sent by GET /api/account/complete-profile).
 *
 * Field types: select | radio | checkboxes | check | text | number | date | income | language | languages | languagePairs
 *   options: strings, or [value, label] pairs when the stored value differs from the label.
 *   other:   name of the "please specify" text box shown under a checkbox group.
 *
 * Deviations from legacy (agreed 2026-12-04):
 *  - Legacy posted five different selects as `work_commintment` (only the last one was saved). Each now has its
 *    own field: workCommintment, currentWorkAmount, projectInterests, incentives, homeOfficeHours.
 *  - Country of birth is stored as `countryOfBirth` (legacy overwrote users.country and cleared city/postal code).
 *  - Arrays are stored as real arrays; languagePairs as [{ from, to, reverse }] (legacy: JSON / PHP-serialized strings).
 *  - "Please specify" texts are saved (legacy dropped them). Duplicate options removed.
 */

const YES_NO = ['Yes', 'No'];
const yes_no = [['yes', 'Yes'], ['no', 'No']]; // a few legacy questions stored lowercase values

const CURRENCIES = [
  ['USD', 'United States Dollar'], ['EUR', 'Euro'], ['JPY', 'Japanese Yen'], ['GBP', 'British Pound'],
  ['AUD', 'Australian Dollar'], ['CAD', 'Canadian Dollar'], ['CHF', 'Swiss Franc'], ['CNY', 'Chinese Yuan Renminbi'],
  ['SEK', 'Swedish Krona'], ['NZD', 'New Zealand Dollar'], ['MXN', 'Mexican Peso'], ['SGD', 'Singapore Dollar'],
  ['HKD', 'Hong Kong Dollar'], ['NOK', 'Norwegian Krone'], ['KRW', 'South Korean Won'], ['TRY', 'Turkish Lira'],
  ['INR', 'Indian Rupees'], ['RUB', 'Russian Ruble'], ['BRL', 'Brazilian Real'], ['ZAR', 'South African Rand'],
  ['PHP', 'Philippine Peso'], ['IDR', 'Indonesian Rupiah'], ['THB', 'Thai Baht'], ['EGP', 'Egyptian Pound'],
  ['PLN', 'Polish Zloty'], ['DZD', 'Algerian Dinar'], ['ARS', 'Argentine Peso'], ['DKK', 'Danish Krone'],
  ['MYR', 'Malaysian Ringgit'], ['ILS', 'Israeli New Shekel'], ['IQD', 'Iraqi Dinar'], ['IRR', 'Iranian Rial'],
  ['COP', 'Colombian Peso'], ['PEN', 'Peruvian Sol'], ['UYU', 'Uruguayan Peso'], ['BGN', 'Bulgarian Lev'],
  ['RON', 'Romanian Leu'], ['ISK', 'Icelandic Krona'], ['HRK', 'Croatian Kuna'], ['RSD', 'Serbian Dinar'],
  ['UAH', 'Ukrainian Hryvnia'], ['GEL', 'Georgian Lari'], ['AMD', 'Armenian Dram'], ['AZN', 'Azerbaijani Manat'],
  ['BYN', 'Belarusian Ruble'], ['MDL', 'Moldovan Leu'], ['KZT', 'Kazakhstani Tenge'], ['UZS', 'Uzbekistani Som'],
  ['TJS', 'Tajikistani Somoni'], ['KGS', 'Kyrgyzstani Som'], ['TMT', 'Turkmenistani Manat'], ['PKR', 'Pakistani Rupee'],
  ['BDT', 'Bangladeshi Taka'], ['SAR', 'Saudi Riyal'], ['AED', 'United Arab Emirates Dirham'], ['QAR', 'Qatari Riyal'],
  ['KWD', 'Kuwaiti Dinar'], ['OMR', 'Omani Rial'], ['BHD', 'Bahraini Dinar'], ['JOD', 'Jordanian Dinar'],
  ['VND', 'Vietnamese Dong'], ['LAK', 'Lao Kip'], ['KHR', 'Cambodian Riel'], ['MMK', 'Myanmar Kyat'],
  ['LKR', 'Sri Lankan Rupee'], ['NPR', 'Nepalese Rupee'], ['MNT', 'Mongolian Tugrik'], ['AFN', 'Afghan Afghani'],
  ['MVR', 'Maldivian Rufiyaa'], ['BTN', 'Bhutanese Ngultrum'], ['NAD', 'Namibian Dollar'], ['ZMW', 'Zambian Kwacha'],
  ['MAD', 'Moroccan Dirham'], ['TZS', 'Tanzanian Shilling'], ['UGX', 'Ugandan Shilling'],
].map(([code, name]) => [code, `${name} (${code})`]);

export const COMPLETE_PROFILE_STEPS = [
  {
    key: 'partnership',
    tab: 'Partnership with Dash',
    title: 'STEP 01: Basic Information',
    intro: 'Choose your contract type to proceed',
    contributorType: true, // legacy UI-only toggle (not saved)
    profileHeading: 'Profile',
    fields: [
      {
        name: 'reasonOfJoinDash', type: 'select', col: 6, label: 'What motivated you to join Dash?', placeholder: 'Why you chose',
        options: [
          'It allows me to work around caring for my family', 'It accomodates my health related circumstances',
          'There is no other available work for me', 'It allows me to supplement my other income',
          'It gives me flexibiliy to work when I want', 'It gives me flexibility to work from home',
          'It allows me to save money for the future', 'It allows me to save for a business venture',
          ["t allows me to pay for my children's education", "It allows me to pay for my children's education"],
          ['Other', 'Other, please specify'],
        ],
      },
      {
        name: 'estimateEarnings', type: 'select', col: 6, label: 'Roughly what percentage of your income comes from Dash?',
        placeholder: 'Select percentage of your earnings',
        options: ['0%-10%', '10%-25%', '25%-50%', '50%-75%', '75%-100%', 'Prefer not to disclose'],
      },
      {
        name: 'householdIncome', type: 'income', col: 12,
        label: "Before joining Dash, what was your household income? Please specify the currency and whether it's yearly, monthly, weekly, or daily.",
        currencyField: 'householdCurrency', periodField: 'householdIncomePeriod',
        currencies: CURRENCIES,
        periods: [['yearly', 'Yearly'], ['monthly', 'Monthly'], ['weekly', 'Weekly'], ['daily', 'Daily']],
      },
      {
        name: 'workCommintment', type: 'select', col: 6, label: 'What kind of work commitment are you looking for with Dash?',
        placeholder: 'Type of work commitment',
        options: ['Full-time work (40+ hours/week)', 'Part-time work (20-30 hours/week)', 'Part-time work (<20 hours/week)', 'Casual/intermittent work', 'Prefer not to say'],
      },
      {
        name: 'currentWorkAmount', type: 'select', col: 6, label: 'How much work are you currently getting from Dash?',
        placeholder: 'How much work you currently receive',
        options: ['Full-time', 'Part-time (20-30 hours)', 'Part-time (<20 hours)', 'Casual/intermittent, Nothing', 'Prefer not to say'],
      },
      {
        name: 'projectInterests', type: 'select', col: 6, label: 'What types of projects or work interest you?', placeholder: 'Type of projects/work',
        options: ['Data collection, In-car technologies', 'Linguistics, Search evaluations', 'Social media', 'Transcription', 'Translation', 'Web research', 'Not sure', 'Prefer not to say'],
      },
      {
        name: 'helpedInGettingWork', type: 'radio', col: 6, label: 'Has your work with Dash helped you secure other employment opportunities?',
        options: yes_no,
      },
      {
        name: 'workSpace', type: 'radio', col: 6, label: 'Where do you typically work when doing tasks for Dash?',
        options: [['home_office', 'Home-office'], ['shared_workspace', 'Shared workspace']],
      },
      {
        name: 'incentives', type: 'select', col: 6, label: 'What kinds of incentives or rewards would you like to receive for your work with Dash?',
        placeholder: 'Type of incentives/rewards', options: ['Charity donations', 'Gift cards', 'Monetary', 'Other'],
      },
      {
        name: 'homeOfficeHours', type: 'select', col: 12,
        label: 'If you use a home office, approximately how many hours per month do you spend there working for Dash?',
        placeholder: 'Hours per month', options: ['Less than 10', '10-50', '50-100', '100-200', '200-500', '500+ hours per month'],
      },
    ],
  },
  {
    key: 'languages',
    tab: 'Languages',
    title: 'STEP 02: Languages',
    intro: 'Select your native language and add other languages that you speak',
    fields: [
      { name: 'primaryLanguage', type: 'language', col: 12, label: 'Primary languages you speak at home', required: true },
      { name: 'language', type: 'languages', col: 12, label: 'Known languages', required: true, onUser: true },
      { name: 'languagePairs', type: 'languagePairs', col: 12, label: 'Translation language pairs', required: true },
    ],
  },
  {
    key: 'location',
    tab: 'Location',
    title: 'STEP 03: Location',
    intro: 'Please enter your full address information .',
    fields: [
      {
        name: 'residencyYears', type: 'select', col: 12, label: 'Residency History', placeholder: 'Select Years',
        hint: 'How many years have you lived in your current country of residence?',
        options: [['1', '1 Years'], ['2', '2 Years'], ['3', '3 Years'], ['4', '4 Years'], ['5', '5+ Years']],
      },
      { name: 'transportation', type: 'radio', col: 12, label: 'Do you own any vehicle?', options: YES_NO },
      {
        name: 'transportModes', type: 'checkboxes', col: 12, showIf: ['transportation', 'Yes'],
        label: 'If you answered "Yes" to owning a vehicle, which of the following do you own?',
        options: ['CAR', 'MOTORBIKE', 'BICYCLE', ['OTHER', 'OTHER, PLEASE SPECIFY']],
      },
    ],
  },
  {
    key: 'education',
    tab: 'Education',
    title: 'STEP 04: Education',
    intro: 'Enter information about your education level .',
    fields: [
      {
        name: 'education', type: 'select', col: 6, label: 'Highest Level of Education', placeholder: 'Select Level of Education',
        options: [
          ['1', 'Online Courses'], ['2', 'Student'], ['3', 'High School Diploma'], ['4', 'Diploma Degree'],
          ['5', "Associate's Degree"], ['6', "Bachelor's Degree"], ['7', "Master's Degree"], ['8', 'Doctorate (Ph.D.)'],
        ],
      },
      {
        name: 'linguistics', type: 'select', col: 6, label: 'Linguistics Qualification', placeholder: 'Select Qualification',
        options: [['1', 'Diploma - Studying'], ['2', 'Diploma - Completed'], ['3', 'None']],
      },
    ],
  },
  {
    key: 'technology',
    tab: 'Technologies & Communication',
    title: 'STEP 05: Work Experience',
    fields: [
      {
        name: 'device', type: 'checkboxes', col: 12, label: 'What tablet device brand do you own?', other: 'otherTabletBrandSpecified',
        options: ["I DON'T OWN/ USE A TABLET DEVICE", 'AMAZON', 'APPLE', 'ASUS', 'GOOGLE', 'HUAWEI', 'LENOVO', 'MICROSOFT', 'SAMSUNG', 'OTHER'],
      },
      {
        name: 'os', type: 'checkboxes', col: 12, label: 'Which mobile operating system do you own?', other: 'otherOSSpecified',
        options: ["I DON'T OWN/ USE A MOBILE DEVICE", 'APPLE IOS', 'ANDROID', 'WINDOWS', 'BLACKBERRY', 'PALM', 'SYMBIAN', 'WEB', 'OTHER'],
      },
      {
        name: 'mobileBrand', type: 'checkboxes', col: 12, label: 'Which mobile brand do you currently own?', other: 'otherMobileBrandSpecified',
        options: ['ALCATEL-LUCENT', 'APPLE', 'ASUS', 'GOOGLE', 'HONOR', 'HTC', 'HUAWEI', 'LG', 'MOTOROLA', 'NOKIA', 'ONEPLUS', 'OPPO', 'PANASONIC', 'SAMSUNG', 'SONY', 'TECNO', 'VIVO', 'XIAOMI', 'ZTE', 'OTHER'],
      },
      { name: 'bluetoothAccess', type: 'radio', col: 6, label: 'Do you own Bluetooth?', options: yes_no },
      {
        name: 'headset', type: 'radio', col: 12, label: 'Do you own any of the following headset devices?',
        options: ['Single-earpiece (mono)', 'Double-earpiece (mono to both ears)', 'Double-earpiece (stereo)', ['Other', 'Other, please specify'], 'I do not own a headset device'],
      },
      { name: 'webcam', type: 'radio', col: 6, label: 'Do you own a webcam?', options: YES_NO },
      { name: 'gamingDevice', type: 'radio', col: 6, label: 'Do you own a gaming device? (e.g., Xbox, Nintendo, PlayStation, etc.)', options: YES_NO },
      { name: 'vrHeadset', type: 'radio', col: 6, label: 'Do you own a VR (Virtual Reality) headset?', options: YES_NO },
      { name: 'arGlasses', type: 'radio', col: 6, label: 'Do you own AR (Augmented Reality) glasses?', options: YES_NO },
      {
        name: 'cameraEquipment', type: 'checkboxes', col: 12, label: 'Which camera equipment do you own?',
        options: [
          '360-DEGREE CAMERA', 'ACTION/ GOPRO CAMERA', 'BRIDGE CAMERA', 'COMPACT CAMERA', 'DIGITAL CINE CAMERA', 'DRONE', 'DSLR CAMERA',
          'FILM CAMERA', 'INSTANT/ POLAROID CAMERA', 'MEDIUM FORMAT CAMERA', 'MIRRORLESS CAMERA', 'POINT AND SHOOT CAMERA',
          'RUGGED CAMERA', 'SMARTPHONE CAMERA', ['OTHER', 'OTHER, PLEASE SPECIFY'], 'I DO NOT OWN ANY CAMERA EQUIPMENT',
        ],
      },
      { name: 'smartHomeSpeaker', type: 'radio', col: 6, label: 'Do you own a smart home speaker (e.g., Google Home, Amazon Echo, etc.)?', options: YES_NO },
      { name: 'laptopDesktop', type: 'radio', col: 6, label: 'Do you own a laptop or desktop device?', options: YES_NO },
      {
        name: 'deviceBrands', type: 'checkboxes', col: 12, showIf: ['laptopDesktop', 'Yes'],
        label: 'Which brand of desktop and/or laptop device(s) do you own or have access to?',
        options: ['ACER', 'APPLE', 'ASUS', 'DELL', 'GOOGLE', 'HP', 'HUAWEI', 'LENOVO', 'LG', 'MICROSOFT', 'PANASONIC', 'SAMSUNG', 'TOSHIBA', ['OTHER', 'OTHER, PLEASE SPECIFY']],
      },
      {
        name: 'operatingSystems', type: 'checkboxes', col: 12, showIf: ['laptopDesktop', 'Yes'],
        label: 'Which operating system do you use on your primary desktop/laptop device?',
        options: ['CENTOS', 'CHROME', 'DEBIAN', 'DEEPIN', 'FEDORA', 'FREE BSD', 'LINUX', 'MAC OS', 'MS-WINDOWS', 'SOLARIS', 'UBUNTU', 'UNIX', ['OTHER', 'OTHER, PLEASE SPECIFY']],
      },
      { name: 'voiceAssistant', type: 'radio', col: 12, label: "Do you use your mobile device's voice assistant?", options: YES_NO },
      { name: 'experienceTranscription', type: 'check', col: 12, label: 'I have work experience in transcribing audio or annotating data.' },
      { name: 'experienceProofreading', type: 'check', col: 12, label: 'I have work experience in proofreading.' },
      { name: 'experienceSearchEngineEvaluator', type: 'check', col: 12, label: 'I am currently working as a search engine evaluator.' },
    ],
  },
  {
    key: 'personal',
    tab: 'Family & Me',
    title: 'STEP 06: Personal Information',
    fields: [
      {
        name: 'genderIdentity', type: 'radio', col: 12, label: 'How do you identify your gender?',
        options: [
          'Man', 'Woman', 'Non-binary', 'I use a different term',
          'I prefer not to say (choosing this answer may limit the number of projects you can participate in as a data contributor)',
        ],
      },
      { name: 'bornCity', type: 'text', col: 6, label: 'What is your city of birth?' },
      { name: 'stateProvince', type: 'text', col: 6, label: 'In which state/province were you born?' },
      { name: 'countryOfBirth', type: 'select', col: 6, label: 'What is your country of birth?', placeholder: 'Select a country', options: 'countries' },
      { name: 'date', type: 'date', col: 6, label: 'What is your date of birth?' },
      {
        name: 'raceAndEthnicity', type: 'select', col: 12, label: 'Which of the following best describes your race and ethnicity?',
        placeholder: 'Select an ethnicity',
        options: [
          'Chinese', 'Indian', 'Pakistani', 'Bangladeshi', 'Nepali', ['Arab', 'Arab (Middle Eastern)'],
          ['European', 'European (British, French, German, Italian, Russian, Spanish)'], 'Sub-Saharan African', 'Malay',
          'Indonesian', 'Filipino', 'Japanese', 'Korean', 'Vietnamese', 'Thai', 'Persian', 'Turkish', 'Kurd', 'Jewish',
          'Native American', ['Maori', 'Maori (indigenous people of New Zealand)'], 'Pacific Islanders', 'Inuit',
          ['Romani', 'Romani (Gypsies)'], ['Hispanic/Latino', 'Hispanic/Latino (Mexican, Colombian, Cuban)'], 'Indigenous Australians',
        ],
      },
      { name: 'children', type: 'radio', col: 6, label: 'Do you have any children?', options: YES_NO },
      { name: 'hasPet', type: 'radio', col: 6, label: 'Do you have any household pets?', options: yes_no },
      {
        name: 'community', type: 'radio', col: 12, label: 'What type of community do you live in?',
        options: ['Large city', 'Town or peri-urban area', 'Rural area', 'Prefer not to answer'],
      },
      {
        name: 'firstGenerationCollege', type: 'radio', col: 12, label: 'Are you a first-generation college/university student or graduate?',
        options: ['Yes', 'No', 'Prefer not to answer'],
      },
    ],
  },
];

/** Every field the API accepts (incl. the income sub-fields and "please specify" texts). */
export function allFields() {
  const out = [];
  for (const step of COMPLETE_PROFILE_STEPS) {
    for (const f of step.fields) {
      out.push(f);
      if (f.type === 'income') {
        out.push({ name: f.currencyField, type: 'select', options: f.currencies });
        out.push({ name: f.periodField, type: 'select', options: f.periods });
      }
      if (f.other) out.push({ name: f.other, type: 'text' });
    }
  }
  return out;
}

export const optionValue = (o) => (Array.isArray(o) ? o[0] : o);
