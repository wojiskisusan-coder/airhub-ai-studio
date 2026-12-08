import React, { useRef, useState } from 'react';
import { Reply } from 'lucide-react';

interface SwipeableMessageRowProps {
  messageId: string;
  mine: boolean;
  disabled?: boolean;
  highlighted?: boolean;
  className?: string;
  onReply: () => void;
  onDoubleClick?: () => void;
  children: React.ReactNode;
}

const SWIPE_TRIGGER_PX = 44;
const MAX_OFFSET_PX = 66;

export const SwipeableMessageRow: React.FC<SwipeableMessageRowProps> = ({
  messageId,
  mine,
  disabled = false,
  highlighted = false,
  className = '',
  onReply,
  onDoubleClick,
  children,
}) => {
  const [offsetX, setOffsetX] = useState(0);
  const [dragging, setDragging] = useState(false);

  const startXRef = useRef(0);
  const startYRef = useRef(0);
  const lockedAxisRef = useRef<'none' | 'horizontal' | 'vertical'>('none');
  const triggeredHapticRef = useRef(false);
  const activePointerIdRef = useRef<number | null>(null);

  const resetSwipe = () => {
    activePointerIdRef.current = null;
    lockedAxisRef.current = 'none';
    triggeredHapticRef.current = false;
    setDragging(false);
    setOffsetX(0);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, textarea, select, audio, video')) {
      return;
    }
    startXRef.current = e.clientX;
    startYRef.current = e.clientY;
    lockedAxisRef.current = 'none';
    triggeredHapticRef.current = false;
    activePointerIdRef.current = e.pointerId;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || activePointerIdRef.current !== e.pointerId) return;
    const dx = e.clientX - startXRef.current;
    const dy = e.clientY - startYRef.current;

    if (lockedAxisRef.current === 'none') {
      if (Math.abs(dy) > 9 && Math.abs(dy) >= Math.abs(dx)) {
        lockedAxisRef.current = 'vertical';
        return;
      }
      if (Math.abs(dx) > 9 && Math.abs(dx) > Math.abs(dy) * 1.15) {
        if (mine && dx > 0) {
          lockedAxisRef.current = 'vertical';
          return;
        }
        lockedAxisRef.current = 'horizontal';
        setDragging(true);
      } else {
        return;
      }
    }

    if (lockedAxisRef.current !== 'horizontal') return;

    const clampedRaw = mine ? Math.min(0, dx) : dx;
    const damped =
      Math.sign(clampedRaw) * Math.min(MAX_OFFSET_PX, Math.abs(clampedRaw) * 0.68);
    setOffsetX(damped);

    if (Math.abs(damped) >= SWIPE_TRIGGER_PX && !triggeredHapticRef.current) {
      triggeredHapticRef.current = true;
      try {
        navigator.vibrate?.(12);
      } catch {
        // Ignore on unsupported devices
      }
    } else if (Math.abs(damped) < SWIPE_TRIGGER_PX) {
      triggeredHapticRef.current = false;
    }
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    const shouldTrigger =
      lockedAxisRef.current === 'horizontal' && Math.abs(offsetX) >= SWIPE_TRIGGER_PX;
    resetSwipe();
    if (shouldTrigger) {
      onReply();
    }
  };

  const progress = Math.min(1, Math.abs(offsetX) / SWIPE_TRIGGER_PX);
  const showRightBadge = offsetX < -4;
  const showLeftBadge = offsetX > 4;

  return (
    <div
      id={`msg-${messageId}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={resetSwipe}
      onDoubleClick={onDoubleClick}
      style={{ touchAction: 'pan-y' }}
      className={`relative w-full max-w-full min-w-0 select-text ${highlighted ? 'msg-highlight-pulse rounded-2xl' : ''} ${className}`}
    >
      {showLeftBadge && (
        <div
          aria-hidden="true"
          style={{
            opacity: progress,
            transform: `translateY(-50%) scale(${0.65 + progress * 0.4})`,
          }}
          className={`pointer-events-none absolute left-1.5 top-1/2 z-10 w-8 h-8 rounded-full grid place-items-center shadow-sm transition-colors ${
            progress >= 1
              ? 'bg-primary text-primary-foreground'
              : 'bg-card/90 text-muted-foreground border border-border'
          }`}
        >
          <Reply className="w-4 h-4" />
        </div>
      )}

      {showRightBadge && (
        <div
          aria-hidden="true"
          style={{
            opacity: progress,
            transform: `translateY(-50%) scale(${0.65 + progress * 0.4})`,
          }}
          className={`pointer-events-none absolute right-1.5 top-1/2 z-10 w-8 h-8 rounded-full grid place-items-center shadow-sm transition-colors ${
            progress >= 1
              ? 'bg-primary text-primary-foreground'
              : 'bg-card/90 text-muted-foreground border border-border'
          }`}
        >
          <Reply className="w-4 h-4" />
        </div>
      )}

      <div
        className={`w-full max-w-full min-w-0 flex flex-col ${mine ? 'items-end' : 'items-start'}`}
        style={{
          transform: offsetX !== 0 ? `translate3d(${offsetX}px, 0, 0)` : undefined,
          transition: dragging ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        {children}
      </div>
    </div>
  );
};
