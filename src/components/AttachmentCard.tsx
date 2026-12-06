import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Download,
  FileIcon,
  Loader2,
  Lock,
  Pause,
  Play,
  RefreshCw,
  X,
} from 'lucide-react';
import { AttachmentMeta } from '../types/chat';
import { getDecryptedAttachmentUrl } from '../lib/realtimeClient';
import { Button } from './ui/button';

interface AttachmentCardProps {
  attachment: AttachmentMeta;
  conversationId: string;
  messageId: string;
  isOwnMessage: boolean;
  senderName: string;
  aesKey: CryptoKey | null;
  keyTag?: string;
  collectionRoot?: 'conversations' | 'groups';
  onCancelUpload?: (attachmentId: string) => void;
  onPreviewImage?: (url: string, fileName: string) => void;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const AttachmentCard: React.FC<AttachmentCardProps> = ({
  attachment,
  conversationId,
  messageId,
  isOwnMessage,
  senderName,
  aesKey,
  keyTag,
  collectionRoot = 'conversations',
  onCancelUpload,
  onPreviewImage,
}) => {
  const [decryptedUrl, setDecryptedUrl] = useState<string | null>(null);
  const [decryptError, setDecryptError] = useState<string | null>(null);
  const [decrypting, setDecrypting] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [playing, setPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const isImage = attachment.mimeType.startsWith('image/');
  const isVideo = attachment.mimeType.startsWith('video/');
  const isAudio = attachment.mimeType.startsWith('audio/');

  const runDecrypt = useCallback(() => {
    if (
      attachment.status !== 'complete' ||
      !attachment.attachmentIv ||
      !aesKey
    ) {
      return () => {};
    }

    let cancelled = false;
    setDecrypting(true);
    setDecryptError(null);

    void getDecryptedAttachmentUrl({
      conversationId,
      messageId,
      fileUrl: attachment.fileUrl || 'firestore://chunks',
      aesKey,
      attachmentIv: attachment.attachmentIv,
      mimeType: attachment.mimeType,
      keyTag,
      collectionRoot,
    })
      .then((url) => {
        if (!cancelled) {
          setDecryptedUrl(url);
          setDecrypting(false);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          const code = err instanceof Error ? err.message : '';
          setDecryptError(
            code === 'FETCH_MISSING'
              ? 'Encrypted attachment data is unavailable or expired.'
              : 'Unable to decrypt file with current browser key.'
          );
          setDecrypting(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    attachment.status,
    attachment.fileUrl,
    attachment.attachmentIv,
    attachment.mimeType,
    conversationId,
    messageId,
    aesKey,
    keyTag,
    collectionRoot,
  ]);

  useEffect(() => {
    setDecryptedUrl(null);
    setDecryptError(null);
    return runDecrypt();
  }, [runDecrypt, retryCount]);

  const downloadFile = () => {
    if (!decryptedUrl) return;
    const a = document.createElement('a');
    a.href = decryptedUrl;
    a.download = attachment.fileName;
    a.click();
  };

  if (attachment.status === 'uploading') {
    const pct = Math.max(1, Math.min(99, attachment.progress));
    const roleLabel = isOwnMessage
      ? 'Sending encrypted file'
      : `Receiving from ${senderName.split(' ')[0]}`;

    return (
      <div className="w-full min-w-[230px] max-w-[300px] py-0.5" aria-live="polite">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin shrink-0 opacity-85" />
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold">{attachment.fileName}</p>
              <p className="text-[11px] opacity-80">
                {roleLabel} ·{' '}
                <span className="font-mono tabular-nums font-semibold">{pct}%</span>
              </p>
            </div>
          </div>

          {isOwnMessage && onCancelUpload && (
            <button
              type="button"
              onClick={() => onCancelUpload(attachment.id)}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-black/15 hover:bg-black/25 cursor-pointer"
              title="Cancel upload"
              aria-label="Cancel upload"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-black/20">
          <div
            className="h-full rounded-full bg-current opacity-90 transition-[width] duration-150 ease-out"
            style={{ width: `${pct}%` }}
            role="progressbar"
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
          />
        </div>

        <div className="mt-1.5 flex items-center justify-between gap-2 font-mono text-[10px] tabular-nums opacity-75">
          <span>
            {formatBytes(attachment.bytesTransferred)} / {formatBytes(attachment.totalBytes)}
          </span>
          <span>
            {attachment.speedBps ? `${formatBytes(attachment.speedBps)}/s` : 'Encrypting…'}
          </span>
        </div>
      </div>
    );
  }

  if (attachment.status === 'error') {
    return (
      <div className="flex items-center gap-2 py-0.5 text-xs">
        <AlertCircle className="h-4 w-4 shrink-0 text-destructive" />
        <div className="min-w-0">
          <p className="truncate font-medium">{attachment.fileName}</p>
          <p className="text-[11px] opacity-80">
            {attachment.errorMessage || 'Attachment transfer interrupted'}
          </p>
        </div>
      </div>
    );
  }

  const waitingForKey = !aesKey || !attachment.attachmentIv;

  if (decryptError) {
    return (
      <div className="flex items-center justify-between gap-2 text-xs py-0.5">
        <span className="flex items-center gap-1.5 opacity-80 truncate">
          <Lock className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{decryptError}</span>
        </span>
        <button
          type="button"
          onClick={() => setRetryCount((n) => n + 1)}
          className="inline-flex items-center gap-1 rounded bg-black/15 px-2 py-0.5 text-[11px] font-medium hover:bg-black/25 shrink-0 cursor-pointer"
        >
          <RefreshCw className="w-3 h-3" />
          Retry
        </button>
      </div>
    );
  }

  if (isImage) {
    return decryptedUrl ? (
      <div className="relative group">
        <button
          type="button"
          onClick={() => onPreviewImage?.(decryptedUrl, attachment.fileName)}
          className="block cursor-zoom-in"
        >
          <img
            src={decryptedUrl}
            alt={attachment.fileName}
            referrerPolicy="no-referrer"
            className="rounded-lg max-w-full max-h-72 object-cover"
          />
        </button>
        <Button
          type="button"
          size="icon"
          variant="secondary"
          className="absolute top-1.5 right-1.5 w-7 h-7 opacity-85"
          onClick={downloadFile}
          title="Download"
        >
          <Download className="w-3.5 h-3.5" />
        </Button>
      </div>
    ) : (
      <div className="text-xs opacity-75 flex items-center gap-1.5 py-0.5">
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
        <span>
          {waitingForKey ? 'Finalizing encrypted image…' : decrypting ? 'Decrypting image…' : 'Loading image…'}
        </span>
      </div>
    );
  }

  if (isVideo) {
    return decryptedUrl ? (
      <div className="relative group">
        <video src={decryptedUrl} controls className="rounded-lg max-w-full max-h-72" />
        <Button
          type="button"
          size="icon"
          variant="secondary"
          className="absolute top-1.5 right-1.5 w-7 h-7 opacity-85"
          onClick={downloadFile}
          title="Download"
        >
          <Download className="w-3.5 h-3.5" />
        </Button>
      </div>
    ) : (
      <div className="text-xs opacity-75 flex items-center gap-1.5 py-0.5">
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
        <span>
          {waitingForKey ? 'Finalizing encrypted video…' : 'Decrypting video…'}
        </span>
      </div>
    );
  }

  if (isAudio) {
    const waveHeights = [35, 65, 90, 50, 80, 100, 60, 40, 85, 70, 45, 75, 55, 40];
    return (
      <div className="flex items-center gap-2.5 min-w-[200px] max-w-[260px] py-0.5">
        <Button
          type="button"
          size="icon"
          variant={isOwnMessage ? 'secondary' : 'outline'}
          className="w-9 h-9 rounded-full shrink-0 active:scale-90 transition-transform"
          disabled={!decryptedUrl}
          onClick={() => {
            if (!audioRef.current) return;
            if (playing) {
              audioRef.current.pause();
            } else {
              void audioRef.current.play();
            }
          }}
        >
          {!decryptedUrl ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : playing ? (
            <Pause className="w-4 h-4" />
          ) : (
            <Play className="w-4 h-4 ml-0.5" />
          )}
        </Button>
        <div className="flex-1 min-w-0 space-y-1">
          <div className="flex items-center gap-[3px] h-4" aria-hidden="true">
            {waveHeights.map((h, i) => (
              <span
                key={i}
                className={`flex-1 rounded-full transition-all duration-200 ${
                  playing ? 'bg-current opacity-95 animate-pulse' : 'bg-current opacity-45'
                }`}
                style={{
                  height: `${h}%`,
                  animationDelay: playing ? `${i * 75}ms` : undefined,
                }}
              />
            ))}
          </div>
          <div className="text-[11px] font-medium opacity-80 truncate">
            {attachment.fileName.startsWith('voice-') ? 'Voice message' : attachment.fileName}
          </div>
        </div>
        {decryptedUrl && (
          <audio
            ref={audioRef}
            src={decryptedUrl}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
          />
        )}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2.5 min-w-[200px] py-0.5">
      <FileIcon className="w-6 h-6 opacity-80 shrink-0" />
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium truncate">{attachment.fileName}</div>
        <div className="text-[10px] opacity-70 font-mono tabular-nums">
          {formatBytes(attachment.totalBytes)} · E2EE
        </div>
      </div>
      <Button
        type="button"
        size="icon"
        variant={isOwnMessage ? 'secondary' : 'outline'}
        className="w-8 h-8 shrink-0"
        disabled={!decryptedUrl || decrypting}
        onClick={downloadFile}
        title={`Download ${attachment.fileName}`}
      >
        {decrypting || !decryptedUrl ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
        ) : (
          <Download className="w-4 h-4" />
        )}
      </Button>
    </div>
  );
};
