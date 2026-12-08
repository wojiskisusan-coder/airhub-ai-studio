import React, { useMemo, useState } from 'react';
import { Check, Forward, Search, Send, Users } from 'lucide-react';
import { toast } from 'sonner';
import { GroupDoc, UserPublicProfile } from '../types/chat';
import { formatAppError } from '../lib/firebase';
import { formatMessagePreviewText } from '../lib/gifLibrary';
import { forwardMessageToTargets } from '../lib/realtimeClient';
import { VerifiedBadge } from './VerifiedBadge';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';

interface ForwardMessageModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sender: UserPublicProfile;
  myPrivateKey: CryptoKey | null;
  contacts: UserPublicProfile[];
  groups: GroupDoc[];
  messageText: string;
  forwardedFrom: string;
}

export const ForwardMessageModal: React.FC<ForwardMessageModalProps> = ({
  open,
  onOpenChange,
  sender,
  myPrivateKey,
  contacts,
  groups,
  messageText,
  forwardedFrom,
}) => {
  const [query, setQuery] = useState('');
  const [selectedPeerIds, setSelectedPeerIds] = useState<string[]>([]);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [sending, setSending] = useState(false);

  const q = query.trim().toLowerCase();

  const filteredContacts = useMemo(
    () =>
      contacts
        .filter((c) => c.uid !== sender.uid && Boolean(c.publicKeyJwk))
        .filter(
          (c) =>
            !q ||
            c.displayName.toLowerCase().includes(q) ||
            c.handle.toLowerCase().includes(q)
        ),
    [contacts, sender.uid, q]
  );

  const filteredGroups = useMemo(
    () =>
      groups
        .filter((g) => g.memberIds.includes(sender.uid))
        .filter(
          (g) =>
            !q ||
            g.name.toLowerCase().includes(q) ||
            (g.category || '').toLowerCase().includes(q)
        ),
    [groups, sender.uid, q]
  );

  const togglePeer = (uid: string) => {
    setSelectedPeerIds((prev) =>
      prev.includes(uid) ? prev.filter((x) => x !== uid) : [...prev, uid]
    );
  };

  const toggleGroup = (gid: string) => {
    setSelectedGroupIds((prev) =>
      prev.includes(gid) ? prev.filter((x) => x !== gid) : [...prev, gid]
    );
  };

  const totalSelected = selectedPeerIds.length + selectedGroupIds.length;

  const handleForward = async () => {
    if (!myPrivateKey || totalSelected === 0 || !messageText.trim()) return;
    setSending(true);
    try {
      const targetPeers = contacts.filter((c) => selectedPeerIds.includes(c.uid));
      const targetGroups = groups.filter((g) => selectedGroupIds.includes(g.id));
      const count = await forwardMessageToTargets({
        sender,
        myPrivateKey,
        text: messageText,
        forwardedFrom,
        targetPeers,
        targetGroups,
      });
      toast.success(`Forwarded to ${count} ${count === 1 ? 'chat' : 'chats'}`);
      setSelectedPeerIds([]);
      setSelectedGroupIds([]);
      setQuery('');
      onOpenChange(false);
    } catch (err) {
      toast.error(formatAppError(err, 'Unable to forward message'));
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md bg-card border-border">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Forward className="w-4 h-4 text-primary" />
            Forward Encrypted Message
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          <div className="rounded-xl bg-secondary/60 border border-border/70 px-3 py-2 text-xs text-muted-foreground truncate">
            <span className="font-semibold text-foreground mr-1.5">Preview:</span>
            {formatMessagePreviewText(messageText)}
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search people or groups…"
              className="pl-9 rounded-xl h-10"
            />
          </div>

          <div className="max-h-72 overflow-y-auto scrollbar-thin space-y-1.5 pr-0.5">
            {filteredGroups.length > 0 && (
              <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground px-1 pt-1">
                Groups &amp; Communities
              </div>
            )}
            {filteredGroups.map((g) => {
              const selected = selectedGroupIds.includes(g.id);
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => toggleGroup(g.id)}
                  className={`w-full min-h-[48px] rounded-xl px-2.5 py-2 flex items-center justify-between gap-2 text-left cursor-pointer transition-colors ${
                    selected
                      ? 'bg-primary/15 border border-primary/40'
                      : 'bg-secondary/40 hover:bg-secondary border border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar className="w-9 h-9 shrink-0">
                      {g.photoUrl && <AvatarImage src={g.photoUrl} alt={g.name} />}
                      <AvatarFallback
                        className="text-white text-xs font-bold"
                        style={{ backgroundColor: g.accentColor }}
                      >
                        {g.name.charAt(0).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">{g.name}</div>
                      <div className="text-[10px] text-muted-foreground flex items-center gap-1">
                        <Users className="w-3 h-3" /> {g.memberIds.length} members
                      </div>
                    </div>
                  </div>
                  <span
                    className={`w-5 h-5 rounded-full grid place-items-center shrink-0 ${
                      selected
                        ? 'bg-primary text-primary-foreground'
                        : 'border border-border bg-background/60'
                    }`}
                  >
                    {selected && <Check className="w-3 h-3" />}
                  </span>
                </button>
              );
            })}

            {filteredContacts.length > 0 && (
              <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground px-1 pt-1.5">
                Direct Contacts
              </div>
            )}
            {filteredContacts.map((c) => {
              const selected = selectedPeerIds.includes(c.uid);
              return (
                <button
                  key={c.uid}
                  type="button"
                  onClick={() => togglePeer(c.uid)}
                  className={`w-full min-h-[48px] rounded-xl px-2.5 py-2 flex items-center justify-between gap-2 text-left cursor-pointer transition-colors ${
                    selected
                      ? 'bg-primary/15 border border-primary/40'
                      : 'bg-secondary/40 hover:bg-secondary border border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar className="w-9 h-9 shrink-0">
                      {c.avatarUrl && <AvatarImage src={c.avatarUrl} alt={c.displayName} />}
                      <AvatarFallback
                        className="text-white text-xs font-semibold"
                        style={{ backgroundColor: c.accentColor }}
                      >
                        {c.displayName.charAt(0).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1">
                        <span className="text-xs font-semibold truncate">{c.displayName}</span>
                        <VerifiedBadge tier={c.verifiedBadge} size="xs" />
                      </div>
                      <div className="text-[10px] text-muted-foreground truncate">{c.handle}</div>
                    </div>
                  </div>
                  <span
                    className={`w-5 h-5 rounded-full grid place-items-center shrink-0 ${
                      selected
                        ? 'bg-primary text-primary-foreground'
                        : 'border border-border bg-background/60'
                    }`}
                  >
                    {selected && <Check className="w-3 h-3" />}
                  </span>
                </button>
              );
            })}

            {filteredContacts.length === 0 && filteredGroups.length === 0 && (
              <p className="text-xs text-muted-foreground text-center py-6">
                No matching chats or groups.
              </p>
            )}
          </div>

          <Button
            type="button"
            disabled={totalSelected === 0 || sending || !myPrivateKey}
            onClick={() => void handleForward()}
            className="w-full h-11 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground font-semibold"
          >
            <Send className="w-4 h-4 mr-1.5" />
            {sending
              ? 'Encrypting & Forwarding…'
              : totalSelected > 0
              ? `Forward to ${totalSelected} ${totalSelected === 1 ? 'Chat' : 'Chats'}`
              : 'Select destination chats'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
