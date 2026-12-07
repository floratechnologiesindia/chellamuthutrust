import { useState, useEffect, useMemo, forwardRef, type CSSProperties, type HTMLAttributes } from 'react';
import { MainLayout } from '@/components/layout/MainLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  ListChecks,
  Plus,
  Search,
  Calendar as CalendarIcon,
  MoreHorizontal,
  Edit,
  XCircle,
  CheckCircle2,
  Eye,
  LayoutDashboard,
  Home,
  LayoutGrid,
  FileText,
  Image,
  ExternalLink,
  User,
  Mail,
  IndianRupee,
  Package,
  ShieldCheck,
  ShieldX,
  GripVertical,
} from 'lucide-react';
import { NeedsCalendar } from '@/components/needs/NeedsCalendar';
import { format } from 'date-fns';
import { Link, useNavigate } from 'react-router-dom';
import { buildDonorVisibilityUpdate, isNeedVisibleToDonors } from '@/lib/needApprovalUtils';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';
import { useNeeds, useReorderNeeds, useUpdateNeed, type NeedWithRelations } from '@/hooks/useNeeds';
import { useHomes } from '@/hooks/useHomes';
import { useCategories } from '@/hooks/useCategories';
import { SuperAdminNav } from '@/components/layout/SuperAdminNav';
import { getCategoryIcon } from '@/lib/categoryIcons';
import { useActiveProject } from '@/hooks/useActiveProject';

type NeedRowData = NeedWithRelations;

const formatCurrency = (amount: number | null | undefined) => {
  if (!amount) return '-';
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(amount);
};

const getAttachmentCount = (need: NeedRowData) => {
  const photos = (need.photo_urls || []).length;
  const quotations = (need.quotation_urls || []).length;
  return { photos, quotations, total: photos + quotations };
};

const getStatusBadge = (status: string | null | undefined) => {
  switch (status) {
    case 'OPEN':
      return <Badge className="bg-green-500/20 text-green-600 border-green-500/30">Open</Badge>;
    case 'PARTIAL':
      return <Badge className="bg-amber-500/20 text-amber-600 border-amber-500/30">Partial</Badge>;
    case 'FULLY_SPONSORED':
      return <Badge className="bg-primary/20 text-primary border-primary/30">Fully Sponsored</Badge>;
    case 'COMPLETED':
      return <Badge className="bg-muted text-muted-foreground">Completed</Badge>;
    case 'CANCELLED':
      return <Badge variant="destructive">Cancelled</Badge>;
    default:
      return <Badge variant="outline">{status || 'Unknown'}</Badge>;
  }
};

const getDonorVisibilityBadge = (
  approvalStatus: string | null | undefined,
  needStatus?: string | null,
) => {
  if (isNeedVisibleToDonors(approvalStatus, needStatus)) {
    return <Badge className="bg-green-500/20 text-green-600 border-green-500/30">Shown to donors</Badge>;
  }
  return <Badge className="bg-muted text-muted-foreground border-border">Hidden from donors</Badge>;
};

interface NeedRowActions {
  canManageVisibility: boolean;
  onView: (id: string) => void;
  onPublicView: (id: string) => void;
  onEdit: (id: string) => void;
  onShowToDonors: (id: string) => void;
  onHideFromDonors: (id: string) => void;
  onMarkComplete: (id: string) => void;
  onCancel: (id: string) => void;
}

interface NeedRowProps extends HTMLAttributes<HTMLTableRowElement> {
  need: NeedRowData;
  showDragHandle?: boolean;
  dragHandleProps?: HTMLAttributes<HTMLButtonElement>;
  actions: NeedRowActions;
}

