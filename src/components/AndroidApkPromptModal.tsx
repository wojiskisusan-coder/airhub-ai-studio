import React, { useEffect, useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from './ui/dialog';

interface AndroidApkPromptModalProps {
  forceOpen?: boolean;
  onClose?: () => void;
}

const DISMISS_KEY_PREFIX = 'airhub_apk_prompt_dismissed_';

function getTodayKey(): string {
  const d = new Date();
  return `${DISMISS_KEY_PREFIX}${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

export function useAndroidApkPrompt() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    try {
      const key = getTodayKey();
      const dismissed = localStorage.getItem(key);
      if (!dismissed) {
        // Show after 1.2s delay on login/settings mount
        const timer = setTimeout(() => setOpen(true), 1200);
        return () => clearTimeout(timer);
      }
    } catch {
      // ignore
    }
  }, []);

  const dismissForToday = () => {
    try {
      localStorage.setItem(getTodayKey(), 'true');
    } catch {
      // ignore
    }
    setOpen(false);
  };

  return { open, setOpen, dismissForToday };
}

export const AndroidApkPromptModal: React.FC<AndroidApkPromptModalProps> = ({
  forceOpen = false,
  onClose,
}) => {
  const { open, setOpen, dismissForToday } = useAndroidApkPrompt();
  const isVisible = forceOpen || open;

  const handleClose = () => {
    dismissForToday();
    onClose?.();
  };

  return (
    <Dialog open={isVisible} onOpenChange={(next) => (!next ? handleClose() : setOpen(true))}>
      <DialogContent className="max-w-md rounded-3xl bg-card border-border shadow-2xl p-6">
        <DialogHeader>
          <div className="flex items-center gap-3.5 mb-1">
            <div className="w-12 h-12 rounded-2xl bg-primary/15 text-primary grid place-items-center shrink-0 shadow-sm">
              <Smartphone className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <DialogTitle className="text-lg font-bold">
                  Get AirHub Lite Companion
                </DialogTitle>
                <span className="rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold px-2 py-0.5">
                  Always-On
                </span>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Package <code className="font-mono">com.relayline.airhub.lite</code>
              </p>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-3.5 text-xs text-muted-foreground my-2">
          <p className="leading-relaxed text-foreground">
            Install our companion Android app for background sync, high-priority push notifications, and Doze-mode call ringing.
          </p>
          <div className="rounded-2xl bg-secondary/60 border border-border p-3 space-y-1.5 font-mono text-[11px]">
            <div className="flex items-center justify-between text-foreground">
              <span>APK File:</span>
              <span className="text-primary font-semibold">airhub-lite-debug.apk</span>
            </div>
            <div className="flex items-center justify-between">
              <span>Firestore Sync:</span>
              <span className="text-emerald-600 dark:text-emerald-400">Connected</span>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-2">
          <Button
            type="button"
            variant="ghost"
            onClick={handleClose}
            className="text-xs text-muted-foreground hover:text-foreground cursor-pointer"
          >
            Don't show again today
          </Button>
          <a
            href="/airhub-lite-debug.apk"
            download="airhub-lite-debug.apk"
            onClick={handleClose}
            className="inline-flex items-center gap-1.5 rounded-full bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold px-5 h-10 transition-colors shadow-md shadow-primary/25 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Download APK Now</span>
          </a>
        </div>
      </DialogContent>
    </Dialog>
  );
};
