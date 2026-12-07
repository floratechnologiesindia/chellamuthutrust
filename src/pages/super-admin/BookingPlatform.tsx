import { useState, useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { MainLayout } from '@/components/layout/MainLayout';
import { SuperAdminNav } from '@/components/layout/SuperAdminNav';
import DonorFinder from '@/components/booking/DonorFinder';
import DonorProfilePanel from '@/components/booking/DonorProfilePanel';
import EventCreator from '@/components/booking/EventCreator';
import { useAuth } from '@/contexts/AuthContext';
import { useActiveProject } from '@/hooks/useActiveProject';
import { useDonors } from '@/hooks/useDonors';
import type { DonorWithStats } from '@/hooks/useDonors';
import { cn } from '@/lib/utils';
import { Search, User, HandHelping, CheckCircle } from 'lucide-react';

type BookingStep = 'find-donor' | 'donor-profile' | 'book-donation';

const steps = [
  { key: 'find-donor', label: 'Find Donor', icon: Search },
  { key: 'donor-profile', label: 'Donor Profile', icon: User },
  { key: 'book-donation', label: 'Book a Donation', icon: HandHelping },
];

export const BookingPlatform = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const donorIdFromUrl = searchParams.get('donorId');
  const { data: donors } = useDonors();
  const { user } = useAuth();
  const isSuperAdmin = user?.role === 'super_admin';
  const isAdmin = user?.role === 'admin';
  const isWarden = user?.role === 'warden';
  const { assignedProjectIds, home: activeHome } = useActiveProject();

  const homeIds = useMemo(() => {
    if (!isWarden) return undefined;
    if (assignedProjectIds.length) return assignedProjectIds;
    return activeHome?.id ? [activeHome.id] : [];
  }, [isWarden, assignedProjectIds, activeHome?.id]);

  const lockTrustId = isWarden
    ? activeHome?.trust_id || undefined
    : isAdmin && !isSuperAdmin
      ? user?.trust_id || undefined
      : undefined;

  const [currentStep, setCurrentStep] = useState<BookingStep>(
    donorIdFromUrl ? 'donor-profile' : 'find-donor',
  );
  const [selectedDonor, setSelectedDonor] = useState<DonorWithStats | null>(null);

  useEffect(() => {
    if (donorIdFromUrl && donors && !selectedDonor) {
      const found = donors.find((d) => d.id === donorIdFromUrl);
      if (found) {
        setSelectedDonor(found);
        setCurrentStep('donor-profile');
        searchParams.delete('donorId');
        setSearchParams(searchParams, { replace: true });
      }
    }
  }, [donorIdFromUrl, donors, selectedDonor, searchParams, setSearchParams]);

  const handleSelectDonor = (donor: DonorWithStats) => {
    setSelectedDonor(donor);
    setCurrentStep('donor-profile');
  };

  const handleCreateNewDonor = () => {
    navigate('/super-admin/donors/new');
  };

  const handleProceedToBooking = () => {
    setCurrentStep('book-donation');
  };

  const handleBookingComplete = () => {
    setCurrentStep('find-donor');
    setSelectedDonor(null);
  };

  const getCurrentStepIndex = () => steps.findIndex((s) => s.key === currentStep);

  return (
    <MainLayout>
      <div className="container mx-auto py-6 space-y-6">
        {isSuperAdmin && <SuperAdminNav />}

        <div>
          <h1 className="text-3xl font-bold">Booking Platform</h1>
          <p className="text-muted-foreground">
            {isWarden
              ? 'Book sponsorships and donations for your assigned projects'
              : 'Book sponsorships and donations on behalf of donors'}
          </p>
        </div>

        <div className="flex items-center justify-center gap-2 py-4">
          {steps.map((step, index) => {
            const Icon = step.icon;
            const isActive = step.key === currentStep;
            const isCompleted = index < getCurrentStepIndex();
            return (
              <div key={step.key} className="flex items-center">
                <div
                  className={cn(
                    'flex items-center gap-2 px-4 py-2 rounded-full transition-all',
                    isActive && 'bg-primary text-primary-foreground',
                    isCompleted && 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200',
                    !isActive && !isCompleted && 'bg-muted text-muted-foreground',
                  )}
                >
                  {isCompleted ? <CheckCircle className="h-4 w-4" /> : <Icon className="h-4 w-4" />}
                  <span className="text-sm font-medium hidden sm:inline">{step.label}</span>
                </div>
                {index < steps.length - 1 && (
                  <div
                    className={cn(
                      'w-8 h-0.5 mx-1',
                      index < getCurrentStepIndex() ? 'bg-green-500' : 'bg-muted',
                    )}
                  />
                )}
              </div>
            );
          })}
        </div>

        <div className="min-h-[500px]">
          {currentStep === 'find-donor' && (
            <DonorFinder
              onSelectDonor={handleSelectDonor}
              onCreateNew={isWarden ? undefined : handleCreateNewDonor}
            />
          )}

          {currentStep === 'donor-profile' && selectedDonor && (
            <DonorProfilePanel
              donor={selectedDonor}
              onProceed={handleProceedToBooking}
              onBack={() => setCurrentStep('find-donor')}
            />
          )}

          {currentStep === 'book-donation' && selectedDonor && (
            <EventCreator
              donor={selectedDonor}
              onBack={() => setCurrentStep('donor-profile')}
              onBookingComplete={handleBookingComplete}
              homeIds={homeIds}
              lockTrustId={lockTrustId}
            />
          )}
        </div>
      </div>
    </MainLayout>
  );
};

export default BookingPlatform;
