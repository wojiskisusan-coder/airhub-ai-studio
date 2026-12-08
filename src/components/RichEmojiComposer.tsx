import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
} from 'react';
import { GifItem } from '../lib/gifLibrary';
import { emojiToAnimatedWebpUrl, emojiToApplePngUrl, splitTextWithEmojis } from '../lib/iosEmoji';

export interface RichEmojiComposerHandle {
  focus: () => void;
  insertEmoji: (emoji: string) => void;
}

interface RichEmojiComposerProps {
  value: string;
  onChange: (nextText: string) => void;
  onSubmit: () => void;
  onPasteFile?: (file: File) => void;
  onPasteGifUrl?: (gif: GifItem) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}

const GIF_URL_RE =
  /^https?:\/\/[^\s"'<>]+(?:\.(?:gif|webp)(\?[^\s"'<>]*)?|(?:tenor\.com|media\.tenor\.com|media[0-9]*\.giphy\.com|i\.giphy\.com)\/[^\s"'<>]+)$/i;

function extractGifUrlFromClipboard(
  dt: DataTransfer | null | undefined
): string | null {
  if (!dt) return null;

  const html = dt.getData('text/html');
  if (html) {
    const imgMatch = html.match(/<img[^>]+src=["']([^"']+)["']/i);
    const candidate = imgMatch?.[1]?.trim();
    if (
      candidate &&
      /^https?:\/\//i.test(candidate) &&
      (GIF_URL_RE.test(candidate) ||
        /gif|tenor|giphy|sticker/i.test(candidate))
    ) {
      return candidate;
    }
  }

  const plain = dt.getData('text/plain')?.trim();
  if (plain && GIF_URL_RE.test(plain)) {
    return plain;
  }

  return null;
}

function extractImageFileFromDataTransfer(
  dt: DataTransfer | null | undefined
): File | null {
  if (!dt) return null;

  if (dt.files && dt.files.length > 0) {
    for (const file of Array.from(dt.files)) {
      if (
        file.type.startsWith('image/') ||
        /\.(gif|webp|png|jpe?g)$/i.test(file.name)
      ) {
        return file;
      }
    }
  }

  if (dt.items && dt.items.length > 0) {
    for (const item of Array.from(dt.items)) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) return f;
      }
    }
  }

  return null;
}

function createAppleEmojiElement(emoji: string): HTMLImageElement {
  const img = document.createElement('img');
  img.setAttribute('data-emoji', emoji);
  img.src = emojiToAnimatedWebpUrl(emoji);
  img.alt = emoji;
  img.draggable = false;
  img.referrerPolicy = 'no-referrer';
  img.className =
    'inline-block w-[1.3em] h-[1.3em] align-[-0.24em] mx-[1px] object-contain select-none pointer-events-none';

  let stage = 0;
  img.onerror = () => {
    if (stage === 0) {
      stage = 1;
      img.src = emojiToApplePngUrl(emoji, false);
    } else if (stage === 1) {
      stage = 2;
      img.src = emojiToApplePngUrl(emoji, true);
    } else if (stage === 2) {
      stage = 3;
      const fallbackSpan = document.createElement('span');
      fallbackSpan.setAttribute('data-emoji', emoji);
      fallbackSpan.setAttribute('contenteditable', 'false');
      fallbackSpan.className = 'inline-block align-baseline mx-[0.5px]';
      fallbackSpan.textContent = emoji;
      img.replaceWith(fallbackSpan);
    }
  };
  return img;
}

/**
 * Walks child nodes of the contentEditable composer and returns plain text
 * (treating `<img data-emoji>` and `<span data-emoji>` as their raw emoji text).
 */
function serializeComposerDom(root: HTMLElement): string {
  let out = '';
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      out += (node.textContent || '').replace(/\u200B/g, '');
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const emojiAttr = el.getAttribute('data-emoji');
    if (emojiAttr) {
      out += emojiAttr;
      return;
    }
    if (el.tagName === 'BR') {
      out += '\n';
      return;
    }
    const isBlock = el.tagName === 'DIV' || el.tagName === 'P';
    if (isBlock && out.length > 0 && !out.endsWith('\n')) {
      out += '\n';
    }
    for (const child of Array.from(el.childNodes)) {
      walk(child);
    }
  };
  for (const child of Array.from(root.childNodes)) {
    walk(child);
  }
  return out;
}

/**
 * Computes linear string offset of the current selection caret inside `root`
 * so DOM normalization preserves exact cursor placement across Android Gboard & desktop typing.
 */
