/**
 * Migration for CRM client bugfix batch:
 * - Upsert 7 project categories and remap legacy home types
 * - Remap donor_category to new donor type keys
 * - Remap religion labels/keys (Hinduism→Hindu, Christianity→Christian)
 *
 * Usage: npx tsx src/scripts/migrate-crm-client-fixes.ts
 */
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { Home, HomeType, Religion, DonorCategory } from '../models/Core.js';
import { User } from '../models/User.js';
import { HOME_TYPES, DONOR_CATEGORIES, RELIGIONS } from './seed-data.js';

const HOME_TYPE_MAP: Record<string, string> = {
  children_home: 'adolescents_id',
  special_children: 'special_children',
  mixed: 'adolescents_id',
  old_age_home: 'mi_adult',
  others: 'mi_adult',
  adolescents_id: 'adolescents_id',
  mi_adult: 'mi_adult',
  homeless_mi: 'homeless_mi',
  women_suicide_loss: 'women_suicide_loss',
  vocational_mi: 'vocational_mi',
  awareness_mh: 'awareness_mh',
};

const DONOR_CATEGORY_MAP: Record<string, string> = {
  monthly: 'regular_monthly',
  yearly: 'regular_annual',
  public: 'new_donor',
  csr: 'csr_regular',
  regular_monthly: 'regular_monthly',
  regular_annual: 'regular_annual',
  new_donor: 'new_donor',
  csr_regular: 'csr_regular',
  csr_new: 'csr_new',
  corpus: 'corpus',
};

const RELIGION_KEY_MAP: Record<string, string> = {
  hinduism: 'hindu',
  christianity: 'christian',
};

async function main() {
  await mongoose.connect(env.mongodbUri);
  console.log('Connected');

  // Home types reference collection
  for (const ht of HOME_TYPES) {
    await HomeType.findOneAndUpdate(
      { key: ht.key },
      { $set: { label: ht.label, description: ht.description, icon: ht.icon, is_active: true } },
      { upsert: true, new: true },
    );
  }
  await HomeType.updateMany(
    { key: { $nin: HOME_TYPES.map((h) => h.key) } },
    { $set: { is_active: false } },
  );

  let homesUpdated = 0;
  const homes = await Home.find({}).select('_id type').lean();
  for (const home of homes) {
    const next = HOME_TYPE_MAP[home.type] || home.type;
    if (next !== home.type) {
      await Home.updateOne({ _id: home._id }, { $set: { type: next } });
      homesUpdated++;
    }
  }
  console.log(`Homes remapped: ${homesUpdated}`);

  // Donor categories reference
  for (const dc of DONOR_CATEGORIES) {
    await DonorCategory.findOneAndUpdate(
      { key: dc.key },
      {
        $set: {
          label: dc.label,
          description: dc.description,
          color: dc.color,
          is_active: true,
        },
      },
      { upsert: true, new: true },
    );
  }
  await DonorCategory.updateMany(
    { key: { $nin: DONOR_CATEGORIES.map((d) => d.key) } },
    { $set: { is_active: false } },
  );

  let donorsUpdated = 0;
  const donors = await User.find({ role: 'donor' }).select('_id donor_category religion').lean();
  for (const donor of donors) {
    const updates: Record<string, string> = {};
    if (donor.donor_category && DONOR_CATEGORY_MAP[donor.donor_category]) {
      const next = DONOR_CATEGORY_MAP[donor.donor_category];
      if (next !== donor.donor_category) updates.donor_category = next;
    }
    if (donor.religion && RELIGION_KEY_MAP[donor.religion]) {
      updates.religion = RELIGION_KEY_MAP[donor.religion];
    }
    if (Object.keys(updates).length) {
      await User.updateOne({ _id: donor._id }, { $set: updates });
      donorsUpdated++;
    }
  }
  console.log(`Donors remapped: ${donorsUpdated}`);

  // Religions
  for (const r of RELIGIONS) {
    await Religion.findOneAndUpdate(
      { key: r.key },
      { $set: { label: r.label, is_active: true } },
      { upsert: true, new: true },
    );
  }
  // Deactivate old hinduism/christianity keys
  await Religion.updateMany(
    { key: { $in: ['hinduism', 'christianity'] } },
    { $set: { is_active: false } },
  );

  console.log('Migration complete');
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
