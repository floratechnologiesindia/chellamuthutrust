import { useState } from 'react';
import { format, parseISO } from 'date-fns';
import { useQueryClient } from '@tanstack/react-query';
import { IndianRupee } from 'lucide-react';
import { DonorOtpAuth } from '@/components/donor/DonorOtpAuth';
import { DonorManualPayment } from '@/components/donor/DonorManualPayment';
import { DonorRazorpayPayment } from '@/components/donor/DonorRazorpayPayment';
import {
  DonorFoodDonationDetailsForm,
  type FoodDonationDetails,
} from '@/components/donor/DonorFoodDonationDetailsForm';
import { Button } from '@/components/ui/button';
import { useManualFoodSlotPayment } from '@/hooks/useManualPayment';
import { useDonor } from '@/hooks/useDonors';
import { useAuth } from '@/contexts/AuthContext';
import { isManualPaymentsEnabled, isRazorpayEnabled } from '@/lib/manualPayments';
import type { FoodSlotRazorpayPayRequest } from '@/lib/foodSlotRazorpay';
import { invalidateDonorNotifications } from '@/hooks/useNotifications';
import { getRazorpayDonorEmail } from '@/lib/donorEmail';
import { apiFetch } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { buildFoodDonationPurposeForItems, FOOD_OCCASION_LABELS } from '@/lib/foodDonationSummary';
import { formatCartMealLabel, type DonorFoodCartItem } from '@/lib/donorFoodCart';
import { DONOR_FOOD_COPY } from '@/lib/donorFoodCopy';

type CheckoutStep = 'otp' | 'details' | 'preview' | 'payment' | 'success' | 'failure';

interface DonorFoodMultiSlotCheckoutProps {
  items: DonorFoodCartItem[];
  donorId?: string;
  onBack: () => void;
  onFinished?: () => void;
  onRazorpayPay?: (request: FoodSlotRazorpayPayRequest) => void;
  razorpayProcessing?: boolean;
}

function buildOccasionNote(details: FoodDonationDetails): string {
  const parts: string[] = [];
  if (details.donation_for) parts.push(`For: ${details.donation_for}`);
  if (details.event_date) parts.push(`Event date: ${details.event_date}`);
  if (details.occasion_note) parts.push(details.occasion_note);
  return parts.join(' · ');
}

