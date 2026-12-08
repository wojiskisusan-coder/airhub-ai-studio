import React, { useEffect, useId, useRef, useState } from 'react';
import {
  ConfirmationResult,
  PhoneAuthProvider,
  RecaptchaVerifier,
  linkWithPhoneNumber,
  updatePhoneNumber,
} from 'firebase/auth';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  KeyRound,
  LogOut,
  Phone,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { auth, BLUEPRINT_LIMITS } from '../lib/firebase';

interface PhoneVerificationModalProps {
  open: boolean;
  mode?: 'modal' | 'suspended-gate';
  userEmail?: string;
  currentPhoneNumber?: string;
  deadlineAtMs?: number;
  emailSent?: boolean;
  onVerified: (verifiedE164Phone: string) => Promise<void>;
  onClose?: () => void;
  onSignOut?: () => void;
}

function normalizePhoneInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';
  return hasPlus ? `+${digits}` : `+${digits}`;
}

function mapPhoneAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  const message = err instanceof Error ? err.message : String(err || '');

  if (code === 'auth/operation-not-allowed') {
    return 'Phone sign-in / SMS OTP is not yet enabled in Firebase Console (Authentication → Sign-in method → Phone).';
  }
  if (code === 'auth/invalid-phone-number') {
    return 'Enter a valid international phone number including country code (e.g. +14155552671 or +8801712345678).';
  }
  if (code === 'auth/missing-phone-number') {
    return 'Please enter your phone number first.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many OTP requests right now. Please wait a few minutes before retrying.';
  }
  if (code === 'auth/credential-already-in-use' || code === 'auth/account-exists-with-different-credential') {
    return 'This phone number is already linked to a different AirHub account.';
  }
  if (code === 'auth/invalid-verification-code') {
    return 'The 6-digit verification code is incorrect. Please check your SMS and try again.';
  }
  if (code === 'auth/code-expired') {
    return 'This verification code has expired. Tap Resend code to request a new SMS.';
  }
  if (code === 'auth/captcha-check-failed') {
    return 'Security check failed. Ensure this domain is listed under Firebase Authorized Domains and retry.';
  }
  if (code === 'auth/requires-recent-login') {
    return 'Please sign out and sign back in once to verify a new phone number.';
  }
  return message || 'Unable to verify phone number right now.';
}

