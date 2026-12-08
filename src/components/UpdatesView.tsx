import React, { useMemo, useState } from 'react';
import {
  Camera,
  ChevronRight,
  Globe,
  MessageCircle,
  Pencil,
  Plus,
  Radio,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { GroupDoc, StatusUpdateDoc, UserPublicProfile } from '../types/chat';
import { formatAppError } from '../lib/firebase';
import { createStatusUpdateDoc, deleteStatusUpdateDoc } from '../lib/realtimeClient';
import { RichEmojiText } from './RichEmojiText';
import { VerifiedBadge } from './VerifiedBadge';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from './ui/dialog';

interface UpdatesViewProps {
  currentUser: UserPublicProfile;
  statuses: StatusUpdateDoc[];
  publicCommunities: GroupDoc[];
  allUsers: UserPublicProfile[];
  onOpenCommunity: (group: GroupDoc) => void;
  onCreateChannel: () => void;
  onReplyToAuthor: (authorUid: string) => void;
  mode?: 'sidebar' | 'workspace';
}

const STATUS_COLORS = [
  '#1DAB61',
  '#0F766E',
  '#1D4ED8',
  '#6D28D9',
  '#BE123C',
  '#B45309',
  '#1E293B',
];

function formatRelativeTime(ms: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ago`;
}

export const UpdatesView: React.FC<UpdatesViewProps> = ({
  currentUser,
  statuses,
  publicCommunities,
  allUsers,
  onOpenCommunity,
  onCreateChannel,
  onReplyToAuthor,
  mode = 'sidebar',
}) => {
  const [composerOpen, setComposerOpen] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [statusBg, setStatusBg] = useState(STATUS_COLORS[0]);
  const [posting, setPosting] = useState(false);
  const [viewingAuthorId, setViewingAuthorId] = useState<string | null>(null);
  const [viewingIndex, setViewingIndex] = useState(0);

  const groupedStatuses = useMemo(() => {
    const now = Date.now();
    const active = statuses.filter((s) => s.expiresAtMs > now);
    const byAuthor = new Map<string, StatusUpdateDoc[]>();

    for (const st of active) {
      const arr = byAuthor.get(st.authorId) || [];
      arr.push(st);
      byAuthor.set(st.authorId, arr);
    }

    for (const [, list] of byAuthor) {
      list.sort(
        (a, b) =>
          (b.createdAt?.toMillis?.() || b.expiresAtMs) -
          (a.createdAt?.toMillis?.() || a.expiresAtMs)
      );
    }

    const myList = byAuthor.get(currentUser.uid) || [];
    const others = Array.from(byAuthor.entries())
      .filter(([uid]) => uid !== currentUser.uid)
      .map(([uid, items]) => {
        const liveProfile = allUsers.find((u) => u.uid === uid);
        return {
          authorId: uid,
          authorName: liveProfile?.displayName || items[0].authorName,
          authorAvatarUrl: liveProfile?.avatarUrl ?? items[0].authorAvatarUrl,
          authorBadge: liveProfile?.verifiedBadge || items[0].authorBadge,
          items,
          latestAt: items[0].createdAt?.toMillis?.() || Date.now(),
        };
      })
      .sort((a, b) => b.latestAt - a.latestAt);

    return { myList, others, byAuthor };
  }, [statuses, currentUser.uid, allUsers]);

  const activeViewerItems = viewingAuthorId
    ? groupedStatuses.byAuthor.get(viewingAuthorId) || []
    : [];
  const activeStatus = activeViewerItems[viewingIndex] || null;

  const handlePublishStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!statusText.trim() || posting) return;
    setPosting(true);
    try {
      await createStatusUpdateDoc({
        author: currentUser,
        text: statusText.trim(),
        bgColor: statusBg,
      });
      toast.success('Status update shared for 24 hours');
      setStatusText('');
      setComposerOpen(false);
    } catch (err) {
      toast.error(formatAppError(err, 'Unable to post status'));
    } finally {
      setPosting(false);
    }
  };

  const handleDeleteStatus = async (st: StatusUpdateDoc) => {
    try {
      await deleteStatusUpdateDoc(st.id);
      toast.success('Status removed');
      if (activeViewerItems.length <= 1) {
        setViewingAuthorId(null);
        setViewingIndex(0);
      } else {
        setViewingIndex((idx) => Math.max(0, idx - 1));
      }
    } catch (err) {
      toast.error(formatAppError(err, 'Unable to delete status'));
    }
  };

  const openViewer = (authorId: string) => {
    const items = groupedStatuses.byAuthor.get(authorId);
    if (!items || items.length === 0) {
      if (authorId === currentUser.uid) setComposerOpen(true);
      return;
    }
    setViewingAuthorId(authorId);
    setViewingIndex(0);
  };

  const latestMine = groupedStatuses.myList[0];

  if (mode === 'workspace') {
    return (
      <div className="flex-1 flex flex-col h-full overflow-y-auto scrollbar-thin bg-background p-6 lg:p-10">
        <div className="max-w-3xl mx-auto w-full space-y-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-2xl font-bold tracking-tight">Updates &amp; Channels</h2>
              <p className="text-sm text-muted-foreground mt-1">
                Share 24-hour status updates with contacts and explore public broadcast channels.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                className="h-10 rounded-full"
                onClick={onCreateChannel}
              >
                <Plus className="w-4 h-4 mr-1.5" />
                New Channel
              </Button>
              <Button
                type="button"
                className="h-10 rounded-full bg-primary text-primary-foreground hover:bg-primary/90"
                onClick={() => setComposerOpen(true)}
              >
                <Pencil className="w-4 h-4 mr-1.5" />
                Post Status
              </Button>
            </div>
          </div>

          {/* Featured Status Strip */}
          <section className="rounded-3xl bg-card border border-border p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold uppercase tracking-wider text-muted-foreground">
                Status Updates
              </h3>
              <span className="text-xs text-muted-foreground tabular-nums">
                {groupedStatuses.myList.length + groupedStatuses.others.length} active
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {/* My Status Card */}
              <button
                type="button"
                onClick={() =>
                  latestMine ? openViewer(currentUser.uid) : setComposerOpen(true)
                }
                className="rounded-2xl border border-border bg-secondary/40 hover:bg-secondary/80 p-3.5 flex items-center gap-3 text-left transition-colors cursor-pointer"
              >
                <div className="relative shrink-0">
                  <Avatar
                    className={`w-12 h-12 ${
                      latestMine ? 'ring-2 ring-primary ring-offset-2 ring-offset-card' : ''
                    }`}
                  >
                    {currentUser.avatarUrl && (
                      <AvatarImage src={currentUser.avatarUrl} alt={currentUser.displayName} />
                    )}
                    <AvatarFallback
                      className="text-white font-semibold"
                      style={{ backgroundColor: currentUser.accentColor }}
                    >
                      {currentUser.displayName.charAt(0).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <span
                    onClick={(e) => {
                      e.stopPropagation();
                      setComposerOpen(true);
                    }}
                    className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-primary text-primary-foreground border-2 border-card grid place-items-center"
                  >
                    <Plus className="w-3 h-3" />
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-sm truncate">My status</p>
                  <p className="text-xs text-muted-foreground truncate">
                    {latestMine ? (
                      <RichEmojiText text={latestMine.text} linkify={false} />
                    ) : (
                      'Tap to share a 24h status update'
                    )}
                  </p>
                </div>
              </button>

              {groupedStatuses.others.map((entry) => (
                <button
                  key={entry.authorId}
                  type="button"
                  onClick={() => openViewer(entry.authorId)}
                  className="rounded-2xl border border-border bg-secondary/40 hover:bg-secondary/80 p-3.5 flex items-center gap-3 text-left transition-colors cursor-pointer"
                >
                  <Avatar className="w-12 h-12 ring-2 ring-primary ring-offset-2 ring-offset-card shrink-0">
                    {entry.authorAvatarUrl && (
                      <AvatarImage src={entry.authorAvatarUrl} alt={entry.authorName} />
                    )}
                    <AvatarFallback className="bg-primary text-primary-foreground font-semibold">
                      {entry.authorName.charAt(0).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1">
                      <span className="font-semibold text-sm truncate">{entry.authorName}</span>
                      <VerifiedBadge tier={entry.authorBadge} size="xs" />
                    </div>
                    <p className="text-xs text-muted-foreground truncate">
                      {formatRelativeTime(entry.latestAt)} · {entry.items.length} update
                      {entry.items.length === 1 ? '' : 's'}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          </section>

          {/* Public Channels Grid */}
          <section className="rounded-3xl bg-card border border-border p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold">Public Channels &amp; Broadcasts</h3>
                <p className="text-xs text-muted-foreground">
                  Open encrypted topic channels from communities across AirHub.
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-primary font-semibold"
                onClick={onCreateChannel}
              >
                Explore &amp; Create
              </Button>
            </div>

            {publicCommunities.length === 0 ? (
              <div className="rounded-2xl bg-secondary/50 p-8 text-center space-y-3">
                <Radio className="w-8 h-8 text-primary mx-auto" />
                <p className="text-sm font-semibold">No public channels yet</p>
                <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                  Launch a public community channel to share announcements and collaborate openly.
                </p>
                <Button
                  type="button"
                  size="sm"
                  className="rounded-full bg-primary text-primary-foreground"
                  onClick={onCreateChannel}
                >
                  Create Channel
                </Button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {publicCommunities.map((ch) => {
                  const isMember = ch.memberIds.includes(currentUser.uid);
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => onOpenCommunity(ch)}
                      className="rounded-2xl border border-border bg-secondary/35 hover:bg-secondary/75 p-4 flex items-center gap-3.5 text-left transition-colors cursor-pointer"
                    >
                      <Avatar className="w-12 h-12 shrink-0">
                        {ch.photoUrl && <AvatarImage src={ch.photoUrl} alt={ch.name} />}
                        <AvatarFallback
                          className="text-white font-bold"
                          style={{ backgroundColor: ch.accentColor }}
                        >
                          {ch.name.charAt(0).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-sm truncate">{ch.name}</span>
                          <span className="text-[11px] font-semibold text-primary shrink-0">
                            {isMember ? 'Joined' : 'Follow'}
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground truncate mt-0.5">
                          {ch.description || ch.lastMessagePreview || 'Public Channel'}
                        </p>
                        <p className="text-[11px] text-muted-foreground mt-1 flex items-center gap-1 tabular-nums">
                          <Users className="w-3 h-3" /> {ch.memberIds.length} members
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Status Composer Modal */}
        {renderComposerModal()}
        {/* Status Fullscreen Viewer */}
        {renderStatusViewer()}
      </div>
    );
  }

  function renderComposerModal() {
    return (
      <Dialog open={composerOpen} onOpenChange={setComposerOpen}>
        <DialogContent className="max-w-md p-0 overflow-hidden rounded-3xl bg-card border-border">
          <DialogHeader className="px-5 pt-5 pb-3 border-b border-border/70">
            <DialogTitle className="flex items-center gap-2 text-base font-bold">
              <Camera className="w-5 h-5 text-primary" />
              <span>Share Status Update</span>
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handlePublishStatus} className="p-5 space-y-4">
            <div
              className="rounded-3xl p-6 min-h-[190px] flex items-center justify-center text-center shadow-inner transition-colors"
              style={{ backgroundColor: statusBg }}
            >
              <textarea
                rows={4}
                maxLength={280}
                value={statusText}
                onChange={(e) => setStatusText(e.target.value)}
                placeholder="Type a status update (visible for 24h)…"
                className="w-full bg-transparent text-white placeholder:text-white/70 text-lg font-semibold text-center resize-none focus:outline-none"
                autoFocus
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {STATUS_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setStatusBg(hex)}
                    aria-label={`Status background ${hex}`}
                    className={`w-7 h-7 rounded-full border-2 cursor-pointer transition-transform ${
                      statusBg === hex ? 'border-foreground scale-110' : 'border-transparent'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
              <span className="text-[11px] text-muted-foreground tabular-nums">
                {statusText.length}/280
              </span>
            </div>

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                className="rounded-full"
                onClick={() => setComposerOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={posting || !statusText.trim()}
                className="rounded-full bg-primary text-primary-foreground hover:bg-primary/90 px-5"
              >
                {posting ? 'Sharing…' : 'Share Status'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    );
  }

  function renderStatusViewer() {
    if (!activeStatus) return null;
    const isMine = activeStatus.authorId === currentUser.uid;
    return (
      <div
        className="fixed inset-0 z-50 flex flex-col justify-between p-4 pt-safe pb-safe text-white"
        style={{ backgroundColor: activeStatus.bgColor }}
      >
        <div>
          {/* Progress segments */}
          <div className="flex gap-1.5 mb-3">
            {activeViewerItems.map((st, idx) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setViewingIndex(idx)}
                className="flex-1 h-1 rounded-full bg-white/30 overflow-hidden cursor-pointer"
                aria-label={`Status ${idx + 1}`}
              >
                <div
                  className={`h-full rounded-full bg-white transition-all ${
                    idx <= viewingIndex ? 'w-full' : 'w-0'
                  }`}
                />
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Avatar className="w-10 h-10 ring-2 ring-white/40 shrink-0">
                {activeStatus.authorAvatarUrl && (
                  <AvatarImage src={activeStatus.authorAvatarUrl} alt={activeStatus.authorName} />
                )}
                <AvatarFallback className="bg-black/30 text-white font-semibold">
                  {activeStatus.authorName.charAt(0).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-sm truncate">
                    {isMine ? 'My status' : activeStatus.authorName}
                  </span>
                  <VerifiedBadge tier={activeStatus.authorBadge} size="xs" />
                </div>
                <p className="text-xs text-white/80">
                  {formatRelativeTime(
                    activeStatus.createdAt?.toMillis?.() || Date.now()
                  )}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              {isMine && (
                <button
                  type="button"
                  onClick={() => void handleDeleteStatus(activeStatus)}
                  className="w-10 h-10 rounded-full bg-black/25 hover:bg-black/45 grid place-items-center cursor-pointer"
                  title="Delete status"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setViewingAuthorId(null)}
                className="w-10 h-10 rounded-full bg-black/25 hover:bg-black/45 grid place-items-center cursor-pointer"
                aria-label="Close status viewer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>

        {/* Center text & tap navigation */}
        <div
          className="flex-1 flex items-center justify-center px-6 text-center select-none cursor-pointer"
          onClick={() => {
            if (viewingIndex + 1 < activeViewerItems.length) {
              setViewingIndex(viewingIndex + 1);
            } else {
              setViewingAuthorId(null);
            }
          }}
        >
          <p className="text-2xl sm:text-3xl font-bold leading-snug max-w-xl break-words">
            <RichEmojiText text={activeStatus.text} />
          </p>
        </div>

        <div className="flex justify-center pb-3">
          {!isMine ? (
            <Button
              type="button"
              variant="secondary"
              className="rounded-full bg-black/35 text-white border border-white/25 hover:bg-black/55"
              onClick={() => {
                setViewingAuthorId(null);
                onReplyToAuthor(activeStatus.authorId);
              }}
            >
              <MessageCircle className="w-4 h-4 mr-1.5" />
              Reply in encrypted chat
            </Button>
          ) : (
            <Button
              type="button"
              variant="secondary"
              className="rounded-full bg-black/35 text-white border border-white/25 hover:bg-black/55"
              onClick={() => {
                setViewingAuthorId(null);
                setComposerOpen(true);
              }}
            >
              <Plus className="w-4 h-4 mr-1.5" />
              Add another status
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto scrollbar-thin px-3 py-3 space-y-5">
      {/* Status Section */}
      <section className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-base font-bold tracking-tight">Status</h2>
          <button
            type="button"
            onClick={() => setComposerOpen(true)}
            className="text-xs font-semibold text-primary hover:underline flex items-center gap-1 cursor-pointer"
          >
            <Pencil className="w-3.5 h-3.5" /> Add
          </button>
        </div>

        {/* Add / My Status row */}
        <button
          type="button"
          onClick={() => (latestMine ? openViewer(currentUser.uid) : setComposerOpen(true))}
          className="w-full min-h-[64px] rounded-2xl px-2 py-2 flex items-center gap-3 hover:bg-secondary/70 transition-colors text-left cursor-pointer"
        >
          <div className="relative shrink-0">
            <Avatar
              className={`w-12 h-12 ${
                latestMine ? 'ring-2 ring-primary ring-offset-2 ring-offset-card' : ''
              }`}
            >
              {currentUser.avatarUrl && (
                <AvatarImage src={currentUser.avatarUrl} alt={currentUser.displayName} />
              )}
              <AvatarFallback
                className="text-white font-semibold"
                style={{ backgroundColor: currentUser.accentColor }}
              >
                {currentUser.displayName.charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <span
              onClick={(e) => {
                e.stopPropagation();
                setComposerOpen(true);
              }}
              className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-primary text-primary-foreground border-2 border-card grid place-items-center"
              title="New status"
            >
              <Plus className="w-3 h-3" />
            </span>
          </div>

          <div className="min-w-0 flex-1">
            <p className="font-semibold text-sm">Add status</p>
            <p className="text-xs text-muted-foreground truncate">
              {latestMine ? (
                <>
                  <RichEmojiText text={latestMine.text} linkify={false} /> ·{' '}
                  {formatRelativeTime(latestMine.createdAt?.toMillis?.() || Date.now())}
                </>
              ) : (
                'Disappears after 24 hours'
              )}
            </p>
          </div>
        </button>

        {/* Recent Updates */}
        {groupedStatuses.others.length > 0 && (
          <div className="space-y-1 pt-1">
            <p className="px-1 text-xs font-semibold text-muted-foreground">Recent updates</p>
            {groupedStatuses.others.map((entry) => (
              <button
                key={entry.authorId}
                type="button"
                onClick={() => openViewer(entry.authorId)}
                className="w-full min-h-[60px] rounded-2xl px-2 py-2 flex items-center gap-3 hover:bg-secondary/70 transition-colors text-left cursor-pointer"
              >
                <Avatar className="w-12 h-12 ring-2 ring-primary ring-offset-2 ring-offset-card shrink-0">
                  {entry.authorAvatarUrl && (
                    <AvatarImage src={entry.authorAvatarUrl} alt={entry.authorName} />
                  )}
                  <AvatarFallback className="bg-primary text-primary-foreground font-semibold">
                    {entry.authorName.charAt(0).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-sm truncate">{entry.authorName}</span>
                    <VerifiedBadge tier={entry.authorBadge} size="xs" />
                  </div>
                  <p className="text-xs text-muted-foreground truncate">
                    {formatRelativeTime(entry.latestAt)} ·{' '}
                    <RichEmojiText text={entry.items[0].text} linkify={false} />
                  </p>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Channels Section */}
      <section className="space-y-2 pt-2 border-t border-border/60">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-base font-bold tracking-tight">Channels</h2>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="h-8 rounded-full px-3 text-xs font-semibold"
            onClick={onCreateChannel}
          >
            Explore
          </Button>
        </div>

        <p className="px-1 text-xs text-muted-foreground">
          Stay updated on public communities and announcements across AirHub.
        </p>

        {publicCommunities.length === 0 ? (
          <div className="rounded-2xl bg-secondary/50 p-4 text-center space-y-2">
            <Globe className="w-6 h-6 text-primary mx-auto" />
            <p className="text-xs text-muted-foreground">
              No public channels yet. Create one to broadcast updates.
            </p>
          </div>
        ) : (
          <div className="space-y-1">
            {publicCommunities.map((ch) => {
              const joined = ch.memberIds.includes(currentUser.uid);
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => onOpenCommunity(ch)}
                  className="w-full min-h-[60px] rounded-2xl px-2 py-2 flex items-center gap-3 hover:bg-secondary/70 transition-colors text-left cursor-pointer"
                >
                  <Avatar className="w-11 h-11 shrink-0">
                    {ch.photoUrl && <AvatarImage src={ch.photoUrl} alt={ch.name} />}
                    <AvatarFallback
                      className="text-white font-semibold"
                      style={{ backgroundColor: ch.accentColor }}
                    >
                      {ch.name.charAt(0).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm truncate">{ch.name}</span>
                      <span className="text-[11px] font-semibold text-primary shrink-0 flex items-center gap-0.5">
                        {joined ? 'Open' : 'Follow'}
                        <ChevronRight className="w-3.5 h-3.5" />
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground truncate">
                      {ch.memberIds.length} members · {ch.category || 'Community'}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {renderComposerModal()}
      {renderStatusViewer()}
    </div>
  );
};
