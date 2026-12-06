import React from 'react';
import {
  Briefcase,
  Building2,
  Check,
  ExternalLink,
  FileText,
  KeyRound,
  MapPin,
  Phone,
  Sparkles,
  Video,
  X,
} from 'lucide-react';
import { BADGE_TIER_CONFIG, DecryptedMessage, UserPublicProfile } from '../types/chat';
import { formatBytes } from './AttachmentCard';
import { keyFingerprint } from '../lib/e2ee';
import { VerifiedBadge } from './VerifiedBadge';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import { Button } from './ui/button';

interface ContactInfoDrawerProps {
  contact: UserPublicProfile;
  messages: DecryptedMessage[];
  isOnline: boolean;
  onStartCall: (mode: 'audio' | 'video') => void;
  onClose: () => void;
}

export const ContactInfoDrawer: React.FC<ContactInfoDrawerProps> = ({
  contact,
  messages,
  isOnline,
  onStartCall,
  onClose,
}) => {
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
    <aside className="fixed inset-y-0 right-0 z-40 flex h-full w-full max-w-[330px] shrink-0 flex-col border-l border-border liquid-glass text-card-foreground shadow-2xl xl:static xl:z-auto xl:w-[310px] xl:shadow-none">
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
              onClick={() => onStartCall('audio')}
            >
              <Phone className="h-3.5 w-3.5" />
              <span>Audio</span>
            </Button>
            <Button
              type="button"
              size="sm"
              className="min-h-[42px] gradient-brand text-primary-foreground"
              onClick={() => onStartCall('video')}
            >
              <Video className="h-3.5 w-3.5" />
              <span>Video</span>
            </Button>
          </div>

          {isHybridPro && (
            <div className="mt-4 rounded-xl liquid-glass-card p-3 space-y-2">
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
            <div className="mt-4 rounded-xl liquid-glass-card p-3 space-y-1.5">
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
