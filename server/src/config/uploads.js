import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import multer from 'multer';

// server/uploads — served at /uploads (same URL layout as the legacy public/uploads folder).
export const UPLOAD_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../uploads');

const USER_PHOTOS = path.join(UPLOAD_ROOT, 'img/users');
fs.mkdirSync(USER_PHOTOS, { recursive: true });

// legacy Str::random(20)
const random20 = () => crypto.randomBytes(15).toString('base64url').replace(/[-_]/g, 'x').slice(0, 20);

// legacy validation: image|mimes:jpeg,png,jpg,gif|max:5048 (KB)
export const profilePhotoUpload = multer({
  storage: multer.diskStorage({
    destination: USER_PHOTOS,
    filename: (req, file, cb) => {
      const ext = (path.extname(file.originalname) || '.jpg').toLowerCase();
      cb(null, `${random20()}${ext}`);
    },
  }),
  limits: { fileSize: 5048 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = /^image\/(jpeg|png|gif)$/.test(file.mimetype) && /\.(jpe?g|png|gif)$/i.test(file.originalname);
    if (ok) return cb(null, true);
    const err = new multer.MulterError('LIMIT_UNEXPECTED_FILE', 'profilePhoto');
    err.message = 'The profile photo must be a file of type: jpeg, png, jpg, gif.';
    cb(err);
  },
}).single('profilePhoto');

// server/storage — PRIVATE files (never served by express.static): payout invoices.
export const STORAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../storage');
const PAYOUT_INVOICES = path.join(STORAGE_ROOT, 'invoice');
fs.mkdirSync(PAYOUT_INVOICES, { recursive: true });

// legacy payoutsStore: pdfFile required|mimes:pdf|max:2048 (KB). Kept in memory so nothing is written
// unless the payout request is valid; the controller checks the %PDF header and saves it.
export const payoutInvoiceUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2048 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype === 'application/pdf' && /\.pdf$/i.test(file.originalname)) return cb(null, true);
    const err = new multer.MulterError('LIMIT_UNEXPECTED_FILE', 'pdfFile');
    err.message = 'The pdf file must be a file of type: pdf.';
    cb(err);
  },
}).single('pdfFile');

/** Save a validated payout invoice; returns the legacy-style relative path ("invoice/invoice_<ts>_<rand>.pdf"). */
export function savePayoutInvoice(buffer) {
  const name = `invoice_${Math.floor(Date.now() / 1000)}_${crypto.randomBytes(4).toString('hex')}.pdf`;
  fs.writeFileSync(path.join(PAYOUT_INVOICES, name), buffer);
  return `invoice/${name}`;
}

// Assessment answer files (voice / video recordings, file uploads) — kept in memory, then sent to S3 / local storage.
export const answerFileUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024 * 1024, files: 1 } }).single('file');

// Admin → Finance → Upload invoices: a CSV (legacy invoices_store "csv" field), parsed in memory, never saved.
export const invoiceCsvUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (/\.csv$/i.test(file.originalname)) return cb(null, true);
    const err = new multer.MulterError('LIMIT_UNEXPECTED_FILE', 'csv');
    err.message = 'The csv must be a file of type: csv.';
    cb(err);
  },
}).single('csv');

// Admin → Read Aloud prompts: a CSV of prompts (name,text), parsed in memory, never saved. Big scripts: up to 10 MB.
export const promptCsvUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (/\.(csv|txt)$/i.test(file.originalname)) return cb(null, true);
    const err = new multer.MulterError('LIMIT_UNEXPECTED_FILE', 'prompts');
    err.message = 'Choose a .csv (or .txt) file.';
    cb(err);
  },
}).single('prompts');
