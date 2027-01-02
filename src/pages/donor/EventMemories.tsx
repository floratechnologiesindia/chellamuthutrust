import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { DonorLayout } from '@/components/layout/donor/DonorLayout';
import {
  Calendar,
  Download,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Loader2,
  MapPin,
  X,
} from 'lucide-react';
import { normalizeMediaUrl } from '@/lib/mediaUrl';

const API_BASE = import.meta.env.VITE_API_URL || '/api';

interface PublicMemoriesData {
  kind: 'food_slot' | 'need';
  title: string;
  home_name: string;
  home_city?: string | null;
  date: string;
  formatted_date: string;
  donor_name: string;
  notes?: string | null;
  photos: string[];
  videos: string[];
  media_link?: string | null;
  expired: boolean;
  approved_at?: string | null;
}

const EventMemories = () => {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<PublicMemoriesData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setError('Invalid memories link.');
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    fetch(`${API_BASE}/public/memories/${encodeURIComponent(token)}`)
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || 'Could not load event memories.');
        return body as PublicMemoriesData;
      })
      .then((payload) => {
        if (!cancelled) setData(payload);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load event memories.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  const photos = (data?.photos || []).map(normalizeMediaUrl).filter(Boolean);
  const videos = (data?.videos || []).map(normalizeMediaUrl).filter(Boolean);
  const mediaLink = data?.media_link?.trim() || null;
  const hasAnyMedia = photos.length > 0 || videos.length > 0 || Boolean(mediaLink);

  return (
    <DonorLayout>
      <section className="donor-section py-10 md:py-14 bg-[#fafafa] min-h-[65vh]">
        <div className="donor-container">
          <div className="mx-auto max-w-4xl space-y-6">
            {loading ? (
              <div className="rounded-2xl border border-[#e8e8e8] bg-white p-12 text-center shadow-sm">
                <Loader2 className="h-7 w-7 animate-spin mx-auto mb-3 text-[#ff6633]" />
                <p className="text-sm text-[#666]">Loading your event memories…</p>
              </div>
            ) : error || !data ? (
              <div className="rounded-2xl border border-[#e8e8e8] bg-white p-10 text-center shadow-sm space-y-2">
                <h1 className="text-xl font-semibold text-[#222]" style={{ fontFamily: 'Rubik, sans-serif' }}>
                  Memories Not Found
                </h1>
                <p className="text-sm text-[#666]">
                  {error || 'This link may be invalid or no longer available.'}
                </p>
              </div>
            ) : (
              <>
                <div className="rounded-2xl border border-[#e8e8e8] bg-white p-6 sm:p-8 shadow-sm space-y-3">
                  <span className="inline-flex items-center rounded-full bg-[#fff5eb] px-3 py-1 text-xs font-medium text-[#ff6633]">
                    Event Memories
                  </span>
                  <h1 className="text-2xl sm:text-3xl font-semibold text-[#222]" style={{ fontFamily: 'Rubik, sans-serif' }}>
                    {data.title}
                  </h1>
                  <div className="flex flex-wrap items-center gap-4 text-sm text-[#555]">
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="h-4 w-4 text-[#ff6633]" />
                      {data.home_name}
                      {data.home_city ? `, ${data.home_city}` : ''}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar className="h-4 w-4 text-[#ff6633]" />
                      {data.formatted_date}
                    </span>
                  </div>
                  {data.notes && (
                    <p className="pt-2 text-sm leading-relaxed text-[#444] border-t border-[#f0f0f0]">
                      {data.notes}
                    </p>
                  )}
                </div>

                {data.expired || !hasAnyMedia ? (
                  <div className="rounded-2xl border border-[#e8e8e8] bg-white p-8 text-center shadow-sm space-y-2">
                    <p className="text-base font-medium text-[#333]">
                      {data.expired
                        ? 'These event files have expired after our 180-day storage window.'
                        : 'No photos or videos are available for this event.'}
                    </p>
                    <p className="text-sm text-[#666]">
                      Thank you for your generous support of M.S. Chellamuthu Trust and Research Foundation.
                    </p>
                  </div>
                ) : (
                  <>
                    {photos.length > 0 && (
                      <div className="rounded-2xl border border-[#e8e8e8] bg-white p-6 shadow-sm space-y-4">
                        <div className="flex items-center gap-2">
                          <ImageIcon className="h-5 w-5 text-[#ff6633]" />
                          <h2 className="text-lg font-semibold text-[#222]" style={{ fontFamily: 'Rubik, sans-serif' }}>
                            Photos ({photos.length})
                          </h2>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                          {photos.map((url, idx) => (
                            <div
                              key={url}
                              className="group overflow-hidden rounded-xl border border-[#ececec] bg-[#fafafa] flex flex-col"
                            >
                              <button
                                type="button"
                                onClick={() => setLightboxUrl(url)}
                                className="aspect-[4/3] w-full overflow-hidden bg-black/5 focus:outline-none"
                              >
                                <img
                                  src={url}
                                  alt={`Event photo ${idx + 1}`}
                                  loading="lazy"
                                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                                />
                              </button>
                              <div className="flex items-center justify-between px-3 py-2 text-xs">
                                <span className="text-[#666]">Photo {idx + 1}</span>
                                <a
                                  href={url}
                                  download={`event-photo-${idx + 1}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 font-medium text-[#ff6633] hover:underline"
                                >
                                  <Download className="h-3.5 w-3.5" />
                                  Download
                                </a>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {videos.length > 0 && (
                      <div className="rounded-2xl border border-[#e8e8e8] bg-white p-6 shadow-sm space-y-4">
                        <div className="flex items-center gap-2">
                          <Film className="h-5 w-5 text-[#ff6633]" />
                          <h2 className="text-lg font-semibold text-[#222]" style={{ fontFamily: 'Rubik, sans-serif' }}>
                            Videos ({videos.length})
                          </h2>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          {videos.map((url, idx) => (
                            <div
                              key={url}
                              className="overflow-hidden rounded-xl border border-[#ececec] bg-[#fafafa] flex flex-col"
                            >
                              <video
                                src={url}
                                controls
                                playsInline
                                preload="metadata"
                                className="w-full max-h-[320px] bg-black"
                              />
                              <div className="flex items-center justify-between px-3 py-2 text-xs">
                                <span className="text-[#666]">Video {idx + 1}</span>
                                <a
                                  href={url}
                                  download={`event-video-${idx + 1}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 font-medium text-[#ff6633] hover:underline"
                                >
                                  <Download className="h-3.5 w-3.5" />
                                  Download
                                </a>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {mediaLink && (
                      <div className="rounded-2xl border border-[#e8e8e8] bg-white p-6 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                        <div>
                          <h2 className="text-base font-semibold text-[#222]" style={{ fontFamily: 'Rubik, sans-serif' }}>
                            Full Media Album
                          </h2>
                          <p className="text-xs text-[#666] mt-0.5 break-all">{mediaLink}</p>
                        </div>
                        <a
                          href={mediaLink}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold shrink-0"
                          style={{ backgroundColor: '#ffca0f', color: '#2c2b2b', fontFamily: 'Rubik, sans-serif' }}
                        >
                          <ExternalLink className="h-4 w-4" />
                          Open Media Folder
                        </a>
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        </div>
      </section>

      {lightboxUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
          onClick={() => setLightboxUrl(null)}
          role="dialog"
          aria-modal="true"
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            className="absolute top-4 right-4 rounded-full bg-white/15 p-2 text-white hover:bg-white/25"
            aria-label="Close preview"
          >
            <X className="h-6 w-6" />
          </button>
          <img
            src={lightboxUrl}
            alt="Event memory preview"
            className="max-h-[90vh] max-w-[95vw] rounded-lg object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </DonorLayout>
  );
};

export default EventMemories;
