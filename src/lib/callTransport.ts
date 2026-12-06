import {
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { CallTransportStats, MediaDeviceChoices, RemotePeerMedia } from '../types/chat';
import { db } from './firebase';
import { realtimeClient } from './realtimeClient';

const ICE_STUN_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

const FALLBACK_TURN_SERVERS: RTCIceServer[] = [
  {
    urls: 'turns:www.turn.obs.ninja:443',
    username: 'steve',
    credential: 'setupYourOwnPlease',
  },
  {
    urls: 'turns:turn.obs.ninja:443',
    username: 'steve',
    credential: 'setupYourOwnPlease',
  },
  {
    urls: 'turn:turn-usw2.vdo.ninja:3478',
    username: 'vdoninja',
    credential: 'theyBeSharksHere',
  },
  {
    urls: 'turn:turn-eu4.vdo.ninja:3478',
    username: 'vdoninja',
    credential: 'PolandPirat',
  },
  {
    urls: 'turn:turn-use1.vdo.ninja:3478',
    username: 'vdoninja',
    credential: 'EastSideRepresentZ',
  },
];

let cachedTurnServers: RTCIceServer[] | null = null;
let cachedTurnFetchedAt = 0;

async function fetchTurnServersWithFallback(): Promise<RTCIceServer[]> {
  const now = Date.now();
  if (cachedTurnServers && now - cachedTurnFetchedAt < 5 * 60 * 1000) {
    return cachedTurnServers;
  }
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 2200);
    const res = await fetch(`https://turnservers.vdo.ninja/?ts=${now}`, {
      signal: controller.signal,
    });
    window.clearTimeout(timer);
    if (res.ok) {
      const data = (await res.json()) as { servers?: RTCIceServer[] };
      if (Array.isArray(data.servers) && data.servers.length > 0) {
        cachedTurnServers = data.servers;
        cachedTurnFetchedAt = now;
        return data.servers;
      }
    }
  } catch {
    // Use built-in TURN fallback servers
  }
  return FALLBACK_TURN_SERVERS;
}

export function sanitizeToken(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_]/g, '_');
}

export async function enumerateMediaDevices(): Promise<MediaDeviceChoices> {
  if (!navigator.mediaDevices?.enumerateDevices) {
    return { cameras: [], microphones: [], selectedVideoId: '', selectedAudioId: '' };
  }
  const devices = await navigator.mediaDevices.enumerateDevices();
  const cameras = devices.filter((d) => d.kind === 'videoinput');
  const microphones = devices.filter((d) => d.kind === 'audioinput');
  return {
    cameras,
    microphones,
    selectedVideoId: cameras[0]?.deviceId || '',
    selectedAudioId: microphones[0]?.deviceId || '',
  };
}

export async function checkMediaPermissionStatus(): Promise<{
  camera: PermissionState | 'unknown';
  microphone: PermissionState | 'unknown';
}> {
  if (!navigator.permissions?.query) {
    return { camera: 'unknown', microphone: 'unknown' };
  }
  const queryState = async (name: PermissionName): Promise<PermissionState | 'unknown'> => {
    try {
      const res = await navigator.permissions.query({ name });
      return res.state;
    } catch {
      return 'unknown';
    }
  };
  const [camera, microphone] = await Promise.all([
    queryState('camera' as PermissionName),
    queryState('microphone' as PermissionName),
  ]);
  return { camera, microphone };
}

export async function requestDeviceMedia(params: {
  mode: 'audio' | 'video';
  audioDeviceId?: string;
  videoDeviceId?: string;
  facingMode?: 'user' | 'environment';
}): Promise<{
  stream: MediaStream;
  audioOnlyFallback: boolean;
  permissionError: string | null;
}> {
  if (!navigator.mediaDevices?.getUserMedia) {
    return {
      stream: new MediaStream(),
      audioOnlyFallback: true,
      permissionError: 'Camera and microphone access requires a secure browser context.',
    };
  }

  const audioConstraint: boolean | MediaTrackConstraints = params.audioDeviceId
    ? { deviceId: { ideal: params.audioDeviceId } }
    : true;

  let videoConstraint: boolean | MediaTrackConstraints = false;
  if (params.mode === 'video') {
    if (params.videoDeviceId) {
      videoConstraint = {
        deviceId: { ideal: params.videoDeviceId },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      };
    } else if (params.facingMode) {
      videoConstraint = {
        facingMode: { ideal: params.facingMode },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      };
    } else {
      videoConstraint = { width: { ideal: 1280 }, height: { ideal: 720 } };
    }
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: audioConstraint,
      video: videoConstraint,
    });
    return { stream, audioOnlyFallback: false, permissionError: null };
  } catch (err) {
    if (params.mode === 'video') {
      try {
        const relaxedStream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: true,
        });
        return { stream: relaxedStream, audioOnlyFallback: false, permissionError: null };
      } catch {
        // Fall through to audio-only
      }

      try {
        const audioStream = await navigator.mediaDevices.getUserMedia({
          audio: audioConstraint,
          video: false,
        });
        const reason =
          err instanceof Error && err.name === 'NotReadableError'
            ? 'Camera is in use by another tab or app — connected with microphone audio.'
            : 'Camera unavailable — connected with microphone audio.';
        return {
          stream: audioStream,
          audioOnlyFallback: true,
          permissionError: reason,
        };
      } catch {
        // Fall through
      }
    }
    const msg =
      err instanceof Error && err.name === 'NotAllowedError'
        ? 'Camera or microphone permission was denied. Allow access in your browser site settings and retry.'
        : err instanceof Error
        ? err.message
        : 'Unable to access camera or microphone.';
    return {
      stream: new MediaStream(),
      audioOnlyFallback: true,
      permissionError: msg,
    };
  }
}

