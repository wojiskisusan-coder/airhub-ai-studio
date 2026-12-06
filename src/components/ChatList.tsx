import React, { useMemo } from 'react';
import { Globe, Lock, Plus, Users } from 'lucide-react';
import {
  ConversationDoc,
  DecryptedMessage,
  GroupDoc,
  UserPublicProfile,
} from '../types/chat';
import { makeConversationId } from '../lib/firebase';
import { VerifiedBadge } from './VerifiedBadge';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import { Button } from './ui/button';

interface ChatListProps {
  me: UserPublicProfile;
  contacts: UserPublicProfile[];
  conversations: ConversationDoc[];
  messages: DecryptedMessage[];
  groups: GroupDoc[];
  onlineAccounts: string[];
  typingByAccount: Record<string, string | null>;
  unreadByPeer: Record<string, number>;
  blockedUids: string[];
  activePeerId: string;
  activeGroupId: string;
  onSelect: (peerId: string) => void;
  onSelectGroup: (groupId: string) => void;
  onCreateGroup: () => void;
}

export const ChatList: React.FC<ChatListProps> = ({
  me,
  contacts,
  conversations,
  messages,
  groups,
  onlineAccounts,
  typingByAccount,
  unreadByPeer,
  blockedUids,
  activePeerId,
  activeGroupId,
  onSelect,
  onSelectGroup,
  onCreateGroup,
}) => {
  const rows = useMemo(() => {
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
        const isTyping = typingByAccount[peer.uid] === me.uid;
        const unread = unreadByPeer[peer.uid] || 0;
        return {
          convId,
          peer,
          lastMsg,
          activityMs,
          isOnline,
          isTyping,
          unread,
          hasConversation: Boolean(conv || lastMsg),
        };
      })
      .sort((a, b) => {
        if (a.hasConversation !== b.hasConversation) return a.hasConversation ? -1 : 1;
        if (b.activityMs !== a.activityMs) return b.activityMs - a.activityMs;
        return a.peer.displayName.localeCompare(b.peer.displayName);
      });
  }, [contacts, conversations, messages, me.uid, onlineAccounts, typingByAccount, unreadByPeer, blockedUids]);

  const myGroups = useMemo(
    () =>
      groups
        .filter((g) => g.memberIds.includes(me.uid))
        .sort(
          (a, b) =>
            (b.updatedAt?.toMillis?.() || 0) - (a.updatedAt?.toMillis?.() || 0) ||
            a.name.localeCompare(b.name)
        ),
    [groups, me.uid]
  );

  return (
    <div className="overflow-y-auto scrollbar-thin h-full px-2 py-2 space-y-4">
      {/* Groups & Communities quick section */}
      <section className="space-y-1">
        <div className="px-2 flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-primary" />
            Groups &amp; Communities · {myGroups.length}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 px-2 text-xs text-primary"
            onClick={onCreateGroup}
          >
            <Plus className="w-3.5 h-3.5 mr-1" /> New
          </Button>
        </div>

        {myGroups.map((g) => {
          const selected = activeGroupId === g.id;
          return (
            <button
              key={g.id}
              type="button"
              onClick={() => onSelectGroup(g.id)}
              className={`w-full min-h-[56px] rounded-2xl text-left px-3 py-2.5 flex items-center gap-3 transition-all cursor-pointer ${
                selected
                  ? 'liquid-glass-card ring-1 ring-primary/40 shimmer-sweep'
                  : 'hover:bg-accent/40'
              }`}
            >
              <Avatar className="w-11 h-11 ring-1 ring-border shrink-0">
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
                  <span className="font-semibold text-sm truncate">{g.name}</span>
                  <span className="text-[11px] text-muted-foreground tabular-nums shrink-0">
                    {g.memberIds.length}
                  </span>
                </div>
                <div className="text-xs text-muted-foreground flex items-center gap-1 truncate">
                  {g.isPublic ? (
                    <Globe className="w-3 h-3 text-primary shrink-0" />
                  ) : (
                    <Lock className="w-3 h-3 shrink-0" />
                  )}
                  <span className="truncate">{g.lastMessagePreview || 'Encrypted room'}</span>
                </div>
              </div>
            </button>
          );
        })}
      </section>

      {/* Direct Messages */}
      <section className="space-y-1">
        <div className="px-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Direct Messages · {rows.length}
        </div>

        {rows.length === 0 ? (
          <div className="p-5 text-center text-xs text-muted-foreground">
            No chats yet. Use Global Search or Contacts to connect.
          </div>
        ) : (
          rows.map(({ peer, isOnline, isTyping, unread, lastMsg }) => {
            const selected = activePeerId === peer.uid && !activeGroupId;
            const subtitle = isTyping
              ? 'typing…'
              : lastMsg
              ? lastMsg.attachment
                ? `Attachment: ${lastMsg.attachment.fileName}`
                : lastMsg.decryptionError
                ? 'Encrypted message'
                : lastMsg.text
              : peer.company
              ? `${peer.role ? `${peer.role} · ` : ''}${peer.company}`
              : 'Encrypted chat';

            return (
              <button
                key={peer.uid}
                type="button"
                onClick={() => onSelect(peer.uid)}
                className={`w-full min-h-[60px] rounded-2xl text-left px-3 py-2.5 flex items-center gap-3 transition-all cursor-pointer ${
                  selected
                    ? 'liquid-glass-card ring-1 ring-primary/40 shimmer-sweep'
                    : 'hover:bg-accent/40'
                }`}
              >
                <div className="relative shrink-0">
                  <Avatar className="w-11 h-11">
                    {peer.avatarUrl && <AvatarImage src={peer.avatarUrl} alt={peer.displayName} />}
                    <AvatarFallback
                      className="text-white font-semibold"
                      style={{ backgroundColor: peer.accentColor }}
                    >
                      {peer.displayName.charAt(0).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <span
                    className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-card ${
                      isOnline ? 'bg-success' : 'bg-muted-foreground/40'
                    }`}
                  />
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-semibold text-sm truncate">{peer.displayName}</span>
                      <VerifiedBadge tier={peer.verifiedBadge} size="xs" />
                    </div>
                    {unread > 0 && (
                      <span className="bg-primary text-primary-foreground text-[10px] font-semibold px-1.5 py-0.5 rounded-full tabular-nums shrink-0">
                        {unread}
                      </span>
                    )}
                  </div>
                  <div
                    className={`text-xs flex items-center gap-1 truncate ${
                      isTyping ? 'text-primary font-medium' : 'text-muted-foreground'
                    }`}
                  >
                    <Lock className="w-3 h-3 shrink-0" />
                    <span className="truncate">{subtitle}</span>
                  </div>
                </div>
              </button>
            );
          })
        )}
      </section>
    </div>
  );
};
