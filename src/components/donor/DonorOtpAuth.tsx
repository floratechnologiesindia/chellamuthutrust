import { useState } from 'react';
import { Loader2, Mail, MessageCircle, Layers } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  InputOTP, InputOTPGroup, InputOTPSlot,
} from '@/components/ui/input-otp';
import { useDonorOtp, type DonorOtpChannel } from '@/hooks/useDonorOtp';
import { GoogleSignInButton } from '@/components/donor/GoogleSignInButton';
import { isDevOtpVisible } from '@/lib/manualPayments';
import { cn } from '@/lib/utils';

interface DonorOtpAuthProps {
  onVerified?: (userId?: string, verifiedPhone?: string, isNewUser?: boolean) => void;
  submitLabel?: string;
  phoneOnly?: boolean;
  className?: string;
}

const CHANNEL_OPTIONS: Array<{
  id: DonorOtpChannel;
  label: string;
  icon: typeof MessageCircle;
}> = [
  { id: 'whatsapp', label: 'WhatsApp', icon: MessageCircle },
  { id: 'email', label: 'Email', icon: Mail },
  { id: 'both', label: 'Both', icon: Layers },
];

export const DonorOtpAuth = ({
  onVerified,
  submitLabel = 'Send OTP',
  phoneOnly = false,
  className,
}: DonorOtpAuthProps) => {
  const [channel, setChannel] = useState<DonorOtpChannel>('whatsapp');
  const [step, setStep] = useState<'details' | 'otp'>('details');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const {
    requestOtp,
    verifyOtp,
    isLoading,
    devOtp,
    deliveryMessage,
    error,
    setError,
  } = useDonorOtp();

  const needsWhatsApp = channel === 'whatsapp' || channel === 'both';
  const needsEmail = channel === 'email' || channel === 'both';

  const isDetailsValid =
    (phoneOnly || Boolean(name.trim())) &&
    (!needsWhatsApp || Boolean(phone.trim())) &&
    (!needsEmail || Boolean(email.trim()));

  const subtitleText =
    channel === 'whatsapp'
      ? 'We’ll send a 6-digit verification code to your WhatsApp.'
      : channel === 'email'
        ? 'We’ll send a 6-digit verification code to your email.'
        : 'We’ll send the same 6-digit code to both WhatsApp & email.';

  const handleChannelChange = (next: DonorOtpChannel) => {
    setChannel(next);
    setError(null);
  };

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isDetailsValid) return;
    try {
      await requestOtp({
        channel,
        phone: needsWhatsApp ? phone : undefined,
        email: needsEmail ? email : undefined,
        name: phoneOnly ? undefined : name,
      });
      setStep('otp');
    } catch {
      /* error state handled in hook */
    }
  };

  const handleResendOtp = async () => {
    setOtp('');
    try {
      await requestOtp({
        channel,
        phone: needsWhatsApp ? phone : undefined,
        email: needsEmail ? email : undefined,
        name: phoneOnly ? undefined : name,
      });
    } catch {
      /* error state handled in hook */
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (otp.length < 6) return;
    try {
      const result = await verifyOtp({
        channel,
        phone: needsWhatsApp ? phone : undefined,
        email: needsEmail ? email : undefined,
        otp,
      });
      onVerified?.(result.userId, result.phone || (needsWhatsApp ? phone.trim() : undefined), result.isNewUser);
    } catch {
      /* error state handled in hook */
    }
  };

  const destinationSummary =
    channel === 'whatsapp'
      ? phone.trim()
      : channel === 'email'
        ? email.trim()
        : `${phone.trim()} & ${email.trim()}`;

  return (
    <div className={cn('space-y-5 w-full', className)}>
      <div className="text-center space-y-1">
        <h3 className="text-xl font-semibold tracking-tight" style={{ fontFamily: 'Rubik, sans-serif', color: '#222' }}>
          Donor Sign In
        </h3>
        <p className="text-[13px] leading-snug" style={{ color: '#666' }}>
          {step === 'details' ? subtitleText : 'Enter the 6-digit code to continue.'}
        </p>
      </div>

      {step === 'details' ? (
        <div className="space-y-4">
          <div className="space-y-2">
            <span className="block text-xs font-medium" style={{ color: '#555' }}>
              Get OTP via
            </span>
            <div
              className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#f4f4f5] border border-[#e8e8ea]"
              role="tablist"
              aria-label="OTP delivery method"
            >
              {CHANNEL_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = channel === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => handleChannelChange(opt.id)}
                    className={cn(
                      'flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-[13px] font-medium transition-all',
                      active
                        ? 'bg-white text-[#ff6633] shadow-sm ring-1 ring-black/5'
                        : 'text-[#555] hover:text-[#222]',
                    )}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <form onSubmit={handleSendOtp} className="space-y-3.5">
            {!phoneOnly && (
              <div className="space-y-1.5">
                <Label htmlFor="donor-name" className="text-xs font-medium" style={{ color: '#333' }}>
                  Full Name
                </Label>
                <Input
                  id="donor-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your name"
                  required
                  className="h-11 rounded-xl bg-white border-[#dedede] focus-visible:ring-[#ffca0f]"
                />
              </div>
            )}

            {needsWhatsApp && (
              <div className="space-y-1.5">
                <Label htmlFor="donor-phone" className="text-xs font-medium" style={{ color: '#333' }}>
                  WhatsApp Number
                </Label>
                <Input
                  id="donor-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => {
                    setPhone(e.target.value);
                    setError(null);
                  }}
                  placeholder="Enter 10-digit WhatsApp number"
                  required
                  autoComplete="tel"
                  className="h-11 rounded-xl bg-white border-[#dedede] focus-visible:ring-[#ffca0f]"
                />
              </div>
            )}

            {needsEmail && (
              <div className="space-y-1.5">
                <Label htmlFor="donor-email" className="text-xs font-medium" style={{ color: '#333' }}>
                  Email Address
                </Label>
                <Input
                  id="donor-email"
                  type="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setError(null);
                  }}
                  placeholder="you@example.com"
                  required
                  autoComplete="email"
                  className="h-11 rounded-xl bg-white border-[#dedede] focus-visible:ring-[#ffca0f]"
                />
              </div>
            )}

            {error && (
              <p className="text-xs text-destructive bg-destructive/5 border border-destructive/20 rounded-lg px-3 py-2">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={isLoading || !isDetailsValid}
              className="w-full h-11 rounded-xl font-semibold text-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-55 cursor-pointer"
              style={{
                backgroundColor: '#ffca0f',
                color: '#2c2b2b',
                fontFamily: 'Rubik, sans-serif',
              }}
            >
              {isLoading && <Loader2 className="h-4 w-4 animate-spin" />}
              {submitLabel}
            </button>
          </form>

          <GoogleSignInButton
            onSuccess={(userId, verifiedPhone, isNewUser) => {
              onVerified?.(userId, verifiedPhone, isNewUser);
            }}
            onError={(msg) => setError(msg)}
          />
        </div>
      ) : (
        <form onSubmit={handleVerify} className="space-y-4">
          <div className="rounded-xl bg-[#fafafa] border border-[#ececec] px-3.5 py-2.5 text-center text-xs" style={{ color: '#555' }}>
            {deliveryMessage ? (
              <>
                {deliveryMessage}: <strong style={{ color: '#222' }}>{destinationSummary}</strong>
              </>
            ) : (
              <>
                Code sent to <strong style={{ color: '#222' }}>{destinationSummary}</strong>
              </>
            )}
          </div>

          <div className="flex justify-center py-1">
            <InputOTP maxLength={6} value={otp} onChange={setOtp}>
              <InputOTPGroup className="gap-2">
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <InputOTPSlot
                    key={i}
                    index={i}
                    className="donor-otp-slot h-12 w-11 rounded-xl border bg-white text-lg font-semibold"
                  />
                ))}
              </InputOTPGroup>
            </InputOTP>
          </div>

          {isDevOtpVisible() && devOtp && (
            <div className="rounded-xl p-3 text-center border border-dashed" style={{ borderColor: '#ffca0f', backgroundColor: '#fffdf5' }}>
              <p className="text-[11px] uppercase tracking-wider mb-0.5" style={{ color: '#ff6633' }}>
                Development OTP
              </p>
              <p className="text-xl font-semibold tracking-[0.3em]" style={{ fontFamily: 'Rubik, sans-serif', color: '#333' }}>
                {devOtp}
              </p>
            </div>
          )}

          {error && (
            <p className="text-xs text-destructive text-center bg-destructive/5 border border-destructive/20 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={isLoading || otp.length < 6}
            className="w-full h-11 rounded-xl font-semibold text-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-55 cursor-pointer"
            style={{
              backgroundColor: '#ffca0f',
              color: '#2c2b2b',
              fontFamily: 'Rubik, sans-serif',
            }}
          >
            {isLoading && <Loader2 className="h-4 w-4 animate-spin" />}
            Verify &amp; Continue
          </button>

          <div className="flex items-center justify-between pt-1 text-xs">
            <button
              type="button"
              disabled={isLoading}
              className="font-medium hover:underline disabled:opacity-50"
              style={{ color: '#ff6633' }}
              onClick={handleResendOtp}
            >
              Resend OTP
            </button>
            <button
              type="button"
              className="font-medium hover:underline"
              style={{ color: '#666' }}
              onClick={() => {
                setStep('details');
                setOtp('');
                setError(null);
              }}
            >
              Change details
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
