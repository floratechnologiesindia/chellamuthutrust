import { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Camera, ChevronRight } from 'lucide-react';
import { format } from 'date-fns';
import { usePendingNeedEventMedia, type PendingNeedEventMedia } from '@/hooks/useNeedEventMedia';
import { NeedEventMediaReviewDialog } from '@/components/needs/NeedEventMediaReviewDialog';

export function NeedEventMediaPendingList() {
  const { data: items = [], isLoading } = usePendingNeedEventMedia();
  const [reviewItem, setReviewItem] = useState<PendingNeedEventMedia | null>(null);

  if (isLoading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Requirement media — pending review</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {[1, 2].map((i) => (
            <Skeleton key={i} className="h-16 w-full" />
          ))}
        </CardContent>
      </Card>
    );
  }

  if (!items.length) return null;

  return (
    <>
      <Card className="border-orange-200 bg-orange-50/30">
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Camera className="h-4 w-4 text-orange-600" />
            Requirement media — pending review ({items.length})
          </CardTitle>
          <CardDescription>
            Staff submitted photos/videos or media links. Review, select items to approve, and send to donors.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {items.map((item) => {
            const title = item.title || item.product_name || item.description || 'Requirement';
            const mediaCount =
              (item.completion_photos?.length || 0) +
              (item.completion_videos?.length || 0) +
              (item.media_link ? 1 : 0);
            return (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-background p-3"
              >
                <div className="space-y-1 min-w-0">
                  <p className="font-medium truncate">
                    {item.home_name} · {format(new Date(`${item.date}T12:00:00`), 'dd MMM yyyy')} ·{' '}
                    {title}
                  </p>
                  <p className="text-sm text-muted-foreground truncate">
                    {item.donor_name || 'Donor'} · {mediaCount} item(s)
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="secondary">Awaiting review</Badge>
                  <Button type="button" size="sm" onClick={() => setReviewItem(item)}>
                    Review <ChevronRight className="h-4 w-4 ml-1" />
                  </Button>
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      <NeedEventMediaReviewDialog
        open={Boolean(reviewItem)}
        onOpenChange={(open) => {
          if (!open) setReviewItem(null);
        }}
        item={reviewItem}
        mode="review"
      />
    </>
  );
}
