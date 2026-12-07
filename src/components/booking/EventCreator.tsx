import { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ArrowLeft, Tag, Utensils, List, PiggyBank, Gift, type LucideIcon } from 'lucide-react';
import { type DonorWithStats } from '@/hooks/useDonors';
import { cn } from '@/lib/utils';
import { FoodDistributionTableView } from '@/components/food-calendar/FoodDistributionTableView';
import { ImpactProgramsList } from '@/components/booking/ImpactProgramsList';
import { CorpusFundBookingList } from '@/components/booking/CorpusFundBookingList';
import { KindDonationBookingList } from '@/components/booking/KindDonationBookingList';

type BookingOptionKey = 'food' | 'need' | 'corpus_fund' | 'kind_donation';

const BOOKING_OPTIONS: {
  key: BookingOptionKey;
  label: string;
  description: string;
  icon: LucideIcon;
}[] = [
  {
    key: 'food',
    label: 'Food & Nutrition',
    description: 'Book meal sponsorship slots',
    icon: Utensils,
  },
  {
    key: 'need',
    label: 'Requirements',
    description: 'Sponsor open campaign requirements',
    icon: List,
  },
  {
    key: 'corpus_fund',
    label: 'Corpus Fund',
    description: 'Record a corpus contribution',
    icon: PiggyBank,
  },
  {
    key: 'kind_donation',
    label: 'Kind Donation',
    description: 'Pledge an in-kind donation',
    icon: Gift,
  },
];

interface EventCreatorProps {
  donor: DonorWithStats;
  onBack: () => void;
  /** Called after a successful booking — returns to Find Donor. */
  onBookingComplete: () => void;
  /** Limit projects (e.g. social worker assigned projects). */
  homeIds?: string[];
  /** Lock food/corpus booking to this trust. */
  lockTrustId?: string;
}

export const EventCreator = ({
  donor,
  onBack,
  onBookingComplete,
  homeIds,
  lockTrustId,
}: EventCreatorProps) => {
  const [selectedOption, setSelectedOption] = useState<BookingOptionKey | ''>('');

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <Button variant="ghost" onClick={onBack} className="gap-2">
          <ArrowLeft className="h-4 w-4" />
          Back to Donor Profile
        </Button>
        <div className="text-sm text-muted-foreground">
          Booking for: <span className="font-semibold text-foreground">{donor.name}</span>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Tag className="h-5 w-5" />
            Select booking type
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {BOOKING_OPTIONS.map((option) => {
              const Icon = option.icon;
              const isSelected = selectedOption === option.key;
              return (
                <button
                  key={option.key}
                  type="button"
                  onClick={() => setSelectedOption(option.key)}
                  className={cn(
                    'flex flex-col items-center gap-2 p-4 rounded-lg border-2 transition-all text-center',
                    isSelected
                      ? 'border-primary bg-primary/10 text-primary'
                      : 'border-border hover:border-primary/50 hover:bg-muted/50',
                  )}
                >
                  <Icon className="h-6 w-6" />
                  <span className="text-sm font-medium">{option.label}</span>
                  <span className="text-xs text-muted-foreground leading-snug">{option.description}</span>
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {!selectedOption ? (
        <div className="text-center py-12 text-muted-foreground">
          <Tag className="h-12 w-12 mx-auto mb-4 opacity-50" />
          <p className="text-lg font-medium">Select a booking type above</p>
          <p className="text-sm">Choose Food, Requirements, Corpus Fund, or Kind Donation</p>
        </div>
      ) : selectedOption === 'food' ? (
        <div className="space-y-4">
          <div className="text-sm text-muted-foreground bg-muted/50 p-3 rounded-lg">
            Click on any slot to book for <span className="font-semibold text-foreground">{donor.name}</span>
          </div>
          <FoodDistributionTableView
            preSelectedDonor={donor}
            onBookingComplete={onBookingComplete}
            homeIds={homeIds}
            lockTrustId={lockTrustId}
            singleClickBooking={Boolean(homeIds?.length)}
          />
        </div>
      ) : selectedOption === 'need' ? (
        <div className="space-y-4">
          <div className="text-sm text-muted-foreground bg-muted/50 p-3 rounded-lg">
            Select a requirement to book for <span className="font-semibold text-foreground">{donor.name}</span>
          </div>
          <ImpactProgramsList
            donor={donor}
            categoryId=""
            categoryLabel="Requirements"
            onBookingComplete={onBookingComplete}
            homeIds={homeIds}
          />
        </div>
      ) : selectedOption === 'corpus_fund' ? (
        <div className="space-y-4">
          <div className="text-sm text-muted-foreground bg-muted/50 p-3 rounded-lg">
            Record corpus fund contribution for <span className="font-semibold text-foreground">{donor.name}</span>
          </div>
          <CorpusFundBookingList
            donor={donor}
            onBookingComplete={onBookingComplete}
            lockTrustId={lockTrustId}
          />
        </div>
      ) : (
        <div className="space-y-4">
          <div className="text-sm text-muted-foreground bg-muted/50 p-3 rounded-lg">
            Select an in-kind requirement to pledge for{' '}
            <span className="font-semibold text-foreground">{donor.name}</span>
          </div>
          <KindDonationBookingList
            donor={donor}
            onBookingComplete={onBookingComplete}
            homeIds={homeIds}
          />
        </div>
      )}
    </div>
  );
};

export default EventCreator;
