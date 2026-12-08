export interface EmojiSegment {
  type: 'text' | 'emoji';
  value: string;
}

/**
 * Maps any Unicode emoji grapheme cluster to Apple Color Emoji PNG artwork
 * served from emoji-datasource-apple@15.1.2.
 */
export function emojiToApplePngUrl(emoji: string, stripFe0f = false): string {
  const codes = Array.from(emoji)
    .map((ch) => ch.codePointAt(0)?.toString(16).toLowerCase())
    .filter((hex): hex is string => Boolean(hex))
    .filter((hex) => (!stripFe0f ? true : hex !== 'fe0f'));
  if (codes.length === 0) return '';
  return `https://cdn.jsdelivr.net/npm/emoji-datasource-apple@15.1.2/img/apple/64/${codes.join('-')}.png`;
}

/**
 * Maps any Unicode emoji grapheme cluster to Google Noto Animated Emoji WebP
 * (with automatic fallback to Apple Color Emoji PNG & native glyph when unavailable).
 */
export function emojiToAnimatedWebpUrl(emoji: string): string {
  const codes = Array.from(emoji)
    .map((ch) => ch.codePointAt(0)?.toString(16).toLowerCase())
    .filter((hex): hex is string => Boolean(hex) && hex !== 'fe0f');
  if (codes.length === 0) return '';
  return `https://fonts.gstatic.com/s/e/notoemoji/latest/${codes.join('_')}/512.webp`;
}

const KEYCAP_RE = /^[#*0-9]\uFE0F?\u20E3$/;
const REGIONAL_FLAG_RE = /^[\u{1F1E6}-\u{1F1FF}]{2}$/u;
const PICTOGRAPHIC_RE = /\p{Extended_Pictographic}/u;

/**
 * Returns true if a single grapheme cluster represents a visual emoji
 * (excludes plain digits, #, *, punctuation).
 */
export function isEmojiGrapheme(grapheme: string): boolean {
  if (!grapheme) return false;
  if (KEYCAP_RE.test(grapheme)) return true;
  if (REGIONAL_FLAG_RE.test(grapheme)) return true;
  return PICTOGRAPHIC_RE.test(grapheme);
}

let cachedSegmenter: Intl.Segmenter | null | undefined;

function getGraphemeSegmenter(): Intl.Segmenter | null {
  if (cachedSegmenter !== undefined) return cachedSegmenter;
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    cachedSegmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  } else {
    cachedSegmenter = null;
  }
  return cachedSegmenter;
}

const FALLBACK_EMOJI_RUN_RE =
  /([#*0-9]\uFE0F?\u20E3|[\u{1F1E6}-\u{1F1FF}]{2}|(?:\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*))/gu;

/**
 * Splits arbitrary text (including Android Gboard / desktop native emojis)
 * into clean text and emoji runs so every platform renders identical Apple iOS glyphs.
 */
export function splitTextWithEmojis(input: string): EmojiSegment[] {
  if (!input) return [];

  const segmenter = getGraphemeSegmenter();
  if (segmenter) {
    const out: EmojiSegment[] = [];
    let textBuffer = '';

    for (const part of segmenter.segment(input)) {
      const g = part.segment;
      if (isEmojiGrapheme(g)) {
        if (textBuffer) {
          out.push({ type: 'text', value: textBuffer });
          textBuffer = '';
        }
        out.push({ type: 'emoji', value: g });
      } else {
        textBuffer += g;
      }
    }
    if (textBuffer) {
      out.push({ type: 'text', value: textBuffer });
    }
    return out;
  }

  // Fallback for environments lacking Intl.Segmenter
  const out: EmojiSegment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  FALLBACK_EMOJI_RUN_RE.lastIndex = 0;

  while ((match = FALLBACK_EMOJI_RUN_RE.exec(input)) !== null) {
    if (match.index > lastIndex) {
      out.push({ type: 'text', value: input.slice(lastIndex, match.index) });
    }
    out.push({ type: 'emoji', value: match[0] });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < input.length) {
    out.push({ type: 'text', value: input.slice(lastIndex) });
  }

  return out;
}

/**
 * Returns true if the message contains only emojis (1 to 3) and optional whitespace
 * so we can render a crisp jumbo Apple emoji bubble like iOS Messages / WhatsApp.
 */
export function isJumboEmojiOnly(input: string): boolean {
  const trimmed = input.trim();
  if (!trimmed) return false;
  const parts = splitTextWithEmojis(trimmed);
  let emojiCount = 0;
  for (const part of parts) {
    if (part.type === 'emoji') {
      emojiCount += 1;
    } else if (part.value.trim().length > 0) {
      return false;
    }
  }
  return emojiCount >= 1 && emojiCount <= 3;
}
