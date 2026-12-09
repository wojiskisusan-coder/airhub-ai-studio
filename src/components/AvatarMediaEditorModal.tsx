import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Circle,
  Film,
  Image as ImageIcon,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Scissors,
  Square,
  ZoomIn,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  AvatarCropTransform,
  isLikelyAvatarMediaFile,
  isLikelyAvatarVideoFile,
  MAX_AVATAR_FILE_BYTES,
  MAX_AVATAR_VIDEO_DURATION_SEC,
  renderCroppedImageAvatar,
  renderCroppedVideoAvatar,
  uploadProcessedAvatarMedia,
} from '../lib/avatarMedia';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from './ui/dialog';
import { Label } from './ui/label';

interface AvatarMediaEditorModalProps {
  open: boolean;
  file: File | null;
  title?: string;
  defaultMask?: 'circle' | 'square';
  onOpenChange: (open: boolean) => void;
  onComplete: (avatarUrl: string) => Promise<void> | void;
}

const VIEWPORT_PX = 256;

export const AvatarMediaEditorModal: React.FC<AvatarMediaEditorModalProps> = ({
  open,
  file,
  title = 'Frame & Trim Avatar',
  defaultMask = 'circle',
  onOpenChange,
  onComplete,
}) => {
  const [objectUrl, setObjectUrl] = useState<string>('');
  const [isVideo, setIsVideo] = useState(false);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({ w: 256, h: 256 });
  const [maskShape, setMaskShape] = useState<'circle' | 'square'>(defaultMask);
  const [zoom, setZoom] = useState(1);
  const [panX, setPanX] = useState(0);
  const [panY, setPanY] = useState(0);

  // Video 5s loop trim state
  const [videoDurationSec, setVideoDurationSec] = useState(0);
  const [trimStartSec, setTrimStartSec] = useState(0);
  const [trimLengthSec, setTrimLengthSec] = useState(MAX_AVATAR_VIDEO_DURATION_SEC);
  const [isPlaying, setIsPlaying] = useState(true);
  const [processingPct, setProcessingPct] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startPanX: number;
    startPanY: number;
  } | null>(null);

  useEffect(() => {
    setMaskShape(defaultMask);
  }, [defaultMask]);

  useEffect(() => {
    if (!open || !file) {
      setObjectUrl('');
      setErrorMsg(null);
      setProcessingPct(null);
      return;
    }

    if (!isLikelyAvatarMediaFile(file)) {
      setErrorMsg('Please choose a valid image or video file (PNG, JPG, WebP, GIF, MP4, WebM, MOV).');
      return;
    }
    if (file.size > MAX_AVATAR_FILE_BYTES) {
      setErrorMsg('Media file must be 100 MB or smaller.');
      return;
    }

    setErrorMsg(null);
    setZoom(1);
    setPanX(0);
    setPanY(0);
    setTrimStartSec(0);
    setTrimLengthSec(MAX_AVATAR_VIDEO_DURATION_SEC);
    setVideoDurationSec(0);
    setIsPlaying(true);

    const videoMode = isLikelyAvatarVideoFile(file);
    setIsVideo(videoMode);
    const url = URL.createObjectURL(file);
    setObjectUrl(url);

    return () => {
      URL.revokeObjectURL(url);
    };
  }, [open, file]);

  const mediaDimensions = useMemo(() => {
    const aspect = Math.max(0.05, naturalSize.w / Math.max(1, naturalSize.h));
    const baseW = aspect >= 1 ? VIEWPORT_PX * aspect : VIEWPORT_PX;
    const baseH = aspect >= 1 ? VIEWPORT_PX : VIEWPORT_PX / aspect;
    const renderedW = baseW * zoom;
    const renderedH = baseH * zoom;
    const maxPanX = Math.max(0, (renderedW - VIEWPORT_PX) / (2 * VIEWPORT_PX));
    const maxPanY = Math.max(0, (renderedH - VIEWPORT_PX) / (2 * VIEWPORT_PX));
    return { renderedW, renderedH, maxPanX, maxPanY };
  }, [naturalSize.w, naturalSize.h, zoom]);

  const clampPan = (nextX: number, nextY: number) => ({
    x: Math.max(-mediaDimensions.maxPanX, Math.min(mediaDimensions.maxPanX, nextX)),
    y: Math.max(-mediaDimensions.maxPanY, Math.min(mediaDimensions.maxPanY, nextY)),
  });

  // Re-clamp pan whenever zoom changes
  useEffect(() => {
    const clamped = clampPan(panX, panY);
    if (Math.abs(clamped.x - panX) > 0.0001 || Math.abs(clamped.y - panY) > 0.0001) {
      setPanX(clamped.x);
      setPanY(clamped.y);
    }
  }, [zoom, mediaDimensions.maxPanX, mediaDimensions.maxPanY]);

  const trimEndSec = useMemo(() => {
    if (!videoDurationSec) return Math.min(MAX_AVATAR_VIDEO_DURATION_SEC, trimLengthSec);
    return Math.min(videoDurationSec, trimStartSec + Math.min(MAX_AVATAR_VIDEO_DURATION_SEC, trimLengthSec));
  }, [videoDurationSec, trimStartSec, trimLengthSec]);

  // Keep video preview looping strictly inside the selected <= 5s window
  useEffect(() => {
    const vid = videoRef.current;
    if (!isVideo || !vid) return;

    const handleTimeUpdate = () => {
      if (vid.currentTime < trimStartSec || vid.currentTime >= trimEndSec) {
        vid.currentTime = trimStartSec;
      }
    };
    vid.addEventListener('timeupdate', handleTimeUpdate);
    return () => vid.removeEventListener('timeupdate', handleTimeUpdate);
  }, [isVideo, trimStartSec, trimEndSec]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (processingPct !== null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPanX: panX,
      startPanY: panY,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || !drag.active || drag.pointerId !== e.pointerId) return;
    const dxNorm = (e.clientX - drag.startClientX) / VIEWPORT_PX;
    const dyNorm = (e.clientY - drag.startClientY) / VIEWPORT_PX;
    const clamped = clampPan(drag.startPanX + dxNorm, drag.startPanY + dyNorm);
    setPanX(clamped.x);
    setPanY(clamped.y);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStateRef.current?.pointerId === e.pointerId) {
      dragStateRef.current = null;
    }
  };

  const handleTogglePlay = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      void vid.play().catch(() => {});
      setIsPlaying(true);
    } else {
      vid.pause();
      setIsPlaying(false);
    }
  };

  const handleApply = async () => {
    if (!file || !objectUrl || errorMsg) return;
    const crop: AvatarCropTransform = { zoom, panX, panY, maskShape };
    setProcessingPct(1);
    try {
      let avatarUrl = '';
      if (isVideo) {
        const rendered = await renderCroppedVideoAvatar({
          sourceUrl: objectUrl,
          originalFile: file,
          startSec: trimStartSec,
          endSec: trimEndSec,
          crop,
          outputSize: 360,
          onProgress: (pct) => setProcessingPct(Math.round(pct * 0.65)),
        });
        avatarUrl = await uploadProcessedAvatarMedia({
          blob: rendered.blob,
          mimeType: rendered.mimeType,
          isVideo: true,
          posterDataUrl: rendered.posterDataUrl,
          fileName: file.name,
          onProgress: (pct) => setProcessingPct(65 + Math.round(pct * 0.35)),
        });
      } else {
        setProcessingPct(35);
        const rendered = await renderCroppedImageAvatar({
          sourceUrl: objectUrl,
          crop,
          outputSize: 512,
        });
        avatarUrl = await uploadProcessedAvatarMedia({
          blob: rendered.blob,
          mimeType: rendered.mimeType,
          isVideo: false,
          compactDataUrl: rendered.dataUrl,
          fileName: file.name,
          onProgress: (pct) => setProcessingPct(35 + Math.round(pct * 0.65)),
        });
      }

      await onComplete(avatarUrl);
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save avatar');
    } finally {
      setProcessingPct(null);
    }
  };

  const fileSizeMb = file ? (file.size / (1024 * 1024)).toFixed(1) : '0.0';
  const maxStartSec = Math.max(0, videoDurationSec - Math.min(videoDurationSec || 5, trimLengthSec));

  return (
    <Dialog open={open} onOpenChange={(next) => processingPct === null && onOpenChange(next)}>
      <DialogContent className="max-w-md bg-card border-border">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            {isVideo ? (
              <Film className="w-4 h-4 text-primary shrink-0" />
            ) : (
              <ImageIcon className="w-4 h-4 text-primary shrink-0" />
            )}
            <span>{title}</span>
          </DialogTitle>
        </DialogHeader>

        {errorMsg ? (
          <div className="rounded-2xl border border-destructive/40 bg-destructive/10 p-4 text-xs text-destructive space-y-3">
            <p>{errorMsg}</p>
            <Button size="sm" variant="outline" onClick={() => onOpenChange(false)}>
              Close
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Cropper & Live Preview Viewport */}
            <div className="flex flex-col items-center gap-2.5">
              <div
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className="relative overflow-hidden bg-black/90 select-none touch-none cursor-grab active:cursor-grabbing border border-border shadow-inner"
                style={{ width: VIEWPORT_PX, height: VIEWPORT_PX, borderRadius: 18 }}
              >
                {objectUrl && !isVideo && (
                  <img
                    src={objectUrl}
                    alt="Avatar crop preview"
                    draggable={false}
                    onLoad={(e) => {
                      const img = e.currentTarget;
                      setNaturalSize({
                        w: img.naturalWidth || 256,
                        h: img.naturalHeight || 256,
                      });
                    }}
                    className="pointer-events-none absolute max-w-none"
                    style={{
                      width: mediaDimensions.renderedW,
                      height: mediaDimensions.renderedH,
                      left: (VIEWPORT_PX - mediaDimensions.renderedW) / 2 + panX * VIEWPORT_PX,
                      top: (VIEWPORT_PX - mediaDimensions.renderedH) / 2 + panY * VIEWPORT_PX,
                    }}
                  />
                )}

                {objectUrl && isVideo && (
                  <video
                    ref={videoRef}
                    src={objectUrl}
                    autoPlay
                    muted
                    loop
                    playsInline
                    onLoadedMetadata={(e) => {
                      const vid = e.currentTarget;
                      setNaturalSize({
                        w: vid.videoWidth || 256,
                        h: vid.videoHeight || 256,
                      });
                      const dur = Number.isFinite(vid.duration) ? vid.duration : 5;
                      setVideoDurationSec(dur);
                      setTrimLengthSec(Math.min(MAX_AVATAR_VIDEO_DURATION_SEC, Math.max(0.5, dur)));
                    }}
                    className="pointer-events-none absolute max-w-none"
                    style={{
                      width: mediaDimensions.renderedW,
                      height: mediaDimensions.renderedH,
                      left: (VIEWPORT_PX - mediaDimensions.renderedW) / 2 + panX * VIEWPORT_PX,
                      top: (VIEWPORT_PX - mediaDimensions.renderedH) / 2 + panY * VIEWPORT_PX,
                    }}
                  />
                )}

                {/* Aspect Mask Overlay (Circular or Rounded Square) */}
                <div
                  className={`pointer-events-none absolute inset-0 border-2 border-white/85 transition-all ${
                    maskShape === 'circle' ? 'rounded-full' : 'rounded-2xl'
                  }`}
                  style={{
                    boxShadow: '0 0 0 999px rgba(0, 0, 0, 0.52)',
                  }}
                />
              </div>

              <div className="flex items-center justify-between w-full max-w-[280px] text-[11px] text-muted-foreground">
                <span>Drag to pan · {fileSizeMb} MB</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setMaskShape('circle')}
                    className={`px-2 py-1 rounded-md flex items-center gap-1 cursor-pointer transition-colors ${
                      maskShape === 'circle'
                        ? 'bg-primary text-primary-foreground font-semibold'
                        : 'bg-secondary/70 hover:bg-secondary'
                    }`}
                  >
                    <Circle className="w-3 h-3" /> Circle
                  </button>
                  <button
                    type="button"
                    onClick={() => setMaskShape('square')}
                    className={`px-2 py-1 rounded-md flex items-center gap-1 cursor-pointer transition-colors ${
                      maskShape === 'square'
                        ? 'bg-primary text-primary-foreground font-semibold'
                        : 'bg-secondary/70 hover:bg-secondary'
                    }`}
                  >
                    <Square className="w-3 h-3" /> Square
                  </button>
                </div>
              </div>
            </div>

            {/* Zoom Controls */}
            <div className="rounded-2xl bg-secondary/45 border border-border/70 p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <Label className="text-xs flex items-center gap-1.5">
                  <ZoomIn className="w-3.5 h-3.5 text-primary" />
                  <span>Zoom</span>
                </Label>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono tabular-nums text-muted-foreground">
                    {zoom.toFixed(2)}×
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setZoom(1);
                      setPanX(0);
                      setPanY(0);
                    }}
                    className="text-[11px] text-primary hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" /> Reset
                  </button>
                </div>
              </div>
              <input
                type="range"
                min={1}
                max={3}
                step={0.02}
                value={zoom}
                onChange={(e) => setZoom(Number(e.target.value))}
                disabled={processingPct !== null}
                className="w-full accent-primary cursor-pointer"
              />
            </div>

            {/* 5-Second Animated Video Trim Controls */}
            {isVideo && (
              <div className="rounded-2xl bg-secondary/45 border border-border/70 p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-semibold">
                    <Scissors className="w-3.5 h-3.5 text-primary" />
                    <span>5-Second Animated Loop</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
                      {trimStartSec.toFixed(1)}s – {trimEndSec.toFixed(1)}s ({(trimEndSec - trimStartSec).toFixed(1)}s)
                    </span>
                    <button
                      type="button"
                      onClick={handleTogglePlay}
                      className="w-6 h-6 rounded-full bg-primary/15 text-primary grid place-items-center cursor-pointer hover:bg-primary/25"
                      title={isPlaying ? 'Pause' : 'Play'}
                    >
                      {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                    </button>
                  </div>
                </div>

                {videoDurationSec > 0.5 && maxStartSec > 0.05 && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                      <span>Clip Start</span>
                      <span className="tabular-nums">{trimStartSec.toFixed(1)}s</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={Number(maxStartSec.toFixed(2))}
                      step={0.1}
                      value={trimStartSec}
                      disabled={processingPct !== null}
                      onChange={(e) => {
                        const nextStart = Number(e.target.value);
                        setTrimStartSec(nextStart);
                        if (videoRef.current) {
                          videoRef.current.currentTime = nextStart;
                        }
                      }}
                      className="w-full accent-primary cursor-pointer"
                    />
                  </div>
                )}

                {videoDurationSec > 1 && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                      <span>Loop Length (max 5s)</span>
                      <span className="tabular-nums">
                        {Math.min(MAX_AVATAR_VIDEO_DURATION_SEC, trimLengthSec).toFixed(1)}s
                      </span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={Math.min(MAX_AVATAR_VIDEO_DURATION_SEC, Math.max(1, videoDurationSec))}
                      step={0.1}
                      value={Math.min(MAX_AVATAR_VIDEO_DURATION_SEC, trimLengthSec)}
                      disabled={processingPct !== null}
                      onChange={(e) => {
                        const nextLen = Number(e.target.value);
                        setTrimLengthSec(nextLen);
                        if (videoDurationSec && trimStartSec + nextLen > videoDurationSec) {
                          setTrimStartSec(Math.max(0, videoDurationSec - nextLen));
                        }
                      }}
                      className="w-full accent-primary cursor-pointer"
                    />
                  </div>
                )}
              </div>
            )}

            {processingPct !== null && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>{isVideo ? 'Encoding & uploading 5s loop…' : 'Saving cropped avatar…'}</span>
                  <span className="tabular-nums font-semibold">{processingPct}%</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-secondary overflow-hidden">
                  <div
                    className="h-full bg-primary transition-all duration-200"
                    style={{ width: `${Math.max(5, processingPct)}%` }}
                  />
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                disabled={processingPct !== null}
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                disabled={processingPct !== null || !objectUrl}
                onClick={() => void handleApply()}
                className="bg-primary hover:bg-primary/90 text-primary-foreground"
              >
                {processingPct !== null && <Loader2 className="w-4 h-4 animate-spin mr-1.5" />}
                {isVideo ? 'Save 5s Video Avatar' : 'Save Cropped Photo'}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};
