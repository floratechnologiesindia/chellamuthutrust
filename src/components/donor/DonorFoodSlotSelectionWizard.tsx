import { useMemo, useState } from 'react';
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  format,
  isBefore,
  parseISO,
  startOfDay,
  startOfMonth,
} from 'date-fns';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, IndianRupee } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { supabase } from '@/integrations/supabase/client';
import { useFoodSlotPricingMap } from '@/hooks/useFoodSlotPricing';
import type { FoodSlot, FoodTimeSlot } from '@/hooks/useFoodSlots';
import {
  DONOR_FOOD_CALENDAR_SLOTS,
  FOOD_TIME_SLOT_LABELS,
} from '@/lib/foodSlotConstants';
import {
  buildDonorFoodCart,
  formatCartMealLabel,
  type DonorFoodCartItem,
} from '@/lib/donorFoodCart';
import { DONOR_FOOD_COPY } from '@/lib/donorFoodCopy';
import { cn } from '@/lib/utils';

export interface DonorFoodHome {
  id: string;
  name: string;
  trust_id: string;
}

interface DonorFoodSlotSelectionWizardProps {
  homes: DonorFoodHome[];
  homesLoading?: boolean;
  donorId?: string;
  onContinue: (items: DonorFoodCartItem[]) => void;
}

type WizardStep = 'dates' | 'homes' | 'meals' | 'review';

const STEPS: WizardStep[] = ['dates', 'homes', 'meals', 'review'];

