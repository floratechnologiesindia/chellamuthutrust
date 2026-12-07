import { apiFetch } from '@/integrations/supabase/client';
import { sendBookingPaymentEmail } from '@/lib/sendBookingEmail';
import { DONOR_PORTAL_URL } from '@/lib/portal';

export function buildFoodPaymentLink(donationId: string): string {
  const base = (DONOR_PORTAL_URL || 'https://donor.msctrust.org').replace(/\/+$/, '');
  return `${base}/pay?donationId=${donationId}`;
}

export async function sendBookingPaymentNotifications(params: {
  donorEmail?: string | null;
  donorPhone?: string | null;
  donorName: string;
  donationId: string;
  amount: number;
  homeName: string;
  eventDescription?: string;
  date: string;
  /** Concise booking purpose (one line); sent as a WhatsApp template parameter when enabled. */
  purpose?: string;
  /** Prefer AskEva approved template when available */
  useAskEvaTemplate?: boolean;
}): Promise<{ emailSent: boolean; whatsappSent: boolean }> {
  const paymentLink = buildFoodPaymentLink(params.donationId);
  let emailSent = false;
  let whatsappSent = false;

  const message = `Dear ${params.donorName},

Thank you for registering your food sponsorship with M.S. Chellamuthu Trust.

Home(s): ${params.homeName}
${params.eventDescription ? `${params.eventDescription}\n` : ''}Date(s): ${params.date}
Amount: ₹${params.amount.toLocaleString('en-IN')}/-

Please complete your payment using this link:
${paymentLink}

Thank you for your generous support!`;

  if (params.donorEmail) {
    try {
      await sendBookingPaymentEmail({
        donorEmail: params.donorEmail,
        donorName: params.donorName,
        donationId: params.donationId,
        amount: params.amount,
        homeName: params.homeName,
        eventDescription: params.eventDescription,
        date: params.date,
      });
      emailSent = true;
    } catch (error) {
      console.error('Failed to send booking payment email:', error);
    }
  }

  if (params.donorPhone) {
    try {
      const res = await apiFetch('/api/send-food-payment-link-whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: params.donorPhone,
          donorName: params.donorName,
          homeName: params.homeName,
          date: params.date,
          amount: params.amount,
          paymentLink,
          purpose: params.purpose,
          fallbackMessage: message,
          useAskEvaTemplate: params.useAskEvaTemplate !== false,
        }),
      });
      whatsappSent = res.ok;
      if (!res.ok) {
        console.error('Food payment WhatsApp failed', await res.text().catch(() => ''));
      }
    } catch (error) {
      console.error('Failed to send booking payment WhatsApp:', error);
    }
  }

  return { emailSent, whatsappSent };
}
