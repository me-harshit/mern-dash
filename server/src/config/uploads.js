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
