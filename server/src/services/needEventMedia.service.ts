import { Need, Donation, Notification } from '../models/Operations.js';
import { Home } from '../models/Core.js';
import { User } from '../models/User.js';
import { AppError } from '../middleware/errorHandler.js';
import { sendDonorEmail, sendWhatsApp } from './integrations.service.js';
import { notifyDonor, DONOR_NOTIFICATION_TYPES } from './donorNotification.service.js';
import { donorPortalBaseUrl } from '../utils/portalUrls.js';

export const NEED_EVENT_MEDIA_NOTIFY_TYPE = 'need_event_media_review';

function hasNeedMedia(need: {
  completion_photos?: string[] | null;
  media_link?: string | null;
}): boolean {
  return (need.completion_photos?.length || 0) > 0 || Boolean(need.media_link?.trim());
}

async function getTrustAdminIds(trustId: string): Promise<string[]> {
  const admins = await User.find({
    role: { $in: ['admin', 'super_admin'] },
    $or: [{ trust_id: trustId }, { role: 'super_admin' }],
    status: 'active',
  }).select('_id');
  return admins.map((u) => u._id);
}

async function notifyAdminsOfMediaSubmission(need: {
  _id: string;
  home_id: string;
  trust_id: string;
  description?: string;
  product_name?: string;
  date: string;
}, submitterName: string) {
  const home = await Home.findById(need.home_id).select('name').lean();
  const homeName = home?.name || 'a project';
  const label = need.description || need.product_name || 'requirement';
  const adminIds = await getTrustAdminIds(need.trust_id);
  if (!adminIds.length) return;

  const title = 'Requirement event media awaiting review';
  const message = `${submitterName} submitted media for "${label}" (${need.date}) at ${homeName}. Review from Reports.`;
  const dedupeKey = `need_event_media_pending:${need._id}`;

  await Promise.all(
    adminIds.map(async (userId) => {
      const existing = await Notification.findOne({ user_id: userId, dedupe_key: dedupeKey }).lean();
      if (existing) return;
      await Notification.create({
        user_id: userId,
        type: NEED_EVENT_MEDIA_NOTIFY_TYPE,
        title,
        message,
        dedupe_key: dedupeKey,
        is_read: false,
      });
    }),
  );
}

export async function submitNeedEventMedia(
  needId: string,
  params: {
    photos: string[];
    mediaLink?: string;
    notes?: string;
    submittedByUserId: string;
    submittedByName?: string;
  },
) {
  const need = await Need.findById(needId);
  if (!need) throw new AppError('Requirement not found', 404);
  if (need.status !== 'COMPLETED') {
    throw new AppError('Event media can only be uploaded for completed requirements', 400);
  }

  const photos = (params.photos || []).filter(Boolean);
  const mediaLink = params.mediaLink?.trim() || '';
  if (!photos.length && !mediaLink) {
    throw new AppError('Upload at least one photo or provide a media link', 400);
  }

  need.completion_photos = photos;
  need.completion_videos = [];
  need.media_link = mediaLink || undefined;
  need.completion_notes = params.notes?.trim() || need.completion_notes || '';
  need.event_media_status = 'PENDING';
  need.event_media_submitted_at = new Date().toISOString();
  need.event_media_approved_at = undefined;
  need.event_media_approved_by = undefined;
  need.event_media_rejection_notes = undefined;
  need.media_purged_at = undefined;
  await need.save();

  await notifyAdminsOfMediaSubmission(need, params.submittedByName || 'Social Worker');

  return {
    success: true,
    event_media_status: need.event_media_status,
    photo_count: photos.length,
    has_media_link: Boolean(mediaLink),
  };
}

export async function approveNeedEventMedia(needId: string, approvedByUserId: string) {
  const need = await Need.findById(needId);
  if (!need) throw new AppError('Requirement not found', 404);
  if (!hasNeedMedia(need)) throw new AppError('No event media uploaded', 400);
  if (need.event_media_status !== 'PENDING') {
    throw new AppError('Only pending event media can be approved', 400);
  }

  need.event_media_status = 'APPROVED';
  need.event_media_approved_at = new Date().toISOString();
  need.event_media_approved_by = approvedByUserId;
  need.event_media_rejection_notes = undefined;
  await need.save();

  return { success: true, event_media_status: 'APPROVED' };
}

