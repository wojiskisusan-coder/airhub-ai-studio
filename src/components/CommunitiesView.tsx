import React, { useMemo } from 'react';
import { ArrowRight, Globe, Lock, Megaphone, Plus, Users } from 'lucide-react';
import { GroupDoc, UserPublicProfile } from '../types/chat';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import { Button } from './ui/button';

interface CommunitiesViewProps {
  currentUser: UserPublicProfile;
  groups: GroupDoc[];
  publicCommunities: GroupDoc[];
  onCreateCommunity: () => void;
  onBrowsePublic: () => void;
  onSelectGroup: (group: GroupDoc) => void;
  mode?: 'sidebar' | 'workspace';
}

export const CommunitiesView: React.FC<CommunitiesViewProps> = ({
  currentUser,
  groups,
  publicCommunities,
  onCreateCommunity,
  onBrowsePublic,
  onSelectGroup,
  mode = 'sidebar',
}) => {
  const joinedCommunities = useMemo(
    () =>
      groups
        .filter((g) => g.kind === 'community' || g.isPublic)
        .sort(
          (a, b) =>
            (b.updatedAt?.toMillis?.() || 0) - (a.updatedAt?.toMillis?.() || 0) ||
            a.name.localeCompare(b.name)
        ),
    [groups]
  );

  const discoverable = useMemo(
    () =>
      publicCommunities
        .filter((g) => !g.memberIds.includes(currentUser.uid))
        .slice(0, 12),
    [publicCommunities, currentUser.uid]
  );

  const heroIllustration = (
    <div className="mx-auto w-28 h-24 rounded-3xl bg-accent/60 border border-primary/20 grid place-items-center relative">
      <div className="flex items-center -space-x-2">
        <span className="w-9 h-9 rounded-full bg-amber-400/90 border-2 border-card grid place-items-center text-white">
          <Users className="w-4 h-4" />
        </span>
        <span className="w-11 h-11 rounded-2xl bg-primary border-2 border-card grid place-items-center text-primary-foreground shadow-md z-10">
          <Megaphone className="w-5 h-5" />
        </span>
        <span className="w-9 h-9 rounded-full bg-sky-500/90 border-2 border-card grid place-items-center text-white">
          <Globe className="w-4 h-4" />
        </span>
      </div>
    </div>
  );

  if (mode === 'workspace') {
    return (
      <div className="flex-1 h-full overflow-y-auto scrollbar-thin bg-background p-6 lg:p-10">
        <div className="max-w-3xl mx-auto space-y-8">
          {/* Hero */}
          <div className="rounded-3xl bg-card border border-border p-8 text-center space-y-4">
            {heroIllustration}
            <div className="max-w-md mx-auto space-y-1.5">
              <h2 className="text-2xl font-bold tracking-tight">
                Stay connected with a community
              </h2>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Communities bring members together in topic-based rooms with end-to-end encryption and one-tap multi-device voice or video calls.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <Button
                type="button"
                className="h-11 rounded-full bg-primary text-primary-foreground hover:bg-primary/90 px-6 font-semibold"
                onClick={onCreateCommunity}
              >
                <Plus className="w-4 h-4 mr-1.5" />
                Start your community
              </Button>
              <Button
                type="button"
                variant="outline"
                className="h-11 rounded-full px-5 font-semibold"
                onClick={onBrowsePublic}
              >
                <Globe className="w-4 h-4 mr-1.5 text-primary" />
                Discover communities
              </Button>
            </div>
          </div>

          {/* Joined & Discoverable */}
          {joinedCommunities.length > 0 && (
            <section className="space-y-3">
              <h3 className="text-sm font-bold uppercase tracking-wider text-muted-foreground">
                Your Communities ({joinedCommunities.length})
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {joinedCommunities.map((comm) => (
                  <button
                    key={comm.id}
                    type="button"
                    onClick={() => onSelectGroup(comm)}
                    className="rounded-2xl bg-card border border-border hover:border-primary/40 p-4 flex items-center gap-3.5 text-left transition-colors cursor-pointer"
                  >
                    <Avatar className="w-12 h-12 rounded-2xl shrink-0">
                      {comm.photoUrl && <AvatarImage src={comm.photoUrl} alt={comm.name} />}
                      <AvatarFallback
                        className="rounded-2xl text-white font-bold"
                        style={{ backgroundColor: comm.accentColor }}
                      >
                        {comm.name.charAt(0).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-sm truncate">{comm.name}</span>
                        <span className="text-[11px] text-muted-foreground tabular-nums">
                          {comm.memberIds.length}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground truncate mt-0.5">
                        {comm.lastMessagePreview || comm.description || 'Community room'}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {discoverable.length > 0 && (
            <section className="space-y-3">
              <h3 className="text-sm font-bold uppercase tracking-wider text-muted-foreground">
                Public Communities to Join
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {discoverable.map((comm) => (
                  <button
                    key={comm.id}
                    type="button"
                    onClick={() => onSelectGroup(comm)}
                    className="rounded-2xl bg-card border border-border hover:border-primary/40 p-4 flex items-center gap-3.5 text-left transition-colors cursor-pointer"
                  >
                    <Avatar className="w-12 h-12 rounded-2xl shrink-0">
                      {comm.photoUrl && <AvatarImage src={comm.photoUrl} alt={comm.name} />}
                      <AvatarFallback
                        className="rounded-2xl text-white font-bold"
                        style={{ backgroundColor: comm.accentColor }}
                      >
                        {comm.name.charAt(0).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-sm truncate">{comm.name}</span>
                        <span className="text-[11px] font-semibold text-primary flex items-center gap-0.5 shrink-0">
                          Join <ArrowRight className="w-3 h-3" />
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground truncate mt-0.5">
                        {comm.description || `${comm.memberIds.length} members`}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto scrollbar-thin px-3 py-3 space-y-5">
      {/* Start / Hero Card */}
      {joinedCommunities.length === 0 ? (
        <div className="rounded-3xl bg-secondary/45 border border-border/70 p-6 text-center space-y-4">
          {heroIllustration}
          <div className="space-y-1.5">
            <h3 className="text-lg font-bold tracking-tight">
              Stay connected with a community
            </h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Bring members together in topic-based spaces, share updates, and host group calls.
            </p>
          </div>
          <div className="space-y-2">
            <Button
              type="button"
              className="w-full h-11 rounded-full bg-primary text-primary-foreground hover:bg-primary/90 font-semibold"
              onClick={onCreateCommunity}
            >
              Start your community
            </Button>
            <button
              type="button"
              onClick={onBrowsePublic}
              className="text-xs font-semibold text-primary hover:underline cursor-pointer"
            >
              Browse public communities
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={onCreateCommunity}
          className="w-full min-h-[60px] rounded-2xl px-2.5 py-2 bg-secondary/45 hover:bg-secondary/80 flex items-center gap-3 text-left transition-colors cursor-pointer"
        >
          <span className="w-11 h-11 rounded-2xl bg-primary text-primary-foreground grid place-items-center shrink-0">
            <Plus className="w-5 h-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-sm">New community</p>
            <p className="text-xs text-muted-foreground">Launch a public or private space</p>
          </div>
        </button>
      )}

      {/* Joined Communities */}
      {joinedCommunities.length > 0 && (
        <section className="space-y-1.5">
          <div className="px-1 text-xs font-semibold text-muted-foreground">
            Your communities · {joinedCommunities.length}
          </div>
          {joinedCommunities.map((comm) => (
            <button
              key={comm.id}
              type="button"
              onClick={() => onSelectGroup(comm)}
              className="w-full min-h-[60px] rounded-2xl px-2.5 py-2 hover:bg-secondary/70 flex items-center gap-3 text-left transition-colors cursor-pointer"
            >
              <Avatar className="w-11 h-11 rounded-2xl shrink-0">
                {comm.photoUrl && <AvatarImage src={comm.photoUrl} alt={comm.name} />}
                <AvatarFallback
                  className="rounded-2xl text-white font-bold"
                  style={{ backgroundColor: comm.accentColor }}
                >
                  {comm.name.charAt(0).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm truncate">{comm.name}</span>
                  <span className="text-[11px] text-muted-foreground tabular-nums">
                    {comm.memberIds.length}
                  </span>
                </div>
                <div className="text-xs text-muted-foreground flex items-center gap-1 truncate">
                  {comm.isPublic ? (
                    <Globe className="w-3 h-3 text-primary shrink-0" />
                  ) : (
                    <Lock className="w-3 h-3 shrink-0" />
                  )}
                  <span className="truncate">
                    {comm.lastMessagePreview || comm.category || 'Community'}
                  </span>
                </div>
              </div>
            </button>
          ))}
        </section>
      )}

      {/* Discoverable Public Communities */}
      {discoverable.length > 0 && (
        <section className="space-y-1.5 pt-2 border-t border-border/60">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-semibold text-muted-foreground">Discover</span>
            <button
              type="button"
              onClick={onBrowsePublic}
              className="text-xs font-semibold text-primary hover:underline cursor-pointer"
            >
              See all
            </button>
          </div>
          {discoverable.map((comm) => (
            <button
              key={comm.id}
              type="button"
              onClick={() => onSelectGroup(comm)}
              className="w-full min-h-[56px] rounded-2xl px-2.5 py-2 hover:bg-secondary/70 flex items-center gap-3 text-left transition-colors cursor-pointer"
            >
              <Avatar className="w-10 h-10 rounded-2xl shrink-0">
                {comm.photoUrl && <AvatarImage src={comm.photoUrl} alt={comm.name} />}
                <AvatarFallback
                  className="rounded-2xl text-white font-bold text-sm"
                  style={{ backgroundColor: comm.accentColor }}
                >
                  {comm.name.charAt(0).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-sm truncate">{comm.name}</p>
                <p className="text-xs text-muted-foreground truncate">
                  {comm.memberIds.length} members · {comm.category || 'Public'}
                </p>
              </div>
              <span className="text-xs font-semibold text-primary shrink-0">Join</span>
            </button>
          ))}
        </section>
      )}
    </div>
  );
};
