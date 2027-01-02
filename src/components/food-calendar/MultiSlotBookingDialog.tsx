import { useState, useMemo, useEffect } from 'react';
import { format, addDays, parseISO, isBefore, startOfDay } from 'date-fns';
import { supabase } from '@/integrations/supabase/client';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';

import { Separator } from '@/components/ui/separator';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { IndianRupee, Loader2 } from 'lucide-react';
import { useDonors, useCreateDonor, type DonorWithStats } from '@/hooks/useDonors';
import { useFoodSlotPricingMap } from '@/hooks/useFoodSlotPricing';
import { useBulkBookFoodSlots } from '@/hooks/useFoodSlots';
import type { FoodTimeSlot } from '@/hooks/useFoodSlots';
import { cn } from '@/lib/utils';
import {
  FOOD_OCCASION_OPTIONS,
  FOOD_TIME_SLOT_LABELS,
  outsideMealTypeForTimeSlot,
  type OutsideMealType,
} from '@/lib/foodSlotConstants';
import {
  buildStaffFoodPurpose,
  buildStaffFoodPurposeForSlots,
} from '@/lib/foodSponsorshipPurpose';
import {
  appendRefreshmentBookingSlots,
  canOfferRefreshmentOptIn,
} from '@/lib/foodRefreshmentOptIn';
import { FoodRefreshmentOptIn } from '@/components/food-calendar/FoodRefreshmentOptIn';
import {
  FoodBookingPaymentSection,
  type FoodBookingPaymentState,
} from '@/components/food-calendar/FoodBookingPaymentSection';
import {
  buildFoodPaymentLink,
  sendBookingPaymentNotifications,
} from '@/lib/sendBookingPaymentNotifications';
import { resolveBookingPaymentFields, needsPaymentLink, needsCollectPaymentTask, isOfflinePaidTiming } from '@/lib/foodPaymentUtils';
import { normalizePaymentTiming } from '@/lib/foodPaymentConstants';
import { useFoodSlotAttachments } from '@/hooks/useFoodSlotAttachments';
import { sendFoodBookingAcknowledgement } from '@/lib/sendFoodBookingAcknowledgement';
import { sendAdminFoodBookingStaffNotify } from '@/lib/sendAdminFoodBookingStaffNotify';
import { useCreateTask } from '@/hooks/useTasks';
import { sendFoodReceiptThankYou } from '@/lib/sendFoodReceiptThankYou';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';

const TIME_SLOT_LABELS = FOOD_TIME_SLOT_LABELS;

interface SelectedSlot {
  date: string;
  homeId: string;
  homeName: string;
  timeSlot: FoodTimeSlot;
  existingSlotId: string | null;
}

interface SlotDetails {
  occasion: string;
  customOccasion: string;
  purpose: string;
  purposeEdited: boolean;
  additionalNotes: string;
  personName: string;
  outsideMealType: OutsideMealType;
}

function resolveOccasionLabel(occasion: string, customOccasion: string): string {
  return occasion === 'Others' ? customOccasion.trim() : occasion;
}

function slotPurposeLabel(slot: SelectedSlot, outsideMealType?: OutsideMealType): string {
  if (slot.timeSlot === 'OUTSIDE_FOOD' && outsideMealType) {
    return `${TIME_SLOT_LABELS[slot.timeSlot]} (${outsideMealType})`;
  }
  return TIME_SLOT_LABELS[slot.timeSlot];
}

interface MultiSlotBookingDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedSlots: SelectedSlot[];
  trustId: string;
  onSuccess: () => void;
  preSelectedDonor?: DonorWithStats;
}

