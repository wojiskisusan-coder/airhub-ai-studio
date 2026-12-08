import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  Clock,
  Coffee,
  Flag,
  Hash,
  Lightbulb,
  MapPin,
  PawPrint,
  Smile,
  User,
  X,
} from 'lucide-react';
import emojiGroupsRaw from 'unicode-emoji-json/data-by-group.json';
import { GIF_CATEGORIES, GifItem, searchGifs } from '../lib/gifLibrary';
import { emojiToAnimatedWebpUrl, emojiToApplePngUrl } from '../lib/iosEmoji';
import {
  AnimatedSearchPulseIcon,
  AnimatedSmileSparkIcon,
  AnimatedSparklesIcon,
} from './ui/AnimatedIcons';
import { ShimmerBlock } from './ui/Shimmer';

interface EmojiEntryRaw {
  emoji: string;
  skin_tone_support: boolean;
  name: string;
  slug: string;
}

interface EmojiGroupRaw {
  name: string;
  slug?: string;
  emojis: EmojiEntryRaw[];
}

const EMOJI_GROUPS = emojiGroupsRaw as EmojiGroupRaw[];

const SKIN_TONES = [
  { id: '', label: 'Default', swatch: '#FBBF24' },
  { id: '\u{1F3FB}', label: 'Light', swatch: '#F7D7C4' },
  { id: '\u{1F3FC}', label: 'Medium-Light', swatch: '#D8B094' },
  { id: '\u{1F3FD}', label: 'Medium', swatch: '#BB9167' },
  { id: '\u{1F3FE}', label: 'Medium-Dark', swatch: '#8E562E' },
  { id: '\u{1F3FF}', label: 'Dark', swatch: '#59331B' },
];

const GROUP_ICONS: Record<string, typeof Smile> = {
  Recent: Clock,
  'Smileys & Emotion': Smile,
  'People & Body': User,
  'Animals & Nature': PawPrint,
  'Food & Drink': Coffee,
  'Travel & Places': MapPin,
  Activities: Activity,
  Objects: Lightbulb,
  Symbols: Hash,
  Flags: Flag,
};

const RECENT_KEY = 'airhub_recent_emojis';
const SKIN_KEY = 'airhub_emoji_skin_tone';
const DEFAULT_RECENTS = ['👍', '❤️', '😂', '🔥', '👏', '🎉', '🙏', '✨', '💯', '🤝', '⚡', '😊', '🥹', '😍', '🤩', '🥳'];

function applySkinTone(emoji: string, supported: boolean, tone: string): string {
  if (!supported || !tone) return emoji;
  const firstCode = emoji.codePointAt(0);
  if (!firstCode) return emoji;
  const rest = emoji.slice(String.fromCodePoint(firstCode).length);
  if (rest.startsWith('\u200D')) {
    return `${String.fromCodePoint(firstCode)}${tone}${rest}`;
  }
  if (rest === '\uFE0F') {
    return `${String.fromCodePoint(firstCode)}${tone}`;
  }
  return `${emoji}${tone}`;
}

const IosEmojiGlyph: React.FC<{ emoji: string; label: string }> = ({ emoji, label }) => {
  const [stage, setStage] = useState<0 | 1 | 2 | 3>(0);
  if (stage === 3) {
    return (
      <span className="text-[23px] leading-none select-none" aria-label={label}>
        {emoji}
      </span>
    );
  }
  const src =
    stage === 0
      ? emojiToAnimatedWebpUrl(emoji)
      : emojiToApplePngUrl(emoji, stage === 2);
  return (
    <img
      src={src}
      alt={emoji}
      loading="lazy"
      draggable={false}
      referrerPolicy="no-referrer"
      onError={() => setStage((s) => (s === 0 ? 1 : s === 1 ? 2 : 3))}
      className="w-7 h-7 object-contain select-none pointer-events-none transition-transform duration-150 group-hover/em:scale-125"
    />
  );
};

interface ExpressionTrayProps {
  onSelectEmoji: (emoji: string) => void;
  onSelectGif: (gif: GifItem) => void;
  onClose: () => void;
}

