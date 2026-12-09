import {
  collection,
  doc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { auth, BLUEPRINT_LIMITS, db } from './firebase';
import { bytesToBase64, base64ToBytes } from './e2ee';
import { getRelayHttpUrl, hasExternalRelay, resolveMediaUrl } from './relayConfig';

export const MAX_AVATAR_FILE_BYTES = 100 * 1024 * 1024; // 100 MB
export const MAX_AVATAR_VIDEO_DURATION_SEC = 5;
const AVATAR_CHUNK_RAW_BYTES = 450 * 1024;

export interface ParsedAvatarMedia {
  rawSrc?: string;
  cleanSrc?: string;
  isVideo: boolean;
  isChunkedAvatar: boolean;
  mediaId?: string;
  mimeType?: string;
  posterUrl?: string;
}

const chunkObjectUrlCache = new Map<string, string>();
const chunkLoadInflight = new Map<string, Promise<string>>();

export function isLikelyAvatarImageFile(file: File): boolean {
  if (file.type && file.type.startsWith('image/')) return true;
  const lower = (file.name || '').toLowerCase();
  return /\.(png|jpe?g|webp|gif|bmp|avif|heic)$/.test(lower);
}

export function isLikelyAvatarVideoFile(file: File): boolean {
  if (file.type && file.type.startsWith('video/')) return true;
  const lower = (file.name || '').toLowerCase();
  return /\.(mp4|webm|mov|m4v|ogv)$/.test(lower);
}

export function isLikelyAvatarMediaFile(file: File): boolean {
  return isLikelyAvatarImageFile(file) || isLikelyAvatarVideoFile(file);
}

export function parseAvatarMediaUrl(src?: string): ParsedAvatarMedia {
  if (!src || typeof src !== 'string') {
    return { isVideo: false, isChunkedAvatar: false };
  }

  const hashIdx = src.indexOf('#');
  const basePart = hashIdx >= 0 ? src.slice(0, hashIdx) : src;
  const hashPart = hashIdx >= 0 ? src.slice(hashIdx + 1) : '';

  let hashType = '';
  let posterUrl: string | undefined;
  if (hashPart) {
    try {
      const hp = new URLSearchParams(hashPart);
      hashType = hp.get('type') || '';
      const rawPoster = hp.get('poster');
      if (rawPoster && rawPoster.startsWith('data:image/')) {
        posterUrl = rawPoster;
      }
    } catch {
      // ignore malformed fragment
    }
  }

  if (basePart.startsWith('airhub-avatar://')) {
    const afterScheme = basePart.slice('airhub-avatar://'.length);
    const qIdx = afterScheme.indexOf('?');
    const mediaId = (qIdx >= 0 ? afterScheme.slice(0, qIdx) : afterScheme).replace(/[^a-zA-Z0-9_-]/g, '');
    const qs = qIdx >= 0 ? new URLSearchParams(afterScheme.slice(qIdx + 1)) : null;
    const mimeType = qs?.get('mime') || 'video/webm';
    return {
      rawSrc: src,
      cleanSrc: basePart,
      isVideo: true,
      isChunkedAvatar: Boolean(mediaId),
      mediaId: mediaId || undefined,
      mimeType,
      posterUrl,
    };
  }

  const resolved = resolveMediaUrl(basePart) || basePart;
  const lowerBase = basePart.toLowerCase();
  const isVideo =
    hashType === 'video' ||
    lowerBase.startsWith('data:video/') ||
    /\.(mp4|webm|mov|m4v|ogv)(\?|$)/.test(lowerBase);

  return {
    rawSrc: src,
    cleanSrc: resolved,
    isVideo,
    isChunkedAvatar: false,
    posterUrl,
  };
}

export async function resolveChunkedAvatarUrl(
  mediaId: string,
  mimeType = 'video/webm'
): Promise<string> {
  const cacheKey = `${mediaId}:${mimeType}`;
  const cached = chunkObjectUrlCache.get(cacheKey);
  if (cached) return cached;

  const inflight = chunkLoadInflight.get(cacheKey);
  if (inflight) return inflight;

  const task = (async () => {
    const q = query(
      collection(db, 'avatarMedia', mediaId, 'chunks'),
      orderBy('index', 'asc')
    );
    const snap = await getDocs(q);
    if (snap.empty) {
      throw new Error('Animated avatar video chunks not found');
    }
    const parts: Uint8Array[] = [];
    let totalLen = 0;
    for (const d of snap.docs) {
      const data = d.data() as { dataBase64?: string };
      if (data.dataBase64) {
        const bytes = base64ToBytes(data.dataBase64);
        parts.push(bytes);
        totalLen += bytes.byteLength;
      }
    }
    const merged = new Uint8Array(totalLen);
    let offset = 0;
    for (const part of parts) {
      merged.set(part, offset);
      offset += part.byteLength;
    }
    const blob = new Blob([merged.buffer], { type: mimeType || 'video/webm' });
    const objectUrl = URL.createObjectURL(blob);
    chunkObjectUrlCache.set(cacheKey, objectUrl);
    return objectUrl;
  })().finally(() => {
    chunkLoadInflight.delete(cacheKey);
  });

  chunkLoadInflight.set(cacheKey, task);
  return task;
}

export interface AvatarCropTransform {
  zoom: number; // 1.0 - 3.0
  panX: number; // normalized fraction of viewport width
  panY: number; // normalized fraction of viewport height
  maskShape?: 'circle' | 'square';
}

function drawCroppedMediaFrame(
  ctx: CanvasRenderingContext2D,
  mediaEl: HTMLImageElement | HTMLVideoElement,
  naturalWidth: number,
  naturalHeight: number,
  outputSize: number,
  crop: AvatarCropTransform
): void {
  const aspect = Math.max(0.05, naturalWidth / Math.max(1, naturalHeight));
  const baseW = aspect >= 1 ? outputSize * aspect : outputSize;
  const baseH = aspect >= 1 ? outputSize : outputSize / aspect;
  const zoom = Math.max(1, Math.min(3.5, crop.zoom || 1));

  const drawW = baseW * zoom;
  const drawH = baseH * zoom;
  const drawX = (outputSize - drawW) / 2 + crop.panX * outputSize;
  const drawY = (outputSize - drawH) / 2 + crop.panY * outputSize;

  ctx.clearRect(0, 0, outputSize, outputSize);
  ctx.drawImage(mediaEl, drawX, drawY, drawW, drawH);
}

function encodeCanvasCompactDataUrl(
  canvas: HTMLCanvasElement,
  maxLength: number
): string {
  const mimes: Array<'image/webp' | 'image/jpeg'> = ['image/webp', 'image/jpeg'];
  const qualities = [0.9, 0.8, 0.68, 0.54, 0.4];
  for (const mime of mimes) {
    for (const q of qualities) {
      const dataUrl = canvas.toDataURL(mime, q);
      if (dataUrl.startsWith(`data:${mime}`) && dataUrl.length <= maxLength) {
        return dataUrl;
      }
    }
  }
  return canvas.toDataURL('image/jpeg', 0.4);
}

export async function renderCroppedImageAvatar(params: {
  sourceUrl: string;
  crop: AvatarCropTransform;
  outputSize?: number;
}): Promise<{ blob: Blob; dataUrl: string; mimeType: string }> {
  const outputSize = params.outputSize ?? 512;
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not decode image for cropping'));
    el.src = params.sourceUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = outputSize;
  canvas.height = outputSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }

  drawCroppedMediaFrame(
    ctx,
    img,
    img.naturalWidth || outputSize,
    img.naturalHeight || outputSize,
    outputSize,
    params.crop
  );

  const dataUrl = encodeCanvasCompactDataUrl(canvas, BLUEPRINT_LIMITS.AVATAR_URL_MAX);
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  return {
    blob,
    dataUrl,
    mimeType: blob.type || 'image/webp',
  };
}

function pickSupportedVideoRecorderMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
    'video/mp4',
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // try next
    }
  }
  return '';
}

export async function renderCroppedVideoAvatar(params: {
  sourceUrl: string;
  originalFile: File;
  startSec: number;
  endSec: number;
  crop: AvatarCropTransform;
  outputSize?: number;
  onProgress?: (pct: number) => void;
}): Promise<{ blob: Blob; mimeType: string; posterDataUrl: string }> {
  const outputSize = params.outputSize ?? 360;
  const durationClamped = Math.max(
    0.4,
    Math.min(MAX_AVATAR_VIDEO_DURATION_SEC, params.endSec - params.startSec)
  );
  const targetStart = Math.max(0, params.startSec);

  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.crossOrigin = 'anonymous';
  video.preload = 'auto';
  video.src = params.sourceUrl;

  await new Promise<void>((resolve, reject) => {
    const onLoaded = () => {
      cleanup();
      resolve();
    };
    const onErr = () => {
      cleanup();
      reject(new Error('Unable to load video for trimming and cropping'));
    };
    const cleanup = () => {
      video.removeEventListener('loadeddata', onLoaded);
      video.removeEventListener('error', onErr);
    };
    if (video.readyState >= 2) {
      resolve();
      return;
    }
    video.addEventListener('loadeddata', onLoaded);
    video.addEventListener('error', onErr);
  });

  // Seek cleanly to trimmed loop start
  await new Promise<void>((resolve) => {
    const onSeeked = () => {
      video.removeEventListener('seeked', onSeeked);
      resolve();
    };
    video.addEventListener('seeked', onSeeked);
    try {
      video.currentTime = targetStart;
    } catch {
      video.removeEventListener('seeked', onSeeked);
      resolve();
    }
    window.setTimeout(resolve, 600);
  });

  const canvas = document.createElement('canvas');
  canvas.width = outputSize;
  canvas.height = outputSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }

  const naturalW = video.videoWidth || outputSize;
  const naturalH = video.videoHeight || outputSize;
  drawCroppedMediaFrame(ctx, video, naturalW, naturalH, outputSize, params.crop);

  // Capture compact poster frame stored in avatar URL fragment for instant preview & fallback
  const posterCanvas = document.createElement('canvas');
  posterCanvas.width = 192;
  posterCanvas.height = 192;
  const posterCtx = posterCanvas.getContext('2d');
  let posterDataUrl = '';
  if (posterCtx) {
    drawCroppedMediaFrame(posterCtx, video, naturalW, naturalH, 192, params.crop);
    posterDataUrl = encodeCanvasCompactDataUrl(posterCanvas, 16_000);
  }

  const recorderMime = pickSupportedVideoRecorderMime();
  const canCapture =
    typeof canvas.captureStream === 'function' &&
    typeof MediaRecorder !== 'undefined' &&
    Boolean(recorderMime);

  if (!canCapture) {
    if (params.originalFile.size <= 12 * 1024 * 1024) {
      return {
        blob: params.originalFile,
        mimeType: params.originalFile.type || 'video/mp4',
        posterDataUrl,
      };
    }
    throw new Error('This browser does not support video avatar encoding. Try Chrome or Edge.');
  }

  const stream = canvas.captureStream(24);
  const chunks: BlobPart[] = [];
  const recorder = new MediaRecorder(stream, {
    mimeType: recorderMime,
    videoBitsPerSecond: 650_000,
  });

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) {
      chunks.push(ev.data);
    }
  };

  const recordingFinished = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => {
      const cleanMime = recorderMime.split(';')[0] || 'video/webm';
      resolve(new Blob(chunks, { type: cleanMime }));
    };
    recorder.onerror = () => reject(new Error('Video avatar encoding failed'));
  });

  let rafId = 0;
  let stopped = false;
  const startedAtMs = performance.now();
  const targetMs = durationClamped * 1000;

  recorder.start(250);
  await video.play().catch(() => {});

  const stopRecording = () => {
    if (stopped) return;
    stopped = true;
    if (rafId) cancelAnimationFrame(rafId);
    try {
      video.pause();
    } catch {
      // ignore
    }
    try {
      if (recorder.state !== 'inactive') {
        recorder.stop();
      }
    } catch {
      // ignore
    }
    stream.getTracks().forEach((t) => t.stop());
  };

  const pumpFrame = () => {
    if (stopped) return;
    const elapsedMs = performance.now() - startedAtMs;
    drawCroppedMediaFrame(ctx, video, naturalW, naturalH, outputSize, params.crop);
    params.onProgress?.(Math.min(95, Math.round((elapsedMs / targetMs) * 95)));

    if (elapsedMs >= targetMs || video.ended || video.currentTime >= targetStart + durationClamped) {
      stopRecording();
      return;
    }
    rafId = requestAnimationFrame(pumpFrame);
  };

  rafId = requestAnimationFrame(pumpFrame);
  window.setTimeout(stopRecording, targetMs + 120);

  const blob = await recordingFinished;
  params.onProgress?.(100);
  const baseMime = (blob.type || recorderMime).split(';')[0] || 'video/webm';
  return {
    blob,
    mimeType: baseMime,
    posterDataUrl,
  };
}

