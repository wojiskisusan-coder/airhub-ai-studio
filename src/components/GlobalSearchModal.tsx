import React, { useMemo, useState } from 'react';
import {
  Briefcase,
  Globe,
  Loader2,
  MessageCircle,
  Phone,
  Search,
  Sparkles,
  Users,
  Video,
} from 'lucide-react';
import { toast } from 'sonner';
import { ConversationDoc, GroupDoc, UserPublicProfile } from '../types/chat';
import { makeConversationId } from '../lib/firebase';
import {
  getConversationAccessState,
  joinPublicCommunity,
  lookupUserByUidOrHandle,
} from '../lib/realtimeClient';
import { VerifiedBadge } from './VerifiedBadge';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';

interface GlobalSearchModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentUser: UserPublicProfile;
  allUsers: UserPublicProfile[];
  conversations?: ConversationDoc[];
  publicCommunities: GroupDoc[];
  onlineAccounts: string[];
  onStartChat: (user: UserPublicProfile) => void;
  onStartCall: (user: UserPublicProfile, mode: 'audio' | 'video') => void;
  onOpenGroup: (group: GroupDoc) => void;
}

type SearchFilter = 'all' | 'verified' | 'professionals' | 'communities' | 'online';

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({
  open,
  onOpenChange,
  currentUser,
  allUsers,
  conversations = [],
  publicCommunities,
  onlineAccounts,
  onStartChat,
  onStartCall,
  onOpenGroup,
}) => {
  const [queryText, setQueryText] = useState('');
  const [filter, setFilter] = useState<SearchFilter>('all');
  const [uidLookupResult, setUidLookupResult] = useState<UserPublicProfile | null>(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [joiningGroupId, setJoiningGroupId] = useState<string | null>(null);

  const combinedUsers = useMemo(() => {
    const byUid = new Map<string, UserPublicProfile>();
    for (const u of allUsers) {
      if (u.uid !== currentUser.uid) byUid.set(u.uid, u);
    }
    if (uidLookupResult && uidLookupResult.uid !== currentUser.uid) {
      byUid.set(uidLookupResult.uid, uidLookupResult);
    }
    return Array.from(byUid.values());
  }, [allUsers, uidLookupResult, currentUser.uid]);

  const matchingUsers = useMemo(() => {
    if (filter === 'communities') return [];
    const q = queryText.trim().toLowerCase();
    return combinedUsers
      .filter((u) => {
        if (filter === 'verified' && (!u.verifiedBadge || u.verifiedBadge === 'none')) {
          return false;
        }
        if (filter === 'professionals' && u.accountType !== 'hybrid' && u.accountType !== 'enterprise') {
          return false;
        }
        if (filter === 'online' && !onlineAccounts.includes(u.uid)) {
          return false;
        }
        if (!q) return true;
        const skillText = (u.skills || []).join(' ').toLowerCase();
        return (
          u.displayName.toLowerCase().includes(q) ||
          u.handle.toLowerCase().includes(q) ||
          u.uid.toLowerCase().includes(q) ||
          (u.role || '').toLowerCase().includes(q) ||
          (u.company || '').toLowerCase().includes(q) ||
          (u.industry || '').toLowerCase().includes(q) ||
          (u.location || '').toLowerCase().includes(q) ||
          skillText.includes(q) ||
          (u.verifiedBadge || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const aOnline = onlineAccounts.includes(a.uid) ? 1 : 0;
        const bOnline = onlineAccounts.includes(b.uid) ? 1 : 0;
        if (bOnline !== aOnline) return bOnline - aOnline;
        const rank = (t?: string) => (t === 'gold' ? 3 : t === 'silver' ? 2 : t === 'blue' ? 1 : 0);
        return rank(b.verifiedBadge) - rank(a.verifiedBadge) || a.displayName.localeCompare(b.displayName);
      });
  }, [combinedUsers, filter, queryText, onlineAccounts]);

  const matchingCommunities = useMemo(() => {
    if (filter !== 'all' && filter !== 'communities') return [];
    const q = queryText.trim().toLowerCase();
    return publicCommunities
      .filter((g) => {
        if (!q) return true;
        return (
          g.name.toLowerCase().includes(q) ||
          (g.description || '').toLowerCase().includes(q) ||
          (g.category || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.memberIds.length - a.memberIds.length);
  }, [publicCommunities, filter, queryText]);

  const handleDirectLookup = async () => {
    const raw = queryText.trim();
    if (!raw) return;
    setLookingUp(true);
    try {
      const found = await lookupUserByUidOrHandle(raw);
      if (found && found.uid !== currentUser.uid) {
        setUidLookupResult(found);
      } else if (found && found.uid === currentUser.uid) {
        toast.info('That is your own AirHub account');
      } else {
        toast.info('No account found with that exact @handle or UID');
      }
    } catch {
      toast.error('Lookup failed');
    } finally {
      setLookingUp(false);
    }
  };

  const handleJoinAndOpen = async (group: GroupDoc) => {
    const isMember = group.memberIds.includes(currentUser.uid);
    if (isMember) {
      onOpenGroup(group);
      onOpenChange(false);
      return;
    }
    setJoiningGroupId(group.id);
    try {
      await joinPublicCommunity(group.id, currentUser.uid);
      toast.success(`Joined ${group.name}`);
      onOpenGroup({ ...group, memberIds: [...group.memberIds, currentUser.uid] });
      onOpenChange(false);
    } catch {
      toast.error('Unable to join community');
    } finally {
      setJoiningGroupId(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[88vh] flex flex-col bg-card border-border p-0 overflow-hidden">
        <DialogHeader className="px-5 py-4 border-b border-border/60 shrink-0">
          <DialogTitle className="flex items-center gap-2 text-base">
            <Globe className="w-5 h-5 text-primary" />
            <span>Global Directory &amp; Community Search</span>
          </DialogTitle>
        </DialogHeader>

        <div className="p-4 sm:p-5 space-y-3 border-b border-border/50 shrink-0">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                autoFocus
                value={queryText}
                onChange={(e) => setQueryText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleDirectLookup();
                  }
                }}
                placeholder="Find person by @handle or UID, or search communities…"
                className="pl-9 h-11"
              />
            </div>
            {queryText.trim() && (
              <Button
                type="button"
                variant="outline"
                className="h-11 shrink-0"
                disabled={lookingUp}
                onClick={() => void handleDirectLookup()}
              >
                {lookingUp ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Find User'}
              </Button>
            )}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'verified', label: 'Verified' },
                { id: 'professionals', label: 'Hybrid Pros' },
                { id: 'communities', label: 'Communities' },
                { id: 'online', label: 'Online Now' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`min-h-[38px] px-3 rounded-xl text-xs font-medium shrink-0 cursor-pointer transition-colors ${
                  filter === tab.id
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-secondary/70 text-foreground hover:bg-secondary'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto scrollbar-thin p-4 sm:p-5 space-y-5">
          {matchingCommunities.length > 0 && (
            <section className="space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-primary" />
                <span>Public Communities · {matchingCommunities.length}</span>
              </div>
              <div className="grid grid-cols-1 gap-2">
                {matchingCommunities.map((comm) => {
                  const isMember = comm.memberIds.includes(currentUser.uid);
                  return (
                    <div
                      key={comm.id}
                      className="rounded-2xl bg-secondary/50 border border-border/80 p-3 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar className="w-11 h-11 ring-2 ring-primary/20 shrink-0">
                          {comm.photoUrl && <AvatarImage src={comm.photoUrl} alt={comm.name} />}
                          <AvatarFallback
                            className="font-bold text-white"
                            style={{ backgroundColor: comm.accentColor }}
                          >
                            {comm.name.charAt(0).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <div className="font-semibold text-sm truncate">{comm.name}</div>
                          <div className="text-xs text-muted-foreground truncate">
                            {comm.category || 'Community'} · {comm.memberIds.length} member
                            {comm.memberIds.length === 1 ? '' : 's'}
                          </div>
                          {comm.description && (
                            <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                              {comm.description}
                            </p>
                          )}
                        </div>
                      </div>
                      <Button
                        size="sm"
                        className={`min-h-[40px] shrink-0 ${
                          isMember ? '' : 'bg-primary hover:bg-primary/90 text-primary-foreground'
                        }`}
                        variant={isMember ? 'outline' : 'default'}
                        disabled={joiningGroupId === comm.id}
                        onClick={() => void handleJoinAndOpen(comm)}
                      >
                        {joiningGroupId === comm.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : isMember ? (
                          'Open'
                        ) : (
                          'Join'
                        )}
                      </Button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {matchingUsers.length > 0 && (
            <section className="space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-primary" />
                <span>Contacts &amp; Lookup Results · {matchingUsers.length}</span>
              </div>
              <div className="grid grid-cols-1 gap-2">
                {matchingUsers.map((person) => {
                  const isOnline = onlineAccounts.includes(person.uid);
                  const isPro =
                    person.accountType === 'hybrid' || person.accountType === 'enterprise';
                  const convId = makeConversationId(currentUser.uid, person.uid);
                  const conv = conversations.find((c) => c.id === convId);
                  const access = getConversationAccessState(
                    conv,
                    currentUser.uid,
                    Boolean(currentUser.isGuest),
                    person
                  );
                  return (
                    <div
                      key={person.uid}
                      className="rounded-2xl bg-secondary/50 border border-border/80 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="relative shrink-0">
                          <Avatar className="w-11 h-11 ring-2 ring-primary/20">
                            {person.avatarUrl && (
                              <AvatarImage src={person.avatarUrl} alt={person.displayName} />
                            )}
                            <AvatarFallback
                              className="text-white font-semibold"
                              style={{ backgroundColor: person.accentColor }}
                            >
                              {person.displayName.charAt(0).toUpperCase()}
                            </AvatarFallback>
                          </Avatar>
                          <span
                            className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-card ${
                              isOnline ? 'bg-success' : 'bg-muted-foreground/40'
                            }`}
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-semibold text-sm truncate">
                              {person.displayName}
                            </span>
                            <VerifiedBadge
                              tier={person.verifiedBadge}
                              perks={person.badgePerks}
                              size="sm"
                              interactive
                            />
                            {isPro && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-primary">
                                <Briefcase className="w-3 h-3" />
                                Hybrid Pro
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-muted-foreground truncate">
                            {person.handle}
                            {person.role ? ` · ${person.role}` : ''}
                            {person.company ? ` @ ${person.company}` : ''}
                            {person.location ? ` · ${person.location}` : ''}
                          </div>
                          {access.isUnverified && (
                            <p className="text-[11px] text-amber-600 dark:text-amber-400 font-medium mt-0.5">
                              {access.isPendingOutgoing
                                ? 'Request sent · Unverified'
                                : access.isPendingIncoming
                                ? 'Incoming message request · Unverified'
                                : 'Unverified · Request required before chatting/calling'}
                            </p>
                          )}
                          {person.skills && person.skills.length > 0 && (
                            <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                              {person.skills.slice(0, 4).join(' · ')}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                        <Button
                          size="sm"
                          className="min-h-[40px] bg-primary hover:bg-primary/90 text-primary-foreground"
                          onClick={() => {
                            onStartChat(person);
                            onOpenChange(false);
                          }}
                        >
                          <MessageCircle className="w-4 h-4 mr-1" />
                          {access.canSendMessages ? 'Chat' : 'Request'}
                        </Button>
                        <Button
                          size="icon"
                          variant="outline"
                          className="h-10 w-10"
                          disabled={!access.canCall}
                          title={access.canCall ? 'Voice call' : 'Accept message request first'}
                          onClick={() => {
                            onStartCall(person, 'audio');
                            onOpenChange(false);
                          }}
                        >
                          <Phone className="w-4 h-4" />
                        </Button>
                        <Button
                          size="icon"
                          variant="outline"
                          className="h-10 w-10"
                          disabled={!access.canCall}
                          title={access.canCall ? 'Video call' : 'Accept message request first'}
                          onClick={() => {
                            onStartCall(person, 'video');
                            onOpenChange(false);
                          }}
                        >
                          <Video className="w-4 h-4" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {matchingUsers.length === 0 && matchingCommunities.length === 0 && (
            <div className="py-12 text-center text-sm text-muted-foreground">
              Enter someone&apos;s exact <span className="font-mono">@handle</span> or UID above and press Enter or &ldquo;Find User&rdquo;.
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};
