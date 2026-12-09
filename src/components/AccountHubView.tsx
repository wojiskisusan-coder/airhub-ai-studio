import React from 'react';
import {
  BellRing,
  Camera,
  ChevronRight,
  Clock,
  Copy,
  KeyRound,
  LogOut,
  Palette,
  Phone,
  RefreshCw,
  UserCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  BADGE_TIER_CONFIG,
  PHONE_VERIFICATION_GRACE_MS,
  UserPrivateAccount,
  UserPublicProfile,
} from '../types/chat';
import { AirHubThemeId, getAirHubTheme } from '../lib/chatThemes';
import { keyFingerprint } from '../lib/e2ee';
import { getAppBuildId } from '../lib/pwaUpdater';
import { VerifiedBadge, VerifiedSealSvg } from './VerifiedBadge';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import {
  AnimatedQrMatrixIcon,
  AnimatedSettingsGearIcon,
  AnimatedShieldLockIcon,
  AnimatedThemeOrbIcon,
} from './ui/AnimatedIcons';
import { Smartphone } from 'lucide-react';
import { Button } from './ui/button';

interface AccountHubViewProps {
  currentUser: UserPublicProfile;
  privateSettings: UserPrivateAccount;
  colorMode: 'light' | 'dark';
  activeTheme: AirHubThemeId;
  isSuperAdmin: boolean;
  onToggleColorMode: () => void;
  onOpenQr: () => void;
  onOpenSettings: () => void;
  onOpenMediaPermissions: () => void;
  onOpenPhoneVerify?: () => void;
  onUpgradeGuest?: () => Promise<void>;
  onOpenAdmin: () => void;
  onSignOut: () => void;
}