const NeedRow = forwardRef<HTMLTableRowElement, NeedRowProps>(
  ({ need, showDragHandle = false, dragHandleProps, actions, style, className, ...rest }, ref) => {
    const attachments = getAttachmentCount(need);
    const visibleToDonors = isNeedVisibleToDonors(need.approval_status, need.status);

    return (
      <TableRow ref={ref} style={style} className={`group ${className || ''}`} {...rest}>
        {showDragHandle && (
          <TableCell className="w-10 px-2">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 cursor-grab active:cursor-grabbing text-muted-foreground hover:text-foreground"
              aria-label="Drag to reorder"
              {...dragHandleProps}
            >
              <GripVertical className="h-4 w-4" />
            </Button>
          </TableCell>
        )}
        <TableCell className="font-medium whitespace-nowrap">
          {format(new Date(need.date), 'MMM dd, yyyy')}
        </TableCell>
        <TableCell className="whitespace-nowrap">
          {need.homes?.name || 'Unknown'}
        </TableCell>
        <TableCell className="whitespace-nowrap">
          {need.staff_name ? (
            <div className="flex items-center gap-1">
              <User className="h-3 w-3 text-muted-foreground" />
              <span>{need.staff_name}</span>
            </div>
          ) : (
            <span className="text-muted-foreground">-</span>
          )}
        </TableCell>
        <TableCell>
          <div className="max-w-[200px]">
            <div className="font-medium truncate">
              {need.product_name || need.categories?.label || 'N/A'}
            </div>
            {need.product_specification && (
              <div className="text-xs text-muted-foreground truncate">
                {need.product_specification}
              </div>
            )}
            {need.product_link && (
              <a
                href={need.product_link}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-primary hover:underline inline-flex items-center gap-1"
              >
                <ExternalLink className="h-3 w-3" />
                Link
              </a>
            )}
          </div>
        </TableCell>
        <TableCell className="whitespace-nowrap">
          {need.quantity} {need.unit}
        </TableCell>
        <TableCell className="whitespace-nowrap">
          {need.estimated_unit_price ? (
            <div className="flex items-center gap-1">
              <IndianRupee className="h-3 w-3 text-muted-foreground" />
              <span>{formatCurrency(need.estimated_unit_price)}</span>
            </div>
          ) : (
            <span className="text-muted-foreground">-</span>
          )}
        </TableCell>
        <TableCell>
          {attachments.total > 0 ? (
            <div className="flex items-center gap-2">
              {attachments.quotations > 0 && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <div className="flex items-center gap-1 text-xs text-muted-foreground">
                      <FileText className="h-3 w-3" />
                      {attachments.quotations}
                    </div>
                  </TooltipTrigger>
                  <TooltipContent>
                    {attachments.quotations} quotation(s)
                  </TooltipContent>
                </Tooltip>
              )}
              {attachments.photos > 0 && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <div className="flex items-center gap-1 text-xs text-muted-foreground">
                      <Image className="h-3 w-3" />
                      {attachments.photos}
                    </div>
                  </TooltipTrigger>
                  <TooltipContent>
                    {attachments.photos} photo(s)
                  </TooltipContent>
                </Tooltip>
              )}
            </div>
          ) : (
            <span className="text-muted-foreground">-</span>
          )}
        </TableCell>
        <TableCell>
          {need.submitter_email ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <a
                  href={`mailto:${need.submitter_email}`}
                  className="flex items-center gap-1 text-xs text-primary hover:underline"
                >
                  <Mail className="h-3 w-3" />
                  <span className="max-w-[100px] truncate">{need.submitter_email}</span>
                </a>
              </TooltipTrigger>
              <TooltipContent>{need.submitter_email}</TooltipContent>
            </Tooltip>
          ) : (
            <span className="text-muted-foreground">-</span>
          )}
        </TableCell>
        <TableCell>{getDonorVisibilityBadge(need.approval_status, need.status)}</TableCell>
        <TableCell>
          {need.fulfillment_details ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="text-sm max-w-[120px] truncate block cursor-help">
                  {need.fulfillment_details}
                </span>
              </TooltipTrigger>
              <TooltipContent className="max-w-xs">
                {need.fulfillment_details}
              </TooltipContent>
            </Tooltip>
          ) : (
            <span className="text-muted-foreground">-</span>
          )}
        </TableCell>
        <TableCell>{getStatusBadge(need.status)}</TableCell>
        <TableCell>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => actions.onView(need.id)}>
                <Eye className="h-4 w-4 mr-2" />
                View Details
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => actions.onPublicView(need.id)}>
                <ExternalLink className="h-4 w-4 mr-2" />
                Public View
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => actions.onEdit(need.id)}>
                <Edit className="h-4 w-4 mr-2" />
                Edit
              </DropdownMenuItem>
              {actions.canManageVisibility && (
                <>
                  <DropdownMenuSeparator />
                  {!visibleToDonors ? (
                    <DropdownMenuItem
                      disabled={need.status === 'COMPLETED' || need.status === 'CANCELLED'}
                      onClick={() => actions.onShowToDonors(need.id)}
                    >
                      <ShieldCheck className="h-4 w-4 mr-2 text-green-600" />
                      Show to donors
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem onClick={() => actions.onHideFromDonors(need.id)}>
                      <ShieldX className="h-4 w-4 mr-2 text-muted-foreground" />
                      Hide from donors
                    </DropdownMenuItem>
                  )}
                </>
              )}
              <DropdownMenuSeparator />
              {need.status !== 'COMPLETED' && need.status !== 'CANCELLED' && (
                <DropdownMenuItem onClick={() => actions.onMarkComplete(need.id)}>
                  <CheckCircle2 className="h-4 w-4 mr-2" />
                  Mark Complete
                </DropdownMenuItem>
              )}
              {need.status === 'OPEN' && (
                <DropdownMenuItem
                  className="text-destructive"
                  onClick={() => actions.onCancel(need.id)}
                >
                  <XCircle className="h-4 w-4 mr-2" />
                  Cancel
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </TableCell>
      </TableRow>
    );
  },
);
NeedRow.displayName = 'NeedRow';