export interface CallTransportCallbacks {
  onRemoteStream?: (stream: MediaStream, mediaVersion: number) => void;
  onPeersChanged?: (peers: RemotePeerMedia[]) => void;
  onStats: (stats: CallTransportStats) => void;
}

interface StartCallParams {
  callId: string;
  myUid: string;
  participantIds: string[];
  displayName: string;
  mode: 'audio' | 'video';
  relayOnly: boolean;
  autoReconnect: boolean;
  callActive: boolean;
  audioDeviceId?: string;
  videoDeviceId?: string;
}

type RtcSignalMessage = {
  signalId?: string;
  callId: string;
  fromId: string;
  targetId?: string;
  targetIds?: string[];
  kind: 'offer' | 'answer' | 'ice' | 'ready' | 'join' | 'leave' | 'media-state';
  forceRelay?: boolean;
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  micMuted?: boolean;
  camMuted?: boolean;
  screenSharing?: boolean;
};

interface PeerMeshEntry {
  uid: string;
  pc: RTCPeerConnection;
  audioSender: RTCRtpSender | null;
  videoSender: RTCRtpSender | null;
  remoteStream: MediaStream;
  mediaVersion: number;
  makingOffer: boolean;
  ignoreOffer: boolean;
  pendingIce: RTCIceCandidateInit[];
  relayEscalated: boolean;
  escalateTimer: number | null;
  relayed: boolean;
  micMuted: boolean;
  camMuted: boolean;
  screenSharing: boolean;
}

export class ResilientCallTransport {
  private peers = new Map<string, PeerMeshEntry>();
  private localStream: MediaStream | null = null;
  private turnServers: RTCIceServer[] = FALLBACK_TURN_SERVERS;
  private startParams: StartCallParams | null = null;
  private participantSet = new Set<string>();
  private callActive = false;

  private micMuted = false;
  private camMuted = false;
  private screenSharing = false;
  private currentFacingMode: 'user' | 'environment' = 'user';
  private currentVideoDeviceId = '';

  private statsTimer: number | null = null;
  private wsUnsub: (() => void) | null = null;
  private fsSignalsUnsub: (() => void) | null = null;
  private seenSignalIds = new Set<string>();
  private callbacks: CallTransportCallbacks;
  private destroyed = false;

  constructor(callbacks: CallTransportCallbacks) {
    this.callbacks = callbacks;
  }

