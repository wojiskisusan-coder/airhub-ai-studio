import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
  Delete,
  Grid3X3,
  Heart,
  Loader2,
  Phone,
  PhoneCall,
  Search,
  Users,
  Video,
} from 'lucide-react';
import { toast } from 'sonner';
import { CallSessionDoc, UserPublicProfile } from '../types/chat';
import { lookupUserByUidOrHandle } from '../lib/realtimeClient';
import { VerifiedBadge } from './VerifiedBadge';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';

interface CallsViewProps {
  currentUser: UserPublicProfile;
  calls: CallSessionDoc[];
  contacts: UserPublicProfile[];
  onStartCall: (peer: UserPublicProfile, mode: 'audio' | 'video') => void;
  onStartGroupCallModal: () => void;
  mode?: 'sidebar' | 'workspace';
}

function formatCallDate(ms: number): string {
  if (!ms) return 'Recent';
  const d = new Date(ms);
  const now = new Date();
  const isToday = d.toDateString() === now.toDateString();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const timeStr = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (isToday) return `Today, ${timeStr}`;
  if (d.toDateString() === yesterday.toDateString()) return `Yesterday, ${timeStr}`;
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${timeStr}`;
}

export const CallsView: React.FC<CallsViewProps> = ({
  currentUser,
  calls,
  contacts,
  onStartCall,
  onStartGroupCallModal,
  mode = 'sidebar',
}) => {
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerSearch, setPickerSearch] = useState('');
  const [keypadOpen, setKeypadOpen] = useState(false);
  const [dialInput, setDialInput] = useState('');
  const [remoteDialMatch, setRemoteDialMatch] = useState<UserPublicProfile | null>(null);
  const [dialLookingUp, setDialLookingUp] = useState(false);

  const recentCalls = useMemo(() => {
    const byId = new Map<string, CallSessionDoc>();
    for (const c of calls) {
      byId.set(c.id, c);
    }

    return Array.from(byId.values())
      .sort(
        (a, b) =>
          (b.createdAt?.toMillis?.() || b.updatedAt?.toMillis?.() || 0) -
          (a.createdAt?.toMillis?.() || a.updatedAt?.toMillis?.() || 0)
      )
      .map((c) => {
        const isOutgoing = c.callerId === currentUser.uid;
        const otherId = isOutgoing
          ? c.calleeId
          : c.callerId;
        const peer = contacts.find((u) => u.uid === otherId) || null;
        const missed =
          !isOutgoing &&
          c.status === 'ended' &&
          !(c.activeParticipantIds || []).includes(currentUser.uid);

        const title = c.groupName || peer?.displayName || 'Encrypted Call';
        const timeMs = c.createdAt?.toMillis?.() || c.updatedAt?.toMillis?.() || 0;
        return {
          call: c,
          peer,
          title,
          isOutgoing,
          missed,
          timeMs,
          isFavorite: Boolean(peer?.verifiedBadge && peer.verifiedBadge !== 'none'),
        };
      })
      .filter((item) => (!favoritesOnly ? true : item.isFavorite));
  }, [calls, contacts, currentUser.uid, favoritesOnly]);

  const filteredContacts = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return contacts
      .filter((c) => c.uid !== currentUser.uid)
      .filter((c) =>
        !q
          ? true
          : c.displayName.toLowerCase().includes(q) ||
            c.handle.toLowerCase().includes(q)
      );
  }, [contacts, currentUser.uid, pickerSearch]);

  const matchedDialContact = useMemo(() => {
    const q = dialInput.trim().replace(/^@/, '').toLowerCase();
    if (!q) return null;
    const local =
      contacts.find(
        (c) =>
          c.handle.replace(/^@/, '').toLowerCase() === q ||
          c.uid.toLowerCase() === q ||
          c.displayName.toLowerCase().includes(q)
      ) || null;
    if (local) return local;
    if (
      remoteDialMatch &&
      remoteDialMatch.uid !== currentUser.uid &&
      (remoteDialMatch.handle.replace(/^@/, '').toLowerCase() === q ||
        remoteDialMatch.uid.toLowerCase() === q)
    ) {
      return remoteDialMatch;
    }
    return null;
  }, [contacts, dialInput, remoteDialMatch, currentUser.uid]);

  const handleDialLookup = async () => {
    const q = dialInput.trim();
    if (!q) return;
    setDialLookingUp(true);
    try {
      const found = await lookupUserByUidOrHandle(q);
      if (found && found.uid !== currentUser.uid) {
        setRemoteDialMatch(found);
      } else {
        toast.info('No account found with that @handle or UID');
      }
    } catch {
      toast.error('Lookup failed');
    } finally {
      setDialLookingUp(false);
    }
  };

  const handleScheduleLink = async () => {
    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'https://air-hub-chats.vercel.app';
    const invite = `${origin}/?u=${encodeURIComponent(currentUser.handle.replace(/^@/, ''))}`;
    try {
      await navigator.clipboard.writeText(invite);
      toast.success('Call invite link copied to clipboard');
    } catch {
      toast.error('Unable to copy invite link');
    }
  };

  const quickActions = (
    <div className="grid grid-cols-4 gap-2 py-1">
      {[
        {
          id: 'call',
          label: 'Call',
          icon: Phone,
          active: false,
          onClick: () => setPickerOpen(true),
        },
        {
          id: 'schedule',
          label: 'Invite',
          icon: Calendar,
          active: false,
          onClick: () => void handleScheduleLink(),
        },
        {
          id: 'keypad',
          label: 'Keypad',
          icon: Grid3X3,
          active: false,
          onClick: () => setKeypadOpen(true),
        },
        {
          id: 'favorites',
          label: 'Favorites',
          icon: Heart,
          active: favoritesOnly,
          onClick: () => setFavoritesOnly((v) => !v),
        },
      ].map((act) => {
        const Icon = act.icon;
        return (
          <button
            key={act.id}
            type="button"
            onClick={act.onClick}
            className="flex flex-col items-center gap-1.5 cursor-pointer group"
          >
            <span
              className={`w-12 h-12 rounded-full grid place-items-center transition-colors ${
                act.active
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-secondary text-foreground group-hover:bg-accent'
              }`}
            >
              <Icon className="w-5 h-5" />
            </span>
            <span className="text-[11px] font-medium text-muted-foreground group-hover:text-foreground">
              {act.label}
            </span>
          </button>
        );
      })}
    </div>
  );

  const renderDialogs = () => (
    <>
      {/* New Call Contact Picker */}
      <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
        <DialogContent className="max-w-md p-0 overflow-hidden rounded-3xl bg-card border-border">
          <DialogHeader className="px-5 pt-5 pb-3 border-b border-border/70">
            <DialogTitle className="flex items-center justify-between gap-2 text-base font-bold">
              <span className="flex items-center gap-2">
                <PhoneCall className="w-5 h-5 text-primary" />
                <span>Start Encrypted Call</span>
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 rounded-full text-xs"
                onClick={() => {
                  setPickerOpen(false);
                  onStartGroupCallModal();
                }}
              >
                <Users className="w-3.5 h-3.5 mr-1" /> Group
              </Button>
            </DialogTitle>
            <div className="relative mt-2">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={pickerSearch}
                onChange={(e) => setPickerSearch(e.target.value)}
                placeholder="Search contacts…"
                className="pl-9 h-10 rounded-full bg-secondary/70 border-0"
              />
            </div>
          </DialogHeader>

          <div className="max-h-80 overflow-y-auto scrollbar-thin p-3 space-y-1">
            {filteredContacts.length === 0 ? (
              <p className="text-center text-xs text-muted-foreground py-8">No contacts match.</p>
            ) : (
              filteredContacts.map((peer) => (
                <div
                  key={peer.uid}
                  className="min-h-[56px] rounded-2xl px-2.5 py-2 hover:bg-secondary/60 flex items-center gap-3"
                >
                  <Avatar className="w-10 h-10 shrink-0">
                    {peer.avatarUrl && <AvatarImage src={peer.avatarUrl} alt={peer.displayName} />}
                    <AvatarFallback
                      className="text-white font-semibold"
                      style={{ backgroundColor: peer.accentColor }}
                    >
                      {peer.displayName.charAt(0).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1">
                      <span className="font-semibold text-sm truncate">{peer.displayName}</span>
                      <VerifiedBadge tier={peer.verifiedBadge} size="xs" />
                    </div>
                    <p className="text-xs text-muted-foreground truncate">{peer.handle}</p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-9 w-9 rounded-full text-primary"
                      onClick={() => {
                        setPickerOpen(false);
                        onStartCall(peer, 'audio');
                      }}
                      title="Voice call"
                    >
                      <Phone className="w-4 h-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-9 w-9 rounded-full text-primary"
                      onClick={() => {
                        setPickerOpen(false);
                        onStartCall(peer, 'video');
                      }}
                      title="Video call"
                    >
                      <Video className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Interactive Handle / UID Dialer Keypad */}
      <Dialog open={keypadOpen} onOpenChange={setKeypadOpen}>
        <DialogContent className="max-w-sm p-5 rounded-3xl bg-card border-border space-y-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold">
              <Grid3X3 className="w-5 h-5 text-primary" />
              <span>Quick Dialer</span>
            </DialogTitle>
          </DialogHeader>

          <div className="flex items-center gap-2">
            <Input
              value={dialInput}
              onChange={(e) => {
                setDialInput(e.target.value);
                setRemoteDialMatch(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleDialLookup();
                }
              }}
              placeholder="Enter @handle, name, or UID"
              className="h-11 rounded-full bg-secondary/70 border-0 px-4 text-center font-medium"
            />
            {dialInput && !matchedDialContact && (
              <Button
                type="button"
                size="icon"
                variant="outline"
                disabled={dialLookingUp}
                className="h-10 w-10 rounded-full shrink-0"
                onClick={() => void handleDialLookup()}
                title="Find by exact @handle or UID"
              >
                {dialLookingUp ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Search className="w-4 h-4" />
                )}
              </Button>
            )}
            {dialInput && (
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="h-10 w-10 rounded-full shrink-0"
                onClick={() => {
                  setDialInput((v) => v.slice(0, -1));
                  setRemoteDialMatch(null);
                }}
              >
                <Delete className="w-4 h-4" />
              </Button>
            )}
          </div>

          {matchedDialContact ? (
            <div className="rounded-2xl bg-secondary/60 border border-border p-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Avatar className="w-10 h-10 shrink-0">
                  {matchedDialContact.avatarUrl && (
                    <AvatarImage
                      src={matchedDialContact.avatarUrl}
                      alt={matchedDialContact.displayName}
                    />
                  )}
                  <AvatarFallback
                    className="text-white font-semibold"
                    style={{ backgroundColor: matchedDialContact.accentColor }}
                  >
                    {matchedDialContact.displayName.charAt(0).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0">
                  <div className="flex items-center gap-1">
                    <span className="font-semibold text-sm truncate">
                      {matchedDialContact.displayName}
                    </span>
                    <VerifiedBadge tier={matchedDialContact.verifiedBadge} size="xs" />
                  </div>
                  <p className="text-xs text-muted-foreground truncate">
                    {matchedDialContact.handle}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <Button
                  size="icon"
                  className="h-9 w-9 rounded-full bg-primary text-primary-foreground"
                  onClick={() => {
                    setKeypadOpen(false);
                    onStartCall(matchedDialContact, 'audio');
                  }}
                >
                  <Phone className="w-4 h-4" />
                </Button>
                <Button
                  size="icon"
                  variant="secondary"
                  className="h-9 w-9 rounded-full"
                  onClick={() => {
                    setKeypadOpen(false);
                    onStartCall(matchedDialContact, 'video');
                  }}
                >
                  <Video className="w-4 h-4" />
                </Button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2 pt-1">
              {contacts.slice(0, 6).map((c) => (
                <button
                  key={c.uid}
                  type="button"
                  onClick={() => setDialInput(c.handle)}
                  className="rounded-2xl bg-secondary/50 hover:bg-secondary p-2.5 text-center transition-colors cursor-pointer"
                >
                  <Avatar className="w-9 h-9 mx-auto">
                    {c.avatarUrl && <AvatarImage src={c.avatarUrl} alt={c.displayName} />}
                    <AvatarFallback
                      className="text-white text-xs font-semibold"
                      style={{ backgroundColor: c.accentColor }}
                    >
                      {c.displayName.charAt(0).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <p className="text-[11px] font-medium truncate mt-1.5">
                    {c.displayName.split(' ')[0]}
                  </p>
                </button>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );

  if (mode === 'workspace') {
    return (
      <div className="flex-1 h-full overflow-y-auto scrollbar-thin bg-background p-6 lg:p-10">
        <div className="max-w-3xl mx-auto space-y-6">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-2xl font-bold tracking-tight">Calls &amp; Quick Dial</h2>
              <p className="text-sm text-muted-foreground mt-1">
                End-to-end encrypted WebRTC voice, video, and multi-participant calls.
              </p>
            </div>
            <Button
              type="button"
              className="h-10 rounded-full bg-primary text-primary-foreground px-5"
              onClick={() => setPickerOpen(true)}
            >
              <PhoneCall className="w-4 h-4 mr-1.5" /> New Call
            </Button>
          </div>

          <div className="rounded-3xl bg-card border border-border p-5">{quickActions}</div>

          <div className="rounded-3xl bg-card border border-border p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold uppercase tracking-wider text-muted-foreground">
                {favoritesOnly ? 'Verified Favorites' : 'Recent Call History'}
              </h3>
              <span className="text-xs text-muted-foreground tabular-nums">
                {recentCalls.length} sessions
              </span>
            </div>

            {recentCalls.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <Phone className="w-8 h-8 text-primary mx-auto opacity-80" />
                <p className="text-sm font-semibold">No recent calls yet</p>
                <p className="text-xs text-muted-foreground">
                  Tap &ldquo;New Call&rdquo; or pick a contact to place an encrypted voice or video call.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-border/50">
                {recentCalls.map(({ call, peer, title, isOutgoing, missed, timeMs }) => (
                  <div
                    key={call.id}
                    className="py-3 flex items-center gap-3.5"
                  >
                    <Avatar className="w-11 h-11 shrink-0">
                      {peer?.avatarUrl && <AvatarImage src={peer.avatarUrl} alt={title} />}
                      <AvatarFallback
                        className="text-white font-semibold"
                        style={{ backgroundColor: peer?.accentColor || '#1DAB61' }}
                      >
                        {title.charAt(0).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`font-semibold text-sm truncate ${
                            missed ? 'text-destructive' : ''
                          }`}
                        >
                          {title}
                        </span>
                        {peer?.verifiedBadge && (
                          <VerifiedBadge tier={peer.verifiedBadge} size="xs" />
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground flex items-center gap-1.5 mt-0.5">
                        {isOutgoing ? (
                          <ArrowUpRight className="w-3.5 h-3.5 text-primary shrink-0" />
                        ) : (
                          <ArrowDownLeft
                            className={`w-3.5 h-3.5 shrink-0 ${
                              missed ? 'text-destructive' : 'text-primary'
                            }`}
                          />
                        )}
                        <span>
                          {missed ? 'Missed' : isOutgoing ? 'Outgoing' : 'Incoming'} ·{' '}
                          {formatCallDate(timeMs)}
                        </span>
                      </div>
                    </div>

                    {peer && (
                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-10 w-10 rounded-full"
                          onClick={() => onStartCall(peer, 'audio')}
                          title="Voice call"
                        >
                          <Phone className="w-4 h-4" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-10 w-10 rounded-full"
                          onClick={() => onStartCall(peer, 'video')}
                          title="Video call"
                        >
                          <Video className="w-4 h-4" />
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        {renderDialogs()}
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto scrollbar-thin px-3 py-3 space-y-4">
      {quickActions}

      <div className="space-y-1">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-sm font-bold">{favoritesOnly ? 'Favorites' : 'Recent'}</h3>
          {favoritesOnly && (
            <button
              type="button"
              onClick={() => setFavoritesOnly(false)}
              className="text-xs font-semibold text-primary cursor-pointer"
            >
              Show all
            </button>
          )}
        </div>

        {recentCalls.length === 0 ? (
          <div className="rounded-2xl bg-secondary/45 p-6 text-center space-y-2 mt-2">
            <Phone className="w-7 h-7 text-primary mx-auto" />
            <p className="text-sm font-semibold">No recent calls</p>
            <p className="text-xs text-muted-foreground">
              Tap Call above to start an encrypted audio or video call.
            </p>
          </div>
        ) : (
          recentCalls.map(({ call, peer, title, isOutgoing, missed, timeMs }) => (
            <div
              key={call.id}
              className="min-h-[60px] rounded-2xl px-2 py-2 hover:bg-secondary/60 flex items-center gap-3 transition-colors"
            >
              <Avatar className="w-11 h-11 shrink-0">
                {peer?.avatarUrl && <AvatarImage src={peer.avatarUrl} alt={title} />}
                <AvatarFallback
                  className="text-white font-semibold"
                  style={{ backgroundColor: peer?.accentColor || '#1DAB61' }}
                >
                  {title.charAt(0).toUpperCase()}
                </AvatarFallback>
              </Avatar>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`font-semibold text-sm truncate ${
                      missed ? 'text-destructive' : ''
                    }`}
                  >
                    {title}
                  </span>
                  {peer?.verifiedBadge && (
                    <VerifiedBadge tier={peer.verifiedBadge} size="xs" />
                  )}
                </div>
                <div className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                  {isOutgoing ? (
                    <ArrowUpRight className="w-3.5 h-3.5 text-primary shrink-0" />
                  ) : (
                    <ArrowDownLeft
                      className={`w-3.5 h-3.5 shrink-0 ${
                        missed ? 'text-destructive' : 'text-primary'
                      }`}
                    />
                  )}
                  <span className="truncate">
                    {missed ? 'Missed · ' : ''}
                    {formatCallDate(timeMs)}
                  </span>
                </div>
              </div>

              {peer && (
                <button
                  type="button"
                  onClick={() => onStartCall(peer, call.mode === 'video' ? 'video' : 'audio')}
                  className="w-10 h-10 rounded-full hover:bg-secondary grid place-items-center text-foreground cursor-pointer shrink-0"
                  title={call.mode === 'video' ? 'Video call again' : 'Voice call again'}
                >
                  {call.mode === 'video' ? (
                    <Video className="w-4 h-4" />
                  ) : (
                    <Phone className="w-4 h-4" />
                  )}
                </button>
              )}
            </div>
          ))
        )}
      </div>

      {renderDialogs()}
    </div>
  );
};
