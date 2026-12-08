import React from 'react';

interface ShimmerBlockProps {
  className?: string;
}

export const ShimmerBlock: React.FC<ShimmerBlockProps> = ({ className = '' }) => (
  <div aria-hidden="true" className={`airhub-shimmer rounded-xl ${className}`} />
);

export const ChatListShimmer: React.FC<{ count?: number }> = ({ count = 7 }) => (
  <div className="flex-1 overflow-hidden p-3 space-y-2.5" aria-busy="true" aria-label="Loading conversations">
    <div className="flex items-center gap-2 pb-1">
      <ShimmerBlock className="h-9 flex-1 rounded-full" />
    </div>
    <div className="flex items-center gap-1.5 pb-1">
      <ShimmerBlock className="h-7 w-12 rounded-full" />
      <ShimmerBlock className="h-7 w-16 rounded-full" />
      <ShimmerBlock className="h-7 w-14 rounded-full" />
      <ShimmerBlock className="h-7 w-16 rounded-full" />
    </div>
    {Array.from({ length: count }).map((_, i) => (
      <div
        key={i}
        className="flex items-center gap-3 p-2.5 rounded-2xl bg-secondary/35 border border-border/30"
      >
        <ShimmerBlock className="w-12 h-12 rounded-full shrink-0" />
        <div className="flex-1 min-w-0 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <ShimmerBlock className="h-3.5 w-32 rounded-md" />
            <ShimmerBlock className="h-3 w-10 rounded-md" />
          </div>
          <ShimmerBlock className="h-3 w-4/5 rounded-md" />
        </div>
      </div>
    ))}
  </div>
);

export const ChatThreadShimmer: React.FC = () => (
  <div className="flex-1 flex flex-col min-w-0 h-full bg-background/80 relative overflow-hidden" aria-busy="true" aria-label="Loading chat room">
    <div className="chat-doodle-bg" />
    <div className="relative z-10 px-4 py-3 border-b border-border/70 bg-card/90 backdrop-blur-xl flex items-center gap-3">
      <ShimmerBlock className="w-10 h-10 rounded-full shrink-0" />
      <div className="flex-1 space-y-2">
        <ShimmerBlock className="h-4 w-36 rounded-md" />
        <ShimmerBlock className="h-3 w-24 rounded-md" />
      </div>
      <ShimmerBlock className="w-9 h-9 rounded-full" />
      <ShimmerBlock className="w-9 h-9 rounded-full" />
    </div>

    <div className="relative z-10 flex-1 p-4 sm:p-6 space-y-4 overflow-hidden">
      <div className="flex justify-center">
        <ShimmerBlock className="h-6 w-20 rounded-lg" />
      </div>
      <div className="flex flex-col items-start gap-1.5">
        <ShimmerBlock className="h-14 w-56 sm:w-72 rounded-2xl rounded-tl-sm" />
        <ShimmerBlock className="h-10 w-40 rounded-2xl" />
      </div>
      <div className="flex flex-col items-end gap-1.5">
        <ShimmerBlock className="h-16 w-60 sm:w-80 rounded-2xl rounded-tr-sm" />
        <ShimmerBlock className="h-9 w-36 rounded-2xl" />
      </div>
      <div className="flex flex-col items-start gap-1.5">
        <ShimmerBlock className="h-28 w-56 sm:w-64 rounded-2xl rounded-tl-sm" />
      </div>
      <div className="flex flex-col items-end gap-1.5">
        <ShimmerBlock className="h-12 w-48 sm:w-64 rounded-2xl rounded-tr-sm" />
      </div>
    </div>

    <div className="relative z-10 px-3 py-2.5 flex items-center gap-2">
      <ShimmerBlock className="h-12 flex-1 rounded-full" />
      <ShimmerBlock className="h-12 w-12 rounded-full shrink-0" />
    </div>
  </div>
);

export const FeedListShimmer: React.FC<{ count?: number }> = ({ count = 5 }) => (
  <div className="flex-1 p-4 space-y-3 overflow-hidden" aria-busy="true" aria-label="Loading view">
    <div className="flex items-center justify-between gap-3 pb-1">
      <ShimmerBlock className="h-6 w-36 rounded-lg" />
      <ShimmerBlock className="h-9 w-24 rounded-full" />
    </div>
    {Array.from({ length: count }).map((_, i) => (
      <div
        key={i}
        className="rounded-2xl border border-border/50 bg-card/80 p-3.5 flex items-center gap-3"
      >
        <ShimmerBlock className="w-11 h-11 rounded-2xl shrink-0" />
        <div className="flex-1 space-y-2">
          <ShimmerBlock className="h-4 w-44 rounded-md" />
          <ShimmerBlock className="h-3 w-3/4 rounded-md" />
        </div>
        <ShimmerBlock className="w-8 h-8 rounded-full shrink-0" />
      </div>
    ))}
  </div>
);