export function DonorFoodMultiSlotCheckout({
  items,
  donorId,
  onBack,
  onFinished,
  onRazorpayPay,
  razorpayProcessing = false,
}: DonorFoodMultiSlotCheckoutProps) {
  const queryClient = useQueryClient();
  const { user, isAuthenticated } = useAuth();
  const manualPayment = useManualFoodSlotPayment();

  const [step, setStep] = useState<CheckoutStep>(() => (!donorId ? 'otp' : 'details'));
  const [activeDonorId, setActiveDonorId] = useState<string | undefined>(donorId);
  const [verifiedPhone, setVerifiedPhone] = useState('');
  const [isNewDonor, setIsNewDonor] = useState(false);
  const [donationDetails, setDonationDetails] = useState<FoodDonationDetails | null>(null);
  const [savingDetails, setSavingDetails] = useState(false);
  const [creatingCart, setCreatingCart] = useState(false);

  const profileId = activeDonorId || user?.id;
  const { data: donorProfile } = useDonor(profileId);

  const total = items.reduce((sum, i) => sum + i.amount, 0);
  const first = items[0];
  const homeNames = [...new Set(items.map((i) => i.homeName))];

  const donorName = donationDetails?.name || user?.name || 'Donor';
  const donorEmail = getRazorpayDonorEmail(user?.email);
  const donorPhone = donationDetails?.phone || user?.phone || verifiedPhone;

  const initialDonationDetails: Partial<FoodDonationDetails> = {
    name: isNewDonor ? '' : donorProfile?.name || user?.name || '',
    phone: donorProfile?.phone || user?.phone || verifiedPhone || '',
    pan_number: donorProfile?.pan_number || '',
    address: donorProfile?.address || '',
    occasion_type: 'birthday',
    occasion_note: '',
    donation_for: '',
    event_date: format(new Date(), 'yyyy-MM-dd'),
    recurring_frequency: 'one_time',
  };

  const recurringFrequencyForApi =
    donationDetails?.recurring_frequency && donationDetails.recurring_frequency !== 'one_time'
      ? donationDetails.recurring_frequency
      : undefined;

  const sharedReason = donationDetails
    ? buildFoodDonationPurposeForItems({ items, details: donationDetails })
    : undefined;

  const refreshFoodSlots = async () => {
    await queryClient.invalidateQueries({ queryKey: ['food-slots'] });
    await queryClient.invalidateQueries({ queryKey: ['donor-food-slots'] });
    await queryClient.invalidateQueries({ queryKey: ['donor-food-cart-slots'] });
    await invalidateDonorNotifications(queryClient);
  };

  const createCart = async () => {
    if (!donationDetails) throw new Error('Missing details');
    const res = await apiFetch('/api/food-slot-carts', {
      method: 'POST',
      body: JSON.stringify({
        items: items.map((item) => ({
          home_id: item.homeId,
          trust_id: item.trustId,
          date: item.date,
          time_slot: item.timeSlot,
          amount: item.amount,
          food_slot_id: item.existingSlotId || null,
          home_name: item.homeName,
        })),
        occasion_type: donationDetails.occasion_type,
        occasion_note: buildOccasionNote(donationDetails),
        recurring_frequency: recurringFrequencyForApi,
        donation_for: donationDetails.donation_for,
        event_date: donationDetails.event_date,
        reason: sharedReason,
        sponsor_for: FOOD_OCCASION_LABELS[donationDetails.occasion_type],
        donate_on_behalf_of: donationDetails.donation_for,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to prepare booking');
    return data as { id: string; total_amount: number };
  };

  const handleOtpVerified = (userId?: string, phone?: string, newUser?: boolean) => {
    if (!userId) return;
    if (phone) setVerifiedPhone(phone);
    setIsNewDonor(Boolean(newUser));
    setActiveDonorId(userId);
    setStep('details');
  };

  const saveDonationDetails = async (details: FoodDonationDetails) => {
    const donorUserId = activeDonorId || user?.id;
    if (!donorUserId) {
      toast.error('Please sign in first');
      return;
    }
    setSavingDetails(true);
    try {
      const profilePayload: Record<string, unknown> = {
        name: details.name,
        pan_number: details.pan_number,
        address: details.address,
      };
      if (!user?.phone && details.phone?.trim()) {
        profilePayload.phone = details.phone.trim();
      }
      const res = await apiFetch(`/api/profiles/${donorUserId}`, {
        method: 'PATCH',
        body: JSON.stringify(profilePayload),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to save donation details');
      }
      setDonationDetails(details);
      setStep('preview');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save donation details');
    } finally {
      setSavingDetails(false);
    }
  };

  const handleManualPaymentSuccess = async () => {
    try {
      setCreatingCart(true);
      const cart = await createCart();
      await manualPayment.mutateAsync({
        food_cart_id: cart.id,
        home_id: first.homeId,
        trust_id: first.trustId,
        date: first.date,
        time_slot: first.timeSlot,
        amount: total,
        occasion_type: donationDetails?.occasion_type,
        occasion_note: donationDetails ? buildOccasionNote(donationDetails) : undefined,
        recurring_frequency: recurringFrequencyForApi,
        donation_for: donationDetails?.donation_for,
        event_date: donationDetails?.event_date,
        reason: sharedReason,
        sponsor_for: donationDetails
          ? FOOD_OCCASION_LABELS[donationDetails.occasion_type]
          : undefined,
        donate_on_behalf_of: donationDetails?.donation_for,
      } as Parameters<typeof manualPayment.mutateAsync>[0] & { food_cart_id: string });
      await refreshFoodSlots();
      setStep('success');
    } catch {
      setStep('failure');
    } finally {
      setCreatingCart(false);
    }
  };

  const handleRazorpayPay = async () => {
    if (!onRazorpayPay || !donationDetails) return;
    try {
      setCreatingCart(true);
      const cart = await createCart();
      onRazorpayPay({
        amount: total,
        food_cart_id: cart.id,
        home_id: first.homeId,
        trust_id: first.trustId,
        date: first.date,
        time_slot: first.timeSlot,
        donorName,
        donorEmail,
        donorPhone,
        slotLabel: `${items.length} meals`,
        homeName: homeNames.join(', '),
        occasion_type: donationDetails.occasion_type,
        occasion_note: buildOccasionNote(donationDetails),
        pan_number: donationDetails.pan_number,
        address: donationDetails.address,
        recurring_frequency: recurringFrequencyForApi,
        donation_for: donationDetails.donation_for,
        event_date: donationDetails.event_date,
        reason: sharedReason,
        sponsor_for: FOOD_OCCASION_LABELS[donationDetails.occasion_type],
        donate_on_behalf_of: donationDetails.donation_for,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not start payment');
    } finally {
      setCreatingCart(false);
    }
  };

  if (!items.length) {
    return (
      <div className="p-4 text-center">
        <p className="text-sm" style={{ color: '#666' }}>
          No meals selected.
        </p>
        <Button type="button" className="mt-3 donor-btn donor-btn-outline" onClick={onBack}>
          {DONOR_FOOD_COPY.back}
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4 p-1">
      {step === 'otp' && (
        <DonorOtpAuth phoneOnly onVerified={handleOtpVerified} />
      )}

      {step === 'details' && (
        <>
          <DonorFoodDonationDetailsForm
            initialValues={initialDonationDetails}
            timeSlot={first.timeSlot}
            isSubmitting={savingDetails}
            isExistingDonor={Boolean(!isNewDonor && isAuthenticated && (donorProfile || user))}
            onSubmit={saveDonationDetails}
          />
          <Button type="button" variant="ghost" className="w-full" onClick={onBack}>
            {DONOR_FOOD_COPY.back}
          </Button>
        </>
      )}

      {step === 'preview' && donationDetails && (
        <div className="space-y-4">
          <div>
            <h3 className="text-lg font-medium" style={{ color: '#333' }}>
              Review your gift
            </h3>
            <p className="text-sm mt-1" style={{ color: '#666' }}>
              {DONOR_FOOD_COPY.reviewThanks(items.length, homeNames.length)}
            </p>
          </div>
          <ul className="divide-y rounded-lg border border-[var(--msc-border)] max-h-48 overflow-y-auto">
            {items.map((item) => (
              <li
                key={`${item.date}-${item.homeId}-${item.timeSlot}`}
                className="flex justify-between gap-2 px-3 py-2 text-sm"
              >
                <span>
                  {format(parseISO(item.date), 'dd MMM yyyy')} · {item.homeName} ·{' '}
                  {formatCartMealLabel(item.timeSlot)}
                </span>
                <span className="flex items-center font-medium">
                  <IndianRupee className="h-3 w-3" />
                  {item.amount.toLocaleString('en-IN')}
                </span>
              </li>
            ))}
          </ul>
          <div className="flex justify-between items-center font-semibold text-lg">
            <span>Total</span>
            <span className="flex items-center">
              <IndianRupee className="h-5 w-5" />
              {total.toLocaleString('en-IN')}
            </span>
          </div>
          <div className="flex gap-2 justify-end">
            <Button type="button" variant="outline" onClick={() => setStep('details')}>
              Back
            </Button>
            <Button type="button" className="donor-btn donor-btn-primary" onClick={() => setStep('payment')}>
              Proceed to payment
            </Button>
          </div>
        </div>
      )}

      {step === 'payment' && (
        <div className="space-y-4">
          <div className="flex justify-between font-medium">
            <span>Amount due</span>
            <span className="flex items-center">
              <IndianRupee className="h-4 w-4" />
              {total.toLocaleString('en-IN')}
            </span>
          </div>
          {isRazorpayEnabled() && (
            <DonorRazorpayPayment
              amount={total}
              isProcessing={razorpayProcessing || creatingCart}
              onPay={() => void handleRazorpayPay()}
            />
          )}
          {isManualPaymentsEnabled() && (
            <DonorManualPayment
              amount={total}
              isProcessing={manualPayment.isPending || creatingCart}
              onSuccess={() => void handleManualPaymentSuccess()}
              onFailure={() => setStep('failure')}
            />
          )}
          <Button type="button" variant="ghost" onClick={() => setStep('preview')}>
            Back
          </Button>
        </div>
      )}

      {step === 'success' && (
        <div className="text-center space-y-3 py-6">
          <p className="text-lg font-medium" style={{ color: '#333' }}>
            Thank you for sharing a meal
          </p>
          <p className="text-sm" style={{ color: '#666' }}>
            Your sponsorship of {items.length} meal{items.length === 1 ? '' : 's'} is confirmed.
          </p>
          <Button type="button" className="donor-btn donor-btn-primary" onClick={onFinished}>
            Done
          </Button>
        </div>
      )}

      {step === 'failure' && (
        <div className="text-center space-y-3 py-6">
          <p className="text-lg font-medium" style={{ color: '#333' }}>
            Payment could not be completed
          </p>
          <Button type="button" className="donor-btn donor-btn-primary" onClick={() => setStep('payment')}>
            Try again
          </Button>
        </div>
      )}
    </div>
  );
}
