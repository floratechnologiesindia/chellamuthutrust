import { useState, useEffect, useMemo } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Loader2, XCircle, Send, Link2, ExternalLink } from 'lucide-react';
import { format } from 'date-fns';
import { formatFoodSlotLabel } from '@/lib/foodSlotConstants';
import { defaultFoodEventDonorMessage } from '@/lib/foodEventMediaUtils';
import type { FoodTimeSlot } from '@/hooks/useFoodSlots';
import {
  useApproveFoodEventMedia,
  useRejectFoodEventMedia,
  useSendFoodEventMedia,
  type PendingFoodEventMedia,
} from '@/hooks/useFoodEventMedia';
import { cn } from '@/lib/utils';

const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v|avi|mkv)(\?|$)/i;
function isVideoUrl(url: string) {
  return VIDEO_EXT_RE.test(url) || /\/video\//i.test(url);
}

interface FoodEventMediaReviewDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  item: PendingFoodEventMedia | null;
  mode?: 'review' | 'send';
}

export function FoodEventMediaReviewDialog({
  open,
  onOpenChange,
  item,
  mode = 'review',
}: FoodEventMediaReviewDialogProps) {
  const [rejectNotes, setRejectNotes] = useState('');
  const [donorMessage, setDonorMessage] = useState('');
  const [showReject, setShowReject] = useState(false);
  const [selectedPhotos, setSelectedPhotos] = useState<string[]>([]);
  const [selectedVideos, setSelectedVideos] = useState<string[]>([]);
  const [approveMediaLink, setApproveMediaLink] = useState(true);

  const approve = useApproveFoodEventMedia();
  const reject = useRejectFoodEventMedia();
  const send = useSendFoodEventMedia();

  const { photos, videos } = useMemo(() => {
    if (!item) return { photos: [] as string[], videos: [] as string[] };
    const p: string[] = [];
    const v: string[] = [];
    const seen = new Set<string>();
    for (const url of [...(item.completion_photos || []), ...(item.completion_videos || [])]) {
      if (!url || seen.has(url)) continue;
      seen.add(url);
      if (isVideoUrl(url)) v.push(url);
      else p.push(url);
    }
    return { photos: p, videos: v };
  }, [item]);

  const slotLabel = item
    ? formatFoodSlotLabel(item.time_slot as FoodTimeSlot, item.meal_type)
    : '';

  useEffect(() => {
    if (!item || !open) return;
    setDonorMessage(
      defaultFoodEventDonorMessage({
        donorName: item.donor_name || 'Donor',
        mealLabel: slotLabel,
        homeName: item.home_name,
        date: item.date,
      }),
    );
    setSelectedPhotos(photos);
    setSelectedVideos(videos);
    setApproveMediaLink(Boolean(item.media_link));
    setRejectNotes('');
    setShowReject(false);
  }, [item, open, slotLabel, photos, videos]);

  if (!item) return null;

  const busy = approve.isPending || reject.isPending || send.isPending;
  const totalCount = photos.length + videos.length + (item.media_link ? 1 : 0);
  const selectedCount =
    selectedPhotos.length + selectedVideos.length + (item.media_link && approveMediaLink ? 1 : 0);

  const togglePhoto = (url: string) => {
    setSelectedPhotos((prev) =>
      prev.includes(url) ? prev.filter((u) => u !== url) : [...prev, url],
    );
  };

  const toggleVideo = (url: string) => {
    setSelectedVideos((prev) =>
      prev.includes(url) ? prev.filter((u) => u !== url) : [...prev, url],
    );
  };

  const selectAll = () => {
    setSelectedPhotos(photos);
    setSelectedVideos(videos);
    setApproveMediaLink(Boolean(item.media_link));
  };

  const deselectAll = () => {
    setSelectedPhotos([]);
    setSelectedVideos([]);
    setApproveMediaLink(false);
  };

  const handleApproveAndSend = async () => {
    await approve.mutateAsync({
      slotId: item.id,
      approvedPhotos: selectedPhotos,
      approvedVideos: selectedVideos,
      approveMediaLink,
      customMessage: donorMessage,
      autoSend: true,
    });
    onOpenChange(false);
  };

  const handleSendExisting = async () => {
    await send.mutateAsync({ slotId: item.id, customMessage: donorMessage });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {mode === 'send' ? 'Send Approved Media to Donor' : 'Review & Approve Event Media'}
          </DialogTitle>
          <DialogDescription>
            {item.home_name} · {format(new Date(`${item.date}T12:00:00`), 'dd MMM yyyy')} · {slotLabel}
            {item.donor_name ? ` · ${item.donor_name}` : ''}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {item.completion_notes && (
            <div className="rounded-lg border p-3 text-sm">
              <p className="font-medium mb-1">Social worker notes</p>
              <p className="text-muted-foreground">{item.completion_notes}</p>
            </div>
          )}

          {mode === 'review' && totalCount > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/40 border px-3 py-2 text-xs">
              <span>
                Select which items to approve — <strong>only checked items</strong> will be shown and sent to the donor.
              </span>
              <div className="flex items-center gap-2">
                <Badge variant="secondary">
                  {selectedCount} / {totalCount} selected
                </Badge>
                <button
                  type="button"
                  onClick={selectAll}
                  className="text-primary hover:underline font-medium"
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={deselectAll}
                  className="text-muted-foreground hover:underline"
                >
                  None
                </button>
              </div>
            </div>
          )}

          {photos.length > 0 && (
            <div className="space-y-2">
              <Label>
                Photos ({mode === 'review' ? `${selectedPhotos.length}/${photos.length} approved` : photos.length})
              </Label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {photos.map((url, idx) => {
                  const checked = mode === 'send' || selectedPhotos.includes(url);
                  return (
                    <div
                      key={url}
                      className={cn(
                        'relative rounded-lg overflow-hidden border transition-all',
                        checked ? 'ring-2 ring-primary border-primary' : 'opacity-45 grayscale',
                      )}
                    >
                      {mode === 'review' && (
                        <label className="absolute top-2 left-2 z-10 flex items-center gap-1.5 rounded-md bg-white/95 px-2 py-1 text-[11px] font-medium shadow cursor-pointer">
                          <Checkbox
                            checked={checked}
                            onCheckedChange={() => togglePhoto(url)}
                          />
                          <span>{checked ? 'Approve' : 'Excluded'}</span>
                        </label>
                      )}
                      <a
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        className="block aspect-square bg-muted"
                        title={`Open photo ${idx + 1} in new tab`}
                      >
                        <img src={url} alt={`Event photo ${idx + 1}`} className="h-full w-full object-cover" />
                      </a>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {videos.length > 0 && (
            <div className="space-y-2">
              <Label>
                Videos ({mode === 'review' ? `${selectedVideos.length}/${videos.length} approved` : videos.length})
              </Label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {videos.map((url, idx) => {
                  const checked = mode === 'send' || selectedVideos.includes(url);
                  return (
                    <div
                      key={url}
                      className={cn(
                        'rounded-lg overflow-hidden border transition-all',
                        checked ? 'ring-2 ring-primary border-primary' : 'opacity-50',
                      )}
                    >
                      {mode === 'review' && (
                        <label className="flex items-center justify-between gap-2 bg-muted/50 px-3 py-2 text-xs font-medium cursor-pointer border-b">
                          <span className="flex items-center gap-2">
                            <Checkbox
                              checked={checked}
                              onCheckedChange={() => toggleVideo(url)}
                            />
                            <span>Video {idx + 1} — {checked ? 'Approve' : 'Excluded'}</span>
                          </span>
                          <a
                            href={url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-primary hover:underline inline-flex items-center gap-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <ExternalLink className="h-3 w-3" />
                            Open
                          </a>
                        </label>
                      )}
                      <video
                        src={url}
                        controls
                        playsInline
                        preload="metadata"
                        className="w-full max-h-52 bg-black"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {item.media_link && (
            <div className="space-y-2">
              <Label>Media link</Label>
              <div
                className={cn(
                  'flex items-center justify-between gap-3 rounded-lg border p-3 text-sm transition-all',
                  mode === 'review' && !approveMediaLink ? 'opacity-50' : 'border-primary/50',
                )}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {mode === 'review' && (
                    <Checkbox
                      checked={approveMediaLink}
                      onCheckedChange={(val) => setApproveMediaLink(Boolean(val))}
                    />
                  )}
                  <Link2 className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <a
                    href={item.media_link}
                    target="_blank"
                    rel="noreferrer"
                    className="truncate text-primary hover:underline"
                  >
                    {item.media_link}
                  </a>
                </div>
                {mode === 'review' && (
                  <Badge variant={approveMediaLink ? 'default' : 'secondary'}>
                    {approveMediaLink ? 'Approved' : 'Excluded'}
                  </Badge>
                )}
              </div>
            </div>
          )}

          {!showReject && (
            <div className="space-y-2">
              <Label>Email message to donor (WhatsApp sends cover photo + public gallery link automatically)</Label>
              <Textarea
                value={donorMessage}
                onChange={(e) => setDonorMessage(e.target.value)}
                rows={5}
              />
            </div>
          )}

          {showReject && mode === 'review' && (
            <div className="space-y-2">
              <Label>Rejection feedback for social worker</Label>
              <Textarea
                value={rejectNotes}
                onChange={(e) => setRejectNotes(e.target.value)}
                placeholder="Explain why the photos/videos need to be re-uploaded..."
                rows={3}
              />
            </div>
          )}
        </div>

        <DialogFooter className="flex-col sm:flex-row gap-2">
          {mode === 'send' ? (
            <>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="button" disabled={busy} onClick={handleSendExisting}>
                {send.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                <Send className="h-4 w-4 mr-1" /> Send to donor
              </Button>
            </>
          ) : !showReject ? (
            <>
              <Button type="button" variant="outline" disabled={busy} onClick={() => setShowReject(true)}>
                <XCircle className="h-4 w-4 mr-1" /> Reject all
              </Button>
              <Button
                type="button"
                disabled={busy || selectedCount === 0}
                onClick={handleApproveAndSend}
              >
                {approve.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                <Send className="h-4 w-4 mr-1" /> Approve selected ({selectedCount}) &amp; send
              </Button>
            </>
          ) : (
            <>
              <Button type="button" variant="outline" disabled={busy} onClick={() => setShowReject(false)}>
                Back
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={busy}
                onClick={async () => {
                  await reject.mutateAsync({ slotId: item.id, notes: rejectNotes });
                  onOpenChange(false);
                }}
              >
                {reject.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                Confirm reject
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function FoodEventMediaStatusBadge({
  status,
  photosSharedAt,
}: {
  status?: string | null;
  photosSharedAt?: string | null;
}) {
  if (photosSharedAt) {
    return <Badge variant="default">Sent to donor</Badge>;
  }
  switch (status) {
    case 'PENDING':
      return <Badge variant="secondary">Awaiting admin review</Badge>;
    case 'APPROVED':
      return <Badge variant="outline">Approved — ready to send</Badge>;
    case 'REJECTED':
      return <Badge variant="destructive">Rejected — re-upload needed</Badge>;
    default:
      return null;
  }
}
