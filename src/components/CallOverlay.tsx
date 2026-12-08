import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Cast,
  AlertTriangle,
  Check,
  ChevronDown,
  Eraser,
  FileVideo,
  Lock,
  Maximize2,
  Mic,
  MicOff,
  MonitorUp,
  Pencil,
  Phone,
  PhoneOff,
  Radio,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  SwitchCamera,
  Tv,
  UserPlus,
  Users,
  Video,
  VideoOff,
  Volume2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  CallSessionDoc,
  CallTransportStats,
  MediaDeviceChoices,
  RemotePeerMedia,
  UserPrivateAccount,
  UserPublicProfile,
} from '../types/chat';
import {
  castToExternalDisplay,
  enumerateMediaDevices,
  isScreenShareApiAvailable,
  ResilientCallTransport,
} from '../lib/callTransport';
import {
  inviteParticipantToCallDoc,
  updateCallRelayDoc,
} from '../lib/realtimeClient';
import {
  CALL_BACKGROUNDS,
  CallBackgroundId,
  loadCallBackgroundId,
  saveCallBackgroundId,
} from '../lib/chatThemes';
import {
  acquireWakeLock,
  loadNotificationPrefs,
  NotificationPrefs,
  releaseWakeLock,
} from '../lib/notificationEngine';
import {
  playCallConnectedTone,
  playCallEndedTone,
  startIncomingCallRing,
  startOutgoingRingback,
  stopIncomingCallRing,
  stopOutgoingRingback,
  unlockAudioEngine,
} from '../lib/ringtoneEngine';
import { AirHubLogo } from './AirHubLogo';
import { VerifiedBadge } from './VerifiedBadge';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';

interface CallOverlayProps {
  call: CallSessionDoc;
  currentUser: UserPublicProfile;
  privateSettings: UserPrivateAccount;
  remoteUser: UserPublicProfile;
  allUsers: UserPublicProfile[];
  contacts: UserPublicProfile[];
  initialAudioDeviceId?: string;
  initialVideoDeviceId?: string;
  notificationPrefs?: NotificationPrefs;
  onAccept: (callId: string) => void;
  onHangup: (call: CallSessionDoc) => void;
}

