import mongoose, { Schema } from 'mongoose';
import { v4 as uuidv4 } from 'uuid';

export type UserRole = 'super_admin' | 'admin' | 'employee' | 'warden' | 'donor' | 'finance';

export interface IUser {
  _id: string;
  id: string;
  email?: string;
  passwordHash: string;
  name: string;
  phone?: string;
  avatar_url?: string;
  status: 'active' | 'inactive';
  role: UserRole;
  trust_id?: string;
  home_id?: string;
  organization?: string;
  /** Donor Type keys (legacy field name donor_category). */
  donor_category?:
    | 'regular_annual'
    | 'regular_monthly'
    | 'new_donor'
    | 'csr_regular'
    | 'csr_new'
    | 'corpus'
    | 'monthly'
    | 'yearly'
    | 'public'
    | 'csr';
  title?: 'Mr' | 'Mrs' | 'Ms';
  address?: string;
  city?: string;
  state?: string;
  pincode?: string;
  pan_number?: string;
  aadhar_number?: string;
  requires_80g?: boolean;
  notes?: string;
  working_sector?: 'private' | 'govt' | 'others';
  designation?: string;
  donor_type?: 'indian' | 'nri' | 'foreigner';
  donor_frequency?: 'MONTHLY' | 'ANNUAL' | 'ONE_TIME';
  religion?: string;
  referred_by?: string;
  employee_code?: string;
  email_verified?: boolean;
  email_verified_at?: Date;
  google_id?: string;
  resetToken?: string;
  resetTokenExpiry?: Date;
  created_at: Date;
  updated_at: Date;
}

const userSchema = new Schema<IUser>(
  {
    _id: { type: String, default: uuidv4 },
    email: { type: String, sparse: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    name: { type: String, required: true },
    phone: { type: String, sparse: true, index: true },
    avatar_url: String,
    status: { type: String, enum: ['active', 'inactive'], default: 'active' },
    role: {
      type: String,
      enum: ['super_admin', 'admin', 'employee', 'warden', 'donor', 'finance'],
      default: 'donor',
    },
    trust_id: String,
    home_id: String,
    organization: String,
    donor_category: {
      type: String,
      enum: [
        'regular_annual',
        'regular_monthly',
        'new_donor',
        'csr_regular',
        'csr_new',
        'corpus',
        // legacy values until migration runs
        'monthly',
        'yearly',
        'public',
        'csr',
      ],
    },
    title: { type: String, enum: ['Mr', 'Mrs', 'Ms', 'M.S'] },
    address: String,
    city: String,
    state: String,
    pincode: String,
    pan_number: { type: String, sparse: true },
    aadhar_number: { type: String, sparse: true },
    requires_80g: Boolean,
    notes: String,
    working_sector: { type: String, enum: ['private', 'govt', 'others'] },
    designation: String,
    donor_type: { type: String, enum: ['indian', 'nri', 'foreigner'] },
    donor_frequency: { type: String, enum: ['MONTHLY', 'ANNUAL', 'ONE_TIME'] },
    religion: String,
    referred_by: String,
    employee_code: String,
    email_verified: { type: Boolean, default: false },
    email_verified_at: Date,
    google_id: { type: String, sparse: true },
    resetToken: { type: String, select: false },
    resetTokenExpiry: { type: Date, select: false },
  },
  {
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

userSchema.virtual('id').get(function () {
  return this._id;
});

userSchema.index(
  { pan_number: 1 },
  {
    unique: true,
    sparse: true,
    partialFilterExpression: { pan_number: { $type: 'string', $gt: '' } },
  },
);
userSchema.index(
  { aadhar_number: 1 },
  {
    unique: true,
    sparse: true,
    partialFilterExpression: { aadhar_number: { $type: 'string', $gt: '' } },
  },
);
userSchema.index(
  { google_id: 1 },
  {
    unique: true,
    sparse: true,
    partialFilterExpression: { google_id: { $type: 'string', $gt: '' } },
  },
);

export const User = mongoose.model<IUser>('User', userSchema);
