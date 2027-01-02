import { useState, useRef, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Upload, X, Loader2, Image as ImageIcon, Link2, Film } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { normalizeMediaUrl } from '@/lib/mediaUrl';

const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/bmp', 'image/tiff'];
const ALLOWED_VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'];
const ALLOWED_MEDIA_TYPES = [...ALLOWED_IMAGE_TYPES, ...ALLOWED_VIDEO_TYPES];
const MAX_FILE_BYTES = 100 * 1024 * 1024;

function isVideoUrl(url: string): boolean {
  return /\.(mp4|webm|mov)(\?|$)/i.test(url) || url.includes('video/');
}

export interface NeedEventMediaTarget {
  id: string;
  description?: string | null;
  product_name?: string | null;
  completion_photos?: string[] | null;
  completion_videos?: string[] | null;
  media_link?: string | null;
  completion_notes?: string | null;
  event_media_status?: string | null;
  event_media_rejection_notes?: string | null;
}

interface NeedEventMediaDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  need: NeedEventMediaTarget;
  onSubmit: (data: { notes: string; photoUrls: string[]; mediaLink: string }) => Promise<void>;
}

export function NeedEventMediaDialog({
  open,
  onOpenChange,
  need,
  onSubmit,
}: NeedEventMediaDialogProps) {
  const [notes, setNotes] = useState(need.completion_notes || '');
  const [photoUrls, setPhotoUrls] = useState<string[]>([
    ...(need.completion_photos || []),
    ...(need.completion_videos || []),
  ]);
  const [mediaLink, setMediaLink] = useState(need.media_link || '');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const photoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setNotes(need.completion_notes || '');
    setPhotoUrls([...(need.completion_photos || []), ...(need.completion_videos || [])]);
    setMediaLink(need.media_link || '');
  }, [open, need]);

  const title = need.description || need.product_name || 'Requirement';
  const isResubmit = need.event_media_status === 'REJECTED';
  const hasExisting =
    (need.completion_photos?.length || 0) > 0 ||
    (need.completion_videos?.length || 0) > 0 ||
    Boolean(need.media_link);

  const uploadPhotos = async (files: FileList) => {
    const list = Array.from(files);
    const tooLarge = list.filter((f) => f.size > MAX_FILE_BYTES);
    const rejected = list.filter((f) => !ALLOWED_MEDIA_TYPES.includes(f.type));
    const validFiles = list.filter(
      (f) => ALLOWED_MEDIA_TYPES.includes(f.type) && f.size <= MAX_FILE_BYTES,
    );
    if (tooLarge.length) toast.error('Each file must be 100 MB or smaller.');
    if (rejected.length) {
      toast.error('Only JPG, PNG, WEBP, MP4, WEBM, and MOV files are allowed.');
    }
    if (!validFiles.length) return;

    setIsUploading(true);
    const uploaded: string[] = [];
    try {
      for (const file of validFiles) {
        const fileExt = file.name.split('.').pop() || (file.type.startsWith('video/') ? 'mp4' : 'jpg');
        const fileName = `need-${need.id}-${Date.now()}-${Math.random().toString(36).substring(7)}.${fileExt}`;
        const filePath = `need/${fileName}`;
        const { data, error: uploadError } = await supabase.storage
          .from('completion-reports')
          .upload(filePath, file);
        if (uploadError || !data) {
          toast.error(`Failed to upload ${file.name}`);
          continue;
        }
        const uploadData = data as { path?: string; publicUrl?: string };
        const publicUrl =
          uploadData.publicUrl ||
          supabase.storage.from('completion-reports').getPublicUrl(uploadData.path || filePath).data.publicUrl;
        const normalized = normalizeMediaUrl(publicUrl);
        if (normalized) uploaded.push(normalized);
      }
      if (uploaded.length) {
        setPhotoUrls((prev) => [...prev, ...uploaded]);
        toast.success(`${uploaded.length} file(s) uploaded`);
      }
    } finally {
      setIsUploading(false);
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  };

  const handleSubmit = async () => {
    if (!photoUrls.length && !mediaLink.trim()) {
      toast.error('Upload at least one photo/video or provide a media link');
      return;
    }
    setIsSubmitting(true);
    try {
      await onSubmit({ notes, photoUrls, mediaLink: mediaLink.trim() });
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to save event media');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isResubmit
              ? 'Resubmit event media'
              : hasExisting
                ? 'Update event photos / videos'
                : 'Upload event photos / videos'}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <p className="text-sm text-muted-foreground line-clamp-2">{title}</p>

          {isResubmit && need.event_media_rejection_notes && (
            <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
              <p className="font-medium text-destructive mb-1">Rejection feedback</p>
              <p>{need.event_media_rejection_notes}</p>
            </div>
          )}

          <div className="space-y-2">
            <Label>Notes (optional)</Label>
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Brief note about the completed work…"
              rows={3}
            />
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <Label>Photos & videos</Label>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isUploading}
                onClick={() => photoInputRef.current?.click()}
              >
                <Upload className="h-3.5 w-3.5 mr-1" /> Add files
              </Button>
              <input
                ref={photoInputRef}
                type="file"
                accept={[...ALLOWED_MEDIA_TYPES, '.jpg', '.jpeg', '.png', '.webp', '.mp4', '.webm', '.mov'].join(',')}
                multiple
                className="hidden"
                onChange={(e) => e.target.files && uploadPhotos(e.target.files)}
              />
            </div>
            {photoUrls.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {photoUrls.map((url) => {
                  const displayUrl = normalizeMediaUrl(url) || url;
                  const video = isVideoUrl(displayUrl);
                  return (
                    <div key={url} className="relative h-16 w-16 rounded-md overflow-hidden border bg-muted">
                      {video ? (
                        <video src={displayUrl} className="h-full w-full object-cover" muted />
                      ) : (
                        <img src={displayUrl} alt="" className="h-full w-full object-cover" />
                      )}
                      <button
                        type="button"
                        className="absolute top-0.5 right-0.5 rounded-full bg-black/60 p-0.5"
                        onClick={() => setPhotoUrls((prev) => prev.filter((u) => u !== url))}
                      >
                        <X className="h-3 w-3 text-white" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="need-media-link">Media link (photo / video)</Label>
            <div className="relative">
              <Link2 className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                id="need-media-link"
                value={mediaLink}
                onChange={(e) => setMediaLink(e.target.value)}
                placeholder="https://drive.google.com/…"
                className="pl-9"
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Upload media in Google Workspace and paste the shareable link. Visible to donors after admin approval.
            </p>
          </div>

          {photoUrls.length > 0 && (
            <Badge variant="secondary">
              {photoUrls.some((u) => isVideoUrl(u)) ? (
                <Film className="h-3 w-3 mr-1" />
              ) : (
                <ImageIcon className="h-3 w-3 mr-1" />
              )}
              {photoUrls.length} file(s)
            </Badge>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" disabled={isSubmitting || isUploading} onClick={handleSubmit}>
            {(isSubmitting || isUploading) && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {isResubmit ? 'Resubmit for review' : 'Submit for admin review'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
