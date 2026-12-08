import React, { useMemo, useState } from 'react';
import {
  CheckCheck,
  FileText,
  Image as ImageIcon,
  Mic,
  Pin,
  Users,
  X,
} from 'lucide-react';
import {
  ConversationDoc,
  DecryptedMessage,
  GroupDoc,
  UserPublicProfile,
} from '../types/chat';
import { makeConversationId } from '../lib/firebase';
import { formatMessagePreviewText } from '../lib/gifLibrary';
import { RichEmojiText } from './RichEmojiText';
import { VerifiedBadge } from './VerifiedBadge';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import {
  AnimatedGlobeIcon,
  AnimatedMicWaveIcon,
  AnimatedPlusFabIcon,
  AnimatedSearchPulseIcon,
  AnimatedShieldLockIcon,
} from './ui/AnimatedIcons';

interface ChatListProps {
  me: UserPublicProfile;
  contacts: UserPublicProfile[];
  conversations: ConversationDoc[];
  messages: DecryptedMessage[];
  groups: GroupDoc[];
  onlineAccounts: string[];
  typingByAccount: Record<string, string | null>;
  activityByAccount?: Record<string, 'idle' | 'typing' | 'recording'>;
  unreadByPeer: Record<string, number>;
  unreadByGroup?: Record<string, number>;
  blockedUids: string[];
  activeStatusAuthorIds?: string[];
  activePeerId: string;
  activeGroupId: string;
  onSelect: (peerId: string) => void;
  onSelectGroup: (groupId: string) => void;
  onCreateGroup: () => void;
  onOpenDirectory?: () => void;
}

type FilterChip = 'all' | 'unread' | 'direct' | 'groups' | 'verified';

