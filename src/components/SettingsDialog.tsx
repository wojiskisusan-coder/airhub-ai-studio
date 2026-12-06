import React, { useEffect, useRef, useState } from 'react';
import {
  Briefcase,
  Building2,
  Camera,
  Check,
  Copy,
  Download,
  KeyRound,
  LogOut,
  Moon,
  Palette,
  Plus,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  Upload,
  User as UserIcon,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  AccountType,
  AvailabilityStatus,
  BADGE_TIER_CONFIG,
  UserPrivateAccount,
  UserPublicProfile,
} from '../types/chat';
import { BLUEPRINT_LIMITS, normalizeHandle } from '../lib/firebase';
import {
  AIRHUB_THEMES,
  AirHubThemeId,
  toFirestoreThemeId,
} from '../lib/chatThemes';
import {
  exportRecoveryKeyString,
  generateAndStoreIdentityKeyPair,
  importRecoveryKeyString,
  keyFingerprint,
} from '../lib/e2ee';
import {
  updateUserProfileDocs,
  uploadCustomAvatar,
} from '../lib/realtimeClient';
import { checkForAppUpdateNow, getAppBuildId } from '../lib/pwaUpdater';
import { PWAInstallButton } from './PWAInstallButton';
import { VerifiedBadge } from './VerifiedBadge';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import { Button } from './ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from './ui/dialog';

interface SettingsDialogProps {
  me: UserPublicProfile;
  privateSettings: UserPrivateAccount;
  activeTheme: AirHubThemeId;
  colorMode?: 'light' | 'dark';
  hasLocalPrivateKey: boolean;
  trigger?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onThemeChange: (theme: AirHubThemeId) => void;
  onToggleColorMode?: () => void;
  onOpenMediaPermissions: () => void;
  onKeysUpdated: (privateKey: CryptoKey) => void;
  onSignOut: () => void;
}