function SortableNeedRow({ need, actions }: { need: NeedRowData; actions: NeedRowActions }) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: need.id });

  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.6 : 1,
    zIndex: isDragging ? 1 : undefined,
    position: 'relative',
  };

  return (
    <NeedRow
      ref={setNodeRef}
      style={style}
      need={need}
      showDragHandle
      dragHandleProps={{ ...attributes, ...listeners }}
      actions={actions}
    />
  );
}

function NeedsTableHeader({ withDragHandle }: { withDragHandle?: boolean }) {
  return (
    <TableHeader>
      <TableRow>
        {withDragHandle && <TableHead className="w-10 px-2" />}
        <TableHead className="whitespace-nowrap">Date</TableHead>
        <TableHead className="whitespace-nowrap">Project</TableHead>
        <TableHead className="whitespace-nowrap">Staff Name</TableHead>
        <TableHead className="whitespace-nowrap">Item Required</TableHead>
        <TableHead className="whitespace-nowrap">Qty</TableHead>
        <TableHead className="whitespace-nowrap">Est. Value</TableHead>
        <TableHead className="whitespace-nowrap">Attachments</TableHead>
        <TableHead className="whitespace-nowrap">Email</TableHead>
        <TableHead className="whitespace-nowrap">Donor visibility</TableHead>
        <TableHead className="whitespace-nowrap">Needs Addressed</TableHead>
        <TableHead className="whitespace-nowrap">Status</TableHead>
        <TableHead className="w-12"></TableHead>
      </TableRow>
    </TableHeader>
  );
}

