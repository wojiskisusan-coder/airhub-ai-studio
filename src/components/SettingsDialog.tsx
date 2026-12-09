import React, { useEffect, useRef, useState } from 'react';
import {
  BatteryCharging,
  Bell,
  BellRing,
  Briefcase,
  Building2,
  Camera,
  Check,
  Clock,
  Copy,
  Download,
  KeyRound,
  LogOut,
  Moon,
  Music,
  Palette,
  Phone,
  PhoneMissed,
  Plus,
  RefreshCw,
  Settings,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  User as UserIcon,
  Vibrate,
  Volume2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  AccountType,
  AvailabilityStatus,
  BADGE_TIER_CONFIG,
  PHONE_VERIFICATION_GRACE_MS,
  UserPrivateAccount,
  UserPublicProfile,
} from '../types/chat';
import { auth, BLUEPRINT_LIMITS, normalizeHandle } from '../lib/firebase';
import {
  AIRHUB_THEMES,
  AirHubThemeId,
  applyBanglaFontMode,
  BanglaFontMode,
  CALL_BACKGROUNDS,
  CallBackgroundId,
  loadBanglaFontMode,
  loadCallBackgroundId,
  saveCallBackgroundId,
  toFirestoreThemeId,
} from '../lib/chatThemes';
import {
  APP_ICON_PRESETS,
  AppIconId,
  applyAppIconAndManifest,
  getSavedAppIconId,
} from '../lib/appIconManager';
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
import {
  getCachedPushDiagnostics,
  PushDiagnostics,
  syncPushSubscription,
} from '../lib/fcmClient';
import {
  AlertCycleFrequency,
  AlertCycleMode,
  deliverPushNotification,
  evaluateAlertCycle,
  getNotificationEnvironmentStatus,
  getNotificationPermissionState,
  loadNotificationPrefs,
  NotificationPrefs,
  requestPushNotificationPermission,
  saveNotificationPrefs,
} from '../lib/notificationEngine';
import {
  clearCustomRingtone,
  loadCustomRingtone,
  playMessageNotificationChime,
  playRingtonePreview,
  RINGTONE_PRESETS,
  RingtonePreset,
  saveCustomRingtoneFile,
  stopRingtonePreview,
  unlockAudioEngine,
} from '../lib/ringtoneEngine';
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
import { AvatarMediaEditorModal } from './AvatarMediaEditorModal';
import { AndroidApkPromptModal } from './AndroidApkPromptModal';
import { VerticalReelTransition } from './ui/VerticalReelTransition';
import { loadVrtPrefs, saveVrtPrefs, VrtPrefs } from '../lib/vrtPrefs';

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
  onOpenBackgroundPermissions?: () => void;
  onOpenPhoneVerify?: () => void;
  onUpgradeGuest?: () => Promise<void>;
  onNotificationPrefsChanged?: (prefs: NotificationPrefs) => void;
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
  onOpenBackgroundPermissions,
  onOpenPhoneVerify,
  onUpgradeGuest,
  onNotificationPrefsChanged,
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
  const [callBg, setCallBg] = useState<CallBackgroundId>(() => loadCallBackgroundId());
  const [banglaFontMode, setBanglaFontMode] = useState<BanglaFontMode>(() => loadBanglaFontMode());
  const [appIconId, setAppIconId] = useState<AppIconId>(() => getSavedAppIconId());
  const [relayOnlyMode, setRelayOnlyMode] = useState(privateSettings.relayOnlyMode);
  const [autoReconnect, setAutoReconnect] = useState(privateSettings.autoReconnect);

  const [saving, setSaving] = useState(false);
  const [avatarEditorFile, setAvatarEditorFile] = useState<File | null>(null);
  const [avatarEditorOpen, setAvatarEditorOpen] = useState(false);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [showRestoreBox, setShowRestoreBox] = useState(false);
  const [restoreText, setRestoreText] = useState('');
  const [notifPrefs, setNotifPrefs] = useState<NotificationPrefs>(() =>
    loadNotificationPrefs(me.uid)
  );
  const [permState, setPermState] = useState<NotificationPermission | 'unsupported'>(() =>
    getNotificationPermissionState()
  );
  const [pushDiag, setPushDiag] = useState<PushDiagnostics>(() => getCachedPushDiagnostics());
  const [syncingPush, setSyncingPush] = useState(false);
  const [storedRingtoneName, setStoredRingtoneName] = useState<string>('');
  const [vrtPrefs, setVrtPrefs] = useState<VrtPrefs>(() => loadVrtPrefs(me.uid));

  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const keyFileInputRef = useRef<HTMLInputElement | null>(null);
  const ringtoneInputRef = useRef<HTMLInputElement | null>(null);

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
      setNotifPrefs(loadNotificationPrefs(me.uid));
      setPermState(getNotificationPermissionState());
      setPushDiag(getCachedPushDiagnostics());
      if (auth.currentUser && getNotificationPermissionState() === 'granted') {
        void syncPushSubscription({ user: auth.currentUser }).then(setPushDiag);
      }
      void loadCustomRingtone(me.uid).then((rec) => {
        setStoredRingtoneName(rec?.name || '');
      });
    } else {
      stopRingtonePreview();
    }
  }, [open, me, privateSettings, activeTheme]);

  const updateNotifPref = (patch: Partial<NotificationPrefs>) => {
    setNotifPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveNotificationPrefs(me.uid, next);
      onNotificationPrefsChanged?.(next);
      return next;
    });
  };

  const updateVrtPref = (patch: Partial<VrtPrefs>) => {
    setVrtPrefs((prev) => saveVrtPrefs(me.uid, { ...prev, ...patch }));
  };

  const handleRequestPush = async () => {
    unlockAudioEngine();
    const res = await requestPushNotificationPermission();
    setPermState(res);
    if (res === 'granted') {
      if (auth.currentUser) {
        setSyncingPush(true);
        await syncPushSubscription({ user: auth.currentUser, forceRefresh: true })
          .then(setPushDiag)
          .finally(() => setSyncingPush(false));
      }
      playMessageNotificationChime(notifPrefs.soundEnabled, notifPrefs.vibrationEnabled);
      toast.success('Push notifications & sound alerts enabled for AirHub');
      void deliverPushNotification({
        title: 'AirHub Push Alerts Ready',
        body: 'You will now receive instant alerts for new messages, cycles, and calls.',
        tag: 'airhub-push-ready',
        silent: !notifPrefs.soundEnabled,
        data: { kind: 'message', section: 'chats', url: '/' },
      });
    } else if (res === 'denied') {
      toast.error('Notifications blocked in browser settings — allow them in site permissions.');
    } else {
      toast.info('Notifications are not supported in this browser.');
    }
  };

  const handleResyncPush = async () => {
    if (!auth.currentUser) return;
    setSyncingPush(true);
    try {
      const diag = await syncPushSubscription({ user: auth.currentUser, forceRefresh: true });
      setPushDiag(diag);
      if (diag.fcmTokenActive || diag.webPushActive) {
        toast.success('Push channel synced with this device');
      } else {
        toast.info(diag.lastError || 'Notification permission is required for push sync');
      }
    } finally {
      setSyncingPush(false);
    }
  };

  const handleRingtoneUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 12 * 1024 * 1024) {
      toast.error('Please pick an audio file smaller than 12 MB');
      return;
    }
    try {
      const saved = await saveCustomRingtoneFile(me.uid, file);
      setStoredRingtoneName(saved.name);
      updateNotifPref({
        ringtonePreset: 'device-custom',
        customRingtoneName: saved.name,
      });
      toast.success(`Loaded device ringtone: ${saved.name}`);
    } catch {
      toast.error('Unable to save device ringtone');
    }
  };

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAvatarEditorFile(file);
    setAvatarEditorOpen(true);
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
      <DialogContent className="max-w-lg max-h-[88vh] overflow-y-auto scrollbar-thin bg-card border-border">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-primary" /> Settings &amp; Hybrid Profile
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-5">
          {/* Verification Tier Card */}
          {activeBadge && (
            <section className="rounded-2xl bg-secondary/60 border border-border p-4 space-y-2">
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

          {/* Phone Verification & Guest Status */}
          {me.isGuest ? (
            <section className="rounded-2xl bg-amber-500/10 border border-amber-500/30 p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-bold flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  <span>Guest Session (2-Hour Limit)</span>
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  {me.guestExpiresAtMs
                    ? `Expires at ${new Date(me.guestExpiresAtMs).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}. No phone or email required.`
                    : 'Guest accounts expire automatically after 2 hours.'}
                </p>
              </div>
              {onUpgradeGuest && (
                <Button
                  type="button"
                  size="sm"
                  className="h-9 rounded-full shrink-0"
                  onClick={() => {
                    setOpen(false);
                    void onUpgradeGuest();
                  }}
                >
                  Link Google
                </Button>
              )}
            </section>
          ) : (
            <section className="rounded-2xl bg-secondary/50 border border-border p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-bold flex items-center gap-1.5">
                  <Phone className="w-4 h-4 text-primary" />
                  <span>
                    {privateSettings.phoneVerifiedAtMs
                      ? 'Verified Phone Number'
                      : privateSettings.phoneVerificationRequested
                      ? 'Phone Approval Pending'
                      : 'Phone Verification Required'}
                  </span>
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  {privateSettings.phoneVerifiedAtMs
                    ? `${privateSettings.phoneNumber || 'Verified'} · Only visible to people you permit`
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
              {onOpenPhoneVerify && (
                <Button
                  type="button"
                  size="sm"
                  variant={privateSettings.phoneVerifiedAtMs ? 'outline' : 'default'}
                  className="h-9 rounded-full shrink-0"
                  onClick={() => {
                    setOpen(false);
                    onOpenPhoneVerify();
                  }}
                >
                  {privateSettings.phoneVerifiedAtMs
                    ? 'Change'
                    : privateSettings.phoneVerificationRequested
                    ? 'Reviewing'
                    : 'Add Number'}
                </Button>
              )}
            </section>
          )}

          {/* Profile & Hybrid Account Section */}
          <section className="rounded-2xl bg-secondary/50 border border-border p-4 space-y-3">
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
                <AvatarFallback className="bg-primary text-primary-foreground font-semibold">
                  {(name || me.displayName).charAt(0).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-10"
                  onClick={() => avatarInputRef.current?.click()}
                >
                  <Upload className="w-3.5 h-3.5 mr-1" />
                  Photo / 5s Video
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
                  accept="image/*,video/*"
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
              className="w-full h-11 bg-primary hover:bg-primary/90 text-primary-foreground"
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

            <div className="pt-2 border-t border-border/70 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold">Call Stage Background</span>
                <span className="text-[10px] text-muted-foreground">Audio &amp; Video Calls</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {CALL_BACKGROUNDS.map((bg) => (
                  <button
                    key={bg.id}
                    type="button"
                    onClick={() => {
                      setCallBg(bg.id);
                      saveCallBackgroundId(bg.id);
                      toast.success(`Call background set to ${bg.label}`);
                    }}
                    className={`relative h-12 rounded-xl border-2 overflow-hidden cursor-pointer ${
                      callBg === bg.id
                        ? 'border-primary ring-2 ring-primary/30'
                        : 'border-border hover:border-primary/50'
                    }`}
                    style={{ background: bg.preview }}
                  >
                    {callBg === bg.id && (
                      <span className="absolute top-1 right-1 bg-primary text-primary-foreground rounded-full p-0.5">
                        <Check className="w-2.5 h-2.5" />
                      </span>
                    )}
                    <span className="absolute bottom-1 left-1.5 text-[10px] font-medium text-white bg-black/55 px-1.5 rounded">
                      {bg.label}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-2 border-t border-border/70 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold font-bangla">
                  Bangla Font · SolaimanLipi (বাংলা)
                </div>
                <div className="text-[10px] text-muted-foreground">
                  Maateen SolaimanLipi active for Bengali text
                </div>
              </div>
              <div className="flex items-center gap-1 rounded-xl border border-border bg-background/60 p-0.5 shrink-0">
                {(['auto', 'priority'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setBanglaFontMode(m);
                      applyBanglaFontMode(m);
                      toast.success(
                        m === 'priority'
                          ? 'SolaimanLipi prioritized globally'
                          : 'SolaimanLipi set for Bangla script'
                      );
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                      banglaFontMode === m
                        ? 'bg-primary text-primary-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {m === 'auto' ? 'Bangla Auto' : 'Priority'}
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-2 border-t border-border/70 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Sparkles className="w-3.5 h-3.5 text-primary" />
                  <span>PWA App Icon &amp; Gradient</span>
                </div>
                <span className="text-[10px] text-muted-foreground">
                  Changes tab favicon &amp; PWA icon
                </span>
              </div>
              <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">
                {APP_ICON_PRESETS.map((preset) => {
                  const selected = appIconId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setAppIconId(preset.id);
                        applyAppIconAndManifest(preset.id);
                        toast.success(`App icon set to ${preset.label}`);
                      }}
                      title={`${preset.label} · ${preset.tagline}`}
                      className={`group flex flex-col items-center gap-1 p-1.5 rounded-2xl border transition cursor-pointer ${
                        selected
                          ? 'border-primary bg-primary/10 ring-2 ring-primary/25'
                          : 'border-border/70 bg-background/60 hover:border-primary/40'
                      }`}
                    >
                      <div className="relative w-11 h-11 rounded-xl overflow-hidden shadow-sm group-hover:scale-105 transition-transform">
                        <img
                          src={preset.svgPath}
                          alt={preset.label}
                          className="w-full h-full object-cover"
                        />
                        {selected && (
                          <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-primary text-primary-foreground grid place-items-center shadow">
                            <Check className="w-2.5 h-2.5" />
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] font-semibold truncate w-full text-center">
                        {preset.label.split(' ')[0]}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Status Reel Animation (Vertical Reel Transition / VRT) */}
          <section className="rounded-2xl bg-secondary/50 border border-border p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-semibold flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-primary shrink-0" />
                  <span>Status Reel Animation (VRT)</span>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Slot-machine rolling for 1:1 &amp; group member live status headers
                </p>
              </div>
              <input
                type="checkbox"
                checked={vrtPrefs.enabled}
                onChange={(e) => updateVrtPref({ enabled: e.target.checked })}
                className="accent-primary w-4 h-4 cursor-pointer shrink-0"
                aria-label="Enable status reel animation"
              />
            </div>

            <div className="rounded-xl border border-border/70 bg-background/70 px-3 py-2 flex items-center justify-between gap-2">
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground shrink-0">
                Live Preview
              </span>
              <div className="flex-1 min-w-0 text-xs">
                <VerticalReelTransition
                  items={[
                    {
                      id: 'vrt-prev-1',
                      dotTone: 'green',
                      text: 'Active · Samuel Reza',
                      textClassName: 'text-emerald-600 dark:text-emerald-400 font-medium',
                    },
                    {
                      id: 'vrt-prev-2',
                      dotTone: 'red',
                      text: 'Mahmud Nil · Currently Offline',
                    },
                    {
                      id: 'vrt-prev-3',
                      dotTone: 'amber',
                      text: 'In a call · Sara',
                    },
                  ]}
                  itemHeightPx={18}
                  durationMs={vrtPrefs.durationMs}
                  intervalMs={vrtPrefs.intervalMs}
                  opacityTransition={vrtPrefs.opacityFade}
                  enabled={vrtPrefs.enabled}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground">Roll Transition Speed</span>
                <span className="font-mono tabular-nums font-semibold">
                  {vrtPrefs.durationMs} ms
                </span>
              </div>
              <input
                type="range"
                min={450}
                max={650}
                step={10}
                value={vrtPrefs.durationMs}
                disabled={!vrtPrefs.enabled}
                onChange={(e) => updateVrtPref({ durationMs: Number(e.target.value) })}
                className="w-full accent-primary cursor-pointer"
              />
              <div className="flex justify-between text-[10px] text-muted-foreground">
                <span>Snappy (450ms)</span>
                <span>Default (550ms)</span>
                <span>Smooth (650ms)</span>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="text-xs text-muted-foreground">Cycle Pace</span>
              <div className="flex items-center gap-1 rounded-xl border border-border bg-background/60 p-0.5">
                {[
                  { ms: 2200, label: 'Fast' },
                  { ms: 3200, label: 'Balanced' },
                  { ms: 4800, label: 'Relaxed' },
                ].map((opt) => (
                  <button
                    key={opt.ms}
                    type="button"
                    disabled={!vrtPrefs.enabled}
                    onClick={() => updateVrtPref({ intervalMs: opt.ms })}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                      vrtPrefs.intervalMs === opt.ms
                        ? 'bg-primary text-primary-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground cursor-pointer">
              <span>Subtle opacity fade during roll</span>
              <input
                type="checkbox"
                checked={vrtPrefs.opacityFade}
                disabled={!vrtPrefs.enabled}
                onChange={(e) => updateVrtPref({ opacityFade: e.target.checked })}
                className="accent-primary w-4 h-4"
              />
            </label>
          </section>

          {/* Your AirHub ID */}
          <section className="rounded-2xl bg-secondary/50 border border-border p-4">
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
          <section className="rounded-2xl bg-secondary/50 border border-border p-4 space-y-3">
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

          {/* Push Notifications, WhatsApp Alert Cycle, Missed Call Reminder & Device Ringtone */}
          <section className="rounded-2xl bg-secondary/50 border border-border p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <BellRing className="w-4 h-4 text-primary" />
                <span>Notifications, Cycle &amp; Ringtone</span>
              </div>
              <span
                className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                  permState === 'granted'
                    ? 'bg-emerald-500/15 text-emerald-500'
                    : permState === 'denied'
                    ? 'bg-destructive/15 text-destructive'
                    : 'bg-amber-500/15 text-amber-500'
                }`}
              >
                {permState === 'granted'
                  ? 'Push Active'
                  : permState === 'denied'
                  ? 'Blocked'
                  : permState === 'unsupported'
                  ? 'Unsupported'
                  : 'Needs Permission'}
              </span>
            </div>

            {permState !== 'granted' && permState !== 'unsupported' ? (
              <Button
                type="button"
                size="sm"
                className="w-full h-9 bg-primary hover:bg-primary/90 text-primary-foreground"
                disabled={syncingPush}
                onClick={() => void handleRequestPush()}
              >
                <Bell className="w-3.5 h-3.5 mr-1.5" />
                {syncingPush ? 'Registering…' : 'Enable Browser & PWA Push Notifications'}
              </Button>
            ) : (
              permState === 'granted' && (
                <div className="flex items-center justify-between gap-2 rounded-xl bg-secondary/50 border border-border/60 px-3 py-2 text-[11px]">
                  <div className="min-w-0 text-muted-foreground">
                    <span className="font-semibold text-foreground">
                      {pushDiag.fcmTokenActive
                        ? 'FCM + Web Push Active'
                        : pushDiag.webPushActive
                        ? 'Web Push Active'
                        : 'Service Worker Ready'}
                    </span>
                    <span className="block truncate">
                      {!getNotificationEnvironmentStatus().vibrationSupported
                        ? 'Vibration API unavailable on this device (sound & banner alerts active)'
                        : pushDiag.standalonePwa
                        ? 'Installed PWA channel active'
                        : 'Browser background push active'}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={syncingPush}
                    onClick={() => void handleResyncPush()}
                    className="text-[11px] font-semibold text-primary hover:underline shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    {syncingPush ? 'Syncing…' : 'Re-sync'}
                  </button>
                </div>
              )
            )}

            {onOpenBackgroundPermissions && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="w-full h-9 text-xs justify-between"
                onClick={() => {
                  setOpen(false);
                  onOpenBackgroundPermissions();
                }}
              >
                <span className="flex items-center gap-1.5">
                  <BatteryCharging className="w-3.5 h-3.5 text-primary" />
                  <span>Background Run &amp; Battery Settings</span>
                </span>
                <span className="text-[10px] font-semibold text-primary">Configure</span>
              </Button>
            )}

            <div className="space-y-1.5">
              <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground cursor-pointer min-h-[30px]">
                <span>Direct &amp; group message push alerts</span>
                <input
                  type="checkbox"
                  checked={notifPrefs.messagePushEnabled}
                  onChange={(e) =>
                    updateNotifPref({
                      messagePushEnabled: e.target.checked,
                      groupPushEnabled: e.target.checked,
                    })
                  }
                  className="accent-primary w-4 h-4"
                />
              </label>

              <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground cursor-pointer min-h-[30px]">
                <span className="flex items-center gap-1.5">
                  <Vibrate className="w-3.5 h-3.5 text-primary" />
                  Call &amp; message vibrations
                </span>
                <input
                  type="checkbox"
                  checked={notifPrefs.vibrationEnabled}
                  onChange={(e) => updateNotifPref({ vibrationEnabled: e.target.checked })}
                  className="accent-primary w-4 h-4"
                />
              </label>

              <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground cursor-pointer min-h-[30px]">
                <span className="flex items-center gap-1.5">
                  <Volume2 className="w-3.5 h-3.5 text-primary" />
                  Ringtone &amp; alert sound
                </span>
                <input
                  type="checkbox"
                  checked={notifPrefs.soundEnabled}
                  onChange={(e) => updateNotifPref({ soundEnabled: e.target.checked })}
                  className="accent-primary w-4 h-4"
                />
              </label>

              <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground cursor-pointer min-h-[30px]">
                <span className="flex items-center gap-1.5">
                  <PhoneMissed className="w-3.5 h-3.5 text-primary" />
                  Daily missed-call reminder (until seen once)
                </span>
                <input
                  type="checkbox"
                  checked={notifPrefs.missedCallDailyReminder}
                  onChange={(e) =>
                    updateNotifPref({ missedCallDailyReminder: e.target.checked })
                  }
                  className="accent-primary w-4 h-4"
                />
              </label>
            </div>

            {/* WhatsApp-like Message Alert Cycle */}
            <div className="rounded-xl bg-secondary/60 border border-border/70 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Clock className="w-3.5 h-3.5 text-primary" />
                  <span>Message Alert Cycle</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void evaluateAlertCycle({
                      uid: me.uid,
                      prefs: notifPrefs,
                      totalUnreadCount: 0,
                      unreadRoomCount: 0,
                      force: true,
                    }).then((res) => {
                      toast.success(
                        res
                          ? `Cycle check sent (${res === 'unread' ? 'Unread alert' : 'Quiet check-in'})`
                          : 'Turn on Hourly or Daily cycle to test'
                      );
                    });
                  }}
                  className="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                >
                  Test Cycle
                </button>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'off', label: 'Off' },
                    { id: 'hourly', label: 'Hourly' },
                    { id: 'daily', label: 'Daily' },
                  ] as Array<{ id: AlertCycleFrequency; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateNotifPref({ cycleFrequency: opt.id })}
                    className={`h-8 rounded-lg text-xs font-semibold border cursor-pointer ${
                      notifPrefs.cycleFrequency === opt.id
                        ? 'border-primary bg-primary/15 text-foreground'
                        : 'border-border bg-background/60 text-muted-foreground'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {notifPrefs.cycleFrequency !== 'off' && (
                <select
                  value={notifPrefs.cycleMode}
                  onChange={(e) =>
                    updateNotifPref({ cycleMode: e.target.value as AlertCycleMode })
                  }
                  className="w-full h-9 rounded-lg border border-border bg-background/80 px-2.5 text-xs"
                >
                  <option value="both">
                    Both: Unread alerts &amp; quiet check-in when none arrived
                  </option>
                  <option value="unread-only">Remind only when unread messages wait</option>
                  <option value="quiet-only">Alert only when no unread arrived</option>
                </select>
              )}
            </div>

            {/* Device Ringtone Picker & Presets */}
            <div className="rounded-xl bg-secondary/60 border border-border/70 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Music className="w-3.5 h-3.5 text-primary" />
                  <span>Call &amp; Message Alerts (Airhub Chime + Glass Chime)</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      unlockAudioEngine();
                      playMessageNotificationChime(true, notifPrefs.vibrationEnabled);
                    }}
                    className="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                  >
                    Test Message
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      unlockAudioEngine();
                      void playRingtonePreview(
                        me.uid,
                        notifPrefs.ringtonePreset,
                        notifPrefs.vibrationEnabled,
                        'audio'
                      );
                    }}
                    className="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                  >
                    Voice Ring
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      unlockAudioEngine();
                      void playRingtonePreview(
                        me.uid,
                        notifPrefs.ringtonePreset,
                        notifPrefs.vibrationEnabled,
                        'video'
                      );
                    }}
                    className="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                  >
                    Video Ring
                  </button>
                </div>
              </div>

              <select
                value={notifPrefs.ringtonePreset}
                onChange={(e) =>
                  updateNotifPref({ ringtonePreset: e.target.value as RingtonePreset })
                }
                className="w-full h-9 rounded-lg border border-border bg-background/80 px-2.5 text-xs"
              >
                {RINGTONE_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                    {p.id === 'device-custom' && storedRingtoneName
                      ? ` (${storedRingtoneName})`
                      : ''}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="flex-1 h-9 text-xs"
                  onClick={() => ringtoneInputRef.current?.click()}
                >
                  <Upload className="w-3.5 h-3.5 mr-1.5" />
                  {storedRingtoneName ? 'Change Device Audio' : "Pick Device's Own Ringtone"}
                </Button>
                {storedRingtoneName && (
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-9 w-9 text-destructive"
                    title="Remove custom ringtone"
                    onClick={() => {
                      void clearCustomRingtone(me.uid).then(() => {
                        setStoredRingtoneName('');
                        updateNotifPref({
                          ringtonePreset: 'glass-chime',
                          customRingtoneName: undefined,
                        });
                        toast.success('Removed custom device ringtone');
                      });
                    }}
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                )}
                <input
                  ref={ringtoneInputRef}
                  type="file"
                  accept="audio/*"
                  onChange={handleRingtoneUpload}
                  className="hidden"
                />
              </div>
              {storedRingtoneName && (
                <p className="text-[11px] text-muted-foreground truncate">
                  Active file: {storedRingtoneName}
                </p>
              )}
            </div>
          </section>

          {/* E2EE Key Backup */}
          <section className="rounded-2xl bg-secondary/50 border border-border p-4 space-y-3">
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
                className="flex-1 h-10 bg-primary hover:bg-primary/90 text-primary-foreground"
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
          <section className="rounded-2xl bg-secondary/50 border border-border p-4 space-y-3">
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

          {/* Android Companion App (AirHub Lite) */}
          <section className="rounded-2xl bg-secondary/50 border border-border p-4 space-y-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-primary/15 text-primary grid place-items-center shrink-0 mt-0.5">
                <Smartphone className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold flex items-center gap-1.5">
                  <span>Android Companion App</span>
                  <span className="rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold px-2 py-0.5">
                    Live
                  </span>
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  AirHub Lite (<code className="font-mono">com.relayline.airhub.lite</code>) · Always-on high-priority FCM push alerts, Doze mode bypass, and sync.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="text-[11px] font-mono text-muted-foreground">
                airhub-lite-debug.apk
              </span>
              <a
                href="/airhub-lite-debug.apk"
                download="airhub-lite-debug.apk"
                className="inline-flex items-center gap-1.5 rounded-full bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold px-4 h-9 transition-colors shadow-sm cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download APK</span>
              </a>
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

      <AvatarMediaEditorModal
        open={avatarEditorOpen}
        file={avatarEditorFile}
        title="Crop Photo or 5s Video Avatar"
        defaultMask="circle"
        onOpenChange={(next) => {
          setAvatarEditorOpen(next);
          if (!next) setAvatarEditorFile(null);
        }}
        onComplete={(nextUrl) => {
          setAvatarUrl(nextUrl);
          toast.success('Avatar ready — tap Save Profile Changes below');
        }}
      />
      <AndroidApkPromptModal />
    </Dialog>
  );
};
