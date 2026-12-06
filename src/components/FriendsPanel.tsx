import React, { useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import {
  Ban,
  Briefcase,
  Check,
  Copy,
  Globe,
  MessageCircle,
  Send,
  ShieldOff,
  UserPlus,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { UserPublicProfile } from '../types/chat';
import { db } from '../lib/firebase';
import { VerifiedBadge } from './VerifiedBadge';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import { Button } from './ui/button';
import { Input } from './ui/input';

interface FriendsPanelProps {
  me: UserPublicProfile;
  contacts: UserPublicProfile[];
  onlineAccounts: string[];
  blockedUids: string[];
  onBlockUser: (uid: string) => void;
  onUnblockUser: (uid: string) => void;
  onStartChat: (peer: UserPublicProfile) => void;
  onOpenGlobalSearch?: () => void;
  onCreateGroup?: () => void;
}

export const FriendsPanel: React.FC<FriendsPanelProps> = ({
  me,
  contacts,
  onlineAccounts,
  blockedUids,
  onBlockUser,
  onUnblockUser,
  onStartChat,
  onOpenGlobalSearch,
  onCreateGroup,
}) => {
  const [targetId, setTargetId] = useState('');
  const [busy, setBusy] = useState(false);
  const [inviteCopied, setInviteCopied] = useState(false);

  const handleFindAndChat = async () => {
    const raw = targetId.trim();
    if (!raw) return;
    if (raw === me.uid || raw.toLowerCase() === me.handle.toLowerCase()) {
      toast.error("That's your own ID");
      return;
    }

    setBusy(true);
    try {
      const normalizedQuery = raw.replace(/^@+/, '').toLowerCase();
      let found = contacts.find(
        (c) =>
          c.uid === raw ||
          c.handle.replace(/^@+/, '').toLowerCase() === normalizedQuery
      );

      if (!found && /^[a-zA-Z0-9_-]+$/.test(raw)) {
        const snap = await getDoc(doc(db, 'users', raw));
        if (snap.exists()) {
          found = snap.data() as UserPublicProfile;
        }
      }

      if (!found) {
        toast.error('No user found with that AirHub ID or handle');
        return;
      }

      if (blockedUids.includes(found.uid)) {
        onUnblockUser(found.uid);
      }

      setTargetId('');
      toast.success(`Opened encrypted chat with ${found.displayName}`);
      onStartChat(found);
    } catch {
      toast.error('Unable to look up that user ID');
    } finally {
      setBusy(false);
    }
  };

  const handleCopyInvite = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setInviteCopied(true);
      toast.success('Invite link copied');
      window.setTimeout(() => setInviteCopied(false), 2000);
    } catch {
      toast.error('Unable to copy invite link');
    }
  };

  const activeContacts = contacts.filter(
    (c) => c.uid !== me.uid && !blockedUids.includes(c.uid)
  );
  const blockedContacts = contacts.filter(
    (c) => c.uid !== me.uid && blockedUids.includes(c.uid)
  );

  return (
    <div className="p-4 space-y-5">
      {(onOpenGlobalSearch || onCreateGroup) && (
        <div className="grid grid-cols-2 gap-2">
          {onOpenGlobalSearch && (
            <Button
              type="button"
              variant="outline"
              onClick={onOpenGlobalSearch}
              className="min-h-[44px] rounded-xl liquid-glass-card justify-start px-3 text-xs font-semibold shimmer-sweep"
            >
              <Globe className="w-4 h-4 text-primary mr-1.5 shrink-0" />
              <span className="truncate">Global Search</span>
            </Button>
          )}
          {onCreateGroup && (
            <Button
              type="button"
              variant="outline"
              onClick={onCreateGroup}
              className="min-h-[44px] rounded-xl liquid-glass-card justify-start px-3 text-xs font-semibold shimmer-sweep"
            >
              <Users className="w-4 h-4 text-primary mr-1.5 shrink-0" />
              <span className="truncate">New Group</span>
            </Button>
          )}
        </div>
      )}

      <section className="rounded-2xl p-4 animated-gradient text-primary-foreground glow-ring shimmer-sweep">
        <div className="text-xs uppercase tracking-wider opacity-90 mb-2 font-semibold">
          Add by AirHub ID or @handle
        </div>
        <div className="flex gap-2">
          <Input
            value={targetId}
            onChange={(e) => setTargetId(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleFindAndChat();
              }
            }}
            placeholder="Paste user UID or @handle…"
            className="bg-background/95 text-foreground border-0 h-11"
          />
          <Button
            onClick={() => void handleFindAndChat()}
            disabled={busy}
            variant="secondary"
            size="icon"
            className="h-11 w-11 shrink-0"
            title="Start encrypted chat"
          >
            <Send className="w-4 h-4" />
          </Button>
        </div>
        <div className="mt-3 flex items-center justify-between gap-2 text-[11px] opacity-90">
          <span>Invite someone to sign in and connect:</span>
          <button
            type="button"
            onClick={() => void handleCopyInvite()}
            className="inline-flex items-center gap-1 rounded-md bg-black/25 px-2.5 py-1.5 font-medium hover:bg-black/35 cursor-pointer"
          >
            {inviteCopied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
            <span>{inviteCopied ? 'Copied' : 'Copy Link'}</span>
          </button>
        </div>
      </section>

      <Section title="Directory Contacts" count={activeContacts.length}>
        {activeContacts.length === 0 ? (
          <div className="text-sm text-muted-foreground flex items-center gap-2 px-2">
            <UserPlus className="w-4 h-4 shrink-0" />
            <span>No contacts yet — search globally or share your AirHub ID.</span>
          </div>
        ) : (
          activeContacts.map((person) => {
            const isOnline = onlineAccounts.includes(person.uid);
            const isHybrid =
              person.accountType === 'hybrid' || person.accountType === 'enterprise';
            return (
              <Row key={person.uid} profile={person} isOnline={isOnline} isHybrid={isHybrid}>
                <Button
                  size="sm"
                  variant="outline"
                  className="min-h-[40px]"
                  onClick={() => onStartChat(person)}
                >
                  <MessageCircle className="w-4 h-4 mr-1" /> Chat
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-10 w-10"
                  onClick={() => {
                    onBlockUser(person.uid);
                    toast.success(`${person.displayName} blocked`);
                  }}
                  title="Block"
                >
                  <Ban className="w-4 h-4 text-destructive" />
                </Button>
              </Row>
            );
          })
        )}
      </Section>

      {blockedContacts.length > 0 && (
        <Section title="Blocked" count={blockedContacts.length}>
          {blockedContacts.map((person) => (
            <Row key={person.uid} profile={person} isOnline={false} isHybrid={false}>
              <Button
                size="sm"
                variant="outline"
                className="min-h-[40px]"
                onClick={() => {
                  onUnblockUser(person.uid);
                  toast.success(`${person.displayName} unblocked`);
                }}
              >
                <ShieldOff className="w-4 h-4 mr-1" /> Unblock
              </Button>
            </Row>
          ))}
        </Section>
      )}
    </div>
  );
};

