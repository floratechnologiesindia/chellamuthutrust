import { IndianRupee, Upload, Loader2 } from 'lucide-react';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Button } from '@/components/ui/button';
import {
  FOOD_BOOKING_PAYMENT_MODES,
  FOOD_BOOKING_PAYMENT_MODE_LABELS,
  PAY_NOW_PAYMENT_STATUSES,
  normalizePaymentTiming,
  type FoodBookingPaymentMode,
  type FoodBookingPaymentTiming,
} from '@/lib/foodPaymentConstants';
import { computeBalanceDue } from '@/lib/foodPaymentUtils';

export interface FoodBookingPaymentState {
  timing: FoodBookingPaymentTiming;
  paymentMode: FoodBookingPaymentMode;
  /** Paid (offline) only: Fully / Partially paid */
  payNowStatus: 'FULLY_PAID' | 'PARTIALLY_PAID';
  amountReceived: string;
  neftReference: string;
  chequeNumber: string;
  bankName: string;
  chequeImageUrl: string;
}

interface FoodBookingPaymentSectionProps {
  effectiveAmount: number;
  state: FoodBookingPaymentState;
  onChange: (patch: Partial<FoodBookingPaymentState>) => void;
  onChequeFileSelect?: (file: File) => void;
  chequeUploading?: boolean;
  idPrefix?: string;
}

