import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { User } from '../models/User.js';
import { DonorOtp, type DonorOtpChannel } from '../models/DonorOtp.js';
import { DonorEmailOtp } from '../models/DonorEmailOtp.js';
import { Notification } from '../models/Operations.js';
import { AppError } from '../middleware/errorHandler.js';
import { signToken } from '../middleware/auth.js';
import { toApiDoc } from '../utils/serializers.js';
import { env } from '../config/env.js';
import { sendWhatsApp, sendDonorEmail } from './integrations.service.js';
import { verifyGoogleIdToken } from './googleAuth.service.js';
import {
  isPlaceholderDonorEmail,
  isValidDonorEmail,
  normalizeDonorEmail,
} from '../utils/donorEmail.js';
import { emailUnsentReceiptsForDonor } from './receiptEmail.service.js';
import {
  notifyDonorWelcome,
  notifyDonorAccountSecurity,
} from './donorNotification.service.js';

export function normalizePhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

export interface DonorOtpRequestInput {
  channel?: DonorOtpChannel;
  phone?: string;
  email?: string;
  name?: string;
}

export interface DonorOtpVerifyInput {
  channel?: DonorOtpChannel;
  phone?: string;
  email?: string;
  otp: string;
}

function resolveOtpChannel(input: {
  channel?: DonorOtpChannel;
  phone?: string;
  email?: string;
}): DonorOtpChannel {
  if (input.channel) {
    if (!['whatsapp', 'email', 'both'].includes(input.channel)) {
      throw new AppError('Invalid OTP channel. Choose whatsapp, email, or both.', 400);
    }
    return input.channel;
  }
  const hasPhone = Boolean(input.phone?.trim());
  const hasEmail = Boolean(input.email?.trim());
  if (hasPhone && hasEmail) return 'both';
  if (hasEmail) return 'email';
  return 'whatsapp';
}

function buildOtpIdentifier(
  channel: DonorOtpChannel,
  normalizedPhone?: string,
  normalizedEmail?: string,
): string {
  if (channel === 'whatsapp') return `wa:${normalizedPhone}`;
  if (channel === 'email') return `email:${normalizedEmail}`;
  return `both:${normalizedPhone}:${normalizedEmail}`;
}