export async function rejectNeedEventMedia(
  needId: string,
  params: { rejectedByUserId: string; notes?: string },
) {
  const need = await Need.findById(needId);
  if (!need) throw new AppError('Requirement not found', 404);
  if (need.event_media_status !== 'PENDING') {
    throw new AppError('Only pending event media can be rejected', 400);
  }

  need.event_media_status = 'REJECTED';
  need.event_media_rejection_notes =
    params.notes?.trim() || 'Please re-upload clearer photos or update the media link.';
  need.event_media_approved_at = undefined;
  need.event_media_approved_by = undefined;
  await need.save();

  const { getSocialWorkerIdsForHome } = await import('./projectAssignment.service.js');
  const workerIds = await getSocialWorkerIdsForHome(need.home_id);
  const home = await Home.findById(need.home_id).select('name').lean();
  const label = need.description || need.product_name || 'requirement';
  const message = `Event media for "${label}" at ${home?.name || 'your project'} was rejected. ${need.event_media_rejection_notes}`;
  await Promise.all(
    workerIds.map(async (userId) => {
      await Notification.create({
        user_id: userId,
        type: 'need_event_media_rejected',
        title: 'Requirement event media needs re-upload',
        message,
        is_read: false,
      });
    }),
  );

  return { success: true, event_media_status: 'REJECTED' };
}

function mapNeedMediaItem(need: {
  _id: string;
  date: string;
  description?: string;
  product_name?: string;
  home_id: string;
  completion_photos?: string[];
  media_link?: string;
  completion_notes?: string;
  event_media_submitted_at?: string;
  event_media_approved_at?: string;
}, homeName: string) {
  return {
    id: need._id,
    kind: 'need' as const,
    date: need.date,
    title: need.description || need.product_name || 'Requirement',
    home_id: need.home_id,
    home_name: homeName,
    completion_photos: need.completion_photos || [],
    media_link: need.media_link || null,
    completion_notes: need.completion_notes,
    event_media_submitted_at: need.event_media_submitted_at,
    event_media_approved_at: need.event_media_approved_at,
  };
}

export async function listPendingNeedEventMedia(trustId?: string) {
  const filter: Record<string, unknown> = {
    status: 'COMPLETED',
    event_media_status: 'PENDING',
  };
  if (trustId) filter.trust_id = trustId;

  const needs = await Need.find(filter).sort({ event_media_submitted_at: -1 }).limit(100).lean();
  const homeIds = [...new Set(needs.map((n) => n.home_id))];
  const homes = await Home.find({ _id: { $in: homeIds } }).select('name').lean();
  const homeMap = Object.fromEntries(homes.map((h) => [h._id, h.name]));

  return needs.map((need) => mapNeedMediaItem(need, homeMap[need.home_id] || 'Unknown'));
}

export async function listApprovedNeedEventMediaAwaitingSend(trustId?: string) {
  const filter: Record<string, unknown> = {
    event_media_status: 'APPROVED',
    $or: [{ photos_shared_at: { $exists: false } }, { photos_shared_at: null }],
  };
  if (trustId) filter.trust_id = trustId;

  const needs = await Need.find(filter).sort({ event_media_approved_at: -1 }).limit(100).lean();
  const homeIds = [...new Set(needs.map((n) => n.home_id))];
  const homes = await Home.find({ _id: { $in: homeIds } }).select('name').lean();
  const homeMap = Object.fromEntries(homes.map((h) => [h._id, h.name]));

  return needs.map((need) => mapNeedMediaItem(need, homeMap[need.home_id] || 'Unknown'));
}