const NeedsList = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const isWarden = user?.role === 'warden';
  const { homeId: activeHomeId } = useActiveProject();
  const [searchQuery, setSearchQuery] = useState('');
  const [homeFilter, setHomeFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [activeView, setActiveView] = useState<'list' | 'calendar'>('list');
  const [typeFilter, setTypeFilter] = useState<'all' | 'requirement' | 'received'>('all');
  const [localShownNeeds, setLocalShownNeeds] = useState<NeedRowData[] | null>(null);

  const dashboardPath = user?.role === 'super_admin' ? '/super-admin' :
                        user?.role === 'warden' ? '/warden' : '/admin';

  useEffect(() => {
    if (isWarden && activeHomeId) {
      setHomeFilter(activeHomeId);
    }
  }, [isWarden, activeHomeId]);

  const { data: needs = [], isLoading: loadingNeeds } = useNeeds({
    homeId: homeFilter !== 'all' ? homeFilter : undefined,
    categoryId: categoryFilter !== 'all' ? categoryFilter : undefined,
    status: statusFilter !== 'all' ? statusFilter as any : undefined,
  });
  const { data: homes = [] } = useHomes();
  const { data: categories = [] } = useCategories();
  const updateNeed = useUpdateNeed();
  const reorderNeeds = useReorderNeeds();

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const filteredNeeds = useMemo(() => needs.filter(need => {
    const matchesSearch =
      (need.description?.toLowerCase() || '').includes(searchQuery.toLowerCase()) ||
      (need.categories?.label?.toLowerCase() || '').includes(searchQuery.toLowerCase()) ||
      (need.homes?.name?.toLowerCase() || '').includes(searchQuery.toLowerCase()) ||
      (need.staff_name?.toLowerCase() || '').includes(searchQuery.toLowerCase()) ||
      (need.product_name?.toLowerCase() || '').includes(searchQuery.toLowerCase()) ||
      (need.submitter_email?.toLowerCase() || '').includes(searchQuery.toLowerCase());

    if (typeFilter === 'requirement') {
      if (!['OPEN', 'PARTIAL', 'FULLY_SPONSORED'].includes(need.status || '')) return false;
    } else if (typeFilter === 'received') {
      if (need.status !== 'COMPLETED') return false;
    }

    return matchesSearch;
  }), [needs, searchQuery, typeFilter]);

  const shownFromFilter = useMemo(
    () => filteredNeeds.filter((n) => isNeedVisibleToDonors(n.approval_status, n.status)),
    [filteredNeeds],
  );
  const hiddenNeeds = useMemo(
    () => filteredNeeds.filter((n) => !isNeedVisibleToDonors(n.approval_status, n.status)),
    [filteredNeeds],
  );

  // Reset local drag order when server/filter data changes
  const shownIdsKey = shownFromFilter.map((n) => n.id).join(',');
  useEffect(() => {
    setLocalShownNeeds(null);
  }, [shownIdsKey]);

  const shownNeeds = localShownNeeds ?? shownFromFilter;

  const handleMarkComplete = async (needId: string) => {
    try {
      await updateNeed.mutateAsync({ id: needId, status: 'COMPLETED' });
      toast.success('Requirement marked as completed');
    } catch (error) {
      toast.error('Failed to update requirement');
    }
  };

  const handleCancel = async (needId: string) => {
    try {
      await updateNeed.mutateAsync({ id: needId, status: 'CANCELLED' });
      toast.success('Requirement cancelled');
    } catch (error) {
      toast.error('Failed to cancel requirement');
    }
  };

  const handleShowToDonors = async (needId: string) => {
    try {
      const currentlyShown = needs.filter((n) =>
        isNeedVisibleToDonors(n.approval_status, n.status),
      );
      const maxSort = currentlyShown.reduce(
        (max, n) => Math.max(max, n.sort_order ?? 0),
        0,
      );
      await updateNeed.mutateAsync({
        id: needId,
        ...buildDonorVisibilityUpdate(true, { shownBy: user?.name || user?.email }),
        sort_order: maxSort + 1,
      });
      toast.success('Requirement is now visible to donors');
    } catch (error) {
      toast.error('Failed to show requirement to donors');
    }
  };

  const handleHideFromDonors = async (needId: string) => {
    try {
      await updateNeed.mutateAsync({
        id: needId,
        ...buildDonorVisibilityUpdate(false),
      });
      toast.success('Requirement hidden from donors');
    } catch (error) {
      toast.error('Failed to hide requirement from donors');
    }
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const oldIndex = shownNeeds.findIndex((n) => n.id === active.id);
    const newIndex = shownNeeds.findIndex((n) => n.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;

    const previous = shownNeeds;
    const next = arrayMove(shownNeeds, oldIndex, newIndex);
    setLocalShownNeeds(next);

    try {
      await reorderNeeds.mutateAsync(next.map((n) => n.id));
    } catch (error) {
      setLocalShownNeeds(previous);
      toast.error(error instanceof Error ? error.message : 'Failed to reorder requirements');
    }
  };

  const rowActions: NeedRowActions = {
    canManageVisibility: user?.role === 'super_admin' || user?.role === 'admin',
    onView: (id) => navigate(`/admin/needs/${id}`),
    onPublicView: (id) => navigate(`/sponsor/${id}`),
    onEdit: (id) => navigate(`/admin/needs/${id}/edit`),
    onShowToDonors: handleShowToDonors,
    onHideFromDonors: handleHideFromDonors,
    onMarkComplete: handleMarkComplete,
    onCancel: handleCancel,
  };

  // Stats
  const openCount = needs.filter(n => n.status === 'OPEN').length;
  const partialCount = needs.filter(n => n.status === 'PARTIAL').length;
  const sponsoredCount = needs.filter(n => n.status === 'FULLY_SPONSORED').length;

  const needsForCalendar = filteredNeeds.map(need => ({
    id: need.id,
    home_id: need.home_id,
    trust_id: need.trust_id,
    category_id: need.category_id,
    subcategory_id: need.subcategory_id,
    date: need.date,
    quantity: need.quantity,
    unit: need.unit,
    help_mode: need.help_mode,
    recurring_frequency: need.recurring_frequency || 'none',
    recurring_end_date: need.recurring_end_date,
    description: need.description || '',
    max_sponsors_allowed: need.max_sponsors_allowed || 1,
    current_sponsors_count: need.current_sponsors_count || 0,
    status: need.status || 'OPEN',
    categories: need.categories,
    homes: need.homes,
  }));

  const colSpanShown = 13;
  const colSpanHidden = 12;

  const renderSkeletonRows = (withDragHandle: boolean) =>
    [...Array(3)].map((_, i) => (
      <TableRow key={i}>
        {withDragHandle && <TableCell><Skeleton className="h-4 w-6" /></TableCell>}
        <TableCell><Skeleton className="h-4 w-20" /></TableCell>
        <TableCell><Skeleton className="h-4 w-24" /></TableCell>
        <TableCell><Skeleton className="h-4 w-20" /></TableCell>
        <TableCell><Skeleton className="h-4 w-32" /></TableCell>
        <TableCell><Skeleton className="h-4 w-12" /></TableCell>
        <TableCell><Skeleton className="h-4 w-16" /></TableCell>
        <TableCell><Skeleton className="h-4 w-16" /></TableCell>
        <TableCell><Skeleton className="h-4 w-24" /></TableCell>
        <TableCell><Skeleton className="h-4 w-16" /></TableCell>
        <TableCell><Skeleton className="h-4 w-20" /></TableCell>
        <TableCell><Skeleton className="h-4 w-16" /></TableCell>
        <TableCell><Skeleton className="h-4 w-8" /></TableCell>
      </TableRow>
    ));

  return (
    <MainLayout>
      <div className="container py-8 px-4">
        {user?.role === 'super_admin' && <SuperAdminNav />}

        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-8">
          <div>
            <h1 className="text-3xl font-display font-bold flex items-center gap-3">
              <ListChecks className="h-8 w-8" />
              Requirements Management
            </h1>
            <p className="text-muted-foreground mt-1">Create and manage requirements for projects</p>
          </div>
          <div className="flex gap-2 flex-wrap">
            <Button variant="outline" asChild>
              <Link to={dashboardPath}>
                <LayoutDashboard className="h-4 w-4 mr-2" />
                Dashboard
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link to="/admin/projects">
                <Home className="h-4 w-4 mr-2" />
                Projects
              </Link>
            </Button>
            <Button asChild>
              <Link to="/admin/needs/new">
                <Plus className="h-4 w-4 mr-2" />
                Create Requirement
              </Link>
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-8">
          <Card>
            <CardContent className="pt-6">
              <div className="text-center">
                {loadingNeeds ? <Skeleton className="h-8 w-12 mx-auto" /> : (
                  <p className="text-3xl font-bold">{needs.length}</p>
                )}
                <p className="text-sm text-muted-foreground">Total Requirements</p>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6">
              <div className="text-center">
                {loadingNeeds ? <Skeleton className="h-8 w-12 mx-auto" /> : (
                  <p className="text-3xl font-bold text-green-600">{openCount}</p>
                )}
                <p className="text-sm text-muted-foreground">Open</p>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6">
              <div className="text-center">
                {loadingNeeds ? <Skeleton className="h-8 w-12 mx-auto" /> : (
                  <p className="text-3xl font-bold text-amber-600">{partialCount}</p>
                )}
                <p className="text-sm text-muted-foreground">Partially Sponsored</p>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6">
              <div className="text-center">
                {loadingNeeds ? <Skeleton className="h-8 w-12 mx-auto" /> : (
                  <p className="text-3xl font-bold text-primary">{sponsoredCount}</p>
                )}
                <p className="text-sm text-muted-foreground">Fully Sponsored</p>
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-col gap-4 mb-6">
          <Tabs value={activeView} onValueChange={(v) => setActiveView(v as 'list' | 'calendar')}>
            <TabsList>
              <TabsTrigger value="list">
                <ListChecks className="h-4 w-4 mr-2" />
                List View
              </TabsTrigger>
              <TabsTrigger value="calendar">
                <CalendarIcon className="h-4 w-4 mr-2" />
                Calendar View
              </TabsTrigger>
            </TabsList>
          </Tabs>

          <Card>
            <CardContent className="pt-6 space-y-4">
              <div className="space-y-2">
                <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Type</span>
                <ToggleGroup
                  type="single"
                  value={typeFilter}
                  onValueChange={(v) => { if (v) setTypeFilter(v as 'all' | 'requirement' | 'received'); }}
                  className="justify-start"
                >
                  <ToggleGroupItem value="all" className="gap-2 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">
                    <LayoutGrid className="h-4 w-4" />
                    All
                  </ToggleGroupItem>
                  <ToggleGroupItem value="requirement" className="gap-2 data-[state=on]:bg-amber-600 data-[state=on]:text-white">
                    <Package className="h-4 w-4" />
                    Requirement
                  </ToggleGroupItem>
                  <ToggleGroupItem value="received" className="gap-2 data-[state=on]:bg-green-600 data-[state=on]:text-white">
                    <CheckCircle2 className="h-4 w-4" />
                    Received
                  </ToggleGroupItem>
                </ToggleGroup>
              </div>

              <div className="flex flex-col md:flex-row gap-4">
                <div className="flex-1">
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      placeholder="Search requirements..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="pl-10"
                    />
                  </div>
                </div>
                {!isWarden && (
                  <Select value={homeFilter} onValueChange={setHomeFilter}>
                    <SelectTrigger className="w-full md:w-48">
                      <SelectValue placeholder="All Projects" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Projects</SelectItem>
                      {homes.map(home => (
                        <SelectItem key={home.id} value={home.id}>{home.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>

              <div className="space-y-2">
                <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Category</span>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant={categoryFilter === 'all' ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => setCategoryFilter('all')}
                    className="gap-2"
                  >
                    <LayoutGrid className="h-4 w-4" />
                    All
                  </Button>
                  {categories.map(cat => {
                    const IconComponent = getCategoryIcon(cat.icon);
                    return (
                      <Button
                        key={cat.id}
                        variant={categoryFilter === cat.id ? 'default' : 'outline'}
                        size="sm"
                        onClick={() => setCategoryFilter(cat.id)}
                        className="gap-2"
                      >
                        <IconComponent className="h-4 w-4" />
                        {cat.label}
                      </Button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Status</span>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant={statusFilter === 'all' ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => setStatusFilter('all')}
                  >
                    All
                  </Button>
                  <Button
                    variant={statusFilter === 'OPEN' ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => setStatusFilter('OPEN')}
                    className={statusFilter === 'OPEN' ? 'bg-green-600 hover:bg-green-700' : 'border-green-500/50 text-green-600 hover:bg-green-500/10'}
                  >
                    Open
                  </Button>
                  <Button
                    variant={statusFilter === 'PARTIAL' ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => setStatusFilter('PARTIAL')}
                    className={statusFilter === 'PARTIAL' ? 'bg-amber-600 hover:bg-amber-700' : 'border-amber-500/50 text-amber-600 hover:bg-amber-500/10'}
                  >
                    Partial
                  </Button>
                  <Button
                    variant={statusFilter === 'FULLY_SPONSORED' ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => setStatusFilter('FULLY_SPONSORED')}
                    className={statusFilter === 'FULLY_SPONSORED' ? '' : 'border-primary/50 text-primary hover:bg-primary/10'}
                  >
                    Sponsored
                  </Button>
                  <Button
                    variant={statusFilter === 'COMPLETED' ? 'secondary' : 'outline'}
                    size="sm"
                    onClick={() => setStatusFilter('COMPLETED')}
                  >
                    Completed
                  </Button>
                  <Button
                    variant={statusFilter === 'CANCELLED' ? 'destructive' : 'outline'}
                    size="sm"
                    onClick={() => setStatusFilter('CANCELLED')}
                    className={statusFilter !== 'CANCELLED' ? 'border-destructive/50 text-destructive hover:bg-destructive/10' : ''}
                  >
                    Cancelled
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {activeView === 'list' ? (
          <div className="space-y-8">
            {!loadingNeeds && filteredNeeds.length === 0 ? (
              <Card>
                <CardContent className="py-8 text-center text-muted-foreground">
                  No requirements found matching your criteria
                </CardContent>
              </Card>
            ) : (
              <>
                {/* Shown to donors — sortable */}
                <section className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-lg font-semibold">
                      Shown to donors
                      <span className="ml-2 text-sm font-normal text-muted-foreground">
                        ({loadingNeeds ? '…' : shownNeeds.length})
                      </span>
                    </h2>
                    {!loadingNeeds && shownNeeds.length > 1 && (
                      <p className="text-xs text-muted-foreground">Drag rows to set donor display order</p>
                    )}
                  </div>
                  <Card>
                    <CardContent className="p-0">
                      <DndContext
                        sensors={sensors}
                        collisionDetection={closestCenter}
                        onDragEnd={handleDragEnd}
                      >
                        <Table>
                          <NeedsTableHeader withDragHandle />
                          <TableBody>
                            {loadingNeeds ? (
                              renderSkeletonRows(true)
                            ) : shownNeeds.length === 0 ? (
                              <TableRow>
                                <TableCell colSpan={colSpanShown} className="text-center py-8 text-muted-foreground">
                                  No requirements currently shown to donors
                                </TableCell>
                              </TableRow>
                            ) : (
                              <SortableContext
                                items={shownNeeds.map((n) => n.id)}
                                strategy={verticalListSortingStrategy}
                              >
                                {shownNeeds.map((need) => (
                                  <SortableNeedRow
                                    key={need.id}
                                    need={need}
                                    actions={rowActions}
                                  />
                                ))}
                              </SortableContext>
                            )}
                          </TableBody>
                        </Table>
                      </DndContext>
                    </CardContent>
                  </Card>
                </section>

                {/* Hidden from donors — static */}
                <section className="space-y-3">
                  <h2 className="text-lg font-semibold">
                    Hidden from donors
                    <span className="ml-2 text-sm font-normal text-muted-foreground">
                      ({loadingNeeds ? '…' : hiddenNeeds.length})
                    </span>
                  </h2>
                  <Card>
                    <CardContent className="p-0">
                      <Table>
                        <NeedsTableHeader />
                        <TableBody>
                          {loadingNeeds ? (
                            renderSkeletonRows(false)
                          ) : hiddenNeeds.length === 0 ? (
                            <TableRow>
                              <TableCell colSpan={colSpanHidden} className="text-center py-8 text-muted-foreground">
                                No hidden requirements
                              </TableCell>
                            </TableRow>
                          ) : (
                            hiddenNeeds.map((need) => (
                              <NeedRow
                                key={need.id}
                                need={need}
                                actions={rowActions}
                              />
                            ))
                          )}
                        </TableBody>
                      </Table>
                    </CardContent>
                  </Card>
                </section>
              </>
            )}
          </div>
        ) : (
          <NeedsCalendar needs={needsForCalendar} />
        )}
      </div>
    </MainLayout>
  );
};

export default NeedsList;
