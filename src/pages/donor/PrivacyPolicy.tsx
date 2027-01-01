import { DonorLayout } from '@/components/layout/donor/DonorLayout';

const PrivacyPolicy = () => {
  return (
    <DonorLayout>
      <section className="donor-section py-10 md:py-14">
        <div className="donor-container max-w-3xl space-y-6">
          <div>
            <h1 className="donor-section-title text-2xl md:text-3xl mb-2">Privacy Policy</h1>
            <p className="text-sm" style={{ color: '#666' }}>
              M.S. Chellamuthu Trust and Research Foundation — Donor Portal
            </p>
          </div>

          <div className="donor-card p-6 md:p-8 space-y-5 text-sm leading-relaxed" style={{ color: '#333' }}>
            <section className="space-y-2">
              <h2 className="text-base font-semibold">1. Information We Collect</h2>
              <p>
                When you sign in to the M.S. Chellamuthu Trust Donor Portal (using WhatsApp OTP, Email OTP, or your
                Google Account) or make a donation, we collect only the information needed to manage your donor account,
                issue statutory donation receipts (including 80G tax certificates where applicable), and send
                sponsorship updates: your name, email address, phone number, address, PAN/Aadhaar (when provided for
                receipts), and donation details.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-semibold">2. How We Use Google Account Information</h2>
              <p>
                If you choose to sign in with Google, we request only your basic profile information (name, verified
                email address, and profile picture) to authenticate your donor account and send donation receipts. We do
                not access your Gmail messages, contacts, Drive files, or any other Google Workspace data.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-semibold">3. Payments &amp; Communications</h2>
              <p>
                Online donations are processed securely through Razorpay. We do not store your credit/debit card or
                banking credentials on our servers. One-time login codes, receipts, acknowledgements, and event photos
                are delivered via WhatsApp and/or Email according to your preferences.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-semibold">4. Data Sharing &amp; Security</h2>
              <p>
                We never sell or rent donor information to third parties. Donor records are used strictly for trust
                operations, donor communication, and statutory regulatory compliance in India.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-semibold">5. Contact Us</h2>
              <p>
                For any questions, corrections, or data deletion requests, please contact M.S. Chellamuthu Trust and
                Research Foundation at{' '}
                <a href="mailto:publicrelations@msctrust.org" className="underline" style={{ color: '#ff6633' }}>
                  publicrelations@msctrust.org
                </a>{' '}
                or write to 643, K.K. Nagar, Madurai – 625020, Tamil Nadu, India.
              </p>
            </section>
          </div>
        </div>
      </section>
    </DonorLayout>
  );
};

export default PrivacyPolicy;
