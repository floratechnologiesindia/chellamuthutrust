import { useState, useMemo, useCallback } from 'react';
import { format, startOfMonth, endOfMonth, eachDayOfInterval, addMonths, subMonths, isBefore, startOfDay } from 'date-fns';
import { toast } from 'sonner';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { ChevronLeft, ChevronRight, Loader2, CalendarIcon, X, IndianRupee, CheckSquare, Square } from 'lucide-react';
import { useHomes } from '@/hooks/useHomes';
import { useFoodSlotsAllHomes, FoodTimeSlot, FoodSlotStatus } from '@/hooks/useFoodSlots';
import { useFoodSlotPricingMap } from '@/hooks/useFoodSlotPricing';
import { FoodSlotEditDialog } from './FoodSlotEditDialog';
import { MultiSlotBookingDialog } from './MultiSlotBookingDialog';
import { cn } from '@/lib/utils';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { useQuery } from '@tanstack/react-query';
import type { DonorWithStats } from '@/hooks/useDonors';
import { buildStaffCalendarSlotMap, isSlotBooked } from '@/lib/foodSlotUtils';
import {
  FOOD_TIME_SLOT_SHORT_LABELS,
  STAFF_FOOD_CALENDAR_SLOTS,
  isOutsideFoodSlot,
} from '@/lib/foodSlotConstants';

const TIME_SLOT_LABELS = FOOD_TIME_SLOT_SHORT_LABELS;
const TIME_SLOTS = STAFF_FOOD_CALENDAR_SLOTS;

interface Trust {
  id: string;
  name: string;
}

interface FoodSlotCellData {
  slotId: string | null;
  status: FoodSlotStatus | null;
  note: string | null;
  isOutsideFood: boolean;
}

interface SelectedSlotKey {
  date: string;
  homeId: string;
  homeName: string;
  timeSlot: FoodTimeSlot;
  existingSlotId: string | null;
}

interface FoodDistributionTableViewProps {
  preSelectedDonor?: DonorWithStats;
  /** Limit projects shown (e.g. social worker assigned projects). */
  homeIds?: string[];
  /** Hide trust picker and lock to this trust. */
  lockTrustId?: string;
  /** Start in multi-select booking mode (default true). */
  selectModeDefault?: boolean;
  /**
   * When true, a single click (outside select mode) opens the booking flow for
   * that slot instead of the admin create/edit dialog. Used by the social worker portal.
   */
  singleClickBooking?: boolean;
  /** Called after a successful multi/single slot booking. */
  onBookingComplete?: () => void;
}

