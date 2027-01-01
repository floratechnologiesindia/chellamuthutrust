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
  submitLabel,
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

  const resolvedSubmitLabel =
    submitLabel ||
    (channel === 'whatsapp'
      ? 'Send OTP to WhatsApp'
      : channel === 'email'
        ? 'Send OTP to Email'
        : 'Send OTP to WhatsApp & Email');

  const subtitleText =
    channel === 'whatsapp'
      ? phoneOnly
        ? 'Enter your WhatsApp number. We’ll send a one-time code to verify you.'
        : 'Enter your name and WhatsApp number. We’ll send a one-time code to verify you.'
      : channel === 'email'
        ? phoneOnly
          ? 'Enter your email address. We’ll send a one-time code to verify you.'
          : 'Enter your name and email address. We’ll send a one-time code to verify you.'
        : phoneOnly
          ? 'Enter your WhatsApp number and email. We’ll send the same one-time code to both.'
          : 'Enter your name, WhatsApp number, and email. We’ll send the same one-time code to both.';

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
    <div className={cn('space-y-5', className)}>
      <div>
        <h3 className="donor-section-title text-xl mb-1">Continue as Donor</h3>
        <p className="text-sm" style={{ color: '#666' }}>
          {subtitleText}
        </p>
      </div>

      {step === 'details' ? (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-xs uppercase tracking-wider font-medium" style={{ color: '#666' }}>
              Receive OTP via
            </Label>
            <div
              className="grid grid-cols-3 gap-1.5 p-1 rounded-lg border"
              style={{ borderColor: '#e5e7eb', backgroundColor: '#f9fafb' }}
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
                      'flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-md text-xs sm:text-sm font-medium transition-colors',
                      active
                        ? 'bg-white shadow-sm'
                        : 'hover:bg-white/60',
                    )}
                    style={{
                      color: active ? '#ff6633' : '#555',
                      border: active ? '1px solid rgba(255, 102, 51, 0.35)' : '1px solid transparent',
                    }}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <form onSubmit={handleSendOtp} className="space-y-4">
            {!phoneOnly && (
              <div className="space-y-2">
                <Label htmlFor="donor-name" className="text-sm font-medium" style={{ color: '#333' }}>
                  Full Name
                </Label>
                <Input
                  id="donor-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your name"
                  required
                  className="donor-input h-11"
                />
              </div>
            )}

            {needsWhatsApp && (
              <div className="space-y-2">
                <Label htmlFor="donor-phone" className="text-sm font-medium" style={{ color: '#333' }}>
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
                  placeholder="10-digit WhatsApp number"
                  required
                  className="donor-input h-11"
                />
              </div>
            )}

            {needsEmail && (
              <div className="space-y-2">
                <Label htmlFor="donor-email" className="text-sm font-medium" style={{ color: '#333' }}>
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
                  className="donor-input h-11"
                />
              </div>
            )}

            {error && <p className="text-sm text-destructive">{error}</p>}

            <button
              type="submit"
              disabled={isLoading || !isDetailsValid}
              className="donor-btn donor-btn-primary w-full py-3.5 disabled:opacity-60 flex items-center justify-center gap-2"
            >
              {isLoading && <Loader2 className="h-4 w-4 animate-spin" />}
              {resolvedSubmitLabel}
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
          <p className="text-sm" style={{ color: '#666' }}>
            {deliveryMessage ? (
              <>
                {deliveryMessage}: <strong style={{ color: '#333' }}>{destinationSummary}</strong>
              </>
            ) : (
              <>
                Enter the 6-digit code sent to <strong style={{ color: '#333' }}>{destinationSummary}</strong>
              </>
            )}
          </p>

          <div className="flex justify-center">
            <InputOTP maxLength={6} value={otp} onChange={setOtp}>
              <InputOTPGroup>
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <InputOTPSlot
                    key={i}
                    index={i}
                    className="donor-input donor-otp-slot h-12 w-11 text-lg font-medium"
                  />
                ))}
              </InputOTPGroup>
            </InputOTP>
          </div>

          {isDevOtpVisible() && devOtp && (
            <div className="donor-card p-4 text-center border-dashed" style={{ borderColor: '#ffca0f' }}>
              <p className="text-xs uppercase tracking-wider mb-1" style={{ color: '#ff6633' }}>
                Development OTP
              </p>
              <p className="text-2xl font-semibold tracking-[0.3em]" style={{ fontFamily: 'Rubik, sans-serif', color: '#333' }}>
                {devOtp}
              </p>
            </div>
          )}

          {error && <p className="text-sm text-destructive text-center">{error}</p>}

          <button
            type="submit"
            disabled={isLoading || otp.length < 6}
            className="donor-btn donor-btn-primary w-full py-3.5 disabled:opacity-60 flex items-center justify-center gap-2"
          >
            {isLoading && <Loader2 className="h-4 w-4 animate-spin" />}
            Verify &amp; Continue
          </button>

          <div className="flex gap-2">
            <button
              type="button"
              disabled={isLoading}
              className="donor-btn donor-btn-outline flex-1 py-2.5 text-sm"
              onClick={handleResendOtp}
            >
              Resend OTP
            </button>
            <button
              type="button"
              className="donor-btn donor-btn-outline flex-1 py-2.5 text-sm"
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
