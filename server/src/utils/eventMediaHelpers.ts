import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { env } from '../config/env.js';
import { donorPortalBaseUrl } from './portalUrls.js';

const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v|avi|mkv)(\?|$)/i;
const MAX_EMAIL_ATTACHMENTS_BYTES = 12 * 1024 * 1024; // stay well under Gmail 25 MB limit
const MAX_EMAIL_ATTACHMENTS_COUNT = 8;

export function isVideoUrl(url: string): boolean {
  const clean = (url || '').trim();
  return VIDEO_EXT_RE.test(clean) || /\/video\//i.test(clean);
}

/** Separate mixed uploaded media URLs cleanly into photos vs videos. */
export function splitMediaUrls(
  photosInput?: string[] | null,
  videosInput?: string[] | null,
): { photos: string[]; videos: string[] } {
  const photos: string[] = [];
  const videos: string[] = [];
  const seen = new Set<string>();

  for (const raw of [...(photosInput || []), ...(videosInput || [])]) {
    const url = String(raw || '').trim();
    if (!url || seen.has(url)) continue;
    seen.add(url);
    if (isVideoUrl(url)) videos.push(url);
    else photos.push(url);
  }

  return { photos, videos };
}

export function generateMediaShareToken(): string {
  return crypto.randomBytes(18).toString('base64url');
}

export function buildPublicMemoriesUrl(token: string): string {
  return `${donorPortalBaseUrl().replace(/\/+$/, '')}/memories/${token}`;
}

