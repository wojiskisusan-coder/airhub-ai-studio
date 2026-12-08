import React from 'react';
import { motion } from 'motion/react';
import {
  emojiToAnimatedWebpUrl,
  emojiToApplePngUrl,
  isJumboEmojiOnly,
  splitTextWithEmojis,
} from '../lib/iosEmoji';

export const IosEmojiImg: React.FC<{
  emoji: string;
  className?: string;
  title?: string;
  animated?: boolean;
  jumbo?: boolean;
}> = ({ emoji, className = 'w-[1.25em] h-[1.25em]', title, animated = true, jumbo = false }) => {
  // Stage 0 = Noto Animated WebP, Stage 1 = Apple PNG, Stage 2 = Apple PNG (strip fe0f), Stage 3 = Native text glyph
  const [stage, setStage] = React.useState<0 | 1 | 2 | 3>(animated ? 0 : 1);

  React.useEffect(() => {
    setStage(animated ? 0 : 1);
  }, [emoji, animated]);

  if (stage === 3) {
    return (
      <span
        className={`inline-block align-baseline select-text ${jumbo ? 'text-4xl leading-none' : ''}`}
        aria-label={title || emoji}
      >
        {emoji}
      </span>
    );
  }

  const src =
    stage === 0
      ? emojiToAnimatedWebpUrl(emoji)
      : emojiToApplePngUrl(emoji, stage === 2);

  const imgEl = (
    <img
      src={src}
      alt={emoji}
      title={title}
      draggable={false}
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={() =>
        setStage((s) => (s === 0 ? 1 : s === 1 ? 2 : 3))
      }
      className={`inline-block align-[-0.22em] mx-[0.5px] object-contain select-none ${className}`}
    />
  );

  if (jumbo) {
    return (
      <motion.span
        initial={{ scale: 0.65, opacity: 0, rotate: -6 }}
        animate={{ scale: 1, opacity: 1, rotate: 0 }}
        whileHover={{ scale: 1.14, rotate: [0, -5, 5, 0] }}
        whileTap={{ scale: 0.9 }}
        transition={{ type: 'spring', stiffness: 420, damping: 18 }}
        className="inline-block cursor-pointer"
      >
        {imgEl}
      </motion.span>
    );
  }

  return imgEl;
};

interface RichEmojiTextProps {
  text: string;
  className?: string;
  emojiClassName?: string;
  allowJumbo?: boolean;
  linkify?: boolean;
  animated?: boolean;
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
  animated = true,
}) => {
  if (!text) return null;

  const jumbo = allowJumbo && isJumboEmojiOnly(text);
  const resolvedEmojiClass =
    emojiClassName ||
    (jumbo ? 'w-11 h-11 align-middle mx-0.5 drop-shadow-xs' : 'w-[1.28em] h-[1.28em] align-[-0.24em]');

  const segments = splitTextWithEmojis(text);

  return (
    <span className={className}>
      {segments.map((seg, idx) =>
        seg.type === 'emoji' ? (
          <IosEmojiImg
            key={`em-${idx}`}
            emoji={seg.value}
            className={resolvedEmojiClass}
            animated={animated}
            jumbo={jumbo}
          />
        ) : (
          <React.Fragment key={`tx-${idx}`}>
            {renderLinkedTextChunk(seg.value, `c-${idx}`, linkify)}
          </React.Fragment>
        )
      )}
    </span>
  );
};
