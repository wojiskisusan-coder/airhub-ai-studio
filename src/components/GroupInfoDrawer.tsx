import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  Ban,
  Camera,
  Check,
  Clock,
  Crown,
  FileText,
  Globe,
  Image as ImageIcon,
  Lock,
  LogOut as LeaveIcon,
  Phone,
  Pin,
  Plus,
  Search,
  Settings2,
  Shield,
  ShieldCheck,
  ShieldOff,
  SlidersHorizontal,
  UserMinus,
  Users,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  DEFAULT_GROUP_PERMISSIONS,
  DecryptedGroupMessage,
  GroupDoc,
  GroupPermissions,
  UserPublicProfile,
} from '../types/chat';
import { formatAppError } from '../lib/firebase';
import {
  isSuperAdminEmail,
  kickOrBanGroupMember,
  leaveGroupOrCommunity,
  toggleGroupMemberAdmin,
  toggleGroupMemberMute,
  transferGroupOwnership,
  unbanGroupMember,
  updateGroupProfileDoc,
  uploadCustomAvatar,
} from '../lib/realtimeClient';
import { auth } from '../lib/firebase';
import { formatBytes } from './AttachmentCard';
import { VerifiedBadge } from './VerifiedBadge';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { AvatarMediaEditorModal } from './AvatarMediaEditorModal';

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

type DrawerTab = 'overview' | 'members' | 'admin' | 'media';

const ACCENT_PALETTE = [
  '#1dab61',
  '#1d9bf0',
  '#6366f1',
  '#ec4899',
  '#f59e0b',
  '#0ea5e9',
];

