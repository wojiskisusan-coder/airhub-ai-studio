import React, { useId, useState } from 'react';
import { Check, ShieldCheck } from 'lucide-react';
import { BADGE_TIER_CONFIG, BadgeTier } from '../types/chat';

interface VerifiedBadgeProps {
  tier?: BadgeTier;
  perks?: string[];
  size?: 'xs' | 'sm' | 'md' | 'lg';
  showLabel?: boolean;
  interactive?: boolean;
}

// Crisp 12-point scalloped starburst seal styled after X/Twitter official verification checkmarks
function buildStarburstPath(points = 12, outerR = 11.2, innerR = 8.9): string {
  const cx = 12;
  const cy = 12;
  const coords: string[] = [];
  const total = points * 2;
  for (let i = 0; i < total; i += 1) {
    const angle = (i * Math.PI) / points - Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    const x = (cx + r * Math.cos(angle)).toFixed(2);
    const y = (cy + r * Math.sin(angle)).toFixed(2);
    coords.push(`${i === 0 ? 'M' : 'L'}${x} ${y}`);
  }
  return `${coords.join(' ')} Z`;
}

const STARBURST_PATH = buildStarburstPath(12, 11.1, 8.8);

export const VerifiedSealSvg: React.FC<{
  tier: Exclude<BadgeTier, 'none'>;
  className?: string;
}> = ({ tier, className = 'w-4 h-4' }) => {
  const uid = useId().replace(/:/g, '');
  const gradId = `seal-${tier}-${uid}`;

  const palette =
    tier === 'gold'
      ? { top: '#FCD34D', mid: '#EAB308', bot: '#B45309', stroke: '#92400E', check: '#FFFFFF' }
      : tier === 'silver'
      ? { top: '#F1F5F9', mid: '#94A3B8', bot: '#475569', stroke: '#334155', check: '#FFFFFF' }
      : { top: '#38BDF8', mid: '#1D9BF0', bot: '#0284C7', stroke: '#0369A1', check: '#FFFFFF' };

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={`${className} shrink-0 select-none`}
    >
      <defs>
        <linearGradient id={gradId} x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={palette.top} />
          <stop offset="52%" stopColor={palette.mid} />
          <stop offset="100%" stopColor={palette.bot} />
        </linearGradient>
      </defs>
      <path
        d={STARBURST_PATH}
        fill={`url(#${gradId})`}
        stroke={palette.stroke}
        strokeOpacity="0.22"
        strokeWidth="0.6"
        strokeLinejoin="round"
      />
      <path
        d="M7.85 12.25L10.65 15.05L16.55 9.15"
        stroke="rgba(0,0,0,0.16)"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        transform="translate(0, 0.55)"
      />
      <path
        d="M7.85 12.25L10.65 15.05L16.55 9.15"
        stroke={palette.check}
        strokeWidth="2.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};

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

  const sealDims =
    size === 'xs'
      ? 'w-3.5 h-3.5'
      : size === 'lg'
      ? 'w-6 h-6'
      : size === 'md'
      ? 'w-5 h-5'
      : 'w-4 h-4';

  const labelTone =
    tier === 'gold'
      ? 'text-amber-700 dark:text-amber-400'
      : tier === 'silver'
      ? 'text-slate-600 dark:text-slate-300'
      : 'text-sky-600 dark:text-sky-400';

  const badgeSeal = (
    <span
      className="inline-flex items-center justify-center shrink-0"
      title={`${meta.label} — ${effectivePerks.join(' · ')}`}
      aria-label={meta.label}
    >
      <VerifiedSealSvg tier={tier} className={sealDims} />
    </span>
  );

  if (!interactive && !showLabel) {
    return badgeSeal;
  }

  return (
    <span className="relative inline-flex items-center gap-1 align-middle">
      {interactive ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setOpen((v) => !v);
          }}
          className="inline-flex items-center gap-1 cursor-pointer hover:opacity-85 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-full"
          title={`${meta.label} (tap to view perks)`}
        >
          {badgeSeal}
          {showLabel && (
            <span className={`text-[11px] font-semibold tracking-tight ${labelTone}`}>
              {meta.shortLabel}
            </span>
          )}
        </button>
      ) : (
        <>
          {badgeSeal}
          {showLabel && (
            <span className={`text-[11px] font-semibold tracking-tight ${labelTone}`}>
              {meta.shortLabel}
            </span>
          )}
        </>
      )}

      {interactive && open && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute left-0 top-full mt-2 z-50 w-64 rounded-2xl bg-popover border border-border p-3.5 text-left text-popover-foreground shadow-xl sheet-enter"
        >
          <div className="flex items-center gap-2.5 pb-2.5 border-b border-border">
            <VerifiedSealSvg tier={tier} className="w-6 h-6" />
            <div className="min-w-0">
              <p className="text-xs font-bold truncate">{meta.label}</p>
              <p className="text-[11px] text-muted-foreground leading-tight">{meta.tagline}</p>
            </div>
          </div>
          <div className="mt-2.5 space-y-1.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
              <ShieldCheck className="w-3.5 h-3.5 text-primary" />
              <span>Verified Perks</span>
            </div>
            {effectivePerks.map((perk) => (
              <div key={perk} className="flex items-center gap-1.5 text-xs">
                <Check className="w-3.5 h-3.5 text-primary shrink-0" />
                <span className="truncate">{perk}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </span>
  );
};