export async function requestDonorOtp(
  inputOrPhone: string | DonorOtpRequestInput,
  legacyName?: string,
) {
  const input: DonorOtpRequestInput =
    typeof inputOrPhone === 'string'
      ? { channel: 'whatsapp', phone: inputOrPhone, name: legacyName }
      : inputOrPhone;

  const channel = resolveOtpChannel(input);
  const needsWhatsApp = channel === 'whatsapp' || channel === 'both';
  const needsEmail = channel === 'email' || channel === 'both';

  let normalizedPhone: string | undefined;
  let normalizedEmail: string | undefined;

  if (needsWhatsApp) {
    normalizedPhone = normalizePhone(input.phone || '');
    if (normalizedPhone.length < 10) {
      throw new AppError('Please enter a valid 10-digit WhatsApp number', 400);
    }
  }

  if (needsEmail) {
    normalizedEmail = normalizeDonorEmail(input.email || '');
    if (!isValidDonorEmail(normalizedEmail)) {
      throw new AppError('Please enter a valid email address', 400);
    }
  }

  const [phoneUser, emailUser] = await Promise.all([
    normalizedPhone ? User.findOne({ phone: normalizedPhone }).select('_id role status').lean() : null,
    normalizedEmail ? User.findOne({ email: normalizedEmail }).select('_id role status').lean() : null,
  ]);

  if (phoneUser && phoneUser.role !== 'donor') {
    throw new AppError('This mobile number belongs to a staff account. Please sign in through the Staff CRM portal.', 403);
  }
  if (emailUser && emailUser.role !== 'donor') {
    throw new AppError('This email belongs to a staff account. Please sign in through the Staff CRM portal.', 403);
  }
  if (phoneUser?.status === 'inactive' || emailUser?.status === 'inactive') {
    throw new AppError('This account is inactive. Contact the administrator.', 403);
  }
  if (phoneUser && emailUser && phoneUser._id !== emailUser._id) {
    throw new AppError(
      'This WhatsApp number and email are linked to different donor accounts. Please sign in with one of them.',
      409,
    );
  }

  const code = String(Math.floor(100000 + Math.random() * 900000));
  const codeHash = await bcrypt.hash(code, 10);
  const identifier = buildOtpIdentifier(channel, normalizedPhone, normalizedEmail);

  await DonorOtp.findOneAndUpdate(
    { identifier },
    {
      identifier,
      channel,
      phone: normalizedPhone,
      email: normalizedEmail,
      name: input.name?.trim() || undefined,
      code_hash: codeHash,
      expires_at: new Date(Date.now() + 10 * 60 * 1000),
      attempts: 0,
    },
    { upsert: true, new: true },
  );

  const deliveredChannels: Array<'whatsapp' | 'email'> = [];
  const deliveryErrors: string[] = [];

  const sendJobs: Promise<void>[] = [];

  if (needsWhatsApp && normalizedPhone) {
    sendJobs.push(
      (async () => {
        if (!env.askevaToken && !env.watiAccessToken) {
          deliveryErrors.push('WhatsApp service is not configured');
          return;
        }
        try {
          await sendWhatsApp(
            normalizedPhone!,
            `Your Chellamuthu Connect login code is ${code}. Valid for 10 minutes.`,
            env.askevaOtpTemplate || 'otp_login',
          );
          deliveredChannels.push('whatsapp');
        } catch (err) {
          console.warn('WhatsApp OTP delivery failed:', err);
          deliveryErrors.push('WhatsApp');
        }
      })(),
    );
  }

  if (needsEmail && normalizedEmail) {
    sendJobs.push(
      (async () => {
        if (!env.gmailUser || !env.gmailAppPassword) {
          deliveryErrors.push('Email service is not configured');
          return;
        }
        const recipientName = input.name?.trim() || 'Donor';
        const subject = 'Your login code — MS Chellamuthu Trust';
        const html = `
          <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;color:#222;">
            <p>Dear ${recipientName},</p>
            <p>Your one-time verification code for <strong>MS Chellamuthu Trust Donor Portal</strong> is:</p>
            <p style="font-size:28px;font-weight:700;letter-spacing:6px;margin:20px 0;color:#ff6633;">${code}</p>
            <p>This code is valid for 10 minutes. For your security, please do not share it with anyone.</p>
            <p style="margin-top:24px;color:#666;font-size:13px;">Warm regards,<br/>M.S. Chellamuthu Trust and Research Foundation</p>
          </div>
        `;
        const text = `Your MS Chellamuthu Trust login code is ${code}. Valid for 10 minutes. Do not share this code.`;
        try {
          await sendDonorEmail(normalizedEmail!, subject, html, text);
          deliveredChannels.push('email');
        } catch (err) {
          console.warn('Email OTP delivery failed:', err);
          deliveryErrors.push('Email');
        }
      })(),
    );
  }

  await Promise.all(sendJobs);

  if (deliveredChannels.length === 0 && !env.showDevOtp) {
    throw new AppError(
      channel === 'email'
        ? 'Could not send OTP email. Please try again later.'
        : channel === 'whatsapp'
          ? 'Could not send WhatsApp OTP. Please check your WhatsApp number or try Email OTP.'
          : 'Could not send OTP to WhatsApp or Email. Please try again later.',
      502,
    );
  }

  let message = 'OTP sent';
  if (deliveredChannels.includes('whatsapp') && deliveredChannels.includes('email')) {
    message = 'OTP sent to your WhatsApp and Email';
  } else if (deliveredChannels.includes('whatsapp')) {
    message =
      channel === 'both'
        ? 'OTP sent to your WhatsApp (Email delivery unavailable)'
        : 'OTP sent to your WhatsApp number';
  } else if (deliveredChannels.includes('email')) {
    message =
      channel === 'both'
        ? 'OTP sent to your Email (WhatsApp delivery unavailable)'
        : 'OTP sent to your email address';
  } else if (env.showDevOtp) {
    message =
      channel === 'email'
        ? 'OTP generated for your email (dev mode)'
        : channel === 'both'
          ? 'OTP generated for WhatsApp & Email (dev mode)'
          : 'OTP generated for your WhatsApp number (dev mode)';
  }

  return {
    success: true,
    channel,
    delivered_channels: deliveredChannels,
    message,
    ...(env.showDevOtp ? { devOtp: code } : {}),
  };
}

