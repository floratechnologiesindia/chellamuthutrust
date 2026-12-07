import { cn } from '@/lib/utils';
import { isMscBrandedPortal } from '@/lib/portal';

const donorLegend = [
  { label: 'Open', color: 'donor-legend-swatch-need' },
  { label: 'Booked', color: 'donor-legend-swatch-paid' },
];

const staffLegend = [
  { label: 'Open (unit prep)', color: 'bg-success/80' },
  { label: 'Booked / Yet to Pay', color: 'bg-warning' },
  { label: 'Paid (unit prep)', color: 'bg-destructive' },
  { label: 'Outside Food', color: 'bg-teal-600 ring-2 ring-teal-300' },
];

interface FoodSlotLegendProps {
  className?: string;
}

export function FoodSlotLegend({ className }: FoodSlotLegendProps) {
  const useDonorStyles = isMscBrandedPortal();
  const items = useDonorStyles ? donorLegend : staffLegend;

  return (
    <div className={cn('flex flex-wrap items-center gap-4', className)}>
      {items.map((item) => (
        <div key={item.label} className="flex items-center gap-2">
          <div className={cn('w-4 h-4 rounded', item.color)} />
          <span className="text-sm text-muted-foreground">{item.label}</span>
        </div>
      ))}
    </div>
  );
}
