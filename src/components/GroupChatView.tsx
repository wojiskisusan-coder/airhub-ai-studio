import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  FileUp,
  Film,
  Globe,
  Image as ImageIcon,
  Info,
  Lock,
  Mic,
  Paperclip,
  Phone,
  Send,
  Square,
  Users,
  Video,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { DecryptedGroupMessage, GroupDoc, UserPublicProfile } from '../types/chat';
import { AirHubThemeId } from '../lib/chatThemes';
import { formatAppError } from '../lib/firebase';
import {
  joinPublicCommunity,
  realtimeClient,
  sendGroupAttachmentWithProgress,
  sendGroupTextMessage,
} from '../lib/realtimeClient';
import { AttachmentCard } from './AttachmentCard';
import { VerifiedBadge } from './VerifiedBadge';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import { Button } from './ui/button';
import { Input } from './ui/input';

interface GroupChatViewProps {
  currentUser: UserPublicProfile;
  group: GroupDoc;
  messages: DecryptedGroupMessage[];
  groupAesKey: CryptoKey | null;
  chatTheme: AirHubThemeId;
  allUsers: UserPublicProfile[];
  typingNames: string[];
  showInfoDrawer: boolean;
  onToggleInfoDrawer: () => void;
  onBack: () => void;
  onOptimisticMessage: (msg: DecryptedGroupMessage) => void;
  onLocalAttachmentProgress: (
    messageId: string,
    progress: number,
    bytesTransferred: number,
    speedBps: number
  ) => void;
  onLocalAttachmentError: (messageId: string, errorMessage: string) => void;
  onStartGroupCall: (mode: 'audio' | 'video') => void;
}