export const AccountHubView: React.FC<AccountHubViewProps> = ({
  currentUser,
  privateSettings,
  colorMode,
  activeTheme,
  isSuperAdmin,
  onToggleColorMode,
  onOpenQr,
  onOpenSettings,
  onOpenMediaPermissions,
  onOpenPhoneVerify,
  onUpgradeGuest,
  onOpenAdmin,
  onSignOut,
}) => {
  const activeTier =
    currentUser.verifiedBadge && currentUser.verifiedBadge !== 'none'
      ? currentUser.verifiedBadge
      : null;
  const themeItem = getAirHubTheme(activeTheme);

  const copyId = async () => {
    try {
      await navigator.clipboard.writeText(currentUser.uid);
      toast.success('AirHub ID copied');
    } catch {
      toast.error('Unable to copy ID');
    }
  };

  return (
    <div className="flex-1 h-full overflow-y-auto scrollbar-thin bg-background">
      <div className="max-w-xl mx-auto pb-12">
        {/* Doodle Top Banner + Centered Avatar */}
        <div className="relative h-36 sm:h-40 chat-surface border-b border-border overflow-hidden">
          <div className="chat-doodle-bg" />
          <div className="relative z-10 flex justify-end p-3">
            <button
              type="button"
              onClick={onOpenQr}
              className="w-10 h-10 rounded-full bg-card/90 backdrop-blur-md border border-border shadow-sm grid place-items-center text-foreground hover:bg-card cursor-pointer"
              title="Show QR Code"
            >
              <AnimatedQrMatrixIcon className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="px-4 -mt-12 relative z-10 text-center space-y-2">
          <div className="relative inline-block">
            <Avatar className="w-24 h-24 ring-4 ring-background shadow-lg mx-auto">
              {currentUser.avatarUrl && (
                <AvatarImage src={currentUser.avatarUrl} alt={currentUser.displayName} />
              )}
              <AvatarFallback
                className="text-white text-3xl font-bold"
                style={{ backgroundColor: currentUser.accentColor }}
              >
                {currentUser.displayName.charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            {activeTier && (
              <span className="absolute bottom-0 right-0 w-7 h-7 rounded-full bg-card border-2 border-background grid place-items-center shadow">
                <VerifiedSealSvg tier={activeTier} className="w-5 h-5" />
              </span>
            )}
          </div>

          <div className="flex items-center justify-center gap-1.5">
            <h2 className="text-xl font-bold tracking-tight">{currentUser.displayName}</h2>
            <VerifiedBadge
              tier={currentUser.verifiedBadge}
              perks={currentUser.badgePerks}
              size="md"
              interactive
            />
          </div>

          <p className="text-xs text-muted-foreground">
            {currentUser.handle}
            {currentUser.bio ? ` · ${currentUser.bio}` : ''}
          </p>

          <div className="flex items-center justify-center gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 rounded-full text-xs"
              onClick={onOpenSettings}
            >
              Edit profile
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 rounded-full text-xs"
              onClick={() => void copyId()}
            >
              <Copy className="w-3.5 h-3.5 mr-1" /> Copy UID
            </Button>
          </div>
        </div>

        <div className="px-4 mt-6 space-y-3">
          {/* Protect / E2EE Key Sync Card */}
          <div className="rounded-2xl bg-card border border-border p-4 flex items-start gap-3 shadow-xs">
            <div className="w-10 h-10 rounded-full bg-accent text-accent-foreground grid place-items-center shrink-0">
              <AnimatedShieldLockIcon className="w-5 h-5" active />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold">End-to-end encryption synced</h3>
                <span className="text-[11px] font-semibold text-primary">Active</span>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
                Key fingerprint{' '}
                <code className="font-mono text-[11px] text-foreground">
                  {keyFingerprint(currentUser.publicKeyJwk)}
                </code>
                . Backed up across your browsers.
              </p>
              <button
                type="button"
                onClick={onOpenSettings}
                className="mt-1.5 text-xs font-semibold text-primary hover:underline cursor-pointer"
              >
                Manage backup &amp; recovery key
              </button>
            </div>
          </div>

          {currentUser.isGuest ? (
            <div className="rounded-2xl bg-amber-500/10 border border-amber-500/30 p-4 flex items-center justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <Clock className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <h3 className="text-sm font-bold">2-Hour Guest Session</h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {currentUser.guestExpiresAtMs
                      ? `Expires at ${new Date(currentUser.guestExpiresAtMs).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}. No email or phone required.`
                      : 'Guest accounts expire after 2 hours.'}
                  </p>
                </div>
              </div>
              {onUpgradeGuest && (
                <Button
                  type="button"
                  size="sm"
                  className="h-9 rounded-full shrink-0"
                  onClick={() => void onUpgradeGuest()}
                >
                  Link Google
                </Button>
              )}
            </div>
          ) : (
            <div className="rounded-2xl bg-card border border-border p-4 flex items-center justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <Phone className="w-5 h-5 text-primary shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <h3 className="text-sm font-bold">
                    {privateSettings.phoneVerifiedAtMs
                      ? 'Phone Number Verified'
                      : privateSettings.phoneVerificationRequested
                      ? 'Phone Approval Pending'
                      : 'Phone Verification Required'}
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {privateSettings.phoneVerifiedAtMs
                      ? `${privateSettings.phoneNumber || 'Verified'} · Hidden unless you permit a contact`
                      : privateSettings.phoneVerificationRequested
                      ? `${privateSettings.phoneNumber || 'Submitted'} · Waiting for Super Admin approval`
                      : (() => {
                          const deadline =
                            privateSettings.phoneDeadlineAtMs ||
                            Date.now() + PHONE_VERIFICATION_GRACE_MS;
                          const remHours = Math.max(
                            0,
                            Math.ceil((deadline - Date.now()) / (60 * 60 * 1000))
                          );
                          return remHours >= 24
                            ? `Submit mobile number for Super Admin approval within ${Math.ceil(remHours / 24)} day(s).`
                            : `Submit mobile number for Super Admin approval within ${remHours} hour(s).`;
                        })()}
                  </p>
                </div>
              </div>
              {onOpenPhoneVerify && (
                <Button
                  type="button"
                  size="sm"
                  variant={privateSettings.phoneVerifiedAtMs ? 'outline' : 'default'}
                  className="h-9 rounded-full shrink-0"
                  onClick={onOpenPhoneVerify}
                >
                  {privateSettings.phoneVerifiedAtMs
                    ? 'Change'
                    : privateSettings.phoneVerificationRequested
                    ? 'Reviewing'
                    : 'Add Number'}
                </Button>
              )}
            </div>
          )}

          {/* Access Tier Banner */}
          {activeTier && (
            <div className="rounded-2xl bg-card border border-border p-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <VerifiedSealSvg tier={activeTier} className="w-7 h-7" />
                <div className="min-w-0">
                  <p className="text-sm font-bold truncate">
                    {BADGE_TIER_CONFIG[activeTier].label}
                  </p>
                  <p className="text-xs text-muted-foreground truncate">
                    Dynamic workspace accent &amp; priority perks enabled
                  </p>
                </div>
              </div>
              <VerifiedBadge
                tier={activeTier}
                perks={currentUser.badgePerks}
                size="sm"
                interactive
                showLabel
              />
            </div>
          )}

          {/* Structured Settings Rows */}
          <div className="rounded-2xl bg-card border border-border divide-y divide-border/70 overflow-hidden">
            <button
              type="button"
              onClick={onToggleColorMode}
              className="w-full min-h-[58px] px-4 py-3 flex items-center gap-3.5 hover:bg-secondary/60 text-left transition-colors cursor-pointer"
            >
              <AnimatedThemeOrbIcon className="w-5 h-5 text-primary shrink-0" isDark={colorMode === 'dark'} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">Theme Mode</p>
                <p className="text-xs text-muted-foreground">
                  {colorMode === 'dark' ? 'Dark mode active' : 'Light mode active'} · Tap to switch
                </p>
              </div>
              <span className="text-xs font-semibold text-primary capitalize">{colorMode}</span>
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              className="w-full min-h-[58px] px-4 py-3 flex items-center gap-3.5 hover:bg-secondary/60 text-left transition-colors cursor-pointer"
            >
              <Palette className="w-5 h-5 text-primary shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">Chat Wallpaper &amp; Profile</p>
                <p className="text-xs text-muted-foreground">
                  Wallpaper: {themeItem.label} · {currentUser.accountType || 'personal'} account
                </p>
              </div>
              <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
            </button>

            <button
              type="button"
              onClick={onOpenQr}
              className="w-full min-h-[58px] px-4 py-3 flex items-center gap-3.5 hover:bg-secondary/60 text-left transition-colors cursor-pointer"
            >
              <AnimatedQrMatrixIcon className="w-5 h-5 text-primary shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">Share Profile QR Code</p>
                <p className="text-xs text-muted-foreground">
                  Invite contacts or connect using a handle code
                </p>
              </div>
              <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              className="w-full min-h-[58px] px-4 py-3 flex items-center gap-3.5 hover:bg-secondary/60 text-left transition-colors cursor-pointer"
            >
              <BellRing className="w-5 h-5 text-primary shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">Notifications, Alert Cycle &amp; Ringtone</p>
                <p className="text-xs text-muted-foreground">
                  Push alerts, hourly/daily message cycle, call vibration &amp; ringtone
                </p>
              </div>
              <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
            </button>

            <button
              type="button"
              onClick={onOpenMediaPermissions}
              className="w-full min-h-[58px] px-4 py-3 flex items-center gap-3.5 hover:bg-secondary/60 text-left transition-colors cursor-pointer"
            >
              <Camera className="w-5 h-5 text-primary shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">Audio, Camera &amp; Call Routing</p>
                <p className="text-xs text-muted-foreground">
                  Relay mode: {privateSettings.relayOnlyMode ? 'Strict TURN' : 'Auto Mesh'}
                </p>
              </div>
              <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              className="w-full min-h-[58px] px-4 py-3 flex items-center gap-3.5 hover:bg-secondary/60 text-left transition-colors cursor-pointer"
            >
              <KeyRound className="w-5 h-5 text-primary shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">Privacy &amp; Encryption Keys</p>
                <p className="text-xs text-muted-foreground">
                  {privateSettings.email || 'Guest session'}
                </p>
              </div>
              <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
            </button>

            {isSuperAdmin && (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="w-full min-h-[58px] px-4 py-3 flex items-center gap-3.5 hover:bg-amber-500/10 text-left transition-colors cursor-pointer"
              >
                <UserCheck className="w-5 h-5 text-amber-500 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">Super Admin Verification Console</p>
                  <p className="text-xs text-muted-foreground">
                    Grant Gold, Silver &amp; Blue verified checkmarks and perks
                  </p>
                </div>
                <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
              </button>
            )}
          </div>

          {/* PWA & App Info */}
          <div className="rounded-2xl bg-card border border-border p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <RefreshCw className="w-4 h-4 text-primary shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-semibold">AirHub PWA · Build {getAppBuildId()}</p>
                <p className="text-[11px] text-muted-foreground">Automatic live updates active</p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <a
                href="/airhub-lite-debug.apk"
                download="airhub-lite-debug.apk"
                className="inline-flex items-center gap-1.5 rounded-full bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold px-3.5 h-9 transition-colors shadow-sm cursor-pointer"
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>Download APK</span>
              </a>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 rounded-full"
                onClick={onOpenSettings}
              >
                <AnimatedSettingsGearIcon className="w-4 h-4" />
              </Button>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            className="w-full h-11 rounded-2xl text-destructive border-destructive/30 hover:bg-destructive/10 font-semibold"
            onClick={onSignOut}
          >
            <LogOut className="w-4 h-4 mr-2" /> Sign out of AirHub
          </Button>
        </div>
      </div>
    </div>
  );
};