interface RemoteVideoTileProps {
  peer: RemotePeerMedia;
  profile: UserPublicProfile | undefined;
  fallbackName: string;
  compact: boolean;
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const RemoteVideoTile: React.FC<RemoteVideoTileProps> = ({
  peer,
  profile,
  fallbackName,
  compact,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [audioBlocked, setAudioBlocked] = useState(false);

  const [, setTrackTick] = useState(0);
  const videoTracks = peer.stream.getVideoTracks();
  const hasLiveVideo =
    peer.mediaVersion >= 0 &&
    videoTracks.some((t) => t.readyState === 'live') &&
    (!peer.camMuted || peer.screenSharing);

  useEffect(() => {
    const el = videoRef.current;
    const stream = peer.stream;
    if (!stream) return;

    const refresh = () => {
      setTrackTick((n) => n + 1);
      if (el && el.srcObject !== stream) {
        el.srcObject = stream;
      }
      if (el) {
        el.play()
          .then(() => {
            if (!el.muted) setAudioBlocked(false);
          })
          .catch(() => {
            el.muted = true;
            setAudioBlocked(true);
            el.play().catch(() => {});
          });
      }
    };

    refresh();
    stream.addEventListener('addtrack', refresh);
    stream.addEventListener('removetrack', refresh);
    return () => {
      stream.removeEventListener('addtrack', refresh);
      stream.removeEventListener('removetrack', refresh);
    };
  }, [peer.stream, peer.mediaVersion]);

  const displayName = profile?.displayName || fallbackName;

  return (
    <div className="relative w-full h-full min-h-[160px] rounded-[28px] overflow-hidden bg-slate-950/75 border border-white/12 shadow-2xl backdrop-blur-md">
      <video
        ref={videoRef}
        data-remote-cast="true"
        autoPlay
        playsInline
        onLoadedMetadata={() => void videoRef.current?.play().catch(() => {})}
        onLoadedData={() => void videoRef.current?.play().catch(() => {})}
        className={`w-full h-full ${
          peer.screenSharing ? 'object-contain bg-black' : 'object-cover'
        } transition-opacity duration-200 ${
          hasLiveVideo ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      />

      {!hasLiveVideo && (
        <div className="absolute inset-0 grid place-items-center text-white p-4">
          <div className="relative flex flex-col items-center text-center">
            <div className="relative">
              {!compact && peer.connectionState === 'connected' && (
                <span className="pointer-events-none absolute -inset-2.5 rounded-[36px] border border-white/15" />
              )}
              <Avatar
                className={`${
                  compact ? 'w-20 h-20 rounded-2xl' : 'w-32 h-32 sm:w-36 sm:h-36 rounded-[32px]'
                } ring-2 ring-white/20 shadow-2xl`}
              >
                {profile?.avatarUrl && (
                  <AvatarImage src={profile.avatarUrl} alt={displayName} className="object-cover" />
                )}
                <AvatarFallback
                  className={`${
                    compact ? 'text-2xl rounded-2xl' : 'text-5xl rounded-[32px]'
                  } text-white font-bold`}
                  style={{ backgroundColor: profile?.accentColor || '#10B981' }}
                >
                  {displayName.charAt(0).toUpperCase()}
                </AvatarFallback>
              </Avatar>
            </div>
            {compact ? (
              <>
                <p className="mt-2.5 text-sm font-semibold truncate">{displayName}</p>
                <p className="text-[11px] text-white/65 capitalize">
                  {peer.connectionState === 'connected' ? 'Audio connected' : peer.connectionState}
                </p>
              </>
            ) : (
              <div className="mt-5 inline-flex items-center gap-2 rounded-full bg-white/8 border border-white/10 px-3.5 py-1.5 text-xs text-white/80">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                <span>HD Encrypted Voice</span>
              </div>
            )}
          </div>
        </div>
      )}

      {audioBlocked && (
        <button
          type="button"
          onClick={() => {
            const el = videoRef.current;
            if (el) {
              el.muted = false;
              void el.play().catch(() => {});
            }
            setAudioBlocked(false);
          }}
          className="absolute top-3 left-1/2 -translate-x-1/2 z-20 rounded-full bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground shadow-lg cursor-pointer active:scale-95 transition-transform"
        >
          Tap to enable audio
        </button>
      )}

      {(compact || hasLiveVideo) && (
        <div className="absolute bottom-3 left-3 z-10 flex items-center gap-1.5 rounded-xl bg-slate-950/70 border border-white/10 backdrop-blur-md px-3 py-1 text-xs text-white max-w-[85%]">
          <span className="font-medium truncate">{displayName}</span>
          {profile?.verifiedBadge && (
            <VerifiedBadge tier={profile.verifiedBadge} size="xs" />
          )}
          {peer.screenSharing && (
            <span className="text-[10px] text-emerald-300 font-semibold shrink-0">
              · Presenting
            </span>
          )}
          {peer.micMuted && <MicOff className="w-3.5 h-3.5 text-rose-400 shrink-0" />}
        </div>
      )}
    </div>
  );
};

export const CallOverlay: React.FC<CallOverlayProps> = ({
  call,
  currentUser,
  privateSettings,
  remoteUser,
  allUsers,
  contacts,
  initialAudioDeviceId = '',
  initialVideoDeviceId = '',
  notificationPrefs,
  onAccept,
  onHangup,
}) => {
  const isIncomingRinging =
    call.status === 'ringing' &&
    call.callerId !== currentUser.uid &&
    !(call.activeParticipantIds || []).includes(currentUser.uid);

  const isOutgoingRinging =
    call.status === 'ringing' && call.callerId === currentUser.uid;

  const participantIds = useMemo(
    () =>
      Array.from(
        new Set(
          (call.participantIds && call.participantIds.length > 0
            ? call.participantIds
            : [call.callerId, call.calleeId]
          ).filter(Boolean)
        )
      ),
    [call.participantIds, call.callerId, call.calleeId]
  );

  const [minimized, setMinimized] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [castOpen, setCastOpen] = useState(false);
  const [callBg, setCallBg] = useState<CallBackgroundId>(() => loadCallBackgroundId());
  const [castSourceLabel, setCastSourceLabel] = useState<string>('Screen');
  const [whiteboardOpen, setWhiteboardOpen] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [relayOnly, setRelayOnly] = useState<boolean>(call.relayOnly);
  const [micMuted, setMicMuted] = useState(false);
  const [camMuted, setCamMuted] = useState(call.mode === 'audio');
  const [screenSharing, setScreenSharing] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remotePeers, setRemotePeers] = useState<RemotePeerMedia[]>([]);
  const [deviceWarning, setDeviceWarning] = useState<string | null>(null);
  const [invitingUid, setInvitingUid] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [ringAutoplayBlocked, setRingAutoplayBlocked] = useState(false);
  const [ringRetryTick, setRingRetryTick] = useState(0);
  const [devices, setDevices] = useState<MediaDeviceChoices>({
    cameras: [],
    microphones: [],
    selectedVideoId: initialVideoDeviceId,
    selectedAudioId: initialAudioDeviceId,
  });
  const [stats, setStats] = useState<CallTransportStats>({
    state: 'connecting',
    relayed: call.relayOnly ? true : null,
    rttMs: null,
    lossRate: null,
    outgoingKbps: null,
    statusLabel: 'Connecting…',
  });

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const castFileInputRef = useRef<HTMLInputElement | null>(null);
  const whiteboardCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const whiteboardDrawingRef = useRef(false);
  const hiddenAudioRefs = useRef<Map<string, HTMLVideoElement>>(new Map());
  const transportRef = useRef<ResilientCallTransport | null>(null);
  const wasCamBeforeShareRef = useRef<boolean>(call.mode === 'video');
  const wasConnectedRef = useRef(false);
  const devicesRef = useRef(devices);
  devicesRef.current = devices;

  useEffect(() => {
    setRelayOnly(call.relayOnly);
  }, [call.relayOnly]);

  useEffect(() => {
    const lockTag = `call:${call.id}`;
    void acquireWakeLock(lockTag);
    return () => {
      void releaseWakeLock(lockTag);
    };
  }, [call.id]);

  useEffect(() => {
    transportRef.current?.setCallActive(call.status === 'active');
    if (call.status !== 'ringing') {
      stopIncomingCallRing();
    }
    if (call.status !== 'ringing' || !isOutgoingRinging) {
      stopOutgoingRingback();
    }
  }, [call.status, isOutgoingRinging]);

  useEffect(() => {
    transportRef.current?.updateParticipants(participantIds);
  }, [participantIds]);

  useEffect(() => {
    if (call.status !== 'active') {
      setElapsedSec(0);
      return;
    }
    const id = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [call.status, call.id]);

  useEffect(() => {
    if (!isIncomingRinging) {
      stopIncomingCallRing();
      setRingAutoplayBlocked(false);
      return;
    }

    let cancelled = false;
    let cleanupFn: (() => void) | null = null;
    const activePrefs = notificationPrefs || loadNotificationPrefs(currentUser.uid);

    void startIncomingCallRing({
      uid: currentUser.uid,
      preset: activePrefs.ringtonePreset,
      soundEnabled: activePrefs.soundEnabled,
      vibrationEnabled: activePrefs.vibrationEnabled,
      callMode: call.mode,
      onAutoplayBlocked: (blocked) => {
        if (!cancelled) setRingAutoplayBlocked(blocked);
      },
    }).then((stop) => {
      if (cancelled) {
        stop();
      } else {
        cleanupFn = stop;
      }
    });

    return () => {
      cancelled = true;
      cleanupFn?.();
      stopIncomingCallRing();
    };
  }, [
    isIncomingRinging,
    call.id,
    call.mode,
    currentUser.uid,
    ringRetryTick,
    notificationPrefs?.ringtonePreset,
    notificationPrefs?.soundEnabled,
    notificationPrefs?.vibrationEnabled,
  ]);

  useEffect(() => {
    const activePrefs = notificationPrefs || loadNotificationPrefs(currentUser.uid);
    const shouldRingback =
      isOutgoingRinging && remotePeers.every((p) => p.connectionState !== 'connected');
    if (!shouldRingback) {
      stopOutgoingRingback();
      return;
    }
    const stop = startOutgoingRingback(activePrefs.soundEnabled);
    return () => {
      stop();
      stopOutgoingRingback();
    };
  }, [
    isOutgoingRinging,
    remotePeers,
    currentUser.uid,
    notificationPrefs?.soundEnabled,
  ]);

  useEffect(() => {
    const connectedNow =
      call.status === 'active' &&
      remotePeers.some((p) => p.connectionState === 'connected' || p.stream.getTracks().length > 0);
    if (connectedNow && !wasConnectedRef.current) {
      wasConnectedRef.current = true;
      const activePrefs = notificationPrefs || loadNotificationPrefs(currentUser.uid);
      playCallConnectedTone(activePrefs.soundEnabled);
    }
  }, [call.status, remotePeers, currentUser.uid, notificationPrefs?.soundEnabled]);

  useEffect(() => {
    if (isIncomingRinging) return;

    let cancelled = false;
    setRemotePeers([]);
    setLocalStream(null);

    const transport = new ResilientCallTransport({
      onPeersChanged: (peers) => {
        if (!cancelled) setRemotePeers(peers);
      },
      onStats: (next) => {
        if (!cancelled) setStats(next);
      },
    });
    transportRef.current = transport;

    transport
      .start({
        callId: call.id,
        roomToken: call.roomToken,
        myUid: currentUser.uid,
        participantIds,
        displayName: currentUser.displayName,
        mode: call.mode,
        relayOnly,
        autoReconnect: privateSettings.autoReconnect,
        callActive: call.status === 'active',
        audioDeviceId: devicesRef.current.selectedAudioId || undefined,
        videoDeviceId: devicesRef.current.selectedVideoId || undefined,
      })
      .then(async ({ localStream: stream, permissionError }) => {
        if (cancelled) return;
        setDeviceWarning(permissionError);
        setLocalStream(stream);
        const hasVideo = stream.getVideoTracks().some((t) => t.readyState === 'live');
        if (call.mode === 'video' && !hasVideo) {
          setCamMuted(true);
          wasCamBeforeShareRef.current = false;
        }
        const list = await enumerateMediaDevices();
        if (!cancelled) {
          setDevices((prev) => ({
            cameras: list.cameras,
            microphones: list.microphones,
            selectedVideoId: prev.selectedVideoId || list.selectedVideoId,
            selectedAudioId: prev.selectedAudioId || list.selectedAudioId,
          }));
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setDeviceWarning(err instanceof Error ? err.message : 'Unable to start call');
        }
      });

    return () => {
      cancelled = true;
      transportRef.current = null;
      void transport.stop();
    };
  }, [
    isIncomingRinging,
    call.id,
    call.roomToken,
    call.mode,
    relayOnly,
    privateSettings.autoReconnect,
    currentUser.uid,
    currentUser.displayName,
  ]);

  useEffect(() => {
    const el = localVideoRef.current;
    if (!el || !localStream) return;
    if (el.srcObject !== localStream) {
      el.srcObject = localStream;
    }
    el.play().catch(() => {});
  }, [localStream, minimized, isIncomingRinging, camMuted, screenSharing]);

  useEffect(() => {
    if (!minimized) return;
    for (const p of remotePeers) {
      const el = hiddenAudioRefs.current.get(p.uid);
      if (el && el.srcObject !== p.stream) {
        el.srcObject = p.stream;
        el.play().catch(() => {});
      }
    }
  }, [minimized, remotePeers]);

  const handleToggleMic = () => {
    const next = !micMuted;
    setMicMuted(next);
    transportRef.current?.setAudioMuted(next);
  };

  const handleToggleCam = async () => {
    if (!transportRef.current) return;
    if (screenSharing) {
      const restored = await transportRef.current.stopScreenShare(true);
      setLocalStream(restored);
      setScreenSharing(false);
      const hasCam = restored.getVideoTracks().some((t) => t.readyState === 'live');
      setCamMuted(!hasCam);
      wasCamBeforeShareRef.current = hasCam;
      return;
    }

    const nextMuted = !camMuted;
    setCamMuted(nextMuted);
    wasCamBeforeShareRef.current = !nextMuted;

    if (!nextMuted && (!localStream || localStream.getVideoTracks().length === 0)) {
      const upgraded = await transportRef.current.enableCameraVideo(
        devices.selectedVideoId || undefined
      );
      if (upgraded) {
        setLocalStream(upgraded);
        setDeviceWarning(null);
      } else {
        setCamMuted(true);
        wasCamBeforeShareRef.current = false;
        setDeviceWarning('Camera could not be enabled');
      }
      return;
    }

    transportRef.current.setVideoMuted(nextMuted);
  };

  const handleSwitchCameraFacing = async () => {
    if (!transportRef.current || camMuted || screenSharing) return;
    setDeviceWarning(null);
    const res = await transportRef.current.switchCamera();
    setLocalStream(res.stream);
    setFacingMode(res.facingMode);
    if (res.deviceId) {
      setDevices((prev) => ({ ...prev, selectedVideoId: res.deviceId }));
    }
    if (res.switched) {
      toast.success(
        res.facingMode === 'environment' ? 'Rear camera active' : 'Front camera active'
      );
    } else if (res.errorMessage) {
      setDeviceWarning(res.errorMessage);
    }
  };

  const handleToggleRelay = async () => {
    const next = !relayOnly;
    setRelayOnly(next);
    await updateCallRelayDoc(call.id, next).catch(() => {});
  };

  const handleSwitchDevice = async (audioId: string, videoId: string) => {
    const audioChanged = audioId !== devices.selectedAudioId;
    const videoChanged = videoId !== devices.selectedVideoId;
    setDevices((prev) => ({
      ...prev,
      selectedAudioId: audioId,
      selectedVideoId: videoId,
    }));
    if (!transportRef.current) return;

    if (audioChanged) {
      const updated = await transportRef.current.switchAudioDevice(audioId);
      setLocalStream(updated);
    }
    if (videoChanged && !camMuted && !screenSharing) {
      const res = await transportRef.current.switchCamera({ deviceId: videoId });
      setLocalStream(res.stream);
      setFacingMode(res.facingMode);
      if (res.errorMessage) setDeviceWarning(res.errorMessage);
    }
  };

  const handleStopCasting = async () => {
    if (!transportRef.current) return;
    const restored = await transportRef.current.stopScreenShare(wasCamBeforeShareRef.current);
    setLocalStream(restored);
    setScreenSharing(false);
    setWhiteboardOpen(false);
    setCamMuted(!wasCamBeforeShareRef.current);
  };

  const handleStartFullScreenCast = async () => {
    if (!transportRef.current) return;
    if (!isScreenShareApiAvailable()) {
      setCastOpen(true);
      setSettingsOpen(false);
      setInviteOpen(false);
      toast.info('Use Device Media Cast, Live Board, or TV Cast below.');
      return;
    }

    wasCamBeforeShareRef.current = !camMuted;
    try {
      const merged = await transportRef.current.startScreenShare(
        (restored) => {
          setLocalStream(restored);
          setScreenSharing(false);
          setWhiteboardOpen(false);
          setCamMuted(!wasCamBeforeShareRef.current);
        },
        { includeSystemAudio: true }
      );
      if (merged) {
        setLocalStream(merged);
        setScreenSharing(true);
        setCastSourceLabel('Full Screen');
        setCamMuted(false);
        setDeviceWarning(null);
        setCastOpen(false);
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return;
      }
      setCastOpen(true);
      setSettingsOpen(false);
      setInviteOpen(false);
      if (err instanceof Error && err.name === 'NotAllowedError') {
        toast.info('Screen capture was blocked here — choose Device Media Cast, Live Board, or TV Cast.');
      } else if (err instanceof Error) {
        toast.error(err.message);
      }
    }
  };

  const handleStartMediaFileCast = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !transportRef.current) return;
    wasCamBeforeShareRef.current = !camMuted;
    try {
      const merged = await transportRef.current.startMediaFileCast(file, (restored) => {
        setLocalStream(restored);
        setScreenSharing(false);
        setCamMuted(!wasCamBeforeShareRef.current);
      });
      if (merged) {
        setLocalStream(merged);
        setScreenSharing(true);
        setCastSourceLabel(file.name.slice(0, 18));
        setCamMuted(false);
        setCastOpen(false);
        toast.success(`Casting ${file.name}`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to cast file');
    }
  };

  const handleStartWhiteboardCast = async () => {
    if (!transportRef.current) return;
    setWhiteboardOpen(true);
    setCastOpen(false);
    wasCamBeforeShareRef.current = !camMuted;
    window.setTimeout(async () => {
      const canvas = whiteboardCanvasRef.current;
      if (!canvas || !transportRef.current) return;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#10b981';
        ctx.font = 'bold 28px sans-serif';
        ctx.fillText('AirHub Live Cast Board', 36, 56);
        ctx.fillStyle = '#94a3b8';
        ctx.font = '18px sans-serif';
        ctx.fillText('Draw or annotate anywhere — live 30fps stream', 36, 92);
      }
      try {
        const merged = await transportRef.current.startCanvasCast(canvas, (restored) => {
          setLocalStream(restored);
          setScreenSharing(false);
          setWhiteboardOpen(false);
          setCamMuted(!wasCamBeforeShareRef.current);
        });
        if (merged) {
          setLocalStream(merged);
          setScreenSharing(true);
          setCastSourceLabel('Live Board');
          setCamMuted(false);
          toast.success('Live Whiteboard Cast active');
        }
      } catch (err) {
        setWhiteboardOpen(false);
        toast.error(err instanceof Error ? err.message : 'Unable to cast board');
      }
    }, 60);
  };

  const handleCastToExternalTv = async () => {
    const anyRemoteVideo = document.querySelector('video[data-remote-cast="true"]') as HTMLVideoElement | null;
    const res = await castToExternalDisplay(anyRemoteVideo || localVideoRef.current);
    if (res.started) {
      toast.success(res.message);
    } else {
      toast.info(res.message);
    }
  };

  const handleScreenShare = async () => {
    if (!transportRef.current) return;
    if (screenSharing) {
      await handleStopCasting();
      return;
    }
    if (!isScreenShareApiAvailable()) {
      setCastOpen((v) => !v);
      setSettingsOpen(false);
      setInviteOpen(false);
      return;
    }
    await handleStartFullScreenCast();
  };

  const handleHangupWithTone = () => {
    const activePrefs = notificationPrefs || loadNotificationPrefs(currentUser.uid);
    stopIncomingCallRing();
    stopOutgoingRingback();
    playCallEndedTone(activePrefs.soundEnabled);
    onHangup(call);
  };

  const handleInvitePerson = async (person: UserPublicProfile) => {
    if (participantIds.length >= 12) {
      toast.error('Maximum 12 participants per call');
      return;
    }
    setInvitingUid(person.uid);
    try {
      await inviteParticipantToCallDoc(call.id, person.uid);
      transportRef.current?.updateParticipants([...participantIds, person.uid]);
      toast.success(`Invited ${person.displayName}`);
    } catch {
      toast.error('Unable to invite participant');
    } finally {
      setInvitingUid(null);
    }
  };

  const invitableContacts = contacts.filter((c) => !participantIds.includes(c.uid));
  const callTitle =
    call.groupName ||
    (call.isGroupCall || participantIds.length > 2
      ? `Room Call · ${participantIds.length}`
      : remoteUser.displayName);

  // Incoming Call Screen (Proprietary AirHub Spatial Stage)
  if (isIncomingRinging) {
    return (
      <motion.div
        initial={{ opacity: 0, scale: 0.98 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.98 }}
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        data-call-bg={callBg}
        className="fixed inset-0 z-50 min-h-[100dvh] h-full w-full airhub-call-stage flex flex-col justify-between items-center text-white p-6 pt-safe pb-safe overflow-hidden"
        role="dialog"
        aria-modal="true"
      >
        <div className="relative z-10 flex items-center gap-2 rounded-full bg-white/8 border border-white/12 backdrop-blur-xl px-4 py-2 mt-4">
          <AirHubLogo className="w-5 h-5" />
          <span className="text-xs font-semibold tracking-wide">
            Incoming Encrypted {call.mode === 'video' ? 'Video' : 'Voice'} Call
          </span>
        </div>

        <div className="relative z-10 text-center max-w-sm">
          <div className="relative inline-flex items-center justify-center">
            <span className="pointer-events-none absolute -inset-2.5 rounded-[40px] border border-white/18" />
            <Avatar className="w-36 h-36 sm:w-40 sm:h-40 rounded-[36px] ring-2 ring-white/25 shadow-2xl">
              {remoteUser.avatarUrl && (
                <AvatarImage
                  src={remoteUser.avatarUrl}
                  alt={callTitle}
                  className="object-cover"
                />
              )}
              <AvatarFallback
                className="text-5xl text-white font-bold rounded-[36px]"
                style={{ backgroundColor: remoteUser.accentColor || '#10B981' }}
              >
                {callTitle.charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
          </div>
          <div className="flex items-center justify-center gap-2 mt-7">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight truncate">
              {callTitle}
            </h2>
            {!call.isGroupCall && (
              <VerifiedBadge tier={remoteUser.verifiedBadge} size="md" />
            )}
          </div>
          <p className="text-xs text-white/65 mt-1.5 flex items-center justify-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-emerald-400" />
            <span>Zero-trust P2P verification</span>
          </p>
          {ringAutoplayBlocked && (
            <button
              type="button"
              onClick={() => setRingRetryTick((t) => t + 1)}
              className="mt-4 inline-flex items-center gap-2 rounded-full bg-white/14 hover:bg-white/20 border border-white/20 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              <Volume2 className="w-4 h-4 text-emerald-400" />
              <span>Tap to play ringtone &amp; vibrate</span>
            </button>
          )}
        </div>

        <div className="relative z-10 w-full max-w-xs grid grid-cols-2 gap-3 pb-6">
          <motion.button
            type="button"
            whileTap={{ scale: 0.94 }}
            onClick={() => {
              unlockAudioEngine();
              handleHangupWithTone();
            }}
            className="h-14 rounded-full bg-rose-500/90 hover:bg-rose-500 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-xl cursor-pointer"
          >
            <PhoneOff className="w-5 h-5" />
            <span>Decline</span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.94 }}
            onClick={() => {
              unlockAudioEngine();
              onAccept(call.id);
            }}
            className="h-14 rounded-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 shadow-xl cursor-pointer"
          >
            {call.mode === 'video' ? (
              <Video className="w-5 h-5" />
            ) : (
              <Phone className="w-5 h-5" />
            )}
            <span>Accept</span>
          </motion.button>
        </div>
      </motion.div>
    );
  }

  const connectedRemotePeers = remotePeers.filter(
    (p) => p.stream.getTracks().length > 0 || p.connectionState === 'connected'
  );
  const displayPeers =
    connectedRemotePeers.length > 0 ? connectedRemotePeers : remotePeers;

  const hasLocalVideo =
    localStream?.getVideoTracks().some((t) => t.readyState === 'live') ?? false;

  const isCallConnected = call.status === 'active' && connectedRemotePeers.length > 0;
  const statusSubtitle =
    isOutgoingRinging && connectedRemotePeers.length === 0
      ? 'Calling…'
      : isCallConnected
      ? formatDuration(elapsedSec)
      : stats.statusLabel;

  // Minimized Persistent Pill
  if (minimized) {
    return (
      <>
        {remotePeers.map((p) => (
          <video
            key={p.uid}
            ref={(el) => {
              if (el) hiddenAudioRefs.current.set(p.uid, el);
              else hiddenAudioRefs.current.delete(p.uid);
            }}
            autoPlay
            playsInline
            className="fixed -left-[9999px] h-px w-px opacity-0 pointer-events-none"
          />
        ))}
        <motion.div
          initial={{ opacity: 0, y: 16, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          className="fixed bottom-20 md:bottom-5 right-3 sm:right-5 z-50 flex items-center gap-2.5 rounded-2xl border border-white/15 bg-slate-950/92 backdrop-blur-xl px-3 py-2 text-white shadow-2xl"
        >
          <Avatar className="w-9 h-9 rounded-xl ring-2 ring-emerald-400/70">
            {remoteUser.avatarUrl && (
              <AvatarImage src={remoteUser.avatarUrl} alt={callTitle} />
            )}
            <AvatarFallback
              className="text-white font-semibold text-xs rounded-xl"
              style={{ backgroundColor: remoteUser.accentColor || '#10B981' }}
            >
              {callTitle.charAt(0).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0 pr-1 max-w-[130px]">
            <p className="text-xs font-semibold truncate">{callTitle}</p>
            <p className="font-mono text-[11px] tabular-nums text-emerald-300 truncate">
              {statusSubtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={handleToggleMic}
            className={`w-9 h-9 rounded-xl grid place-items-center cursor-pointer active:scale-90 transition-all ${
              micMuted ? 'bg-white text-slate-950' : 'bg-white/12 text-white'
            }`}
            title={micMuted ? 'Unmute' : 'Mute'}
          >
            {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => setMinimized(false)}
            className="w-9 h-9 rounded-xl bg-white/12 text-white grid place-items-center cursor-pointer active:scale-90 transition-transform"
            title="Expand call"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleHangupWithTone}
            className="w-9 h-9 rounded-xl bg-rose-500 hover:bg-rose-600 text-white grid place-items-center cursor-pointer active:scale-90 transition-transform"
            title="End call"
          >
            <PhoneOff className="w-4 h-4" />
          </button>
        </motion.div>
      </>
    );
  }

  const gridClass =
    displayPeers.length <= 1
      ? 'grid-cols-1'
      : displayPeers.length === 2
      ? 'grid-cols-1 md:grid-cols-2'
      : displayPeers.length <= 4
      ? 'grid-cols-2'
      : 'grid-cols-2 lg:grid-cols-3';

  const activeSideDrawer = inviteOpen || settingsOpen || castOpen;

  const sideDrawerContent = (
    <div className="space-y-4 text-foreground">
      {castOpen && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold flex items-center gap-2">
              <Cast className="w-4 h-4 text-primary" />
              Full Device Casting
            </span>
            <button
              type="button"
              onClick={() => setCastOpen(false)}
              className="w-8 h-8 rounded-full hover:bg-secondary grid place-items-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Cast your entire screen &amp; audio, share device videos/slides, annotate on a live board, or send to a TV.
          </p>
          <div className="space-y-2">
            {isScreenShareApiAvailable() && (
              <button
                type="button"
                onClick={() => void handleStartFullScreenCast()}
                className="w-full min-h-[46px] rounded-2xl bg-primary/12 hover:bg-primary/20 border border-primary/30 px-3.5 py-2.5 text-left flex items-center gap-3 cursor-pointer transition-colors"
              >
                <MonitorUp className="w-4 h-4 text-primary shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold">Full Device Screen &amp; Audio</div>
                  <div className="text-[10px] text-muted-foreground">Share monitor, window, or tab with system audio</div>
                </div>
              </button>
            )}
            <button
              type="button"
              onClick={() => castFileInputRef.current?.click()}
              className="w-full min-h-[46px] rounded-2xl bg-secondary/70 hover:bg-secondary border border-border px-3.5 py-2.5 text-left flex items-center gap-3 cursor-pointer transition-colors"
            >
              <FileVideo className="w-4 h-4 text-primary shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold">Cast Video or Image File</div>
                <div className="text-[10px] text-muted-foreground">Stream a video or slide directly from your device</div>
              </div>
            </button>
            <button
              type="button"
              onClick={() => void handleStartWhiteboardCast()}
              className="w-full min-h-[46px] rounded-2xl bg-secondary/70 hover:bg-secondary border border-border px-3.5 py-2.5 text-left flex items-center gap-3 cursor-pointer transition-colors"
            >
              <Pencil className="w-4 h-4 text-primary shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold">Live Interactive Board Cast</div>
                <div className="text-[10px] text-muted-foreground">Works on any phone or browser without screen permissions</div>
              </div>
            </button>
            <button
              type="button"
              onClick={() => void handleCastToExternalTv()}
              className="w-full min-h-[46px] rounded-2xl bg-secondary/70 hover:bg-secondary border border-border px-3.5 py-2.5 text-left flex items-center gap-3 cursor-pointer transition-colors"
            >
              <Tv className="w-4 h-4 text-primary shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold">Cast to TV / Wireless Display</div>
                <div className="text-[10px] text-muted-foreground">Send call stage to Chromecast, AirPlay, or Smart TV</div>
              </div>
            </button>
          </div>
          <input
            ref={castFileInputRef}
            type="file"
            accept="video/*,image/*"
            onChange={(e) => void handleStartMediaFileCast(e)}
            className="hidden"
          />
        </div>
      )}
      {inviteOpen && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold flex items-center gap-2">
              <Users className="w-4 h-4 text-primary" />
              Invite to Call ({participantIds.length}/12)
            </span>
            <button
              type="button"
              onClick={() => setInviteOpen(false)}
              className="w-8 h-8 rounded-full hover:bg-secondary grid place-items-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {invitableContacts.length === 0 ? (
            <p className="text-xs text-muted-foreground py-4 text-center">
              All available contacts are already in this call.
            </p>
          ) : (
            <div className="max-h-64 overflow-y-auto scrollbar-thin space-y-1.5">
              {invitableContacts.map((person) => (
                <button
                  key={person.uid}
                  type="button"
                  disabled={invitingUid === person.uid}
                  onClick={() => void handleInvitePerson(person)}
                  className="w-full min-h-[48px] rounded-2xl px-3 py-2 bg-secondary/60 hover:bg-secondary active:scale-[0.98] flex items-center justify-between gap-2 text-left text-xs cursor-pointer transition-all"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar className="w-8 h-8 shrink-0">
                      {person.avatarUrl && (
                        <AvatarImage src={person.avatarUrl} alt={person.displayName} />
                      )}
                      <AvatarFallback>{person.displayName.charAt(0)}</AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1">
                        <span className="font-semibold truncate">{person.displayName}</span>
                        <VerifiedBadge tier={person.verifiedBadge} size="xs" />
                      </div>
                      <span className="text-[11px] text-muted-foreground truncate block">
                        {person.handle}
                      </span>
                    </div>
                  </div>
                  <Check className="w-4 h-4 text-primary shrink-0" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {settingsOpen && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold flex items-center gap-2">
              <Settings2 className="w-4 h-4 text-primary" />
              Audio, Camera &amp; Relay
            </span>
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className="w-8 h-8 rounded-full hover:bg-secondary grid place-items-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-2.5">
            <div>
              <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                Microphone
              </label>
              <select
                value={devices.selectedAudioId}
                onChange={(e) =>
                  void handleSwitchDevice(e.target.value, devices.selectedVideoId)
                }
                className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs"
              >
                {devices.microphones.map((m, idx) => (
                  <option key={m.deviceId || idx} value={m.deviceId}>
                    {m.label || `Microphone ${idx + 1}`}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                Camera
              </label>
              <select
                value={devices.selectedVideoId}
                onChange={(e) =>
                  void handleSwitchDevice(devices.selectedAudioId, e.target.value)
                }
                className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs"
              >
                {devices.cameras.map((c, idx) => (
                  <option key={c.deviceId || idx} value={c.deviceId}>
                    {c.label || `Camera ${idx + 1}`}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => void handleToggleRelay()}
              className="flex w-full min-h-[42px] items-center justify-between rounded-xl border border-border bg-secondary/50 px-3 py-2 text-xs font-medium cursor-pointer active:scale-[0.98] transition-transform"
            >
              <span>Restricted Network Relay</span>
              <span className="font-mono text-[10px] uppercase text-primary font-bold">
                {relayOnly ? 'On' : 'Auto'}
              </span>
            </button>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-medium text-muted-foreground">
                Call Stage Background
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {CALL_BACKGROUNDS.map((bg) => (
                  <button
                    key={bg.id}
                    type="button"
                    onClick={() => {
                      setCallBg(bg.id);
                      saveCallBackgroundId(bg.id);
                    }}
                    className={`h-9 rounded-xl border px-2 text-[11px] font-semibold text-white flex items-center justify-between cursor-pointer ${
                      callBg === bg.id
                        ? 'border-primary ring-2 ring-primary/35'
                        : 'border-border/60 opacity-85 hover:opacity-100'
                    }`}
                    style={{ background: bg.preview }}
                  >
                    <span className="truncate drop-shadow">{bg.label}</span>
                    {callBg === bg.id && <Check className="w-3.5 h-3.5 shrink-0" />}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-xl bg-secondary/40 px-3 py-2.5 text-[11px] font-mono text-muted-foreground flex items-center justify-between tabular-nums">
              <span>{stats.statusLabel}</span>
              {stats.rttMs !== null && <span>{stats.rttMs} ms</span>}
            </div>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 16 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      data-call-bg={callBg}
      className="fixed inset-0 z-50 min-h-[100dvh] h-full w-full airhub-call-stage flex flex-col text-white overflow-hidden"
      role="dialog"
      aria-modal="true"
    >
      {/* Proprietary AirHub Top Telemetry Header (Asymmetric Identity Pill + Quick Utilities) */}
      <header className="shrink-0 pt-safe px-3 sm:px-6 py-2.5 flex items-center justify-between gap-2 z-20">
        <div className="flex items-center gap-2 min-w-0 rounded-2xl bg-white/8 border border-white/12 backdrop-blur-xl px-2.5 py-1.5 max-w-[75%] sm:max-w-md">
          <button
            type="button"
            onClick={() => setMinimized(true)}
            className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 grid place-items-center text-white cursor-pointer shrink-0 active:scale-90 transition-all"
            title="Minimize call"
            aria-label="Minimize call"
          >
            <ChevronDown className="w-4 h-4" />
          </button>

          <AirHubLogo className="w-6 h-6 shrink-0 hidden sm:block" />

          <div className="min-w-0 pr-1">
            <div className="flex items-center gap-1.5">
              <h2 className="text-sm sm:text-base font-bold truncate">{callTitle}</h2>
              {!call.isGroupCall && (
                <VerifiedBadge tier={remoteUser.verifiedBadge} size="xs" />
              )}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-white/70 tabular-nums">
              <ShieldCheck className="w-3 h-3 text-emerald-400 shrink-0" />
              <span className="truncate font-mono">{statusSubtitle}</span>
              {stats.rttMs !== null && (
                <span className="hidden sm:inline text-white/45 font-mono">
                  · {stats.rttMs}ms
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden md:flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/25 px-3 py-1.5 text-[11px] font-semibold text-emerald-300">
            <Radio className="w-3.5 h-3.5 animate-pulse" />
            <span>{relayOnly ? 'Relay Encrypted' : 'P2P Encrypted'}</span>
          </div>

          <button
            type="button"
            onClick={() => {
              setSettingsOpen((v) => !v);
              setInviteOpen(false);
            }}
            className={`hidden md:grid w-10 h-10 rounded-2xl border backdrop-blur-xl place-items-center cursor-pointer active:scale-90 transition-all ${
              settingsOpen
                ? 'bg-white text-slate-950 border-white'
                : 'bg-white/10 hover:bg-white/20 border-white/12 text-white'
            }`}
            title="Audio & Video Devices"
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              setInviteOpen((v) => !v);
              setSettingsOpen(false);
            }}
            className={`h-10 px-3 rounded-2xl border backdrop-blur-xl flex items-center gap-1.5 text-xs font-semibold cursor-pointer active:scale-90 transition-all ${
              inviteOpen
                ? 'bg-white text-slate-950 border-white'
                : 'bg-white/10 hover:bg-white/20 border-white/12 text-white'
            }`}
            title="Invite people"
            aria-label="Invite people"
          >
            <UserPlus className="w-4 h-4" />
            <span className="hidden sm:inline">Invite</span>
          </button>
        </div>
      </header>

      {/* Device Warning Banner */}
      {deviceWarning && (
        <div className="shrink-0 mx-auto max-w-md px-3 mb-1 z-20">
          <div className="flex items-center gap-2 rounded-full bg-slate-950/85 border border-amber-400/35 px-3.5 py-1.5 text-xs text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="truncate">{deviceWarning}</span>
          </div>
        </div>
      )}

      {/* Main Stage + Optional Desktop Side Panel */}
      <div className="flex-1 min-h-0 flex gap-4 px-3 sm:px-6 py-2 overflow-hidden relative">
        <div className="flex-1 min-h-0 relative flex items-center justify-center overflow-hidden">
          {displayPeers.length === 0 ? (
            <div className="w-full h-full flex flex-col items-center justify-center text-center px-4">
              <div className="relative inline-flex items-center justify-center">
                {isOutgoingRinging && (
                  <span className="pointer-events-none absolute -inset-2.5 rounded-[40px] border border-white/18" />
                )}
                <Avatar className="w-36 h-36 sm:w-44 sm:h-44 rounded-[36px] ring-2 ring-white/20 shadow-2xl">
                  {remoteUser.avatarUrl && (
                    <AvatarImage
                      src={remoteUser.avatarUrl}
                      alt={callTitle}
                      className="object-cover"
                    />
                  )}
                  <AvatarFallback
                    className="text-5xl text-white font-bold rounded-[36px]"
                    style={{ backgroundColor: remoteUser.accentColor || '#10B981' }}
                  >
                    {callTitle.charAt(0).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
              </div>
              <div className="mt-6 inline-flex items-center gap-2 rounded-full bg-white/8 border border-white/10 px-4 py-1.5 text-xs font-medium text-white/80 tabular-nums">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                <span>{statusSubtitle}</span>
              </div>
            </div>
          ) : (
            <div className={`grid gap-3 h-full w-full ${gridClass}`}>
              {displayPeers.map((peer) => {
                const profile = allUsers.find((u) => u.uid === peer.uid);
                return (
                  <RemoteVideoTile
                    key={peer.uid}
                    peer={peer}
                    profile={profile}
                    fallbackName={
                      peer.uid === remoteUser.uid ? remoteUser.displayName : 'Participant'
                    }
                    compact={displayPeers.length > 1}
                  />
                );
              })}
            </div>
          )}

          {/* Live Interactive Whiteboard Overlay when casting Live Board */}
          {whiteboardOpen && (
            <div className="absolute inset-3 z-25 rounded-3xl bg-slate-950/95 border border-emerald-400/35 shadow-2xl flex flex-col overflow-hidden">
              <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/10">
                <span className="text-xs font-semibold text-emerald-300 flex items-center gap-2">
                  <Pencil className="w-3.5 h-3.5" /> Live Cast Board (Streaming to call)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const c = whiteboardCanvasRef.current;
                      const ctx = c?.getContext('2d');
                      if (c && ctx) {
                        ctx.fillStyle = '#0f172a';
                        ctx.fillRect(0, 0, c.width, c.height);
                      }
                    }}
                    className="h-7 px-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                  >
                    <Eraser className="w-3 h-3" /> Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleStopCasting()}
                    className="h-7 px-2.5 rounded-lg bg-rose-500/85 hover:bg-rose-500 text-[11px] font-semibold cursor-pointer"
                  >
                    Stop Cast
                  </button>
                </div>
              </div>
              <canvas
                ref={whiteboardCanvasRef}
                width={1280}
                height={720}
                onPointerDown={(e) => {
                  const c = whiteboardCanvasRef.current;
                  const ctx = c?.getContext('2d');
                  if (!c || !ctx) return;
                  whiteboardDrawingRef.current = true;
                  const rect = c.getBoundingClientRect();
                  ctx.strokeStyle = '#34d399';
                  ctx.lineWidth = 6;
                  ctx.lineCap = 'round';
                  ctx.beginPath();
                  ctx.moveTo(
                    ((e.clientX - rect.left) / rect.width) * c.width,
                    ((e.clientY - rect.top) / rect.height) * c.height
                  );
                }}
                onPointerMove={(e) => {
                  if (!whiteboardDrawingRef.current) return;
                  const c = whiteboardCanvasRef.current;
                  const ctx = c?.getContext('2d');
                  if (!c || !ctx) return;
                  const rect = c.getBoundingClientRect();
                  ctx.lineTo(
                    ((e.clientX - rect.left) / rect.width) * c.width,
                    ((e.clientY - rect.top) / rect.height) * c.height
                  );
                  ctx.stroke();
                }}
                onPointerUp={() => {
                  whiteboardDrawingRef.current = false;
                }}
                onPointerLeave={() => {
                  whiteboardDrawingRef.current = false;
                }}
                className="flex-1 w-full h-full touch-none cursor-crosshair bg-slate-950"
              />
            </div>
          )}

          {/* Self Preview Squircle PiP */}
          {((hasLocalVideo && !camMuted) || screenSharing) && (
            <div className="absolute bottom-2 right-2 sm:top-3 sm:bottom-auto sm:right-3 z-20 group">
              <video
                ref={localVideoRef}
                autoPlay
                playsInline
                muted
                className={`w-24 h-32 sm:w-36 sm:h-48 rounded-2xl border border-white/25 shadow-2xl bg-slate-950/85 ${
                  screenSharing
                    ? 'object-contain'
                    : facingMode === 'user'
                    ? 'object-cover scale-x-[-1]'
                    : 'object-cover'
                } ${camMuted && !screenSharing ? 'opacity-30' : ''}`}
              />
              {!camMuted && !screenSharing && (
                <button
                  type="button"
                  onClick={() => void handleSwitchCameraFacing()}
                  title="Flip camera"
                  className="absolute top-1.5 right-1.5 w-7 h-7 rounded-xl bg-black/55 backdrop-blur-md text-white grid place-items-center cursor-pointer active:scale-90 transition-transform"
                >
                  <SwitchCamera className="w-3.5 h-3.5" />
                </button>
              )}
              {screenSharing && (
                <span className="absolute bottom-1.5 left-1.5 right-1.5 text-center rounded-lg bg-black/75 px-2 py-0.5 text-[10px] font-medium text-emerald-300 truncate">
                  Casting: {castSourceLabel}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Desktop Widescreen Side Inspector */}
        <AnimatePresence>
          {activeSideDrawer && (
            <motion.aside
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 24 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="hidden md:block w-80 shrink-0 rounded-3xl bg-card/95 backdrop-blur-xl border border-border p-4 shadow-2xl overflow-y-auto scrollbar-thin"
            >
              {sideDrawerContent}
            </motion.aside>
          )}
        </AnimatePresence>
      </div>

      {/* Mobile Overlay Sheet for Invite / Devices */}
      <AnimatePresence>
        {activeSideDrawer && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="md:hidden fixed inset-x-3 bottom-36 z-30 rounded-3xl bg-card/95 backdrop-blur-xl border border-border p-4 shadow-2xl max-h-[48dvh] overflow-y-auto"
          >
            {sideDrawerContent}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Proprietary AirHub Mobile Two-Tier Control Stage (distinct from WhatsApp 2x3 slab) */}
      <div className="md:hidden shrink-0 px-3 pb-3 pt-1 pb-safe flex flex-col items-center gap-2.5 z-20">
        {/* Compact Secondary Utility Pill */}
        <div className="inline-flex items-center gap-1 rounded-full bg-white/8 border border-white/12 backdrop-blur-xl px-2 py-1 shadow-lg">
          {!camMuted && !screenSharing ? (
            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={() => void handleSwitchCameraFacing()}
              className="h-8 px-3 rounded-full hover:bg-white/10 text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer"
            >
              <SwitchCamera className="w-3.5 h-3.5" />
              <span>Flip</span>
            </motion.button>
          ) : (
            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={() => {
                setSpeakerOn((v) => !v);
                toast.success(!speakerOn ? 'Speaker audio active' : 'Standard audio route');
              }}
              className={`h-8 px-3 rounded-full text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                speakerOn ? 'bg-white/20 text-white' : 'text-white/75'
              }`}
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>Speaker</span>
            </motion.button>
          )}

          <span className="w-px h-4 bg-white/15" />

          <motion.button
            type="button"
            whileTap={{ scale: 0.92 }}
            onClick={() => void handleScreenShare()}
            className={`h-8 px-3 rounded-full text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
              screenSharing ? 'bg-emerald-500 text-slate-950 font-semibold' : 'text-white/85'
            }`}
          >
            <MonitorUp className="w-3.5 h-3.5" />
            <span>{screenSharing ? 'Stop' : 'Share'}</span>
          </motion.button>

          <span className="w-px h-4 bg-white/15" />

          <motion.button
            type="button"
            whileTap={{ scale: 0.92 }}
            onClick={() => {
              setCastOpen((v) => !v);
              setSettingsOpen(false);
              setInviteOpen(false);
            }}
            className={`h-8 px-2.5 rounded-full text-xs font-medium flex items-center gap-1 cursor-pointer transition-colors ${
              castOpen ? 'bg-white text-slate-950 font-semibold' : 'text-white/85'
            }`}
          >
            <Cast className="w-3.5 h-3.5" />
            <span>Cast</span>
          </motion.button>

          <span className="w-px h-4 bg-white/15" />

          <motion.button
            type="button"
            whileTap={{ scale: 0.92 }}
            onClick={() => {
              setSettingsOpen((v) => !v);
              setInviteOpen(false);
              setCastOpen(false);
            }}
            className={`h-8 px-3 rounded-full text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
              settingsOpen ? 'bg-white text-slate-950 font-semibold' : 'text-white/85'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Audio</span>
          </motion.button>
        </div>

        {/* Sculpted Primary Thumb Action Dock */}
        <div className="w-full max-w-sm rounded-3xl bg-slate-950/75 border border-white/14 backdrop-blur-2xl px-4 py-2.5 shadow-2xl flex items-center justify-between gap-3">
          <motion.button
            type="button"
            whileTap={{ scale: 0.9 }}
            onClick={handleToggleMic}
            className={`w-12 h-12 rounded-2xl grid place-items-center cursor-pointer transition-colors ${
              micMuted
                ? 'bg-white text-slate-950'
                : 'bg-white/12 text-white hover:bg-white/20'
            }`}
            aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'}
          >
            {micMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.93 }}
            onClick={handleHangupWithTone}
            className="flex-1 h-12 rounded-2xl bg-rose-500 hover:bg-rose-600 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-rose-500/30 cursor-pointer"
          >
            <PhoneOff className="w-5 h-5" />
            <span>End Call</span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.9 }}
            onClick={() => void handleToggleCam()}
            className={`w-12 h-12 rounded-2xl grid place-items-center cursor-pointer transition-colors ${
              !camMuted || screenSharing
                ? 'bg-white text-slate-950'
                : 'bg-white/12 text-white/80 hover:bg-white/20'
            }`}
            aria-label={camMuted ? 'Turn camera on' : 'Turn camera off'}
          >
            {camMuted && !screenSharing ? (
              <VideoOff className="w-5 h-5" />
            ) : (
              <Video className="w-5 h-5" />
            )}
          </motion.button>
        </div>
      </div>

      {/* Desktop Studio Floating Action Dock */}
      <div className="hidden md:flex shrink-0 justify-center pb-5 px-6 z-20">
        <div className="rounded-2xl bg-slate-950/75 backdrop-blur-2xl border border-white/14 px-4 py-2.5 shadow-2xl flex items-center gap-2">
          <motion.button
            type="button"
            whileTap={{ scale: 0.92 }}
            onClick={handleToggleMic}
            className={`h-11 px-4 rounded-xl flex items-center gap-2 text-xs font-semibold cursor-pointer transition-colors ${
              micMuted ? 'bg-white text-slate-950' : 'bg-white/10 hover:bg-white/18 text-white'
            }`}
          >
            {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            <span>{micMuted ? 'Unmute' : 'Mute'}</span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.92 }}
            onClick={() => void handleToggleCam()}
            className={`h-11 px-4 rounded-xl flex items-center gap-2 text-xs font-semibold cursor-pointer transition-colors ${
              !camMuted || screenSharing
                ? 'bg-white text-slate-950'
                : 'bg-white/10 hover:bg-white/18 text-white'
            }`}
          >
            {camMuted && !screenSharing ? (
              <VideoOff className="w-4 h-4" />
            ) : (
              <Video className="w-4 h-4" />
            )}
            <span>Camera</span>
          </motion.button>

          {!camMuted && !screenSharing && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={() => void handleSwitchCameraFacing()}
              title="Flip camera"
              className="w-11 h-11 rounded-xl bg-white/10 hover:bg-white/18 text-white grid place-items-center cursor-pointer transition-colors"
            >
              <SwitchCamera className="w-4 h-4" />
            </motion.button>
          )}

          <motion.button
            type="button"
            whileTap={{ scale: 0.92 }}
            onClick={() => void handleScreenShare()}
            className={`h-11 px-4 rounded-xl flex items-center gap-2 text-xs font-semibold cursor-pointer transition-colors ${
              screenSharing
                ? 'bg-emerald-500 text-slate-950'
                : 'bg-white/10 hover:bg-white/18 text-white'
            }`}
          >
            <MonitorUp className="w-4 h-4" />
            <span>{screenSharing ? 'Stop Share' : 'Share'}</span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.92 }}
            onClick={() => {
              setCastOpen((v) => !v);
              setInviteOpen(false);
              setSettingsOpen(false);
            }}
            className={`h-11 px-3.5 rounded-xl flex items-center gap-2 text-xs font-semibold cursor-pointer transition-colors ${
              castOpen ? 'bg-white text-slate-950' : 'bg-white/10 hover:bg-white/18 text-white'
            }`}
            title="Full device casting & external display"
          >
            <Cast className="w-4 h-4" />
            <span>Cast</span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.92 }}
            onClick={() => {
              setInviteOpen((v) => !v);
              setSettingsOpen(false);
              setCastOpen(false);
            }}
            className={`w-11 h-11 rounded-xl grid place-items-center cursor-pointer transition-colors ${
              inviteOpen ? 'bg-white text-slate-950' : 'bg-white/10 hover:bg-white/18 text-white'
            }`}
            title="Invite people"
          >
            <UserPlus className="w-4 h-4" />
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.92 }}
            onClick={() => {
              setSettingsOpen((v) => !v);
              setInviteOpen(false);
              setCastOpen(false);
            }}
            className={`w-11 h-11 rounded-xl grid place-items-center cursor-pointer transition-colors ${
              settingsOpen ? 'bg-white text-slate-950' : 'bg-white/10 hover:bg-white/18 text-white'
            }`}
            title="Devices & network"
          >
            <Settings2 className="w-4 h-4" />
          </motion.button>

          <div className="w-px h-7 bg-white/15 mx-1" />

          <motion.button
            type="button"
            whileTap={{ scale: 0.94 }}
            onClick={handleHangupWithTone}
            className="h-11 px-5 rounded-xl bg-rose-500 hover:bg-rose-600 text-white font-bold text-xs flex items-center gap-2 cursor-pointer shadow-lg shadow-rose-500/25 transition-colors"
          >
            <PhoneOff className="w-4 h-4" />
            <span>End Call</span>
          </motion.button>
        </div>
      </div>
    </motion.div>
  );
};
