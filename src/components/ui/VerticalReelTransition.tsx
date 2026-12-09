import React, { useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '../../lib/utils';
import { clampVrtDuration } from '../../lib/vrtPrefs';

export type VrtDotTone = 'green' | 'red' | 'amber' | 'slate' | 'primary';

export interface VrtStatusItem {
  id: string;
  dotTone?: VrtDotTone;
  text: React.ReactNode;
  badge?: React.ReactNode;
  textClassName?: string;
}

interface VerticalReelTransitionProps {
  items: VrtStatusItem[];
  itemHeightPx?: number;
  durationMs?: number;
  intervalMs?: number;
  opacityTransition?: boolean;
  enabled?: boolean;
  className?: string;
}

const DOT_TONE_CLASSES: Record<VrtDotTone, string> = {
  green: 'bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.55)]',
  red: 'bg-rose-500 shadow-[0_0_5px_rgba(244,63,94,0.45)]',
  amber: 'bg-amber-500 shadow-[0_0_5px_rgba(245,158,11,0.45)]',
  slate: 'bg-muted-foreground/60',
  primary: 'bg-primary shadow-[0_0_5px_rgba(16,185,129,0.4)]',
};

const VRT_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  return reduced;
}

export const VerticalReelTransition: React.FC<VerticalReelTransitionProps> = ({
  items,
  itemHeightPx = 18,
  durationMs = 550,
  intervalMs = 3200,
  opacityTransition = true,
  enabled = true,
  className,
}) => {
  const prefersReducedMotion = usePrefersReducedMotion();
  const clampedDuration = clampVrtDuration(durationMs);
  const itemsSignature = useMemo(() => items.map((i) => i.id).join('|'), [items]);

  const [trackIndex, setTrackIndex] = useState(0);
  const [animateTrack, setAnimateTrack] = useState(true);
  const resetTimerRef = useRef<number | null>(null);
  const rafTimerRef = useRef<number | null>(null);

  const canRoll = enabled && !prefersReducedMotion && items.length > 1;

  // Reset cleanly whenever the item sequence identity changes
  useEffect(() => {
    if (resetTimerRef.current) window.clearTimeout(resetTimerRef.current);
    if (rafTimerRef.current) cancelAnimationFrame(rafTimerRef.current);
    setAnimateTrack(false);
    setTrackIndex(0);
    rafTimerRef.current = requestAnimationFrame(() => {
      setAnimateTrack(true);
    });
  }, [itemsSignature, enabled, prefersReducedMotion]);

  // Step forward cleanly on interval and snap invisibly across cloned boundary item
  useEffect(() => {
    if (!canRoll) return;
    const safeInterval = Math.max(clampedDuration + 400, intervalMs);

    const timer = window.setInterval(() => {
      setTrackIndex((prev) => {
        if (prev >= items.length) {
          return 1;
        }
        const next = prev + 1;
        if (next === items.length) {
          if (resetTimerRef.current) window.clearTimeout(resetTimerRef.current);
          resetTimerRef.current = window.setTimeout(() => {
            setAnimateTrack(false);
            setTrackIndex(0);
            rafTimerRef.current = requestAnimationFrame(() => {
              rafTimerRef.current = requestAnimationFrame(() => {
                setAnimateTrack(true);
              });
            });
          }, clampedDuration + 20);
        }
        return next;
      });
    }, safeInterval);

    return () => {
      window.clearInterval(timer);
      if (resetTimerRef.current) window.clearTimeout(resetTimerRef.current);
      if (rafTimerRef.current) cancelAnimationFrame(rafTimerRef.current);
    };
  }, [canRoll, items.length, intervalMs, clampedDuration]);

  // Reduced-motion subtle timed swap without rolling movement
  useEffect(() => {
    if (!enabled || !prefersReducedMotion || items.length <= 1) return;
    const timer = window.setInterval(() => {
      setTrackIndex((prev) => (prev + 1) % items.length);
    }, Math.max(1800, intervalMs));
    return () => window.clearInterval(timer);
  }, [enabled, prefersReducedMotion, items.length, intervalMs]);

  if (items.length === 0) return null;

  // Reduced motion or disabled: immediate/non-motion single unified item view
  if (!enabled || prefersReducedMotion || items.length === 1) {
    const active = items[enabled ? trackIndex % items.length : 0] || items[0];
    return (
      <div
        className={cn('relative overflow-hidden w-full select-none', className)}
        style={{ height: `${itemHeightPx}px`, lineHeight: `${itemHeightPx}px` }}
      >
        <div
          className="flex items-center gap-1.5 w-full min-w-0 truncate"
          style={{ height: `${itemHeightPx}px` }}
        >
          {active.dotTone && (
            <span
              aria-hidden="true"
              className={cn(
                'w-1.5 h-1.5 rounded-full shrink-0',
                DOT_TONE_CLASSES[active.dotTone]
              )}
            />
          )}
          <span className={cn('truncate', active.textClassName)}>{active.text}</span>
          {active.badge && <span className="shrink-0 inline-flex items-center">{active.badge}</span>}
        </div>
      </div>
    );
  }

  // Seamless looping track: append cloned copy of items[0] at boundary
  const trackItems = [...items, { ...items[0], id: `${items[0].id}__vrt_clone` }];

  return (
    <div
      className={cn('relative overflow-hidden w-full select-none', className)}
      style={{ height: `${itemHeightPx}px` }}
    >
      <div
        className="flex flex-col will-change-transform"
        style={{
          transform: `translate3d(0, -${trackIndex * itemHeightPx}px, 0)`,
          transition: animateTrack
            ? `transform ${clampedDuration}ms ${VRT_EASING}`
            : 'none',
        }}
      >
        {trackItems.map((item, idx) => {
          const isCurrent = idx === trackIndex;
          return (
            <div
              key={`${item.id}-${idx}`}
              aria-hidden={!isCurrent}
              className="flex items-center gap-1.5 w-full min-w-0 shrink-0"
              style={{
                height: `${itemHeightPx}px`,
                lineHeight: `${itemHeightPx}px`,
                opacity: opacityTransition ? (isCurrent ? 1 : 0.7) : 1,
                transition:
                  animateTrack && opacityTransition
                    ? `opacity ${clampedDuration}ms ${VRT_EASING}`
                    : 'none',
              }}
            >
              {item.dotTone && (
                <span
                  aria-hidden="true"
                  className={cn(
                    'w-1.5 h-1.5 rounded-full shrink-0',
                    DOT_TONE_CLASSES[item.dotTone]
                  )}
                />
              )}
              <span className={cn('truncate', item.textClassName)}>{item.text}</span>
              {item.badge && (
                <span className="shrink-0 inline-flex items-center">{item.badge}</span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
