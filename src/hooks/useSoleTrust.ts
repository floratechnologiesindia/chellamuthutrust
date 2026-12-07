import { useMemo } from 'react';
import { useTrusts } from '@/hooks/useHomes';

export type SoleTrust = {
  id: string;
  name: string;
  [key: string]: unknown;
};

/**
 * Single-org helper: when exactly one trust exists, UI should hide trust
 * dropdowns and auto-bind that id. TrustsList / TrustForm stay as org management.
 */
export function useSoleTrust() {
  const query = useTrusts();
  const trusts = query.data ?? [];

  const soleTrust = useMemo(() => {
    if (trusts.length !== 1) return null;
    return trusts[0] as SoleTrust;
  }, [trusts]);

  const isSingleTrust = trusts.length === 1;
  const soleTrustId = soleTrust?.id ?? null;

  return {
    ...query,
    trusts,
    soleTrust,
    soleTrustId,
    isSingleTrust,
    /** Prefer sole trust, else first trust (legacy fallback). */
    defaultTrustId: soleTrustId ?? trusts[0]?.id ?? null,
  };
}
