export interface PortfolioSnapshotPoint {
  dateKey: string;
  ts: number;
  marketValueIdr: number;
  costBasisIdr: number;
  totalCopies: number;
  uniqueCount: number;
}

const STORAGE_KEY = 'holick_portfolio_snapshots_v1';
const MAX_SNAPSHOTS = 180;

export function getLocalDateKey(date = new Date()): string {
  return date.toLocaleDateString('en-CA');
}

export function loadPortfolioSnapshots(): PortfolioSnapshotPoint[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is PortfolioSnapshotPoint =>
          Boolean(item) &&
          typeof item.dateKey === 'string' &&
          typeof item.ts === 'number' &&
          typeof item.marketValueIdr === 'number' &&
          typeof item.costBasisIdr === 'number' &&
          typeof item.totalCopies === 'number' &&
          typeof item.uniqueCount === 'number'
      )
      .sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  } catch {
    return [];
  }
}

function saveSnapshots(points: PortfolioSnapshotPoint[]): PortfolioSnapshotPoint[] {
  const sorted = [...points]
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey))
    .slice(-MAX_SNAPSHOTS);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sorted));
    } catch {
      // Ignore storage quota errors
    }
  }
  return sorted;
}

export function upsertTodaySnapshot(input: {
  marketValueIdr: number;
  costBasisIdr: number;
  totalCopies: number;
  uniqueCount: number;
}): PortfolioSnapshotPoint[] {
  const existing = loadPortfolioSnapshots();
  if (input.totalCopies <= 0 && input.marketValueIdr <= 0 && existing.length === 0) {
    return existing;
  }

  const dateKey = getLocalDateKey();
  const nextPoint: PortfolioSnapshotPoint = {
    dateKey,
    ts: Date.now(),
    marketValueIdr: Math.round(input.marketValueIdr),
    costBasisIdr: Math.round(input.costBasisIdr),
    totalCopies: input.totalCopies,
    uniqueCount: input.uniqueCount,
  };

  const idx = existing.findIndex((p) => p.dateKey === dateKey);
  if (idx >= 0) {
    const prev = existing[idx];
    if (
      prev.marketValueIdr === nextPoint.marketValueIdr &&
      prev.costBasisIdr === nextPoint.costBasisIdr &&
      prev.totalCopies === nextPoint.totalCopies &&
      prev.uniqueCount === nextPoint.uniqueCount
    ) {
      return existing;
    }
    const updated = [...existing];
    updated[idx] = nextPoint;
    return saveSnapshots(updated);
  }

  return saveSnapshots([...existing, nextPoint]);
}

export function recordManualSnapshot(input: {
  marketValueIdr: number;
  costBasisIdr: number;
  totalCopies: number;
  uniqueCount: number;
}): PortfolioSnapshotPoint[] {
  const existing = loadPortfolioSnapshots();
  const dateKey = getLocalDateKey();
  const nextPoint: PortfolioSnapshotPoint = {
    dateKey,
    ts: Date.now(),
    marketValueIdr: Math.round(input.marketValueIdr),
    costBasisIdr: Math.round(input.costBasisIdr),
    totalCopies: input.totalCopies,
    uniqueCount: input.uniqueCount,
  };
  const filtered = existing.filter((p) => p.dateKey !== dateKey);
  return saveSnapshots([...filtered, nextPoint]);
}

export function clearPortfolioSnapshots(): PortfolioSnapshotPoint[] {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore
    }
  }
  return [];
}

export function exportSnapshotsCsv(points: PortfolioSnapshotPoint[]): void {
  if (typeof window === 'undefined' || points.length === 0) return;
  const header = ['date', 'market_value_idr', 'cost_basis_idr', 'unrealized_pnl_idr', 'total_copies', 'unique_cards'];
  const rows = points.map((p) => [
    p.dateKey,
    String(p.marketValueIdr),
    String(p.costBasisIdr),
    String(p.marketValueIdr - p.costBasisIdr),
    String(p.totalCopies),
    String(p.uniqueCount),
  ]);
  const csv = [header, ...rows].map((row) => row.join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `holick-portfolio-history-${getLocalDateKey()}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
