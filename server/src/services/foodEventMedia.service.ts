import { FoodSlot, IFoodSlot } from '../models/Finance.js';
import { Home } from '../models/Core.js';
import { User } from '../models/User.js';
import { Need, Notification } from '../models/Operations.js';
import { AppError } from '../middleware/errorHandler.js';
import {
  sendDonorEmail,
  sendAskEvaEventMedia,
  sendWhatsApp,
} from './integrations.service.js';
import { notifyDonor, DONOR_NOTIFICATION_TYPES, timeSlotLabel } from './donorNotification.service.js';
import { getDonorDisplayEmail } from '../utils/donorEmail.js';
import { formatPurposeDate } from '../utils/foodPurpose.js';
import {
  splitMediaUrls,
  generateMediaShareToken,
  buildPublicMemoriesUrl,
  loadApprovedPhotoAttachments,
  buildEventMediaEmailContent,
} from '../utils/eventMediaHelpers.js';
import { env } from '../config/env.js';

export const FOOD_EVENT_MEDIA_NOTIFY_TYPE = 'food_event_media_review';

const TIME_LABELS: Record<string, string> = {
  MORNING: 'Breakfast',
  AFTERNOON: 'Lunch',
  EVENING: 'Dinner',
  REFRESHMENTS: 'Refreshments',
  OUTSIDE_FOOD: 'Outside Food',
};

function mealLabel(slot: IFoodSlot): string {
  const base = TIME_LABELS[String(slot.time_slot).toUpperCase()] || timeSlotLabel(slot.time_slot, slot.meal_type);
  if (slot.time_slot === 'OUTSIDE_FOOD' && slot.meal_type) {
    return `${base} (${slot.meal_type})`;
  }
  return base;
}

async function getTrustAdminIds(trustId: string): Promise<string[]> {
  const admins = await User.find({
    role: { $in: ['admin', 'super_admin'] },
    $or: [{ trust_id: trustId }, { role: 'super_admin' }],
    status: 'active',
  }).select('_id');
  return admins.map((u) => u._id);
}

async function notifyAdminsOfMediaSubmission(slot: IFoodSlot, submitterName: string) {
  const home = await Home.findById(slot.home_id).select('name').lean();
  const homeName = home?.name || 'a project';
  const meal = mealLabel(slot);
  const adminIds = await getTrustAdminIds(slot.trust_id);
  if (!adminIds.length) return;

  const title = 'Event media awaiting review';
  const message = `${submitterName} submitted photos/videos for ${meal} on ${slot.date} at ${homeName}. Review and approve from Reports.`;
  const dedupeKey = `food_event_media_pending:${slot._id}`;

  await Promise.all(
    adminIds.map(async (userId) => {
      const existing = await Notification.findOne({ user_id: userId, dedupe_key: dedupeKey }).lean();
      if (existing) return;
      await Notification.create({
        user_id: userId,
        type: FOOD_EVENT_MEDIA_NOTIFY_TYPE,
        title,
        message,
        dedupe_key: dedupeKey,
        is_read: false,
      });
    }),
  );
}

export async function submitFoodEventMedia(
  slotId: string,
  params: {
    photos: string[];
    mediaLink?: string;
    videos?: string[];
    notes?: string;
    submittedByUserId: string;
    submittedByName?: string;
  },
) {
  const slot = await FoodSlot.findById(slotId);
  if (!slot) throw new AppError('Food slot not found', 404);
  if (!slot.donor_id) throw new AppError('No donor on this booking', 400);

  const { photos, videos } = splitMediaUrls(params.photos, params.videos);
  const mediaLink = params.mediaLink?.trim() || '';
  if (!photos.length && !videos.length && !mediaLink) {
    throw new AppError('Upload at least one photo/video or provide a media link', 400);
  }

  slot.completion_photos = photos;
  slot.completion_videos = videos;
  slot.media_link = mediaLink || undefined;
  slot.completion_notes = params.notes?.trim() || slot.completion_notes || '';
  slot.completion_status = 'COMPLETED';
  slot.event_media_status = 'PENDING';
  slot.event_media_submitted_at = new Date().toISOString();
  slot.event_media_approved_at = undefined;
  slot.event_media_approved_by = undefined;
  slot.event_media_rejection_notes = undefined;
  slot.photos_shared_at = undefined;
  slot.media_purged_at = undefined;
  await slot.save();

  await notifyAdminsOfMediaSubmission(slot, params.submittedByName || 'Social Worker');

  return {
    success: true,
    event_media_status: slot.event_media_status,
    photo_count: photos.length,
    video_count: videos.length,
    has_media_link: Boolean(mediaLink),
  };
}

