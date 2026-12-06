import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Lock,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  MonitorUp,
  MoreHorizontal,
  Phone,
  PhoneOff,
  Settings2,
  SwitchCamera,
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
  enumerateMediaDevices,
  ResilientCallTransport,
} from '../lib/callTransport';
import {
  inviteParticipantToCallDoc,
  updateCallRelayDoc,
} from '../lib/realtimeClient';
import { VerifiedBadge } from './VerifiedBadge';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import { Button } from './ui/button';

interface CallOverlayProps {
  call: CallSessionDoc;
  currentUser: UserPublicProfile;
  privateSettings: UserPrivateAccount;
  remoteUser: UserPublicProfile;
  allUsers: UserPublicProfile[];
  contacts: UserPublicProfile[];
  initialAudioDeviceId?: string;
  initialVideoDeviceId?: string;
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

  const hasLiveVideo =
    peer.mediaVersion >= 0 &&
    peer.stream.getVideoTracks().some((t) => t.readyState === 'live') &&
    (!peer.camMuted || peer.screenSharing);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !peer.stream) return;
    if (el.srcObject !== peer.stream) {
      el.srcObject = peer.stream;
    }
    el.play()
      .then(() => {
        if (!el.muted) setAudioBlocked(false);
      })
      .catch(() => {
        el.muted = true;
        setAudioBlocked(true);
        el.play().catch(() => {});
      });
  }, [peer.stream, peer.mediaVersion]);

  const displayName = profile?.displayName || fallbackName;

  return (
    <div className="relative w-full h-full min-h-[160px] rounded-3xl overflow-hidden bg-[#111B21]/90 border border-white/10">
      <video
        ref={videoRef}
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
          <div className="text-center">
            <Avatar
              className={`${
                compact ? 'w-20 h-20' : 'w-36 h-36 sm:w-40 sm:h-40'
              } ring-2 ring-white/20 shadow-2xl mx-auto`}
            >
              {profile?.avatarUrl && (
                <AvatarImage src={profile.avatarUrl} alt={displayName} />
              )}
              <AvatarFallback
                className={`${
                  compact ? 'text-2xl' : 'text-5xl'
                } text-white font-bold`}
                style={{ backgroundColor: profile?.accentColor || '#1DAB61' }}
              >
                {displayName.charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            {compact && (
              <>
                <p className="mt-2.5 text-sm font-semibold truncate">{displayName}</p>
                <p className="text-[11px] text-white/65 capitalize">
                  {peer.connectionState === 'connected' ? 'Audio active' : peer.connectionState}
                </p>
              </>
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
          className="absolute top-3 left-1/2 -translate-x-1/2 z-20 rounded-full bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground shadow-lg cursor-pointer"
        >
          Tap to unmute audio
        </button>
      )}

      {/* Peer Corner Badge (only when compact or video is active so 1:1 voice stays ultra-clean) */}
      {(compact || hasLiveVideo) && (
        <div className="absolute bottom-3 left-3 z-10 flex items-center gap-1.5 rounded-full bg-black/60 backdrop-blur-md px-3 py-1 text-xs text-white max-w-[85%]">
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
  const hiddenAudioRefs = useRef<Map<string, HTMLVideoElement>>(new Map());
  const transportRef = useRef<ResilientCallTransport | null>(null);
  const wasCamBeforeShareRef = useRef<boolean>(call.mode === 'video');
  const devicesRef = useRef(devices);
  devicesRef.current = devices;

  useEffect(() => {
    setRelayOnly(call.relayOnly);
  }, [call.relayOnly]);

  useEffect(() => {
    transportRef.current?.setCallActive(call.status === 'active');
  }, [call.status]);

  useEffect(() => {
    transportRef.current?.updateParticipants(participantIds);
  }, [participantIds]);

  // Call duration timer once active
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
        res.facingMode === 'environment' ? 'Switched to rear camera' : 'Switched to front camera'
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

  const handleScreenShare = async () => {
    if (!transportRef.current) return;
    if (!navigator.mediaDevices?.getDisplayMedia) {
      toast.error('Screen sharing is not supported on this browser');
      return;
    }

    if (screenSharing) {
      const restored = await transportRef.current.stopScreenShare(wasCamBeforeShareRef.current);
      setLocalStream(restored);
      setScreenSharing(false);
      setCamMuted(!wasCamBeforeShareRef.current);
      return;
    }

    wasCamBeforeShareRef.current = !camMuted;
    try {
      const merged = await transportRef.current.startScreenShare((restored) => {
        setLocalStream(restored);
        setScreenSharing(false);
        setCamMuted(!wasCamBeforeShareRef.current);
      });
      if (merged) {
        setLocalStream(merged);
        setScreenSharing(true);
        setCamMuted(false);
        setDeviceWarning(null);
      }
    } catch (err) {
      if (err instanceof Error && err.name !== 'AbortError' && err.name !== 'NotAllowedError') {
        toast.error(err.message);
      }
    }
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
      toast.success(`Invited ${person.displayName} to the call`);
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
      ? `Group Call · ${participantIds.length}`
      : remoteUser.displayName);

  // Incoming Call Screen (Mobile + Desktop Responsive with Dark Doodle Backdrop)
  if (isIncomingRinging) {
    return (
      <div
        className="fixed inset-0 z-50 h-[100dvh] w-full call-doodle-bg flex flex-col justify-between items-center text-white p-6 pt-safe pb-safe overflow-hidden"
        role="dialog"
        aria-modal="true"
      >
        <div className="text-center pt-6 space-y-1">
          <div className="inline-flex items-center gap-1.5 text-xs text-white/75">
            <Lock className="w-3.5 h-3.5" />
            <span>End-to-end encrypted</span>
          </div>
          <p className="text-xs text-white/60 uppercase tracking-wider font-semibold">
            Incoming {call.isGroupCall ? 'group ' : ''}
            {call.mode === 'video' ? 'video call' : 'voice call'}
          </p>
        </div>

        <div className="text-center max-w-sm">
          <div className="relative inline-block">
            <Avatar className="w-36 h-36 sm:w-44 sm:h-44 ring-4 ring-white/20 shadow-2xl">
              {remoteUser.avatarUrl && (
                <AvatarImage src={remoteUser.avatarUrl} alt={callTitle} />
              )}
              <AvatarFallback
                className="text-5xl text-white font-bold"
                style={{ backgroundColor: remoteUser.accentColor || '#1DAB61' }}
              >
                {callTitle.charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <span className="absolute inset-0 rounded-full pulse-ring" />
          </div>
          <div className="flex items-center justify-center gap-2 mt-6">
            <h2 className="text-2xl sm:text-3xl font-bold truncate">{callTitle}</h2>
            {!call.isGroupCall && (
              <VerifiedBadge tier={remoteUser.verifiedBadge} size="md" />
            )}
          </div>
          <p className="text-sm text-white/70 mt-1">Ringing…</p>
        </div>

        <div className="flex items-center gap-12 pb-8">
          <div className="flex flex-col items-center gap-2">
            <Button
              size="icon"
              onClick={() => onHangup(call)}
              className="w-16 h-16 rounded-full bg-red-500 hover:bg-red-600 shadow-xl text-white"
              title="Decline"
            >
              <PhoneOff className="w-6 h-6" />
            </Button>
            <span className="text-xs font-medium text-white/80">Decline</span>
          </div>

          <div className="flex flex-col items-center gap-2">
            <Button
              size="icon"
              onClick={() => onAccept(call.id)}
              className="w-16 h-16 rounded-full bg-[#1DAB61] hover:bg-[#199954] shadow-xl text-white"
              title="Accept"
            >
              {call.mode === 'video' ? (
                <Video className="w-6 h-6" />
              ) : (
                <Phone className="w-6 h-6" />
              )}
            </Button>
            <span className="text-xs font-medium text-white/80">Accept</span>
          </div>
        </div>
      </div>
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
  const statusSubtitle = isOutgoingRinging && connectedRemotePeers.length === 0
    ? 'Ringing…'
    : isCallConnected
    ? formatDuration(elapsedSec)
    : stats.statusLabel;

  // Minimized Persistent Bar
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
        <div className="fixed bottom-4 right-4 z-50 flex items-center gap-3 rounded-full border border-white/15 bg-[#1F2C34]/95 backdrop-blur-xl px-3.5 py-2.5 text-white shadow-2xl">
          <Avatar className="w-9 h-9 ring-2 ring-[#1DAB61]">
            {remoteUser.avatarUrl && (
              <AvatarImage src={remoteUser.avatarUrl} alt={callTitle} />
            )}
            <AvatarFallback
              className="text-white font-semibold text-xs"
              style={{ backgroundColor: remoteUser.accentColor || '#1DAB61' }}
            >
              {callTitle.charAt(0).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0 pr-1 max-w-[140px]">
            <p className="text-xs font-semibold truncate">{callTitle}</p>
            <p className="font-mono text-[11px] tabular-nums text-white/75 truncate">
              {statusSubtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={handleToggleMic}
            className={`w-9 h-9 rounded-full grid place-items-center cursor-pointer ${
              micMuted ? 'bg-white text-[#111B21]' : 'bg-white/15 text-white'
            }`}
            title={micMuted ? 'Unmute' : 'Mute'}
          >
            {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => setMinimized(false)}
            className="w-9 h-9 rounded-full bg-white/15 text-white grid place-items-center cursor-pointer"
            title="Expand call"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onHangup(call)}
            className="w-9 h-9 rounded-full bg-red-500 hover:bg-red-600 text-white grid place-items-center cursor-pointer"
            title="End call"
          >
            <PhoneOff className="w-4 h-4" />
          </button>
        </div>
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

  const activeSideDrawer = inviteOpen || settingsOpen;

  const sideDrawerContent = (
    <div className="space-y-4 text-foreground">
      {inviteOpen && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold flex items-center gap-2">
              <Users className="w-4 h-4 text-primary" />
              Add People ({participantIds.length}/12)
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
                  className="w-full min-h-[48px] rounded-2xl px-3 py-2 bg-secondary/60 hover:bg-secondary flex items-center justify-between gap-2 text-left text-xs cursor-pointer"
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
              className="flex w-full min-h-[42px] items-center justify-between rounded-xl border border-border bg-secondary/50 px-3 py-2 text-xs font-medium cursor-pointer"
            >
              <span>Restricted Network Relay</span>
              <span className="font-mono text-[10px] uppercase text-primary font-bold">
                {relayOnly ? 'On' : 'Auto'}
              </span>
            </button>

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
    <div
      className="fixed inset-0 z-50 h-[100dvh] w-full call-doodle-bg flex flex-col text-white overflow-hidden"
      role="dialog"
      aria-modal="true"
    >
      {/* Top Safe-Area Header (Matches Mobile Screenshot + Desktop Widescreen Bar) */}
      <header className="shrink-0 pt-safe px-3 sm:px-6 py-3 flex items-center justify-between gap-2 z-20">
        <button
          type="button"
          onClick={() => setMinimized(true)}
          className="w-11 h-11 rounded-full bg-white/12 hover:bg-white/22 backdrop-blur-md grid place-items-center text-white cursor-pointer shrink-0 transition-colors"
          title="Minimize call"
          aria-label="Minimize call"
        >
          <Minimize2 className="w-5 h-5" />
        </button>

        <div className="min-w-0 flex-1 text-center px-2">
          <div className="flex items-center justify-center gap-1.5">
            <h2 className="text-base sm:text-lg font-bold truncate">{callTitle}</h2>
            {!call.isGroupCall && (
              <VerifiedBadge tier={remoteUser.verifiedBadge} size="xs" />
            )}
          </div>
          <div className="flex items-center justify-center gap-1.5 text-xs text-white/75 tabular-nums mt-0.5">
            <Lock className="w-3 h-3 shrink-0" />
            <span className="truncate">
              {isCallConnected
                ? `${statusSubtitle} · End-to-end encrypted`
                : `End-to-end encrypted · ${statusSubtitle}`}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setSettingsOpen((v) => !v);
              setInviteOpen(false);
            }}
            className={`hidden md:grid w-11 h-11 rounded-full backdrop-blur-md place-items-center cursor-pointer transition-colors ${
              settingsOpen
                ? 'bg-white text-[#111B21]'
                : 'bg-white/12 hover:bg-white/22 text-white'
            }`}
            title="Call devices & network"
          >
            <Settings2 className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setInviteOpen((v) => !v);
              setSettingsOpen(false);
            }}
            className={`w-11 h-11 rounded-full backdrop-blur-md grid place-items-center cursor-pointer transition-colors ${
              inviteOpen
                ? 'bg-white text-[#111B21]'
                : 'bg-white/12 hover:bg-white/22 text-white'
            }`}
            title="Add participant"
            aria-label="Add participant"
          >
            <UserPlus className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Device warning banner */}
      {deviceWarning && (
        <div className="shrink-0 mx-auto max-w-md px-3 mb-1 z-20">
          <div className="flex items-center gap-2 rounded-full bg-black/75 border border-amber-400/30 px-3.5 py-1.5 text-xs text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="truncate">{deviceWarning}</span>
          </div>
        </div>
      )}

      {/* Center Stage (Responsive Mobile + Desktop Widescreen + Side Drawer on Desktop) */}
      <div className="flex-1 min-h-0 flex gap-4 px-3 sm:px-6 py-2 overflow-hidden relative">
        <div className="flex-1 min-h-0 relative flex items-center justify-center overflow-hidden">
          {displayPeers.length === 0 ? (
            <div className="w-full h-full flex flex-col items-center justify-center text-center px-4">
              <div className="relative inline-block">
                <Avatar className="w-40 h-40 sm:w-44 sm:h-44 ring-4 ring-white/15 shadow-2xl">
                  {remoteUser.avatarUrl && (
                    <AvatarImage src={remoteUser.avatarUrl} alt={callTitle} />
                  )}
                  <AvatarFallback
                    className="text-5xl text-white font-bold"
                    style={{ backgroundColor: remoteUser.accentColor || '#1DAB61' }}
                  >
                    {callTitle.charAt(0).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                {isOutgoingRinging && <span className="absolute inset-0 rounded-full pulse-ring" />}
              </div>
              <p className="mt-5 text-sm font-medium text-white/75 tabular-nums">
                {statusSubtitle}
              </p>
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

          {/* Self Preview PiP (strictly inside stage, never collides with header or dock) */}
          {(call.mode === 'video' || hasLocalVideo || screenSharing) && (
            <div className="absolute top-2 right-2 sm:top-3 sm:right-3 z-20">
              <video
                ref={localVideoRef}
                autoPlay
                playsInline
                muted
                className={`w-24 h-36 sm:w-32 sm:h-44 rounded-2xl border-2 border-white/30 shadow-2xl bg-black/70 ${
                  screenSharing
                    ? 'object-contain'
                    : facingMode === 'user'
                    ? 'object-cover scale-x-[-1]'
                    : 'object-cover'
                } ${camMuted && !screenSharing ? 'opacity-30' : ''}`}
              />
              {screenSharing && (
                <span className="absolute bottom-1.5 left-1.5 right-1.5 text-center rounded-full bg-black/75 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                  Presenting
                </span>
              )}
            </div>
          )}
        </div>

        {/* Desktop Widescreen Side Drawer (Add People / Devices) */}
        {activeSideDrawer && (
          <aside className="hidden md:block w-80 shrink-0 rounded-3xl bg-card/95 backdrop-blur-xl border border-border p-4 shadow-2xl overflow-y-auto scrollbar-thin">
            {sideDrawerContent}
          </aside>
        )}
      </div>

      {/* Mobile Drawer Sheet for Add People / More Devices */}
      {activeSideDrawer && (
        <div className="md:hidden fixed inset-x-3 bottom-44 z-30 rounded-3xl bg-card/95 backdrop-blur-xl border border-border p-4 shadow-2xl max-h-[50dvh] overflow-y-auto sheet-enter">
          {sideDrawerContent}
        </div>
      )}

      {/* Mobile Bottom 2x3 Control Dock (Exact WhatsApp Mobile Call Proportions) */}
      <div className="md:hidden shrink-0 mx-3 mb-3 pb-safe">
        <div className="rounded-[28px] bg-[#1F2C34]/95 backdrop-blur-xl border border-white/10 px-4 py-4 shadow-2xl">
          <div className="grid grid-cols-3 gap-y-4 gap-x-2">
            {/* 1. Flip Camera (when video active) OR Speaker toggle */}
            {!camMuted && !screenSharing ? (
              <button
                type="button"
                onClick={() => void handleSwitchCameraFacing()}
                className="flex flex-col items-center gap-1.5 cursor-pointer"
              >
                <span className="w-13 h-13 rounded-full bg-white/12 text-white grid place-items-center">
                  <SwitchCamera className="w-5 h-5" />
                </span>
                <span className="text-[11px] font-medium text-white/85">Flip</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setSpeakerOn((v) => !v);
                  toast.success(!speakerOn ? 'Speaker audio active' : 'Standard audio route');
                }}
                className="flex flex-col items-center gap-1.5 cursor-pointer"
              >
                <span
                  className={`w-13 h-13 rounded-full grid place-items-center transition-colors ${
                    speakerOn ? 'bg-white text-[#111B21]' : 'bg-white/12 text-white'
                  }`}
                >
                  <Volume2 className="w-5 h-5" />
                </span>
                <span className="text-[11px] font-medium text-white/85">Speaker</span>
              </button>
            )}

            {/* 2. Video Toggle */}
            <button
              type="button"
              onClick={() => void handleToggleCam()}
              className="flex flex-col items-center gap-1.5 cursor-pointer"
            >
              <span
                className={`w-13 h-13 rounded-full grid place-items-center transition-colors ${
                  !camMuted || screenSharing
                    ? 'bg-white text-[#111B21]'
                    : 'bg-white/12 text-white/75'
                }`}
              >
                {camMuted && !screenSharing ? (
                  <VideoOff className="w-5 h-5" />
                ) : (
                  <Video className="w-5 h-5" />
                )}
              </span>
              <span className="text-[11px] font-medium text-white/85">Video</span>
            </button>

            {/* 3. Mute Toggle */}
            <button
              type="button"
              onClick={handleToggleMic}
              className="flex flex-col items-center gap-1.5 cursor-pointer"
            >
              <span
                className={`w-13 h-13 rounded-full grid place-items-center transition-colors ${
                  micMuted ? 'bg-white text-[#111B21]' : 'bg-white/12 text-white'
                }`}
              >
                {micMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              </span>
              <span className="text-[11px] font-medium text-white/85">Mute</span>
            </button>

            {/* 4. More (Devices, Relay, Stats) */}
            <button
              type="button"
              onClick={() => {
                setSettingsOpen((v) => !v);
                setInviteOpen(false);
              }}
              className="flex flex-col items-center gap-1.5 cursor-pointer"
            >
              <span
                className={`w-13 h-13 rounded-full grid place-items-center transition-colors ${
                  settingsOpen ? 'bg-white text-[#111B21]' : 'bg-white/12 text-white'
                }`}
              >
                <MoreHorizontal className="w-5 h-5" />
              </span>
              <span className="text-[11px] font-medium text-white/85">More</span>
            </button>

            {/* 5. Share Screen */}
            <button
              type="button"
              onClick={() => void handleScreenShare()}
              className="flex flex-col items-center gap-1.5 cursor-pointer"
            >
              <span
                className={`w-13 h-13 rounded-full grid place-items-center transition-colors ${
                  screenSharing ? 'bg-[#1DAB61] text-white' : 'bg-white/12 text-white/75'
                }`}
              >
                <MonitorUp className="w-5 h-5" />
              </span>
              <span className="text-[11px] font-medium text-white/85">Share</span>
            </button>

            {/* 6. End Call */}
            <button
              type="button"
              onClick={() => onHangup(call)}
              className="flex flex-col items-center gap-1.5 cursor-pointer"
            >
              <span className="w-13 h-13 rounded-full bg-red-500 hover:bg-red-600 text-white grid place-items-center shadow-lg">
                <PhoneOff className="w-5 h-5" />
              </span>
              <span className="text-[11px] font-medium text-white/85">End</span>
            </button>
          </div>
        </div>
      </div>

      {/* Desktop Widescreen Horizontal Control Dock */}
      <div className="hidden md:flex shrink-0 justify-center pb-5 px-6">
        <div className="rounded-full bg-[#1F2C34]/95 backdrop-blur-xl border border-white/10 px-5 py-3 shadow-2xl flex items-center gap-3">
          <button
            type="button"
            onClick={handleToggleMic}
            title={micMuted ? 'Unmute microphone' : 'Mute microphone'}
            className={`w-12 h-12 rounded-full grid place-items-center cursor-pointer transition-colors ${
              micMuted ? 'bg-white text-[#111B21]' : 'bg-white/12 hover:bg-white/20 text-white'
            }`}
          >
            {micMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
          </button>

          <button
            type="button"
            onClick={() => void handleToggleCam()}
            title={camMuted ? 'Turn camera on' : 'Turn camera off'}
            className={`w-12 h-12 rounded-full grid place-items-center cursor-pointer transition-colors ${
              !camMuted || screenSharing
                ? 'bg-white text-[#111B21]'
                : 'bg-white/12 hover:bg-white/20 text-white'
            }`}
          >
            {camMuted && !screenSharing ? (
              <VideoOff className="w-5 h-5" />
            ) : (
              <Video className="w-5 h-5" />
            )}
          </button>

          {!camMuted && !screenSharing && (
            <button
              type="button"
              onClick={() => void handleSwitchCameraFacing()}
              title="Switch camera"
              className="w-12 h-12 rounded-full bg-white/12 hover:bg-white/20 text-white grid place-items-center cursor-pointer transition-colors"
            >
              <SwitchCamera className="w-5 h-5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleScreenShare()}
            title={screenSharing ? 'Stop screen share' : 'Share screen'}
            className={`w-12 h-12 rounded-full grid place-items-center cursor-pointer transition-colors ${
              screenSharing
                ? 'bg-[#1DAB61] text-white'
                : 'bg-white/12 hover:bg-white/20 text-white'
            }`}
          >
            <MonitorUp className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setInviteOpen((v) => !v);
              setSettingsOpen(false);
            }}
            title="Add participant"
            className={`w-12 h-12 rounded-full grid place-items-center cursor-pointer transition-colors ${
              inviteOpen ? 'bg-white text-[#111B21]' : 'bg-white/12 hover:bg-white/20 text-white'
            }`}
          >
            <UserPlus className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setSettingsOpen((v) => !v);
              setInviteOpen(false);
            }}
            title="Devices & network"
            className={`w-12 h-12 rounded-full grid place-items-center cursor-pointer transition-colors ${
              settingsOpen
                ? 'bg-white text-[#111B21]'
                : 'bg-white/12 hover:bg-white/20 text-white'
            }`}
          >
            <Settings2 className="w-5 h-5" />
          </button>

          <div className="w-px h-7 bg-white/15 mx-1" />

          <button
            type="button"
            onClick={() => onHangup(call)}
            title="End call"
            className="h-12 px-5 rounded-full bg-red-500 hover:bg-red-600 text-white font-semibold text-sm flex items-center gap-2 cursor-pointer shadow-lg transition-colors"
          >
            <PhoneOff className="w-4 h-4" />
            <span>End</span>
          </button>
        </div>
      </div>
    </div>
  );
};
