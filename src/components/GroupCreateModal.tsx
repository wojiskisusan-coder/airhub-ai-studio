import React, { useRef, useState } from 'react';
import { Check, Globe, Lock, Loader2, Upload, Users } from 'lucide-react';
import { toast } from 'sonner';
import { GroupDoc, GroupKind, UserPublicProfile } from '../types/chat';
import { BLUEPRINT_LIMITS, formatAppError } from '../lib/firebase';
import { createGroupOrCommunity, uploadCustomAvatar } from '../lib/realtimeClient';
import { VerifiedBadge } from './VerifiedBadge';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { AvatarMediaEditorModal } from './AvatarMediaEditorModal';

interface GroupCreateModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentUser: UserPublicProfile;
  contacts: UserPublicProfile[];
  onCreated: (group: GroupDoc) => void;
}

const ACCENT_PALETTE = ['#10B981', '#2563EB', '#4F46E5', '#D97706', '#E11D48', '#0F172A'];

export const GroupCreateModal: React.FC<GroupCreateModalProps> = ({
  open,
  onOpenChange,
  currentUser,
  contacts,
  onCreated,
}) => {
  const [kind, setKind] = useState<GroupKind>('group');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [accentColor, setAccentColor] = useState('#10B981');
  const [isPublic, setIsPublic] = useState(true);
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
  const [memberSearch, setMemberSearch] = useState('');
  const [editorFile, setEditorFile] = useState<File | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setEditorFile(file);
    setEditorOpen(true);
  };

  const toggleMember = (uid: string) => {
    setSelectedMembers((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const filteredContacts = contacts.filter((c) => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      c.displayName.toLowerCase().includes(q) ||
      c.handle.toLowerCase().includes(q) ||
      (c.company || '').toLowerCase().includes(q)
    );
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error('Please enter a name');
      return;
    }
    setSubmitting(true);
    try {
      const created = await createGroupOrCommunity({
        ownerId: currentUser.uid,
        name: name.trim(),
        kind,
        description,
        category: category || (kind === 'community' ? 'Community' : 'Team'),
        photoUrl,
        accentColor,
        memberIds: selectedMembers,
        isPublic: kind === 'community' ? isPublic : false,
      });
      toast.success(
        `${kind === 'community' ? 'Community' : 'Group'} "${created.name}" created`
      );
      setName('');
      setDescription('');
      setCategory('');
      setPhotoUrl('');
      setSelectedMembers([]);
      onCreated(created);
      onOpenChange(false);
    } catch (err) {
      toast.error(formatAppError(err, 'Unable to create group'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[88vh] overflow-y-auto scrollbar-thin bg-card border-border">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Users className="w-5 h-5 text-primary" />
            <span>Create Group or Community</span>
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Kind Switcher */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setKind('group')}
              className={`min-h-[48px] rounded-xl border p-2.5 text-left cursor-pointer transition-all ${
                kind === 'group'
                  ? 'border-primary bg-primary/10 ring-2 ring-primary/25'
                  : 'border-border bg-secondary/40'
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-bold">
                <Lock className="w-3.5 h-3.5 text-primary" /> Private Group
              </div>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                Invite-only encrypted room
              </p>
            </button>
            <button
              type="button"
              onClick={() => {
                setKind('community');
                setIsPublic(true);
              }}
              className={`min-h-[48px] rounded-xl border p-2.5 text-left cursor-pointer transition-all ${
                kind === 'community'
                  ? 'border-primary bg-primary/10 ring-2 ring-primary/25'
                  : 'border-border bg-secondary/40'
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-bold">
                <Globe className="w-3.5 h-3.5 text-primary" /> Community
              </div>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                Discoverable hub for topics &amp; teams
              </p>
            </button>
          </div>

          {/* Photo + Accent Picker */}
          <div className="flex items-center gap-4 rounded-2xl bg-secondary/50 border border-border p-3.5">
            <Avatar className="w-16 h-16 ring-2 ring-primary/30 shrink-0">
              {photoUrl && <AvatarImage src={photoUrl} alt={name || 'Group photo'} />}
              <AvatarFallback
                className="text-xl font-bold text-white"
                style={{ backgroundColor: accentColor }}
              >
                {(name || (kind === 'community' ? 'C' : 'G')).charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <div className="flex-1 space-y-2 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-9"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload className="w-3.5 h-3.5 mr-1" />
                  Photo / 5s Video
                </Button>
                {photoUrl && (
                  <button
                    type="button"
                    onClick={() => setPhotoUrl('')}
                    className="text-xs text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    Remove
                  </button>
                )}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,video/*"
                  onChange={handlePhotoUpload}
                  className="hidden"
                />
              </div>
              <div className="flex items-center gap-1.5">
                {ACCENT_PALETTE.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setAccentColor(hex)}
                    className={`w-5 h-5 rounded-full border-2 cursor-pointer transition-transform ${
                      accentColor === hex ? 'border-foreground scale-110' : 'border-transparent'
                    }`}
                    style={{ backgroundColor: hex }}
                    aria-label={`Color ${hex}`}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>{kind === 'community' ? 'Community Name *' : 'Group Name *'}</Label>
              <Input
                required
                maxLength={BLUEPRINT_LIMITS.GROUP_NAME_MAX}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={kind === 'community' ? 'Product Builders Hub' : 'Core Engineering'}
                className="h-11"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Category / Topic</Label>
              <Input
                maxLength={BLUEPRINT_LIMITS.GROUP_CATEGORY_MAX}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder={kind === 'community' ? 'Tech & AI' : 'Project Squad'}
                className="h-11"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Description</Label>
            <textarea
              rows={2}
              maxLength={BLUEPRINT_LIMITS.GROUP_DESC_MAX}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Purpose, guidelines, or collaboration goals…"
              className="w-full rounded-xl border border-input bg-transparent px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            />
          </div>

          {kind === 'community' && (
            <label className="flex items-center justify-between gap-3 rounded-xl border border-border px-3.5 py-2.5 text-xs cursor-pointer">
              <span>Discoverable in Global Search</span>
              <input
                type="checkbox"
                checked={isPublic}
                onChange={(e) => setIsPublic(e.target.checked)}
                className="accent-primary w-4 h-4"
              />
            </label>
          )}

          {/* Member Picker */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Add Initial Members</Label>
              <span className="text-[11px] text-muted-foreground tabular-nums">
                {selectedMembers.length} selected
              </span>
            </div>
            <Input
              value={memberSearch}
              onChange={(e) => setMemberSearch(e.target.value)}
              placeholder="Filter contacts…"
              className="h-10"
            />
            <div className="max-h-40 overflow-y-auto scrollbar-thin space-y-1.5 pr-1">
              {filteredContacts.map((c) => {
                const picked = selectedMembers.includes(c.uid);
                return (
                  <button
                    key={c.uid}
                    type="button"
                    onClick={() => toggleMember(c.uid)}
                    className={`w-full min-h-[44px] rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-left cursor-pointer transition-colors ${
                      picked
                        ? 'bg-primary/15 border border-primary/50'
                        : 'bg-secondary/45 border border-transparent hover:bg-secondary'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar className="w-8 h-8 shrink-0">
                        {c.avatarUrl && <AvatarImage src={c.avatarUrl} alt={c.displayName} />}
                        <AvatarFallback>{c.displayName.charAt(0)}</AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1 text-xs font-semibold truncate">
                          <span className="truncate">{c.displayName}</span>
                          <VerifiedBadge tier={c.verifiedBadge} size="xs" />
                        </div>
                        <div className="text-[11px] text-muted-foreground truncate">{c.handle}</div>
                      </div>
                    </div>
                    <Check className={`w-4 h-4 shrink-0 ${picked ? 'text-primary' : 'opacity-20'}`} />
                  </button>
                );
              })}
              {filteredContacts.length === 0 && (
                <p className="text-xs text-muted-foreground text-center py-3">
                  No contacts match your filter.
                </p>
              )}
            </div>
          </div>

          <Button
            type="submit"
            disabled={submitting || !name.trim()}
            className="w-full h-11 bg-primary hover:bg-primary/90 text-primary-foreground"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin mr-1.5" />}
            {kind === 'community' ? 'Launch Community' : 'Create Group'}
          </Button>
        </form>
      </DialogContent>

      <AvatarMediaEditorModal
        open={editorOpen}
        file={editorFile}
        title="Crop Group Photo or 5s Video"
        defaultMask="square"
        onOpenChange={(next) => {
          setEditorOpen(next);
          if (!next) setEditorFile(null);
        }}
        onComplete={(url) => {
          setPhotoUrl(url);
          toast.success('Group avatar ready');
        }}
      />
    </Dialog>
  );
};
