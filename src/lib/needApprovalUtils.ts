import { format } from 'date-fns';
import type { ApprovalStatus } from '@/hooks/useNeeds';

/**
 * Donors only see requirements explicitly shown (APPROVED) and still active.
 * Completed and cancelled requirements are always hidden from donors.
 * Default/pending/rejected approval = hidden.
 */
export function isNeedVisibleToDonors(
  approvalStatus: string | null | undefined,
  needStatus?: string | null,
): boolean {
  const status = String(needStatus || '').toUpperCase();
  if (status === 'COMPLETED' || status === 'CANCELLED') return false;
  return String(approvalStatus || '').toUpperCase() === 'APPROVED';
}

export function buildNeedApprovalUpdate(
  approvalStatus: ApprovalStatus,
  options?: {
    approvedBy?: string | null;
    approvedAt?: Date | null;
  },
): {
  approval_status: ApprovalStatus;
  approved_at: string | null;
  approved_by: string | null;
} {
  if (approvalStatus === 'APPROVED') {
    const approvedAt = options?.approvedAt ?? new Date();
    return {
      approval_status: 'APPROVED',
      approved_at: format(approvedAt, 'yyyy-MM-dd'),
      approved_by: options?.approvedBy?.trim() || null,
    };
  }

  // Hide from donors (default). Prefer PENDING over REJECTED for reversible show/hide.
  if (approvalStatus === 'REJECTED') {
    return {
      approval_status: 'REJECTED',
      approved_at: null,
      approved_by: null,
    };
  }

  return {
    approval_status: 'PENDING',
    approved_at: null,
    approved_by: null,
  };
}

/** Show to donors → APPROVED; Hide from donors → PENDING. */
export function buildDonorVisibilityUpdate(
  visible: boolean,
  options?: { shownBy?: string | null; shownAt?: Date | null },
) {
  return buildNeedApprovalUpdate(visible ? 'APPROVED' : 'PENDING', {
    approvedBy: options?.shownBy,
    approvedAt: options?.shownAt,
  });
}