export function MultiSlotBookingDialog({
  open,
  onOpenChange,
  selectedSlots,
  trustId,
  onSuccess,
  preSelectedDonor,
}: MultiSlotBookingDialogProps) {
  const { data: donors = [] } = useDonors();
  const createDonor = useCreateDonor();
  const { priceMap } = useFoodSlotPricingMap();
  const bulkBookMutation = useBulkBookFoodSlots();
  const { user } = useAuth();

  // Step tracking: 'ask' | 'same' | 'different'
  const [step, setStep] = useState<'ask' | 'same' | 'different'>('ask');
  const [sameForAll, setSameForAll] = useState<boolean | null>(null);

  // Common fields (used when same for all)
  const [donorId, setDonorId] = useState<string>('');
  const [showNewDonor, setShowNewDonor] = useState(false);
  const [newDonor, setNewDonor] = useState({
    name: '',
    phone: '',
    address: '',
    pan_number: '',
    aadhar_number: '',
    email: '',
  });
  const [occasion, setOccasion] = useState<string>('');
  const [customOccasion, setCustomOccasion] = useState<string>('');
  const [purpose, setPurpose] = useState<string>('');
  const [purposeEdited, setPurposeEdited] = useState(false);
  const [additionalNotes, setAdditionalNotes] = useState<string>('');
  const [personName, setPersonName] = useState<string>('');
  const [isOutsideFoodBooking, setIsOutsideFoodBooking] = useState(false);
  const [outsideMealType, setOutsideMealType] = useState<OutsideMealType>('Breakfast');
  const [paymentState, setPaymentState] = useState<FoodBookingPaymentState>({
    timing: 'PAID',
    paymentMode: 'Cash',
    payNowStatus: 'FULLY_PAID',
    amountReceived: '',
    neftReference: '',
    chequeNumber: '',
    bankName: '',
    chequeImageUrl: '',
  });
  const { uploadChequeImage, uploading: chequeUploading } = useFoodSlotAttachments();
  const createTask = useCreateTask();
  const [useAdditionalAmount, setUseAdditionalAmount] = useState(false);
  const [additionalAmount, setAdditionalAmount] = useState<string>('');
  const [refreshmentOptIn, setRefreshmentOptIn] = useState<Map<string, boolean>>(new Map());

  // Per-slot details (used when different for each)
  const [perSlotDetails, setPerSlotDetails] = useState<Map<string, SlotDetails>>(new Map());

  // Initialize per-slot details when slots change
  useEffect(() => {
    if (selectedSlots.length > 0) {
      const newMap = new Map<string, SlotDetails>();
      selectedSlots.forEach((slot, idx) => {
        const key = `${slot.date}-${slot.homeId}-${slot.timeSlot}`;
        newMap.set(key, {
          occasion: '',
          customOccasion: '',
          purpose: '',
          purposeEdited: false,
          additionalNotes: '',
          personName: '',
          outsideMealType: 'Breakfast',
        });
      });
      setPerSlotDetails(newMap);
    }
  }, [selectedSlots]);

  // Pre-fill donor when preSelectedDonor is provided
  useEffect(() => {
    if (preSelectedDonor) {
      setDonorId(preSelectedDonor.id);
    }
  }, [preSelectedDonor]);

  // Reset state when dialog opens
  useEffect(() => {
    if (open) {
      setStep('ask');
      setSameForAll(null);
      setOccasion('');
      setCustomOccasion('');
      setPurpose('');
      setPurposeEdited(false);
      setAdditionalNotes('');
      setPersonName('');
      setIsOutsideFoodBooking(false);
      setOutsideMealType('Breakfast');
      setPaymentState({
        timing: 'PAID',
        paymentMode: 'Cash',
        payNowStatus: 'FULLY_PAID',
        amountReceived: '',
        neftReference: '',
        chequeNumber: '',
        bankName: '',
        chequeImageUrl: '',
      });
      setUseAdditionalAmount(false);
      setAdditionalAmount('');
      setRefreshmentOptIn(new Map());
      setShowNewDonor(false);
      setNewDonor({ name: '', phone: '', address: '', pan_number: '', aadhar_number: '', email: '' });
      if (preSelectedDonor) {
        setDonorId(preSelectedDonor.id);
      } else {
        setDonorId('');
      }
    }
  }, [open, preSelectedDonor]);

  // Calculate total based on slot pricing (not used for Outside Food bookings)
  const calculatedTotal = useMemo(() => {
    if (isOutsideFoodBooking) return 0;
    return selectedSlots.reduce((sum, slot) => {
      let total = sum + (priceMap[slot.timeSlot] ?? 0);
      const key = `${slot.date}-${slot.homeId}-${slot.timeSlot}`;
      if (canOfferRefreshmentOptIn(slot.timeSlot) && refreshmentOptIn.get(key)) {
        total += priceMap.REFRESHMENTS ?? 0;
      }
      return total;
    }, 0);
  }, [selectedSlots, priceMap, refreshmentOptIn, isOutsideFoodBooking]);

  const additionalAmountValue = useMemo(() => {
    if (isOutsideFoodBooking || !useAdditionalAmount || !additionalAmount.trim()) return 0;
    const parsed = parseFloat(additionalAmount);
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;
    return parsed;
  }, [useAdditionalAmount, additionalAmount, isOutsideFoodBooking]);

  const effectiveAmount = calculatedTotal + additionalAmountValue;

  const refreshmentPrice = priceMap.REFRESHMENTS ?? 30;

  const mealTypeForSlot = (slot: SelectedSlot, fallback?: OutsideMealType): OutsideMealType => {
    if (isOutsideFoodBooking) return outsideMealTypeForTimeSlot(slot.timeSlot);
    if (slot.timeSlot === 'OUTSIDE_FOOD') return fallback || outsideMealType;
    return outsideMealTypeForTimeSlot(slot.timeSlot);
  };

  const bookingTimeSlot = (slot: SelectedSlot): FoodTimeSlot =>
    isOutsideFoodBooking ? 'OUTSIDE_FOOD' : slot.timeSlot;

  const toggleRefreshmentOptIn = (key: string, checked: boolean) => {
    setRefreshmentOptIn((prev) => {
      const next = new Map(prev);
      if (checked) next.set(key, true);
      else next.delete(key);
      return next;
    });
  };

  const buildSlotsForBooking = (
    mapped: Array<{
      date: string;
      homeId: string;
      homeName: string;
      timeSlot: FoodTimeSlot;
      existingSlotId: string | null;
      individualDetails?: {
        reason: string;
        sponsor_for: string;
        note: string;
        donate_on_behalf_of: string | null;
        meal_type: string | null;
      };
    }>,
  ) => {
    if (isOutsideFoodBooking) {
      return mapped.map((slot) => ({
        ...slot,
        timeSlot: 'OUTSIDE_FOOD' as FoodTimeSlot,
        slotAmount: 0,
      }));
    }
    return appendRefreshmentBookingSlots(
      mapped.map((slot) => ({
        ...slot,
        slotAmount: priceMap[slot.timeSlot] ?? 0,
      })),
      refreshmentOptIn,
      refreshmentPrice,
    );
  };

  /** One concise purpose for the whole booking (used in the payment-link WhatsApp/email). */
  const resolveBookingPurpose = (): string => {
    if (step === 'same') {
      return purposeEdited
        ? purpose
        : buildPurposeForAllSlots(occasion, customOccasion, personName, outsideMealType);
    }
    const detailsList = selectedSlots.map((slot) =>
      perSlotDetails.get(`${slot.date}-${slot.homeId}-${slot.timeSlot}`),
    );
    const purposes = [...new Set(detailsList.map((d) => d?.purpose?.trim() || ''))];
    if (purposes.length === 1 && purposes[0]) return purposes[0];
    const occasionKeys = [
      ...new Set(detailsList.map((d) => `${d?.occasion || ''}|${d?.customOccasion || ''}|${d?.personName || ''}`)),
    ];
    const sharedDetails = occasionKeys.length === 1 ? detailsList[0] : undefined;
    return buildStaffFoodPurposeForSlots({
      slots: selectedSlots.map((slot, i) => ({
        homeName: slot.homeName,
        timeSlot: bookingTimeSlot(slot),
        outsideMealType:
          isOutsideFoodBooking || slot.timeSlot === 'OUTSIDE_FOOD'
            ? mealTypeForSlot(slot, detailsList[i]?.outsideMealType)
            : undefined,
        eventDate: slot.date,
      })),
      occasion: sharedDetails?.occasion || '',
      customOccasion: sharedDetails?.customOccasion,
      personName: sharedDetails?.personName,
    });
  };

  const buildPurposeForSlot = (
    slot: SelectedSlot,
    occasionValue: string,
    customOccasionValue: string,
    personNameValue: string,
    outsideMeal?: OutsideMealType,
  ) =>
    buildStaffFoodPurpose({
      homeName: slot.homeName,
      timeSlot: bookingTimeSlot(slot),
      outsideMealType:
        isOutsideFoodBooking || slot.timeSlot === 'OUTSIDE_FOOD'
          ? mealTypeForSlot(slot, outsideMeal)
          : undefined,
      occasion: occasionValue,
      customOccasion: customOccasionValue,
      personName: personNameValue,
      eventDate: slot.date,
    });

  const buildPurposeForAllSlots = (
    occasionValue: string,
    customOccasionValue: string,
    personNameValue: string,
    outsideMeal?: OutsideMealType,
  ) =>
    buildStaffFoodPurposeForSlots({
      slots: selectedSlots.map((slot) => ({
        homeName: slot.homeName,
        timeSlot: bookingTimeSlot(slot),
        outsideMealType:
          isOutsideFoodBooking || slot.timeSlot === 'OUTSIDE_FOOD'
            ? mealTypeForSlot(slot, outsideMeal)
            : undefined,
        eventDate: slot.date,
      })),
      occasion: occasionValue,
      customOccasion: customOccasionValue,
      personName: personNameValue,
    });

  // Auto-generate purpose for same-for-all mode (all selected homes / meals / dates)
  useEffect(() => {
    if (step !== 'same' || purposeEdited || !occasion) return;
    if (selectedSlots.length === 0) return;
    setPurpose(
      buildPurposeForAllSlots(occasion, customOccasion, personName, outsideMealType),
    );
  }, [
    step,
    occasion,
    customOccasion,
    personName,
    outsideMealType,
    selectedSlots,
    purposeEdited,
    isOutsideFoodBooking,
  ]);

  const updateSlotDetails = (
    key: string,
    field: keyof SlotDetails,
    value: string | boolean,
  ) => {
    setPerSlotDetails((prev) => {
      const newMap = new Map(prev);
      const existing = newMap.get(key) || {
        occasion: '',
        customOccasion: '',
        purpose: '',
        purposeEdited: false,
        additionalNotes: '',
        personName: '',
        outsideMealType: 'Breakfast' as OutsideMealType,
      };
      const updated = { ...existing, [field]: value };

      if (
        field !== 'purpose' &&
        field !== 'purposeEdited' &&
        !updated.purposeEdited &&
        updated.occasion
      ) {
        const slot = selectedSlots.find(
          (s) => `${s.date}-${s.homeId}-${s.timeSlot}` === key,
        );
        if (slot) {
          updated.purpose = buildPurposeForSlot(
            slot,
            updated.occasion,
            updated.customOccasion,
            updated.personName,
            updated.outsideMealType,
          );
        }
      }

      newMap.set(key, updated);
      return newMap;
    });
  };

  const handleContinue = () => {
    if (sameForAll === true) {
      setStep('same');
    } else if (sameForAll === false) {
      setStep('different');
    }
  };

  const handleBack = () => {
    setStep('ask');
    setSameForAll(null);
  };

  const handleSubmit = async (openPayPage = false) => {
    let effectiveDonorId = donorId || null;

    if (showNewDonor && !effectiveDonorId) {
      if (!newDonor.name.trim() || !newDonor.phone.trim()) {
        return;
      }
      const created = await createDonor.mutateAsync({
        name: newDonor.name.trim(),
        phone: newDonor.phone.trim(),
        email: newDonor.email.trim() || `${newDonor.phone.trim().replace(/\D/g, '')}@walkin.local`,
        password: `Temp${Date.now().toString(36)}!`,
        address: newDonor.address.trim() || undefined,
        pan_number: newDonor.pan_number.trim() || undefined,
        aadhar_number: newDonor.aadhar_number.trim() || undefined,
      });
      effectiveDonorId = created?.user_id || created?.id || null;
      if (!effectiveDonorId) {
        throw new Error('Failed to create donor');
      }
    }

    const paymentFields = isOutsideFoodBooking
      ? {
          payment_status: 'FULLY_PAID' as const,
          payment_mode: null as string | null,
          amount_paid: 0,
        }
      : resolveBookingPaymentFields({
          timing: paymentState.timing,
          mode: paymentState.paymentMode,
          totalAmount: effectiveAmount,
          payNowStatus: paymentState.payNowStatus,
          amountReceived: parseFloat(paymentState.amountReceived) || 0,
        });

    if (!isOutsideFoodBooking) {
      if (
        isOfflinePaidTiming(paymentState.timing) &&
        paymentState.payNowStatus === 'PARTIALLY_PAID' &&
        (parseFloat(paymentState.amountReceived) <= 0 ||
          parseFloat(paymentState.amountReceived) >= effectiveAmount)
      ) {
        toast.error('Enter a valid partial amount received (less than total)');
        return;
      }

      if (isOfflinePaidTiming(paymentState.timing) && paymentState.paymentMode === 'NEFT') {
        if (!paymentState.neftReference.trim()) {
          toast.error('NEFT reference number is required');
          return;
        }
      }

      if (isOfflinePaidTiming(paymentState.timing) && paymentState.paymentMode === 'Cheque') {
        if (!paymentState.chequeNumber.trim() || !paymentState.bankName.trim()) {
          toast.error('Cheque number and bank name are required');
          return;
        }
        if (!paymentState.chequeImageUrl) {
          toast.error('Please upload a cheque image');
          return;
        }
      }
    }

    const normalizedPayment = paymentFields.payment_status;
    let donationId: string | null = null;

    const donor =
      preSelectedDonor ||
      donors.find((d) => d.id === effectiveDonorId) ||
      (effectiveDonorId && showNewDonor
        ? {
            id: effectiveDonorId,
            name: newDonor.name,
            email: newDonor.email,
            phone: newDonor.phone,
          }
        : undefined);
    // Always create a donation for paid / payable bookings so receipts and payment links work
    const shouldCreateDonation =
      !isOutsideFoodBooking && effectiveAmount > 0 && Boolean(effectiveDonorId);

    if (shouldCreateDonation && donor) {
      try {
        const homeId = selectedSlots[0]?.homeId;
        const isFullyPaidOffline =
          isOfflinePaidTiming(paymentState.timing) && normalizedPayment === 'FULLY_PAID';
        const { data: insertedDonation, error } = await supabase
          .from('donations')
          .insert({
            donor_id: effectiveDonorId!,
            home_id: homeId,
            trust_id: trustId,
            amount_pledged: effectiveAmount,
            sponsorship_type: 'ONE_TIME' as const,
            payment_mode: normalizePaymentTiming(paymentState.timing) !== 'PAID' ? 'online' : 'offline',
            start_date: selectedSlots[0]?.date || format(new Date(), 'yyyy-MM-dd'),
            status: isFullyPaidOffline ? ('COMPLETED' as const) : ('PLEDGED' as const),
          })
          .select('id')
          .single();
        if (error) throw error;
        donationId = insertedDonation?.id || null;
      } catch (err) {
        console.error('Failed to create donation for payment link:', err);
        toast.error('Could not create donation record — payment link / receipt may be unavailable');
      }
    }

    const sharedPaymentData = {
      payment_status: normalizedPayment,
      payment_mode: isOutsideFoodBooking ? null : paymentFields.payment_mode,
      amount_paid: isOutsideFoodBooking ? 0 : paymentFields.amount_paid,
      donation_id: donationId,
      payment_reference:
        !isOutsideFoodBooking &&
        isOfflinePaidTiming(paymentState.timing) &&
        paymentState.paymentMode === 'NEFT'
          ? paymentState.neftReference.trim()
          : null,
      cheque_number:
        !isOutsideFoodBooking &&
        isOfflinePaidTiming(paymentState.timing) &&
        paymentState.paymentMode === 'Cheque'
          ? paymentState.chequeNumber.trim()
          : null,
      bank_name:
        !isOutsideFoodBooking &&
        isOfflinePaidTiming(paymentState.timing) &&
        paymentState.paymentMode === 'Cheque'
          ? paymentState.bankName.trim()
          : null,
      cheque_image_url:
        !isOutsideFoodBooking &&
        isOfflinePaidTiming(paymentState.timing) &&
        paymentState.paymentMode === 'Cheque'
          ? paymentState.chequeImageUrl
          : null,
      cheque_status:
        !isOutsideFoodBooking &&
        isOfflinePaidTiming(paymentState.timing) &&
        paymentState.paymentMode === 'Cheque'
          ? paymentState.payNowStatus === 'FULLY_PAID'
            ? 'CLEARED'
            : 'PENDING'
          : null,
    };
    let bookedSlots: Array<{ id?: string }> = [];

    if (step === 'same') {
      const sharedOccasion = resolveOccasionLabel(occasion, customOccasion);
      bookedSlots = await bulkBookMutation.mutateAsync({
        slots: buildSlotsForBooking(
          selectedSlots.map((slot) => ({
            date: slot.date,
            homeId: slot.homeId,
            homeName: slot.homeName,
            timeSlot: bookingTimeSlot(slot),
            existingSlotId: slot.existingSlotId,
            individualDetails: {
              reason: purposeEdited
                ? purpose
                : buildPurposeForAllSlots(
                    occasion,
                    customOccasion,
                    personName,
                    outsideMealType,
                  ),
              sponsor_for: sharedOccasion,
              note: additionalNotes,
              donate_on_behalf_of: personName || null,
              meal_type: isOutsideFoodBooking
                ? mealTypeForSlot(slot)
                : slot.timeSlot === 'OUTSIDE_FOOD'
                  ? outsideMealType
                  : null,
            },
          })),
        ),
        bookingData: {
          donor_id: effectiveDonorId,
          reason:
            purposeEdited
              ? purpose
              : buildPurposeForAllSlots(
                  occasion,
                  customOccasion,
                  personName,
                  outsideMealType,
                ),
          sponsor_for: sharedOccasion,
          note: additionalNotes,
          amount: isOutsideFoodBooking ? 0 : effectiveAmount,
          ...sharedPaymentData,
          donate_on_behalf_of: personName || null,
          meal_type: null,
        },
        trustId,
        useIndividualDetails: true,
      });
    } else {
      bookedSlots = await bulkBookMutation.mutateAsync({
        slots: buildSlotsForBooking(
          selectedSlots.map((slot) => {
            const key = `${slot.date}-${slot.homeId}-${slot.timeSlot}`;
            const details = perSlotDetails.get(key);
            const occasionLabel = details
              ? resolveOccasionLabel(details.occasion, details.customOccasion)
              : '';
            return {
              date: slot.date,
              homeId: slot.homeId,
              homeName: slot.homeName,
              timeSlot: bookingTimeSlot(slot),
              existingSlotId: slot.existingSlotId,
              individualDetails: details
                ? {
                    reason: details.purpose,
                    sponsor_for: occasionLabel,
                    note: details.additionalNotes,
                    donate_on_behalf_of: details.personName || null,
                    meal_type: isOutsideFoodBooking
                      ? mealTypeForSlot(slot)
                      : slot.timeSlot === 'OUTSIDE_FOOD'
                        ? details.outsideMealType
                        : null,
                  }
                : undefined,
            };
          }),
        ),
        bookingData: {
          donor_id: effectiveDonorId,
          reason: '',
          sponsor_for: '',
          note: '',
          amount: isOutsideFoodBooking ? 0 : effectiveAmount,
          ...sharedPaymentData,
          donate_on_behalf_of: null,
        },
        trustId,
        useIndividualDetails: true,
      });
    }

    const bookedSlotIds = bookedSlots.map((s) => s.id).filter(Boolean) as string[];
    if (bookedSlotIds.length) {
      try {
        const ack = await sendFoodBookingAcknowledgement(bookedSlotIds);
        if (ack?.sent) {
          toast.success('Acknowledgement sent to donor via email/WhatsApp');
        }
      } catch (ackErr) {
        console.error('Failed to send booking acknowledgement:', ackErr);
        toast.error('Booking saved, but acknowledgement could not be sent');
      }

      if (user?.role === 'admin' || user?.role === 'super_admin') {
        try {
          const staffNotify = await sendAdminFoodBookingStaffNotify(bookedSlotIds);
          if (staffNotify && !staffNotify.skipped && staffNotify.workersNotified > 0) {
            toast.success('Assigned social workers notified');
          }
        } catch (staffErr) {
          console.error('Failed to notify social workers:', staffErr);
          toast.error('Booking saved, but social worker notifications could not be sent');
        }
      }

      if (isOutsideFoodBooking || normalizedPayment === 'FULLY_PAID') {
        try {
          const receiptResult = await sendFoodReceiptThankYou(bookedSlotIds);
          if (receiptResult?.count) {
            toast.success(
              isOutsideFoodBooking
                ? 'Thank-you letter sent to donor'
                : 'Receipt and thank-you letter sent to donor',
            );
          }
        } catch (receiptErr) {
          console.error('Failed to send receipt/thank-you:', receiptErr);
          toast.error('Booking saved, but receipt/thank-you could not be sent');
        }
      }
    }

    if (
      donationId &&
      donor &&
      needsPaymentLink({
        timing: paymentState.timing,
        payment_status: normalizedPayment,
        totalAmount: effectiveAmount,
      })
    ) {
      try {
        const mealBreakupMap = new Map<string, { label: string; qty: number; unit: number }>();
        for (const s of selectedSlots) {
          const label = TIME_SLOT_LABELS[bookingTimeSlot(s)] || TIME_SLOT_LABELS[s.timeSlot];
          const unit = priceMap[s.timeSlot] ?? priceMap[bookingTimeSlot(s)] ?? 0;
          const key = `${label}|${unit}`;
          const existing = mealBreakupMap.get(key);
          if (existing) existing.qty += 1;
          else mealBreakupMap.set(key, { label, qty: 1, unit });
        }
        const breakupLines = [...mealBreakupMap.values()].map((g) => {
          const lineTotal = g.unit * g.qty;
          return g.unit > 0
            ? `${g.label} ₹${g.unit.toLocaleString('en-IN')} × ${g.qty} = ₹${lineTotal.toLocaleString('en-IN')}`
            : `${g.label} × ${g.qty}`;
        });
        const homeNames = [...new Set(selectedSlots.map((s) => s.homeName).filter(Boolean))].join(', ');
        const dates = [...new Set(selectedSlots.map((s) => format(new Date(s.date), 'dd MMM yyyy')))].join(', ');
        const bookingPurpose = resolveBookingPurpose();

        await sendBookingPaymentNotifications({
          donorEmail: donor.email,
          donorPhone: donor.phone,
          donorName: donor.name,
          donationId,
          amount: effectiveAmount,
          homeName: homeNames || 'Project',
          eventDescription: `Purpose: ${bookingPurpose}\n\nEvent breakup:\n${breakupLines.join('\n')}\nTotal: ₹${effectiveAmount.toLocaleString('en-IN')}/-`,
          purpose: bookingPurpose,
          date: dates,
          useAskEvaTemplate: true,
        });
        toast.success(
          (normalizePaymentTiming(paymentState.timing) === 'YET_TO_PAY')
            ? 'Booking saved. Payment link sent to donor.'
            : 'Booking saved. Balance payment link sent to donor.',
        );
      } catch (notifyErr) {
        console.error('Failed to send payment notifications:', notifyErr);
        toast.error('Booking saved, but payment link notifications failed');
      }
    }

    if (
      user?.id &&
      needsCollectPaymentTask({
        timing: paymentState.timing,
        payment_status: normalizedPayment,
        totalAmount: effectiveAmount,
      })
    ) {
      try {
        const earliest = selectedSlots
          .map((s) => s.date)
          .sort()[0];
        let dueDate = earliest || format(new Date(), 'yyyy-MM-dd');
        try {
          const parsed = startOfDay(parseISO(dueDate));
          if (isBefore(parsed, startOfDay(new Date()))) {
            dueDate = format(addDays(new Date(), 3), 'yyyy-MM-dd');
          }
        } catch {
          dueDate = format(addDays(new Date(), 3), 'yyyy-MM-dd');
        }
        const balance = Math.max(0, effectiveAmount - (paymentFields.amount_paid || 0));
        const donorLabel = donor?.name || 'Donor';
        await createTask.mutateAsync({
          title: `Collect food payment – ${donorLabel} – ${earliest || 'booking'}`,
          description:
            (normalizePaymentTiming(paymentState.timing) === 'YET_TO_PAY')
              ? `Yet to Pay booking. Full amount ₹${effectiveAmount.toLocaleString('en-IN')} pending. Donation: ${donationId || 'n/a'}.`
              : `Partially paid ₹${paymentFields.amount_paid.toLocaleString('en-IN')}; balance due ₹${balance.toLocaleString('en-IN')}. Donation: ${donationId || 'n/a'}.`,
          assigned_to: user.id,
          assigned_by: user.id,
          priority: 'high',
          due_date: dueDate,
          trust_id: trustId,
          home_id: selectedSlots[0]?.homeId,
          related_donor_id: effectiveDonorId || undefined,
        });
      } catch (taskErr) {
        console.error('Failed to create collect-payment task:', taskErr);
        toast.error('Booking saved, but follow-up task could not be created');
      }
    }

    if ((openPayPage || normalizePaymentTiming(paymentState.timing) === 'PAY_NOW') && donationId) {
      window.open(buildFoodPaymentLink(donationId), '_blank', 'noopener,noreferrer');
    }

    onSuccess();
    onOpenChange(false);
  };

  const isValidSameForAll =
    !!occasion &&
    (occasion !== 'Others' || !!customOccasion.trim()) &&
    !!purpose.trim();

  const isValidDifferent = useMemo(() => {
    for (const slot of selectedSlots) {
      const key = `${slot.date}-${slot.homeId}-${slot.timeSlot}`;
      const details = perSlotDetails.get(key);
      if (!details) return false;
      const occasionLabel = resolveOccasionLabel(details.occasion, details.customOccasion);
      if (!occasionLabel || !details.purpose.trim()) return false;
    }
    return true;
  }, [selectedSlots, perSlotDetails]);

  const isValidDonor =
    !!preSelectedDonor ||
    !!donorId ||
    (showNewDonor && !!newDonor.name.trim() && !!newDonor.phone.trim());

  const isValidPayment = useMemo(() => {
    if (isOutsideFoodBooking) return true;
    if (normalizePaymentTiming(paymentState.timing) !== 'PAID') return true;
    if (paymentState.payNowStatus === 'PARTIALLY_PAID') {
      const received = parseFloat(paymentState.amountReceived);
      if (!(received > 0 && received < effectiveAmount)) return false;
    }
    if (paymentState.paymentMode === 'NEFT') {
      return !!paymentState.neftReference.trim();
    }
    if (paymentState.paymentMode === 'Cheque') {
      return (
        !!paymentState.chequeNumber.trim() &&
        !!paymentState.bankName.trim() &&
        !!paymentState.chequeImageUrl
      );
    }
    return true;
  }, [paymentState, effectiveAmount, isOutsideFoodBooking]);

  const handleChequeUpload = async (file: File) => {
    const url = await uploadChequeImage(
      file,
      selectedSlots.map((s) => s.date).join('-'),
    );
    if (url) {
      setPaymentState((prev) => ({ ...prev, chequeImageUrl: url }));
    }
  };

  const isValid =
    isValidDonor &&
    isValidPayment &&
    (step === 'same'
      ? isValidSameForAll
      : step === 'different'
        ? isValidDifferent
        : sameForAll !== null);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl h-[90vh] overflow-hidden flex flex-col">
        <DialogHeader className="flex-shrink-0">
          <DialogTitle>Book {selectedSlots.length} Food Slot{selectedSlots.length > 1 ? 's' : ''}</DialogTitle>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto pr-4">
          <div className="space-y-6">
            {/* Selected Slots Summary - Always visible */}
            <div className="space-y-2">
              <Label className="text-sm font-medium">Selected Slots</Label>
              <div className="bg-muted/50 rounded-lg p-3 max-h-40 overflow-y-auto">
                <div className="space-y-1 text-sm">
                  {selectedSlots.map((slot, idx) => (
                    <div key={idx} className="flex justify-between items-center gap-2">
                      <span>
                        {format(new Date(slot.date), 'dd MMM yyyy')} - {slot.homeName} -{' '}
                        {isOutsideFoodBooking
                          ? `Outside Food (${mealTypeForSlot(slot)})`
                          : slotPurposeLabel(
                              slot,
                              slot.timeSlot === 'OUTSIDE_FOOD' ? outsideMealType : undefined,
                            )}
                      </span>
                      {!isOutsideFoodBooking && (
                        <span className="text-muted-foreground flex items-center shrink-0">
                          <IndianRupee className="h-3 w-3" />
                          {(priceMap[slot.timeSlot] ?? 0).toLocaleString('en-IN')}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
              {!isOutsideFoodBooking && (
                <div className="space-y-1 pt-2">
                  <div className="flex justify-between items-center font-medium">
                    <span>Calculated total</span>
                    <span className="flex items-center text-lg">
                      <IndianRupee className="h-4 w-4" />
                      {calculatedTotal.toLocaleString('en-IN')}
                    </span>
                  </div>
                  {additionalAmountValue > 0 && (
                    <div className="flex justify-between items-center text-sm text-muted-foreground">
                      <span>Additional amount</span>
                      <span className="flex items-center">
                        + <IndianRupee className="h-3 w-3 ml-0.5" />
                        {additionalAmountValue.toLocaleString('en-IN')}
                      </span>
                    </div>
                  )}
                  {additionalAmountValue > 0 && (
                    <div className="flex justify-between items-center font-medium border-t pt-1">
                      <span>Payable total</span>
                      <span className="flex items-center text-lg">
                        <IndianRupee className="h-4 w-4" />
                        {effectiveAmount.toLocaleString('en-IN')}
                      </span>
                    </div>
                  )}
                </div>
              )}
              {isOutsideFoodBooking && (
                <p className="text-xs text-muted-foreground pt-1">
                  Outside Food — donor brings and serves. No fee or payment required.
                </p>
              )}
            </div>

            <div className="flex items-start space-x-2 rounded-lg border border-border p-3">
              <Checkbox
                id="outside-food-booking"
                checked={isOutsideFoodBooking}
                onCheckedChange={(checked) => {
                  setIsOutsideFoodBooking(checked === true);
                  setPurposeEdited(false);
                  if (checked === true) {
                    setUseAdditionalAmount(false);
                    setAdditionalAmount('');
                    setRefreshmentOptIn(new Map());
                  }
                }}
              />
              <div className="space-y-0.5">
                <Label htmlFor="outside-food-booking" className="text-sm font-medium cursor-pointer">
                  Outside Food
                </Label>
                <p className="text-xs text-muted-foreground">
                  Donor brings and serves food. Amount and payment steps are skipped.
                </p>
              </div>
            </div>

            <Separator />

            {/* Food Sponsor - Always visible and pre-filled */}
            <div className="space-y-2">
              <Label>Food Sponsor</Label>
              {preSelectedDonor ? (
                <div className="p-3 bg-primary/10 border border-primary/20 rounded-lg">
                  <span className="font-medium text-primary">{preSelectedDonor.name}</span>
                  <span className="text-muted-foreground ml-2">({preSelectedDonor.email})</span>
                </div>
              ) : (
                <div className="space-y-3">
                  {!showNewDonor ? (
                    <>
                      <Select value={donorId} onValueChange={(val) => setDonorId(val === '__none__' ? '' : val)}>
                        <SelectTrigger>
                          <SelectValue placeholder="Select a donor" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none__">No donor selected</SelectItem>
                          {donors.map(donor => (
                            <SelectItem key={donor.id} value={donor.id}>
                              {donor.name}{donor.phone ? ` · ${donor.phone}` : donor.email ? ` · ${donor.email}` : ''}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setShowNewDonor(true);
                          setDonorId('');
                        }}
                      >
                        Create new donor
                      </Button>
                    </>
                  ) : (
                    <div className="space-y-3 rounded-lg border p-3 bg-muted/20">
                      <div className="flex items-center justify-between">
                        <Label className="font-medium">New donor details</Label>
                        <Button type="button" variant="ghost" size="sm" onClick={() => setShowNewDonor(false)}>
                          Use existing
                        </Button>
                      </div>
                      <div className="grid sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <Label>Name *</Label>
                          <Input
                            value={newDonor.name}
                            onChange={(e) => setNewDonor((p) => ({ ...p, name: e.target.value }))}
                            placeholder="Full name"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label>Phone *</Label>
                          <Input
                            value={newDonor.phone}
                            onChange={(e) => setNewDonor((p) => ({ ...p, phone: e.target.value }))}
                            placeholder="WhatsApp number"
                          />
                        </div>
                        <div className="space-y-1 sm:col-span-2">
                          <Label>Address</Label>
                          <Textarea
                            value={newDonor.address}
                            onChange={(e) => setNewDonor((p) => ({ ...p, address: e.target.value }))}
                            rows={2}
                            placeholder="Full address"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label>PAN</Label>
                          <Input
                            value={newDonor.pan_number}
                            onChange={(e) => setNewDonor((p) => ({ ...p, pan_number: e.target.value.toUpperCase() }))}
                            placeholder="ABCDE1234F"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label>Aadhaar</Label>
                          <Input
                            value={newDonor.aadhar_number}
                            onChange={(e) => setNewDonor((p) => ({ ...p, aadhar_number: e.target.value.replace(/\D/g, '').slice(0, 12) }))}
                            placeholder="12-digit Aadhaar"
                          />
                        </div>
                        <div className="space-y-1 sm:col-span-2">
                          <Label>Email (optional)</Label>
                          <Input
                            type="email"
                            value={newDonor.email}
                            onChange={(e) => setNewDonor((p) => ({ ...p, email: e.target.value }))}
                            placeholder="For payment link / receipt"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Step 1: Ask same for all? */}
            {step === 'ask' && selectedSlots.length > 1 && (
              <div className="space-y-4 p-4 bg-muted/30 rounded-lg border">
                <Label className="text-base font-medium">
                  Use same details for all {selectedSlots.length} slots?
                </Label>
                <RadioGroup 
                  value={sameForAll === null ? '' : sameForAll ? 'yes' : 'no'} 
                  onValueChange={(val) => setSameForAll(val === 'yes')}
                  className="space-y-2"
                >
                  <div className="flex items-center space-x-3 p-3 rounded-lg border bg-background hover:bg-muted/50 cursor-pointer">
                    <RadioGroupItem value="yes" id="same-yes" />
                    <Label htmlFor="same-yes" className="cursor-pointer flex-1">
                      <span className="font-medium">Yes</span>
                      <p className="text-sm text-muted-foreground">Apply same occasion, purpose, and notes to all slots</p>
                    </Label>
                  </div>
                  <div className="flex items-center space-x-3 p-3 rounded-lg border bg-background hover:bg-muted/50 cursor-pointer">
                    <RadioGroupItem value="no" id="same-no" />
                    <Label htmlFor="same-no" className="cursor-pointer flex-1">
                      <span className="font-medium">No</span>
                      <p className="text-sm text-muted-foreground">I want to provide different details for each slot</p>
                    </Label>
                  </div>
                </RadioGroup>
              </div>
            )}

            {/* Skip ask step for single slot */}
            {step === 'ask' && selectedSlots.length === 1 && (
              <div className="text-center py-2">
                <Button onClick={() => setStep('same')}>Continue to Booking Details</Button>
              </div>
            )}

            {/* Step 2a: Same for all - Show single form */}
            {step === 'same' && (
              <>
                <div className="space-y-2">
                  <Label>Person Name (if applicable)</Label>
                  <Input
                    placeholder="e.g., T.S. Uma Maheswari"
                    value={personName}
                    onChange={(e) => {
                      setPersonName(e.target.value);
                      setPurposeEdited(false);
                    }}
                  />
                  <p className="text-xs text-muted-foreground">
                    Name of the person being honoured or remembered
                  </p>
                </div>

                <div className="space-y-2">
                  <Label>Occasion Type *</Label>
                  <Select
                    value={occasion}
                    onValueChange={(val) => {
                      setOccasion(val);
                      setPurposeEdited(false);
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select occasion" />
                    </SelectTrigger>
                    <SelectContent>
                      {FOOD_OCCASION_OPTIONS.map((option) => (
                        <SelectItem key={option} value={option}>
                          {option}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {occasion === 'Others' && (
                    <Input
                      placeholder="Specify occasion"
                      value={customOccasion}
                      onChange={(e) => {
                        setCustomOccasion(e.target.value);
                        setPurposeEdited(false);
                      }}
                    />
                  )}
                </div>

                <div className="space-y-2">
                  <Label>Purpose *</Label>
                  <Textarea
                    placeholder="Purpose will be generated from your selections…"
                    value={purpose}
                    onChange={(e) => {
                      setPurpose(e.target.value);
                      setPurposeEdited(true);
                    }}
                    rows={3}
                  />
                  <p className="text-xs text-muted-foreground">
                    Auto-generated from all selected homes, meals, and dates, plus occasion and person name. You can edit before saving.
                  </p>
                </div>

                <div className="space-y-2">
                  <Label>Additional Notes</Label>
                  <Textarea
                    placeholder="Special instructions or donor requests…"
                    value={additionalNotes}
                    onChange={(e) => setAdditionalNotes(e.target.value)}
                    rows={2}
                  />
                </div>

                <Separator />

                {!isOutsideFoodBooking && (
                  <>
                    {/* Amount */}
                    <div className="space-y-3">
                      <div className="flex items-center space-x-2">
                        <Checkbox
                          id="manual-amount"
                          checked={useAdditionalAmount}
                          onCheckedChange={(checked) => setUseAdditionalAmount(checked === true)}
                        />
                        <Label htmlFor="manual-amount" className="text-sm">
                          Add additional amount
                        </Label>
                      </div>
                      {useAdditionalAmount && (
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <IndianRupee className="h-4 w-4 text-muted-foreground" />
                            <Input
                              type="number"
                              min={0}
                              step="1"
                              placeholder="Extra contribution"
                              value={additionalAmount}
                              onChange={(e) => {
                                const raw = e.target.value;
                                if (raw === '') {
                                  setAdditionalAmount('');
                                  return;
                                }
                                const n = Number(raw);
                                if (!Number.isFinite(n) || n < 0) return;
                                setAdditionalAmount(raw);
                              }}
                              className="max-w-[200px]"
                            />
                          </div>
                          <p className="text-xs text-muted-foreground">
                            Added on top of the calculated total. Donors can contribute more, not less.
                          </p>
                        </div>
                      )}
                    </div>

                    {selectedSlots.some((slot) => canOfferRefreshmentOptIn(slot.timeSlot)) && (
                      <div className="space-y-3">
                        <Label>Optional refreshments</Label>
                        {selectedSlots
                          .filter((slot) => canOfferRefreshmentOptIn(slot.timeSlot))
                          .map((slot) => {
                            const key = `${slot.date}-${slot.homeId}-${slot.timeSlot}`;
                            return (
                              <div key={key} className="space-y-1">
                                <p className="text-xs text-muted-foreground">
                                  {format(new Date(slot.date), 'dd MMM yyyy')} · {slot.homeName} ·{' '}
                                  {TIME_SLOT_LABELS[slot.timeSlot]}
                                </p>
                                <FoodRefreshmentOptIn
                                  timeSlot={slot.timeSlot}
                                  checked={refreshmentOptIn.get(key) === true}
                                  onCheckedChange={(checked) => toggleRefreshmentOptIn(key, checked)}
                                  price={refreshmentPrice}
                                  idPrefix={key}
                                />
                              </div>
                            );
                          })}
                      </div>
                    )}

                    <FoodBookingPaymentSection
                      effectiveAmount={effectiveAmount}
                      state={paymentState}
                      onChange={(patch) => setPaymentState((prev) => ({ ...prev, ...patch }))}
                      onChequeFileSelect={handleChequeUpload}
                      chequeUploading={chequeUploading}
                    />
                  </>
                )}
              </>
            )}

            {/* Step 2b: Different for each - Show accordion */}
            {step === 'different' && (
              <>
                <Accordion type="single" collapsible className="w-full">
                  {selectedSlots.map((slot, idx) => {
                    const key = `${slot.date}-${slot.homeId}-${slot.timeSlot}`;
                    const details = perSlotDetails.get(key) || {
                      occasion: '',
                      customOccasion: '',
                      purpose: '',
                      purposeEdited: false,
                      additionalNotes: '',
                      personName: '',
                      outsideMealType: 'Breakfast' as OutsideMealType,
                    };
                    const occasionLabel = resolveOccasionLabel(
                      details.occasion,
                      details.customOccasion,
                    );
                    const isComplete = !!occasionLabel && !!details.purpose.trim();

                    return (
                      <AccordionItem key={key} value={key}>
                        <AccordionTrigger className="hover:no-underline">
                          <div className="flex items-center gap-2 text-left">
                            <span className={cn(
                              "w-5 h-5 rounded-full flex items-center justify-center text-xs font-medium",
                              isComplete ? "bg-success text-success-foreground" : "bg-muted text-muted-foreground"
                            )}>
                              {isComplete ? '✓' : idx + 1}
                            </span>
                            <span>
                              {format(new Date(slot.date), 'dd MMM')} - {slot.homeName} -{' '}
                              {isOutsideFoodBooking
                                ? `Outside Food (${mealTypeForSlot(slot)})`
                                : slotPurposeLabel(slot)}
                            </span>
                          </div>
                        </AccordionTrigger>
                        <AccordionContent className="space-y-4 pt-2">
                          <div className="space-y-2">
                            <Label>Person Name (if applicable)</Label>
                            <Input
                              placeholder="Name of person being honoured or remembered"
                              value={details.personName}
                              onChange={(e) =>
                                updateSlotDetails(key, 'personName', e.target.value)
                              }
                            />
                          </div>

                          <div className="space-y-2">
                            <Label>Occasion Type *</Label>
                            <Select
                              value={details.occasion}
                              onValueChange={(val) => updateSlotDetails(key, 'occasion', val)}
                            >
                              <SelectTrigger>
                                <SelectValue placeholder="Select occasion" />
                              </SelectTrigger>
                              <SelectContent>
                                {FOOD_OCCASION_OPTIONS.map((option) => (
                                  <SelectItem key={option} value={option}>
                                    {option}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            {details.occasion === 'Others' && (
                              <Input
                                placeholder="Specify occasion"
                                value={details.customOccasion}
                                onChange={(e) =>
                                  updateSlotDetails(key, 'customOccasion', e.target.value)
                                }
                              />
                            )}
                          </div>

                          <div className="space-y-2">
                            <Label>Purpose *</Label>
                            <Textarea
                              placeholder="Purpose will be generated from your selections…"
                              value={details.purpose}
                              onChange={(e) => {
                                setPerSlotDetails((prev) => {
                                  const newMap = new Map(prev);
                                  const existing = newMap.get(key) || {
                                    occasion: '',
                                    customOccasion: '',
                                    purpose: '',
                                    purposeEdited: false,
                                    additionalNotes: '',
                                    personName: '',
                                    outsideMealType: 'Breakfast' as OutsideMealType,
                                  };
                                  newMap.set(key, {
                                    ...existing,
                                    purpose: e.target.value,
                                    purposeEdited: true,
                                  });
                                  return newMap;
                                });
                              }}
                              rows={3}
                            />
                          </div>

                          <div className="space-y-2">
                            <Label>Additional Notes</Label>
                            <Textarea
                              placeholder="Special instructions or donor requests…"
                              value={details.additionalNotes}
                              onChange={(e) =>
                                updateSlotDetails(key, 'additionalNotes', e.target.value)
                              }
                              rows={2}
                            />
                          </div>
                        </AccordionContent>
                      </AccordionItem>
                    );
                  })}
                </Accordion>

                <Separator />

                {!isOutsideFoodBooking && (
                  <>
                    {/* Amount - shared */}
                    <div className="space-y-3">
                      <div className="flex items-center space-x-2">
                        <Checkbox
                          id="manual-amount-diff"
                          checked={useAdditionalAmount}
                          onCheckedChange={(checked) => setUseAdditionalAmount(checked === true)}
                        />
                        <Label htmlFor="manual-amount-diff" className="text-sm">
                          Add additional amount
                        </Label>
                      </div>
                      {useAdditionalAmount && (
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <IndianRupee className="h-4 w-4 text-muted-foreground" />
                            <Input
                              type="number"
                              min={0}
                              step="1"
                              placeholder="Extra contribution"
                              value={additionalAmount}
                              onChange={(e) => {
                                const raw = e.target.value;
                                if (raw === '') {
                                  setAdditionalAmount('');
                                  return;
                                }
                                const n = Number(raw);
                                if (!Number.isFinite(n) || n < 0) return;
                                setAdditionalAmount(raw);
                              }}
                              className="max-w-[200px]"
                            />
                          </div>
                          <p className="text-xs text-muted-foreground">
                            Added on top of the calculated total. Donors can contribute more, not less.
                          </p>
                        </div>
                      )}
                    </div>

                    {selectedSlots.some((slot) => canOfferRefreshmentOptIn(slot.timeSlot)) && (
                      <div className="space-y-3">
                        <Label>Optional refreshments</Label>
                        {selectedSlots
                          .filter((slot) => canOfferRefreshmentOptIn(slot.timeSlot))
                          .map((slot) => {
                            const key = `${slot.date}-${slot.homeId}-${slot.timeSlot}`;
                            return (
                              <div key={key} className="space-y-1">
                                <p className="text-xs text-muted-foreground">
                                  {format(new Date(slot.date), 'dd MMM yyyy')} · {slot.homeName} ·{' '}
                                  {TIME_SLOT_LABELS[slot.timeSlot]}
                                </p>
                                <FoodRefreshmentOptIn
                                  timeSlot={slot.timeSlot}
                                  checked={refreshmentOptIn.get(key) === true}
                                  onCheckedChange={(checked) => toggleRefreshmentOptIn(key, checked)}
                                  price={refreshmentPrice}
                                  idPrefix={`diff-${key}`}
                                />
                              </div>
                            );
                          })}
                      </div>
                    )}

                    <FoodBookingPaymentSection
                      effectiveAmount={effectiveAmount}
                      state={paymentState}
                      onChange={(patch) => setPaymentState((prev) => ({ ...prev, ...patch }))}
                      onChequeFileSelect={handleChequeUpload}
                      chequeUploading={chequeUploading}
                      idPrefix="diff"
                    />
                  </>
                )}
              </>
            )}
          </div>
        </div>

        <DialogFooter className="flex-shrink-0 pt-4">
          {step !== 'ask' && selectedSlots.length > 1 && (
            <Button variant="ghost" onClick={handleBack} className="mr-auto">
              Back
            </Button>
          )}
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          {step === 'ask' && selectedSlots.length > 1 ? (
            <Button onClick={handleContinue} disabled={sameForAll === null}>
              Continue
            </Button>
          ) : (
            <Button
              onClick={() => handleSubmit(false)}
              disabled={!isValid || bulkBookMutation.isPending || createDonor.isPending}
            >
              {(bulkBookMutation.isPending || createDonor.isPending) && (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              )}
              Confirm Booking ({selectedSlots.length} slot{selectedSlots.length > 1 ? 's' : ''})
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}