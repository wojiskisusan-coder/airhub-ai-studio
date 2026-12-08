import React, { useState } from 'react';
import { EncryptedGifPayload } from '../lib/gifLibrary';
import { MediaTransferShimmer } from './ui/Shimmer';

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
        <MediaTransferShimmer
          label={gif.title || 'Loading animated GIF'}
          pct={76}
          variant="gif"
        />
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
            className={`w-full max-h-64 object-cover rounded-xl transition-opacity duration-300 ${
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
