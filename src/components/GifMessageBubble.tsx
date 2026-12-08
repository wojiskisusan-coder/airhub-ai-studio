import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { EncryptedGifPayload } from '../lib/gifLibrary';

interface GifMessageBubbleProps {
  gif: EncryptedGifPayload;
  onPreview?: (url: string, title: string) => void;
}

export const GifMessageBubble: React.FC<GifMessageBubbleProps> = ({
  gif,
  onPreview,
}) => {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  return (
    <div className="relative rounded-xl overflow-hidden bg-black/10 dark:bg-black/25 max-w-[260px] sm:max-w-[280px]">
      {!loaded && !failed && (
        <div className="w-[224px] h-[160px] rounded-xl bg-black/15 dark:bg-white/10 grid place-items-center text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-black/45 px-2.5 py-1 text-[11px] font-medium text-white">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>Loading GIF…</span>
          </span>
        </div>
      )}
      {failed ? (
        <div className="px-3 py-4 text-xs opacity-75">
          Unable to load GIF{gif.title ? `: ${gif.title}` : ''}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => onPreview?.(gif.url, gif.title || 'GIF')}
          className="block w-full cursor-zoom-in text-left active:scale-[0.985] transition-transform"
        >
          <img
            src={gif.url}
            alt={gif.title || 'GIF'}
            referrerPolicy="no-referrer"
            loading="lazy"
            onLoad={() => setLoaded(true)}
            onError={() => {
              setFailed(true);
              setLoaded(true);
            }}
            className={`w-full max-h-64 object-cover rounded-xl transition-opacity duration-200 ${
              loaded ? 'opacity-100' : 'opacity-0 h-0'
            }`}
          />
        </button>
      )}
      <span className="pointer-events-none absolute top-2 left-2 rounded-md bg-black/60 backdrop-blur-sm px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-white uppercase">
        GIF
      </span>
    </div>
  );
};
