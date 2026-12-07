import cron from 'node-cron';
import { FoodSlot } from '../models/Finance.js';
import { Need } from '../models/Operations.js';
import { deleteFile } from './storage.service.js';

const RETENTION_DAYS = 180;

function cutoffIso(days = RETENTION_DAYS): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString();
}

async function purgeLocalUrls(urls: string[]) {
  for (const url of urls) {
    if (!url) continue;
    try {
      await deleteFile('completion-reports', url);
    } catch (err) {
      console.error('[event-media-purge] failed to delete file:', url, err);
    }
  }
}

/**
 * Delete approved event photos from disk after 180 days and clear media fields.
 * Google Workspace media links are cleared from DB (files stay in Google Drive).
 */
export async function purgeExpiredEventMedia() {
  const cutoff = cutoffIso();
  let foodPurged = 0;
  let needPurged = 0;

  const foodSlots = await FoodSlot.find({
    event_media_status: 'APPROVED',
    event_media_approved_at: { $lte: cutoff },
    $or: [{ media_purged_at: { $exists: false } }, { media_purged_at: null }],
  }).limit(200);

  for (const slot of foodSlots) {
    await purgeLocalUrls([...(slot.completion_photos || []), ...(slot.completion_videos || [])]);
    slot.completion_photos = [];
    slot.completion_videos = [];
    slot.media_link = undefined;
    slot.media_purged_at = new Date().toISOString();
    await slot.save();
    foodPurged += 1;
  }

  const needs = await Need.find({
    event_media_status: 'APPROVED',
    event_media_approved_at: { $lte: cutoff },
    $or: [{ media_purged_at: { $exists: false } }, { media_purged_at: null }],
  }).limit(200);

  for (const need of needs) {
    await purgeLocalUrls([...(need.completion_photos || []), ...(need.completion_videos || [])]);
    need.completion_photos = [];
    need.completion_videos = [];
    need.media_link = undefined;
    need.media_purged_at = new Date().toISOString();
    await need.save();
    needPurged += 1;
  }

  if (foodPurged || needPurged) {
    console.log(`[event-media-purge] purged food=${foodPurged} needs=${needPurged} (older than ${RETENTION_DAYS}d)`);
  }

  return { foodPurged, needPurged };
}

export function startEventMediaPurgeCron() {
  // Daily at 03:15 server time
  cron.schedule('15 3 * * *', () => {
    void purgeExpiredEventMedia().catch((err) => {
      console.error('[event-media-purge] cron failed:', err);
    });
  });
  console.log(`Event media purge cron scheduled (retention ${RETENTION_DAYS} days)`);
}