function getCaretCharacterOffset(root: HTMLElement): number {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return serializeComposerDom(root).length;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.endContainer)) {
    return serializeComposerDom(root).length;
  }

  let offset = 0;
  let found = false;

  const walk = (node: Node) => {
    if (found) return;
    if (node === range.endContainer) {
      if (node.nodeType === Node.TEXT_NODE) {
        const prefix = (node.textContent || '')
          .slice(0, range.endOffset)
          .replace(/\u200B/g, '');
        offset += prefix.length;
        found = true;
        return;
      }
      const children = Array.from(node.childNodes);
      for (let i = 0; i < Math.min(range.endOffset, children.length); i++) {
        offset += serializeNodeLength(children[i]);
      }
      found = true;
      return;
    }

    if (node.nodeType === Node.TEXT_NODE) {
      offset += (node.textContent || '').replace(/\u200B/g, '').length;
      return;
    }
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as HTMLElement;
      const emojiAttr = el.getAttribute('data-emoji');
      if (emojiAttr) {
        offset += emojiAttr.length;
        return;
      }
      if (el.tagName === 'BR') {
        offset += 1;
        return;
      }
      if (
        (el.tagName === 'DIV' || el.tagName === 'P') &&
        offset > 0
      ) {
        offset += 1;
      }
      for (const child of Array.from(el.childNodes)) {
        walk(child);
        if (found) return;
      }
    }
  };

  for (const child of Array.from(root.childNodes)) {
    walk(child);
    if (found) break;
  }

  return offset;
}

function serializeNodeLength(node: Node): number {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.textContent || '').replace(/\u200B/g, '').length;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return 0;
  const el = node as HTMLElement;
  const emojiAttr = el.getAttribute('data-emoji');
  if (emojiAttr) return emojiAttr.length;
  if (el.tagName === 'BR') return 1;
  let total = 0;
  for (const child of Array.from(el.childNodes)) {
    total += serializeNodeLength(child);
  }
  return total;
}

function renderTextIntoRoot(root: HTMLElement, text: string) {
  root.innerHTML = '';
  if (!text) return;

  const lines = text.split('\n');
  lines.forEach((line, lineIdx) => {
    if (lineIdx > 0) {
      root.appendChild(document.createElement('br'));
    }
    const segments = splitTextWithEmojis(line);
    for (const seg of segments) {
      if (seg.type === 'emoji') {
        root.appendChild(createAppleEmojiElement(seg.value));
      } else if (seg.value) {
        root.appendChild(document.createTextNode(seg.value));
      }
    }
  });
}

function restoreCaretCharacterOffset(root: HTMLElement, targetOffset: number) {
  const sel = window.getSelection();
  if (!sel) return;

  const range = document.createRange();
  let remaining = Math.max(0, targetOffset);
  const children = Array.from(root.childNodes);

  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if (child.nodeType === Node.TEXT_NODE) {
      const len = (child.textContent || '').length;
      if (remaining <= len) {
        range.setStart(child, remaining);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
        return;
      }
      remaining -= len;
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      const el = child as HTMLElement;
      const emojiAttr = el.getAttribute('data-emoji');
      if (emojiAttr) {
        if (remaining <= emojiAttr.length) {
          range.setStartAfter(el);
          range.collapse(true);
          sel.removeAllRanges();
          sel.addRange(range);
          return;
        }
        remaining -= emojiAttr.length;
      } else if (el.tagName === 'BR') {
        if (remaining <= 1) {
          range.setStartAfter(el);
          range.collapse(true);
          sel.removeAllRanges();
          sel.addRange(range);
          return;
        }
        remaining -= 1;
      }
    }
  }

  range.selectNodeContents(root);
  range.collapse(false);
  sel.removeAllRanges();
  sel.addRange(range);
}

export const RichEmojiComposer = forwardRef<
  RichEmojiComposerHandle,
  RichEmojiComposerProps