export async function verifyDonorOtp(
  inputOrPhone: string | DonorOtpVerifyInput,
  legacyOtp?: string,
) {
  const input: DonorOtpVerifyInput =
    typeof inputOrPhone === 'string'
      ? { channel: 'whatsapp', phone: inputOrPhone, otp: legacyOtp || '' }
      : inputOrPhone;

  const channel = resolveOtpChannel(input);
  const normalizedPhone = input.phone ? normalizePhone(input.phone) : undefined;
  const normalizedEmail = input.email ? normalizeDonorEmail(input.email) : undefined;
  const identifier = buildOtpIdentifier(channel, normalizedPhone, normalizedEmail);

  const record = await DonorOtp.findOne({ identifier }).select('+code_hash');
  if (!record) throw new AppError('OTP expired or not found. Please request a new code.', 400);
  if (record.expires_at < new Date()) {
    await DonorOtp.deleteOne({ _id: record._id });
    throw new AppError('OTP has expired. Please request a new code.', 400);
  }
  if (record.attempts >= 5) throw new AppError('Too many attempts. Please request a new code.', 429);

  const valid = await bcrypt.compare(input.otp.trim(), record.code_hash);
  if (!valid) {
    record.attempts += 1;
    await record.save();
    throw new AppError('Invalid OTP. Please try again.', 401);
  }

  await DonorOtp.deleteOne({ _id: record._id });

  const verifiedPhone = record.phone || normalizedPhone;
  const verifiedEmail = record.email || normalizedEmail;

  const [phoneUser, emailUser] = await Promise.all([
    verifiedPhone ? User.findOne({ phone: verifiedPhone }) : null,
    verifiedEmail ? User.findOne({ email: verifiedEmail }) : null,
  ]);

  if (phoneUser && phoneUser.role !== 'donor') {
    throw new AppError('This mobile number belongs to a staff account. Please sign in through the Staff CRM portal.', 403);
  }
  if (emailUser && emailUser.role !== 'donor') {
    throw new AppError('This email belongs to a staff account. Please sign in through the Staff CRM portal.', 403);
  }
  if (phoneUser && emailUser && phoneUser._id !== emailUser._id) {
    throw new AppError(
      'This WhatsApp number and email are linked to different donor accounts. Please sign in with one of them.',
      409,
    );
  }

  let user = phoneUser || emailUser;
  const isNewUser = !user;
  let emailNewlyVerified = false;

  if (!user) {
    const passwordHash = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 12);
    const defaultName =
      record.name?.trim() ||
      (verifiedEmail ? verifiedEmail.split('@')[0] : 'Donor');
    user = await User.create({
      name: defaultName,
      ...(verifiedPhone ? { phone: verifiedPhone } : {}),
      ...(verifiedEmail ? { email: verifiedEmail } : {}),
      passwordHash,
      role: 'donor',
      status: 'active',
      donor_category: 'public',
      email_verified: Boolean(verifiedEmail),
      ...(verifiedEmail ? { email_verified_at: new Date() } : {}),
    });
  } else {
    if (user.status === 'inactive') {
      throw new AppError('This account is inactive. Contact the administrator.', 403);
    }
    if (verifiedPhone && !user.phone) {
      user.phone = verifiedPhone;
    }
    if (verifiedEmail) {
      if (!user.email || isPlaceholderDonorEmail(user.email)) {
        user.email = verifiedEmail;
      }
      if (!user.email_verified) {
        user.email_verified = true;
        user.email_verified_at = new Date();
        emailNewlyVerified = true;
      }
    }
    await user.save();
  }

  if (isNewUser) {
    await notifyDonorWelcome(user._id, user.name);
  }

  if (emailNewlyVerified) {
    try {
      await emailUnsentReceiptsForDonor(user._id);
    } catch (err) {
      console.warn('Failed to email unsent receipts after email OTP login:', err);
    }
  }

  const token = signToken(user);
  return { user: toApiDoc(user), token, isNewUser };
}