export const PhoneVerificationModal: React.FC<PhoneVerificationModalProps> = ({
  open,
  mode = 'modal',
  userEmail,
  currentPhoneNumber,
  deadlineAtMs,
  emailSent,
  onVerified,
  onClose,
  onSignOut,
}) => {
  const containerId = useId().replace(/:/g, '_');
  const recaptchaElementId = `airhub-phone-recaptcha-${containerId}`;

  const [phoneInput, setPhoneInput] = useState(currentPhoneNumber || '+');
  const [otpCode, setOtpCode] = useState('');
  const [step, setStep] = useState<'enter-phone' | 'enter-otp' | 'done'>('enter-phone');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resendCooldownSec, setResendCooldownSec] = useState(0);

  const confirmationRef = useRef<ConfirmationResult | null>(null);
  const verificationIdRef = useRef<string | null>(null);
  const pendingPhoneRef = useRef<string>('');
  const recaptchaRef = useRef<RecaptchaVerifier | null>(null);

  useEffect(() => {
    if (currentPhoneNumber && phoneInput === '+') {
      setPhoneInput(currentPhoneNumber);
    }
  }, [currentPhoneNumber, phoneInput]);

  useEffect(() => {
    if (resendCooldownSec <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldownSec((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldownSec]);

  const cleanupRecaptcha = () => {
    if (recaptchaRef.current) {
      try {
        recaptchaRef.current.clear();
      } catch {
        // ignore clear error
      }
      recaptchaRef.current = null;
    }
  };

  useEffect(() => {
    if (!open) {
      cleanupRecaptcha();
      confirmationRef.current = null;
      verificationIdRef.current = null;
      setOtpCode('');
      setError(null);
      setStep('enter-phone');
      return;
    }
    return () => {
      cleanupRecaptcha();
    };
  }, [open]);

  if (!open) return null;

  const ensureRecaptcha = (): RecaptchaVerifier => {
    cleanupRecaptcha();
    const verifier = new RecaptchaVerifier(auth, recaptchaElementId, {
      size: 'invisible',
      callback: () => {
        // reCAPTCHA solved automatically
      },
      'expired-callback': () => {
        setError('Verification challenge expired. Please try sending the code again.');
      },
    });
    recaptchaRef.current = verifier;
    return verifier;
  };

  const handleSendOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError(null);

    const normalized = normalizePhoneInput(phoneInput);
    if (!BLUEPRINT_LIMITS.PHONE_PATTERN.test(normalized)) {
      setError('Include country code in E.164 format, e.g. +14155552671 or +8801712345678.');
      return;
    }

    const user = auth.currentUser;
    if (!user) {
      setError('You must be signed in before verifying a phone number.');
      return;
    }

    setBusy(true);
    try {
      const verifier = ensureRecaptcha();
      await verifier.render();
      const hasPhoneProvider = user.providerData.some((p) => p.providerId === 'phone');

      confirmationRef.current = null;
      verificationIdRef.current = null;

      if (!hasPhoneProvider) {
        try {
          const confirmation = await linkWithPhoneNumber(user, normalized, verifier);
          confirmationRef.current = confirmation;
        } catch (linkErr) {
          const linkCode = (linkErr as { code?: string })?.code;
          if (linkCode === 'auth/provider-already-linked') {
            const phoneProvider = new PhoneAuthProvider(auth);
            verificationIdRef.current = await phoneProvider.verifyPhoneNumber(normalized, verifier);
          } else {
            throw linkErr;
          }
        }
      } else {
        const phoneProvider = new PhoneAuthProvider(auth);
        verificationIdRef.current = await phoneProvider.verifyPhoneNumber(normalized, verifier);
      }

      pendingPhoneRef.current = normalized;
      setPhoneInput(normalized);
      setStep('enter-otp');
      setResendCooldownSec(45);
    } catch (err) {
      cleanupRecaptcha();
      setError(mapPhoneAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanedOtp = otpCode.trim().replace(/\s+/g, '');
    if (cleanedOtp.length < 6) {
      setError('Enter the 6-digit SMS verification code.');
      return;
    }

    const user = auth.currentUser;
    if (!user) {
      setError('Session expired. Please sign in again.');
      return;
    }

    setBusy(true);
    try {
      if (confirmationRef.current) {
        await confirmationRef.current.confirm(cleanedOtp);
      } else if (verificationIdRef.current) {
        const cred = PhoneAuthProvider.credential(verificationIdRef.current, cleanedOtp);
        await updatePhoneNumber(user, cred);
      } else {
        throw new Error('OTP session expired. Request a new code.');
      }

      const verifiedPhone = user.phoneNumber || pendingPhoneRef.current;
      await onVerified(verifiedPhone);
      setStep('done');
      cleanupRecaptcha();
      if (mode === 'modal' && onClose) {
        onClose();
      }
    } catch (err) {
      setError(mapPhoneAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const isSuspendedGate = mode === 'suspended-gate';
  const remainingHours = deadlineAtMs ? Math.max(0, Math.ceil((deadlineAtMs - Date.now()) / (60 * 60 * 1000))) : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="phone-verify-heading"
    >
      <div className="w-full max-w-md rounded-2xl border border-border bg-card shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        {/* Top bar */}
        <div className="px-6 pt-6 pb-4 border-b border-border/70 flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div
              className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                isSuspendedGate
                  ? 'bg-destructive/12 text-destructive border border-destructive/25'
                  : 'bg-primary/12 text-primary border border-primary/25'
              }`}
            >
              {isSuspendedGate ? <ShieldAlert className="w-5 h-5" /> : <Phone className="w-5 h-5" />}
            </div>
            <div>
              <h2 id="phone-verify-heading" className="text-lg font-bold tracking-tight text-foreground">
                {isSuspendedGate ? 'Account Suspended' : 'Verify Your Phone Number'}
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
                {isSuspendedGate
                  ? 'Phone verification is mandatory within 3 days to prevent spam and bots.'
                  : 'Required for all standard accounts within 3 days. Your number stays hidden unless you permit a contact.'}
              </p>
            </div>
          </div>
          {!isSuspendedGate && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors shrink-0"
              aria-label="Close phone verification"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="p-6 space-y-4">
          {isSuspendedGate ? (
            <div className="rounded-xl border border-destructive/25 bg-destructive/8 p-3.5 text-xs text-foreground space-y-1.5">
              <div className="flex items-center gap-2 font-semibold text-destructive">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>3-Day Phone Verification Deadline Expired</span>
              </div>
              <p className="text-muted-foreground leading-relaxed">
                Messaging and calling are paused until you verify a phone number via Firebase SMS OTP.
                {userEmail
                  ? emailSent
                    ? ` A suspension notice has been sent to ${userEmail}.`
                    : ` Account email: ${userEmail}.`
                  : ''}
              </p>
            </div>
          ) : remainingHours !== null && remainingHours > 0 ? (
            <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Verify within <strong>{remainingHours >= 24 ? `${Math.ceil(remainingHours / 24)} day(s)` : `${remainingHours} hour(s)`}</strong> to keep your account active. Unverified accounts are automatically suspended after 3 days.
              </span>
            </div>
          ) : null}

          {step === 'enter-phone' && (
            <form onSubmit={handleSendOtp} className="space-y-4">
              <div>
                <label htmlFor="airhub-phone-input" className="block text-xs font-semibold text-foreground mb-1.5">
                  Mobile Phone Number (E.164 format)
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="airhub-phone-input"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    placeholder="+14155552671"
                    className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-muted/50 border border-border text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/35 focus:border-primary"
                    required
                  />
                </div>
                <p className="text-[11px] text-muted-foreground mt-1.5">
                  Include country code (for example <span className="font-mono">+1…</span> or <span className="font-mono">+880…</span>).
                </p>
              </div>

              <div className="rounded-xl bg-muted/40 border border-border/60 p-3 text-[11px] text-muted-foreground flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                <span>
                  Privacy protected: Other users can never see your phone number unless you explicitly grant permission per contact.
                </span>
              </div>

              {error && (
                <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full h-11 rounded-xl bg-primary text-primary-foreground text-sm font-semibold hover:opacity-95 disabled:opacity-60 flex items-center justify-center gap-2 transition-opacity"
              >
                {busy ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    Sending OTP...
                  </>
                ) : (
                  <>
                    Send Verification Code
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          )}

          {step === 'enter-otp' && (
            <form onSubmit={handleConfirmOtp} className="space-y-4">
              <div className="rounded-xl bg-muted/40 border border-border/60 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                <span className="text-muted-foreground">
                  Code sent to <strong className="text-foreground font-mono">{pendingPhoneRef.current}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setStep('enter-phone');
                    setOtpCode('');
                    setError(null);
                  }}
                  className="text-primary font-semibold hover:underline shrink-0"
                >
                  Change
                </button>
              </div>

              <div>
                <label htmlFor="airhub-otp-input" className="block text-xs font-semibold text-foreground mb-1.5">
                  6-Digit Verification Code
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="airhub-otp-input"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={8}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/[^\d]/g, ''))}
                    placeholder="123456"
                    className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-muted/50 border border-border text-base font-mono tracking-[0.25em] text-foreground focus:outline-none focus:ring-2 focus:ring-primary/35 focus:border-primary"
                    required
                  />
                </div>
              </div>

              {error && (
                <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive">
                  {error}
                </div>
              )}

              <div className="flex items-center justify-between text-xs">
                <button
                  type="button"
                  disabled={busy || resendCooldownSec > 0}
                  onClick={() => void handleSendOtp()}
                  className="text-primary font-semibold hover:underline disabled:opacity-50 disabled:no-underline"
                >
                  {resendCooldownSec > 0 ? `Resend in ${resendCooldownSec}s` : 'Resend SMS code'}
                </button>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full h-11 rounded-xl bg-primary text-primary-foreground text-sm font-semibold hover:opacity-95 disabled:opacity-60 flex items-center justify-center gap-2 transition-opacity"
              >
                {busy ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    Verifying OTP...
                  </>
                ) : (
                  <>
                    Verify & Activate Account
                    <CheckCircle2 className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          )}

          {step === 'done' && (
            <div className="py-4 text-center space-y-3">
              <div className="w-12 h-12 rounded-full bg-emerald-500/15 text-emerald-500 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <p className="text-sm font-semibold text-foreground">Phone Number Verified</p>
              <p className="text-xs text-muted-foreground">Your AirHub account is active and protected.</p>
            </div>
          )}

          {isSuspendedGate && onSignOut && (
            <div className="pt-2 border-t border-border/60 flex justify-end">
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground py-2 px-3 rounded-lg hover:bg-muted transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign out
              </button>
            </div>
          )}

          {/* Hidden reCAPTCHA anchor */}
          <div id={recaptchaElementId} className="hidden" />
        </div>
      </div>
    </div>
  );
};
