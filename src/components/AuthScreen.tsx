import React, { useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Briefcase,
  Building2,
  ExternalLink,
  KeyRound,
  Loader2,
  LogOut,
  Mail,
  Plus,
  Smartphone,
  Upload,
  User as UserIcon,
  UserPlus,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { AccountType } from '../types/chat';
import { BLUEPRINT_LIMITS, formatAppError, normalizeHandle } from '../lib/firebase';
import {
  createUserAccountDocs,
  isSuperAdminEmail,
  uploadCustomAvatar,
} from '../lib/realtimeClient';
import { generateAndStoreIdentityKeyPair } from '../lib/e2ee';
import { AirHubLogo } from './AirHubLogo';
import { Button } from './ui/button';
import { Card } from './ui/card';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import { VerifiedSealSvg } from './VerifiedBadge';
import { AnimatedShieldLockIcon, AnimatedSparklesIcon } from './ui/AnimatedIcons';
import { AvatarMediaEditorModal } from './AvatarMediaEditorModal';
import { AndroidApkPromptModal } from './AndroidApkPromptModal';

interface AuthScreenProps {
  firebaseUser: User | null;
  onGoogleSignIn: () => Promise<void>;
  onGuestSignIn: (guestName?: string) => Promise<void>;
  onEmailAuth?: (params: {
    mode: 'signup' | 'signin';
    email: string;
    password: string;
  }) => Promise<void>;
  onSignOut: () => Promise<void>;
  onProfileCreated: (privateKey: CryptoKey) => void;
  authError: string | null;
  signingIn: boolean;
  guestNotice?: string | null;
}

const ACCENT_OPTIONS = [
  { label: 'Emerald', hex: '#10B981' },
  { label: 'Cobalt', hex: '#2563EB' },
  { label: 'Indigo', hex: '#4F46E5' },
  { label: 'Slate', hex: '#0F172A' },
  { label: 'Amber', hex: '#D97706' },
];

export const AuthScreen: React.FC<AuthScreenProps> = ({
  firebaseUser,
  onGoogleSignIn,
  onGuestSignIn,
  onEmailAuth,
  onSignOut,
  onProfileCreated,
  authError,
  signingIn,
  guestNotice,
}) => {
  const isGuestAuth = Boolean(
    firebaseUser?.isAnonymous || firebaseUser?.email?.endsWith('@guest.airhub.app')
  );
  const initialName = firebaseUser?.displayName || '';
  const [accountType, setAccountType] = useState<AccountType>(isGuestAuth ? 'personal' : 'hybrid');
  const [displayName, setDisplayName] = useState(initialName);
  const [handle, setHandle] = useState(() =>
    initialName ? normalizeHandle('', initialName) : ''
  );
  const [role, setRole] = useState('');
  const [company, setCompany] = useState('');
  const [industry, setIndustry] = useState('');
  const [skillInput, setSkillInput] = useState('');
  const [skills, setSkills] = useState<string[]>([]);
  const [website, setWebsite] = useState('');
  const [openToCollab, setOpenToCollab] = useState(true);
  const [location, setLocation] = useState('');
  const [bio, setBio] = useState('');
  const [accentColor, setAccentColor] = useState('#10B981');
  const [avatarUrl, setAvatarUrl] = useState(firebaseUser?.photoURL || '');
  const [editorFile, setEditorFile] = useState<File | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [authTab, setAuthTab] = useState<'guest' | 'email'>('guest');
  const [emailMode, setEmailMode] = useState<'signup' | 'signin'>('signup');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [guestNickname, setGuestNickname] = useState('');
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isSuperAdmin = !isGuestAuth && isSuperAdminEmail(firebaseUser?.email);

  useEffect(() => {
    if (isGuestAuth) {
      setAccountType('personal');
    }
  }, [isGuestAuth]);

  useEffect(() => {
    if (!firebaseUser) return;
    const gName = firebaseUser.displayName || '';
    if (gName && !displayName) {
      setDisplayName(gName);
    }
    if (gName && !handle) {
      setHandle(normalizeHandle('', gName));
    }
    if (firebaseUser.photoURL && !avatarUrl) {
      setAvatarUrl(firebaseUser.photoURL);
    }
  }, [firebaseUser?.uid]);

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setEditorFile(file);
    setEditorOpen(true);
  };

  const addSkill = () => {
    const clean = skillInput.trim().slice(0, BLUEPRINT_LIMITS.SKILL_MAX);
    if (!clean) return;
    if (skills.length >= BLUEPRINT_LIMITS.SKILLS_MAX_COUNT) return;
    if (!skills.some((s) => s.toLowerCase() === clean.toLowerCase())) {
      setSkills((prev) => [...prev, clean]);
    }
    setSkillInput('');
  };

  const handleCreateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    const trimmedName = displayName.trim();
    if (!trimmedName) {
      setError('Please enter your display name.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const { privateKey, publicKeyJwk, syncedKeyJwk } = await generateAndStoreIdentityKeyPair(
        firebaseUser.uid
      );
      await createUserAccountDocs({
        uid: firebaseUser.uid,
        email: isGuestAuth ? '' : firebaseUser.email || '',
        displayName: trimmedName,
        handle: normalizeHandle(handle, trimmedName),
        accountType: isGuestAuth ? 'personal' : accountType,
        role,
        company: isGuestAuth || accountType === 'personal' ? '' : company,
        industry: isGuestAuth || accountType === 'personal' ? '' : industry,
        skills: isGuestAuth || accountType === 'personal' ? [] : skills,
        website: isGuestAuth || accountType === 'personal' ? '' : website,
        openToCollab: !isGuestAuth && accountType !== 'personal' && openToCollab,
        location,
        bio,
        avatarUrl,
        accentColor,
        isGuest: isGuestAuth,
        publicKeyJwk,
        e2eeSyncedKey: syncedKeyJwk,
      });
      onProfileCreated(privateKey);
    } catch (err) {
      setError(formatAppError(err, 'Could not create profile'));
    } finally {
      setSubmitting(false);
    }
  };

  if (!firebaseUser) {
    return (
      <div className="min-h-[100dvh] grid place-items-center p-4 bg-background relative overflow-hidden">
        <div className="absolute inset-0 -z-10 opacity-35 pointer-events-none">
          <div className="absolute top-0 left-1/4 w-96 h-96 rounded-full blur-3xl bg-primary/30" />
          <div className="absolute bottom-0 right-1/4 w-96 h-96 rounded-full blur-3xl bg-primary/40" />
        </div>

        <motion.div
          initial={{ opacity: 0, y: 16, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
          className="w-full max-w-md"
        >
          <Card className="w-full p-7 sm:p-8 bg-card/90 backdrop-blur-xl border border-border/80 shadow-2xl rounded-3xl">
            <div className="flex items-center gap-3.5 mb-1.5">
              <motion.div whileHover={{ scale: 1.06, rotate: -3 }} className="shrink-0">
                <AirHubLogo className="w-12 h-12 rounded-2xl shadow-lg shadow-primary/25" />
              </motion.div>
              <div>
                <h1 className="text-3xl font-bold tracking-tight leading-none">
                  Air<span className="text-primary">Hub</span>
                </h1>
                <p className="text-xs text-muted-foreground mt-1">
                  Encrypted personal &amp; hybrid communication
                </p>
              </div>
            </div>

          <div className="rounded-2xl bg-secondary/55 border border-border/80 p-4 text-xs text-muted-foreground space-y-2 my-5">
            <p className="text-foreground font-semibold flex items-center gap-1.5">
              <AnimatedSparklesIcon className="w-4 h-4 text-primary shrink-0" />
              <span>Zero-trust E2EE + Up to 100 MB Encrypted Files</span>
            </p>
            <p className="leading-relaxed">
              Continue with Google, create an Email account, or sign up as a live Guest to message and send chat requests to real AirHub users.
            </p>
          </div>

          {guestNotice && (
            <div className="mb-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-700 dark:text-amber-300">
              {guestNotice}
            </div>
          )}

          {authError && (
            <div className="mb-4 rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive space-y-1.5 break-words">
              <p>{authError}</p>
              {authError.includes('authentication/providers') && (
                <a
                  href="https://console.firebase.google.com/project/gen-lang-client-0843911933/authentication/providers"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-semibold underline underline-offset-2 text-destructive hover:opacity-85"
                >
                  <span>Open Firebase Auth Sign-in Providers</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          )}

          <div className="space-y-3">
            <Button
              variant="outline"
              className="google-signin-button w-full min-h-[46px] rounded-2xl"
              disabled={signingIn}
              onClick={() => void onGoogleSignIn()}
            >
              {signingIn ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24">
                  <path
                    fill="#4285F4"
                    d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                  />
                </svg>
              )}
              <span>{signingIn ? 'Signing in…' : 'Continue with Google'}</span>
            </Button>

            <div className="rounded-2xl bg-secondary/45 border border-border/70 p-3 space-y-2.5">
              <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-background/70 p-1 border border-border/60">
                <button
                  type="button"
                  onClick={() => setAuthTab('guest')}
                  className={`h-8 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    authTab === 'guest'
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <UserIcon className="w-3.5 h-3.5" />
                  <span>Guest Sign-Up</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAuthTab('email')}
                  className={`h-8 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    authTab === 'email'
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>Email Account</span>
                </button>
              </div>

              {authTab === 'guest' ? (
                <div className="space-y-2">
                  <Input
                    type="text"
                    maxLength={BLUEPRINT_LIMITS.DISPLAY_NAME_MAX}
                    value={guestNickname}
                    onChange={(e) => setGuestNickname(e.target.value)}
                    placeholder="Display name (e.g. Alex)"
                    className="h-9 rounded-xl bg-background/85 text-xs"
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    className="w-full min-h-[42px] rounded-xl font-semibold bg-primary/14 hover:bg-primary/22 text-foreground border border-primary/25"
                    disabled={signingIn}
                    onClick={() => void onGuestSignIn(guestNickname)}
                  >
                    {signingIn ? (
                      <Loader2 className="w-4 h-4 animate-spin text-primary" />
                    ) : (
                      <UserPlus className="w-4 h-4 text-primary" />
                    )}
                    <span>{signingIn ? 'Signing up guest…' : 'Sign Up as Guest · Live Chat'}</span>
                  </Button>
                </div>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (onEmailAuth) {
                      void onEmailAuth({
                        mode: emailMode,
                        email: emailInput,
                        password: passwordInput,
                      });
                    }
                  }}
                  className="space-y-2"
                >
                  <div className="flex items-center justify-between text-[11px] px-0.5">
                    <span className="font-medium text-muted-foreground">
                      {emailMode === 'signup' ? 'Create a new account' : 'Sign in with email'}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setEmailMode((prev) => (prev === 'signup' ? 'signin' : 'signup'))
                      }
                      className="font-semibold text-primary hover:underline cursor-pointer"
                    >
                      {emailMode === 'signup' ? 'Have an account? Sign In' : 'New here? Sign Up'}
                    </button>
                  </div>
                  <Input
                    type="email"
                    required
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="you@example.com"
                    className="h-9 rounded-xl bg-background/85 text-xs"
                  />
                  <Input
                    type="password"
                    required
                    minLength={6}
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    placeholder="Password (min 6 characters)"
                    className="h-9 rounded-xl bg-background/85 text-xs"
                  />
                  <Button
                    type="submit"
                    variant="secondary"
                    className="w-full min-h-[42px] rounded-xl font-semibold bg-primary/14 hover:bg-primary/22 text-foreground border border-primary/25"
                    disabled={signingIn || !onEmailAuth}
                  >
                    {signingIn ? (
                      <Loader2 className="w-4 h-4 animate-spin text-primary" />
                    ) : (
                      <KeyRound className="w-4 h-4 text-primary" />
                    )}
                    <span>
                      {signingIn
                        ? 'Please wait…'
                        : emailMode === 'signup'
                        ? 'Sign Up with Email'
                        : 'Sign In with Email'}
                    </span>
                  </Button>
                </form>
              )}
            </div>
          </div>
          <p className="mt-3 text-[11px] text-center text-muted-foreground leading-relaxed flex items-center justify-center gap-1.5">
            <AnimatedShieldLockIcon className="w-3.5 h-3.5 text-primary shrink-0" active />
            <span>Live 2-hour encrypted Guest accounts can chat with real AirHub users</span>
          </p>
          <div className="mt-3 flex justify-center">
            <a
              href="/airhub-lite-debug.apk"
              download="airhub-lite-debug.apk"
              className="inline-flex items-center gap-1.5 rounded-full bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold px-4 h-9 transition-colors shadow-sm cursor-pointer"
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>Download Android APK (AirHub Lite)</span>
            </a>
          </div>
        </Card>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] grid place-items-center p-4 py-8 bg-background relative overflow-y-auto">
      <div className="fixed inset-0 -z-10 opacity-35 pointer-events-none">
        <div className="absolute top-0 left-1/4 w-96 h-96 rounded-full blur-3xl bg-primary/30" />
        <div className="absolute bottom-0 right-1/4 w-96 h-96 rounded-full blur-3xl bg-primary/40" />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 16, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-xl"
      >
      <Card className="w-full p-5 sm:p-8 bg-card/95 backdrop-blur-md border border-border shadow-2xl">
        <div className="flex items-center justify-between gap-3 pb-4 border-b border-border/60">
          <div className="flex items-center gap-2.5 min-w-0">
            <AirHubLogo className="w-10 h-10 rounded-xl shrink-0 shadow-md" />
            <div className="min-w-0">
              <h1 className="text-lg font-bold tracking-tight flex items-center gap-1.5">
                <span>{isGuestAuth ? 'Guest Profile Setup' : 'Create Your Profile'}</span>
                {isSuperAdmin && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400">
                    <VerifiedSealSvg tier="gold" className="w-4 h-4" /> Official Gold
                  </span>
                )}
              </h1>
              <p className="text-xs text-muted-foreground truncate">
                {isGuestAuth
                  ? '2-hour guest session · No email or phone required'
                  : firebaseUser.email}
              </p>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-[40px]"
            onClick={() => void onSignOut()}
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{isGuestAuth ? 'Leave Guest' : 'Sign out'}</span>
          </Button>
        </div>

        <form onSubmit={handleCreateProfile} className="mt-5 space-y-4">
          {!isGuestAuth && (
            <div className="space-y-2">
              <Label className="text-xs uppercase tracking-wider text-muted-foreground">
                Account Mode
              </Label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'personal', label: 'Personal', sub: 'Private chats', icon: UserIcon },
                    { id: 'hybrid', label: 'Hybrid Pro', sub: 'Work + social', icon: Briefcase },
                    { id: 'enterprise', label: 'Enterprise', sub: 'Org & team lead', icon: Building2 },
                  ] as const
                ).map((opt) => {
                  const Icon = opt.icon;
                  const active = accountType === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setAccountType(opt.id)}
                      className={`min-h-[56px] rounded-xl border p-2.5 text-left transition-all active:scale-95 cursor-pointer ${
                        active
                          ? 'border-primary bg-primary/12 ring-2 ring-primary/30'
                          : 'border-border/70 bg-secondary/40 hover:bg-secondary/70'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-bold">
                        <Icon className="w-3.5 h-3.5 text-primary shrink-0" />
                        <span className="truncate">{opt.label}</span>
                      </div>
                      <div className="text-[10px] text-muted-foreground truncate mt-0.5">
                        {opt.sub}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Avatar + Accent */}
          <div className="flex items-center gap-4">
            <Avatar className="w-16 h-16 ring-2 ring-primary/30 shrink-0">
              {avatarUrl && <AvatarImage src={avatarUrl} alt={displayName || 'Avatar'} />}
              <AvatarFallback
                className="font-semibold text-lg text-primary-foreground"
                style={{ backgroundColor: accentColor }}
              >
                {(displayName || firebaseUser.email || 'U').charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>

            <div className="flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-10"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Photo / 5s Video</span>
                </Button>
                {avatarUrl && (
                  <button
                    type="button"
                    onClick={() => setAvatarUrl('')}
                    className="text-xs text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    Use initials
                  </button>
                )}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,video/*"
                  onChange={handleAvatarUpload}
                  className="hidden"
                />
              </div>

              <div className="flex items-center gap-2">
                {ACCENT_OPTIONS.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    onClick={() => setAccentColor(c.hex)}
                    aria-label={c.label}
                    className={`h-6 w-6 rounded-full border-2 cursor-pointer transition-transform ${
                      accentColor === c.hex ? 'border-foreground scale-110' : 'border-transparent'
                    }`}
                    style={{ backgroundColor: c.hex }}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Display name *</Label>
              <Input
                required
                className="h-11"
                maxLength={BLUEPRINT_LIMITS.DISPLAY_NAME_MAX}
                value={displayName}
                onChange={(e) => {
                  setDisplayName(e.target.value);
                  if (!handle) setHandle(normalizeHandle('', e.target.value));
                }}
                placeholder="Alex Rivera"
              />
            </div>

            <div className="space-y-1.5">
              <Label>Handle *</Label>
              <Input
                required
                className="h-11"
                maxLength={BLUEPRINT_LIMITS.HANDLE_MAX}
                value={handle}
                onChange={(e) => setHandle(e.target.value)}
                placeholder="@alexrivera"
              />
            </div>

            <div className="space-y-1.5">
              <Label>{accountType === 'personal' ? 'Title / Role' : 'Professional Role'}</Label>
              <Input
                className="h-11"
                maxLength={BLUEPRINT_LIMITS.ROLE_MAX}
                value={role}
                onChange={(e) => setRole(e.target.value)}
                placeholder="Staff Product Architect"
              />
            </div>

            <div className="space-y-1.5">
              <Label>Location</Label>
              <Input
                className="h-11"
                maxLength={BLUEPRINT_LIMITS.LOCATION_MAX}
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Dhaka · Remote"
              />
            </div>
          </div>

          {accountType !== 'personal' && (
            <div className="rounded-2xl bg-secondary/50 border border-border p-3.5 space-y-3">
              <div className="text-xs font-semibold flex items-center gap-1.5 text-primary">
                <Briefcase className="w-3.5 h-3.5" />
                <span>Hybrid Professional Workspace Identity</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <Input
                  className="h-10"
                  maxLength={BLUEPRINT_LIMITS.COMPANY_MAX}
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                  placeholder="Company / Studio"
                />
                <Input
                  className="h-10"
                  maxLength={BLUEPRINT_LIMITS.INDUSTRY_MAX}
                  value={industry}
                  onChange={(e) => setIndustry(e.target.value)}
                  placeholder="Industry (e.g. AI, FinTech)"
                />
              </div>
              <Input
                className="h-10"
                maxLength={BLUEPRINT_LIMITS.WEBSITE_MAX}
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                placeholder="Portfolio or company URL (https://…)"
              />
              <div className="space-y-1.5">
                <div className="flex gap-2">
                  <Input
                    className="h-10 flex-1"
                    maxLength={BLUEPRINT_LIMITS.SKILL_MAX}
                    value={skillInput}
                    onChange={(e) => setSkillInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addSkill();
                      }
                    }}
                    placeholder="Add skill tag (e.g. TypeScript, WebRTC)"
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
                        className="inline-flex items-center gap-1 rounded-lg bg-primary/12 px-2.5 py-1 text-xs font-medium text-primary cursor-pointer hover:bg-primary/20"
                      >
                        <span>{s}</span>
                        <X className="w-3 h-3" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <label className="flex items-center justify-between gap-2 text-xs cursor-pointer pt-0.5">
                <span>Open to professional collaboration &amp; calls</span>
                <input
                  type="checkbox"
                  checked={openToCollab}
                  onChange={(e) => setOpenToCollab(e.target.checked)}
                  className="accent-primary w-4 h-4"
                />
              </label>
            </div>
          )}

          <div className="space-y-1.5">
            <Label>Bio</Label>
            <textarea
              rows={2}
              maxLength={BLUEPRINT_LIMITS.BIO_MAX}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="A brief note for people messaging you..."
              className="w-full rounded-xl border border-input bg-transparent px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            />
          </div>

          {(error || authError) && (
            <p className="text-xs font-medium text-destructive">{error || authError}</p>
          )}

          <Button
            type="submit"
            disabled={submitting || !displayName.trim()}
            className="w-full h-12 bg-primary hover:bg-primary/90 text-primary-foreground text-sm font-semibold"
          >
            {submitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <UserPlus className="w-4 h-4" />
            )}
            <span>{submitting ? 'Setting up encrypted profile…' : 'Complete Profile Setup'}</span>
          </Button>
        </form>
      </Card>
      </motion.div>

      <AvatarMediaEditorModal
        open={editorOpen}
        file={editorFile}
        title="Crop Photo or 5s Video Avatar"
        defaultMask="circle"
        onOpenChange={(next) => {
          setEditorOpen(next);
          if (!next) setEditorFile(null);
        }}
        onComplete={(nextUrl) => setAvatarUrl(nextUrl)}
      />
      <AndroidApkPromptModal />
    </div>
  );
};