export async function loginDonorWithGoogle(credential: string) {
  const googleProfile = await verifyGoogleIdToken(credential);
  const normalizedEmail = normalizeDonorEmail(googleProfile.email);

  let user = await User.findOne({
    $or: [{ google_id: googleProfile.sub }, { email: normalizedEmail }],
  });

  if (user && user.role !== 'donor') {
    throw new AppError(
      'This Google account belongs to a staff user. Please sign in through the Staff CRM portal.',
      403,
    );
  }
  if (user && user.status === 'inactive') {
    throw new AppError('This account is inactive. Contact the administrator.', 403);
  }

  const isNewUser = !user;
  let emailNewlyVerified = false;

  if (!user) {
    const passwordHash = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 12);
    user = await User.create({
      name: googleProfile.name || normalizedEmail.split('@')[0] || 'Donor',
      email: normalizedEmail,
      google_id: googleProfile.sub,
      avatar_url: googleProfile.picture,
      passwordHash,
      role: 'donor',
      status: 'active',
      donor_category: 'public',
      email_verified: true,
      email_verified_at: new Date(),
    });
  } else {
    if (!user.google_id) user.google_id = googleProfile.sub;
    if (!user.email || isPlaceholderDonorEmail(user.email)) {
      user.email = normalizedEmail;
    }
    if (!user.email_verified) {
      user.email_verified = true;
      user.email_verified_at = new Date();
      emailNewlyVerified = true;
    }
    if (!user.avatar_url && googleProfile.picture) {
      user.avatar_url = googleProfile.picture;
    }
    if ((!user.name || user.name === 'Donor') && googleProfile.name) {
      user.name = googleProfile.name;
    }
    await user.save();
  }

  if (isNewUser) {
    await notifyDonorWelcome(user._id, user.name);
  }

  if (emailNewlyVerified) {
    try {
      await emailUnsentReceiptsForDonor(user._id);
    } catch (err) {
      console.warn('Failed to email unsent receipts after Google sign-in:', err);
    }
  }

  const token = signToken(user);
  return { user: toApiDoc(user), token, isNewUser };
}

export async function requestDonorEmailOtp(userId: string, email: string) {
  const normalized = normalizeDonorEmail(email);
  if (!isValidDonorEmail(normalized)) {
    throw new AppError('Please enter a valid email address', 400);
  }

  const user = await User.findById(userId);
  if (!user) throw new AppError('User not found', 404);
  if (user.role !== 'donor') throw new AppError('Email verification is only for donor accounts', 403);

  const existing = await User.findOne({
    email: normalized,
    _id: { $ne: userId },
  }).lean();
  if (existing) throw new AppError('This email is already registered to another account', 409);

  const code = String(Math.floor(100000 + Math.random() * 900000));
  const codeHash = await bcrypt.hash(code, 10);

  await DonorEmailOtp.findOneAndUpdate(
    { user_id: userId },
    {
      email: normalized,
      code_hash: codeHash,
      expires_at: new Date(Date.now() + 15 * 60 * 1000),
      attempts: 0,
    },
    { upsert: true, new: true },
  );

  const subject = 'Verify your email — MS Chellamuthu Trust';
  const html = `
    <p>Dear ${user.name || 'Donor'},</p>
    <p>Your verification code is:</p>
    <p style="font-size:24px;font-weight:bold;letter-spacing:4px;">${code}</p>
    <p>This code is valid for 15 minutes.</p>
    <p>If you did not request this, you can ignore this email.</p>
    <p>Warm regards,<br/>MS Chellamuthu Trust</p>
  `;
  const text = `Your Chellamuthu Connect email verification code is ${code}. Valid for 15 minutes.`;

  const gmailConfigured = Boolean(env.gmailUser && env.gmailAppPassword);
  if (gmailConfigured) {
    try {
      await sendDonorEmail(normalized, subject, html, text);
    } catch (err) {
      if (env.showDevOtp) {
        console.warn('Email OTP delivery failed (dev mode):', err);
      } else {
        throw new AppError('Could not send verification email. Please try again later.', 502);
      }
    }
  } else if (!env.showDevOtp) {
    throw new AppError('Could not send verification email. Please try again later.', 502);
  }

  return {
    success: true,
    message: 'Verification code sent to your email',
    ...(env.showDevOtp ? { devOtp: code } : {}),
  };
}

