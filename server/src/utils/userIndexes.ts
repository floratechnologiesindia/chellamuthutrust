import { User } from '../models/User.js';
import { DonorOtp } from '../models/DonorOtp.js';

/** Allow multiple phone-only donors without email (sparse unique index). */
export async function ensureSparseEmailIndex(): Promise<void> {
  const collection = User.collection;
  let indexes: Awaited<ReturnType<typeof collection.indexes>>;
  try {
    indexes = await collection.indexes();
  } catch (err: unknown) {
    const code = (err as { code?: number }).code;
    if (code === 26) {
      await collection.createIndex({ email: 1 }, { unique: true, sparse: true });
      return;
    }
    throw err;
  }
  const emailIndex = indexes.find((idx) => idx.key?.email === 1);
  if (emailIndex && !emailIndex.sparse) {
    await collection.dropIndex(emailIndex.name || 'email_1');
  }
  await collection.createIndex({ email: 1 }, { unique: true, sparse: true });
}

/** Drop legacy unique phone_1 index on donorotps so email-only OTPs work cleanly. */
export async function ensureDonorOtpIndexes(): Promise<void> {
  const collection = DonorOtp.collection;
  let indexes: Awaited<ReturnType<typeof collection.indexes>>;
  try {
    indexes = await collection.indexes();
  } catch (err: unknown) {
    const code = (err as { code?: number }).code;
    if (code === 26) return;
    throw err;
  }
  const phoneIndex = indexes.find((idx) => idx.key?.phone === 1 && idx.unique);
  if (phoneIndex) {
    await collection.dropIndex(phoneIndex.name || 'phone_1');
  }
  // Remove any legacy OTP docs without an identifier before creating unique identifier index
  await collection.deleteMany({ identifier: { $exists: false } });
  await collection.createIndex({ identifier: 1 }, { unique: true });
}