export async function uploadProcessedAvatarMedia(params: {
  blob: Blob;
  mimeType: string;
  isVideo: boolean;
  compactDataUrl?: string;
  posterDataUrl?: string;
  fileName?: string;
  onProgress?: (pct: number) => void;
}): Promise<string> {
  const { blob, mimeType, isVideo, compactDataUrl, posterDataUrl, fileName, onProgress } = params;
  const fragment =
    isVideo && posterDataUrl
      ? `#type=video&poster=${encodeURIComponent(posterDataUrl)}`
      : isVideo
      ? '#type=video'
      : '';

  // 1. Upload to external relay disk server when explicitly configured
  if (hasExternalRelay() && auth.currentUser) {
    try {
      const idToken = await auth.currentUser.getIdToken();
      const rawBuffer = await blob.arrayBuffer();
      const res = await fetch(getRelayHttpUrl('/api/avatars/raw'), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': mimeType,
          'x-file-name': (fileName || (isVideo ? 'avatar.webm' : 'avatar.webp')).slice(0, 120),
        },
        body: rawBuffer,
      });
      const ct = res.headers.get('content-type') || '';
      if (res.ok && ct.includes('application/json')) {
        const data = (await res.json()) as { avatarUrl?: string };
        if (data.avatarUrl) {
          onProgress?.(100);
          return `${data.avatarUrl}${fragment}`;
        }
      }
    } catch {
      // Fall back to Firestore/inline storage cleanly
    }
  }

  // 2. For cropped static images, keep compact HD data URL synced directly in Firestore
  if (!isVideo && compactDataUrl && compactDataUrl.length <= BLUEPRINT_LIMITS.AVATAR_URL_MAX) {
    onProgress?.(100);
    return compactDataUrl;
  }

  // 3. For very small videos (< 95 KB raw), inline data URL fits straight in Firestore profile fields
  if (isVideo && blob.size <= 95 * 1024) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const dataUrl = `data:${mimeType};base64,${bytesToBase64(bytes)}${fragment}`;
    if (dataUrl.length <= BLUEPRINT_LIMITS.AVATAR_URL_MAX) {
      onProgress?.(100);
      return dataUrl;
    }
  }

  // 4. For animated 5-second video avatars, store in /avatarMedia/{mediaId}/chunks/{chunkId}
  const uid = auth.currentUser?.uid;
  if (!uid) {
    // Guest offline/demo local fallback if unauthenticated
    return `${URL.createObjectURL(blob)}${fragment}`;
  }

  const rawBytes = new Uint8Array(await blob.arrayBuffer());
  const totalBytes = rawBytes.byteLength;
  const totalChunks = Math.max(1, Math.ceil(totalBytes / AVATAR_CHUNK_RAW_BYTES));
  const mediaId = `avm_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;

  await setDoc(doc(db, 'avatarMedia', mediaId), {
    id: mediaId,
    ownerId: uid,
    mimeType: mimeType.slice(0, 64),
    totalBytes,
    chunkCount: totalChunks,
    ...(posterDataUrl && posterDataUrl.length <= 95_000 ? { posterDataUrl } : {}),
    createdAt: serverTimestamp(),
  });

  for (let idx = 0; idx < totalChunks; idx += 1) {
    const start = idx * AVATAR_CHUNK_RAW_BYTES;
    const end = Math.min(totalBytes, start + AVATAR_CHUNK_RAW_BYTES);
    const slice = rawBytes.subarray(start, end);
    const chunkId = `chk_${String(idx).padStart(4, '0')}`;
    await setDoc(doc(db, 'avatarMedia', mediaId, 'chunks', chunkId), {
      id: chunkId,
      messageId: mediaId,
      index: idx,
      dataBase64: bytesToBase64(slice),
      createdAt: serverTimestamp(),
    });
    onProgress?.(Math.round(((idx + 1) / totalChunks) * 100));
  }

  // Warm local cache immediately so uploader sees video with zero latency
  const cacheKey = `${mediaId}:${mimeType}`;
  chunkObjectUrlCache.set(cacheKey, URL.createObjectURL(blob));

  return `airhub-avatar://${mediaId}?mime=${encodeURIComponent(mimeType)}${fragment}`;
}
