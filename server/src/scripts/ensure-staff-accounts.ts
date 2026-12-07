/**
 * Upserts production staff logins:
 *   superadmin@msctrust.org (super_admin)
 *   admin@msctrust.org (admin)
 *
 * Run: npx tsx src/scripts/ensure-staff-accounts.ts
 */
import bcrypt from 'bcryptjs';
import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { User } from '../models/User.js';
import { Trust } from '../models/Core.js';
import { ADMIN_EMAIL, SEED_PASSWORD, SUPERADMIN_EMAIL } from './seed-data.js';

const LEGACY_SUPERADMIN_EMAIL = 'superadmin@chellamuthu.local';
const LEGACY_ADMIN_EMAIL = 'admin@chellamuthu.local';

async function upsertStaffUser(params: {
  email: string;
  legacyEmail: string;
  name: string;
  role: 'super_admin' | 'admin';
  passwordHash: string;
  trustId?: string;
}) {
  const existing =
    (await User.findOne({ email: params.email })) ||
    (await User.findOne({ email: params.legacyEmail })) ||
    (await User.findOne({ role: params.role, email: { $in: [params.email, params.legacyEmail] } }));

  if (existing) {
    existing.email = params.email;
    existing.name = params.name;
    existing.role = params.role;
    existing.status = 'active';
    existing.passwordHash = params.passwordHash;
    existing.email_verified = true;
    existing.email_verified_at = existing.email_verified_at || new Date();
    if (params.role === 'admin' && params.trustId && !existing.trust_id) {
      existing.trust_id = params.trustId;
    }
    await existing.save();
    return { action: 'updated', email: existing.email, role: existing.role };
  }

  await User.create({
    email: params.email,
    name: params.name,
    role: params.role,
    status: 'active',
    passwordHash: params.passwordHash,
    email_verified: true,
    email_verified_at: new Date(),
    ...(params.role === 'admin' && params.trustId ? { trust_id: params.trustId } : {}),
  });
  return { action: 'created', email: params.email, role: params.role };
}

async function main() {
  await connectDatabase();
  const passwordHash = await bcrypt.hash(SEED_PASSWORD, 12);
  const trust = await Trust.findOne().lean();

  const superAdmin = await upsertStaffUser({
    email: SUPERADMIN_EMAIL,
    legacyEmail: LEGACY_SUPERADMIN_EMAIL,
    name: 'Super Admin',
    role: 'super_admin',
    passwordHash,
  });
  const admin = await upsertStaffUser({
    email: ADMIN_EMAIL,
    legacyEmail: LEGACY_ADMIN_EMAIL,
    name: 'Trust Admin',
    role: 'admin',
    passwordHash,
    trustId: trust?._id,
  });

  console.log('Staff accounts ready:');
  console.log(`  ${superAdmin.action.padEnd(8)} ${superAdmin.role.padEnd(12)} ${superAdmin.email}`);
  console.log(`  ${admin.action.padEnd(8)} ${admin.role.padEnd(12)} ${admin.email}`);
  console.log(`  Password: ${SEED_PASSWORD}`);

  await disconnectDatabase();
}

main().catch(async (err) => {
  console.error(err);
  try {
    await disconnectDatabase();
  } catch {
    // ignore
  }
  process.exit(1);
});
