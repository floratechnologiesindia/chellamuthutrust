import { useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Megaphone, Loader2, Upload, X, Search } from 'lucide-react';
import { MainLayout } from '@/components/layout/MainLayout';
import { SuperAdminNav } from '@/components/layout/SuperAdminNav';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Skeleton } from '@/components/ui/skeleton';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useAuth } from '@/contexts/AuthContext';
import { useDonors, type DonorWithStats } from '@/hooks/useDonors';
import { supabase } from '@/integrations/supabase/client';
import { WEBSITE_URL } from '@/lib/portal';
import { toast } from 'sonner';

const PROMO_BUCKET = 'whatsapp-promo';
const MAX_DONORS = 200;

/** Fixed AskEva template wrapper — only the middle line is staff-editable ({{2}}). */
const PROMO_GREETING_PREFIX = 'Dear ';
const PROMO_GREETING_SUFFIX = ',';
const PROMO_CLOSING =
  'Thank you for your continued support of M.S. Chellamuthu Trust & Research Foundation. We look forward to staying connected with you.';

type SendResult = {
  sent: number;
  skipped: number;
  failed: number;
  details?: {
    sent: Array<{ donorId: string; name: string }>;
    skipped: Array<{ donorId: string; name?: string; reason: string }>;
    failed: Array<{ donorId: string; name?: string; error: string }>;
  };
  ctaSuffix?: string;
};