export interface ApproveEventMediaOptions {
  approvedPhotos?: string[];
  approvedVideos?: string[];
  approveMediaLink?: boolean;
  customMessage?: string;
  /** Defaults to true — auto-sends approved media to donor immediately upon approval. */
  autoSend?: boolean;
}

export async function approveFoodEventMedia(
  slotId: string,
  approvedByUserId: string,
  options: ApproveEventMediaOptions = {},
) {
  const slot = await FoodSlot.findById(slotId);
  if (!slot) throw new AppError('Food slot not found', 404);

  const currentMedia = splitMediaUrls(slot.completion_photos, slot.completion_videos);
  const currentLink = slot.media_link?.trim() || '';
  const hasAnyMedia =
    currentMedia.photos.length > 0 || currentMedia.videos.length > 0 || Boolean(currentLink);
  if (!hasAnyMedia) throw new AppError('No event media uploaded', 400);

  if (slot.event_media_status !== 'PENDING') {
    const isLegacyPending =
      !slot.event_media_status &&
      !slot.photos_shared_at &&
      hasAnyMedia;
    if (!isLegacyPending) {
      throw new AppError('Only pending event media can be approved', 400);
    }
    slot.event_media_status = 'PENDING';
    if (!slot.event_media_submitted_at) {
      slot.event_media_submitted_at =
        slot.updated_at?.toISOString?.() || new Date().toISOString();
    }
  }

  // Per-media approval: intersect requested selections with uploaded items so only approved media is kept
  const hasExplicitSelection =
    Array.isArray(options.approvedPhotos) ||
    Array.isArray(options.approvedVideos) ||
    typeof options.approveMediaLink === 'boolean';

  let selectedPhotos = currentMedia.photos;
  let selectedVideos = currentMedia.videos;
  let selectedLink = currentLink;

  if (hasExplicitSelection) {
    const allowedPhotos = new Set(currentMedia.photos);
    const allowedVideos = new Set(currentMedia.videos);
    const allAllowed = new Set([...currentMedia.photos, ...currentMedia.videos]);

    if (Array.isArray(options.approvedPhotos)) {
      const filtered = options.approvedPhotos.filter((u) => allowedPhotos.has(u) || allAllowed.has(u));
      const split = splitMediaUrls(filtered, []);
      selectedPhotos = split.photos;
      // Also capture any legacy video URL selected under approvedPhotos
      if (!Array.isArray(options.approvedVideos) && split.videos.length) {
        selectedVideos = split.videos;
      }
    } else {
      selectedPhotos = [];
    }

    if (Array.isArray(options.approvedVideos)) {
      selectedVideos = options.approvedVideos.filter((u) => allowedVideos.has(u) || allAllowed.has(u));
    } else if (!selectedVideos.length) {
      selectedVideos = [];
    }

    if (typeof options.approveMediaLink === 'boolean') {
      selectedLink = options.approveMediaLink ? currentLink : '';
    }
  }

  if (!selectedPhotos.length && !selectedVideos.length && !selectedLink) {
    throw new AppError('Select at least one photo, video, or media link to approve', 400);
  }

  slot.completion_photos = selectedPhotos;
  slot.completion_videos = selectedVideos;
  slot.media_link = selectedLink || undefined;
  slot.event_media_status = 'APPROVED';
  slot.event_media_approved_at = new Date().toISOString();
  slot.event_media_approved_by = approvedByUserId;
  slot.event_media_rejection_notes = undefined;
  if (!slot.media_share_token) {
    slot.media_share_token = generateMediaShareToken();
  }
  await slot.save();

  const galleryUrl = buildPublicMemoriesUrl(slot.media_share_token);
  const autoSend = options.autoSend !== false;

  let delivery: Awaited<ReturnType<typeof sendFoodEventMediaToDonor>> | null = null;
  if (autoSend) {
    try {
      delivery = await sendFoodEventMediaToDonor(slotId, {
        customMessage: options.customMessage,
      });
    } catch (err) {
      console.error('[approveFoodEventMedia] auto-send failed:', err);
    }
  }

  return {
    success: true,
    event_media_status: 'APPROVED',
    media_share_token: slot.media_share_token,
    gallery_url: galleryUrl,
    photo_count: selectedPhotos.length,
    video_count: selectedVideos.length,
    has_media_link: Boolean(selectedLink),
    auto_sent: Boolean(delivery?.success),
    emailSent: Boolean(delivery?.emailSent),
    whatsappSent: Boolean(delivery?.whatsappSent),
  };
}