export async function verifyDonorEmailOtp(userId: string, email: string, otp: string) {
  const normalized = normalizeDonorEmail(email);
  if (!isValidDonorEmail(normalized)) {
    throw new AppError('Please enter a valid email address', 400);
  }

  const record = await DonorEmailOtp.findOne({ user_id: userId }).select('+code_hash');
  if (!record) throw new AppError('Verification code expired or not found. Please request a new code.', 400);
  if (record.email !== normalized) {
    throw new AppError('Email does not match the pending verification request', 400);
  }
  if (record.expires_at < new Date()) {
    await DonorEmailOtp.deleteOne({ _id: record._id });
    throw new AppError('Verification code has expired. Please request a new code.', 400);
  }
  if (record.attempts >= 5) {
    throw new AppError('Too many attempts. Please request a new code.', 429);
  }

  const valid = await bcrypt.compare(otp, record.code_hash);
  if (!valid) {
    record.attempts += 1;
    await record.save();
    throw new AppError('Invalid verification code. Please try again.', 401);
  }

  const existing = await User.findOne({ email: normalized, _id: { $ne: userId } });
  if (existing) throw new AppError('This email is already registered to another account', 409);

  await DonorEmailOtp.deleteOne({ _id: record._id });

  const user = await User.findByIdAndUpdate(
    userId,
    {
      email: normalized,
      email_verified: true,
      email_verified_at: new Date(),
    },
    { new: true },
  );
  if (!user) throw new AppError('User not found', 404);

  let receiptsEmailed = 0;
  try {
    receiptsEmailed = await emailUnsentReceiptsForDonor(userId);
  } catch (err) {
    console.warn('Failed to email unsent receipts after verification:', err);
  }

  return { success: true, user: toApiDoc(user), receipts_emailed: receiptsEmailed };
}

export function sanitizeDonorProfileUpdate(body: Record<string, unknown>): Record<string, unknown> {
  const data = { ...body };
  delete data.email;
  delete data.email_verified;
  delete data.email_verified_at;
  delete data.passwordHash;
  delete data.role;
  delete data.resetToken;
  delete data.resetTokenExpiry;
  return data;
}

export function serializeUserForClient(user: unknown) {
  const doc = toApiDoc(user as never);
  if (!doc) return null;
  if (isPlaceholderDonorEmail(doc.email as string | undefined)) {
    doc.email = null;
    doc.email_verified = false;
  }
  return doc;
}

export async function registerUser(name: string, email: string, password: string, role = 'donor') {
  const existing = await User.findOne({ email: email.toLowerCase() });
  if (existing) throw new AppError('This email is already registered. Please sign in instead.');
  const passwordHash = await bcrypt.hash(password, 12);
  const user = await User.create({ name: name.trim(), email: email.toLowerCase().trim(), passwordHash, role, email_verified: true, email_verified_at: new Date() });
  if (role === 'donor') {
    await notifyDonorWelcome(user._id, user.name);
  }
  const token = signToken(user);
  return { user: toApiDoc(user), token, requiresEmailConfirmation: false };
}

export async function loginUser(email: string, password: string) {
  const user = await User.findOne({ email: email.toLowerCase().trim() }).select('+passwordHash');
  if (!user) throw new AppError('Invalid email or password', 401);
  if (user.status === 'inactive') {
    throw new AppError('This account is inactive. Contact the administrator.', 403);
  }
  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) throw new AppError('Invalid email or password', 401);
  const token = signToken(user);
  return { user: toApiDoc(user), token };
}

export async function createUserByAdmin(data: Record<string, unknown>, _adminId: string) {
  const { normalizeDonorTypeLabel, frequencyForDonorType } = await import('../utils/donorType.js');
  const emailRaw = data.email != null ? String(data.email).toLowerCase().trim() : '';
  const email = emailRaw || undefined;
  if (email) {
    const existing = await User.findOne({ email });
    if (existing) throw new AppError('User with this email already exists');
  }
  const pan = data.pan_number ? String(data.pan_number).toUpperCase().trim() : undefined;
  const aadhar = data.aadhar_number ? String(data.aadhar_number).replace(/\D/g, '') : undefined;
  if (pan) {
    const panDup = await User.findOne({ pan_number: pan });
    if (panDup) throw new AppError('A donor with this PAN number already exists');
  }
  if (aadhar) {
    const aadharDup = await User.findOne({ aadhar_number: aadhar });
    if (aadharDup) throw new AppError('A donor with this Aadhaar number already exists');
  }
  const donorCategory =
    normalizeDonorTypeLabel(data.donor_category != null ? String(data.donor_category) : '') ||
    (data.donor_category as string | undefined);
  const password = data.password ? String(data.password) : `Temp${Date.now().toString(36)}!`;
  const passwordHash = await bcrypt.hash(password, 12);
  const user = await User.create({
    email,
    passwordHash,
    name: String(data.name),
    role: data.role || 'donor',
    email_verified: Boolean(email) && !email?.endsWith('@walkin.local'),
    email_verified_at: email && !email.endsWith('@walkin.local') ? new Date() : undefined,
    phone: data.phone,
    trust_id: data.trust_id,
    home_id: data.home_id,
    organization: data.organization,
    donor_category: donorCategory,
    donor_frequency:
      data.donor_frequency ||
      (donorCategory && ['regular_annual', 'regular_monthly', 'new_donor', 'csr_regular', 'csr_new', 'corpus'].includes(String(donorCategory))
        ? frequencyForDonorType(donorCategory as any)
        : undefined),
    title: data.title,
    address: data.address,
    city: data.city,
    state: data.state,
    pincode: data.pincode,
    pan_number: pan,
    aadhar_number: aadhar,
    requires_80g: data.requires_80g,
    notes: data.notes,
    working_sector: data.working_sector,
    designation: data.designation,
    donor_type: data.donor_type,
    religion: data.religion,
    referred_by: data.referred_by,
    employee_code: data.employee_code,
  });
  return { success: true, user_id: user.id, email: user.email, message: 'User created successfully' };
}