export const ExpressionTray: React.FC<ExpressionTrayProps> = ({
  onSelectEmoji,
  onSelectGif,
  onClose,
}) => {
  const [mode, setMode] = useState<'emoji' | 'gif'>('emoji');
  const [emojiSearch, setEmojiSearch] = useState('');
  const [activeGroup, setActiveGroup] = useState<string>('Smileys & Emotion');
  const [skinToneOpen, setSkinToneOpen] = useState(false);
  const [skinTone, setSkinTone] = useState<string>(() => {
    try {
      return localStorage.getItem(SKIN_KEY) || '';
    } catch {
      return '';
    }
  });
  const [recentEmojis, setRecentEmojis] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(RECENT_KEY);
      const parsed = raw ? (JSON.parse(raw) as string[]) : null;
      return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_RECENTS;
    } catch {
      return DEFAULT_RECENTS;
    }
  });

  const [gifQuery, setGifQuery] = useState('');
  const [activeGifCategory, setActiveGifCategory] = useState('trending');
  const [gifItems, setGifItems] = useState<GifItem[]>([]);
  const [gifLoading, setGifLoading] = useState(false);

  useEffect(() => {
    if (mode !== 'gif') return;
    let cancelled = false;
    setGifLoading(true);
    const activeCatQuery =
      GIF_CATEGORIES.find((c) => c.id === activeGifCategory)?.query ?? '';
    const effectiveQuery = gifQuery.trim() || activeCatQuery;
    const timer = window.setTimeout(() => {
      void searchGifs(effectiveQuery).then((items) => {
        if (!cancelled) {
          setGifItems(items);
          setGifLoading(false);
        }
      });
    }, gifQuery.trim() ? 240 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [mode, gifQuery, activeGifCategory]);

  const handlePickEmoji = (emoji: string) => {
    onSelectEmoji(emoji);
    setRecentEmojis((prev) => {
      const next = [emoji, ...prev.filter((e) => e !== emoji)].slice(0, 24);
      try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota
      }
      return next;
    });
  };

  const handleChooseSkinTone = (tone: string) => {
    setSkinTone(tone);
    setSkinToneOpen(false);
    try {
      localStorage.setItem(SKIN_KEY, tone);
    } catch {
      // ignore
    }
  };

  const displayedEmojis = useMemo(() => {
    const q = emojiSearch.trim().toLowerCase();
    if (q) {
      const matches: EmojiEntryRaw[] = [];
      for (const grp of EMOJI_GROUPS) {
        for (const item of grp.emojis) {
          if (item.name.toLowerCase().includes(q) || item.slug.includes(q)) {
            matches.push(item);
            if (matches.length >= 160) break;
          }
        }
        if (matches.length >= 160) break;
      }
      return matches.map((item) => ({
        key: item.slug,
        char: applySkinTone(item.emoji, item.skin_tone_support, skinTone),
        name: item.name,
      }));
    }

    if (activeGroup === 'Recent') {
      return recentEmojis.map((char, idx) => ({
        key: `recent_${idx}_${char}`,
        char,
        name: 'Recent emoji',
      }));
    }

    const grp = EMOJI_GROUPS.find((g) => g.name === activeGroup) || EMOJI_GROUPS[0];
    return grp.emojis.map((item) => ({
      key: item.slug,
      char: applySkinTone(item.emoji, item.skin_tone_support, skinTone),
      name: item.name,
    }));
  }, [emojiSearch, activeGroup, recentEmojis, skinTone]);

  const categoryTabNames = ['Recent', ...EMOJI_GROUPS.map((g) => g.name)];

  return (
    <motion.div
      initial={{ opacity: 0, y: 14, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 10, scale: 0.985 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      className="relative z-20 mx-2 sm:mx-3 mb-1.5 rounded-3xl bg-card border border-border shadow-2xl overflow-hidden flex flex-col h-[340px] sm:h-[368px]"
    >
      {/* Top Search & Utility Header */}
      <div className="px-3 pt-2.5 pb-2 border-b border-border/70 flex items-center gap-2 shrink-0">
        <div className="relative flex-1 min-w-0">
          <AnimatedSearchPulseIcon className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={mode === 'emoji' ? emojiSearch : gifQuery}
            onChange={(e) =>
              mode === 'emoji'
                ? setEmojiSearch(e.target.value)
                : setGifQuery(e.target.value)
            }
            placeholder={
              mode === 'emoji'
                ? 'Search animated emojis…'
                : 'Search thousands of GIFs (funny, dance, wow…)'
            }
            className="w-full h-9 pl-9 pr-8 rounded-full bg-secondary/80 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
          />
          {(mode === 'emoji' ? emojiSearch : gifQuery) && (
            <button
              type="button"
              onClick={() => (mode === 'emoji' ? setEmojiSearch('') : setGifQuery(''))}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full hover:bg-background/60 grid place-items-center text-muted-foreground cursor-pointer"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {mode === 'emoji' && (
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setSkinToneOpen((v) => !v)}
              title="Emoji skin tone"
              className="h-9 px-2.5 rounded-full bg-secondary/80 hover:bg-secondary flex items-center gap-1.5 text-xs cursor-pointer active:scale-95 transition-transform"
            >
              <span
                className="w-3.5 h-3.5 rounded-full border border-black/15"
                style={{
                  backgroundColor:
                    SKIN_TONES.find((s) => s.id === skinTone)?.swatch || '#FBBF24',
                }}
              />
              <span className="hidden sm:inline text-[11px] font-medium text-muted-foreground">
                Tone
              </span>
            </button>
            {skinToneOpen && (
              <div className="absolute right-0 top-full mt-1.5 z-30 rounded-2xl bg-popover border border-border shadow-xl p-1.5 flex items-center gap-1">
                {SKIN_TONES.map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    title={s.label}
                    onClick={() => handleChooseSkinTone(s.id)}
                    className={`w-7 h-7 rounded-xl grid place-items-center cursor-pointer transition-transform active:scale-90 ${
                      skinTone === s.id ? 'bg-accent ring-2 ring-primary' : 'hover:bg-secondary'
                    }`}
                  >
                    <span
                      className="w-4 h-4 rounded-full border border-black/15"
                      style={{ backgroundColor: s.swatch }}
                    />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          className="w-9 h-9 rounded-full hover:bg-secondary grid place-items-center text-muted-foreground hover:text-foreground shrink-0 cursor-pointer active:scale-90 transition-transform"
          aria-label="Close picker"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Category Strip */}
      {mode === 'emoji' && !emojiSearch.trim() && (
        <div className="px-2 py-1.5 border-b border-border/50 flex items-center gap-1 overflow-x-auto scrollbar-none shrink-0">
          {categoryTabNames.map((name) => {
            const Icon = GROUP_ICONS[name] || Smile;
            const active = activeGroup === name;
            return (
              <button
                key={name}
                type="button"
                onClick={() => setActiveGroup(name)}
                title={name}
                className={`h-8 px-2.5 rounded-xl flex items-center gap-1.5 text-[11px] font-medium shrink-0 cursor-pointer transition-all active:scale-95 ${
                  active
                    ? 'bg-accent text-accent-foreground'
                    : 'text-muted-foreground hover:bg-secondary/70 hover:text-foreground'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">{name.split(' ')[0]}</span>
              </button>
            );
          })}
        </div>
      )}

      {mode === 'gif' && !gifQuery.trim() && (
        <div className="px-2.5 py-1.5 border-b border-border/50 flex items-center gap-1.5 overflow-x-auto scrollbar-none shrink-0">
          {GIF_CATEGORIES.map((cat) => {
            const active = activeGifCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveGifCategory(cat.id)}
                className={`h-7 px-3 rounded-full text-[11px] font-semibold shrink-0 cursor-pointer transition-all active:scale-95 ${
                  active
                    ? 'bg-primary text-primary-foreground shadow-xs'
                    : 'bg-secondary/80 text-muted-foreground hover:text-foreground'
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto scrollbar-thin p-2.5">
        {mode === 'emoji' ? (
          displayedEmojis.length === 0 ? (
            <div className="h-full grid place-items-center text-xs text-muted-foreground">
              No matching iOS emojis found.
            </div>
          ) : (
            <div className="grid grid-cols-7 sm:grid-cols-9 md:grid-cols-10 gap-1">
              {displayedEmojis.map((item) => (
                <motion.button
                  key={item.key}
                  type="button"
                  title={item.name}
                  whileHover={{ scale: 1.14, y: -1 }}
                  whileTap={{ scale: 0.86 }}
                  onClick={() => handlePickEmoji(item.char)}
                  className="group/em h-10 rounded-xl hover:bg-secondary/85 grid place-items-center cursor-pointer"
                >
                  <IosEmojiGlyph emoji={item.char} label={item.name} />
                </motion.button>
              ))}
            </div>
          )
        ) : gifLoading ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {['h-28', 'h-32', 'h-24', 'h-32', 'h-28', 'h-28'].map((hClass, i) => (
              <ShimmerBlock key={i} className={`w-full ${hClass} rounded-xl`} />
            ))}
          </div>
        ) : gifItems.length === 0 ? (
          <div className="h-full grid place-items-center text-xs text-muted-foreground">
            No GIFs matched "{gifQuery}". Try another keyword.
          </div>
        ) : (
          <div className="columns-2 sm:columns-3 gap-2 space-y-2">
            {gifItems.map((gif) => (
              <button
                key={gif.id}
                type="button"
                onClick={() => onSelectGif(gif)}
                title={gif.title}
                className="relative block w-full overflow-hidden rounded-xl bg-secondary/60 border border-border/50 break-inside-avoid group cursor-pointer active:scale-[0.96] transition-transform"
              >
                <img
                  src={gif.previewUrl}
                  alt={gif.title}
                  referrerPolicy="no-referrer"
                  loading="lazy"
                  className="w-full h-auto object-cover block group-hover:scale-[1.03] transition-transform duration-200"
                />
                <span className="pointer-events-none absolute bottom-1.5 right-1.5 rounded bg-black/65 px-1.5 py-0.5 text-[9px] font-bold text-white uppercase tracking-wider opacity-0 group-hover:opacity-100 transition-opacity">
                  Send
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* WhatsApp-Style Bottom Mode Switcher (Emoji | GIF) */}
      <div className="px-3 py-1.5 border-t border-border/70 bg-secondary/40 flex items-center justify-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => setMode('emoji')}
          className={`h-8 px-4 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all active:scale-95 ${
            mode === 'emoji'
              ? 'bg-card text-foreground shadow-xs border border-border'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <AnimatedSmileSparkIcon className="w-3.5 h-3.5 text-primary" active={mode === 'emoji'} />
          <span>Emoji</span>
        </button>

        <button
          type="button"
          onClick={() => setMode('gif')}
          className={`h-8 px-4 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all active:scale-95 ${
            mode === 'gif'
              ? 'bg-card text-foreground shadow-xs border border-border'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <AnimatedSparklesIcon className="w-3.5 h-3.5 text-primary" />
          <span>GIF</span>
        </button>
      </div>
    </motion.div>
  );
};