export async function rejectFoodEventMedia(
  slotId: string,
  params: { rejectedByUserId: string; notes?: string },
) {
  const slot = await FoodSlot.findById(slotId);
  if (!slot) throw new AppError('Food slot not found', 404);

  const currentMedia = splitMediaUrls(slot.completion_photos, slot.completion_videos);
  const hasMedia =
    currentMedia.photos.length > 0 || currentMedia.videos.length > 0 || Boolean(slot.media_link?.trim());
  if (slot.event_media_status !== 'PENDING') {
    const isLegacyPending = !slot.event_media_status && !slot.photos_shared_at && hasMedia;
    if (!isLegacyPending) {
      throw new AppError('Only pending event media can be rejected', 400);
    }
    slot.event_media_status = 'PENDING';
    if (!slot.event_media_submitted_at) {
      slot.event_media_submitted_at =
        slot.updated_at?.toISOString?.() || new Date().toISOString();
    }
  }

  slot.event_media_status = 'REJECTED';
  slot.event_media_rejection_notes = params.notes?.trim() || 'Please re-upload clearer photos or videos.';
  slot.event_media_approved_at = undefined;
  slot.event_media_approved_by = undefined;
  await slot.save();

  const { getSocialWorkerIdsForHome } = await import('./projectAssignment.service.js');
  const workerIds = await getSocialWorkerIdsForHome(slot.home_id);
  const home = await Home.findById(slot.home_id).select('name').lean();
  const meal = mealLabel(slot);
  const message = `Event media for ${meal} on ${slot.date} at ${home?.name || 'your project'} was rejected. ${slot.event_media_rejection_notes}`;
  await Promise.all(
    workerIds.map(async (userId) => {
      await Notification.create({
        user_id: userId,
        type: 'food_event_media_rejected',
        title: 'Event media needs re-upload',
        message,
        is_read: false,
      });
    }),
  );

  return { success: true, event_media_status: 'REJECTED' };
}

export async function listPendingFoodEventMedia(trustId?: string) {
  const trustFilter = trustId ? { trust_id: trustId } : {};
  const slots = await FoodSlot.find({
    ...trustFilter,
    $or: [{ photos_shared_at: { $exists: false } }, { photos_shared_at: null }],
    $and: [
      {
        $or: [
          { event_media_status: 'PENDING' },
          {
            $and: [
              {
                $or: [
                  { event_media_status: { $exists: false } },
                  { event_media_status: null },
                ],
              },
              {
                $or: [
                  { completion_photos: { $exists: true, $not: { $size: 0 } } },
                  { completion_videos: { $exists: true, $not: { $size: 0 } } },
                ],
              },
            ],
          },
        ],
      },
    ],
  })
    .sort({ event_media_submitted_at: -1, updated_at: -1 })
    .limit(100)
    .lean();
  const homeIds = [...new Set(slots.map((s) => s.home_id))];
  const homes = await Home.find({ _id: { $in: homeIds } }).select('name').lean();
  const homeMap = Object.fromEntries(homes.map((h) => [h._id, h.name]));

  return slots.map((slot) => {
    const split = splitMediaUrls(slot.completion_photos, slot.completion_videos);
    return {
      id: slot._id,
      date: slot.date,
      time_slot: slot.time_slot,
      meal_type: slot.meal_type,
      donor_id: slot.donor_id,
      donor_name: slot.donor_name,
      home_id: slot.home_id,
      home_name: homeMap[slot.home_id] || 'Unknown',
      completion_photos: split.photos,
      completion_videos: split.videos,
      media_link: slot.media_link || null,
      completion_notes: slot.completion_notes,
      event_media_submitted_at: slot.event_media_submitted_at,
    };
  });
}