function Section({
  title,
  count,
  children,
}: {
  title: string;
  count?: number;
  children: React.ReactNode;
}) {
  return (
    <section>
      <div className="text-xs uppercase tracking-wider text-muted-foreground mb-2 font-semibold">
        {title}
        {count !== undefined ? ` · ${count}` : ''}
      </div>
      <div className="space-y-2">{children}</div>
    </section>
  );
}

function Row({
  profile,
  isOnline,
  isHybrid,
  children,
}: {
  profile: UserPublicProfile;
  isOnline: boolean;
  isHybrid: boolean;
  children: React.ReactNode;
}) {
  const proSubtitle = [profile.role, profile.company].filter(Boolean).join(' @ ');
  return (
    <div className="flex items-center gap-3 p-2.5 rounded-2xl liquid-glass-card transition-colors">
      <div className="relative shrink-0">
        <Avatar className="w-10 h-10 ring-2 ring-primary/20">
          {profile.avatarUrl && <AvatarImage src={profile.avatarUrl} alt={profile.displayName} />}
          <AvatarFallback
            className="text-white font-semibold"
            style={{ backgroundColor: profile.accentColor }}
          >
            {profile.displayName.charAt(0).toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <span
          className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border-2 border-card ${
            isOnline ? 'bg-success' : 'bg-muted-foreground/40'
          }`}
        />
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-sm font-semibold truncate">{profile.displayName}</span>
          <VerifiedBadge
            tier={profile.verifiedBadge}
            perks={profile.badgePerks}
            size="xs"
            interactive
          />
          {isHybrid && <Briefcase className="w-3 h-3 text-primary shrink-0" />}
        </div>
        <div className="text-[11px] text-muted-foreground truncate">
          {proSubtitle ? `${profile.handle} · ${proSubtitle}` : profile.handle}
        </div>
      </div>
      <div className="flex items-center gap-1 shrink-0">{children}</div>
    </div>
  );
}