function formatRowTime(ms: number): string {
  if (!ms) return '';
  const d = new Date(ms);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) {
    return 'Yesterday';
  }
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export const ChatList: React.FC<ChatListProps> = ({
  me,
  contacts,
  conversations,
  messages,
  groups,
  onlineAccounts,
  typingByAccount,
  activityByAccount = {},
  unreadByPeer,
  unreadByGroup = {},
  blockedUids,
  activeStatusAuthorIds = [],
  activePeerId,
  activeGroupId,
  onSelect,
  onSelectGroup,
  onCreateGroup,
  onOpenDirectory,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterChip, setFilterChip] = useState<FilterChip>('all');
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('airhub_pinned_chats');
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  const togglePin = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setPinnedIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [id, ...prev];
      try {
        localStorage.setItem('airhub_pinned_chats', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const statusAuthorSet = useMemo(
    () => new Set(activeStatusAuthorIds),
    [activeStatusAuthorIds]
  );

  const directRows = useMemo(() => {
    const convByPeer = new Map<string, ConversationDoc>();
    for (const c of conversations) {
      const peerId = c.participantA === me.uid ? c.participantB : c.participantA;
      convByPeer.set(peerId, c);
    }

    const msgByPeer = new Map<string, DecryptedMessage>();
    for (const m of messages) {
      const peerId = m.senderId === me.uid ? m.recipientId : m.senderId;
      const existing = msgByPeer.get(peerId);
      if (!existing || m.createdAtMs > existing.createdAtMs) {
        msgByPeer.set(peerId, m);
      }
    }

    const visibleContacts = contacts.filter(
      (c) => c.uid !== me.uid && !blockedUids.includes(c.uid)
    );

    const q = searchQuery.trim().toLowerCase();

    return visibleContacts
      .map((peer) => {
        const convId = makeConversationId(me.uid, peer.uid);
        const conv = convByPeer.get(peer.uid);
        const lastMsg = msgByPeer.get(peer.uid);
        const activityMs =
          lastMsg?.createdAtMs ||
          conv?.updatedAt?.toMillis?.() ||
          peer.createdAt?.toMillis?.() ||
          0;
        const isOnline = onlineAccounts.includes(peer.uid);
        const activity =
          activityByAccount[peer.uid] && activityByAccount[peer.uid] !== 'idle'
            ? activityByAccount[peer.uid]
            : typingByAccount[peer.uid] === me.uid
            ? 'typing'
            : 'idle';
        const isTyping = activity !== 'idle';
        const unread = unreadByPeer[peer.uid] || 0;
        const pinned = pinnedIds.includes(peer.uid);
        return {
          convId,
          conv,
          peer,
          lastMsg,
          activityMs,
          isOnline,
          isTyping,
          activity,
          unread,
          pinned,
          hasConversation: Boolean(conv || lastMsg),
        };
      })
      .filter((row) => {
        if (!row.hasConversation) return false;
        if (filterChip === 'groups') return false;
        if (filterChip === 'unread' && row.unread === 0) return false;
        if (
          filterChip === 'verified' &&
          (!row.peer.verifiedBadge || row.peer.verifiedBadge === 'none')
        ) {
          return false;
        }
        if (!q) return true;
        return (
          row.peer.displayName.toLowerCase().includes(q) ||
          row.peer.handle.toLowerCase().includes(q) ||
          (row.peer.company || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        if (b.activityMs !== a.activityMs) return b.activityMs - a.activityMs;
        return a.peer.displayName.localeCompare(b.peer.displayName);
      });
  }, [
    contacts,
    conversations,
    messages,
    me.uid,
    onlineAccounts,
    typingByAccount,
    activityByAccount,
    unreadByPeer,
    blockedUids,
    pinnedIds,
    filterChip,
    searchQuery,
  ]);

  const myGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return groups
      .filter((g) => g.memberIds.includes(me.uid))
      .filter((g) => {
        if (filterChip === 'direct') return false;
        if (filterChip === 'unread' && (unreadByGroup[g.id] || 0) === 0) return false;
        if (filterChip === 'verified') return false;
        if (!q) return true;
        return (
          g.name.toLowerCase().includes(q) ||
          (g.category || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const aPin = pinnedIds.includes(a.id);
        const bPin = pinnedIds.includes(b.id);
        if (aPin !== bPin) return aPin ? -1 : 1;
        return (
          (b.updatedAt?.toMillis?.() || 0) - (a.updatedAt?.toMillis?.() || 0) ||
          a.name.localeCompare(b.name)
        );
      });
  }, [groups, me.uid, searchQuery, filterChip, pinnedIds, unreadByGroup]);

  const totalUnreadChats = useMemo(
    () =>
      Object.values(unreadByPeer).filter((n) => n > 0).length +
      Object.values(unreadByGroup).filter((n) => n > 0).length,
    [unreadByPeer, unreadByGroup]
  );

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Search Pill & Filter Chips */}
      <div className="px-3 pt-2.5 pb-2 space-y-2.5 shrink-0">
        <div className="relative flex items-center">
          <AnimatedSearchPulseIcon className="w-4 h-4 text-muted-foreground absolute left-3.5 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search or start a new chat"
            className="w-full h-10 rounded-full airhub-composer-pill pl-10 pr-9 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring/50 transition-shadow"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 w-6 h-6 rounded-full hover:bg-background/60 grid place-items-center text-muted-foreground cursor-pointer"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Filter Chips matching WhatsApp */}
        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5">
          {(
            [
              { id: 'all', label: 'All' },
              {
                id: 'unread',
                label: totalUnreadChats > 0 ? `Unread ${totalUnreadChats}` : 'Unread',
              },
              { id: 'direct', label: 'Direct' },
              { id: 'groups', label: 'Groups' },
              { id: 'verified', label: 'Verified' },
            ] as const
          ).map((chip) => {
            const active = filterChip === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => setFilterChip(chip.id)}
                className={`h-8 px-3.5 rounded-full text-xs font-semibold transition-all active:scale-95 cursor-pointer shrink-0 ${
                  active
                    ? 'bg-accent text-accent-foreground'
                    : 'bg-secondary/80 text-muted-foreground hover:text-foreground'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Unified Thread List */}
      <div className="flex-1 overflow-y-auto scrollbar-thin px-2 pb-4 space-y-0.5">
        {myGroups.length > 0 && (
          <div className="pt-1 pb-2 space-y-0.5">
            <div className="px-2.5 py-1 flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-primary" />
                Groups &amp; Rooms
              </span>
              <button
                type="button"
                onClick={onCreateGroup}
                className="text-xs font-semibold text-primary hover:underline flex items-center gap-0.5 cursor-pointer"
              >
                <AnimatedPlusFabIcon className="w-3.5 h-3.5" /> New
              </button>
            </div>

            {myGroups.map((g) => {
              const selected = activeGroupId === g.id;
              const isPinned = pinnedIds.includes(g.id);
              const groupUnread = unreadByGroup[g.id] || 0;
              const timeStr = formatRowTime(g.updatedAt?.toMillis?.() || 0);
              return (
                <div
                  key={g.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelectGroup(g.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectGroup(g.id);
                    }
                  }}
                  className={`group w-full min-h-[64px] rounded-2xl text-left px-2.5 py-2 flex items-center gap-3 transition-all active:scale-[0.985] cursor-pointer ${
                    selected
                      ? 'bg-secondary'
                      : 'hover:bg-secondary/60'
                  }`}
                >
                  <Avatar className="w-12 h-12 shrink-0">
                    {g.photoUrl && <AvatarImage src={g.photoUrl} alt={g.name} />}
                    <AvatarFallback
                      className="font-bold text-white"
                      style={{ backgroundColor: g.accentColor }}
                    >
                      {g.name.charAt(0).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[15px] truncate">{g.name}</span>
                      <span
                        className={`text-[11px] tabular-nums shrink-0 ${
                          groupUnread > 0 ? 'text-primary font-semibold' : 'text-muted-foreground'
                        }`}
                      >
                        {timeStr || `${g.memberIds.length}m`}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <div className="text-[13px] text-muted-foreground flex items-center gap-1 truncate">
                        {g.isPublic ? (
                          <AnimatedGlobeIcon className="w-3.5 h-3.5 text-primary shrink-0" />
                        ) : (
                          <AnimatedShieldLockIcon className="w-3 h-3 shrink-0" />
                        )}
                        <span className="truncate">
                          <RichEmojiText
                            text={g.lastMessagePreview || 'Encrypted room'}
                            linkify={false}
                          />
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => togglePin(g.id, e)}
                          title={isPinned ? 'Unpin room' : 'Pin room'}
                          className={`p-1 rounded-full transition-opacity cursor-pointer shrink-0 ${
                            isPinned
                              ? 'text-primary opacity-100'
                              : 'text-muted-foreground opacity-0 group-hover:opacity-80'
                          }`}
                        >
                          <Pin className="w-3.5 h-3.5" />
                        </button>
                        {groupUnread > 0 && (
                          <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-primary text-primary-foreground text-[11px] font-bold grid place-items-center tabular-nums">
                            {groupUnread}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Direct Messages */}
        {filterChip !== 'groups' && (
          <div className="space-y-0.5">
            {myGroups.length > 0 && directRows.length > 0 && (
              <div className="px-2.5 pt-1 pb-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Chats
              </div>
            )}

            {directRows.length === 0 ? (
              <div className="px-4 py-10 text-center space-y-2">
                <p className="text-sm font-semibold text-foreground">No chats yet</p>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {filterChip !== 'all'
                    ? 'Try switching back to "All" or searching by name.'
                    : 'Only people you message or request appear here. Find someone using their UID or @handle.'}
                </p>
                {onOpenDirectory && filterChip === 'all' && !searchQuery && (
                  <button
                    type="button"
                    onClick={onOpenDirectory}
                    className="mt-1 text-xs font-semibold text-primary hover:underline cursor-pointer"
                  >
                    Find by UID or @handle
                  </button>
                )}
              </div>
            ) : (
              directRows.map(
                ({ conv, peer, isOnline, isTyping, activity, unread, lastMsg, activityMs, pinned }) => {
                  const selected = activePeerId === peer.uid && !activeGroupId;
                  const sentByMe = lastMsg?.senderId === me.uid;
                  const hasStatus = statusAuthorSet.has(peer.uid);
                  const isUnverifiedPending =
                    conv?.requestStatus === 'pending' &&
                    (typeof conv.messageCount !== 'number' || conv.messageCount < 2);
                  const isDeclined = conv?.requestStatus === 'declined';
                  const isVoice =
                    lastMsg?.attachment?.mimeType?.startsWith('audio/') ?? false;
                  const isPhoto =
                    lastMsg?.attachment?.mimeType?.startsWith('image/') ?? false;

                  const subtitleText =
                    activity === 'recording'
                      ? 'recording voice…'
                      : isTyping
                      ? 'typing…'
                      : isDeclined
                      ? 'Request declined · Unverified'
                      : isUnverifiedPending
                      ? conv?.recipientId === me.uid
                        ? 'Message request · Unverified'
                        : 'Request sent · Unverified'
                      : lastMsg
                      ? lastMsg.attachment
                        ? isVoice
                          ? 'Voice message'
                          : isPhoto
                          ? 'Photo'
                          : lastMsg.attachment.fileName
                        : lastMsg.decryptionError
                        ? 'Encrypted message'
                        : formatMessagePreviewText(lastMsg.text)
                      : conv?.lastMessagePreview || peer.handle;

                  return (
                    <div
                      key={peer.uid}
                      role="button"
                      tabIndex={0}
                      onClick={() => onSelect(peer.uid)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelect(peer.uid);
                        }
                      }}
                      className={`group w-full min-h-[68px] rounded-2xl text-left px-2.5 py-2 flex items-center gap-3 transition-all active:scale-[0.985] cursor-pointer ${
                        selected ? 'bg-secondary' : 'hover:bg-secondary/60'
                      }`}
                    >
                      <div className="relative shrink-0">
                        <Avatar
                          className={`w-12 h-12 ${
                            hasStatus
                              ? 'ring-2 ring-primary ring-offset-2 ring-offset-card'
                              : ''
                          }`}
                        >
                          {peer.avatarUrl && (
                            <AvatarImage src={peer.avatarUrl} alt={peer.displayName} />
                          )}
                          <AvatarFallback
                            className="text-white font-semibold"
                            style={{ backgroundColor: peer.accentColor }}
                          >
                            {peer.displayName.charAt(0).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                        {isOnline && (
                          <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-card bg-primary" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1 min-w-0">
                            <span className="font-semibold text-[15px] truncate">
                              {peer.displayName}
                            </span>
                            <VerifiedBadge tier={peer.verifiedBadge} size="xs" />
                          </div>
                          <span
                            className={`text-[11px] tabular-nums shrink-0 ${
                              unread > 0
                                ? 'text-primary font-semibold'
                                : 'text-muted-foreground'
                            }`}
                          >
                            {formatRowTime(activityMs)}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2 mt-0.5">
                          <div
                            className={`text-[13px] flex items-center gap-1 truncate ${
                              isTyping
                                ? 'text-primary font-semibold'
                                : 'text-muted-foreground'
                            }`}
                          >
                            {activity === 'recording' && (
                              <AnimatedMicWaveIcon className="w-3.5 h-3.5 text-primary shrink-0" recording />
                            )}
                            {!isTyping && sentByMe && (
                              <CheckCheck className="w-3.5 h-3.5 read-tick shrink-0" />
                            )}
                            {!isTyping && isVoice && (
                              <Mic className="w-3.5 h-3.5 text-primary shrink-0" />
                            )}
                            {!isTyping && isPhoto && (
                              <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                            )}
                            {!isTyping &&
                              lastMsg?.attachment &&
                              !isVoice &&
                              !isPhoto && <FileText className="w-3.5 h-3.5 shrink-0" />}
                            <span className="truncate">
                              <RichEmojiText text={subtitleText} linkify={false} />
                            </span>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => togglePin(peer.uid, e)}
                              title={pinned ? 'Unpin chat' : 'Pin chat'}
                              className={`p-0.5 rounded-full transition-opacity cursor-pointer ${
                                pinned
                                  ? 'text-muted-foreground opacity-100'
                                  : 'text-muted-foreground opacity-0 group-hover:opacity-75'
                              }`}
                            >
                              <Pin className="w-3.5 h-3.5" />
                            </button>
                            {unread > 0 && (
                              <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-primary text-primary-foreground text-[11px] font-bold grid place-items-center tabular-nums">
                                {unread}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                }
              )
            )}
          </div>
        )}
      </div>
    </div>
  );
};
