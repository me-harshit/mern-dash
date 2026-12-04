import { env } from '../config/env.js';
import { sendMail, notificationMail } from '../utils/mailer.js';
import { signEmailVerifyToken } from '../utils/jwt.js';

// Laravel's default VerifyEmail notification wording.
export function sendVerificationEmail(user) {
  const url = `${env.appUrl}/verify-email/${signEmailVerifyToken(user)}`;
  const mail = notificationMail({
    subject: 'Verify Email Address',
    introLines: ['Please click the button below to verify your email address.'],
    action: { text: 'Verify Email Address', url },
    outroLines: ['If you did not create an account, no further action is required.'],
  });
  return sendMail({ to: user.email, ...mail });
}

// Laravel's default ResetPassword notification wording (60-minute expiry).
export function sendPasswordResetEmail(email, token) {
  const url = `${env.appUrl}/reset-password/${token}?email=${encodeURIComponent(email)}`;
  const mail = notificationMail({
    subject: 'Reset Password Notification',
    introLines: ['You are receiving this email because we received a password reset request for your account.'],
    action: { text: 'Reset Password', url },
    outroLines: [
      'This password reset link will expire in 60 minutes.',
      'If you did not request a password reset, no further action is required.',
    ],
  });
  return sendMail({ to: email, ...mail });
}
