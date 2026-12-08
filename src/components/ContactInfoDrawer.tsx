import React, { useState } from 'react';
import {
  Briefcase,
  Building2,
  Check,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  MapPin,
  Phone,
  ShieldAlert,
  Sparkles,
  Video,
  X,
} from 'lucide-react';
import {
  BADGE_TIER_CONFIG,
  ConversationDoc,
  DecryptedMessage,
  UserPublicProfile,
} from '../types/chat';
import { formatBytes } from './AttachmentCard';
import { keyFingerprint } from '../lib/e2ee';
import { getConversationAccessState } from '../lib/realtimeClient';
import { VerifiedBadge } from './VerifiedBadge';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import { Button } from './ui/button';

interface ContactInfoDrawerProps {
  contact: UserPublicProfile;
  conversation?: ConversationDoc;
  currentUserUid?: string;
  myIsGuest?: boolean;
  myPhoneNumber?: string;
  myPhoneVerified?: boolean;
  sharedPeerPhone?: string | null;
  isMyPhoneSharedWithPeer?: boolean;
  messages: DecryptedMessage[];
  isOnline: boolean;
  onStartCall: (mode: 'audio' | 'video') => void;
  onToggleSharePhone?: (share: boolean) => Promise<void>;
  onRespondRequest?: (decision: 'accepted' | 'declined') => Promise<void>;
  onOpenPhoneVerify?: () => void;
  onClose: () => void;
}

