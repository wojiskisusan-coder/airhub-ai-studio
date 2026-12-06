import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  MonitorUp,
  Phone,
  PhoneOff,
  Settings2,
  SwitchCamera,
  UserPlus,
  Users,
  Video,
  VideoOff,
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
    <div className="relative w-full h-full min-h-[190px] rounded-2xl overflow-hidden bg-black/55 border border-white/15">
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
                compact ? 'w-20 h-20' : 'w-32 h-32'
              } ring-4 ring-white/30 shadow-2xl mx-auto`}
            >
              {profile?.avatarUrl && (
                <AvatarImage src={profile.avatarUrl} alt={displayName} />
              )}
              <AvatarFallback
                className={`${
                  compact ? 'text-2xl' : 'text-4xl'
                } bg-white/20 backdrop-blur text-white font-bold`}
              >
                {displayName.charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <p className="mt-3 text-sm sm:text-base font-semibold truncate">{displayName}</p>
            <p className="text-[11px] text-white/75 capitalize">
              {peer.connectionState === 'connected' ? 'Audio active' : peer.connectionState}
            </p>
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

      {/* Peer Corner Info */}
      <div className="absolute bottom-2.5 left-2.5 z-10 flex items-center gap-1.5 rounded-full bg-black/55 backdrop-blur-md px-2.5 py-1 text-[11px] text-white max-w-[85%]">
        <span className="font-medium truncate">{displayName}</span>
        {profile?.verifiedBadge && (
          <VerifiedBadge tier={profile.verifiedBadge} size="xs" />
        )}
        {peer.screenSharing && (
          <span className="text-[10px] text-emerald-300 font-semibold shrink-0">
            · Presenting
          </span>
        )}
        {peer.micMuted && (
          <MicOff className="w-3 h-3 text-rose-400 shrink-0" />
        )}
      </div>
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
  const [relayOnly, setRelayOnly] = useState<boolean>(call.relayOnly);
  const [micMuted, setMicMuted] = useState(false);
  const [camMuted, setCamMuted] = useState(call.mode === 'audio');
  const [screenSharing, setScreenSharing] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remotePeers, setRemotePeers] = useState<RemotePeerMedia[]>([]);
  const [deviceWarning, setDeviceWarning] = useState<string | null>(null);
  const [invitingUid, setInvitingUid] = useState<string | null>(null);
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

  // Keep remote streams playing in hidden nodes while minimized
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
      toast.error('Screen sharing is not supported in this browser.');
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

  // Incoming Call Screen
  if (isIncomingRinging) {
    return (
      <div className="fixed inset-0 z-50 animated-gradient grid place-items-center text-primary-foreground p-6">
        <div className="text-center max-w-sm">
          <div className="relative inline-block">
            <Avatar className="w-36 h-36 ring-4 ring-white/40 shadow-2xl">
              {remoteUser.avatarUrl && (
                <AvatarImage src={remoteUser.avatarUrl} alt={callTitle} />
              )}
              <AvatarFallback className="text-5xl bg-white/20 backdrop-blur text-primary-foreground">
                {callTitle.charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <span className="absolute inset-0 rounded-full pulse-ring" />
          </div>
          <div className="flex items-center justify-center gap-2 mt-6">
            <h2 className="text-3xl font-bold truncate">{callTitle}</h2>
            {!call.isGroupCall && (
              <VerifiedBadge tier={remoteUser.verifiedBadge} size="md" />
            )}
          </div>
          <p className="opacity-90 mt-1">
            Incoming {call.isGroupCall ? 'group ' : ''}
            {call.mode === 'video' ? 'video' : 'voice'} call…
          </p>
          <div className="flex gap-8 mt-10 justify-center">
            <Button
              size="icon"
              onClick={() => onHangup(call)}
              className="w-16 h-16 rounded-full bg-destructive hover:bg-destructive/90 shadow-xl text-white"
              title="Decline"
            >
              <PhoneOff />
            </Button>
            <Button
              size="icon"
              onClick={() => onAccept(call.id)}
              className="w-16 h-16 rounded-full bg-success hover:opacity-90 shadow-xl text-white"
              title="Accept"
            >
              <Phone />
            </Button>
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

  const statusText =
    isOutgoingRinging && connectedRemotePeers.length === 0
      ? `Calling ${callTitle}…`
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
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-3 rounded-2xl border border-white/15 bg-card/95 backdrop-blur-xl px-4 py-3 text-foreground shadow-2xl">
          <Avatar className="w-9 h-9 ring-2 ring-primary/30">
            {remoteUser.avatarUrl && (
              <AvatarImage src={remoteUser.avatarUrl} alt={callTitle} />
            )}
            <AvatarFallback className="gradient-brand text-primary-foreground font-semibold text-xs">
              {callTitle.charAt(0).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0 pr-2">
            <p className="text-xs font-semibold truncate">{callTitle}</p>
            <p className="font-mono text-[11px] tabular-nums text-muted-foreground">
              {statusText}
              {stats.rttMs !== null ? ` · ${stats.rttMs} ms` : ''}
            </p>
          </div>
          <Button
            size="icon"
            variant="secondary"
            className="w-10 h-10 rounded-full"
            onClick={handleToggleMic}
          >
            {micMuted ? <MicOff className="w-4 h-4 text-destructive" /> : <Mic className="w-4 h-4" />}
          </Button>
          <Button
            size="icon"
            variant="secondary"
            className="w-10 h-10 rounded-full"
            onClick={() => setMinimized(false)}
          >
            <Maximize2 className="w-4 h-4" />
          </Button>
          <Button
            size="icon"
            className="w-10 h-10 rounded-full bg-destructive hover:bg-destructive/90 text-white"
            onClick={() => onHangup(call)}
          >
            <PhoneOff className="w-4 h-4" />
          </Button>
        </div>
      </>
    );
  }

  const gridClass =
    displayPeers.length <= 1
      ? 'grid-cols-1'
      : displayPeers.length === 2
      ? 'grid-cols-1 sm:grid-cols-2'
      : displayPeers.length <= 4
      ? 'grid-cols-2'
      : 'grid-cols-2 lg:grid-cols-3';

  return (
    <div
      className="fixed inset-0 z-50 animated-gradient flex flex-col"
      role="dialog"
      aria-modal="true"
    >
      {/* Top Status + Controls Bar */}
      <div className="absolute top-3 left-3 right-3 sm:right-auto z-20 flex items-center gap-2 pt-safe">
        <div className="rounded-full bg-black/50 backdrop-blur-md px-3.5 py-2 text-xs text-white flex items-center gap-2 max-w-[65vw]">
          <span className="font-semibold truncate">{callTitle}</span>
          <span className="opacity-70">·</span>
          <span className="font-mono text-[11px] opacity-90 truncate">
            {statusText}
            {stats.rttMs !== null ? ` · ${stats.rttMs} ms` : ''}
          </span>
        </div>
        <Button
          size="icon"
          variant="secondary"
          className="w-10 h-10 rounded-full bg-black/50 text-white hover:bg-black/70 border-0 shrink-0"
          onClick={() => {
            setInviteOpen((v) => !v);
            setSettingsOpen(false);
          }}
          title="Add participant to call"
        >
          <UserPlus className="w-4 h-4" />
        </Button>
        <Button
          size="icon"
          variant="secondary"
          className="w-10 h-10 rounded-full bg-black/50 text-white hover:bg-black/70 border-0 shrink-0"
          onClick={() => {
            setSettingsOpen((v) => !v);
            setInviteOpen(false);
          }}
          title="Call device & relay settings"
        >
          <Settings2 className="w-4 h-4" />
        </Button>
        <Button
          size="icon"
          variant="secondary"
          className="w-10 h-10 rounded-full bg-black/50 text-white hover:bg-black/70 border-0 shrink-0"
          onClick={() => setMinimized(true)}
          title="Minimize call"
        >
          <Minimize2 className="w-4 h-4" />
        </Button>
      </div>

      {/* Device warning */}
      {deviceWarning && (
        <div className="absolute top-16 left-3 right-3 sm:right-auto z-20 flex items-center gap-2 rounded-xl bg-black/75 backdrop-blur px-3.5 py-2 text-xs text-amber-200 max-w-md">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
          <span>{deviceWarning}</span>
        </div>
      )}

      {/* Mid-Call Invite Popover */}
      {inviteOpen && (
        <div className="absolute top-16 left-3 z-30 w-80 max-w-[calc(100vw-1.5rem)] rounded-2xl border border-white/15 bg-card/95 backdrop-blur-xl p-4 text-foreground shadow-2xl space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-primary" />
              Add People ({participantIds.length}/12)
            </span>
            <button
              type="button"
              onClick={() => setInviteOpen(false)}
              className="text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {invitableContacts.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              All available contacts are already in this call.
            </p>
          ) : (
            <div className="max-h-56 overflow-y-auto scrollbar-thin space-y-1.5">
              {invitableContacts.map((person) => (
                <button
                  key={person.uid}
                  type="button"
                  disabled={invitingUid === person.uid}
                  onClick={() => void handleInvitePerson(person)}
                  className="w-full min-h-[44px] rounded-xl px-2.5 py-2 bg-secondary/50 hover:bg-secondary flex items-center justify-between gap-2 text-left text-xs cursor-pointer"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Avatar className="w-7 h-7 shrink-0">
                      {person.avatarUrl && <AvatarImage src={person.avatarUrl} alt={person.displayName} />}
                      <AvatarFallback>{person.displayName.charAt(0)}</AvatarFallback>
                    </Avatar>
                    <span className="font-medium truncate">{person.displayName}</span>
                    <VerifiedBadge tier={person.verifiedBadge} size="xs" />
                  </div>
                  <Check className="w-3.5 h-3.5 text-primary opacity-60 shrink-0" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Expandable Device & Relay Settings Panel */}
      {settingsOpen && (
        <div className="absolute top-16 left-3 z-30 w-80 max-w-[calc(100vw-1.5rem)] rounded-2xl border border-white/15 bg-card/95 backdrop-blur-xl p-4 text-foreground shadow-2xl space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold">Devices &amp; Routing</span>
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className="text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="space-y-2">
            <div>
              <label className="block text-[11px] text-muted-foreground mb-1">Microphone</label>
              <select
                value={devices.selectedAudioId}
                onChange={(e) => void handleSwitchDevice(e.target.value, devices.selectedVideoId)}
                className="w-full h-10 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs"
              >
                {devices.microphones.map((m, idx) => (
                  <option key={m.deviceId || idx} value={m.deviceId}>
                    {m.label || `Microphone ${idx + 1}`}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-muted-foreground mb-1">Camera</label>
              <select
                value={devices.selectedVideoId}
                onChange={(e) => void handleSwitchDevice(devices.selectedAudioId, e.target.value)}
                className="w-full h-10 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs"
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
              className="flex w-full min-h-[42px] items-center justify-between rounded-md border border-border bg-secondary/50 px-3 py-2 text-xs font-medium cursor-pointer"
            >
              <span>Restricted Network Relay</span>
              <span className="font-mono text-[10px] uppercase text-primary">
                {relayOnly ? 'On' : 'Auto'}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Multi-Participant Viewport */}
      <div className="flex-1 relative min-h-0 p-3 pt-16 pb-2 overflow-hidden">
        {displayPeers.length === 0 ? (
          <div className="h-full w-full grid place-items-center text-primary-foreground">
            <div className="text-center px-6">
              <div className="relative inline-block">
                <Avatar className="w-36 h-36 ring-4 ring-white/40 shadow-2xl">
                  {remoteUser.avatarUrl && (
                    <AvatarImage src={remoteUser.avatarUrl} alt={callTitle} />
                  )}
                  <AvatarFallback className="text-5xl bg-white/20 backdrop-blur text-primary-foreground">
                    {callTitle.charAt(0).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <span className="absolute inset-0 rounded-full pulse-ring" />
              </div>
              <h2 className="text-3xl font-bold mt-6">{callTitle}</h2>
              <p className="opacity-85 mt-1">{statusText}</p>
            </div>
          </div>
        ) : (
          <div className={`grid gap-2.5 h-full w-full ${gridClass}`}>
            {displayPeers.map((peer) => {
              const profile = allUsers.find((u) => u.uid === peer.uid);
              return (
                <RemoteVideoTile
                  key={peer.uid}
                  peer={peer}
                  profile={profile}
                  fallbackName={
                    peer.uid === remoteUser.uid ? remoteUser.displayName : `Participant`
                  }
                  compact={displayPeers.length > 1}
                />
              );
            })}
          </div>
        )}

        {/* Self Preview PIP */}
        {(call.mode === 'video' || hasLocalVideo || screenSharing) && (
          <div className="absolute top-16 right-4 z-20">
            <video
              ref={localVideoRef}
              autoPlay
              playsInline
              muted
              className={`w-28 h-40 sm:w-32 sm:h-44 rounded-2xl border-2 border-white/40 shadow-2xl bg-black/60 ${
                screenSharing
                  ? 'object-contain'
                  : facingMode === 'user'
                  ? 'object-cover scale-x-[-1]'
                  : 'object-cover'
              } ${camMuted && !screenSharing ? 'opacity-25' : ''}`}
            />
            {screenSharing && (
              <span className="absolute bottom-1.5 left-1.5 right-1.5 text-center rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                Sharing Screen
              </span>
            )}
          </div>
        )}
      </div>

      {/* Bottom Floating Control Bar */}
      <div className="px-4 py-4 pb-8 pb-safe flex flex-wrap justify-center gap-2.5 sm:gap-3 bg-black/40 backdrop-blur-2xl border-t border-white/10">
        <Button
          size="icon"
          variant={micMuted ? 'default' : 'secondary'}
          onClick={handleToggleMic}
          className="w-12 h-12 sm:w-14 sm:h-14 rounded-full"
          title={micMuted ? 'Unmute microphone' : 'Mute microphone'}
        >
          {micMuted ? <MicOff /> : <Mic />}
        </Button>

        <Button
          size="icon"
          variant={camMuted && !screenSharing ? 'default' : 'secondary'}
          onClick={() => void handleToggleCam()}
          className="w-12 h-12 sm:w-14 sm:h-14 rounded-full"
          title={camMuted ? 'Turn camera on' : 'Turn camera off'}
        >
          {camMuted && !screenSharing ? <VideoOff /> : <Video />}
        </Button>

        {!camMuted && !screenSharing && (
          <Button
            size="icon"
            variant="secondary"
            onClick={() => void handleSwitchCameraFacing()}
            className="w-12 h-12 sm:w-14 sm:h-14 rounded-full"
            title="Switch front / back camera"
          >
            <SwitchCamera />
          </Button>
        )}

        <Button
          size="icon"
          variant={screenSharing ? 'default' : 'secondary'}
          onClick={() => void handleScreenShare()}
          className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full ${
            screenSharing ? 'bg-emerald-600 hover:bg-emerald-700 text-white' : ''
          }`}
          title={screenSharing ? 'Stop screen share' : 'Share screen'}
        >
          <MonitorUp />
        </Button>

        <Button
          size="icon"
          onClick={() => onHangup(call)}
          className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-destructive hover:bg-destructive/90 text-white"
          title="Leave / end call"
        >
          <PhoneOff />
        </Button>
      </div>
    </div>
  );
};