const SLOW_MODE_OPTIONS = [
  { sec: 0, label: 'Off' },
  { sec: 10, label: '10s' },
  { sec: 30, label: '30s' },
  { sec: 60, label: '1m' },
  { sec: 300, label: '5m' },
];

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
  const [activeTab, setActiveTab] = useState<DrawerTab>('overview');
  const [addingMembers, setAddingMembers] = useState(false);
  const [memberSearch, setMemberSearch] = useState('');
  const [editorFile, setEditorFile] = useState<File | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);

  // Admin details form state
  const [editName, setEditName] = useState(group.name);
  const [editDesc, setEditDesc] = useState(group.description || '');
  const [editCategory, setEditCategory] = useState(group.category || '');
  const [editAccent, setEditAccent] = useState(group.accentColor || '#1dab61');
  const [editIsPublic, setEditIsPublic] = useState(group.isPublic);
  const [savingDetails, setSavingDetails] = useState(false);
  const [savingPerms, setSavingPerms] = useState(false);

  // Ownership transfer state
  const [transferTargetUid, setTransferTargetUid] = useState('');
  const [confirmTransfer, setConfirmTransfer] = useState(false);
  const [transferring, setTransferring] = useState(false);

  const photoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setEditName(group.name);
    setEditDesc(group.description || '');
    setEditCategory(group.category || '');
    setEditAccent(group.accentColor || '#1dab61');
    setEditIsPublic(group.isPublic);
    setTransferTargetUid('');
    setConfirmTransfer(false);
  }, [group.id, group.name, group.description, group.category, group.accentColor, group.isPublic]);

  const isOwner = group.ownerId === currentUser.uid;
  const isAdmin =
    isOwner ||
    group.adminIds.includes(currentUser.uid) ||
    isSuperAdminEmail(auth.currentUser?.email);
  const permissions: GroupPermissions = group.permissions || DEFAULT_GROUP_PERMISSIONS;
  const canAddMembers = isAdmin || permissions.addMembers;

  const bannedSet = useMemo(() => new Set(group.bannedIds || []), [group.bannedIds]);
  const restrictedSet = useMemo(
    () => new Set(group.restrictedMemberIds || []),
    [group.restrictedMemberIds]
  );

  const members = useMemo(
    () =>
      group.memberIds
        .map((uid) => allUsers.find((u) => u.uid === uid))
        .filter((u): u is UserPublicProfile => Boolean(u))
        .sort((a, b) => {
          if (a.uid === group.ownerId) return -1;
          if (b.uid === group.ownerId) return 1;
          const aAdm = group.adminIds.includes(a.uid);
          const bAdm = group.adminIds.includes(b.uid);
          if (aAdm !== bAdm) return aAdm ? -1 : 1;
          return a.displayName.localeCompare(b.displayName);
        }),
    [group.memberIds, group.ownerId, group.adminIds, allUsers]
  );

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return members;
    return members.filter(
      (m) =>
        m.displayName.toLowerCase().includes(q) ||
        m.handle.toLowerCase().includes(q)
    );
  }, [members, memberSearch]);

  const nonMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    return allUsers
      .filter(
        (u) =>
          u.uid !== currentUser.uid &&
          !group.memberIds.includes(u.uid) &&
          !bannedSet.has(u.uid)
      )
      .filter(
        (u) =>
          !q ||
          u.displayName.toLowerCase().includes(q) ||
          u.handle.toLowerCase().includes(q)
      );
  }, [allUsers, currentUser.uid, group.memberIds, bannedSet, memberSearch]);

  const bannedUsers = useMemo(
    () =>
      (group.bannedIds || []).map((uid) => ({
        uid,
        profile: allUsers.find((u) => u.uid === uid),
      })),
    [group.bannedIds, allUsers]
  );

  const transferCandidates = useMemo(
    () => members.filter((m) => m.uid !== group.ownerId),
    [members, group.ownerId]
  );

  const sharedAttachments = useMemo(
    () =>
      messages
        .filter((m) => m.attachment && m.attachment.status === 'complete')
        .map((m) => m.attachment!)
        .reverse(),
    [messages]
  );

  const mediaAttachments = useMemo(
    () =>
      sharedAttachments.filter(
        (a) => a.mimeType.startsWith('image/') || a.mimeType.startsWith('video/')
      ),
    [sharedAttachments]
  );

  const documentAttachments = useMemo(
    () =>
      sharedAttachments.filter(
        (a) => !a.mimeType.startsWith('image/') && !a.mimeType.startsWith('video/')
      ),
    [sharedAttachments]
  );

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setEditorFile(file);
    setEditorOpen(true);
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

  const handleKickOrBan = async (member: UserPublicProfile, ban: boolean) => {
    try {
      await kickOrBanGroupMember({ group, targetUid: member.uid, ban });
      toast.success(
        ban
          ? `${member.displayName} kicked and banned`
          : `${member.displayName} removed from group`
      );
    } catch (err) {
      toast.error(formatAppError(err, 'Unable to remove member'));
    }
  };

  const handleUnban = async (uid: string, name?: string) => {
    try {
      await unbanGroupMember(group, uid);
      toast.success(`Unbanned ${name || 'user'}`);
    } catch (err) {
      toast.error(formatAppError(err, 'Unable to unban user'));
    }
  };

  const handleToggleMute = async (member: UserPublicProfile, currentlyMuted: boolean) => {
    try {
      await toggleGroupMemberMute({
        group,
        targetUid: member.uid,
        muted: !currentlyMuted,
      });
      toast.success(
        currentlyMuted
          ? `${member.displayName} unmuted`
          : `${member.displayName} muted in this group`
      );
    } catch (err) {
      toast.error(formatAppError(err, 'Unable to update mute state'));
    }
  };

  const handleToggleAdmin = async (member: UserPublicProfile, currentlyAdmin: boolean) => {
    try {
      await toggleGroupMemberAdmin({
        group,
        targetUid: member.uid,
        makeAdmin: !currentlyAdmin,
      });
      toast.success(
        currentlyAdmin
          ? `${member.displayName} demoted to member`
          : `${member.displayName} promoted to admin`
      );
    } catch (err) {
      toast.error(formatAppError(err, 'Unable to update admin role'));
    }
  };

  const handleSaveDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editName.trim()) {
      toast.error('Group name is required');
      return;
    }
    setSavingDetails(true);
    try {
      await updateGroupProfileDoc(group, {
        name: editName,
        description: editDesc,
        category: editCategory,
        accentColor: editAccent,
        isPublic: editIsPublic,
      });
      toast.success('Group details saved');
    } catch (err) {
      toast.error(formatAppError(err, 'Unable to save details'));
    } finally {
      setSavingDetails(false);
    }
  };

  const handlePermissionToggle = async (key: keyof GroupPermissions) => {
    setSavingPerms(true);
    const nextPermissions: GroupPermissions = {
      ...permissions,
      [key]: !permissions[key],
    };
    try {
      await updateGroupProfileDoc(group, { permissions: nextPermissions });
      toast.success('Permissions updated');
    } catch (err) {
      toast.error(formatAppError(err, 'Unable to update permissions'));
    } finally {
      setSavingPerms(false);
    }
  };

  const handleSlowModeChange = async (sec: number) => {
    setSavingPerms(true);
    try {
      await updateGroupProfileDoc(group, { slowModeSec: sec });
      toast.success(sec === 0 ? 'Slow mode turned off' : `Slow mode set to ${sec}s`);
    } catch (err) {
      toast.error(formatAppError(err, 'Unable to update slow mode'));
    } finally {
      setSavingPerms(false);
    }
  };

  const handleTransferOwnership = async () => {
    if (!transferTargetUid) return;
    setTransferring(true);
    try {
      const targetUser = allUsers.find((u) => u.uid === transferTargetUid);
      await transferGroupOwnership(group, transferTargetUid);
      toast.success(
        `Ownership transferred to ${targetUser?.displayName || 'selected member'}`
      );
      setConfirmTransfer(false);
      setTransferTargetUid('');
    } catch (err) {
      toast.error(formatAppError(err, 'Unable to transfer ownership'));
    } finally {
      setTransferring(false);
    }
  };

  const handleLeave = async () => {
    if (isOwner) {
      toast.error('Transfer group ownership in Admin before leaving.');
      setActiveTab('admin');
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

  const tabs: Array<{ id: DrawerTab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'members', label: `Members (${group.memberIds.length})` },
    ...(isAdmin ? [{ id: 'admin' as const, label: 'Admin' }] : []),
    { id: 'media', label: `Media (${sharedAttachments.length})` },
  ];

  const selectedTransferMember = transferCandidates.find((m) => m.uid === transferTargetUid);

  return (
    <aside className="fixed inset-y-0 right-0 z-40 flex h-full w-full max-w-[360px] shrink-0 flex-col border-l border-border bg-card/95 backdrop-blur-md text-card-foreground shadow-2xl xl:static xl:z-auto xl:w-[340px] xl:shadow-none">
      {/* Drawer Header */}
      <div className="flex items-center justify-between border-b border-border/70 px-4 py-3 shrink-0">
        <div className="min-w-0">
          <h2 className="text-sm font-bold truncate">
            {group.kind === 'community' ? 'Community Hub' : 'Group Info'}
          </h2>
          <p className="text-[11px] text-muted-foreground truncate">
            {isOwner ? 'Owner access' : isAdmin ? 'Admin access' : 'Member view'}
          </p>
        </div>
        <Button size="icon" variant="ghost" className="h-9 w-9 rounded-full" onClick={onClose}>
          <X className="h-4 w-4" />
        </Button>
      </div>

      {/* Segmented Tabs */}
      <div className="px-3 py-2 border-b border-border/60 shrink-0">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-secondary/70 overflow-x-auto scrollbar-none">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex-1 min-w-fit px-2.5 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                  active
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Content */}
      <div className="flex-1 overflow-y-auto scrollbar-thin">
        {activeTab === 'overview' && (
          <div>
            <div
              className="h-20 w-full"
              style={{
                background: `linear-gradient(135deg, ${group.accentColor}45, ${group.accentColor}99)`,
              }}
            />
            <div className="px-5 pb-5 -mt-9 space-y-4">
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
                      onClick={() => photoInputRef.current?.click()}
                      className="absolute bottom-0 right-0 w-7 h-7 rounded-full bg-primary text-primary-foreground shadow grid place-items-center cursor-pointer"
                      title="Change group photo or 5s video avatar"
                    >
                      <Camera className="w-3.5 h-3.5" />
                    </button>
                    <input
                      ref={photoInputRef}
                      type="file"
                      accept="image/*,video/*"
                      onChange={handlePhotoChange}
                      className="hidden"
                    />
                  </>
                )}
              </div>

              <div>
                <h3 className="text-base font-bold">{group.name}</h3>
                <p className="text-xs text-muted-foreground flex items-center gap-1.5 mt-0.5 flex-wrap">
                  {group.isPublic ? (
                    <>
                      <Globe className="w-3.5 h-3.5 text-primary shrink-0" />
                      <span>Public Community</span>
                    </>
                  ) : (
                    <>
                      <Lock className="w-3.5 h-3.5 text-primary shrink-0" />
                      <span>Private Group</span>
                    </>
                  )}
                  {group.category && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{group.category}</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{group.memberIds.length} members</span>
                </p>
              </div>

              {group.description && (
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {group.description}
                </p>
              )}

              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-[40px] rounded-xl"
                  disabled={group.memberIds.length < 2}
                  onClick={() => onStartGroupCall('audio')}
                >
                  <Phone className="h-3.5 w-3.5 mr-1.5" />
                  <span>Group Audio</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="min-h-[40px] rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground"
                  disabled={group.memberIds.length < 2}
                  onClick={() => onStartGroupCall('video')}
                >
                  <Video className="h-3.5 w-3.5 mr-1.5" />
                  <span>Group Video</span>
                </Button>
              </div>

              {/* Active Policy Summary */}
              <div className="rounded-2xl border border-border/70 bg-secondary/40 p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold flex items-center gap-1.5">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-primary" />
                    Room Policy
                  </span>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('admin')}
                      className="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                    >
                      Configure
                    </button>
                  )}
                </div>
                <div className="text-[11px] text-muted-foreground space-y-1">
                  <div className="flex items-center justify-between">
                    <span>Member messaging</span>
                    <span className="font-medium text-foreground">
                      {permissions.sendMessages ? 'Enabled' : 'Admins only'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>Media &amp; voice notes</span>
                    <span className="font-medium text-foreground">
                      {permissions.sendMedia ? 'Allowed' : 'Restricted'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>Slow mode</span>
                    <span className="font-medium text-foreground tabular-nums">
                      {group.slowModeSec ? `${group.slowModeSec}s` : 'Off'}
                    </span>
                  </div>
                </div>
              </div>

              {group.pinnedPreview && (
                <div className="rounded-2xl border border-primary/25 bg-primary/5 p-3 space-y-1">
                  <div className="text-[11px] font-semibold text-primary flex items-center gap-1">
                    <Pin className="w-3 h-3" /> Pinned Message
                  </div>
                  <p className="text-xs text-muted-foreground line-clamp-2">
                    {group.pinnedPreview}
                  </p>
                </div>
              )}

              {!isOwner ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full min-h-[42px] rounded-xl text-destructive border-destructive/30 hover:bg-destructive/10"
                  onClick={() => void handleLeave()}
                >
                  <LeaveIcon className="w-3.5 h-3.5 mr-1.5" />
                  Leave {group.kind === 'community' ? 'Community' : 'Group'}
                </Button>
              ) : (
                <button
                  type="button"
                  onClick={() => setActiveTab('admin')}
                  className="w-full rounded-xl border border-border/70 px-3 py-2.5 text-left text-[11px] text-muted-foreground hover:bg-secondary/50 flex items-center justify-between cursor-pointer"
                >
                  <span>Want to leave? Transfer ownership first</span>
                  <ArrowRightLeft className="w-3.5 h-3.5 text-primary shrink-0" />
                </button>
              )}
            </div>
          </div>
        )}

        {activeTab === 'members' && (
          <div className="p-4 space-y-3">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder="Search members…"
                  className="h-9 pl-8 rounded-xl text-xs"
                />
              </div>
              {canAddMembers && (
                <Button
                  size="sm"
                  variant={addingMembers ? 'default' : 'outline'}
                  className="h-9 px-3 rounded-xl text-xs shrink-0"
                  onClick={() => setAddingMembers((v) => !v)}
                >
                  <Plus className="w-3.5 h-3.5 mr-1" />
                  {addingMembers ? 'Done' : 'Add'}
                </Button>
              )}
            </div>

            {addingMembers && canAddMembers && (
              <div className="rounded-2xl border border-primary/30 bg-primary/5 p-2.5 space-y-1.5">
                <div className="text-[11px] font-semibold text-primary px-1">
                  Add people to {group.name}
                </div>
                {nonMembers.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground px-1 py-2">
                    No matching contacts left to add.
                  </p>
                ) : (
                  <div className="max-h-44 overflow-y-auto scrollbar-thin space-y-1">
                    {nonMembers.map((u) => (
                      <button
                        key={u.uid}
                        type="button"
                        onClick={() => void handleAddMember(u.uid)}
                        className="w-full min-h-[40px] px-2.5 py-1.5 rounded-xl hover:bg-primary/15 flex items-center justify-between gap-2 text-xs cursor-pointer"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Avatar className="w-7 h-7 shrink-0">
                            {u.avatarUrl && <AvatarImage src={u.avatarUrl} alt={u.displayName} />}
                            <AvatarFallback className="text-[10px]">
                              {u.displayName.charAt(0)}
                            </AvatarFallback>
                          </Avatar>
                          <span className="truncate font-medium">{u.displayName}</span>
                        </div>
                        <Plus className="w-3.5 h-3.5 text-primary shrink-0" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              {filteredMembers.map((m) => {
                const online = onlineAccounts.includes(m.uid);
                const memberIsOwner = m.uid === group.ownerId;
                const memberIsAdmin = group.adminIds.includes(m.uid);
                const memberIsMuted = restrictedSet.has(m.uid);
                const canActOnMember = isAdmin && !memberIsOwner && m.uid !== currentUser.uid;

                return (
                  <div
                    key={m.uid}
                    className="rounded-2xl bg-secondary/45 border border-border/50 px-3 py-2.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="relative shrink-0">
                          <Avatar className="w-9 h-9">
                            {m.avatarUrl && <AvatarImage src={m.avatarUrl} alt={m.displayName} />}
                            <AvatarFallback className="text-xs font-semibold">
                              {m.displayName.charAt(0)}
                            </AvatarFallback>
                          </Avatar>
                          <span
                            className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border-2 border-card ${
                              online ? 'bg-success' : 'bg-muted-foreground/40'
                            }`}
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1 text-xs font-semibold truncate">
                            <span className="truncate">{m.displayName}</span>
                            <VerifiedBadge tier={m.verifiedBadge} size="xs" />
                          </div>
                          <div className="text-[11px] text-muted-foreground truncate flex items-center gap-1">
                            <span>
                              {memberIsOwner
                                ? 'Owner'
                                : memberIsAdmin
                                ? 'Admin'
                                : 'Member'}
                            </span>
                            {memberIsMuted && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-destructive font-medium">Muted</span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span className="truncate">{m.handle}</span>
                          </div>
                        </div>
                      </div>

                      {memberIsOwner && (
                        <Crown className="w-4 h-4 text-amber-500 shrink-0" aria-label="Owner" />
                      )}
                    </div>

                    {canActOnMember && (
                      <div className="flex items-center gap-1 pt-1 border-t border-border/50">
                        <button
                          type="button"
                          onClick={() => void handleToggleAdmin(m, memberIsAdmin)}
                          className="flex-1 h-7 px-2 rounded-lg bg-card/80 hover:bg-secondary text-[10.5px] font-medium flex items-center justify-center gap-1 cursor-pointer"
                          title={memberIsAdmin ? 'Demote admin' : 'Promote to admin'}
                        >
                          {memberIsAdmin ? (
                            <>
                              <ShieldOff className="w-3 h-3 text-muted-foreground" />
                              <span>Demote</span>
                            </>
                          ) : (
                            <>
                              <ShieldCheck className="w-3 h-3 text-primary" />
                              <span>Admin</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleMute(m, memberIsMuted)}
                          className="flex-1 h-7 px-2 rounded-lg bg-card/80 hover:bg-secondary text-[10.5px] font-medium flex items-center justify-center gap-1 cursor-pointer"
                          title={memberIsMuted ? 'Unmute member' : 'Mute member'}
                        >
                          {memberIsMuted ? (
                            <>
                              <Volume2 className="w-3 h-3 text-primary" />
                              <span>Unmute</span>
                            </>
                          ) : (
                            <>
                              <VolumeX className="w-3 h-3 text-amber-500" />
                              <span>Mute</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleKickOrBan(m, false)}
                          className="h-7 px-2 rounded-lg bg-card/80 hover:bg-destructive/15 text-destructive text-[10.5px] font-medium flex items-center justify-center gap-1 cursor-pointer"
                          title="Kick from group"
                        >
                          <UserMinus className="w-3 h-3" />
                          <span>Kick</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleKickOrBan(m, true)}
                          className="h-7 w-7 rounded-lg bg-card/80 hover:bg-destructive/20 text-destructive grid place-items-center cursor-pointer shrink-0"
                          title="Kick & Ban from group"
                          aria-label={`Ban ${m.displayName}`}
                        >
                          <Ban className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {isAdmin && bannedUsers.length > 0 && (
              <div className="pt-3 border-t border-border/60 space-y-2">
                <h4 className="text-xs font-semibold text-destructive flex items-center gap-1.5">
                  <Ban className="w-3.5 h-3.5" />
                  Banned Users · {bannedUsers.length}
                </h4>
                <div className="space-y-1.5">
                  {bannedUsers.map(({ uid, profile }) => (
                    <div
                      key={uid}
                      className="flex items-center justify-between gap-2 rounded-xl bg-destructive/5 border border-destructive/20 px-3 py-2 text-xs"
                    >
                      <span className="truncate font-medium">
                        {profile?.displayName || uid.slice(0, 12)}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleUnban(uid, profile?.displayName)}
                        className="text-[11px] font-semibold text-primary hover:underline cursor-pointer shrink-0"
                      >
                        Unban
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'admin' && isAdmin && (
          <div className="p-4 space-y-5">
            {/* Group Details Editor */}
            <form onSubmit={(e) => void handleSaveDetails(e)} className="space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-bold">
                <Settings2 className="w-3.5 h-3.5 text-primary" />
                <span>Group Settings</span>
              </div>

              <div className="space-y-2">
                <label className="text-[11px] font-medium text-muted-foreground block">
                  Name
                </label>
                <Input
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  maxLength={60}
                  className="h-9 rounded-xl text-xs"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-medium text-muted-foreground block">
                  Description
                </label>
                <textarea
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  maxLength={240}
                  rows={2}
                  placeholder="Describe the purpose or rules of this room…"
                  className="w-full rounded-xl bg-input border border-border px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring/50 resize-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1.5">
                  <label className="text-[11px] font-medium text-muted-foreground block">
                    Category
                  </label>
                  <Input
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value)}
                    maxLength={32}
                    placeholder="e.g. Team"
                    className="h-9 rounded-xl text-xs"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[11px] font-medium text-muted-foreground block">
                    Visibility
                  </label>
                  <button
                    type="button"
                    onClick={() => setEditIsPublic((v) => !v)}
                    className="w-full h-9 rounded-xl border border-border bg-secondary/60 px-2.5 text-xs font-medium flex items-center justify-between cursor-pointer"
                  >
                    <span>{editIsPublic ? 'Public' : 'Private'}</span>
                    {editIsPublic ? (
                      <Globe className="w-3.5 h-3.5 text-primary" />
                    ) : (
                      <Lock className="w-3.5 h-3.5 text-primary" />
                    )}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-medium text-muted-foreground block">
                  Accent Color
                </label>
                <div className="flex items-center gap-2">
                  {ACCENT_PALETTE.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setEditAccent(hex)}
                      style={{ backgroundColor: hex }}
                      className={`w-7 h-7 rounded-full grid place-items-center cursor-pointer transition-transform ${
                        editAccent === hex
                          ? 'ring-2 ring-offset-2 ring-offset-card ring-primary scale-105'
                          : 'opacity-80 hover:opacity-100'
                      }`}
                      aria-label={`Select color ${hex}`}
                    >
                      {editAccent === hex && <Check className="w-3.5 h-3.5 text-white" />}
                    </button>
                  ))}
                </div>
              </div>

              <Button
                type="submit"
                size="sm"
                disabled={savingDetails}
                className="w-full h-9 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold"
              >
                {savingDetails ? 'Saving…' : 'Save Group Details'}
              </Button>
            </form>

            {/* Chatting Permissions */}
            <div className="pt-4 border-t border-border/60 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold">
                <Shield className="w-3.5 h-3.5 text-primary" />
                <span>Chatting Permissions</span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Control what non-admin members can do in this group.
              </p>

              {(
                [
                  {
                    key: 'sendMessages' as const,
                    label: 'Send Messages',
                    desc: 'Allow members to post encrypted text & replies',
                  },
                  {
                    key: 'sendMedia' as const,
                    label: 'Send Media & Voice',
                    desc: 'Allow photos, documents, and voice notes',
                  },
                  {
                    key: 'addMembers' as const,
                    label: 'Add Members',
                    desc: 'Allow regular members to invite contacts',
                  },
                  {
                    key: 'pinMessages' as const,
                    label: 'Pin Messages',
                    desc: 'Allow members to pin announcements',
                  },
                ] as const
              ).map((item) => {
                const enabled = permissions[item.key];
                return (
                  <button
                    key={item.key}
                    type="button"
                    disabled={savingPerms}
                    onClick={() => void handlePermissionToggle(item.key)}
                    className="w-full rounded-xl border border-border/70 bg-secondary/40 hover:bg-secondary/70 px-3 py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer disabled:opacity-60"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold">{item.label}</div>
                      <div className="text-[10.5px] text-muted-foreground">{item.desc}</div>
                    </div>
                    <span
                      className={`w-9 h-5 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                        enabled ? 'bg-primary justify-end' : 'bg-muted-foreground/30 justify-start'
                      }`}
                    >
                      <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
                    </span>
                  </button>
                );
              })}

              {/* Slow Mode */}
              <div className="pt-1 space-y-1.5">
                <div className="text-xs font-semibold flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-primary" />
                  <span>Slow Mode Cooldown</span>
                </div>
                <div className="grid grid-cols-5 gap-1">
                  {SLOW_MODE_OPTIONS.map((opt) => {
                    const active = (group.slowModeSec || 0) === opt.sec;
                    return (
                      <button
                        key={opt.sec}
                        type="button"
                        disabled={savingPerms}
                        onClick={() => void handleSlowModeChange(opt.sec)}
                        className={`h-8 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                          active
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-secondary/70 text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Owner Role Transfer (Owner Only) */}
            {isOwner && (
              <div className="pt-4 border-t border-border/60 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-amber-500">
                  <Crown className="w-3.5 h-3.5" />
                  <span>Transfer Ownership</span>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Hand over full owner rights of this {group.kind} to another member. You will remain an admin afterward.
                </p>

                {transferCandidates.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground italic">
                    Add at least one more member before transferring ownership.
                  </p>
                ) : (
                  <div className="space-y-2">
                    <select
                      value={transferTargetUid}
                      onChange={(e) => {
                        setTransferTargetUid(e.target.value);
                        setConfirmTransfer(false);
                      }}
                      className="w-full h-9 rounded-xl bg-input border border-border px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring/50"
                    >
                      <option value="">Select a new owner…</option>
                      {transferCandidates.map((m) => (
                        <option key={m.uid} value={m.uid}>
                          {m.displayName} ({m.handle})
                        </option>
                      ))}
                    </select>

                    {transferTargetUid && !confirmTransfer && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setConfirmTransfer(true)}
                        className="w-full h-9 rounded-xl border-amber-500/40 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 text-xs font-semibold"
                      >
                        <ArrowRightLeft className="w-3.5 h-3.5 mr-1.5" />
                        Transfer Ownership
                      </Button>
                    )}

                    {confirmTransfer && selectedTransferMember && (
                      <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2">
                        <p className="text-[11px] font-medium text-foreground">
                          Make <span className="font-bold">{selectedTransferMember.displayName}</span> the new owner of {group.name}?
                        </p>
                        <div className="flex items-center gap-2">
                          <Button
                            type="button"
                            size="sm"
                            disabled={transferring}
                            onClick={() => void handleTransferOwnership()}
                            className="flex-1 h-8 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold"
                          >
                            {transferring ? 'Transferring…' : 'Confirm Transfer'}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => setConfirmTransfer(false)}
                            className="h-8 rounded-lg text-xs"
                          >
                            Cancel
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === 'media' && (
          <div className="p-4 space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold flex items-center gap-1.5">
                  <ImageIcon className="w-3.5 h-3.5 text-primary" />
                  <span>Photos &amp; Videos</span>
                </h4>
                <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                  {mediaAttachments.length}
                </span>
              </div>
              {mediaAttachments.length === 0 ? (
                <p className="text-xs text-muted-foreground">No media shared yet.</p>
              ) : (
                <div className="space-y-1.5">
                  {mediaAttachments.map((file) => (
                    <div
                      key={file.id}
                      className="flex items-center gap-2.5 rounded-xl border border-border bg-secondary/35 p-2.5"
                    >
                      <ImageIcon className="h-4 w-4 text-primary shrink-0" />
                      <div className="min-w-0 flex-1">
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

            <div className="pt-3 border-t border-border/60 space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-primary" />
                  <span>Documents &amp; Audio</span>
                </h4>
                <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                  {documentAttachments.length}
                </span>
              </div>
              {documentAttachments.length === 0 ? (
                <p className="text-xs text-muted-foreground">No documents or audio shared yet.</p>
              ) : (
                <div className="space-y-1.5">
                  {documentAttachments.map((file) => (
                    <div
                      key={file.id}
                      className="flex items-center gap-2.5 rounded-xl border border-border bg-secondary/35 p-2.5"
                    >
                      <FileText className="h-4 w-4 text-primary shrink-0" />
                      <div className="min-w-0 flex-1">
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
        )}
      </div>

      <AvatarMediaEditorModal
        open={editorOpen}
        file={editorFile}
        title="Crop Group Photo or 5s Video"
        defaultMask="square"
        onOpenChange={(next) => {
          setEditorOpen(next);
          if (!next) setEditorFile(null);
        }}
        onComplete={async (url) => {
          await updateGroupProfileDoc(group, { photoUrl: url });
          toast.success('Group avatar updated');
        }}
      />
    </aside>
  );
};