export const SettingsDialog: React.FC<SettingsDialogProps> = ({
  me,
  privateSettings,
  activeTheme,
  colorMode = 'light',
  hasLocalPrivateKey,
  trigger,
  open: controlledOpen,
  onOpenChange,
  onThemeChange,
  onToggleColorMode,
  onOpenMediaPermissions,
  onKeysUpdated,
  onSignOut,
}) => {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setOpen = (next: boolean) => {
    setInternalOpen(next);
    onOpenChange?.(next);
  };

  const [accountType, setAccountType] = useState<AccountType>(me.accountType || 'personal');
  const [name, setName] = useState(me.displayName);
  const [handle, setHandle] = useState(me.handle);
  const [role, setRole] = useState(me.role || '');
  const [company, setCompany] = useState(me.company || '');
  const [industry, setIndustry] = useState(me.industry || '');
  const [website, setWebsite] = useState(me.website || '');
  const [skillInput, setSkillInput] = useState('');
  const [skills, setSkills] = useState<string[]>(me.skills || []);
  const [openToCollab, setOpenToCollab] = useState(Boolean(me.openToCollab));
  const [location, setLocation] = useState(me.location || '');
  const [bio, setBio] = useState(me.bio || '');
  const [availability, setAvailability] = useState<AvailabilityStatus>(me.availability);
  const [avatarUrl, setAvatarUrl] = useState(me.avatarUrl || '');
  const [theme, setTheme] = useState<AirHubThemeId>(activeTheme);
  const [relayOnlyMode, setRelayOnlyMode] = useState(privateSettings.relayOnlyMode);
  const [autoReconnect, setAutoReconnect] = useState(privateSettings.autoReconnect);

  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [showRestoreBox, setShowRestoreBox] = useState(false);
  const [restoreText, setRestoreText] = useState('');

  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const keyFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setAccountType(me.accountType || 'personal');
      setName(me.displayName);
      setHandle(me.handle);
      setRole(me.role || '');
      setCompany(me.company || '');
      setIndustry(me.industry || '');
      setWebsite(me.website || '');
      setSkills(me.skills || []);
      setOpenToCollab(Boolean(me.openToCollab));
      setLocation(me.location || '');
      setBio(me.bio || '');
      setAvailability(me.availability);
      setAvatarUrl(me.avatarUrl || '');
      setTheme(activeTheme);
      setRelayOnlyMode(privateSettings.relayOnlyMode);
      setAutoReconnect(privateSettings.autoReconnect);
      setShowRestoreBox(false);
    }
  }, [open, me, privateSettings, activeTheme]);

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingAvatar(true);
    try {
      const nextUrl = await uploadCustomAvatar(file);
      setAvatarUrl(nextUrl);
      toast.success('Photo uploaded');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const addSkill = () => {
    const clean = skillInput.trim().slice(0, BLUEPRINT_LIMITS.SKILL_MAX);
    if (!clean || skills.length >= BLUEPRINT_LIMITS.SKILLS_MAX_COUNT) return;
    if (!skills.some((s) => s.toLowerCase() === clean.toLowerCase())) {
      setSkills((prev) => [...prev, clean]);
    }
    setSkillInput('');
  };

  const copyId = async () => {
    try {
      await navigator.clipboard.writeText(me.uid);
      toast.success('AirHub ID copied');
    } catch {
      toast.error('Could not copy ID');
    }
  };

  const exportKey = async () => {
    try {
      const recoveryString = await exportRecoveryKeyString(me.uid);
      if (!recoveryString) {
        toast.error('No local key found on this device');
        return;
      }
      const backupJson = JSON.stringify(
        { v: 1, uid: me.uid, recoveryKey: recoveryString },
        null,
        2
      );
      const blob = new Blob([backupJson], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `airhub-key-${me.displayName.replace(/\s+/g, '-').toLowerCase()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      await navigator.clipboard.writeText(recoveryString).catch(() => {});
      toast.success('Key backup downloaded and copied — store it safely!');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Export failed');
    }
  };

  const applyImportedKeyString = async (rawContent: string) => {
    let token = rawContent.trim();
    if (token.startsWith('{')) {
      const parsed = JSON.parse(token) as {
        recoveryKey?: string;
        publicKeyJwk?: unknown;
        privateKeyJwk?: unknown;
      };
      if (parsed.recoveryKey) {
        token = parsed.recoveryKey;
      } else if (parsed.publicKeyJwk && parsed.privateKeyJwk) {
        token = btoa(JSON.stringify(parsed));
      }
    }
    const { privateKey, publicKeyJwk, syncedKeyJwk } = await importRecoveryKeyString(me.uid, token);
    await updateUserProfileDocs(me.uid, me, privateSettings, {
      publicKeyJwk,
      e2eeSyncedKey: syncedKeyJwk,
    });
    onKeysUpdated(privateKey);
    setShowRestoreBox(false);
    setRestoreText('');
    toast.success('Key restored and synced across your browsers');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const content = await file.text();
      await applyImportedKeyString(content);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Import failed');
    }
  };

  const handleRotateKeys = async () => {
    try {
      const { privateKey, publicKeyJwk, syncedKeyJwk } = await generateAndStoreIdentityKeyPair(
        me.uid
      );
      await updateUserProfileDocs(me.uid, me, privateSettings, {
        publicKeyJwk,
        e2eeSyncedKey: syncedKeyJwk,
      });
      onKeysUpdated(privateKey);
      setShowRestoreBox(false);
      toast.success('New encryption keys generated and synced across your browsers');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Key rotation failed');
    }
  };

  const saveProfile = async () => {
    setSaving(true);
    try {
      const cleanName = name.trim() || me.displayName;
      await updateUserProfileDocs(me.uid, me, privateSettings, {
        displayName: cleanName,
        handle: normalizeHandle(handle, cleanName),
        accountType,
        role,
        company,
        industry,
        skills,
        website,
        openToCollab,
        location,
        bio,
        availability,
        avatarUrl,
        relayOnlyMode,
        autoReconnect,
        chatTheme: toFirestoreThemeId(theme),
      });
      onThemeChange(theme);
      toast.success('Profile updated');
      setOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const activeBadge = me.verifiedBadge && me.verifiedBadge !== 'none' ? me.verifiedBadge : null;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant="ghost" size="icon" title="Settings">
            <Settings className="w-4 h-4" />
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-w-lg max-h-[88vh] overflow-y-auto scrollbar-thin liquid-glass">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-primary" /> Settings &amp; Hybrid Profile
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-5">
          {/* Verification Tier Card */}
          {activeBadge && (
            <section className="rounded-2xl liquid-glass-card shimmer-sweep p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <VerifiedBadge
                  tier={activeBadge}
                  perks={me.badgePerks}
                  size="md"
                  showLabel
                />
                <span className="text-[11px] text-muted-foreground">Active Badge</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 pt-1">
                {(me.badgePerks && me.badgePerks.length > 0
                  ? me.badgePerks
                  : BADGE_TIER_CONFIG[activeBadge].defaultPerks
                ).map((perk) => (
                  <div key={perk} className="flex items-center gap-1.5 text-xs">
                    <Sparkles className="w-3 h-3 text-primary shrink-0" />
                    <span className="truncate">{perk}</span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Profile & Hybrid Account Section */}
          <section className="rounded-2xl liquid-glass-card p-4 space-y-3">
            <div className="text-xs uppercase tracking-wider text-muted-foreground font-semibold">
              Account Identity
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'personal', label: 'Personal', icon: UserIcon },
                  { id: 'hybrid', label: 'Hybrid Pro', icon: Briefcase },
                  { id: 'enterprise', label: 'Enterprise', icon: Building2 },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = accountType === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setAccountType(opt.id)}
                    className={`min-h-[42px] rounded-xl border px-2 py-1.5 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                      active
                        ? 'border-primary bg-primary/15 text-foreground'
                        : 'border-border bg-background/50 text-muted-foreground'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 text-primary" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-3">
              <Avatar className="w-12 h-12 ring-2 ring-primary/30">
                {avatarUrl && <AvatarImage src={avatarUrl} alt={name || me.displayName} />}
                <AvatarFallback className="gradient-brand text-primary-foreground font-semibold">
                  {(name || me.displayName).charAt(0).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-10"
                  disabled={uploadingAvatar}
                  onClick={() => avatarInputRef.current?.click()}
                >
                  <Upload className="w-3.5 h-3.5 mr-1" />
                  {uploadingAvatar ? 'Uploading…' : 'Photo'}
                </Button>
                {avatarUrl && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-10"
                    onClick={() => setAvatarUrl('')}
                  >
                    Remove
                  </Button>
                )}
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleAvatarUpload}
                  className="hidden"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                className="w-full h-11 bg-background/80 rounded-xl border border-border px-3 text-sm"
                value={name}
                maxLength={BLUEPRINT_LIMITS.DISPLAY_NAME_MAX}
                onChange={(e) => setName(e.target.value)}
                placeholder="Display name"
              />
              <input
                className="w-full h-11 bg-background/80 rounded-xl border border-border px-3 text-sm"
                value={handle}
                maxLength={BLUEPRINT_LIMITS.HANDLE_MAX}
                onChange={(e) => setHandle(e.target.value)}
                placeholder="@handle"
              />
              <input
                className="w-full h-11 bg-background/80 rounded-xl border border-border px-3 text-sm"
                value={role}
                maxLength={BLUEPRINT_LIMITS.ROLE_MAX}
                onChange={(e) => setRole(e.target.value)}
                placeholder="Role / title"
              />
              <input
                className="w-full h-11 bg-background/80 rounded-xl border border-border px-3 text-sm"
                value={location}
                maxLength={BLUEPRINT_LIMITS.LOCATION_MAX}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Location"
              />
            </div>

            {accountType !== 'personal' && (
              <div className="space-y-2 pt-1">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    className="w-full h-11 bg-background/80 rounded-xl border border-border px-3 text-sm"
                    value={company}
                    maxLength={BLUEPRINT_LIMITS.COMPANY_MAX}
                    onChange={(e) => setCompany(e.target.value)}
                    placeholder="Company / Organization"
                  />
                  <input
                    className="w-full h-11 bg-background/80 rounded-xl border border-border px-3 text-sm"
                    value={industry}
                    maxLength={BLUEPRINT_LIMITS.INDUSTRY_MAX}
                    onChange={(e) => setIndustry(e.target.value)}
                    placeholder="Industry"
                  />
                </div>
                <input
                  className="w-full h-11 bg-background/80 rounded-xl border border-border px-3 text-sm"
                  value={website}
                  maxLength={BLUEPRINT_LIMITS.WEBSITE_MAX}
                  onChange={(e) => setWebsite(e.target.value)}
                  placeholder="Website URL"
                />
                <div className="flex gap-2">
                  <input
                    className="flex-1 h-10 bg-background/80 rounded-xl border border-border px-3 text-sm"
                    value={skillInput}
                    maxLength={BLUEPRINT_LIMITS.SKILL_MAX}
                    onChange={(e) => setSkillInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addSkill();
                      }
                    }}
                    placeholder="Add skill tag…"
                  />
                  <Button type="button" variant="outline" className="h-10" onClick={addSkill}>
                    <Plus className="w-4 h-4" />
                  </Button>
                </div>
                {skills.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {skills.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setSkills((prev) => prev.filter((item) => item !== s))}
                        className="inline-flex items-center gap-1 rounded-lg bg-primary/15 px-2.5 py-1 text-xs font-medium text-primary cursor-pointer"
                      >
                        <span>{s}</span>
                        <X className="w-3 h-3" />
                      </button>
                    ))}
                  </div>
                )}
                <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground cursor-pointer">
                  <span>Open to collaboration</span>
                  <input
                    type="checkbox"
                    checked={openToCollab}
                    onChange={(e) => setOpenToCollab(e.target.checked)}
                    className="accent-primary w-4 h-4"
                  />
                </label>
              </div>
            )}

            <select
              value={availability}
              onChange={(e) => setAvailability(e.target.value as AvailabilityStatus)}
              className="w-full h-11 bg-background/80 rounded-xl border border-border px-3 text-sm"
            >
              <option value="available">Available</option>
              <option value="in-call">In a call</option>
              <option value="busy">Busy</option>
              <option value="away">Away</option>
            </select>

            <textarea
              rows={2}
              maxLength={BLUEPRINT_LIMITS.BIO_MAX}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Bio"
              className="w-full bg-background/80 rounded-xl border border-border p-3 text-sm"
            />

            <Button
              className="w-full h-11 gradient-brand text-primary-foreground"
              disabled={saving}
              onClick={() => void saveProfile()}
            >
              {saving ? 'Saving…' : 'Save changes'}
            </Button>
          </section>

          {/* Appearance & Chat Wallpaper Section */}
          <section className="rounded-2xl bg-secondary/50 border border-border p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Palette className="w-4 h-4 text-primary" /> Appearance &amp; Wallpaper
              </div>
              {onToggleColorMode && (
                <button
                  type="button"
                  onClick={onToggleColorMode}
                  className="h-9 px-3 rounded-full border border-border bg-card hover:bg-secondary text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  {colorMode === 'dark' ? (
                    <>
                      <Moon className="w-3.5 h-3.5 text-primary" />
                      <span>Dark Mode</span>
                    </>
                  ) : (
                    <>
                      <Sun className="w-3.5 h-3.5 text-amber-500" />
                      <span>Light Mode</span>
                    </>
                  )}
                </button>
              )}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {AIRHUB_THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setTheme(t.id);
                    onThemeChange(t.id);
                  }}
                  className={`relative h-16 rounded-xl border-2 transition cursor-pointer ${
                    theme === t.id
                      ? 'border-primary ring-2 ring-primary/30'
                      : 'border-border hover:border-primary/50'
                  }`}
                  style={{ background: t.preview }}
                  title={t.label}
                >
                  {theme === t.id && (
                    <span className="absolute top-1 right-1 bg-primary text-primary-foreground rounded-full p-0.5">
                      <Check className="w-3 h-3" />
                    </span>
                  )}
                  <span className="absolute bottom-1 left-2 text-[10px] font-medium text-foreground bg-background/85 px-1.5 rounded">
                    {t.label}
                  </span>
                </button>
              ))}
            </div>
          </section>

          {/* Your AirHub ID */}
          <section className="rounded-2xl liquid-glass-card p-4">
            <div className="text-xs uppercase tracking-wider text-muted-foreground mb-2">
              Your AirHub ID
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 text-xs bg-background/80 rounded-xl p-2.5 truncate font-mono">
                {me.uid}
              </code>
              <Button size="icon" variant="outline" className="h-10 w-10" onClick={() => void copyId()}>
                <Copy className="w-4 h-4" />
              </Button>
            </div>
          </section>

          {/* Camera, Audio & Call Routing */}
          <section className="rounded-2xl liquid-glass-card p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-semibold">Call &amp; Device Routing</div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-9"
                onClick={() => {
                  setOpen(false);
                  onOpenMediaPermissions();
                }}
              >
                <Camera className="w-3.5 h-3.5 mr-1" /> Test Devices
              </Button>
            </div>

            <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground cursor-pointer min-h-[32px]">
              <span>Restricted network relay-only mode</span>
              <input
                type="checkbox"
                checked={relayOnlyMode}
                onChange={(e) => setRelayOnlyMode(e.target.checked)}
                className="accent-primary w-4 h-4"
              />
            </label>

            <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground cursor-pointer min-h-[32px]">
              <span>Automatically reconnect interrupted calls</span>
              <input
                type="checkbox"
                checked={autoReconnect}
                onChange={(e) => setAutoReconnect(e.target.checked)}
                className="accent-primary w-4 h-4"
              />
            </label>
          </section>

          {/* E2EE Key Backup */}
          <section className="rounded-2xl liquid-glass-card p-4 space-y-3">
            <div className="flex items-start gap-3">
              <KeyRound className="w-5 h-5 text-primary mt-0.5 shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="font-semibold">E2EE Key Sync &amp; Backup</div>
                <p className="text-[10px] font-mono text-muted-foreground mt-0.5 truncate">
                  Fingerprint: {keyFingerprint(me.publicKeyJwk)}
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  Your encryption keyring is automatically synced across your signed-in browsers.
                </p>
              </div>
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                onClick={() => void exportKey()}
                disabled={!hasLocalPrivateKey}
                className="flex-1 h-10 gradient-brand text-primary-foreground"
              >
                <Download className="w-4 h-4 mr-1" /> Export
              </Button>
              <Button
                type="button"
                onClick={() => keyFileInputRef.current?.click()}
                variant="outline"
                className="flex-1 h-10"
              >
                <Upload className="w-4 h-4 mr-1" /> Import
              </Button>
              <Button
                type="button"
                onClick={() => void handleRotateKeys()}
                variant="outline"
                size="icon"
                className="h-10 w-10"
                title="Generate new device keys"
              >
                <RefreshCw className="w-4 h-4" />
              </Button>
              <input
                ref={keyFileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleImportFile}
                className="hidden"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowRestoreBox((v) => !v)}
              className="text-xs text-primary hover:underline cursor-pointer"
            >
              {showRestoreBox ? 'Hide paste backup field' : 'Paste recovery key text instead'}
            </button>

            {showRestoreBox && (
              <div className="space-y-2">
                <textarea
                  rows={2}
                  value={restoreText}
                  onChange={(e) => setRestoreText(e.target.value)}
                  placeholder="Paste backup JSON or recovery string…"
                  className="w-full bg-background rounded-md border border-border p-2 font-mono text-[11px]"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="w-full h-10"
                  onClick={() =>
                    void applyImportedKeyString(restoreText).catch((err) => {
                      toast.error(err instanceof Error ? err.message : 'Invalid key backup');
                    })
                  }
                >
                  Restore Key
                </Button>
              </div>
            )}
          </section>

          {/* App Installation & Instant Auto-Updates */}
          <section className="rounded-2xl liquid-glass-card p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-semibold">App &amp; Auto-Updates</div>
                <p className="text-[11px] text-muted-foreground">
                  Instant background updates active · Build {getAppBuildId()}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-9 shrink-0"
                disabled={checkingUpdates}
                onClick={() => {
                  setCheckingUpdates(true);
                  void checkForAppUpdateNow(true)
                    .then((res) => {
                      if (res === 'updated') {
                        toast.success('Applying latest update…');
                      } else {
                        toast.success('AirHub is on the latest version');
                      }
                    })
                    .finally(() => setCheckingUpdates(false));
                }}
              >
                <RefreshCw className={`w-3.5 h-3.5 mr-1 ${checkingUpdates ? 'animate-spin' : ''}`} />
                {checkingUpdates ? 'Checking…' : 'Check Now'}
              </Button>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">
                Install AirHub to your home screen or desktop
              </span>
              <PWAInstallButton compact />
            </div>
          </section>

          <Button
            type="button"
            variant="outline"
            className="w-full h-11 text-destructive border-destructive/30 hover:bg-destructive/10"
            onClick={onSignOut}
          >
            <LogOut className="w-4 h-4 mr-2" /> Sign out
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
