import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Camera,
  CheckCircle2,
  Mic,
  ShieldCheck,
  Video,
  X,
} from 'lucide-react';
import {
  checkMediaPermissionStatus,
  enumerateMediaDevices,
  requestDeviceMedia,
} from '../lib/callTransport';
import {
  getNotificationPermissionState,
  requestPushNotificationPermission,
} from '../lib/notificationEngine';
import { auth } from '../lib/firebase';
import { syncPushSubscription } from '../lib/fcmClient';
import { unlockAudioEngine } from '../lib/ringtoneEngine';
import { MediaDeviceChoices } from '../types/chat';
import { Button } from './ui/button';

interface MediaPermissionModalProps {
  mode: 'audio' | 'video';
  startupSetup?: boolean;
  initialVideoId?: string;
  initialAudioId?: string;
  actionLabel?: string;
  onConfirm: (selection: {
    audioDeviceId: string;
    videoDeviceId: string;
    grantedMode: 'audio' | 'video';
  }) => void;
  onCancel: () => void;
}

export const MediaPermissionModal: React.FC<MediaPermissionModalProps> = ({
  mode,
  startupSetup = false,
  initialVideoId = '',
  initialAudioId = '',
  actionLabel = 'Continue',
  onConfirm,
  onCancel,
}) => {
  const [devices, setDevices] = useState<MediaDeviceChoices>({
    cameras: [],
    microphones: [],
    selectedVideoId: initialVideoId,
    selectedAudioId: initialAudioId,
  });
  const [requesting, setRequesting] = useState(false);
  const [granted, setGranted] = useState(false);
  const [audioOnlyFallback, setAudioOnlyFallback] = useState(mode === 'audio');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [micLevel, setMicLevel] = useState(0);
  const [permSnapshot, setPermSnapshot] = useState<{
    camera: PermissionState | 'unknown';
    microphone: PermissionState | 'unknown';
    notifications: NotificationPermission | 'unsupported';
  }>({
    camera: 'unknown',
    microphone: 'unknown',
    notifications: getNotificationPermissionState(),
  });

  const previewStreamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const stopPreview = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (previewStreamRef.current) {
      previewStreamRef.current.getTracks().forEach((t) => t.stop());
      previewStreamRef.current = null;
    }
  };

  useEffect(() => {
    void enumerateMediaDevices().then((list) => {
      setDevices((prev) => ({
        ...list,
        selectedVideoId: prev.selectedVideoId || list.selectedVideoId,
        selectedAudioId: prev.selectedAudioId || list.selectedAudioId,
      }));
    });
    void checkMediaPermissionStatus().then((st) => {
      setPermSnapshot({
        camera: st.camera,
        microphone: st.microphone,
        notifications: getNotificationPermissionState(),
      });
    });
    return () => {
      stopPreview();
    };
  }, []);

  useEffect(() => {
    if (!granted || audioOnlyFallback) return;
    const stream = previewStreamRef.current;
    const el = videoRef.current;
    if (el && stream && stream.getVideoTracks().length > 0) {
      if (el.srcObject !== stream) {
        el.srcObject = stream;
      }
      void el.play().catch(() => {});
    }
  }, [granted, audioOnlyFallback, requesting]);

  const handleRequestAccess = async (
    targetMode: 'audio' | 'video',
    videoId?: string,
    audioId?: string
  ) => {
    unlockAudioEngine();
    setRequesting(true);
    setErrorMsg(null);
    stopPreview();

    if (startupSetup && getNotificationPermissionState() === 'default') {
      const notifRes = await requestPushNotificationPermission().catch(
        () => 'default' as NotificationPermission
      );
      if (notifRes === 'granted' && auth.currentUser) {
        void syncPushSubscription({ user: auth.currentUser, forceRefresh: true });
      }
    } else if (getNotificationPermissionState() === 'granted' && auth.currentUser) {
      void syncPushSubscription({ user: auth.currentUser });
    }

    const result = await requestDeviceMedia({
      mode: targetMode,
      videoDeviceId: videoId ?? (devices.selectedVideoId || undefined),
      audioDeviceId: audioId ?? (devices.selectedAudioId || undefined),
    });

    previewStreamRef.current = result.stream;
    setAudioOnlyFallback(result.audioOnlyFallback || targetMode === 'audio');

    const [refreshed, st] = await Promise.all([
      enumerateMediaDevices(),
      checkMediaPermissionStatus(),
    ]);
    setPermSnapshot({
      camera:
        result.stream.getVideoTracks().length > 0 ? 'granted' : st.camera,
      microphone:
        result.stream.getAudioTracks().length > 0 ? 'granted' : st.microphone,
      notifications: getNotificationPermissionState(),
    });
    setDevices((prev) => ({
      cameras: refreshed.cameras,
      microphones: refreshed.microphones,
      selectedVideoId: videoId ?? prev.selectedVideoId ?? refreshed.selectedVideoId,
      selectedAudioId: audioId ?? prev.selectedAudioId ?? refreshed.selectedAudioId,
    }));

    if (result.stream.getTracks().length > 0) {
      setGranted(true);
      if (result.permissionError) {
        setErrorMsg(result.permissionError);
      }

      if (videoRef.current && result.stream.getVideoTracks().length > 0) {
        videoRef.current.srcObject = result.stream;
        void videoRef.current.play().catch(() => {});
      }

      const audioTrack = result.stream.getAudioTracks()[0];
      if (audioTrack) {
        try {
          const AudioCtx =
            window.AudioContext ||
            (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
          if (!AudioCtx) throw new Error('AudioContext unavailable');
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const src = ctx.createMediaStreamSource(new MediaStream([audioTrack]));
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          src.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);
          const tick = () => {
            analyser.getByteFrequencyData(data);
            const avg = data.reduce((a, b) => a + b, 0) / Math.max(1, data.length);
            setMicLevel(Math.min(100, Math.round((avg / 128) * 100)));
            rafRef.current = requestAnimationFrame(tick);
          };
          tick();
        } catch {
          // ignore meter error
        }
      }
    } else {
      setGranted(false);
      setErrorMsg(result.permissionError || 'Permission denied');
    }

    setRequesting(false);
  };

  const handleConfirm = () => {
    stopPreview();
    onConfirm({
      audioDeviceId: devices.selectedAudioId,
      videoDeviceId: devices.selectedVideoId,
      grantedMode: audioOnlyFallback ? 'audio' : mode,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="media-perm-title"
    >
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-xs">
              {mode === 'video' ? <Camera className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </div>
            <div>
              <h2 id="media-perm-title" className="text-sm font-bold">
                {startupSetup
                  ? 'Enable Voice, Video & Wake Alerts'
                  : mode === 'video'
                  ? 'Camera & Microphone Access'
                  : 'Microphone Access'}
              </h2>
              <p className="text-xs text-muted-foreground">
                {startupSetup
                  ? 'Authorize voice, video, and call wake notifications so incoming calls work right away'
                  : 'Allow access so your audio and video can be shared in this call'}
              </p>
            </div>
          </div>

          <Button
            type="button"
            size="icon"
            variant="ghost"
            onClick={() => {
              stopPreview();
              onCancel();
            }}
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="p-6 space-y-4">
          {startupSetup && (
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl border border-border bg-secondary/40 px-3 py-2 text-xs">
                <div className="flex items-center gap-1.5 font-semibold">
                  <Mic className="h-3.5 w-3.5 text-primary" />
                  <span>Voice</span>
                </div>
                <span
                  className={`mt-1 block text-[10px] font-semibold ${
                    permSnapshot.microphone === 'granted' ? 'text-emerald-500' : 'text-amber-500'
                  }`}
                >
                  {permSnapshot.microphone === 'granted' ? 'Ready' : 'Needs access'}
                </span>
              </div>
              <div className="rounded-xl border border-border bg-secondary/40 px-3 py-2 text-xs">
                <div className="flex items-center gap-1.5 font-semibold">
                  <Video className="h-3.5 w-3.5 text-primary" />
                  <span>Video</span>
                </div>
                <span
                  className={`mt-1 block text-[10px] font-semibold ${
                    permSnapshot.camera === 'granted' ? 'text-emerald-500' : 'text-amber-500'
                  }`}
                >
                  {permSnapshot.camera === 'granted' ? 'Ready' : 'Needs access'}
                </span>
              </div>
              <div className="rounded-xl border border-border bg-secondary/40 px-3 py-2 text-xs">
                <div className="flex items-center gap-1.5 font-semibold">
                  <Bell className="h-3.5 w-3.5 text-primary" />
                  <span>Wake Alerts</span>
                </div>
                <span
                  className={`mt-1 block text-[10px] font-semibold ${
                    permSnapshot.notifications === 'granted' ? 'text-emerald-500' : 'text-amber-500'
                  }`}
                >
                  {permSnapshot.notifications === 'granted' ? 'Ready' : 'Enable'}
                </span>
              </div>
            </div>
          )}

          <div className="relative flex h-44 w-full items-center justify-center overflow-hidden rounded-xl border border-border bg-black/60">
            {granted && !audioOnlyFallback ? (
              <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex flex-col items-center justify-center px-6 text-center text-muted-foreground">
                {granted ? (
                  <>
                    <CheckCircle2 className="h-8 w-8 text-success" />
                    <p className="mt-2 text-xs font-medium text-foreground">
                      Microphone access granted
                    </p>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-8 w-8 text-primary" />
                    <p className="mt-2 text-xs font-medium text-foreground">
                      {startupSetup
                        ? 'Allow camera, microphone, and call alerts once so AirHub is always call-ready'
                        : mode === 'video'
                        ? 'AirHub needs permission to use your camera and microphone'
                        : 'AirHub needs permission to use your microphone'}
                    </p>
                  </>
                )}
              </div>
            )}
          </div>

          {granted && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                <span>Microphone Input Level</span>
                <span className="font-mono tabular-nums">{micLevel}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                <div
                  className="h-full rounded-full bg-success transition-[width] duration-75"
                  style={{ width: `${Math.max(4, micLevel)}%` }}
                />
              </div>
            </div>
          )}

          {granted && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                  Microphone
                </label>
                <select
                  value={devices.selectedAudioId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setDevices((prev) => ({ ...prev, selectedAudioId: id }));
                    void handleRequestAccess(audioOnlyFallback ? 'audio' : mode, undefined, id);
                  }}
                  className="w-full rounded-md border border-border bg-background px-2.5 py-2 text-xs"
                >
                  {devices.microphones.map((m, idx) => (
                    <option key={m.deviceId || idx} value={m.deviceId}>
                      {m.label || `Microphone ${idx + 1}`}
                    </option>
                  ))}
                </select>
              </div>

              {mode === 'video' && (
                <div>
                  <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                    Camera
                  </label>
                  <select
                    value={devices.selectedVideoId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setDevices((prev) => ({ ...prev, selectedVideoId: id }));
                      void handleRequestAccess('video', id, undefined);
                    }}
                    className="w-full rounded-md border border-border bg-background px-2.5 py-2 text-xs"
                  >
                    {devices.cameras.map((c, idx) => (
                      <option key={c.deviceId || idx} value={c.deviceId}>
                        {c.label || `Camera ${idx + 1}`}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          {errorMsg && (
            <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-border pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                stopPreview();
                onCancel();
              }}
            >
              {startupSetup ? 'Later' : 'Cancel'}
            </Button>

            {!granted ? (
              <>
                {mode === 'video' && !startupSetup && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={requesting}
                    onClick={() => void handleRequestAccess('audio')}
                  >
                    <Mic className="h-3.5 w-3.5" />
                    <span>Microphone Only</span>
                  </Button>
                )}
                <Button
                  type="button"
                  disabled={requesting}
                  onClick={() => void handleRequestAccess(mode)}
                  className="bg-primary text-primary-foreground hover:bg-primary/90"
                >
                  {mode === 'video' ? <Video className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                  <span>
                    {requesting
                      ? 'Requesting…'
                      : startupSetup
                      ? 'Enable All Voice, Video & Alerts'
                      : mode === 'video'
                      ? 'Allow Camera & Mic'
                      : 'Allow Microphone'}
                  </span>
                </Button>
              </>
            ) : (
              <Button
                type="button"
                onClick={handleConfirm}
                className="bg-primary text-primary-foreground hover:bg-primary/90"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>{actionLabel}</span>
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