export async function listApprovedFoodEventMediaAwaitingSend(trustId?: string) {
  const filter: Record<string, unknown> = {
    event_media_status: 'APPROVED',
    $or: [{ photos_shared_at: { $exists: false } }, { photos_shared_at: null }],
  };
  if (trustId) filter.trust_id = trustId;

  const slots = await FoodSlot.find(filter).sort({ event_media_approved_at: -1 }).limit(100).lean();
  const homeIds = [...new Set(slots.map((s) => s.home_id))];
  const homes = await Home.find({ _id: { $in: homeIds } }).select('name').lean();
  const homeMap = Object.fromEntries(homes.map((h) => [h._id, h.name]));

  return slots.map((slot) => {
    const split = splitMediaUrls(slot.completion_photos, slot.completion_videos);
    return {
      id: slot._id,
      date: slot.date,
      time_slot: slot.time_slot,
      meal_type: slot.meal_type,
      donor_id: slot.donor_id,
      donor_name: slot.donor_name,
      home_id: slot.home_id,
      home_name: homeMap[slot.home_id] || 'Unknown',
      completion_photos: split.photos,
      completion_videos: split.videos,
      media_link: slot.media_link || null,
      completion_notes: slot.completion_notes,
      event_media_approved_at: slot.event_media_approved_at,
      media_share_token: slot.media_share_token || null,
    };
  });
}

function buildDefaultDonorMessage(donorName: string, meal: string, homeName: string, date: string): string {
  return `Dear ${donorName},\n\nThank you for sponsoring ${meal.toLowerCase()} at ${homeName} on ${date}. We are delighted to share these memories from the day with you.\n\nWith warm regards,\nM.S. Chellamuthu Trust & Research Foundation`;
}

