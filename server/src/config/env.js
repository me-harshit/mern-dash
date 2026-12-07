import dotenv from 'dotenv';

dotenv.config();

function required(key) {
  const val = process.env[key];
  if (!val) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return val;
}

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.PORT || '5000', 10),
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',

  mongoUri: required('MONGO_URI'),
  // scripts: convert:legacy writes here; seed:dev copies from here
  convertTargetDb: process.env.CONVERT_TARGET_DB || 'dash',
  seedPassword: process.env.SEED_PASSWORD || '',
  // "Continue with Google" — OAuth client of the gts.ai "dash" Cloud project
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID || '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
    redirectUri:
      process.env.GOOGLE_REDIRECT_URI || `${process.env.APP_URL || 'http://localhost:5173'}/api/auth/google/callback`,
  },

  jwt: {
    accessSecret: required('JWT_ACCESS_SECRET'),
    refreshSecret: required('JWT_REFRESH_SECRET'),
    accessTtl: process.env.JWT_ACCESS_TTL || '15m',
    refreshTtl: process.env.JWT_REFRESH_TTL || '30d',
  },

  isProd: (process.env.NODE_ENV || 'development') === 'production',

  appName: process.env.APP_NAME || 'Dash GTS',
  // Public URL of the React client — used to build links in emails.
  appUrl: (process.env.APP_URL || process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, ''),
  // Legacy uploads (profile photos, …) that don't exist locally are redirected here.
  legacyAssetUrl: (process.env.LEGACY_ASSET_URL || '').replace(/\/$/, ''),
  emailVerification: (process.env.EMAIL_VERIFICATION || 'enabled') === 'enabled',
  // legacy GENERAL_SETTINGS_SUPPORT_EMAIL — email the user a copy when they open a support ticket
  supportEmail: process.env.SUPPORT_EMAIL === 'enabled',
  defaultCountry: process.env.DEFAULT_COUNTRY || 'India',
  // legacy DEFAULT_SYSTEM_CURRENCY / DEFAULT_SYSTEM_CURRENCY_SYMBOL
  currency: {
    code: process.env.CURRENCY_CODE || 'USD',
    symbol: process.env.CURRENCY_SYMBOL || '$',
  },
  // legacy AWS_* — S3 bucket for user-submitted media (assessment answers)
  s3: {
    bucket: process.env.AWS_BUCKET || '',
    region: process.env.AWS_DEFAULT_REGION || 'ap-south-1',
    key: process.env.AWS_ACCESS_KEY_ID || '',
    secret: process.env.AWS_SECRET_ACCESS_KEY || '',
  },
  answerStorage: process.env.ANSWER_STORAGE || (process.env.AWS_BUCKET ? 's3' : 'local'),
  // Collection uploads (worker files: faces, IDs…) — PRIVATE, served through signed links. local = server/storage/collection
  // (default; tests must use local), s3 = AWS_BUCKET without public ACL (legacy key layout <project>/<user>/<file>).
  collectionStorage: process.env.COLLECTION_STORAGE || 'local',
  // signed file links (img/video src can't send the access token); separate secret, falls back to a derivation of the access secret
  fileLinkSecret: process.env.FILE_LINK_SECRET || '',
  // legacy REFERRAL_USER_PAYMENT_COMMISSION / REFERRAL_USER_PAYMENT_THRESHOLD (live values: 20% / 5)
  referral: {
    commission: Number(process.env.REFERRAL_COMMISSION ?? 20),
    payoutThreshold: Number(process.env.REFERRAL_PAYOUT_THRESHOLD ?? 5),
  },

  mail: {
    driver: process.env.MAIL_DRIVER || 'log', // log | smtp
    host: process.env.MAIL_HOST,
    port: parseInt(process.env.MAIL_PORT || '465', 10),
    username: process.env.MAIL_USERNAME,
    password: process.env.MAIL_PASSWORD,
    encryption: process.env.MAIL_ENCRYPTION || 'ssl', // ssl | tls
    fromAddress: process.env.MAIL_FROM_ADDRESS,
    fromName: process.env.MAIL_FROM_NAME || process.env.APP_NAME || 'Dash GTS',
  },

  recaptcha: {
    enabled: process.env.RECAPTCHA_ENABLED === 'on',
    siteKey: process.env.RECAPTCHA_SITE_KEY || '',
    secretKey: process.env.RECAPTCHA_SECRET_KEY || '',
  },
};