function toggleInSet(prev: Set<string>, id: string): Set<string> {
  const next = new Set(prev);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

export function DonorFoodSlotSelectionWizard({
  homes,
  homesLoading,
  onContinue,
}: DonorFoodSlotSelectionWizardProps) {
  const { priceMap } = useFoodSlotPricingMap();
  const [step, setStep] = useState<WizardStep>('dates');
  const [monthCursor, setMonthCursor] = useState(() => startOfMonth(new Date()));
  const [selectedDates, setSelectedDates] = useState<Set<string>>(new Set());
  const [selectedHomeIds, setSelectedHomeIds] = useState<Set<string>>(new Set());
  const [selectedMeals, setSelectedMeals] = useState<Set<FoodTimeSlot>>(new Set());

  const today = startOfDay(new Date());
  const monthDays = eachDayOfInterval({
    start: startOfMonth(monthCursor),
    end: endOfMonth(monthCursor),
  });

  const dateList = useMemo(() => [...selectedDates].sort(), [selectedDates]);
  const selectedHomes = useMemo(
    () => homes.filter((h) => selectedHomeIds.has(h.id)),
    [homes, selectedHomeIds],
  );
  const mealList = useMemo(
    () => DONOR_FOOD_CALENDAR_SLOTS.filter((m) => selectedMeals.has(m)),
    [selectedMeals],
  );

  const rangeStart = dateList[0];
  const rangeEnd = dateList[dateList.length - 1];
  const homeIdList = selectedHomes.map((h) => h.id);

  const { data: existingSlots = [], isFetching: slotsFetching } = useQuery({
    queryKey: ['donor-food-cart-slots', homeIdList.join(','), rangeStart, rangeEnd],
    queryFn: async () => {
      if (!homeIdList.length || !rangeStart || !rangeEnd) return [] as FoodSlot[];
      const { data, error } = await supabase
        .from('food_slots')
        .select('*')
        .in('home_id', homeIdList)
        .gte('date', rangeStart)
        .lte('date', rangeEnd);
      if (error) throw error;
      return (data || []) as FoodSlot[];
    },
    enabled: homeIdList.length > 0 && !!rangeStart && mealList.length > 0,
  });

  const cart = useMemo(
    () =>
      buildDonorFoodCart({
        dates: dateList,
        homes: selectedHomes,
        meals: mealList,
        priceMap,
        existingSlots,
      }),
    [dateList, selectedHomes, mealList, priceMap, existingSlots],
  );

  const stepIndex = STEPS.indexOf(step);
  const canContinueDates = selectedDates.size > 0;
  const canContinueHomes = selectedHomeIds.size > 0;
  const canContinueMeals = selectedMeals.size > 0 && cart.available.length > 0;

  const goNext = () => {
    if (step === 'dates' && canContinueDates) setStep('homes');
    else if (step === 'homes' && canContinueHomes) setStep('meals');
    else if (step === 'meals' && canContinueMeals) setStep('review');
    else if (step === 'review' && cart.available.length > 0) onContinue(cart.available);
  };

  const goBack = () => {
    if (step === 'homes') setStep('dates');
    else if (step === 'meals') setStep('homes');
    else if (step === 'review') setStep('meals');
  };

  const showTotal = step === 'meals' || step === 'review';

  return (
    <div className="space-y-6">
      <div className="text-center max-w-xl mx-auto">
        <h2 className="donor-section-title">{DONOR_FOOD_COPY.title}</h2>
        <p className="text-sm mt-2" style={{ color: '#666' }}>
          {DONOR_FOOD_COPY.subtitle}
        </p>
      </div>

      <nav className="flex justify-center gap-2 sm:gap-4 flex-wrap" aria-label="Donation steps">
        {STEPS.map((s, i) => {
          const active = s === step;
          const done = i < stepIndex;
          return (
            <div
              key={s}
              className={cn(
                'text-xs sm:text-sm px-3 py-1.5 rounded-full border transition-colors',
                active && 'bg-[#ffca0f] border-[#ffca0f] font-medium text-[#3c3b3b]',
                done && !active && 'border-[#ff6633]/40 text-[#333]',
                !active && !done && 'border-[var(--msc-border)] text-[#999]',
              )}
            >
              {DONOR_FOOD_COPY.steps[s].label}
            </div>
          );
        })}
      </nav>

      <div className="donor-card p-5 sm:p-6 max-w-2xl mx-auto space-y-4">
        <div>
          <h3 className="text-lg font-medium" style={{ color: '#333' }}>
            {DONOR_FOOD_COPY.steps[step].label}
          </h3>
          <p className="text-sm mt-1" style={{ color: '#666' }}>
            {DONOR_FOOD_COPY.steps[step].support}
          </p>
        </div>

        {step === 'dates' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setMonthCursor((m) => addMonths(m, -1))}
                disabled={isBefore(endOfMonth(addMonths(monthCursor, -1)), today)}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="font-medium" style={{ color: '#333' }}>
                {format(monthCursor, 'MMMM yyyy')}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setMonthCursor((m) => addMonths(m, 1))}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
            <div className="grid grid-cols-7 gap-2">
              {monthDays.map((day) => {
                const key = format(day, 'yyyy-MM-dd');
                const past = isBefore(day, today);
                const selected = selectedDates.has(key);
                return (
                  <button
                    key={key}
                    type="button"
                    disabled={past}
                    onClick={() => setSelectedDates((prev) => toggleInSet(prev, key))}
                    className={cn(
                      'aspect-square rounded-lg text-sm transition-colors',
                      past && 'opacity-30 cursor-not-allowed',
                      selected && 'bg-[#ffca0f] text-[#3c3b3b] font-semibold',
                      !selected && !past && 'hover:bg-[rgba(255,202,15,0.25)] border border-[var(--msc-border)]',
                    )}
                  >
                    {format(day, 'd')}
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-center" style={{ color: '#666' }}>
              {selectedDates.size
                ? DONOR_FOOD_COPY.daysSelected(selectedDates.size)
                : DONOR_FOOD_COPY.emptyDates}
            </p>
          </div>
        )}

        {step === 'homes' && (
          <div className="space-y-2">
            {homesLoading ? (
              <Skeleton className="h-24 w-full" />
            ) : (
              homes.map((home) => {
                const selected = selectedHomeIds.has(home.id);
                return (
                  <button
                    key={home.id}
                    type="button"
                    onClick={() => setSelectedHomeIds((prev) => toggleInSet(prev, home.id))}
                    className={cn(
                      'w-full text-left donor-card px-4 py-3 transition-colors',
                      selected && 'ring-2 ring-[#ff6633] bg-[rgba(255,202,15,0.08)]',
                    )}
                  >
                    <span className="flex items-center gap-3">
                      <span
                        className={cn(
                          'h-4 w-4 rounded-full border-2 shrink-0',
                          selected ? 'border-[#ff6633] bg-[#ff6633]' : 'border-[#ccc] bg-white',
                        )}
                      />
                      <span className="font-medium" style={{ color: '#333' }}>
                        {home.name}
                      </span>
                    </span>
                  </button>
                );
              })
            )}
            {!selectedHomeIds.size && (
              <p className="text-xs text-center pt-2" style={{ color: '#666' }}>
                {DONOR_FOOD_COPY.emptyHomes}
              </p>
            )}
          </div>
        )}

        {step === 'meals' && (
          <div className="space-y-3">
            {DONOR_FOOD_CALENDAR_SLOTS.map((meal) => {
              const selected = selectedMeals.has(meal);
              const price = priceMap[meal] ?? 75;
              return (
                <button
                  key={meal}
                  type="button"
                  onClick={() =>
                    setSelectedMeals((prev) => {
                      const next = new Set(prev);
                      if (next.has(meal)) next.delete(meal);
                      else next.add(meal);
                      return next;
                    })
                  }
                  className={cn(
                    'w-full text-left donor-card px-4 py-4 flex items-center justify-between transition-colors',
                    selected && 'ring-2 ring-[#ff6633] bg-[rgba(255,202,15,0.08)]',
                  )}
                >
                  <span className="flex items-center gap-3">
                    <span
                      className={cn(
                        'h-4 w-4 rounded-full border-2 shrink-0',
                        selected ? 'border-[#ff6633] bg-[#ff6633]' : 'border-[#ccc] bg-white',
                      )}
                    />
                    <span className="font-medium" style={{ color: '#333' }}>
                      {FOOD_TIME_SLOT_LABELS[meal]}
                    </span>
                  </span>
                  <span className="flex items-center text-sm font-medium" style={{ color: '#333' }}>
                    <IndianRupee className="h-3.5 w-3.5" />
                    {price.toLocaleString('en-IN')}
                  </span>
                </button>
              );
            })}
            {!selectedMeals.size && (
              <p className="text-xs text-center" style={{ color: '#666' }}>
                {DONOR_FOOD_COPY.emptyMeals}
              </p>
            )}
            {selectedMeals.size > 0 && cart.available.length === 0 && !slotsFetching && (
              <p className="text-sm text-center pt-2" style={{ color: '#666' }}>
                {DONOR_FOOD_COPY.noneAvailable}
              </p>
            )}
            {cart.unavailable.length > 0 && cart.available.length > 0 && (
              <p className="text-xs text-center" style={{ color: '#666' }}>
                {DONOR_FOOD_COPY.someBooked}
              </p>
            )}
          </div>
        )}

        {step === 'review' && (
          <div className="space-y-4">
            <p className="text-sm" style={{ color: '#333' }}>
              {DONOR_FOOD_COPY.reviewThanks(cart.available.length, selectedHomes.length)}
            </p>
            <p className="text-xs" style={{ color: '#666' }}>
              {DONOR_FOOD_COPY.reviewSoft}
            </p>
            <ul className="divide-y max-h-56 overflow-y-auto rounded-lg border border-[var(--msc-border)]">
              {cart.available.map((item) => (
                <li
                  key={`${item.date}-${item.homeId}-${item.timeSlot}`}
                  className="flex justify-between gap-2 px-3 py-2 text-sm"
                >
                  <span style={{ color: '#333' }}>
                    {format(parseISO(item.date), 'dd MMM yyyy')} · {item.homeName} ·{' '}
                    {formatCartMealLabel(item.timeSlot)}
                  </span>
                  <span className="flex items-center shrink-0 font-medium">
                    <IndianRupee className="h-3 w-3" />
                    {item.amount.toLocaleString('en-IN')}
                  </span>
                </li>
              ))}
            </ul>
            {cart.unavailable.length > 0 && (
              <details className="text-xs" style={{ color: '#666' }}>
                <summary className="cursor-pointer">
                  {DONOR_FOOD_COPY.unavailableHeading(cart.unavailable.length)}
                </summary>
                <ul className="mt-2 space-y-1 pl-1">
                  {cart.unavailable.map((item) => (
                    <li key={`u-${item.date}-${item.homeId}-${item.timeSlot}`}>
                      {format(parseISO(item.date), 'dd MMM')} · {item.homeName} ·{' '}
                      {formatCartMealLabel(item.timeSlot)} — {item.reason}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
      </div>

      {showTotal && (
        <div className="sticky bottom-3 z-10 max-w-2xl mx-auto">
          <div className="donor-card px-4 py-3 shadow-md flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white/95 backdrop-blur">
            <div>
              <p className="text-xs uppercase tracking-wide" style={{ color: '#999' }}>
                {DONOR_FOOD_COPY.stickyLabel}
              </p>
              <p className="flex items-center text-xl font-semibold" style={{ color: '#333' }}>
                <IndianRupee className="h-5 w-5" />
                {cart.total.toLocaleString('en-IN')}
              </p>
              <p className="text-xs" style={{ color: '#666' }}>
                {cart.available.length} meal{cart.available.length === 1 ? '' : 's'}
                {selectedHomes.length ? ` · ${selectedHomes.length} home${selectedHomes.length === 1 ? '' : 's'}` : ''}
                {selectedDates.size ? ` · ${selectedDates.size} day${selectedDates.size === 1 ? '' : 's'}` : ''}
                {' · '}
                {DONOR_FOOD_COPY.stickyHint}
              </p>
            </div>
            <div className="flex gap-2 justify-end">
              {stepIndex > 0 && (
                <Button type="button" variant="outline" className="donor-btn donor-btn-outline" onClick={goBack}>
                  {DONOR_FOOD_COPY.back}
                </Button>
              )}
              <Button
                type="button"
                className="donor-btn donor-btn-primary"
                disabled={
                  (step === 'meals' && !canContinueMeals) ||
                  (step === 'review' && cart.available.length === 0) ||
                  slotsFetching
                }
                onClick={goNext}
              >
                {step === 'review' ? DONOR_FOOD_COPY.continueToDetails : DONOR_FOOD_COPY.continue}
              </Button>
            </div>
          </div>
        </div>
      )}

      {!showTotal && (
        <div className="flex justify-between max-w-2xl mx-auto gap-2">
          {stepIndex > 0 ? (
            <Button type="button" variant="outline" className="donor-btn donor-btn-outline" onClick={goBack}>
              {DONOR_FOOD_COPY.back}
            </Button>
          ) : (
            <span />
          )}
          <Button
            type="button"
            className="donor-btn donor-btn-primary"
            disabled={
              (step === 'dates' && !canContinueDates) || (step === 'homes' && !canContinueHomes)
            }
            onClick={goNext}
          >
            {DONOR_FOOD_COPY.continue}
          </Button>
        </div>
      )}
    </div>
  );
}