export function FoodBookingPaymentSection({
  effectiveAmount,
  state,
  onChange,
  onChequeFileSelect,
  chequeUploading = false,
  idPrefix = '',
}: FoodBookingPaymentSectionProps) {
  const prefix = idPrefix ? `${idPrefix}-` : '';
  const timing = normalizePaymentTiming(state.timing);
  const amountReceivedNum = parseFloat(state.amountReceived) || 0;
  const isPaid = timing === 'PAID';
  const isYetToPay = timing === 'YET_TO_PAY';
  const isPayNowOnline = timing === 'PAY_NOW';
  const isPartial = isPaid && state.payNowStatus === 'PARTIALLY_PAID';
  const balanceDue = isPartial
    ? computeBalanceDue(effectiveAmount, amountReceivedNum)
    : isYetToPay || isPayNowOnline
      ? effectiveAmount
      : 0;

  return (
    <div className="space-y-4">
      <div className="rounded-lg border bg-primary/5 p-4">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium">Sponsorship Amount</span>
          <span className="flex items-center text-xl font-semibold text-primary">
            <IndianRupee className="h-5 w-5" />
            {effectiveAmount.toLocaleString('en-IN')}
          </span>
        </div>
        {isPartial && amountReceivedNum > 0 && (
          <div className="mt-2 space-y-0.5 text-xs text-muted-foreground">
            <p>Paid: ₹{amountReceivedNum.toLocaleString('en-IN')}</p>
            <p>Balance due: ₹{balanceDue.toLocaleString('en-IN')}</p>
          </div>
        )}
        {isYetToPay && effectiveAmount > 0 && (
          <p className="text-xs text-muted-foreground mt-2">
            A Razorpay payment link will be sent to the donor on WhatsApp and email. Status stays
            Yet to Pay until they pay.
          </p>
        )}
        {isPayNowOnline && effectiveAmount > 0 && (
          <p className="text-xs text-muted-foreground mt-2">
            The donor payment page will open after booking so they can pay online immediately.
          </p>
        )}
      </div>

      <div className="space-y-3">
        <Label>Payment timing *</Label>
        <RadioGroup
          value={timing}
          onValueChange={(v) =>
            onChange({
              timing: v as FoodBookingPaymentTiming,
              ...(v === 'YET_TO_PAY' || v === 'PAY_NOW'
                ? { paymentMode: 'ONLINE' as const }
                : state.paymentMode === 'ONLINE'
                  ? { paymentMode: 'Cash' as const }
                  : {}),
            })
          }
          className="flex flex-wrap gap-4"
        >
          <div className="flex items-center space-x-2">
            <RadioGroupItem value="PAID" id={`${prefix}timing-paid`} />
            <Label htmlFor={`${prefix}timing-paid`} className="font-normal cursor-pointer">
              Paid
            </Label>
          </div>
          <div className="flex items-center space-x-2">
            <RadioGroupItem value="YET_TO_PAY" id={`${prefix}timing-yet`} />
            <Label htmlFor={`${prefix}timing-yet`} className="font-normal cursor-pointer">
              Yet to Pay
            </Label>
          </div>
          <div className="flex items-center space-x-2">
            <RadioGroupItem value="PAY_NOW" id={`${prefix}timing-now`} />
            <Label htmlFor={`${prefix}timing-now`} className="font-normal cursor-pointer">
              Pay Now
            </Label>
          </div>
        </RadioGroup>
      </div>

      {isPaid && (
        <>
          <div className="space-y-3">
            <Label>Payment Mode *</Label>
            <RadioGroup
              value={state.paymentMode === 'ONLINE' ? 'NEFT' : state.paymentMode}
              onValueChange={(v) => onChange({ paymentMode: v as FoodBookingPaymentMode })}
              className="flex flex-wrap gap-4"
            >
              {FOOD_BOOKING_PAYMENT_MODES.map((mode) => (
                <div key={mode} className="flex items-center space-x-2">
                  <RadioGroupItem value={mode} id={`${prefix}mode-${mode}`} />
                  <Label htmlFor={`${prefix}mode-${mode}`} className="font-normal cursor-pointer">
                    {FOOD_BOOKING_PAYMENT_MODE_LABELS[mode]}
                  </Label>
                </div>
              ))}
            </RadioGroup>
          </div>

          <div className="space-y-3">
            <Label>Payment Status *</Label>
            <RadioGroup
              value={state.payNowStatus}
              onValueChange={(v) =>
                onChange({ payNowStatus: v as 'FULLY_PAID' | 'PARTIALLY_PAID' })
              }
              className="flex flex-wrap gap-4"
            >
              {PAY_NOW_PAYMENT_STATUSES.map((status) => (
                <div key={status} className="flex items-center space-x-2">
                  <RadioGroupItem value={status} id={`${prefix}status-${status}`} />
                  <Label htmlFor={`${prefix}status-${status}`} className="font-normal cursor-pointer">
                    {status === 'FULLY_PAID' ? 'Fully Paid' : 'Partially Paid'}
                  </Label>
                </div>
              ))}
            </RadioGroup>
          </div>

          {isPartial && (
            <div className="space-y-3 rounded-lg border p-4 bg-muted/30">
              <div className="space-y-2">
                <Label htmlFor={`${prefix}amount-received`}>Amount received *</Label>
                <Input
                  id={`${prefix}amount-received`}
                  type="number"
                  min={1}
                  max={Math.max(0, effectiveAmount - 1)}
                  value={state.amountReceived}
                  onChange={(e) => onChange({ amountReceived: e.target.value })}
                  placeholder="Amount paid now"
                />
              </div>
            </div>
          )}

          {state.paymentMode === 'NEFT' && (
            <div className="space-y-2">
              <Label htmlFor={`${prefix}neft-ref`}>NEFT reference *</Label>
              <Input
                id={`${prefix}neft-ref`}
                value={state.neftReference}
                onChange={(e) => onChange({ neftReference: e.target.value })}
                placeholder="UTR / reference number"
              />
            </div>
          )}

          {state.paymentMode === 'Cheque' && (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor={`${prefix}cheque-no`}>Cheque number *</Label>
                  <Input
                    id={`${prefix}cheque-no`}
                    value={state.chequeNumber}
                    onChange={(e) => onChange({ chequeNumber: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor={`${prefix}bank-name`}>Bank name *</Label>
                  <Input
                    id={`${prefix}bank-name`}
                    value={state.bankName}
                    onChange={(e) => onChange({ bankName: e.target.value })}
                  />
                </div>
              </div>
              {onChequeFileSelect && (
                <div className="space-y-2">
                  <Label>Cheque image *</Label>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={chequeUploading}
                      onClick={() => {
                        const input = document.createElement('input');
                        input.type = 'file';
                        input.accept = 'image/*,.pdf';
                        input.onchange = () => {
                          const file = input.files?.[0];
                          if (file) onChequeFileSelect(file);
                        };
                        input.click();
                      }}
                    >
                      {chequeUploading ? (
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      ) : (
                        <Upload className="h-4 w-4 mr-2" />
                      )}
                      Upload
                    </Button>
                    {state.chequeImageUrl && (
                      <span className="text-xs text-muted-foreground truncate max-w-[200px]">
                        Uploaded
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