export async function resetUserPassword(userId: string, password?: string, email?: string) {
  const user = await User.findById(userId);
  if (!user) throw new AppError('User not found', 404);
  if (!password || String(password).length < 8) {
    throw new AppError('Password must be at least 8 characters', 400);
  }
  user.passwordHash = await bcrypt.hash(password, 12);
  if (email) {
    const normalized = email.toLowerCase().trim();
    const existing = await User.findOne({ email: normalized, _id: { $ne: userId } });
    if (existing) throw new AppError('This email is already registered', 409);
    user.email = normalized;
  }
  await user.save();
  if (user.role === 'donor') {
    await notifyDonorAccountSecurity(user._id, 'Your account password was updated by an administrator.');
  }
  return { success: true };
}

export async function deleteStaff(userId: string) {
  const user = await User.findById(userId);
  if (!user) throw new AppError('User not found', 404);
  if (user.role === 'donor') {
    throw new AppError('Use delete-donor for donor accounts', 400);
  }
  if (user.role === 'super_admin') {
    const count = await User.countDocuments({ role: 'super_admin' });
    if (count <= 1) throw new AppError('Cannot delete the last super admin', 400);
  }
  const { ProjectAssignment } = await import('../models/ProjectAssignment.js');
  await ProjectAssignment.deleteMany({ user_id: userId });
  await User.findByIdAndDelete(userId);
  return { success: true };
}

export async function requestPasswordReset(email: string) {
  const user = await User.findOne({ email: email.toLowerCase().trim() }).select('+resetToken +resetTokenExpiry');
  if (!user) return { success: true };
  const token = crypto.randomBytes(32).toString('hex');
  user.resetToken = token;
  user.resetTokenExpiry = new Date(Date.now() + 3600000);
  await user.save();
  return { success: true, resetToken: token };
}

export async function resetPasswordWithToken(token: string, password: string) {
  const user = await User.findOne({ resetToken: token, resetTokenExpiry: { $gt: new Date() } }).select('+resetToken +resetTokenExpiry +passwordHash');
  if (!user) throw new AppError('Invalid or expired reset token', 400);
  user.passwordHash = await bcrypt.hash(password, 12);
  user.resetToken = undefined;
  user.resetTokenExpiry = undefined;
  await user.save();
  if (user.role === 'donor') {
    await notifyDonorAccountSecurity(user._id, 'Your password was changed successfully. If you did not make this change, contact the trust office immediately.');
  }
  return { success: true };
}

export async function deleteDonor(donorId: string) {
  const { Donation, DonationPayment } = await import('../models/Operations.js');
  const { FoodSlot } = await import('../models/Finance.js');
  const { KindDonation, CorpusFundContribution } = await import('../models/Finance.js');
  const { Task } = await import('../models/Operations.js');

  const donations = await Donation.find({ donor_id: donorId }).select('_id');
  const donationIds = donations.map((d) => d.id);
  if (donationIds.length) await DonationPayment.deleteMany({ donation_id: { $in: donationIds } });
  await Donation.deleteMany({ donor_id: donorId });
  await FoodSlot.deleteMany({ donor_id: donorId });
  await CorpusFundContribution.deleteMany({ donor_id: donorId });
  await KindDonation.deleteMany({ donor_id: donorId });
  await Notification.deleteMany({ user_id: donorId });
  await Task.deleteMany({ related_donor_id: donorId });
  await User.findByIdAndDelete(donorId);
  return { success: true };
}

export async function notifyTaskAssigned(userId: string, taskTitle: string) {
  await Notification.create({
    user_id: userId,
    type: 'task_assigned',
    title: 'New Task Assigned',
    message: `You have been assigned a new task: ${taskTitle}`,
  });
}