export function FoodDistributionTableView({
  preSelectedDonor,
  homeIds,
  lockTrustId,
  selectModeDefault = true,
  singleClickBooking = false,
  onBookingComplete,
}: FoodDistributionTableViewProps) {
  const { priceMap } = useFoodSlotPricingMap();
  const { user } = useAuth();
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedTrustId, setSelectedTrustId] = useState<string>(lockTrustId || '');
  const [selectedDates, setSelectedDates] = useState<Date[]>([]);
  const [selectMode, setSelectMode] = useState(selectModeDefault);
  const [selectedSlots, setSelectedSlots] = useState<Map<string, SelectedSlotKey>>(new Map());
  const [showMultiBookDialog, setShowMultiBookDialog] = useState(false);
  const [singleBookingSlot, setSingleBookingSlot] = useState<SelectedSlotKey | null>(null);
  const [editDialog, setEditDialog] = useState<{
    open: boolean;
    date: string;
    timeSlot: FoodTimeSlot;
    homeId: string;
    homeName: string;
    trustId: string;
    existingSlot: any | null;
  } | null>(null);

  // Fetch trusts
  const { data: trusts = [] } = useQuery({
    queryKey: ['trusts'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('trusts')
        .select('id, name')
        .order('name');
      if (error) throw error;
      return data as Trust[];
    },
  });

  const isSuperAdmin = user?.role === 'super_admin';

  // Auto-select trust
  const effectiveTrustId = useMemo(() => {
    if (lockTrustId) return lockTrustId;
    if (selectedTrustId) return selectedTrustId;
    if (!isSuperAdmin && user?.trust_id) return user.trust_id;
    if (trusts.length > 0) return trusts[0].id;
    return '';
  }, [lockTrustId, selectedTrustId, isSuperAdmin, user?.trust_id, trusts]);

  // Fetch homes filtered by trust (and optional assigned project IDs)
  const { data: allHomes = [] } = useHomes();
  const homes = useMemo(() => {
    let list = allHomes;
    if (effectiveTrustId) list = list.filter((h) => h.trust_id === effectiveTrustId);
    if (homeIds?.length) {
      const allowed = new Set(homeIds);
      list = list.filter((h) => allowed.has(h.id));
    }
    return list;
  }, [allHomes, effectiveTrustId, homeIds]);

  // Calculate date range for the month
  const startDate = format(startOfMonth(currentDate), 'yyyy-MM-dd');
  const endDate = format(endOfMonth(currentDate), 'yyyy-MM-dd');

  // Fetch food slots for all homes in the trust
  const { data: foodSlots = [], isLoading } = useFoodSlotsAllHomes(
    effectiveTrustId,
    startDate,
    endDate
  );

  const todayStart = useMemo(() => startOfDay(new Date()), []);

  // Generate dates in the month from today onward (hide past dates)
  const datesInMonth = useMemo(() => {
    const monthStart = startOfMonth(currentDate);
    const monthEnd = endOfMonth(currentDate);
    const rangeStart = isBefore(monthStart, todayStart) ? todayStart : monthStart;
    if (isBefore(monthEnd, todayStart)) return [];
    return eachDayOfInterval({ start: rangeStart, end: monthEnd });
  }, [currentDate, todayStart]);

  // Filter dates based on selection (still exclude past)
  const displayDates = useMemo(() => {
    const source =
      selectedDates.length > 0
        ? [...selectedDates].sort((a, b) => a.getTime() - b.getTime())
        : datesInMonth;
    return source.filter((d) => !isBefore(d, todayStart));
  }, [datesInMonth, selectedDates, todayStart]);

  // Outside Food bookings appear on the matching meal column
  const slotMap = useMemo(() => buildStaffCalendarSlotMap(foodSlots), [foodSlots]);

  const getSlotData = (date: string, homeId: string, timeSlot: FoodTimeSlot): FoodSlotCellData => {
    const key = `${date}-${homeId}-${timeSlot}`;
    const slot = slotMap.get(key);
    return {
      slotId: slot?.id || null,
      status: (slot?.status as FoodSlotStatus) || null,
      note: slot?.note || null,
      isOutsideFood: isOutsideFoodSlot(slot),
    };
  };

  const getStatusColor = (
    status: FoodSlotStatus | null,
    isSelected: boolean,
    isOutsideFood = false,
  ) => {
    if (isSelected) {
      return 'bg-primary text-primary-foreground ring-2 ring-primary ring-offset-2';
    }
    if (isOutsideFood && status && status !== 'NEED') {
      return status === 'PAID' || String(status).toUpperCase() === 'PAID'
        ? 'bg-teal-700 hover:bg-teal-800 text-white ring-2 ring-teal-300'
        : 'bg-teal-500/90 hover:bg-teal-600 text-white ring-2 ring-teal-300';
    }
    switch (status) {
      case 'BOOKED':
        return 'bg-warning/80 hover:bg-warning text-warning-foreground';
      case 'PAID':
        return 'bg-destructive/80 hover:bg-destructive text-destructive-foreground';
      case 'NEED':
      default:
        return 'bg-success/80 hover:bg-success text-success-foreground';
    }
  };

  const getSlotKey = (date: string, homeId: string, timeSlot: FoodTimeSlot) => {
    return `${date}-${homeId}-${timeSlot}`;
  };

  const handleCellClick = useCallback((date: Date, homeId: string, homeName: string, timeSlot: FoodTimeSlot) => {
    if (isBefore(date, startOfDay(new Date()))) {
      toast.error('Cannot book slots for past dates');
      return;
    }
    const dateStr = format(date, 'yyyy-MM-dd');
    const slotData = getSlotData(dateStr, homeId, timeSlot);
    const key = getSlotKey(dateStr, homeId, timeSlot);
    const existingSlot = slotData.slotId ? slotMap.get(key) : null;
    const booked = isSlotBooked(slotData.status);

    if (selectMode) {
      if (booked) {
        toast.error('This slot is already booked and cannot be selected');
        return;
      }
      setSelectedSlots(prev => {
        const newMap = new Map(prev);
        if (newMap.has(key)) {
          newMap.delete(key);
        } else {
          newMap.set(key, {
            date: dateStr,
            homeId,
            homeName,
            timeSlot,
            existingSlotId: slotData.slotId,
          });
        }
        return newMap;
      });
    } else if (singleClickBooking) {
      if (booked) {
        toast.error('This slot is already booked and cannot be booked again');
        return;
      }
      setSingleBookingSlot({
        date: dateStr,
        homeId,
        homeName,
        timeSlot,
        existingSlotId: slotData.slotId,
      });
    } else {
      // Admin: open the create/edit dialog for the slot (including viewing booked slots).
      setEditDialog({
        open: true,
        date: dateStr,
        timeSlot,
        homeId,
        homeName,
        trustId: effectiveTrustId,
        existingSlot,
      });
    }
  }, [selectMode, singleClickBooking, effectiveTrustId, slotMap]);

  const handlePrevMonth = () => setCurrentDate(prev => subMonths(prev, 1));
  const handleNextMonth = () => setCurrentDate(prev => addMonths(prev, 1));

  const toggleSelectMode = () => {
    setSelectMode(prev => !prev);
    if (selectMode) {
      setSelectedSlots(new Map());
    }
  };

  const clearSelection = () => {
    setSelectedSlots(new Map());
  };

  const handleBookSelected = () => {
    if (selectedSlots.size > 0) {
      setShowMultiBookDialog(true);
    }
  };

  const handleMultiBookSuccess = () => {
    setSelectedSlots(new Map());
    setShowMultiBookDialog(false);
    setSingleBookingSlot(null);
    onBookingComplete?.();
  };

  const bookingSlots = singleBookingSlot
    ? [singleBookingSlot]
    : Array.from(selectedSlots.values());

  if (isLoading) {
    return (
      <Card>
        <CardContent className="flex items-center justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </CardContent>
      </Card>
    );
  }

  return (
    <>
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-4">
          <CardTitle>Food Sponsorship Booking</CardTitle>
          <div className="flex items-center gap-4">
            {/* Select Mode Toggle */}
            <Button
              variant={selectMode ? 'default' : 'outline'}
              size="sm"
              onClick={toggleSelectMode}
              className="flex items-center gap-2"
            >
              {selectMode ? <CheckSquare className="h-4 w-4" /> : <Square className="h-4 w-4" />}
              {selectMode ? 'Exit Select Mode' : 'Select Mode'}
            </Button>

            {/* Trust selector for super admins (hidden when trust is locked or only one org) */}
            {!lockTrustId && isSuperAdmin && trusts.length > 1 && (
              <Select value={effectiveTrustId} onValueChange={setSelectedTrustId}>
                <SelectTrigger className="w-[200px]">
                  <SelectValue placeholder="Select Trust" />
                </SelectTrigger>
                <SelectContent>
                  {trusts.map(trust => (
                    <SelectItem key={trust.id} value={trust.id}>
                      {trust.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

            {/* Date Filter */}
            <div className="flex items-center gap-2">
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="outline" className="flex items-center gap-2">
                    <CalendarIcon className="h-4 w-4" />
                    {selectedDates.length > 0 
                      ? `${selectedDates.length} date${selectedDates.length > 1 ? 's' : ''} selected` 
                      : 'Filter by Date'}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar
                    mode="multiple"
                    selected={selectedDates}
                    onSelect={(dates) =>
                      setSelectedDates(
                        (dates || []).filter((d) => !isBefore(d, todayStart)),
                      )
                    }
                    month={currentDate}
                    onMonthChange={setCurrentDate}
                    disabled={(date) => isBefore(date, todayStart)}
                    fromDate={todayStart}
                    className="pointer-events-auto"
                  />
                </PopoverContent>
              </Popover>
              {selectedDates.length > 0 && (
                <Button 
                  variant="ghost" 
                  size="sm" 
                  onClick={() => setSelectedDates([])}
                  className="flex items-center gap-1"
                >
                  <X className="h-3 w-3" />
                  Clear
                </Button>
              )}
            </div>
            
            {/* Month navigation */}
            <div className="flex items-center gap-2">
              <Button variant="outline" size="icon" onClick={handlePrevMonth}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="font-medium min-w-[140px] text-center">
                {format(currentDate, 'MMMM yyyy')}
              </span>
              <Button variant="outline" size="icon" onClick={handleNextMonth}>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {/* Legend with Pricing */}
          <div className="flex flex-wrap items-center gap-4 mb-4 text-sm">
            <div className="flex items-center gap-2">
              <div className="w-4 h-4 rounded bg-success/80" />
              <span className="text-muted-foreground">Available</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-4 h-4 rounded bg-warning/80" />
              <span className="text-muted-foreground">Booked (Unpaid)</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-4 h-4 rounded bg-destructive/80" />
              <span className="text-muted-foreground">Paid (unit prep)</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-4 h-4 rounded bg-teal-600 ring-2 ring-teal-300" />
              <span className="text-muted-foreground">Outside Food</span>
            </div>
            {selectMode && (
              <div className="flex items-center gap-2">
                <div className="w-4 h-4 rounded bg-primary ring-2 ring-primary ring-offset-2" />
                <span className="text-muted-foreground">Selected</span>
              </div>
            )}
            <div className="ml-auto flex items-center gap-3 text-xs">
              {TIME_SLOTS.map(slot => {
                const price = priceMap[slot] ?? 0;
                if (price === 0) return null;
                return (
                  <div key={slot} className="flex items-center gap-1 bg-muted px-2 py-1 rounded">
                    <span className="font-medium">{TIME_SLOT_LABELS[slot]}:</span>
                    <IndianRupee className="h-3 w-3" />
                    <span>{price.toLocaleString('en-IN')}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {homes.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              No projects found for the selected trust.
            </div>
          ) : displayDates.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              No current or future dates in this month. Use the arrows to go to the current or next month.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="bg-muted/50">
                    <th className="border border-border px-3 py-2 text-left font-medium">Date</th>
                    <th className="border border-border px-3 py-2 text-left font-medium">Project</th>
                    {TIME_SLOTS.map(slot => (
                      <th key={slot} className="border border-border px-3 py-2 text-center font-medium w-16">
                        {TIME_SLOT_LABELS[slot]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {displayDates.map((date, dateIndex) => {
                    const dateStr = format(date, 'yyyy-MM-dd');
                    const displayDate = format(date, 'dd.MM.yyyy');
                    const displayWeekday = format(date, 'EEEE');
                    const isAltGroup = dateIndex % 2 === 1;
                    // Thick divider above each new date group so days are clearly separated
                    const groupStartCell = (homeIndex: number) =>
                      homeIndex === 0 && dateIndex > 0 ? 'border-t-4 border-t-primary/50' : '';

                    return homes.map((home, homeIndex) => (
                      <tr
                        key={`${dateStr}-${home.id}`}
                        className={cn('hover:bg-muted/40', isAltGroup ? 'bg-muted/30' : 'bg-background')}
                      >
                        {/* Show date only for the first home of each day */}
                        {homeIndex === 0 ? (
                          <td
                            className={cn(
                              'border border-border px-3 py-2 align-middle',
                              isAltGroup ? 'bg-muted/60' : 'bg-muted/20',
                              groupStartCell(homeIndex),
                            )}
                            rowSpan={homes.length}
                          >
                            <div className="font-semibold">{displayDate}</div>
                            <div className="text-xs text-muted-foreground">{displayWeekday}</div>
                          </td>
                        ) : null}
                        <td className={cn('border border-border px-3 py-2 text-sm', groupStartCell(homeIndex))}>
                          {home.name}
                        </td>
                        {TIME_SLOTS.map(timeSlot => {
                          const slotData = getSlotData(dateStr, home.id, timeSlot);
                          const key = getSlotKey(dateStr, home.id, timeSlot);
                          const isSelected =
                            selectedSlots.has(key) ||
                            (singleBookingSlot?.date === dateStr &&
                              singleBookingSlot?.homeId === home.id &&
                              singleBookingSlot?.timeSlot === timeSlot);
                          const isPast = isBefore(date, startOfDay(new Date()));
                          const bookedLocked =
                            isSlotBooked(slotData.status) && (selectMode || singleClickBooking);
                          
                          return (
                            <td 
                              key={key}
                              className={cn('border border-border p-1', groupStartCell(homeIndex))}
                            >
                              <button
                                onClick={() => handleCellClick(date, home.id, home.name, timeSlot)}
                                disabled={isPast}
                                className={cn(
                                  'w-full h-8 rounded text-xs font-medium transition-all',
                                  getStatusColor(slotData.status, isSelected, slotData.isOutsideFood),
                                  isPast && 'opacity-40 cursor-not-allowed pointer-events-none',
                                  bookedLocked && 'cursor-not-allowed opacity-90'
                                )}
                                title={
                                  bookedLocked
                                    ? 'Already booked — not available for booking'
                                    : slotData.isOutsideFood
                                      ? slotData.note
                                        ? `Outside Food — ${slotData.note}`
                                        : 'Outside Food booking'
                                      : slotData.note || undefined
                                }
                              >
                                {selectMode && isSelected
                                  ? '✓'
                                  : slotData.isOutsideFood && isSlotBooked(slotData.status)
                                    ? 'O'
                                    : slotData.status === 'PAID'
                                      ? 'P'
                                      : slotData.status === 'BOOKED'
                                        ? 'B'
                                        : 'A'}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    ));
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Floating Action Bar when slots are selected */}
          {selectMode && selectedSlots.size > 0 && (
            <div className="fixed bottom-6 left-1/2 -translate-x-1/2 bg-background border border-border shadow-lg rounded-lg px-6 py-3 flex items-center gap-4 z-50">
              <span className="font-medium">
                {selectedSlots.size} slot{selectedSlots.size > 1 ? 's' : ''} selected
              </span>
              <Button variant="outline" size="sm" onClick={clearSelection}>
                Clear
              </Button>
              <Button size="sm" onClick={handleBookSelected}>
                Book Selected Slots
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Edit Dialog for single slot */}
      {editDialog && (
        <FoodSlotEditDialog
          open={editDialog.open}
          onOpenChange={(open) => {
            if (!open) setEditDialog(null);
          }}
          date={editDialog.date}
          timeSlot={editDialog.timeSlot}
          homeId={editDialog.homeId}
          homeName={editDialog.homeName}
          trustId={editDialog.trustId}
          existingSlot={editDialog.existingSlot}
        />
      )}

      {/* Booking dialog — handles both multi-select and single-click booking */}
      <MultiSlotBookingDialog
        open={showMultiBookDialog || !!singleBookingSlot}
        onOpenChange={(open) => {
          if (!open) {
            setShowMultiBookDialog(false);
            setSingleBookingSlot(null);
          }
        }}
        selectedSlots={bookingSlots}
        trustId={effectiveTrustId}
        onSuccess={handleMultiBookSuccess}
        preSelectedDonor={preSelectedDonor}
      />
    </>
  );
}