export const AppShellShimmer: React.FC = () => (
  <div className="h-[100dvh] flex bg-background text-foreground overflow-hidden" aria-busy="true" aria-label="Starting AirHub">
    {/* Desktop rail shimmer */}
    <aside className="hidden md:flex w-[68px] shrink-0 bg-rail border-r border-border flex-col items-center justify-between py-4 px-2">
      <div className="flex flex-col items-center gap-3">
        <ShimmerBlock className="w-10 h-10 rounded-xl" />
        <ShimmerBlock className="w-11 h-11 rounded-2xl" />
        <ShimmerBlock className="w-11 h-11 rounded-2xl" />
        <ShimmerBlock className="w-11 h-11 rounded-2xl" />
        <ShimmerBlock className="w-11 h-11 rounded-2xl" />
      </div>
      <div className="flex flex-col items-center gap-2.5">
        <ShimmerBlock className="w-10 h-10 rounded-2xl" />
        <ShimmerBlock className="w-10 h-10 rounded-2xl" />
        <ShimmerBlock className="w-9 h-9 rounded-full" />
      </div>
    </aside>

    {/* Master list column shimmer */}
    <aside className="flex w-full md:w-[372px] lg:w-[390px] border-r border-border flex-col bg-card shrink-0">
      <div className="px-4 py-3.5 border-b border-border/70 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <ShimmerBlock className="w-7 h-7 rounded-lg" />
          <ShimmerBlock className="h-6 w-24 rounded-lg" />
        </div>
        <div className="flex items-center gap-1.5">
          <ShimmerBlock className="w-9 h-9 rounded-full" />
          <ShimmerBlock className="w-9 h-9 rounded-full" />
          <ShimmerBlock className="w-9 h-9 rounded-full" />
        </div>
      </div>
      <ChatListShimmer count={8} />
    </aside>

    {/* Workspace shimmer */}
    <main className="hidden md:flex flex-1 min-w-0 h-full">
      <ChatThreadShimmer />
    </main>
  </div>
);

export const MediaTransferShimmer: React.FC<{
  label: string;
  sizeLabel?: string;
  pct: number;
  variant?: 'image' | 'video' | 'gif';
}> = ({ label, sizeLabel, pct, variant = 'image' }) => (
  <div
    className={`relative overflow-hidden rounded-xl border border-black/10 dark:border-white/10 ${
      variant === 'gif'
        ? 'w-[224px] h-[160px]'
        : variant === 'video'
        ? 'w-[238px] sm:w-[270px] h-40'
        : 'w-[238px] sm:w-[270px] h-44'
    } p-3 flex flex-col justify-between airhub-shimmer`}
  >
    <div className="flex items-center justify-between gap-2 relative z-10">
      <span className="inline-flex items-center gap-1.5 rounded-full bg-black/55 backdrop-blur-md px-2.5 py-1 text-[10.5px] font-semibold text-white shadow-xs">
        <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
        <span className="font-mono tabular-nums">{pct}%</span>
      </span>
      <span className="rounded-full bg-black/45 backdrop-blur-md px-2 py-0.5 text-[10px] font-medium text-white/90 uppercase tracking-wider">
        {variant === 'gif' ? 'GIF' : 'E2EE'}
      </span>
    </div>

    <div className="relative z-10 space-y-1.5 bg-black/55 backdrop-blur-md rounded-xl p-2 text-white">
      <div className="flex items-center justify-between gap-2 text-[10.5px]">
        <span className="truncate font-medium">{label}</span>
        {sizeLabel && <span className="font-mono tabular-nums shrink-0 opacity-85">{sizeLabel}</span>}
      </div>
      <div className="h-1.5 w-full rounded-full bg-white/20 overflow-hidden">
        <div
          className="h-full rounded-full bg-gradient-to-r from-emerald-400 via-teal-300 to-white transition-[width] duration-200"
          style={{ width: `${Math.max(4, Math.min(100, pct))}%` }}
        />
      </div>
    </div>
  </div>
);
