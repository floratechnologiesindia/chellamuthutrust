import { MainLayout } from '@/components/layout/MainLayout';
import { Utensils } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useActiveProject } from '@/hooks/useActiveProject';
import { FoodDistributionTableView } from '@/components/food-calendar/FoodDistributionTableView';
import { SuperAdminNav } from '@/components/layout/SuperAdminNav';

/**
 * Staff food sponsorship page — same multi-project booking table used in
 * Booking → Food & Nutrition (not the donor-style calendar + "Create Food Requirement" drawer).
 */
export default function FoodCalendar() {
  const { user } = useAuth();
  const isSuperAdmin = user?.role === 'super_admin';
  const isAdmin = user?.role === 'admin';
  const isWarden = user?.role === 'warden';
  const { assignedProjectIds, home: activeHome } = useActiveProject();

  const homeIds = isWarden
    ? assignedProjectIds.length
      ? assignedProjectIds
      : activeHome?.id
        ? [activeHome.id]
        : undefined
    : undefined;

  const lockTrustId = isAdmin && !isSuperAdmin ? user?.trust_id || undefined : undefined;

  return (
    <MainLayout>
      <div className="container py-8 space-y-6">
        {isSuperAdmin && <SuperAdminNav />}

        <div className="flex items-center gap-3">
          <div className="p-2 bg-primary/10 rounded-lg">
            <Utensils className="h-6 w-6 text-primary" />
          </div>
          <div>
            <h1 className="text-2xl md:text-3xl font-display font-bold">Food Sponsorships</h1>
            <p className="text-muted-foreground text-sm">
              Book meal slots for donors across projects — same view as Booking → Food &amp; Nutrition
            </p>
          </div>
        </div>

        <FoodDistributionTableView
          homeIds={homeIds}
          lockTrustId={lockTrustId}
          selectModeDefault
        />
      </div>
    </MainLayout>
  );
}