/** Send approved event photos/videos to donor (rich email + AskEva WhatsApp + public gallery link). */
export async function sendFoodEventMediaToDonor(
  slotId: string,
  options?: { customMessage?: string; force?: boolean },
) {
  const slot = await FoodSlot.findById(slotId);
  if (!slot) throw new AppError('Food slot not found', 404);
  if (!slot.donor_id) throw new AppError('No donor on this booking', 400);
  if (slot.event_media_status !== 'APPROVED') {
    throw new AppError('Event media must be approved before sending to the donor', 400);
  }
  if (slot.photos_shared_at && !options?.force) {
    throw new AppError('Event media was already sent to the donor', 400);
  }

  const { photos, videos } = splitMediaUrls(slot.completion_photos, slot.completion_videos);
  const mediaLink = slot.media_link?.trim() || '';
  if (!photos.length && !videos.length && !mediaLink) {
    throw new AppError('No approved photographs, videos, or media link to share', 400);
  }

  if (!slot.media_share_token) {
    slot.media_share_token = generateMediaShareToken();
  }
  const galleryUrl = buildPublicMemoriesUrl(slot.media_share_token);

  const [donor, home] = await Promise.all([
    User.findById(slot.donor_id).lean(),
    Home.findById(slot.home_id).lean(),
  ]);
  if (!donor) throw new AppError('Donor not found', 404);

  const meal = mealLabel(slot);
  const homeName = home?.name || 'our project';
  const formattedDate = formatPurposeDate(slot.date) || slot.date;
  const donorName = donor.name || slot.donor_name || 'Donor';
  const customMessage =
    options?.customMessage?.trim() ||
    buildDefaultDonorMessage(donorName, meal, homeName, formattedDate);

  const attachments = await loadApprovedPhotoAttachments(photos);
  const { html, text } = buildEventMediaEmailContent({
    donorName,
    homeName,
    eventTitle: `${meal} Sponsorship`,
    formattedDate,
    customMessage,
    notes: slot.completion_notes,
    photos,
    videos,
    mediaLink,
    galleryUrl,
    attachedCount: attachments.length,
  });

  const subject = `Memories from your ${meal} sponsorship at ${homeName}`;
  let emailSent = false;
  let whatsappSent = false;

  const donorEmail = getDonorDisplayEmail(donor.email);
  if (donorEmail && !donorEmail.endsWith('@walkin.local')) {
    try {
      await sendDonorEmail(donorEmail, subject, html, text, attachments);
      emailSent = true;
    } catch (err) {
      console.error('[food-event-media] email failed:', err);
    }
  }

  if (donor.phone) {
    try {
      if (env.askevaToken) {
        await sendAskEvaEventMedia({
          phone: donor.phone,
          donorName,
          eventLabel: `${meal} at ${homeName}`,
          date: formattedDate,
          galleryUrl,
          coverPhotoUrl: photos[0] || null,
        });
      } else {
        await sendWhatsApp(donor.phone, text);
      }
      whatsappSent = true;
    } catch (err) {
      console.error('[food-event-media] WhatsApp failed:', err);
    }
  }

  await notifyDonor({
    userId: slot.donor_id,
    type: DONOR_NOTIFICATION_TYPES.WORK_COMPLETED,
    title: 'Event photos & videos shared',
    message: `Memories from your ${meal.toLowerCase()} at ${homeName} on ${formattedDate} are ready to view.`,
    dedupeKey: `food_event_media_shared:${slotId}`,
  });

  slot.photos_shared_at = new Date().toISOString();
  if (!slot.report_sent_at) {
    slot.report_sent_at = slot.photos_shared_at;
  }
  await slot.save();

  return {
    success: true,
    emailSent,
    whatsappSent,
    gallery_url: galleryUrl,
    photo_count: photos.length,
    video_count: videos.length,
    has_media_link: Boolean(mediaLink),
    photos_shared_at: slot.photos_shared_at,
  };
}

/** Public (no-login) memories gallery lookup by token for FoodSlot or Need. */
export async function getPublicMemoriesByToken(token: string) {
  const cleanToken = (token || '').trim();
  if (!cleanToken) throw new AppError('Invalid memories link', 400);

  const slot = await FoodSlot.findOne({
    media_share_token: cleanToken,
    event_media_status: 'APPROVED',
  }).lean();

  if (slot) {
    const home = await Home.findById(slot.home_id).select('name city').lean();
    const { photos, videos } = splitMediaUrls(slot.completion_photos, slot.completion_videos);
    return {
      kind: 'food_slot' as const,
      title: `${mealLabel(slot as IFoodSlot)} Sponsorship`,
      home_name: home?.name || 'M.S. Chellamuthu Trust',
      home_city: home?.city || null,
      date: slot.date,
      formatted_date: formatPurposeDate(slot.date) || slot.date,
      donor_name: slot.donor_name || 'Valued Donor',
      notes: slot.completion_notes || null,
      photos,
      videos,
      media_link: slot.media_link || null,
      expired: Boolean(slot.media_purged_at),
      approved_at: slot.event_media_approved_at || null,
    };
  }

  const need = await Need.findOne({
    media_share_token: cleanToken,
    event_media_status: 'APPROVED',
  }).lean();

  if (need) {
    const home = await Home.findById(need.home_id).select('name city').lean();
    const { photos, videos } = splitMediaUrls(need.completion_photos, need.completion_videos);
    return {
      kind: 'need' as const,
      title: need.description || need.product_name || 'Sponsorship Memories',
      home_name: home?.name || 'M.S. Chellamuthu Trust',
      home_city: home?.city || null,
      date: need.date,
      formatted_date: formatPurposeDate(need.date) || need.date,
      donor_name: 'Valued Sponsor',
      notes: need.completion_notes || null,
      photos,
      videos,
      media_link: need.media_link || null,
      expired: Boolean(need.media_purged_at),
      approved_at: need.event_media_approved_at || null,
    };
  }

  throw new AppError('Memories gallery not found or not yet approved', 404);
}
