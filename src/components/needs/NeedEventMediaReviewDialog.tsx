import { useState, useEffect } from 'react';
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
import { Loader2, CheckCircle2, XCircle, Send, Link2 } from 'lucide-react';
import { format } from 'date-fns';
import {
  useApproveNeedEventMedia,
  useRejectNeedEventMedia,
  useSendNeedEventMedia,
  type PendingNeedEventMedia,
} from '@/hooks/useNeedEventMedia';

interface NeedEventMediaReviewDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  item: PendingNeedEventMedia | null;
  mode?: 'review' | 'send';
}

export function NeedEventMediaReviewDialog({
  open,
  onOpenChange,
  item,
  mode = 'review',
}: NeedEventMediaReviewDialogProps) {
  const [rejectNotes, setRejectNotes] = useState('');
  const [donorMessage, setDonorMessage] = useState('');
  const [showReject, setShowReject] = useState(false);
  const approve = useApproveNeedEventMedia();
  const reject = useRejectNeedEventMedia();
  const send = useSendNeedEventMedia();

  useEffect(() => {
    if (!item || !open) return;
    setDonorMessage(
      `Dear ${item.donor_name || 'Donor'},\n\nThank you for sponsoring "${item.title || item.product_name || item.description || 'requirement'}" at ${item.home_name}. Please find the event photos and media below.\n\nWith gratitude,\nMSC Trust`,
    );
    setRejectNotes('');
    setShowReject(false);
  }, [item, open]);

  if (!item) return null;

  const busy = approve.isPending || reject.isPending || send.isPending;
  const displayTitle = item.title || item.product_name || item.description || 'Requirement';

  const handleSend = async (approveFirst: boolean) => {
    if (approveFirst && mode === 'review') {
      await approve.mutateAsync(item.id);
    }
    await send.mutateAsync({ needId: item.id, customMessage: donorMessage });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {mode === 'send' ? 'Send requirement media to donor' : 'Review requirement media'}
          </DialogTitle>
          <DialogDescription>
            {item.home_name} · {format(new Date(`${item.date}T12:00:00`), 'dd MMM yyyy')} · {displayTitle}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {item.completion_notes && (
            <div className="rounded-lg border p-3 text-sm">
              <p className="font-medium mb-1">Staff notes</p>
              <p className="text-muted-foreground">{item.completion_notes}</p>
            </div>
          )}

          {(item.completion_photos?.length || 0) > 0 && (
            <div className="space-y-2">
              <Label>Photos ({item.completion_photos.length})</Label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {item.completion_photos.map((url) => (
                  <a
                    key={url}
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    className="aspect-square rounded-md overflow-hidden border hover:opacity-90"
                  >
                    <img src={url} alt="" className="h-full w-full object-cover" />
                  </a>
                ))}
              </div>
            </div>
          )}

          {item.media_link && (
            <div className="space-y-2">
              <Label>Media link</Label>
              <a
                href={item.media_link}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-2 rounded border p-2 text-sm hover:bg-muted/50 break-all"
              >
                <Link2 className="h-4 w-4 shrink-0" />
                <span>{item.media_link}</span>
              </a>
            </div>
          )}

          {!showReject && (
            <div className="space-y-2">
              <Label>Message to donor (editable)</Label>
              <Textarea
                value={donorMessage}
                onChange={(e) => setDonorMessage(e.target.value)}
                rows={6}
              />
            </div>
          )}

          {showReject && mode === 'review' && (
            <div className="space-y-2">
              <Label>Rejection feedback</Label>
              <Textarea
                value={rejectNotes}
                onChange={(e) => setRejectNotes(e.target.value)}
                placeholder="Explain what needs to be corrected..."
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
              <Button type="button" disabled={busy || !donorMessage.trim()} onClick={() => handleSend(false)}>
                {send.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                <Send className="h-4 w-4 mr-1" /> Send to donor
              </Button>
            </>
          ) : !showReject ? (
            <>
              <Button type="button" variant="outline" disabled={busy} onClick={() => setShowReject(true)}>
                <XCircle className="h-4 w-4 mr-1" /> Reject
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => approve.mutate(item.id, { onSuccess: () => onOpenChange(false) })}
              >
                {approve.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                <CheckCircle2 className="h-4 w-4 mr-1" /> Approve only
              </Button>
              <Button type="button" disabled={busy || !donorMessage.trim()} onClick={() => handleSend(true)}>
                {(approve.isPending || send.isPending) && (
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                )}
                <Send className="h-4 w-4 mr-1" /> Approve &amp; send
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
                  await reject.mutateAsync({ needId: item.id, notes: rejectNotes });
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