export async function sendNeedEventMediaToDonors(
  needId: string,
  options?: { customMessage?: string },
) {
  const need = await Need.findById(needId);
  if (!need) throw new AppError('Requirement not found', 404);
  if (need.event_media_status !== 'APPROVED') {
    throw new AppError('Event media must be approved before sending to donors', 400);
  }
  if (need.photos_shared_at) {
    throw new AppError('Event media was already sent to donors', 400);
  }
  if (!hasNeedMedia(need)) {
    throw new AppError('No photographs or media link to share', 400);
  }

  const donations = await Donation.find({
    need_id: needId,
    status: { $nin: ['CANCELLED'] },
  }).select('donor_id').lean();
  const donorIds = [...new Set(donations.map((d) => d.donor_id).filter(Boolean))];
  if (!donorIds.length) throw new AppError('No sponsors found for this requirement', 400);

  const [donors, home] = await Promise.all([
    User.find({ _id: { $in: donorIds } }).lean(),
    Home.findById(need.home_id).lean(),
  ]);

  const homeName = home?.name || 'our home';
  const label = need.description || need.product_name || 'requirement';
  const portal = donorPortalBaseUrl();
  const photos = need.completion_photos || [];
  const mediaLink = need.media_link?.trim() || '';

  const photoList = photos.map((url, i) => `<li><a href="${url}">Photo ${i + 1}</a></li>`).join('');
  const mediaSections = [
    photos.length ? `<p><strong>Photos</strong></p><ul>${photoList}</ul>` : '',
    mediaLink ? `<p><strong>Media link</strong></p><p><a href="${mediaLink}">${mediaLink}</a></p>` : '',
  ].join('');

  let sent = 0;
  for (const donor of donors) {
    const donorName = donor.name || 'Donor';
    const customMessage =
      options?.customMessage?.trim() ||
      `Dear ${donorName},\n\nThank you for sponsoring "${label}" at ${homeName}. We are delighted to share these memories with you.\n\nWith warm regards,\nM.S. Chellamuthu Trust & Research Foundation`;
    const customMessageHtml = customMessage
      .split('\n')
      .map((line) => (line.trim() ? `<p>${line.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>` : '<br/>'))
      .join('');
    const subject = `Memories from your sponsorship at ${homeName}`;
    const html = `
      <div style="font-family: Rubik, Arial, sans-serif; color: #333; max-width: 560px;">
        <h2 style="color: #ff6633;">Memories from ${homeName}</h2>
        ${customMessageHtml}
        ${mediaSections}
        ${need.completion_notes ? `<p><em>${need.completion_notes}</em></p>` : ''}
        <p>You can also view your sponsorship history in the <a href="${portal}">donor portal</a>.</p>
      </div>
    `;
    const linkLines = [
      ...photos.map((url, i) => `Photo ${i + 1}: ${url}`),
      ...(mediaLink ? [`Media link: ${mediaLink}`] : []),
    ].join('\n');
    const text = `${customMessage}\n\n${linkLines}\n\nView in donor portal: ${portal}`;

    if (donor.email && !String(donor.email).endsWith('@walkin.local')) {
      try {
        await sendDonorEmail(donor.email, subject, html, text);
      } catch (err) {
        console.error('[need-event-media] email failed:', err);
      }
    }
    if (donor.phone) {
      try {
        await sendWhatsApp(donor.phone, `${customMessage}\n\n${linkLines}\n\nView in donor portal: ${portal}`);
      } catch (err) {
        console.error('[need-event-media] WhatsApp failed:', err);
      }
    }
    await notifyDonor({
      userId: donor._id,
      type: DONOR_NOTIFICATION_TYPES.WORK_COMPLETED,
      title: 'Event photos shared',
      message: `Photos from your sponsorship at ${homeName} are ready to view.`,
      dedupeKey: `need_event_media_shared:${needId}:${donor._id}`,
    });
    sent += 1;
  }

  need.photos_shared_at = new Date().toISOString();
  if (!need.report_sent_at) need.report_sent_at = need.photos_shared_at;
  await need.save();

  return { success: true, donors_notified: sent, photos_shared_at: need.photos_shared_at };
}