export default function WhatsAppPromotion() {
  const { user } = useAuth();
  const { data: donors = [], isLoading } = useDonors();
  const [content, setContent] = useState('');
  const [ctaUrl, setCtaUrl] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [imagePreview, setImagePreview] = useState('');
  const [uploading, setUploading] = useState(false);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [lastResult, setLastResult] = useState<SendResult | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return donors;
    return donors.filter((d) => {
      const hay = `${d.name || ''} ${d.phone || ''} ${d.email || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [donors, search]);

  const withPhone = useMemo(
    () => filtered.filter((d) => !!d.phone?.trim()),
    [filtered],
  );

  const selectedCount = selected.size;
  const selectedWithPhone = useMemo(() => {
    let n = 0;
    for (const id of selected) {
      const d = donors.find((x) => x.id === id);
      if (d?.phone?.trim()) n += 1;
    }
    return n;
  }, [selected, donors]);

  const toggleDonor = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else {
        if (next.size >= MAX_DONORS) {
          toast.error(`You can select at most ${MAX_DONORS} donors`);
          return prev;
        }
        next.add(id);
      }
      return next;
    });
  };

  const selectAllMatching = () => {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const d of withPhone) {
        if (next.size >= MAX_DONORS) break;
        next.add(d.id);
      }
      return next;
    });
  };

  const clearSelection = () => setSelected(new Set());

  const handleImage = async (file: File | null) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Please upload an image file');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error('Image must be under 5 MB');
      return;
    }
    setUploading(true);
    try {
      const ext = file.name.split('.').pop() || 'jpg';
      const path = `${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
      const { data, error } = await supabase.storage.from(PROMO_BUCKET).upload(path, file);
      if (error) throw new Error(error.message);
      const publicUrl =
        (data as { publicUrl?: string } | null)?.publicUrl ||
        supabase.storage.from(PROMO_BUCKET).getPublicUrl(path).data.publicUrl;
      setImageUrl(publicUrl);
      setImagePreview(URL.createObjectURL(file));
      toast.success('Image uploaded');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const sendMutation = useMutation({
    mutationFn: async (): Promise<SendResult> => {
      const { data, error } = await supabase.functions.invoke('send-whatsapp-promotion', {
        body: {
          content: content.trim(),
          imageUrl,
          donorIds: [...selected],
          ctaUrl: ctaUrl.trim() || undefined,
        },
      });
      if (error) throw new Error(error.message);
      return data as SendResult;
    },
    onSuccess: (data) => {
      setLastResult(data);
      setConfirmOpen(false);
      toast.success(
        `Sent ${data.sent}. Skipped ${data.skipped}. Failed ${data.failed}.`,
      );
    },
    onError: (err: Error) => {
      toast.error(err.message || 'Send failed');
    },
  });

  const canSend =
    !!content.trim() &&
    !!imageUrl &&
    selectedCount > 0 &&
    !uploading &&
    !sendMutation.isPending;

  if (user?.role !== 'super_admin' && user?.role !== 'admin') {
    return (
      <MainLayout>
        <p className="p-6 text-muted-foreground">You do not have access to this page.</p>
      </MainLayout>
    );
  }

  return (
    <MainLayout>
      <SuperAdminNav />
      <div className="container mx-auto px-4 py-6 space-y-6 max-w-5xl">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2">
            <Megaphone className="h-6 w-6" />
            WhatsApp Promotion
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Compose a message with image and optional website link, then send to selected donors via
            AskEva.
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Message</CardTitle>
              <CardDescription>
                Uses AskEva template <code className="text-xs">donor_promotion</code>
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="promo-content">Message body *</Label>
                <div className="rounded-lg border bg-muted/30 text-sm overflow-hidden">
                  <p className="px-3 pt-3 pb-1 text-muted-foreground select-none">
                    {PROMO_GREETING_PREFIX}
                    <span className="inline-flex items-center rounded bg-primary/10 px-1.5 py-0.5 text-xs font-medium text-primary">
                      Donor name
                    </span>
                    {PROMO_GREETING_SUFFIX}
                  </p>
                  <Textarea
                    id="promo-content"
                    rows={4}
                    placeholder="Write your promo message here…"
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    className="border-0 rounded-none bg-background shadow-none focus-visible:ring-0 resize-y min-h-[96px]"
                  />
                  <p className="px-3 pt-1 pb-3 text-muted-foreground select-none leading-relaxed">
                    {PROMO_CLOSING}
                  </p>
                </div>
                <p className="text-xs text-muted-foreground">
                  Greeting and closing are fixed in the AskEva template — only the middle section is
                  sent as the variable content.
                </p>
              </div>

              <div className="space-y-2">
                <Label>Image *</Label>
                {imagePreview || imageUrl ? (
                  <div className="relative rounded-lg border overflow-hidden">
                    <img
                      src={imagePreview || imageUrl}
                      alt="Promotion"
                      className="w-full max-h-56 object-contain bg-muted"
                    />
                    <Button
                      type="button"
                      size="icon"
                      variant="secondary"
                      className="absolute top-2 right-2 h-8 w-8"
                      onClick={() => {
                        setImageUrl('');
                        setImagePreview('');
                      }}
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                ) : (
                  <label className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed p-8 cursor-pointer hover:bg-muted/40">
                    {uploading ? (
                      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                    ) : (
                      <Upload className="h-6 w-6 text-muted-foreground" />
                    )}
                    <span className="text-sm text-muted-foreground">
                      Upload image (max 5 MB)
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      disabled={uploading}
                      onChange={(e) => handleImage(e.target.files?.[0] || null)}
                    />
                  </label>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="promo-cta">CTA link (optional)</Label>
                <Input
                  id="promo-cta"
                  placeholder={`${WEBSITE_URL}/donate-now/`}
                  value={ctaUrl}
                  onChange={(e) => setCtaUrl(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Opens as a WhatsApp button on {WEBSITE_URL}. Leave blank for the homepage.
                </p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Donors</CardTitle>
              <CardDescription>
                {selectedCount} selected · {selectedWithPhone} with phone · max {MAX_DONORS}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  className="pl-8"
                  placeholder="Search name, phone, email…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" onClick={selectAllMatching}>
                  Select all matching with phone
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={clearSelection}>
                  Clear
                </Button>
              </div>

              <div className="border rounded-lg max-h-80 overflow-y-auto divide-y">
                {isLoading ? (
                  <div className="p-3 space-y-2">
                    <Skeleton className="h-8 w-full" />
                    <Skeleton className="h-8 w-full" />
                    <Skeleton className="h-8 w-full" />
                  </div>
                ) : filtered.length === 0 ? (
                  <p className="p-4 text-sm text-muted-foreground">No donors match.</p>
                ) : (
                  filtered.map((d: DonorWithStats) => {
                    const hasPhone = !!d.phone?.trim();
                    return (
                      <label
                        key={d.id}
                        className="flex items-start gap-3 p-3 cursor-pointer hover:bg-muted/40"
                      >
                        <Checkbox
                          checked={selected.has(d.id)}
                          onCheckedChange={() => toggleDonor(d.id)}
                          disabled={!hasPhone && !selected.has(d.id)}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium truncate">{d.name}</p>
                          <p className="text-xs text-muted-foreground truncate">
                            {hasPhone ? d.phone : 'No phone — cannot send'}
                            {d.email ? ` · ${d.email}` : ''}
                          </p>
                        </div>
                      </label>
                    );
                  })
                )}
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="flex justify-end gap-2">
          <Button disabled={!canSend} onClick={() => setConfirmOpen(true)}>
            {sendMutation.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            Send to {selectedCount || 0} donor{selectedCount === 1 ? '' : 's'}
          </Button>
        </div>

        {lastResult && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Last send result</CardTitle>
            </CardHeader>
            <CardContent className="text-sm space-y-1">
              <p>
                Sent <strong>{lastResult.sent}</strong> · Skipped{' '}
                <strong>{lastResult.skipped}</strong> · Failed{' '}
                <strong>{lastResult.failed}</strong>
              </p>
              {lastResult.ctaSuffix !== undefined && (
                <p className="text-muted-foreground">
                  CTA path: {lastResult.ctaSuffix || '(homepage)'}
                </p>
              )}
              {!!lastResult.details?.failed?.length && (
                <ul className="list-disc pl-5 text-destructive">
                  {lastResult.details.failed.slice(0, 10).map((f) => (
                    <li key={f.donorId}>
                      {f.name || f.donorId}: {f.error}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        )}
      </div>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Send WhatsApp promotion?</AlertDialogTitle>
            <AlertDialogDescription>
              This will send to up to {selectedWithPhone} donor
              {selectedWithPhone === 1 ? '' : 's'} with a phone number
              {selectedCount > selectedWithPhone
                ? ` (${selectedCount - selectedWithPhone} without phone will be skipped)`
                : ''}
              .
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={sendMutation.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={sendMutation.isPending}
              onClick={(e) => {
                e.preventDefault();
                sendMutation.mutate();
              }}
            >
              {sendMutation.isPending ? 'Sending…' : 'Send'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </MainLayout>
  );
}
