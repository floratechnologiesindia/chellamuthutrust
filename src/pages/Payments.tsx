import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { format } from 'date-fns';
import { CreditCard, Copy, ExternalLink, Search } from 'lucide-react';
import { MainLayout } from '@/components/layout/MainLayout';
import { SuperAdminNav } from '@/components/layout/SuperAdminNav';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useAuth } from '@/contexts/AuthContext';
import { useFoodPaymentSlots } from '@/hooks/useFoodSlots';
import { useHomes } from '@/hooks/useHomes';
import { FOOD_TIME_SLOT_LABELS } from '@/lib/foodSlotConstants';
import { normalizePaymentStatus } from '@/lib/foodSlotUtils';
import { computeBalanceDue, isPendingPaymentStatus } from '@/lib/foodPaymentUtils';
import { buildFoodPaymentLink } from '@/lib/sendBookingPaymentNotifications';
import { toast } from 'sonner';

type StatusFilter = 'pending' | 'FULLY_PENDING' | 'PARTIALLY_PAID' | 'FULLY_PAID' | 'all';

export default function Payments() {
  const { user } = useAuth();
  const { data: slots = [], isLoading } = useFoodPaymentSlots();
  const { data: homes = [] } = useHomes();
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('pending');
  const [homeFilter, setHomeFilter] = useState('all');
  const [modeFilter, setModeFilter] = useState('all');
  const [search, setSearch] = useState('');

  const homeName = (id: string) => homes.find((h) => h.id === id)?.name || id;

  const booked = useMemo(
    () =>
      slots.filter(
        (s) =>
          (s.status === 'BOOKED' || s.status === 'PAID') &&
          s.donor_id &&
          (s.amount || 0) > 0,
      ),
    [slots],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return booked
      .filter((s) => {
        const pay = normalizePaymentStatus(s.payment_status, s.status) || s.payment_status;
        if (statusFilter === 'pending') {
          if (!isPendingPaymentStatus(pay)) return false;
        } else if (statusFilter !== 'all') {
          if (String(pay).toUpperCase() !== statusFilter) return false;
        }
        if (homeFilter !== 'all' && s.home_id !== homeFilter) return false;
        if (modeFilter !== 'all') {
          const mode = String(s.payment_mode || '').toUpperCase();
          if (!mode.includes(modeFilter.toUpperCase())) return false;
        }
        if (q) {
          const hay = `${s.donor_name || ''} ${homeName(s.home_id)} ${s.payment_reference || ''} ${s.donation_id || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }, [booked, statusFilter, homeFilter, modeFilter, search, homes]);

  const statusBadge = (raw: string | null | undefined) => {
    const pay = normalizePaymentStatus(raw) || raw || '—';
    if (pay === 'FULLY_PAID') {
      return <Badge className="bg-green-500/20 text-green-700 border-green-500/30">Fully paid</Badge>;
    }
    if (pay === 'PARTIALLY_PAID') {
      return <Badge className="bg-amber-500/20 text-amber-700 border-amber-500/30">Partially paid</Badge>;
    }
    return <Badge variant="secondary">Pending</Badge>;
  };

  return (
    <MainLayout>
      <div className="container py-8 px-4 space-y-6">
        {user?.role === 'super_admin' && <SuperAdminNav />}

        <div>
          <h1 className="text-3xl font-display font-bold flex items-center gap-3">
            <CreditCard className="h-8 w-8" />
            Payments
          </h1>
          <p className="text-muted-foreground mt-1">
            Food sponsorship payments. Default view shows pending and partially paid balances.
          </p>
        </div>

        <Card>
          <CardContent className="pt-6 flex flex-col md:flex-row gap-3 flex-wrap">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                className="pl-9"
                placeholder="Search donor, home, reference…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as StatusFilter)}>
              <SelectTrigger className="w-[200px]">
                <SelectValue placeholder="Payment status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="pending">Pending (incl. partial)</SelectItem>
                <SelectItem value="FULLY_PENDING">Fully pending</SelectItem>
                <SelectItem value="PARTIALLY_PAID">Partially paid</SelectItem>
                <SelectItem value="FULLY_PAID">Fully paid</SelectItem>
                <SelectItem value="all">All statuses</SelectItem>
              </SelectContent>
            </Select>
            <Select value={homeFilter} onValueChange={setHomeFilter}>
              <SelectTrigger className="w-[200px]">
                <SelectValue placeholder="Project" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All projects</SelectItem>
                {homes.map((h) => (
                  <SelectItem key={h.id} value={h.id}>
                    {h.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={modeFilter} onValueChange={setModeFilter}>
              <SelectTrigger className="w-[160px]">
                <SelectValue placeholder="Mode" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All modes</SelectItem>
                <SelectItem value="ONLINE">Online / Pay Later</SelectItem>
                <SelectItem value="NEFT">NEFT</SelectItem>
                <SelectItem value="Cash">Cash</SelectItem>
                <SelectItem value="Cheque">Cheque</SelectItem>
              </SelectContent>
            </Select>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {isLoading ? 'Loading…' : `${filtered.length} payment(s)`}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Project</TableHead>
                  <TableHead>Meal</TableHead>
                  <TableHead>Donor</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead className="text-right">Paid</TableHead>
                  <TableHead className="text-right">Balance</TableHead>
                  <TableHead>Mode</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Reference</TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  [...Array(5)].map((_, i) => (
                    <TableRow key={i}>
                      <TableCell colSpan={11}>
                        <Skeleton className="h-8 w-full" />
                      </TableCell>
                    </TableRow>
                  ))
                ) : filtered.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={11} className="text-center py-10 text-muted-foreground">
                      No payments match these filters
                    </TableCell>
                  </TableRow>
                ) : (
                  filtered.map((slot) => {
                    const total = slot.amount || 0;
                    const paid = slot.amount_paid || 0;
                    const balance = computeBalanceDue(total, paid);
                    const pay = normalizePaymentStatus(slot.payment_status, slot.status);
                    return (
                      <TableRow key={slot.id}>
                        <TableCell className="whitespace-nowrap">
                          {format(new Date(`${slot.date}T12:00:00`), 'dd MMM yyyy')}
                        </TableCell>
                        <TableCell>{homeName(slot.home_id)}</TableCell>
                        <TableCell>
                          {FOOD_TIME_SLOT_LABELS[slot.time_slot] || slot.time_slot}
                          {slot.meal_type ? ` · ${slot.meal_type}` : ''}
                        </TableCell>
                        <TableCell>{slot.donor_name || '—'}</TableCell>
                        <TableCell className="text-right">₹{total.toLocaleString('en-IN')}</TableCell>
                        <TableCell className="text-right">₹{paid.toLocaleString('en-IN')}</TableCell>
                        <TableCell className="text-right font-medium">
                          {balance > 0 ? `₹${balance.toLocaleString('en-IN')}` : '—'}
                        </TableCell>
                        <TableCell>{slot.payment_mode || '—'}</TableCell>
                        <TableCell>{statusBadge(pay)}</TableCell>
                        <TableCell className="max-w-[120px] truncate text-xs">
                          {slot.payment_reference || '—'}
                        </TableCell>
                        <TableCell>
                          <div className="flex gap-1 justify-end">
                            {slot.donation_id && pay !== 'FULLY_PAID' && (
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                title="Copy payment link"
                                onClick={async () => {
                                  await navigator.clipboard.writeText(
                                    buildFoodPaymentLink(slot.donation_id!),
                                  );
                                  toast.success('Payment link copied');
                                }}
                              >
                                <Copy className="h-4 w-4" />
                              </Button>
                            )}
                            <Button type="button" size="icon" variant="ghost" asChild title="Open calendar">
                              <Link to="/food-calendar">
                                <ExternalLink className="h-4 w-4" />
                              </Link>
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </MainLayout>
  );
}
