import React, { useRef, useState } from 'react';
import {
  Camera,
  FileText,
  Globe,
  Lock,
  LogOut as LeaveIcon,
  Phone,
  Plus,
  UserMinus,
  Users,
  Video,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { DecryptedGroupMessage, GroupDoc, UserPublicProfile } from '../types/chat';
import { formatAppError } from '../lib/firebase';
import {
  leaveGroupOrCommunity,
  updateGroupProfileDoc,
  uploadCustomAvatar,
} from '../lib/realtimeClient';
import { formatBytes } from './AttachmentCard';
import { VerifiedBadge } from './VerifiedBadge';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import { Button } from './ui/button';

interface GroupInfoDrawerProps {
  group: GroupDoc;
  currentUser: UserPublicProfile;
  allUsers: UserPublicProfile[];
  messages: DecryptedGroupMessage[];
  onlineAccounts: string[];
  onStartGroupCall: (mode: 'audio' | 'video') => void;
  onLeftGroup: () => void;
  onClose: () => void;
}

export const GroupInfoDrawer: React.FC<GroupInfoDrawerProps> = ({
  group,
  currentUser,
  allUsers,
  messages,
  onlineAccounts,
  onStartGroupCall,
  onLeftGroup,
  onClose,
}) => {
  const [addingMembers, setAddingMembers] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const isAdmin =
    group.ownerId === currentUser.uid || group.adminIds.includes(currentUser.uid);

  const members = group.memberIds
    .map((uid) => allUsers.find((u) => u.uid === uid))
    .filter((u): u is UserPublicProfile => Boolean(u));

  const nonMembers = allUsers.filter(
    (u) => u.uid !== currentUser.uid && !group.memberIds.includes(u.uid)
  );

  const sharedFiles = messages
    .filter((m) => m.attachment && m.attachment.status === 'complete')
    .map((m) => m.attachment!)
    .reverse();

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const url = await uploadCustomAvatar(file);
      await updateGroupProfileDoc(group, { photoUrl: url });
      toast.success('Group photo updated');
    } catch (err) {
      toast.error(formatAppError(err, 'Unable to update photo'));
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleAddMember = async (uid: string) => {
    try {
      await updateGroupProfileDoc(group, {
        memberIds: [...group.memberIds, uid],
      });
      toast.success('Member added');
    } catch (err) {
      toast.error(formatAppError(err, 'Unable to add member'));
    }
  };

  const handleRemoveMember = async (uid: string) => {
    if (uid === group.ownerId) return;
    try {
      await updateGroupProfileDoc(group, {
        memberIds: group.memberIds.filter((id) => id !== uid),
        adminIds: group.adminIds.filter((id) => id !== uid),
      });
      toast.success('Member removed');
    } catch (err) {
      toast.error(formatAppError(err, 'Unable to remove member'));
    }
  };

  const handleLeave = async () => {
    if (group.ownerId === currentUser.uid) {
      toast.error('Group owner cannot leave without transferring ownership.');
      return;
    }
    try {
      await leaveGroupOrCommunity(group.id, currentUser.uid);
      toast.success(`Left ${group.name}`);
      onLeftGroup();
    } catch (err) {
      toast.error(formatAppError(err, 'Unable to leave group'));
    }
  };

  return (
    <aside className="fixed inset-y-0 right-0 z-40 flex h-full w-full max-w-[330px] shrink-0 flex-col border-l border-border liquid-glass text-card-foreground shadow-2xl xl:static xl:z-auto xl:w-[310px] xl:shadow-none">
      <div className="flex items-center justify-between border-b border-border/70 px-4 py-3.5">
        <h2 className="text-sm font-semibold">
          {group.kind === 'community' ? 'Community Info' : 'Group Info'}
        </h2>
        <Button size="icon" variant="ghost" className="h-9 w-9" onClick={onClose}>
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-thin">
        <div
          className="h-20 w-full"
          style={{
            background: `linear-gradient(135deg, ${group.accentColor}45, ${group.accentColor}99)`,
          }}
        />
        <div className="px-5 pb-5 -mt-9">
          <div className="relative inline-block">
            <Avatar className="h-18 w-18 ring-4 ring-card shadow-lg">
              {group.photoUrl && <AvatarImage src={group.photoUrl} alt={group.name} />}
              <AvatarFallback
                className="text-xl font-bold text-white"
                style={{ backgroundColor: group.accentColor }}
              >
                {group.name.charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            {isAdmin && (
              <>
                <button
                  type="button"
                  disabled={uploadingPhoto}
                  onClick={() => photoInputRef.current?.click()}
                  className="absolute bottom-0 right-0 w-7 h-7 rounded-full bg-primary text-primary-foreground shadow grid place-items-center cursor-pointer"
                  title="Change group photo"
                >
                  <Camera className="w-3.5 h-3.5" />
                </button>
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoChange}
                  className="hidden"
                />
              </>
            )}
          </div>

          <div className="mt-3">
            <h3 className="text-base font-bold">{group.name}</h3>
            <p className="text-xs text-muted-foreground flex items-center gap-1.5 mt-0.5">
              {group.isPublic ? (
                <>
                  <Globe className="w-3.5 h-3.5 text-primary" /> Public Community
                </>
              ) : (
                <>
                  <Lock className="w-3.5 h-3.5 text-primary" /> Private Group
                </>
              )}
              {group.category ? ` · ${group.category}` : ''}
            </p>
          </div>

          {group.description && (
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
              {group.description}
            </p>
          )}

          <div className="mt-4 grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-[40px]"
              disabled={group.memberIds.length < 2}
              onClick={() => onStartGroupCall('audio')}
            >
              <Phone className="h-3.5 w-3.5" />
              <span>Group Audio</span>
            </Button>
            <Button
              type="button"
              size="sm"
              className="min-h-[40px] gradient-brand text-primary-foreground"
              disabled={group.memberIds.length < 2}
              onClick={() => onStartGroupCall('video')}
            >
              <Video className="h-3.5 w-3.5" />
              <span>Group Video</span>
            </Button>
          </div>
        </div>

        {/* Members Section */}
        <div className="border-t border-border/60 px-5 py-4 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-primary" />
              Members · {group.memberIds.length}
            </h4>
            {isAdmin && nonMembers.length > 0 && (
              <Button
                size="sm"
                variant="outline"
                className="h-8 text-xs"
                onClick={() => setAddingMembers((v) => !v)}
              >
                <Plus className="w-3.5 h-3.5 mr-1" />
                {addingMembers ? 'Done' : 'Add'}
              </Button>
            )}
          </div>

          {addingMembers && nonMembers.length > 0 && (
            <div className="rounded-xl border border-primary/30 bg-primary/5 p-2 space-y-1.5 max-h-40 overflow-y-auto scrollbar-thin">
              {nonMembers.map((u) => (
                <button
                  key={u.uid}
                  type="button"
                  onClick={() => void handleAddMember(u.uid)}
                  className="w-full min-h-[38px] px-2 py-1.5 rounded-lg hover:bg-primary/15 flex items-center justify-between gap-2 text-xs cursor-pointer"
                >
                  <span className="truncate font-medium">{u.displayName}</span>
                  <Plus className="w-3.5 h-3.5 text-primary shrink-0" />
                </button>
              ))}
            </div>
          )}

          <div className="space-y-2">
            {members.map((m) => {
              const online = onlineAccounts.includes(m.uid);
              const isOwner = m.uid === group.ownerId;
              return (
                <div
                  key={m.uid}
                  className="flex items-center justify-between gap-2 rounded-xl bg-secondary/40 px-2.5 py-2"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="relative shrink-0">
                      <Avatar className="w-8 h-8">
                        {m.avatarUrl && <AvatarImage src={m.avatarUrl} alt={m.displayName} />}
                        <AvatarFallback className="text-xs">{m.displayName.charAt(0)}</AvatarFallback>
                      </Avatar>
                      <span
                        className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border-2 border-card ${
                          online ? 'bg-success' : 'bg-muted-foreground/40'
                        }`}
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1 text-xs font-medium truncate">
                        <span className="truncate">{m.displayName}</span>
                        <VerifiedBadge tier={m.verifiedBadge} size="xs" />
                      </div>
                      <div className="text-[10px] text-muted-foreground truncate">
                        {isOwner ? 'Owner' : group.adminIds.includes(m.uid) ? 'Admin' : m.handle}
                      </div>
                    </div>
                  </div>
                  {isAdmin && !isOwner && (
                    <button
                      type="button"
                      onClick={() => void handleRemoveMember(m.uid)}
                      className="w-8 h-8 rounded-lg hover:bg-destructive/15 text-destructive grid place-items-center cursor-pointer"
                      title="Remove member"
                    >
                      <UserMinus className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {group.ownerId !== currentUser.uid && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full min-h-[40px] text-destructive border-destructive/30 hover:bg-destructive/10"
              onClick={() => void handleLeave()}
            >
              <LeaveIcon className="w-3.5 h-3.5 mr-1.5" />
              Leave {group.kind === 'community' ? 'Community' : 'Group'}
            </Button>
          )}
        </div>

        {/* Shared Files */}
        <div className="border-t border-border/60 px-5 py-4">
          <div className="flex items-center justify-between mb-3">
            <h4 className="text-xs font-semibold">Shared Files</h4>
            <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
              {sharedFiles.length}
            </span>
          </div>
          {sharedFiles.length === 0 ? (
            <p className="text-xs text-muted-foreground">No files shared yet.</p>
          ) : (
            <div className="space-y-2">
              {sharedFiles.map((file) => (
                <div
                  key={file.id}
                  className="flex items-center gap-2 rounded-xl border border-border bg-secondary/30 p-2"
                >
                  <FileText className="h-4 w-4 text-primary shrink-0" />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium">{file.fileName}</p>
                    <p className="font-mono text-[10px] tabular-nums text-muted-foreground">
                      {formatBytes(file.totalBytes)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};