function escapeHtml(text: string): string {
  return (text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function contentTypeForExt(ext: string): string {
  switch (ext.toLowerCase()) {
    case '.png':
      return 'image/png';
    case '.webp':
      return 'image/webp';
    case '.gif':
      return 'image/gif';
    case '.bmp':
      return 'image/bmp';
    default:
      return 'image/jpeg';
  }
}

/**
 * Resolve local uploaded photo URLs to Buffer attachments for Gmail,
 * safely capped so total MIME size never exceeds Gmail's 25 MB limit.
 */
export async function loadApprovedPhotoAttachments(
  photoUrls: string[],
): Promise<Array<{ filename: string; content: Buffer; contentType: string }>> {
  const attachments: Array<{ filename: string; content: Buffer; contentType: string }> = [];
  let totalBytes = 0;

  for (let i = 0; i < photoUrls.length && attachments.length < MAX_EMAIL_ATTACHMENTS_COUNT; i++) {
    const url = photoUrls[i]!;
    const match = url.match(/\/uploads\/([^?#]+)/i);
    if (!match?.[1]) continue;

    const rel = decodeURIComponent(match[1]).replace(/^\/+/, '');
    const resolved = path.resolve(env.uploadDir, rel);
    const uploadRoot = path.resolve(env.uploadDir);
    if (!resolved.startsWith(uploadRoot + path.sep)) continue;

    try {
      const stat = await fs.stat(resolved);
      if (!stat.isFile() || stat.size <= 0) continue;
      if (totalBytes + stat.size > MAX_EMAIL_ATTACHMENTS_BYTES) continue;
      const content = await fs.readFile(resolved);
      const ext = path.extname(resolved) || '.jpg';
      attachments.push({
        filename: `Event_Photo_${attachments.length + 1}${ext}`,
        content,
        contentType: contentTypeForExt(ext),
      });
      totalBytes += stat.size;
    } catch {
      /* ignore missing or unreadable files; links still work */
    }
  }

  return attachments;
}

export function buildEventMediaEmailContent(params: {
  donorName: string;
  homeName: string;
  eventTitle: string;
  formattedDate: string;
  customMessage: string;
  notes?: string | null;
  photos: string[];
  videos: string[];
  mediaLink?: string | null;
  galleryUrl: string;
  attachedCount: number;
}): { html: string; text: string } {
  const customMessageHtml = params.customMessage
    .split('\n')
    .map((line) => (line.trim() ? `<p style="margin:0 0 10px;line-height:1.6;">${escapeHtml(line)}</p>` : ''))
    .join('');

  const photoGridHtml = params.photos.length
    ? `
      <div style="margin:20px 0;">
        <p style="font-weight:600;color:#222;margin:0 0 10px;">Event Photos (${params.photos.length})</p>
        <table cellpadding="0" cellspacing="0" border="0" style="width:100%;">
          <tr>
            ${params.photos
              .slice(0, 6)
              .map(
                (url, idx) => `
                <td style="padding:4px;vertical-align:top;width:33%;">
                  <a href="${escapeHtml(url)}" target="_blank" style="display:block;text-decoration:none;">
                    <img src="${escapeHtml(url)}" alt="Event photo ${idx + 1}" style="width:100%;max-width:170px;height:120px;object-fit:cover;border-radius:8px;border:1px solid #e5e7eb;display:block;" />
                  </a>
                </td>${(idx + 1) % 3 === 0 && idx + 1 < Math.min(params.photos.length, 6) ? '</tr><tr>' : ''}`,
              )
              .join('')}
          </tr>
        </table>
      </div>
    `
    : '';

  const videoSectionHtml = params.videos.length
    ? `
      <div style="margin:16px 0;padding:12px 14px;background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;">
        <p style="font-weight:600;color:#222;margin:0 0 8px;">Event Videos (${params.videos.length})</p>
        <ul style="margin:0;padding-left:18px;">
          ${params.videos
            .map(
              (url, i) =>
                `<li style="margin:4px 0;"><a href="${escapeHtml(url)}" target="_blank" style="color:#ff6633;">Watch / Download Video ${i + 1}</a></li>`,
            )
            .join('')}
        </ul>
      </div>
    `
    : '';

  const driveLinkHtml = params.mediaLink
    ? `<p style="margin:14px 0;"><strong>Additional Media Folder:</strong> <a href="${escapeHtml(params.mediaLink)}" target="_blank" style="color:#ff6633;word-break:break-all;">${escapeHtml(params.mediaLink)}</a></p>`
    : '';

  const attachmentNote =
    params.attachedCount > 0
      ? `<p style="font-size:12px;color:#666;margin:12px 0 0;">${params.attachedCount} photo${params.attachedCount === 1 ? '' : 's'} attached directly to this email.</p>`
      : '';

  const html = `
    <div style="font-family: 'Open Sans', Arial, sans-serif; color: #333; max-width: 600px; margin: 0 auto; padding: 24px; background: #ffffff; border: 1px solid #ececec; border-radius: 12px;">
      <h2 style="color: #ff6633; margin: 0 0 6px; font-size: 20px;">Memories from ${escapeHtml(params.homeName)}</h2>
      <p style="margin: 0 0 18px; font-size: 13px; color: #666;">${escapeHtml(params.eventTitle)} · ${escapeHtml(params.formattedDate)}</p>
      ${customMessageHtml}
      ${params.notes ? `<p style="margin: 12px 0; padding: 10px 14px; background: #fff9f0; border-left: 3px solid #ffca0f; font-size: 13px; color: #444;"><em>${escapeHtml(params.notes)}</em></p>` : ''}
      ${photoGridHtml}
      ${videoSectionHtml}
      ${driveLinkHtml}
      <div style="margin: 24px 0; text-align: center;">
        <a href="${escapeHtml(params.galleryUrl)}" target="_blank" style="display:inline-block;background:#ffca0f;color:#2c2b2b;font-weight:600;text-decoration:none;padding:12px 28px;border-radius:999px;font-size:14px;">
          View &amp; Download All Photos &amp; Videos
        </a>
      </div>
      ${attachmentNote}
      <p style="font-size:12px;color:#888;margin:20px 0 0;border-top:1px solid #eee;padding-top:14px;">
        Anyone with this link can view your event memories — no login required.<br/>
        M.S. Chellamuthu Trust and Research Foundation
      </p>
    </div>
  `;

  const lines = [
    params.customMessage,
    '',
    `View & download all photos and videos (no login needed): ${params.galleryUrl}`,
    ...params.photos.map((url, i) => `Photo ${i + 1}: ${url}`),
    ...params.videos.map((url, i) => `Video ${i + 1}: ${url}`),
    ...(params.mediaLink ? [`Media link: ${params.mediaLink}`] : []),
  ];

  return { html, text: lines.join('\n') };
}