export const ContactInfoDrawer: React.FC<ContactInfoDrawerProps> = ({
  contact,
  conversation,
  currentUserUid,
  myIsGuest = false,
  myPhoneNumber,
  myPhoneVerified = false,
  sharedPeerPhone,
  isMyPhoneSharedWithPeer = false,
  messages,
  isOnline,
  onStartCall,
  onToggleSharePhone,
  onRespondRequest,
  onOpenPhoneVerify,
  onClose,
}) => {
  const [updatingShare, setUpdatingShare] = useState(false);
  const [respondingReq, setRespondingReq] = useState(false);

  const access = currentUserUid
    ? getConversationAccessState(conversation, currentUserUid, myIsGuest, contact)
    : null;
  const sharedFiles = messages
    .filter((m) => m.attachment && m.attachment.status === 'complete')
    .map((m) => m.attachment!)
    .reverse();

  const badgeTier =
    contact.verifiedBadge && contact.verifiedBadge !== 'none'
      ? contact.verifiedBadge
      : null;
  const hasVerifiedBadge = Boolean(badgeTier);
  const badgeMeta = badgeTier ? BADGE_TIER_CONFIG[badgeTier] : null;
  const effectivePerks: string[] =
    contact.badgePerks && contact.badgePerks.length > 0
      ? contact.badgePerks
      : badgeMeta?.defaultPerks || [];

  const isHybridPro =
    contact.accountType === 'hybrid' ||
    contact.accountType === 'enterprise' ||
    Boolean(contact.company) ||
    Boolean(contact.industry) ||
    Boolean(contact.skills?.length) ||
    Boolean(contact.website);

  const safeWebsite =
    contact.website && /^https?:\/\//i.test(contact.website.trim())
      ? contact.website.trim()
      : contact.website
      ? `https://${contact.website.trim()}`
      : '';

  return (
    <aside className="fixed inset-y-0 right-0 z-40 flex h-full w-full max-w-[330px] shrink-0 flex-col border-l border-border bg-card/95 backdrop-blur-md text-card-foreground shadow-2xl xl:static xl:z-auto xl:w-[310px] xl:shadow-none">
      <div className="flex items-center justify-between border-b border-border/70 px-4 py-3.5">
        <h2 className="text-sm font-semibold">Contact Details</h2>
        <Button size="icon" variant="ghost" className="h-9 w-9" onClick={onClose}>
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-thin">
        <div
          className="h-20 w-full"
          style={{
            background: `linear-gradient(135deg, ${contact.accentColor}40, ${contact.accentColor}88)`,
          }}
        />
        <div className="px-5 pb-5 -mt-9">
          <Avatar className="h-18 w-18 ring-4 ring-card shadow-lg">
            {contact.avatarUrl && (
              <AvatarImage src={contact.avatarUrl} alt={contact.displayName} />
            )}
            <AvatarFallback
              className="text-white text-xl font-bold"
              style={{ backgroundColor: contact.accentColor }}
            >
              {contact.displayName.charAt(0).toUpperCase()}
            </AvatarFallback>
          </Avatar>

          <div className="mt-3">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h3 className="text-base font-bold">{contact.displayName}</h3>
              <VerifiedBadge
                tier={contact.verifiedBadge}
                perks={contact.badgePerks}
                size="sm"
                showLabel
                interactive
              />
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              {contact.handle}
              {contact.role ? ` · ${contact.role}` : ''}
            </p>
          </div>

          <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground flex-wrap">
            {contact.location && (
              <>
                <MapPin className="h-3.5 w-3.5 shrink-0" />
                <span>{contact.location}</span>
                <span aria-hidden="true">·</span>
              </>
            )}
            <span className={isOnline ? 'font-medium text-success' : 'capitalize'}>
              {isOnline ? 'online' : contact.availability.replace('-', ' ')}
            </span>
          </div>

          {contact.bio && (
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{contact.bio}</p>
          )}

          <div className="mt-4 grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-[42px]"
              disabled={Boolean(access && !access.canCall)}
              title={
                access && !access.canCall
                  ? 'Accept message request or exchange 2 messages to call'
                  : 'Audio call'
              }
              onClick={() => onStartCall('audio')}
            >
              <Phone className="h-3.5 w-3.5" />
              <span>Audio</span>
            </Button>
            <Button
              type="button"
              size="sm"
              className="min-h-[42px] bg-primary text-primary-foreground hover:bg-primary/90"
              disabled={Boolean(access && !access.canCall)}
              title={
                access && !access.canCall
                  ? 'Accept message request or exchange 2 messages to call'
                  : 'Video call'
              }
              onClick={() => onStartCall('video')}
            >
              <Video className="h-3.5 w-3.5" />
              <span>Video</span>
            </Button>
          </div>

          {access?.isUnverified && (
            <div className="mt-4 rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                <span>Unverified Contact</span>
              </div>
              <p className="text-[11px] text-muted-foreground leading-relaxed">
                {access.isPendingIncoming
                  ? `${contact.displayName} sent a message request. Accept to verify this contact and unlock calls.`
                  : access.isPendingOutgoing
                  ? 'Message request is waiting for acceptance.'
                  : access.isDeclined
                  ? 'Message request was declined.'
                  : 'Contact stays unverified until accepted or at least 2 messages are exchanged.'}
              </p>
              {access.isPendingIncoming && onRespondRequest && (
                <div className="grid grid-cols-2 gap-2 pt-0.5">
                  <Button
                    type="button"
                    size="sm"
                    disabled={respondingReq}
                    className="h-8 bg-primary text-primary-foreground text-xs"
                    onClick={() => {
                      setRespondingReq(true);
                      void onRespondRequest('accepted').finally(() => setRespondingReq(false));
                    }}
                  >
                    Accept
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={respondingReq}
                    className="h-8 text-xs"
                    onClick={() => {
                      setRespondingReq(true);
                      void onRespondRequest('declined').finally(() => setRespondingReq(false));
                    }}
                  >
                    Decline
                  </Button>
                </div>
              )}
            </div>
          )}

          {/* Phone Number Visibility & Sharing Permission */}
          <div className="mt-4 rounded-xl bg-secondary/50 border border-border/70 p-3 space-y-2.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold">
              <Phone className="h-3.5 w-3.5 text-primary shrink-0" />
              <span>Phone Number Privacy</span>
            </div>

            <div className="rounded-lg bg-background/60 border border-border/60 px-2.5 py-2 text-xs">
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                {contact.displayName}&apos;s phone
              </span>
              {sharedPeerPhone ? (
                <span className="font-mono font-semibold text-foreground">{sharedPeerPhone}</span>
              ) : (
                <span className="text-muted-foreground flex items-center gap-1 mt-0.5">
                  <EyeOff className="w-3 h-3 shrink-0" />
                  Private — hidden until they permit you
                </span>
              )}
            </div>

            {!myIsGuest && (
              <div className="pt-0.5">
                {myPhoneVerified && myPhoneNumber && onToggleSharePhone ? (
                  <button
                    type="button"
                    disabled={updatingShare}
                    onClick={() => {
                      setUpdatingShare(true);
                      void onToggleSharePhone(!isMyPhoneSharedWithPeer).finally(() =>
                        setUpdatingShare(false)
                      );
                    }}
                    className={`w-full min-h-[38px] rounded-xl border px-3 py-1.5 text-xs font-medium flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      isMyPhoneSharedWithPeer
                        ? 'border-primary/50 bg-primary/10 text-foreground'
                        : 'border-border bg-background/60 text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      {isMyPhoneSharedWithPeer ? (
                        <Eye className="w-3.5 h-3.5 text-primary shrink-0" />
                      ) : (
                        <EyeOff className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span className="truncate">
                        {isMyPhoneSharedWithPeer
                          ? 'My phone number is visible to them'
                          : 'Share my phone number'}
                      </span>
                    </span>
                    <span className="text-[11px] font-semibold text-primary shrink-0">
                      {updatingShare ? '…' : isMyPhoneSharedWithPeer ? 'Hide' : 'Allow'}
                    </span>
                  </button>
                ) : (
                  <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                    <span>Verify your phone number to share it selectively.</span>
                    {onOpenPhoneVerify && (
                      <button
                        type="button"
                        onClick={onOpenPhoneVerify}
                        className="font-semibold text-primary hover:underline shrink-0 cursor-pointer"
                      >
                        Verify OTP
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {isHybridPro && (
            <div className="mt-4 rounded-xl bg-secondary/50 border border-border/70 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 text-[11px] font-semibold">
                <span className="flex items-center gap-1.5 text-primary">
                  <Briefcase className="h-3.5 w-3.5" />
                  <span>
                    {contact.accountType === 'enterprise'
                      ? 'Enterprise Profile'
                      : contact.accountType === 'hybrid'
                      ? 'Hybrid Professional'
                      : 'Professional Profile'}
                  </span>
                </span>
                {contact.openToCollab && (
                  <span className="text-[10px] font-medium text-success">Open to Collab</span>
                )}
              </div>

              {(contact.company || contact.industry) && (
                <div className="flex items-center gap-1.5 text-xs text-foreground">
                  <Building2 className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                  <span className="truncate">
                    {[contact.company, contact.industry].filter(Boolean).join(' · ')}
                  </span>
                </div>
              )}

              {contact.skills && contact.skills.length > 0 && (
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  {contact.skills.join(' · ')}
                </p>
              )}

              {safeWebsite && (
                <a
                  href={safeWebsite}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline break-all"
                >
                  <ExternalLink className="h-3 w-3 shrink-0" />
                  <span>{contact.website}</span>
                </a>
              )}
            </div>
          )}

          {hasVerifiedBadge && badgeMeta && (
            <div className="mt-4 rounded-xl bg-secondary/50 border border-border/70 p-3 space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                <Sparkles className="h-3.5 w-3.5 text-primary" />
                <span>{badgeMeta.label} Perks</span>
              </div>
              {effectivePerks.map((perk) => (
                <div key={perk} className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <Check className="h-3 w-3 text-success shrink-0" />
                  <span>{perk}</span>
                </div>
              ))}
            </div>
          )}

          <div className="mt-4 rounded-xl border border-border/70 bg-secondary/40 p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold">
              <KeyRound className="h-3.5 w-3.5 text-primary" />
              <span>E2EE Key Fingerprint</span>
            </div>
            <p className="mt-1 font-mono text-[10px] text-muted-foreground break-all">
              {keyFingerprint(contact.publicKeyJwk)}
            </p>
          </div>
        </div>

        <div className="border-t border-border/70 px-5 py-4">
          <div className="flex items-center justify-between mb-3">
            <h4 className="text-xs font-semibold">Shared Files</h4>
            <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
              {sharedFiles.length}
            </span>
          </div>

          {sharedFiles.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No files shared in this conversation yet.
            </p>
          ) : (
            <div className="space-y-2">
              {sharedFiles.map((file) => (
                <div
                  key={file.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-border bg-secondary/30 p-2"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <FileText className="h-4 w-4 text-primary shrink-0" />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium">{file.fileName}</p>
                      <p className="font-mono text-[10px] tabular-nums text-muted-foreground">
                        {formatBytes(file.totalBytes)}
                      </p>
                    </div>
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
