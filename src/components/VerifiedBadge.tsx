import React, { useState } from 'react';
import { Award, BadgeCheck, Check, Crown, Sparkles } from 'lucide-react';
import { BADGE_TIER_CONFIG, BadgeTier } from '../types/chat';

interface VerifiedBadgeProps {
  tier?: BadgeTier;
  perks?: string[];
  size?: 'xs' | 'sm' | 'md';
  showLabel?: boolean;
  interactive?: boolean;
}

export const VerifiedBadge: React.FC<VerifiedBadgeProps> = ({
  tier = 'none',
  perks,
  size = 'sm',
  showLabel = false,
  interactive = false,
}) => {
  const [open, setOpen] = useState(false);

  if (!tier || tier === 'none') return null;

  const meta = BADGE_TIER_CONFIG[tier];
  const effectivePerks = perks && perks.length > 0 ? perks : meta.defaultPerks;

  const iconDims =
    size === 'xs' ? 'w-3.5 h-3.5' : size === 'md' ? 'w-5 h-5' : 'w-4 h-4';
  const sealDims =
    size === 'xs' ? 'w-4 h-4' : size === 'md' ? 'w-6 h-6' : 'w-[18px] h-[18px]';

  const shimmerClass =
    tier === 'gold'
      ? 'badge-shimmer-gold text-amber-950'
      : tier === 'silver'
      ? 'badge-shimmer-silver text-slate-900'
      : 'badge-shimmer-blue text-white';

  const IconComp = tier === 'gold' ? Crown : tier === 'silver' ? Award : BadgeCheck;

  const badgeSeal = (
    <span
      className={`inline-flex items-center justify-center rounded-full shrink-0 shimmer-sweep ${sealDims} ${shimmerClass}`}
      title={`${meta.label} — ${effectivePerks.join(' · ')}`}
      aria-label={meta.label}
    >
      <IconComp className={iconDims === 'w-5 h-5' ? 'w-3.5 h-3.5' : size === 'xs' ? 'w-2.5 h-2.5' : 'w-3 h-3'} strokeWidth={2.4} />
    </span>
  );

  if (!interactive && !showLabel) {
    return badgeSeal;
  }

  return (
    <span className="relative inline-flex items-center gap-1.5 align-middle">
      {interactive ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setOpen((v) => !v);
          }}
          className="inline-flex items-center gap-1.5 cursor-pointer hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-full"
          title={`${meta.label} (tap to view perks)`}
        >
          {badgeSeal}
          {showLabel && (
            <span className="text-[11px] font-semibold tracking-tight text-foreground">
              {meta.shortLabel}
            </span>
          )}
        </button>
      ) : (
        <>
          {badgeSeal}
          {showLabel && (
            <span className="text-[11px] font-semibold tracking-tight text-foreground">
              {meta.shortLabel}
            </span>
          )}
        </>
      )}

      {interactive && open && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute left-0 top-full mt-2 z-50 w-64 rounded-2xl liquid-glass p-3.5 text-left text-foreground shadow-2xl"
        >
          <div className="flex items-center gap-2 pb-2 border-b border-border/60">
            {badgeSeal}
            <div className="min-w-0">
              <p className="text-xs font-bold truncate">{meta.label}</p>
              <p className="text-[10px] text-muted-foreground leading-tight">{meta.tagline}</p>
            </div>
          </div>
          <div className="mt-2 space-y-1.5">
            <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              <Sparkles className="w-3 h-3 text-primary" />
              <span>Included Perks</span>
            </div>
            {effectivePerks.map((perk) => (
              <div key={perk} className="flex items-center gap-1.5 text-[11px]">
                <Check className="w-3 h-3 text-success shrink-0" />
                <span className="truncate">{perk}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </span>
  );
};
