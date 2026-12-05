import { BadgeCheck, Shield, ShieldCheck, User } from 'lucide-react';
import type { ListingOwnerRole } from '../types';

interface RoleBadgeProps {
  role: ListingOwnerRole;
  isOwnerAdmin?: boolean;
  size?: 'xs' | 'sm';
  tone?: 'default' | 'inverted';
}

export function RoleBadge({
  role,
  isOwnerAdmin = false,
  size = 'xs',
  tone = 'default',
}: RoleBadgeProps) {
  const sizeClass =
    size === 'sm'
      ? 'px-1.5 py-0.5 text-[10px] gap-1'
      : 'px-1.5 py-[1px] text-[9px] gap-1';
  const iconClass = size === 'sm' ? 'h-3 w-3 shrink-0' : 'h-2.5 w-2.5 shrink-0';

  if (role === 'admin') {
    const style =
      tone === 'inverted'
        ? 'border-amber-300/60 bg-amber-400/25 text-amber-100 dark:border-slate-950/30 dark:bg-slate-950/20 dark:text-slate-950'
        : isOwnerAdmin
        ? 'border-amber-500/45 bg-amber-500/15 text-amber-700 dark:text-amber-300'
        : 'border-sky-500/45 bg-sky-500/15 text-sky-700 dark:text-sky-300';
    return (
      <span
        className={`inline-flex items-center rounded border font-mono font-bold uppercase tracking-wide leading-none whitespace-nowrap shrink-0 ${sizeClass} ${style}`}
      >
        {isOwnerAdmin ? (
          <ShieldCheck className={iconClass} />
        ) : (
          <Shield className={iconClass} />
        )}
        <span>{isOwnerAdmin ? 'Owner Admin' : 'Admin'}</span>
      </span>
    );
  }

  if (role === 'user') {
    const style =
      tone === 'inverted'
        ? 'border-emerald-200/60 bg-emerald-400/20 text-white dark:border-slate-950/30 dark:bg-slate-950/15 dark:text-slate-950'
        : 'border-emerald-500/40 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300';
    return (
      <span
        className={`inline-flex items-center rounded border font-mono font-bold uppercase tracking-wide leading-none whitespace-nowrap shrink-0 ${sizeClass} ${style}`}
      >
        <BadgeCheck className={iconClass} />
        <span>Signed In</span>
      </span>
    );
  }

  const style =
    tone === 'inverted'
      ? 'border-white/35 bg-white/15 text-white dark:border-slate-950/25 dark:bg-slate-950/15 dark:text-slate-950'
      : 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/90 text-slate-600 dark:text-slate-300';
  return (
    <span
      className={`inline-flex items-center rounded border font-mono font-bold uppercase tracking-wide leading-none whitespace-nowrap shrink-0 ${sizeClass} ${style}`}
    >
      <User className={iconClass} />
      <span>Guest</span>
    </span>
  );
}
