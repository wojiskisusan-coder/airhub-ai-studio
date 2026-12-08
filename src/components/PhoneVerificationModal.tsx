import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  LogOut,
  Phone,
  ShieldAlert,
  X,
} from 'lucide-react';
import { auth, BLUEPRINT_LIMITS, formatAppError } from '../lib/firebase';
import { requestPhoneVerification } from '../lib/realtimeClient';
import { SUPER_ADMIN_EMAIL } from '../types/chat';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';

interface PhoneVerificationModalProps {
  open: boolean;
  mode?: 'modal' | 'suspended-gate';
  userEmail?: string;
  currentPhoneNumber?: string;
  phoneVerificationRequested?: boolean;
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

export const PhoneVerificationModal: React.FC<PhoneVerificationModalProps> = ({
  open,
  mode = 'modal',
  userEmail,
  currentPhoneNumber,
  phoneVerificationRequested,
  onClose,
  onSignOut,
}) => {
  const [phoneInput, setPhoneInput] = useState(currentPhoneNumber || '+');
  const [submitted, setSubmitted] = useState(Boolean(phoneVerificationRequested));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setPhoneInput(currentPhoneNumber || '+');
    setSubmitted(Boolean(phoneVerificationRequested));
    setError(null);
  }, [open, currentPhoneNumber, phoneVerificationRequested]);

  if (!open) return null;

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const normalized = normalizePhoneInput(phoneInput);
    if (!BLUEPRINT_LIMITS.PHONE_PATTERN.test(normalized)) {
      setError('Please include country code in E.164 format, e.g. +14155552671 or +8801712345678.');
      return;
    }

    const user = auth.currentUser;
    if (!user) {
      setError('You must be signed in.');
      return;
    }

    setBusy(true);
    try {
      await requestPhoneVerification(user.uid, normalized);
      setSubmitted(true);
    } catch (err) {
      setError(formatAppError(err, 'Unable to submit phone number'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm grid place-items-center p-4">
      <div className="w-full max-w-md rounded-3xl bg-card border border-border shadow-2xl p-6 relative overflow-hidden flex flex-col gap-5">
        {mode === 'modal' && onClose && (
          <button
            type="button"
            onClick={onClose}
            className="absolute top-5 right-5 w-8 h-8 rounded-full bg-secondary hover:bg-secondary/80 grid place-items-center text-muted-foreground"
          >
            <X className="w-4 h-4" />
          </button>
        )}

        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-primary/15 border border-primary/30 grid place-items-center text-primary shrink-0">
            <Phone className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-foreground">
              {mode === 'suspended-gate' ? 'Account Verification Required' : 'Mobile Number Verification'}
            </h2>
            <p className="text-xs text-muted-foreground">
              {userEmail ? `Signed in as ${userEmail}` : 'Admin-approved phone verification'}
            </p>
          </div>
        </div>

        {mode === 'suspended-gate' && (
          <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-3 text-amber-700 dark:text-amber-300 text-xs">
            <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Account grace period expired</p>
              <p className="mt-0.5 leading-relaxed opacity-90">
                Submit your mobile number below for Super Admin review and approval to restore full account access.
              </p>
            </div>
          </div>
        )}

        {submitted ? (
          <div className="py-6 flex flex-col items-center text-center gap-3">
            <div className="w-14 h-14 rounded-full bg-emerald-500/15 border border-emerald-500/30 grid place-items-center text-emerald-500">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <h3 className="text-base font-bold text-foreground">Phone Number Submitted</h3>
            <p className="text-xs text-muted-foreground max-w-xs leading-relaxed">
              Your mobile number has been submitted for Super Admin approval. Once approved by the administrator ({SUPER_ADMIN_EMAIL}), your account will be verified automatically.
            </p>
            <div className="flex items-center gap-2 mt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setSubmitted(false)}
                className="rounded-full text-xs"
              >
                Change Number
              </Button>
              {mode === 'modal' && onClose && (
                <Button
                  type="button"
                  onClick={onClose}
                  className="rounded-full bg-primary text-primary-foreground px-6 text-xs"
                >
                  Done
                </Button>
              )}
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmitRequest} className="space-y-4">
            <div className="space-y-2">
              <Label className="text-xs font-semibold">Mobile Phone Number (International E.164)</Label>
              <Input
                type="text"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="+14155552671"
                className="h-11 rounded-xl text-sm"
              />
              <p className="text-[11px] text-muted-foreground">
                Example: +14155552671 or +8801712345678. The Super Admin will review and approve your submission.
              </p>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/30 text-destructive text-xs">
                {error}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              {onSignOut && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={onSignOut}
                  className="rounded-full text-xs h-10 px-4"
                >
                  <LogOut className="w-3.5 h-3.5 mr-1.5" /> Sign Out
                </Button>
              )}
              <Button
                type="submit"
                disabled={busy}
                className="rounded-full bg-primary hover:bg-primary/90 text-primary-foreground h-10 px-6 text-xs font-semibold"
              >
                Submit for Admin Approval <ArrowRight className="w-3.5 h-3.5 ml-1.5" />
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