  private dispatchSignal(payload: {
    targetId?: string;
    targetIds?: string[];
    kind: RtcSignalMessage['kind'];
    forceRelay?: boolean;
    sdp?: RTCSessionDescriptionInit | null;
    candidate?: RTCIceCandidateInit | null;
    micMuted?: boolean;
    camMuted?: boolean;
    screenSharing?: boolean;
  }): void {
    if (!this.startParams) return;
    const callId = this.startParams.callId;
    const myUid = this.startParams.myUid;
    const signalId = `sig_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    this.seenSignalIds.add(signalId);

    const targets =
      payload.targetIds && payload.targetIds.length > 0
        ? payload.targetIds.filter((id) => Boolean(id) && id !== myUid)
        : payload.targetId && payload.targetId !== myUid
        ? [payload.targetId]
        : [];
    if (targets.length === 0) return;

    const wsFrame: Record<string, unknown> = {
      signalId,
      callId,
      kind: payload.kind,
    };
    if (payload.targetId) wsFrame.targetId = payload.targetId;
    if (payload.targetIds) wsFrame.targetIds = payload.targetIds;
    if (payload.forceRelay !== undefined) wsFrame.forceRelay = payload.forceRelay;
    if (payload.sdp) wsFrame.sdp = payload.sdp;
    if (payload.candidate) wsFrame.candidate = payload.candidate;
    if (payload.micMuted !== undefined) wsFrame.micMuted = payload.micMuted;
    if (payload.camMuted !== undefined) wsFrame.camMuted = payload.camMuted;
    if (payload.screenSharing !== undefined) wsFrame.screenSharing = payload.screenSharing;

    if (realtimeClient.isConnected()) {
      realtimeClient.send('rtc:signal', wsFrame);
    }

    // Use serverless Firestore signaling whenever WS is unavailable or any peer isn't on the same WS relay
    if (!realtimeClient.areAllOnline(targets)) {
      const fsDoc: Record<string, unknown> = {
        id: signalId,
        callId,
        senderId: myUid,
        kind: payload.kind,
        createdAt: serverTimestamp(),
      };
      if (payload.targetId) {
        fsDoc.targetId = payload.targetId;
      } else if (targets.length > 0) {
        fsDoc.targetIds = targets.slice(0, 12);
      }
      if (payload.forceRelay !== undefined) fsDoc.forceRelay = Boolean(payload.forceRelay);
      if (payload.sdp?.type) {
        fsDoc.sdpType = payload.sdp.type;
        if (typeof payload.sdp.sdp === 'string') {
          fsDoc.sdpText = payload.sdp.sdp.slice(0, 16000);
        }
      }
      if (payload.candidate && typeof payload.candidate.candidate === 'string') {
        const candMap: Record<string, unknown> = {
          candidate: payload.candidate.candidate.slice(0, 1024),
        };
        if (payload.candidate.sdpMid !== undefined) {
          candMap.sdpMid =
            payload.candidate.sdpMid === null ? null : String(payload.candidate.sdpMid).slice(0, 64);
        }
        if (payload.candidate.sdpMLineIndex !== undefined) {
          candMap.sdpMLineIndex =
            payload.candidate.sdpMLineIndex === null
              ? null
              : Math.max(0, Math.min(64, Math.trunc(payload.candidate.sdpMLineIndex)));
        }
        if (payload.candidate.usernameFragment !== undefined) {
          candMap.usernameFragment =
            payload.candidate.usernameFragment === null
              ? null
              : String(payload.candidate.usernameFragment).slice(0, 128);
        }
        fsDoc.candidate = candMap;
      }
      if (payload.micMuted !== undefined) fsDoc.micMuted = Boolean(payload.micMuted);
      if (payload.camMuted !== undefined) fsDoc.camMuted = Boolean(payload.camMuted);
      if (payload.screenSharing !== undefined) fsDoc.screenSharing = Boolean(payload.screenSharing);

      void setDoc(doc(db, 'calls', callId, 'signals', signalId), fsDoc).catch(() => {
        // Call may have already transitioned to ended
      });
    }
  }

  private emitPeers(): void {
    if (this.destroyed) return;
    const list: RemotePeerMedia[] = Array.from(this.peers.values()).map((entry) => ({
      uid: entry.uid,
      stream: entry.remoteStream,
      mediaVersion: entry.mediaVersion,
      connectionState: entry.pc.connectionState || 'connecting',
      relayed: entry.relayed,
      micMuted: entry.micMuted,
      camMuted: entry.camMuted,
      screenSharing: entry.screenSharing,
    }));
    this.callbacks.onPeersChanged?.(list);

    // Legacy 1:1 convenience callback (first connected peer)
    const first = list[0];
    if (first) {
      this.callbacks.onRemoteStream?.(first.stream, first.mediaVersion);
    } else {
      this.callbacks.onRemoteStream?.(new MediaStream(), 0);
    }
  }

  private emitStats(stats: CallTransportStats): void {
    if (!this.destroyed) {
      this.callbacks.onStats(stats);
    }
  }

  private getTargetPeerIds(): string[] {
    if (!this.startParams) return [];
    const myUid = this.startParams.myUid;
    return Array.from(this.participantSet).filter((uid) => uid !== myUid);
  }

  setCallActive(active: boolean): void {
    this.callActive = active;
    if (active && !this.destroyed && this.startParams) {
      this.syncMeshPeers();
      this.broadcastMediaState();
    }
  }

  updateParticipants(participantIds: string[]): void {
    if (this.destroyed || !this.startParams) return;
    let changed = false;
    for (const uid of participantIds) {
      if (uid && !this.participantSet.has(uid)) {
        this.participantSet.add(uid);
        changed = true;
      }
    }
    if (changed && this.callActive) {
      this.syncMeshPeers();
      this.broadcastMediaState();
    }
  }

  private broadcastMediaState(specificTargetId?: string): void {
    if (this.destroyed || !this.startParams) return;
    if (specificTargetId) {
      this.dispatchSignal({
        targetId: specificTargetId,
        kind: 'media-state',
        micMuted: this.micMuted,
        camMuted: this.camMuted,
        screenSharing: this.screenSharing,
      });
    } else {
      const targets = this.getTargetPeerIds();
      if (targets.length > 0) {
        this.dispatchSignal({
          targetIds: targets,
          kind: 'media-state',
          micMuted: this.micMuted,
          camMuted: this.camMuted,
          screenSharing: this.screenSharing,
        });
      }
    }
  }

  async start(params: StartCallParams): Promise<{
    localStream: MediaStream;
    audioOnlyFallback: boolean;
    permissionError: string | null;
  }> {
    await this.stop();
    this.destroyed = false;
    this.startParams = params;
    this.callActive = params.callActive;
    this.micMuted = false;
    this.camMuted = params.mode === 'audio';
    this.screenSharing = false;
    this.currentFacingMode = 'user';
    this.currentVideoDeviceId = params.videoDeviceId || '';
    this.participantSet = new Set(params.participantIds.filter(Boolean));

    const [media, turnList] = await Promise.all([
      requestDeviceMedia({
        mode: params.mode,
        audioDeviceId: params.audioDeviceId,
        videoDeviceId: params.videoDeviceId,
        facingMode: 'user',
      }),
      fetchTurnServersWithFallback(),
    ]);
    this.turnServers = turnList;
    this.localStream = media.stream;

    const videoTrack = media.stream.getVideoTracks()[0];
    if (videoTrack) {
      const settings = videoTrack.getSettings();
      if (settings.deviceId) this.currentVideoDeviceId = settings.deviceId;
      if (settings.facingMode === 'environment' || settings.facingMode === 'user') {
        this.currentFacingMode = settings.facingMode;
      }
    } else if (params.mode === 'video') {
      this.camMuted = true;
    }

    const output = {
      localStream: media.stream,
      audioOnlyFallback: media.audioOnlyFallback,
      permissionError: media.permissionError,
    };

    if (this.destroyed) return output;

    this.seenSignalIds.clear();
    realtimeClient.connect(params.myUid);
    this.wsUnsub = realtimeClient.subscribe((event, payload) => {
      if (event !== 'rtc:signal' || this.destroyed) return;
      const msg = payload as RtcSignalMessage;
      if (msg.callId !== params.callId || !msg.fromId || msg.fromId === params.myUid) return;
      if (msg.signalId) {
        if (this.seenSignalIds.has(msg.signalId)) return;
        this.seenSignalIds.add(msg.signalId);
      }
      void this.handleSignal(msg);
    });

    const signalsQuery = query(
      collection(db, 'calls', params.callId, 'signals'),
      orderBy('createdAt', 'asc')
    );
    this.fsSignalsUnsub = onSnapshot(
      signalsQuery,
      (snap) => {
        if (this.destroyed) return;
        for (const change of snap.docChanges()) {
          if (change.type !== 'added') continue;
          const d = change.doc.data() as {
            id?: string;
            senderId?: string;
            targetId?: string;
            targetIds?: string[];
            kind?: RtcSignalMessage['kind'];
            forceRelay?: boolean;
            sdpType?: RTCSdpType;
            sdpText?: string;
            candidate?: RTCIceCandidateInit;
            micMuted?: boolean;
            camMuted?: boolean;
            screenSharing?: boolean;
          };
          const sigId = d.id || change.doc.id;
          if (!d.senderId || d.senderId === params.myUid || !d.kind) continue;
          if (this.seenSignalIds.has(sigId)) continue;
          const targetedToOther =
            (d.targetId && d.targetId !== params.myUid) ||
            (Array.isArray(d.targetIds) &&
              d.targetIds.length > 0 &&
              !d.targetIds.includes(params.myUid));
          if (targetedToOther) continue;

          this.seenSignalIds.add(sigId);
          void this.handleSignal({
            signalId: sigId,
            callId: params.callId,
            fromId: d.senderId,
            targetId: d.targetId,
            targetIds: d.targetIds,
            kind: d.kind,
            forceRelay: d.forceRelay,
            sdp:
              d.sdpType && typeof d.sdpText === 'string'
                ? { type: d.sdpType, sdp: d.sdpText }
                : undefined,
            candidate: d.candidate,
            micMuted: d.micMuted,
            camMuted: d.camMuted,
            screenSharing: d.screenSharing,
          });
        }
      },
      () => {
        // Non-fatal fallback if call doc is closed
      }
    );

    this.emitStats({
      state: params.relayOnly ? 'relay-active' : 'connecting',
      relayed: params.relayOnly ? true : null,
      rttMs: null,
      lossRate: null,
      outgoingKbps: null,
      statusLabel: params.relayOnly ? 'Encrypted Relay Active' : 'Connecting…',
      connectedPeerCount: 0,
    });

    if (this.callActive) {
      this.syncMeshPeers();
      const targets = this.getTargetPeerIds();
      if (targets.length > 0) {
        this.dispatchSignal({
          targetIds: targets,
          kind: 'join',
          forceRelay: params.relayOnly,
        });
      }
      this.broadcastMediaState();
    }

    this.startStatsLoop();
    return output;
  }

  private syncMeshPeers(): void {
    if (!this.startParams || this.destroyed) return;
    for (const peerUid of this.getTargetPeerIds()) {
      if (!this.peers.has(peerUid)) {
        void this.ensurePeerConnection(peerUid, this.startParams.relayOnly, false);
      }
    }
  }

  private async ensurePeerConnection(
    peerUid: string,
    forceRelay: boolean,
    fromIncomingSignal: boolean
  ): Promise<PeerMeshEntry | null> {
    if (this.destroyed || !this.startParams) return null;
    const existing = this.peers.get(peerUid);
    if (existing && !forceRelay) return existing;

    if (existing) {
      if (existing.escalateTimer !== null) window.clearTimeout(existing.escalateTimer);
      try {
        existing.pc.close();
      } catch {
        // ignore
      }
      this.peers.delete(peerUid);
    }

    const params = this.startParams;
    const isPolite = params.myUid < peerUid;
    const iceServers = [...ICE_STUN_SERVERS, ...this.turnServers];
    const pc = new RTCPeerConnection({
      iceServers,
      iceTransportPolicy: forceRelay ? 'relay' : 'all',
    });

    const entry: PeerMeshEntry = {
      uid: peerUid,
      pc,
      audioSender: null,
      videoSender: null,
      remoteStream: new MediaStream(),
      mediaVersion: 0,
      makingOffer: false,
      ignoreOffer: false,
      pendingIce: [],
      relayEscalated: forceRelay,
      escalateTimer: null,
      relayed: forceRelay,
      micMuted: false,
      camMuted: params.mode === 'audio',
      screenSharing: false,
    };
    this.peers.set(peerUid, entry);

    const localAudio = this.localStream?.getAudioTracks()[0] || null;
    const localVideo = this.localStream?.getVideoTracks()[0] || null;

    if (!fromIncomingSignal) {
      // Pre-allocate both audio & video sendrecv transceivers so mid-call video upgrades & screen shares
      // only require sender.replaceTrack() with zero SDP renegotiation failures!
      const audioTransceiver = pc.addTransceiver('audio', {
        direction: 'sendrecv',
        streams: this.localStream ? [this.localStream] : undefined,
      });
      entry.audioSender = audioTransceiver.sender;
      if (localAudio) {
        await entry.audioSender.replaceTrack(localAudio).catch(() => {});
      }

      const videoTransceiver = pc.addTransceiver('video', {
        direction: 'sendrecv',
        streams: this.localStream ? [this.localStream] : undefined,
      });
      entry.videoSender = videoTransceiver.sender;
      if (localVideo) {
        await entry.videoSender.replaceTrack(localVideo).catch(() => {});
      }
    } else {
      // Answering peer binds tracks to transceivers after setRemoteDescription; attach if present
      if (localAudio && this.localStream) {
        entry.audioSender = pc.addTrack(localAudio, this.localStream);
      }
      if (localVideo && this.localStream) {
        entry.videoSender = pc.addTrack(localVideo, this.localStream);
      }
    }

    pc.ontrack = (evt) => {
      if (this.destroyed || this.peers.get(peerUid) !== entry) return;
      const track = evt.track;
      for (const old of entry.remoteStream.getTracks()) {
        if (old.kind === track.kind && old.id !== track.id && old.readyState === 'ended') {
          entry.remoteStream.removeTrack(old);
        }
      }
      if (!entry.remoteStream.getTracks().some((t) => t.id === track.id)) {
        entry.remoteStream.addTrack(track);
      }
      const bump = () => {
        if (this.destroyed) return;
        entry.mediaVersion += 1;
        this.emitPeers();
      };
      track.addEventListener('unmute', bump);
      track.addEventListener('mute', bump);
      track.addEventListener('ended', bump);
      bump();
    };

    pc.onicecandidate = (evt) => {
      if (!evt.candidate || this.destroyed) return;
      this.dispatchSignal({
        targetId: peerUid,
        kind: 'ice',
        candidate: evt.candidate.toJSON(),
      });
    };

    pc.onconnectionstatechange = () => {
      if (this.destroyed || this.peers.get(peerUid) !== entry) return;
      if (pc.connectionState === 'connected') {
        if (entry.escalateTimer !== null) {
          window.clearTimeout(entry.escalateTimer);
          entry.escalateTimer = null;
        }
        this.emitPeers();
      } else if (pc.connectionState === 'failed' && !entry.relayEscalated) {
        entry.relayEscalated = true;
        void this.ensurePeerConnection(peerUid, true, false);
      } else {
        this.emitPeers();
      }
    };

    if (!fromIncomingSignal) {
      if (!isPolite) {
        await this.sendOffer(entry, forceRelay);
      } else {
        this.dispatchSignal({
          targetId: peerUid,
          kind: 'ready',
          forceRelay,
        });
      }
    }

    if (!forceRelay) {
      entry.escalateTimer = window.setTimeout(() => {
        if (
          !this.destroyed &&
          this.peers.get(peerUid) === entry &&
          entry.pc.connectionState !== 'connected' &&
          !entry.relayEscalated
        ) {
          entry.relayEscalated = true;
          void this.ensurePeerConnection(peerUid, true, false);
        }
      }, 6500);
    }

    this.emitPeers();
    return entry;
  }

  private async sendOffer(entry: PeerMeshEntry, iceRestart = false): Promise<void> {
    if (!this.startParams || entry.makingOffer || this.destroyed) return;
    try {
      entry.makingOffer = true;
      const offer = await entry.pc.createOffer(iceRestart ? { iceRestart: true } : undefined);
      if (entry.pc.signalingState !== 'stable' && !iceRestart) return;
      await entry.pc.setLocalDescription(offer);
      this.dispatchSignal({
        targetId: entry.uid,
        kind: 'offer',
        sdp: entry.pc.localDescription?.toJSON(),
      });
    } catch {
      // ignore transient negotiation race
    } finally {
      entry.makingOffer = false;
    }
  }

  private bindAnswerSenders(entry: PeerMeshEntry): void {
    const transceivers = entry.pc.getTransceivers();
    const audioTr = transceivers.find((t) => t.receiver.track?.kind === 'audio' || t.sender.track?.kind === 'audio');
    const videoTr = transceivers.find((t) => t.receiver.track?.kind === 'video' || t.sender.track?.kind === 'video');

    if (audioTr) {
      if (audioTr.direction === 'recvonly') audioTr.direction = 'sendrecv';
      entry.audioSender = audioTr.sender;
      const localAudio = this.localStream?.getAudioTracks()[0] || null;
      if (localAudio && audioTr.sender.track !== localAudio) {
        void audioTr.sender.replaceTrack(localAudio).catch(() => {});
      }
    }
    if (videoTr) {
      if (videoTr.direction === 'recvonly') videoTr.direction = 'sendrecv';
      entry.videoSender = videoTr.sender;
      const localVideo = this.localStream?.getVideoTracks()[0] || null;
      if (localVideo && videoTr.sender.track !== localVideo) {
        void videoTr.sender.replaceTrack(localVideo).catch(() => {});
      }
    }
  }

  private async handleSignal(msg: RtcSignalMessage): Promise<void> {
    if (this.destroyed || !this.startParams) return;
    const peerUid = msg.fromId;
    this.participantSet.add(peerUid);

    if (msg.kind === 'leave') {
      const existing = this.peers.get(peerUid);
      if (existing) {
        if (existing.escalateTimer !== null) window.clearTimeout(existing.escalateTimer);
        try {
          existing.pc.close();
        } catch {
          // ignore
        }
        this.peers.delete(peerUid);
        this.emitPeers();
      }
      return;
    }

    let entry = this.peers.get(peerUid);
    if (!entry) {
      entry =
        (await this.ensurePeerConnection(
          peerUid,
          Boolean(msg.forceRelay) || this.startParams.relayOnly,
          msg.kind === 'offer'
        )) || undefined;
    }
    if (!entry) return;

    if (msg.kind === 'media-state') {
      entry.micMuted = Boolean(msg.micMuted);
      entry.camMuted = Boolean(msg.camMuted);
      entry.screenSharing = Boolean(msg.screenSharing);
      this.emitPeers();
      return;
    }

    if (msg.kind === 'join') {
      this.broadcastMediaState(peerUid);
      const isPolite = this.startParams.myUid < peerUid;
      if (!isPolite && entry.pc.connectionState !== 'connected') {
        await this.sendOffer(entry, Boolean(msg.forceRelay));
      } else if (isPolite) {
        this.dispatchSignal({
          targetId: peerUid,
          kind: 'ready',
          forceRelay: this.startParams.relayOnly,
        });
      }
      return;
    }

    const isPolite = this.startParams.myUid < peerUid;

    try {
      if (msg.kind === 'ready') {
        if (!isPolite && entry.pc.connectionState !== 'connected') {
          await this.sendOffer(entry, Boolean(msg.forceRelay));
        }
        return;
      }

      if (msg.kind === 'offer' && msg.sdp) {
        const offerCollision = entry.makingOffer || entry.pc.signalingState !== 'stable';
        entry.ignoreOffer = !isPolite && offerCollision;
        if (entry.ignoreOffer) return;

        if (offerCollision && isPolite && entry.pc.signalingState !== 'stable') {
          await entry.pc.setLocalDescription({ type: 'rollback' });
        }

        await entry.pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
        this.bindAnswerSenders(entry);

        for (const cand of entry.pendingIce) {
          await entry.pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
        }
        entry.pendingIce = [];

        const answer = await entry.pc.createAnswer();
        await entry.pc.setLocalDescription(answer);
        this.dispatchSignal({
          targetId: peerUid,
          kind: 'answer',
          sdp: entry.pc.localDescription?.toJSON(),
        });
      } else if (msg.kind === 'answer' && msg.sdp) {
        if (entry.pc.signalingState === 'have-local-offer') {
          await entry.pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
          for (const cand of entry.pendingIce) {
            await entry.pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
          }
          entry.pendingIce = [];
        }
      } else if (msg.kind === 'ice' && msg.candidate) {
        if (entry.ignoreOffer) return;
        if (entry.pc.remoteDescription) {
          await entry.pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
        } else {
          entry.pendingIce.push(msg.candidate);
        }
      }
    } catch {
      // ignore stale signaling frame
    }
  }

  private async replaceTrackAcrossPeers(kind: 'audio' | 'video', newTrack: MediaStreamTrack | null): Promise<void> {
    for (const entry of this.peers.values()) {
      const targetSender =
        kind === 'audio'
          ? entry.audioSender || entry.pc.getSenders().find((s) => s.track?.kind === 'audio')
          : entry.videoSender || entry.pc.getSenders().find((s) => s.track?.kind === 'video');

      if (targetSender) {
        await targetSender.replaceTrack(newTrack).catch(() => {});
      } else if (newTrack && this.localStream) {
        const added = entry.pc.addTrack(newTrack, this.localStream);
        if (kind === 'audio') entry.audioSender = added;
        else entry.videoSender = added;
        await this.sendOffer(entry).catch(() => {});
      }
    }
  }

  /**
   * Reliable two-side camera switching for both mobile (front/rear facingMode)
   * and desktop (multi-camera deviceId cycling). Always stops the active video
   * track BEFORE opening the next camera so mobile hardware locks never reject,
   * while leaving the live microphone track untouched.
   */
  async switchCamera(opts?: {
    preferredFacing?: 'user' | 'environment';
    deviceId?: string;
  }): Promise<{
    stream: MediaStream;
    facingMode: 'user' | 'environment';
    deviceId: string;
    switched: boolean;
    errorMessage: string | null;
  }> {
    if (!navigator.mediaDevices?.getUserMedia) {
      return {
        stream: this.localStream || new MediaStream(),
        facingMode: this.currentFacingMode,
        deviceId: this.currentVideoDeviceId,
        switched: false,
        errorMessage: 'Camera switching requires a secure browser context.',
      };
    }

    const nextFacing: 'user' | 'environment' =
      opts?.preferredFacing || (this.currentFacingMode === 'user' ? 'environment' : 'user');

    // Keep existing audio tracks intact — NEVER restart microphone during camera flip
    const audioTracks = this.localStream?.getAudioTracks().filter((t) => t.readyState === 'live') || [];

    // Detach & STOP old video tracks first so Android/iOS camera mutex is released
    const oldVideoTracks = this.localStream?.getVideoTracks() || [];
    for (const vt of oldVideoTracks) {
      vt.stop();
    }
    if (oldVideoTracks.length > 0) {
      await new Promise((r) => window.setTimeout(r, 90));
    }

    let acquiredStream: MediaStream | null = null;
    const devices = await enumerateMediaDevices();

    const tryAcquire = async (videoConstraint: MediaTrackConstraints | boolean): Promise<MediaStream | null> => {
      try {
        return await navigator.mediaDevices.getUserMedia({ audio: false, video: videoConstraint });
      } catch {
        return null;
      }
    };

    if (opts?.deviceId) {
      acquiredStream = await tryAcquire({
        deviceId: { exact: opts.deviceId },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      });
    }

    if (!acquiredStream) {
      acquiredStream = await tryAcquire({
        facingMode: { exact: nextFacing },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      });
    }

    if (!acquiredStream) {
      // Desktops / laptops often ignore facingMode; pick another enumerated camera deviceId
      const otherCameras = devices.cameras.filter((c) => c.deviceId && c.deviceId !== this.currentVideoDeviceId);
      const matchingLabelCam = otherCameras.find((c) => {
        const lbl = c.label.toLowerCase();
        return nextFacing === 'environment'
          ? lbl.includes('back') || lbl.includes('rear') || lbl.includes('environment')
          : lbl.includes('front') || lbl.includes('user') || lbl.includes('facetime');
      });
      const candidateCam = matchingLabelCam || otherCameras[0];
      if (candidateCam) {
        acquiredStream = await tryAcquire({
          deviceId: { exact: candidateCam.deviceId },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        });
      }
    }

    if (!acquiredStream) {
      acquiredStream = await tryAcquire({ facingMode: nextFacing });
    }

    if (!acquiredStream) {
      // Restore previous camera if switch failed so caller isn't left blind
      const restored = await tryAcquire(
        this.currentVideoDeviceId ? { deviceId: { ideal: this.currentVideoDeviceId } } : true
      );
      if (restored) {
        const rTrack = restored.getVideoTracks()[0] || null;
        const mergedFallback = new MediaStream([...audioTracks, ...(rTrack ? [rTrack] : [])]);
        this.localStream = mergedFallback;
        await this.replaceTrackAcrossPeers('video', rTrack);
        return {
          stream: mergedFallback,
          facingMode: this.currentFacingMode,
          deviceId: this.currentVideoDeviceId,
          switched: false,
          errorMessage: 'Only one active camera is available on this device.',
        };
      }
      return {
        stream: this.localStream || new MediaStream(audioTracks),
        facingMode: this.currentFacingMode,
        deviceId: this.currentVideoDeviceId,
        switched: false,
        errorMessage: 'Unable to switch camera on this device.',
      };
    }

    const newVideoTrack = acquiredStream.getVideoTracks()[0] || null;
    if (newVideoTrack) {
      const settings = newVideoTrack.getSettings();
      if (settings.deviceId) this.currentVideoDeviceId = settings.deviceId;
      if (settings.facingMode === 'user' || settings.facingMode === 'environment') {
        this.currentFacingMode = settings.facingMode;
      } else {
        this.currentFacingMode = nextFacing;
      }
      newVideoTrack.enabled = true;
    }

    this.camMuted = false;
    this.screenSharing = false;
    const merged = new MediaStream([...audioTracks, ...(newVideoTrack ? [newVideoTrack] : [])]);
    this.localStream = merged;
    await this.replaceTrackAcrossPeers('video', newVideoTrack);
    this.broadcastMediaState();

    return {
      stream: merged,
      facingMode: this.currentFacingMode,
      deviceId: this.currentVideoDeviceId,
      switched: true,
      errorMessage: null,
    };
  }

  async enableCameraVideo(deviceId?: string): Promise<MediaStream | null> {
    const audioTracks = this.localStream?.getAudioTracks().filter((t) => t.readyState === 'live') || [];
    const oldVideo = this.localStream?.getVideoTracks() || [];
    oldVideo.forEach((t) => t.stop());

    const res = await navigator.mediaDevices
      .getUserMedia({
        audio: false,
        video: deviceId
          ? { deviceId: { ideal: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
          : { facingMode: this.currentFacingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
      })
      .catch(() => null);
    if (!res) return null;

    const newTrack = res.getVideoTracks()[0] || null;
    if (newTrack) {
      const settings = newTrack.getSettings();
      if (settings.deviceId) this.currentVideoDeviceId = settings.deviceId;
    }
    this.camMuted = false;
    this.screenSharing = false;
    const merged = new MediaStream([...audioTracks, ...(newTrack ? [newTrack] : [])]);
    this.localStream = merged;
    await this.replaceTrackAcrossPeers('video', newTrack);
    this.broadcastMediaState();
    return merged;
  }

  async startScreenShare(onBrowserStop: (restoredStream: MediaStream) => void): Promise<MediaStream | null> {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      throw new Error('Screen sharing is not supported in this browser.');
    }

    const displayStream = await navigator.mediaDevices.getDisplayMedia({
      video: { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } },
      audio: false,
    });
    const screenTrack = displayStream.getVideoTracks()[0];
    if (!screenTrack) return null;

    const wasCamEnabled =
      !this.camMuted &&
      (this.localStream?.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled) ?? false);

    // Preserve live microphone audio tracks
    const audioTracks = this.localStream?.getAudioTracks().filter((t) => t.readyState === 'live') || [];
    const oldVideoTracks = this.localStream?.getVideoTracks() || [];
    oldVideoTracks.forEach((t) => {
      if (t.id !== screenTrack.id) t.stop();
    });

    const merged = new MediaStream([...audioTracks, screenTrack]);
    this.localStream = merged;
    this.screenSharing = true;
    this.camMuted = false;
    await this.replaceTrackAcrossPeers('video', screenTrack);
    this.broadcastMediaState();

    screenTrack.addEventListener('ended', () => {
      void this.stopScreenShare(wasCamEnabled).then((restored) => {
        onBrowserStop(restored);
      });
    });

    return merged;
  }

  async stopScreenShare(restoreCamera: boolean): Promise<MediaStream> {
    const audioTracks = this.localStream?.getAudioTracks().filter((t) => t.readyState === 'live') || [];
    const oldVideoTracks = this.localStream?.getVideoTracks() || [];
    oldVideoTracks.forEach((t) => t.stop());

    this.screenSharing = false;

    if (restoreCamera && navigator.mediaDevices?.getUserMedia) {
      await new Promise((r) => window.setTimeout(r, 80));
      const camStream = await navigator.mediaDevices
        .getUserMedia({
          audio: false,
          video: this.currentVideoDeviceId
            ? { deviceId: { ideal: this.currentVideoDeviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
            : { facingMode: this.currentFacingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
        })
        .catch(() => null);
      const camTrack = camStream?.getVideoTracks()[0] || null;
      if (camTrack) {
        this.camMuted = false;
        const merged = new MediaStream([...audioTracks, camTrack]);
        this.localStream = merged;
        await this.replaceTrackAcrossPeers('video', camTrack);
        this.broadcastMediaState();
        return merged;
      }
    }

    this.camMuted = true;
    const audioOnly = new MediaStream(audioTracks);
    this.localStream = audioOnly;
    await this.replaceTrackAcrossPeers('video', null);
    this.broadcastMediaState();
    return audioOnly;
  }

  async switchAudioDevice(audioDeviceId: string): Promise<MediaStream> {
    const videoTracks = this.localStream?.getVideoTracks().filter((t) => t.readyState === 'live') || [];
    const oldAudio = this.localStream?.getAudioTracks() || [];
    oldAudio.forEach((t) => t.stop());

    const res = await navigator.mediaDevices
      .getUserMedia({
        audio: audioDeviceId ? { deviceId: { exact: audioDeviceId } } : true,
        video: false,
      })
      .catch(() => null);

    const newAudio = res?.getAudioTracks()[0] || null;
    if (newAudio) newAudio.enabled = !this.micMuted;
    const merged = new MediaStream([...(newAudio ? [newAudio] : []), ...videoTracks]);
    this.localStream = merged;
    await this.replaceTrackAcrossPeers('audio', newAudio);
    this.broadcastMediaState();
    return merged;
  }

  getLocalStream(): MediaStream | null {
    return this.localStream;
  }

  setAudioMuted(muted: boolean): void {
    this.micMuted = muted;
    this.localStream?.getAudioTracks().forEach((t) => {
      t.enabled = !muted;
    });
    this.broadcastMediaState();
  }

  setVideoMuted(muted: boolean): void {
    this.camMuted = muted;
    this.localStream?.getVideoTracks().forEach((t) => {
      t.enabled = !muted;
    });
    this.broadcastMediaState();
  }

  private startStatsLoop(): void {
    if (this.statsTimer !== null) {
      window.clearInterval(this.statsTimer);
    }
    let prevBytesSent = 0;
    let prevSampleAt = Date.now();

    this.statsTimer = window.setInterval(async () => {
      if (this.destroyed) return;

      let totalBytesSent = 0;
      let bestRtt: number | null = null;
      let anyRelayed = false;
      let connectedCount = 0;

      for (const entry of this.peers.values()) {
        if (entry.pc.connectionState === 'connected') {
          connectedCount += 1;
        }
        try {
          const report = await entry.pc.getStats();
          report.forEach((stat) => {
            if (stat.type === 'outbound-rtp' && typeof stat.bytesSent === 'number') {
              totalBytesSent += stat.bytesSent;
            }
            if (stat.type === 'candidate-pair' && stat.state === 'succeeded') {
              if (typeof stat.currentRoundTripTime === 'number') {
                const ms = Math.round(stat.currentRoundTripTime * 1000);
                bestRtt = bestRtt === null ? ms : Math.min(bestRtt, ms);
              }
              const localCand = report.get(stat.localCandidateId) as { candidateType?: string } | undefined;
              const remoteCand = report.get(stat.remoteCandidateId) as { candidateType?: string } | undefined;
              const isRelayed = localCand?.candidateType === 'relay' || remoteCand?.candidateType === 'relay';
              entry.relayed = Boolean(isRelayed);
              if (isRelayed) anyRelayed = true;
            }
          });
        } catch {
          // ignore stats poll errors
        }
      }

      const now = Date.now();
      const dtSec = Math.max(0.5, (now - prevSampleAt) / 1000);
      const kbps = Math.round((Math.max(0, totalBytesSent - prevBytesSent) * 8) / dtSec / 1000);
      prevBytesSent = totalBytesSent;
      prevSampleAt = now;

      if (connectedCount > 0) {
        this.emitStats({
          state: anyRelayed ? 'relay-active' : 'connected',
          relayed: anyRelayed,
          rttMs: bestRtt,
          lossRate: null,
          outgoingKbps: kbps,
          statusLabel: anyRelayed
            ? connectedCount > 1
              ? `Relay · ${connectedCount + 1} devices`
              : 'Encrypted Relay Active'
            : connectedCount > 1
            ? `${connectedCount + 1} devices connected`
            : 'Connected',
          connectedPeerCount: connectedCount,
        });
      }
    }, 1500);
  }

  async stop(): Promise<void> {
    if (this.startParams && !this.destroyed) {
      const targets = this.getTargetPeerIds();
      if (targets.length > 0) {
        this.dispatchSignal({
          targetIds: targets,
          kind: 'leave',
        });
      }
    }
    this.destroyed = true;
    if (this.wsUnsub) {
      this.wsUnsub();
      this.wsUnsub = null;
    }
    if (this.fsSignalsUnsub) {
      this.fsSignalsUnsub();
      this.fsSignalsUnsub = null;
    }
    this.seenSignalIds.clear();
    if (this.statsTimer !== null) {
      window.clearInterval(this.statsTimer);
      this.statsTimer = null;
    }
    for (const entry of this.peers.values()) {
      if (entry.escalateTimer !== null) {
        window.clearTimeout(entry.escalateTimer);
      }
      try {
        entry.pc.close();
      } catch {
        // ignore
      }
    }
    this.peers.clear();
    if (this.localStream) {
      this.localStream.getTracks().forEach((t) => t.stop());
    }
    this.localStream = null;
  }
}
