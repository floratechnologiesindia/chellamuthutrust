import { useState } from 'react';
import { apiFetch } from '@/integrations/supabase/client';
import { useAuth, type DonorOtpChannel } from '@/contexts/AuthContext';

export type { DonorOtpChannel };

export interface RequestDonorOtpParams {
  channel: DonorOtpChannel;
  phone?: string;
  email?: string;
  name?: string;
}

export interface VerifyDonorOtpParams {
  channel: DonorOtpChannel;
  phone?: string;
  email?: string;
  otp: string;
}

export function useDonorOtp() {
  const { verifyDonorOtp } = useAuth();
  const [isLoading, setIsLoading] = useState(false);
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [deliveryMessage, setDeliveryMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const requestOtp = async (params: RequestDonorOtpParams) => {
    setIsLoading(true);
    setError(null);
    setDevOtp(null);
    setDeliveryMessage(null);
    try {
      const res = await apiFetch('/api/auth/otp/request', {
        method: 'POST',
        body: JSON.stringify({
          channel: params.channel,
          name: params.name?.trim() || undefined,
          phone: params.phone?.trim() || undefined,
          email: params.email?.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to send OTP');
      if (data.devOtp) setDevOtp(data.devOtp);
      if (data.message) setDeliveryMessage(data.message);
      return data as {
        success: boolean;
        channel: DonorOtpChannel;
        delivered_channels?: Array<'whatsapp' | 'email'>;
        message?: string;
        devOtp?: string;
      };
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Failed to send OTP';
      setError(message);
      throw e;
    } finally {
      setIsLoading(false);
    }
  };

  const verifyOtp = async (params: VerifyDonorOtpParams) => {
    setIsLoading(true);
    setError(null);
    try {
      const result = await verifyDonorOtp({
        channel: params.channel,
        phone: params.phone?.trim() || undefined,
        email: params.email?.trim() || undefined,
        otp: params.otp.trim(),
      });
      if (!result.success) throw new Error(result.error || 'Invalid OTP');
      return result;
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Verification failed';
      setError(message);
      throw e;
    } finally {
      setIsLoading(false);
    }
  };

  return { requestOtp, verifyOtp, isLoading, devOtp, deliveryMessage, error, setError };
}