>(
  (
    {
      value,
      onChange,
      onSubmit,
      onPasteFile,
      onPasteGifUrl,
      placeholder = 'Message',
      disabled = false,
      className = '',
    },
    ref
  ) => {
    const editorRef = useRef<HTMLDivElement | null>(null);
    const composingRef = useRef(false);
    const lastSyncedValueRef = useRef<string>('');

    const syncDomFromPlainText = useCallback(
      (nextText: string, caretOffset: number | null) => {
        const el = editorRef.current;
        if (!el) return;
        renderTextIntoRoot(el, nextText);
        lastSyncedValueRef.current = nextText;
        if (caretOffset !== null && document.activeElement === el) {
          restoreCaretCharacterOffset(el, caretOffset);
        }
      },
      []
    );

    // Sync external value updates (e.g. clearing input after send)
    useEffect(() => {
      const el = editorRef.current;
      if (!el) return;
      if (value === lastSyncedValueRef.current) return;
      const currentDomText = serializeComposerDom(el);
      if (value !== currentDomText) {
        const shouldRestoreCaret = document.activeElement === el;
        syncDomFromPlainText(value, shouldRestoreCaret ? value.length : null);
      } else {
        lastSyncedValueRef.current = value;
      }
    }, [value, syncDomFromPlainText]);

    useImperativeHandle(
      ref,
      () => ({
        focus: () => {
          editorRef.current?.focus();
        },
        insertEmoji: (emoji: string) => {
          const el = editorRef.current;
          if (!el || disabled) return;
          const hadFocus = document.activeElement === el;
          const current = serializeComposerDom(el);
          const offset = hadFocus ? getCaretCharacterOffset(el) : current.length;
          const next = current.slice(0, offset) + emoji + current.slice(offset);
          el.focus();
          syncDomFromPlainText(next, offset + emoji.length);
          onChange(next);
        },
      }),
      [disabled, onChange, syncDomFromPlainText]
    );

    const handleNormalizedInput = useCallback(() => {
      const el = editorRef.current;
      if (!el) return;
      if (composingRef.current) {
        const raw = serializeComposerDom(el);
        lastSyncedValueRef.current = raw;
        onChange(raw);
        return;
      }

      const caret = getCaretCharacterOffset(el);
      const plain = serializeComposerDom(el);

      // Re-render DOM with crisp Apple iOS PNG nodes if any raw Unicode emoji exists anywhere inside composer
      let hasRawUnicodeEmoji = false;
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let curText = walker.nextNode();
      while (curText) {
        const parentEl = curText.parentElement;
        if (!parentEl?.hasAttribute('data-emoji')) {
          if (
            splitTextWithEmojis(curText.textContent || '').some(
              (seg) => seg.type === 'emoji'
            )
          ) {
            hasRawUnicodeEmoji = true;
            break;
          }
        }
        curText = walker.nextNode();
      }

      if (
        hasRawUnicodeEmoji ||
        el.querySelector('div, p, span:not([data-emoji]), font')
      ) {
        syncDomFromPlainText(plain, caret);
      } else {
        lastSyncedValueRef.current = plain;
      }
      onChange(plain);
    }, [onChange, syncDomFromPlainText]);

    const handleClipboardOrInputTransfer = useCallback(
      (dt: DataTransfer | null | undefined): boolean => {
        const imgFile = extractImageFileFromDataTransfer(dt);
        if (imgFile && onPasteFile) {
          onPasteFile(imgFile);
          return true;
        }
        const gifUrl = extractGifUrlFromClipboard(dt);
        if (gifUrl && onPasteGifUrl) {
          onPasteGifUrl({
            id: `pasted_${Date.now()}`,
            title: 'GIF',
            previewUrl: gifUrl,
            gifUrl,
          });
          return true;
        }
        return false;
      },
      [onPasteFile, onPasteGifUrl]
    );

    return (
      <div
        ref={editorRef}
        role="textbox"
        aria-multiline="true"
        aria-label={placeholder}
        aria-disabled={disabled}
        contentEditable={!disabled}
        suppressContentEditableWarning
        data-placeholder={placeholder}
        onCompositionStart={() => {
          composingRef.current = true;
        }}
        onCompositionEnd={() => {
          composingRef.current = false;
          handleNormalizedInput();
        }}
        onBeforeInput={(e) => {
          const nativeEvt = e.nativeEvent as InputEvent;
          if (
            nativeEvt.inputType === 'insertFromPaste' ||
            nativeEvt.inputType === 'insertReplacementText'
          ) {
            if (handleClipboardOrInputTransfer(nativeEvt.dataTransfer)) {
              e.preventDefault();
            }
          }
        }}
        onPaste={(e) => {
          if (handleClipboardOrInputTransfer(e.clipboardData)) {
            e.preventDefault();
            return;
          }
          // Plain-text paste: keep formatting clean and convert emojis immediately to iOS glyphs
          const plain = e.clipboardData?.getData('text/plain');
          if (typeof plain === 'string') {
            e.preventDefault();
            const el = editorRef.current;
            if (!el) return;
            const current = serializeComposerDom(el);
            const caret = getCaretCharacterOffset(el);
            const next =
              current.slice(0, caret) + plain + current.slice(caret);
            syncDomFromPlainText(next, caret + plain.length);
            onChange(next);
          }
        }}
        onInput={handleNormalizedInput}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !composingRef.current) {
            e.preventDefault();
            onSubmit();
          }
        }}
        className={`airhub-emoji-composer flex-1 min-w-0 w-full bg-transparent text-sm text-foreground focus:outline-none px-1.5 py-1.5 max-h-24 overflow-y-auto scrollbar-none leading-snug whitespace-pre-wrap break-words ${
          disabled ? 'opacity-60 pointer-events-none' : ''
        } ${className}`}
      />
    );
  }
);

RichEmojiComposer.displayName = 'RichEmojiComposer';
