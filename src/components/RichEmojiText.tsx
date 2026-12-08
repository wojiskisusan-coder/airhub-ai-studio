import React from 'react';
import { emojiToApplePngUrl, isJumboEmojiOnly, splitTextWithEmojis } from '../lib/iosEmoji';

export const IosEmojiImg: React.FC<{
  emoji: string;
  className?: string;
  title?: string;
}> = ({ emoji, className = 'w-[1.25em] h-[1.25em]', title }) => {
  const [stage, setStage] = React.useState<0 | 1 | 2>(0);

  if (stage === 2) {
    return (
      <span className="inline-block align-baseline select-text" aria-label={title || emoji}>
        {emoji}
      </span>
    );
  }

  return (
    <img
      src={emojiToApplePngUrl(emoji, stage === 1)}
      alt={emoji}
      title={title}
      draggable={false}
      referrerPolicy="no-referrer"
      onError={() => setStage((s) => (s === 0 ? 1 : 2))}
      className={`inline-block align-[-0.22em] mx-[0.5px] object-contain select-none ${className}`}
    />
  );
};

interface RichEmojiTextProps {
  text: string;
  className?: string;
  emojiClassName?: string;
  allowJumbo?: boolean;
  linkify?: boolean;
}

const URL_RE = /(https?:\/\/[^\s<>()]+)/g;

function renderLinkedTextChunk(chunk: string, keyPrefix: string, linkify: boolean) {
  if (!linkify) return chunk;
  const parts = chunk.split(URL_RE);
  if (parts.length <= 1) return chunk;

  return parts.map((part, idx) => {
    if (!/^https?:\/\//i.test(part)) {
      return <React.Fragment key={`${keyPrefix}-t-${idx}`}>{part}</React.Fragment>;
    }
    return (
      <a
        key={`${keyPrefix}-u-${idx}`}
        href={part}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        className="underline decoration-current/60 underline-offset-2 hover:opacity-80 break-all"
      >
        {part}
      </a>
    );
  });
}

export const RichEmojiText: React.FC<RichEmojiTextProps> = ({
  text,
  className = '',
  emojiClassName,
  allowJumbo = false,
  linkify = true,
}) => {
  if (!text) return null;

  const jumbo = allowJumbo && isJumboEmojiOnly(text);
  const resolvedEmojiClass =
    emojiClassName ||
    (jumbo ? 'w-9 h-9 align-middle mx-0.5' : 'w-[1.24em] h-[1.24em] align-[-0.22em]');

  const segments = splitTextWithEmojis(text);

  return (
    <span className={className}>
      {segments.map((seg, idx) =>
        seg.type === 'emoji' ? (
          <IosEmojiImg key={`em-${idx}`} emoji={seg.value} className={resolvedEmojiClass} />
        ) : (
          <React.Fragment key={`tx-${idx}`}>
            {renderLinkedTextChunk(seg.value, `c-${idx}`, linkify)}
          </React.Fragment>
        )
      )}
    </span>
  );
};