export const GroupChatView: React.FC<GroupChatViewProps> = ({
  currentUser,
  group,
  messages,
  groupAesKey,
  chatTheme,
  allUsers,
  typingNames,
  showInfoDrawer,
  onToggleInfoDrawer,
  onBack,
  onOptimisticMessage,
  onLocalAttachmentProgress,
  onLocalAttachmentError,
  onStartGroupCall,
}) => {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [joining, setJoining] = useState(false);
  const [lightbox, setLightbox] = useState<{ url: string; fileName: string } | null>(null);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const abortControllersRef = useRef<Map<string, AbortController>>(new Map());
  const typingStopTimerRef = useRef<number | null>(null);
  const lastTypingEmitRef = useRef<number>(0);

  const isMember = group.memberIds.includes(currentUser.uid);

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: 'smooth',
    });
  }, [messages.length, group.id, typingNames.length]);

  useEffect(() => {
    return () => {
      if (typingStopTimerRef.current) {
        window.clearTimeout(typingStopTimerRef.current);
      }
      if (group.memberIds.length > 0) {
        realtimeClient.send('typing:state', {
          targetId: null,
          targetIds: group.memberIds,
          groupId: group.id,
        });
      }
    };
  }, [group.id, group.memberIds]);

  const handleType = (val: string) => {
    setText(val);
    if (!isMember) return;
    if (typingStopTimerRef.current) {
      window.clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = null;
    }

    if (val.trim().length > 0) {
      const now = Date.now();
      if (now - lastTypingEmitRef.current > 1000) {
        lastTypingEmitRef.current = now;
        realtimeClient.send('typing:state', {
          targetId: group.id,
          targetIds: group.memberIds,
          groupId: group.id,
        });
      }
      typingStopTimerRef.current = window.setTimeout(() => {
        lastTypingEmitRef.current = 0;
        realtimeClient.send('typing:state', {
          targetId: null,
          targetIds: group.memberIds,
          groupId: group.id,
        });
      }, 2600);
    } else {
      lastTypingEmitRef.current = 0;
      realtimeClient.send('typing:state', {
        targetId: null,
        targetIds: group.memberIds,
        groupId: group.id,
      });
    }
  };

  const send = async () => {
    const t = text.trim();
    if (!t || sending || !isMember) return;
    setText('');
    setSending(true);
    if (typingStopTimerRef.current) {
      window.clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = null;
    }
    realtimeClient.send('typing:state', {
      targetId: null,
      targetIds: group.memberIds,
      groupId: group.id,
    });
    try {
      await sendGroupTextMessage({
        group,
        sender: currentUser,
        text: t,
      });
    } catch (err) {
      toast.error(formatAppError(err, 'Unable to send message'));
      setText(t);
    } finally {
      setSending(false);
    }
  };

  const sendFile = async (file: File) => {
    if (!isMember) return;
    const caption = text.trim();
    if (caption) setText('');
    const controller = new AbortController();
    let activeAttachmentId = '';
    try {
      await sendGroupAttachmentWithProgress({
        file,
        group,
        sender: currentUser,
        caption,
        signal: controller.signal,
        onOptimisticStart: (pendingMsg) => {
          activeAttachmentId = pendingMsg.attachment?.id || '';
          if (activeAttachmentId) {
            abortControllersRef.current.set(activeAttachmentId, controller);
          }
          onOptimisticMessage(pendingMsg);
        },
        onLocalProgress: onLocalAttachmentProgress,
        onLocalError: onLocalAttachmentError,
      });
    } catch (err) {
      toast.error(formatAppError(err, 'Upload failed'));
    } finally {
      if (activeAttachmentId) abortControllersRef.current.delete(activeAttachmentId);
    }
  };

  const handleCancelUpload = (attachmentId: string) => {
    const controller = abortControllersRef.current.get(attachmentId);
    if (controller) {
      controller.abort();
      abortControllersRef.current.delete(attachmentId);
    }
  };

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      recordedChunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) recordedChunksRef.current.push(e.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(recordedChunksRef.current, {
          type: rec.mimeType || 'audio/webm',
        });
        const file = new File([blob], `voice-${Date.now()}.webm`, {
          type: blob.type || 'audio/webm',
        });
        await sendFile(file);
      };
      rec.start();
      recorderRef.current = rec;
      setRecording(true);
    } catch {
      toast.error('Microphone unavailable');
    }
  };

  const stopRecording = () => {
    recorderRef.current?.stop();
    setRecording(false);
  };

  const handleJoin = async () => {
    setJoining(true);
    try {
      await joinPublicCommunity(group.id, currentUser.uid);
      toast.success(`Joined ${group.name}`);
    } catch (err) {
      toast.error(formatAppError(err, 'Unable to join community'));
    } finally {
      setJoining(false);
    }
  };

  const canCall = isMember && group.memberIds.length >= 2;

  return (
    <div
      data-chat-theme={chatTheme}
      className="relative flex-1 flex flex-col min-w-0 chat-surface h-full"
      onDragOver={(e) => {
        if (!isMember) return;
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragActive(false);
      }}
      onDrop={(e) => {
        if (!isMember) return;
        e.preventDefault();
        setDragActive(false);
        const files = Array.from(e.dataTransfer.files || []);
        for (const f of files) void sendFile(f);
      }}
    >
      {/* Header */}
      <header className="px-3 py-3 border-b border-border/70 liquid-glass flex items-center gap-2.5 text-foreground shrink-0">
        <Button
          size="icon"
          variant="ghost"
          className="md:hidden h-11 w-11 shrink-0"
          onClick={onBack}
          aria-label="Back"
        >
          <ArrowLeft className="w-5 h-5" />
        </Button>

        <Avatar className="w-10 h-10 ring-2 ring-primary/30 shrink-0">
          {group.photoUrl && <AvatarImage src={group.photoUrl} alt={group.name} />}
          <AvatarFallback
            className="text-white font-semibold"
            style={{ backgroundColor: group.accentColor }}
          >
            {group.name.charAt(0).toUpperCase()}
          </AvatarFallback>
        </Avatar>

        <div className="flex-1 min-w-0">
          <div className="font-semibold truncate flex items-center gap-1.5">
            <span className="truncate">{group.name}</span>
          </div>
          <div className="text-xs text-muted-foreground flex items-center gap-1.5 truncate">
            {group.isPublic ? (
              <Globe className="w-3 h-3 text-primary shrink-0" />
            ) : (
              <Lock className="w-3 h-3 text-primary shrink-0" />
            )}
            <span>
              {typingNames.length > 0
                ? `${typingNames[0]} typing…`
                : `${group.memberIds.length} member${group.memberIds.length === 1 ? '' : 's'}`}
            </span>
            {group.category && (
              <>
                <span>·</span>
                <span className="truncate">{group.category}</span>
              </>
            )}
          </div>
        </div>

        <Button
          size="icon"
          variant="ghost"
          className="h-11 w-11 shrink-0"
          disabled={!canCall}
          onClick={() => onStartGroupCall('audio')}
          title={canCall ? 'Start multi-device voice call' : 'Need at least 2 members to call'}
        >
          <Phone className="w-5 h-5" />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          className="h-11 w-11 shrink-0"
          disabled={!canCall}
          onClick={() => onStartGroupCall('video')}
          title={canCall ? 'Start multi-device video call' : 'Need at least 2 members to call'}
        >
          <Video className="w-5 h-5" />
        </Button>
        <Button
          size="icon"
          variant={showInfoDrawer ? 'secondary' : 'ghost'}
          className="h-11 w-11 shrink-0"
          onClick={onToggleInfoDrawer}
          title="Group details & members"
        >
          <Info className="w-5 h-5" />
        </Button>
      </header>

      {dragActive && (
        <div className="pointer-events-none absolute inset-4 z-20 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-primary bg-background/90 text-foreground backdrop-blur">
          <FileUp className="w-8 h-8 mb-2 text-primary" />
          <p className="font-semibold text-sm">Drop files to share encrypted with the group</p>
        </div>
      )}

      {!isMember ? (
        <div className="flex-1 grid place-items-center p-6 text-center">
          <div className="max-w-sm rounded-3xl liquid-glass-card p-6 space-y-4">
            <Avatar className="w-20 h-20 mx-auto ring-4 ring-primary/20">
              {group.photoUrl && <AvatarImage src={group.photoUrl} alt={group.name} />}
              <AvatarFallback
                className="text-2xl font-bold text-white"
                style={{ backgroundColor: group.accentColor }}
              >
                {group.name.charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <div>
              <h3 className="text-lg font-bold">{group.name}</h3>
              <p className="text-xs text-muted-foreground mt-1">
                {group.description || 'Public Community on AirHub'}
              </p>
              <p className="text-xs text-muted-foreground mt-2 flex items-center justify-center gap-1">
                <Users className="w-3.5 h-3.5" /> {group.memberIds.length} members
              </p>
            </div>
            <Button
              className="w-full h-11 gradient-brand text-primary-foreground"
              disabled={joining}
              onClick={() => void handleJoin()}
            >
              {joining ? 'Joining…' : 'Join Community to Chat & Call'}
            </Button>
          </div>
        </div>
      ) : (
        <>
          {/* Timeline */}
          <div
            ref={scrollRef}
            className="flex-1 overflow-y-auto scrollbar-thin px-3 py-4 space-y-1.5"
          >
            {messages.map((m, i) => {
              const mine = m.senderId === currentUser.uid;
              const prev = messages[i - 1];
              const grouped = prev && prev.senderId === m.senderId;
              const liveSender = allUsers.find((u) => u.uid === m.senderId);
              const badgeTier = liveSender?.verifiedBadge || m.senderBadge;
              const displaySender = liveSender?.displayName || m.senderName;

              return (
                <div
                  key={m.id}
                  className={`msg-enter flex ${mine ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    style={{
                      background: mine ? 'var(--bubble-out)' : 'var(--bubble-in)',
                      color: mine ? 'var(--bubble-out-foreground)' : 'var(--bubble-in-foreground)',
                    }}
                    className={`max-w-[82%] sm:max-w-[74%] px-3 py-2 rounded-2xl text-[15px] leading-snug shadow-sm ${
                      mine ? 'rounded-br-md' : 'rounded-bl-md border border-border/60'
                    } ${grouped ? 'mt-0.5' : 'mt-2'} ${
                      m.decryptionError ? 'italic opacity-75' : ''
                    }`}
                  >
                    {!mine && !grouped && (
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold mb-1 opacity-85">
                        <span>{displaySender}</span>
                        <VerifiedBadge tier={badgeTier} size="xs" />
                      </div>
                    )}

                    {m.text && <div>{m.text}</div>}

                    {m.attachment && (
                      <div className={m.text ? 'mt-2' : ''}>
                        <AttachmentCard
                          attachment={m.attachment}
                          conversationId={group.id}
                          messageId={m.id}
                          isOwnMessage={mine}
                          senderName={displaySender}
                          aesKey={groupAesKey}
                          keyTag={`grp:${group.id}`}
                          collectionRoot="groups"
                          onCancelUpload={handleCancelUpload}
                          onPreviewImage={(url, fileName) => setLightbox({ url, fileName })}
                        />
                      </div>
                    )}

                    <div
                      className={`text-[10px] mt-0.5 opacity-70 flex items-center gap-1 ${
                        mine ? 'justify-end' : ''
                      }`}
                    >
                      <span>
                        {new Date(m.createdAtMs).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                      {mine && <Check className="w-3.5 h-3.5 opacity-80" />}
                    </div>
                  </div>
                </div>
              );
            })}

            {typingNames.length > 0 && (
              <div
                className="flex items-center gap-2 px-3 py-2 w-fit rounded-2xl border border-border/60 text-xs text-muted-foreground"
                style={{ background: 'var(--bubble-in)' }}
              >
                <span className="flex items-center gap-1">
                  <span className="typing-dot" />
                  <span className="typing-dot" />
                  <span className="typing-dot" />
                </span>
                <span>{typingNames[0]}</span>
              </div>
            )}
          </div>

          {/* Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
            className="p-2.5 sm:p-3 border-t border-border/70 liquid-glass flex items-center gap-1 sm:gap-2 text-foreground shrink-0 pb-safe"
          >
            <input
              ref={imageInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void sendFile(f);
                e.target.value = '';
              }}
            />
            <input
              ref={videoInputRef}
              type="file"
              accept="video/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void sendFile(f);
                e.target.value = '';
              }}
            />
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                const files = Array.from(e.target.files || []);
                for (const f of files) void sendFile(f);
                e.target.value = '';
              }}
            />

            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-11 w-10 shrink-0"
              onClick={() => imageInputRef.current?.click()}
              title="Send image"
            >
              <ImageIcon className="w-5 h-5" />
            </Button>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-11 w-10 shrink-0"
              onClick={() => videoInputRef.current?.click()}
              title="Send video"
            >
              <Film className="w-5 h-5" />
            </Button>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-11 w-10 shrink-0"
              onClick={() => fileInputRef.current?.click()}
              title="Send file"
            >
              <Paperclip className="w-5 h-5" />
            </Button>

            {recording ? (
              <div className="flex-1 flex items-center gap-3 px-4 h-11 rounded-full bg-destructive/10 border border-destructive/30">
                <span className="recording-dot" />
                <span className="text-sm font-medium">Recording…</span>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  onClick={stopRecording}
                  className="ml-auto h-8 w-8"
                >
                  <Square className="w-4 h-4 text-destructive" />
                </Button>
              </div>
            ) : (
              <Input
                value={text}
                onChange={(e) => handleType(e.target.value)}
                placeholder={`Message ${group.name}…`}
                className="rounded-full bg-card/85 flex-1 h-11"
              />
            )}

            {text.trim() ? (
              <Button
                type="submit"
                size="icon"
                className="h-11 w-11 rounded-full gradient-brand text-primary-foreground shrink-0"
                disabled={sending}
              >
                <Send className="w-4 h-4" />
              </Button>
            ) : !recording ? (
              <Button
                type="button"
                size="icon"
                variant="ghost"
                onClick={() => void startRecording()}
                title="Record voice note"
                className="h-11 w-11 shrink-0"
              >
                <Mic className="w-5 h-5" />
              </Button>
            ) : null}
          </form>
        </>
      )}

      {lightbox && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-6"
          onClick={() => setLightbox(null)}
        >
          <div className="relative max-h-[90vh] max-w-4xl" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setLightbox(null)}
              className="absolute -top-10 right-0 flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
            <img
              src={lightbox.url}
              alt={lightbox.fileName}
              referrerPolicy="no-referrer"
              className="max-h-[82vh] rounded-lg object-contain"
            />
            <p className="mt-2 text-center text-xs text-white/80">{lightbox.fileName}</p>
          </div>
        </div>
      )}
    </div>
  );
};
