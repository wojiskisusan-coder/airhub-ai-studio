import React, { useEffect, useState } from 'react';
import {
  BatteryCharging,
  BellRing,
  CheckCircle2,
  Database,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Wifi,
} from 'lucide-react';
import { toast } from 'sonner';
import { User } from 'firebase/auth';
import {
  getNotificationPermissionState,
  requestPushNotificationPermission,
} from '../lib/notificationEngine';
import { syncPushSubscription } from '../lib/fcmClient';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from './ui/dialog';

interface BackgroundPermissionModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  firebaseUser: User | null;
}

export const BackgroundPermissionModal: React.FC<BackgroundPermissionModalProps> = ({
  open,
  onOpenChange,
  firebaseUser,
}) => {
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    getNotificationPermissionState()
  );
  const [storagePersisted, setStoragePersisted] = useState<boolean | null>(null);
  const [swActive, setSwActive] = useState(false);
  const [isAndroid, setIsAndroid] = useState(false);
  const [isStandalonePwa, setIsStandalonePwa] = useState(false);
  const [requesting, setRequesting] = useState(false);

  const refreshDiagnostics = async () => {
    setNotifPerm(getNotificationPermissionState());
    if (typeof navigator !== 'undefined') {
      setIsAndroid(/Android/i.test(navigator.userAgent));
      setIsStandalonePwa(
        window.matchMedia?.('(display-mode: standalone)').matches ||
          Boolean((navigator as { standalone?: boolean }).standalone)
      );
      if ('serviceWorker' in navigator) {
        try {
          const reg = await navigator.serviceWorker.getRegistration();
          setSwActive(Boolean(reg?.active));
        } catch {
          setSwActive(false);
        }
      }
      if (navigator.storage?.persisted) {
        try {
          setStoragePersisted(await navigator.storage.persisted());
        } catch {
          setStoragePersisted(null);
        }
      }
    }
  };

  useEffect(() => {
    if (open) {
      void refreshDiagnostics();
    }
  }, [open]);

  const handleEnableBackgroundReady = async () => {
    setRequesting(true);
    try {
      const perm = await requestPushNotificationPermission();
      setNotifPerm(perm);

      if (perm === 'granted' && firebaseUser) {
        await syncPushSubscription({ user: firebaseUser, forceRefresh: true });
      }

      if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
        const persisted = await navigator.storage.persist().catch(() => false);
        setStoragePersisted(persisted);
      }

      await refreshDiagnostics();

      if (perm === 'granted') {
        toast.success('Background push & persistent storage enabled for AirHub');
      } else if (perm === 'denied') {
        toast.error('Notifications are blocked in browser site settings.');
      }
    } finally {
      setRequesting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md rounded-3xl bg-card border-border">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-bold">
            <BatteryCharging className="w-5 h-5 text-primary" />
            <span>Run in Background &amp; Wake Calls</span>
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3.5 text-xs">
          <p className="text-muted-foreground leading-relaxed">
            To keep receiving encrypted messages and incoming call ringtones when AirHub is
            minimized or your screen is locked, enable these background permissions on your device.
          </p>

          <div className="rounded-2xl border border-border bg-secondary/50 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BellRing className="w-4 h-4 text-primary shrink-0" />
                <span className="font-semibold text-foreground">High-Priority Push Alerts</span>
              </div>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                  notifPerm === 'granted'
                    ? 'bg-emerald-500/15 text-emerald-500'
                    : notifPerm === 'denied'
                    ? 'bg-destructive/15 text-destructive'
                    : 'bg-amber-500/15 text-amber-500'
                }`}
              >
                {notifPerm === 'granted' ? 'Allowed' : notifPerm === 'denied' ? 'Blocked' : 'Off'}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-primary shrink-0" />
                <span className="font-semibold text-foreground">Persistent Offline Storage</span>
              </div>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                  storagePersisted
                    ? 'bg-emerald-500/15 text-emerald-500'
                    : 'bg-secondary text-muted-foreground'
                }`}
              >
                {storagePersisted ? 'Protected' : storagePersisted === false ? 'Best-Effort' : 'Checking'}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Wifi className="w-4 h-4 text-primary shrink-0" />
                <span className="font-semibold text-foreground">Background Service Worker</span>
              </div>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                  swActive
                    ? 'bg-emerald-500/15 text-emerald-500'
                    : 'bg-amber-500/15 text-amber-500'
                }`}
              >
                {swActive ? 'Active' : 'Standby'}
              </span>
            </div>
          </div>

          <Button
            type="button"
            disabled={requesting}
            onClick={() => void handleEnableBackgroundReady()}
            className="w-full h-11 rounded-full bg-primary hover:bg-primary/90 text-primary-foreground font-semibold"
          >
            <ShieldCheck className="w-4 h-4 mr-1.5" />
            {requesting
              ? 'Requesting Background Permissions…'
              : notifPerm === 'granted' && storagePersisted
              ? 'Re-verify Background Push & Storage'
              : 'Allow Background Alerts & Storage'}
          </Button>

          {/* Honest Android / iOS OS guidance for closing from Recent Tabs */}
          <div className="rounded-2xl border border-primary/25 bg-primary/5 p-3.5 space-y-2">
            <div className="flex items-center gap-1.5 font-semibold text-foreground">
              <Smartphone className="w-4 h-4 text-primary shrink-0" />
              <span>
                {isAndroid
                  ? 'Android: Keep Ringing After Closing Recent Tabs'
                  : 'Install as App for Best Background Reliability'}
              </span>
            </div>
            <ol className="list-decimal pl-4 space-y-1 text-muted-foreground leading-relaxed">
              {!isStandalonePwa && (
                <li>
                  Install AirHub to your Home Screen (<strong>Browser menu → Install app</strong>)
                  so Android registers a dedicated system notification channel.
                </li>
              )}
              <li>
                Open Android <strong>Settings → Apps → AirHub</strong> (or Chrome) →{' '}
                <strong>Battery → Unrestricted</strong> and turn on{' '}
                <strong>Allow background usage</strong>.
              </li>
              <li>
                Note: Android browsers cannot override OS task-killers alone; if a phone force-stops
                Chrome when swiped from Recents, FCM push notifications still wake the notification
                shade, and tapping <strong>Answer</strong> opens the call immediately.
              </li>
            </ol>
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
              <Sparkles className="w-3.5 h-3.5 text-primary" />
              FCM high-priority push ready
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="rounded-full"
              onClick={() => onOpenChange(false)}
            >
              <CheckCircle2 className="w-3.5 h-3.5 mr-1 text-primary" />
              Done
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
