import { useCallback, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DonorFoodSlotSelectionWizard } from '@/components/donor/DonorFoodSlotSelectionWizard';
import { DonorFoodMultiSlotCheckout } from '@/components/donor/DonorFoodMultiSlotCheckout';
import { useAuth } from '@/contexts/AuthContext';
import { useRazorpay } from '@/hooks/useRazorpay';
import { invalidateDonorNotifications } from '@/hooks/useNotifications';
import { clearBlockingOverlays, RAZORPAY_OPEN_DELAY_MS } from '@/lib/razorpayCheckout';
import type { FoodSlotRazorpayPayRequest } from '@/lib/foodSlotRazorpay';
import type { DonorFoodCartItem } from '@/lib/donorFoodCart';
import { supabase } from '@/integrations/supabase/client';

interface Home {
  id: string;
  name: string;
  trust_id: string;
}

type Phase = 'select' | 'checkout';

export const DonorFoodCalendarSection = () => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { initiatePayment, isProcessing: razorpayProcessing } = useRazorpay();
  const [phase, setPhase] = useState<Phase>('select');
  const [cartItems, setCartItems] = useState<DonorFoodCartItem[]>([]);
  const [checkoutOpen, setCheckoutOpen] = useState(false);

  const { data: homes = [], isLoading: homesLoading } = useQuery({
    queryKey: ['homes'],
    queryFn: async () => {
      const { data, error } = await supabase.from('homes').select('id, name, trust_id').order('name');
      if (error) throw error;
      return data as Home[];
    },
  });

  const handleContinue = (items: DonorFoodCartItem[]) => {
    setCartItems(items);
    setPhase('checkout');
    setCheckoutOpen(true);
  };

  const handleRazorpayFoodPayment = useCallback(
    (req: FoodSlotRazorpayPayRequest) => {
      setCheckoutOpen(false);

      window.setTimeout(() => {
        clearBlockingOverlays();
        void initiatePayment({
          amount: req.amount,
          foodSlot: {
            food_slot_id: req.food_slot_id,
            home_id: req.home_id,
            trust_id: req.trust_id,
            date: req.date,
            time_slot: req.time_slot,
            occasion_type: req.occasion_type,
            occasion_note: req.occasion_note,
            recurring_frequency: req.recurring_frequency,
            donation_for: req.donation_for,
            event_date: req.event_date,
            donor_board_name: req.donor_board_name,
            meal_type: req.meal_type,
            reason: req.reason,
            sponsor_for: req.sponsor_for,
            donate_on_behalf_of: req.donate_on_behalf_of,
            include_refreshment: req.include_refreshment,
            food_cart_id: req.food_cart_id,
          },
          donorName: req.donorName,
          donorEmail: req.donorEmail,
          donorPhone: req.donorPhone,
          description: `${req.slotLabel} sponsorship · ${req.homeName}`,
          onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['food-slots'] });
            await queryClient.invalidateQueries({ queryKey: ['donor-food-slots'] });
            await queryClient.invalidateQueries({ queryKey: ['donor-food-cart-slots'] });
            await queryClient.invalidateQueries({ queryKey: ['food-recurring-pledges'] });
            await invalidateDonorNotifications(queryClient);
            toast.success(
              req.recurring_frequency
                ? `Thank you! Your food sponsorship is confirmed and a ${req.recurring_frequency} pledge is set.`
                : 'Thank you! Your food sponsorship is confirmed.',
            );
            setPhase('select');
            setCartItems([]);
          },
          onFailure: (error) => {
            if (error !== 'Payment cancelled by user') {
              toast.error(error || 'Payment could not be completed');
            }
            setCheckoutOpen(true);
          },
        });
      }, RAZORPAY_OPEN_DELAY_MS);
    },
    [initiatePayment, queryClient],
  );

  return (
    <section className="donor-section border-t border-[var(--msc-border)] bg-[var(--msc-surface-alt)]">
      <div className="donor-container py-10 md:py-14">
        <DonorFoodSlotSelectionWizard
          homes={homes}
          homesLoading={homesLoading}
          donorId={user?.id}
          onContinue={handleContinue}
        />
      </div>

      <Dialog
        open={checkoutOpen}
        onOpenChange={(open) => {
          setCheckoutOpen(open);
          if (!open) {
            setPhase('select');
          }
        }}
      >
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Complete your sponsorship</DialogTitle>
          </DialogHeader>
          {phase === 'checkout' && cartItems.length > 0 && (
            <DonorFoodMultiSlotCheckout
              items={cartItems}
              donorId={user?.role === 'donor' ? user.id : undefined}
              onBack={() => {
                setCheckoutOpen(false);
                setPhase('select');
              }}
              onFinished={() => {
                setCheckoutOpen(false);
                setPhase('select');
                setCartItems([]);
              }}
              onRazorpayPay={handleRazorpayFoodPayment}
              razorpayProcessing={razorpayProcessing}
            />
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
};
