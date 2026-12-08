import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Loader2,
  QrCode,
  ScanLine,
  Share2,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { UserPublicProfile } from '../types/chat';
import { generateQrMatrix } from '../lib/qrCode';
import { lookupUserByUidOrHandle } from '../lib/realtimeClient';
import { VerifiedBadge } from './VerifiedBadge';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';

interface ProfileQrModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentUser: UserPublicProfile;
  allUsers: UserPublicProfile[];
  onConnectUser: (user: UserPublicProfile) => void;
}

export const ProfileQrModal: React.FC<ProfileQrModalProps> = ({
  open,
  onOpenChange,
  currentUser,
  allUsers,
  onConnectUser,
}) => {
  const [tab, setTab] = useState<'share' | 'scan'>('share');
  const [copied, setCopied] = useState(false);
  const [connectQuery, setConnectQuery] = useState('');
  const [remoteMatch, setRemoteMatch] = useState<UserPublicProfile | null>(null);
  const [searchingRemote, setSearchingRemote] = useState(false);

  const shareUrl = useMemo(() => {
    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'https://air-hub-chats.vercel.app';
    const cleanHandle = currentUser.handle.replace(/^@/, '');
    return `${origin}/?u=${encodeURIComponent(cleanHandle || currentUser.uid)}`;
  }, [currentUser.handle, currentUser.uid]);

  // Compact payload keeps QR matrix clean, high-contrast, and effortless to scan
  const qrPayload = useMemo(() => {
    const cleanHandle = currentUser.handle.replace(/^@/, '');
    const candidate = `https://air-hub-chats.vercel.app/?u=${cleanHandle}`;
    return candidate.length <= 78 ? candidate : `airhub:${currentUser.uid}`;
  }, [currentUser.handle, currentUser.uid]);

  const matrix = useMemo(() => generateQrMatrix(qrPayload), [qrPayload]);

  const cleanedQuery = useMemo(() => {
    const raw = connectQuery.trim();
    const withoutUrl = raw.includes('?u=') ? raw.split('?u=').pop() || raw : raw;
    try {
      return decodeURIComponent(withoutUrl).replace(/^airhub:/i, '').trim();
    } catch {
      return withoutUrl.replace(/^airhub:/i, '').trim();
    }
  }, [connectQuery]);

  useEffect(() => {
    if (!open || tab !== 'scan' || cleanedQuery.length < 2) {
      setRemoteMatch(null);
      setSearchingRemote(false);
      return;
    }
    let cancelled = false;
    setSearchingRemote(true);
    const timer = window.setTimeout(() => {
      void lookupUserByUidOrHandle(cleanedQuery)
        .then((found) => {
          if (!cancelled) {
            setRemoteMatch(found && found.uid !== currentUser.uid ? found : null);
          }
        })
        .catch(() => {
          if (!cancelled) setRemoteMatch(null);
        })
        .finally(() => {
          if (!cancelled) setSearchingRemote(false);
        });
    }, 320);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, tab, cleanedQuery, currentUser.uid]);

  const matchedUsers = useMemo(() => {
    const cleaned = cleanedQuery.replace(/^@/, '').toLowerCase();
    if (!cleaned) return [];
    const byUid = new Map<string, UserPublicProfile>();
    for (const u of allUsers) {
      if (u.uid === currentUser.uid) continue;
      if (
        u.handle.replace(/^@/, '').toLowerCase().includes(cleaned) ||
        u.displayName.toLowerCase().includes(cleaned) ||
        u.uid.toLowerCase().includes(cleaned)
      ) {
        byUid.set(u.uid, u);
      }
    }
    if (remoteMatch && remoteMatch.uid !== currentUser.uid) {
      byUid.set(remoteMatch.uid, remoteMatch);
    }
    return Array.from(byUid.values()).slice(0, 6);
  }, [cleanedQuery, allUsers, remoteMatch, currentUser.uid]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      toast.success('Profile link copied');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error('Unable to copy link');
    }
  };

  const handleNativeShare = async () => {
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: `${currentUser.displayName} on AirHub`,
          text: `Message ${currentUser.displayName} (${currentUser.handle}) with end-to-end encryption on AirHub`,
          url: shareUrl,
        });
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }
    await handleCopy();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md p-0 overflow-hidden bg-card border-border rounded-3xl">
        <DialogHeader className="px-5 pt-5 pb-3 border-b border-border/70">
          <DialogTitle className="flex items-center justify-between gap-2 text-base font-bold">
            <span className="flex items-center gap-2">
              <QrCode className="w-5 h-5 text-primary" />
              <span>QR Code &amp; Connect</span>
            </span>
          </DialogTitle>

          {/* Segmented Pill Toggle */}
          <div className="mt-3 grid grid-cols-2 rounded-full bg-secondary p-1">
            <button
              type="button"
              onClick={() => setTab('share')}
              className={`h-9 rounded-full text-xs font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                tab === 'share'
                  ? 'bg-card text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>My code</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('scan')}
              className={`h-9 rounded-full text-xs font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                tab === 'scan'
                  ? 'bg-card text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <ScanLine className="w-3.5 h-3.5" />
              <span>Connect by code</span>
            </button>
          </div>
        </DialogHeader>

        {tab === 'share' ? (
          <div className="p-5 space-y-5 text-center">
            <div className="relative rounded-3xl bg-secondary/60 border border-border/70 pt-10 pb-6 px-5 mt-5">
              <div className="absolute -top-7 left-1/2 -translate-x-1/2">
                <Avatar className="w-14 h-14 ring-4 ring-card shadow-md">
                  {currentUser.avatarUrl && (
                    <AvatarImage src={currentUser.avatarUrl} alt={currentUser.displayName} />
                  )}
                  <AvatarFallback
                    className="text-white font-bold text-lg"
                    style={{ backgroundColor: currentUser.accentColor }}
                  >
                    {currentUser.displayName.charAt(0).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
              </div>

              <div className="flex items-center justify-center gap-1.5">
                <h3 className="font-bold text-base truncate">{currentUser.displayName}</h3>
                <VerifiedBadge tier={currentUser.verifiedBadge} size="sm" />
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">{currentUser.handle}</p>

              {/* High-contrast crisp SVG QR Code */}
              <div className="mt-4 mx-auto w-52 h-52 rounded-2xl bg-white p-3.5 shadow-sm border border-black/10 grid place-items-center">
                <svg
                  viewBox={`0 0 ${matrix.length} ${matrix.length}`}
                  className="w-full h-full shape-rendering-crispEdges"
                  role="img"
                  aria-label={`QR code for ${currentUser.handle}`}
                >
                  <rect width={matrix.length} height={matrix.length} fill="#FFFFFF" />
                  {matrix.map((row, r) =>
                    row.map((dark, c) =>
                      dark ? (
                        <rect
                          key={`${r}-${c}`}
                          x={c}
                          y={r}
                          width={1}
                          height={1}
                          fill="#111B21"
                        />
                      ) : null
                    )
                  )}
                </svg>
              </div>

              <p className="mt-3 text-[11px] text-muted-foreground leading-relaxed max-w-xs mx-auto">
                Your contacts can scan this code or open your invite link to start an encrypted chat.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <Button
                type="button"
                variant="outline"
                className="h-11 rounded-full font-semibold"
                onClick={() => void handleCopy()}
              >
                {copied ? (
                  <Check className="w-4 h-4 mr-1.5 text-primary" />
                ) : (
                  <Copy className="w-4 h-4 mr-1.5" />
                )}
                {copied ? 'Copied' : 'Copy link'}
              </Button>
              <Button
                type="button"
                className="h-11 rounded-full font-semibold bg-primary text-primary-foreground hover:bg-primary/90"
                onClick={() => void handleNativeShare()}
              >
                <Share2 className="w-4 h-4 mr-1.5" />
                Share
              </Button>
            </div>
          </div>
        ) : (
          <div className="p-5 space-y-4">
            <div className="rounded-2xl bg-secondary/60 border border-border/70 p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                <Sparkles className="w-4 h-4 text-primary shrink-0" />
                <span>Paste invite link, @handle, or AirHub ID</span>
              </div>
              <Input
                value={connectQuery}
                onChange={(e) => setConnectQuery(e.target.value)}
                placeholder="@handle, name, or https://air-hub-chats.vercel.app/?u=…"
                className="h-11 rounded-xl bg-background"
                autoFocus
              />
            </div>

            <div className="space-y-1.5 max-h-60 overflow-y-auto scrollbar-thin">
              {connectQuery.trim().length === 0 ? (
                <p className="text-center text-xs text-muted-foreground py-8">
                  Enter someone&apos;s @handle, UID, or shared profile link to start a chat or send a request.
                </p>
              ) : searchingRemote && matchedUsers.length === 0 ? (
                <div className="flex items-center justify-center gap-2 text-xs text-muted-foreground py-8">
                  <Loader2 className="w-4 h-4 animate-spin text-primary" />
                  <span>Looking up account…</span>
                </div>
              ) : matchedUsers.length === 0 ? (
                <p className="text-center text-xs text-muted-foreground py-8">
                  No account found for that handle or UID.
                </p>
              ) : (
                matchedUsers.map((u) => (
                  <button
                    key={u.uid}
                    type="button"
                    onClick={() => {
                      onConnectUser(u);
                      onOpenChange(false);
                    }}
                    className="w-full min-h-[56px] rounded-2xl px-3 py-2 bg-secondary/50 hover:bg-secondary flex items-center gap-3 text-left transition-colors cursor-pointer"
                  >
                    <Avatar className="w-10 h-10 shrink-0">
                      {u.avatarUrl && <AvatarImage src={u.avatarUrl} alt={u.displayName} />}
                      <AvatarFallback
                        className="text-white font-semibold"
                        style={{ backgroundColor: u.accentColor }}
                      >
                        {u.displayName.charAt(0).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-sm truncate">{u.displayName}</span>
                        <VerifiedBadge tier={u.verifiedBadge} size="xs" />
                      </div>
                      <p className="text-xs text-muted-foreground truncate">
                        {u.handle}
                        {u.role ? ` · ${u.role}` : ''}
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary shrink-0">
                      <UserCheck className="w-3.5 h-3.5" />
                      <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};
