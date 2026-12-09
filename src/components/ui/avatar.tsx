import * as React from "react";
import * as AvatarPrimitive from "@radix-ui/react-avatar";
import { cn } from "../../lib/utils";
import { parseAvatarMediaUrl, resolveChunkedAvatarUrl } from "../../lib/avatarMedia";
import { resolveMediaUrl } from "../../lib/relayConfig";

const Avatar = React.forwardRef<
  React.ElementRef<typeof AvatarPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof AvatarPrimitive.Root>
>(({ className, ...props }, ref) => (
  <AvatarPrimitive.Root
    ref={ref}
    className={cn("relative flex h-10 w-10 shrink-0 overflow-hidden rounded-full", className)}
    {...props}
  />
));
Avatar.displayName = AvatarPrimitive.Root.displayName;

const AvatarImage = React.forwardRef<
  React.ElementRef<typeof AvatarPrimitive.Image>,
  React.ComponentPropsWithoutRef<typeof AvatarPrimitive.Image>
>(({ className, src, ...props }, ref) => {
  const parsed = React.useMemo(() => parseAvatarMediaUrl(src), [src]);
  const [resolvedVideoUrl, setResolvedVideoUrl] = React.useState<string | undefined>(
    parsed.isVideo && !parsed.isChunkedAvatar ? parsed.cleanSrc : undefined
  );
  const [videoReady, setVideoReady] = React.useState(false);
  const [videoFailed, setVideoFailed] = React.useState(false);

  React.useEffect(() => {
    setVideoReady(false);
    setVideoFailed(false);
    if (!parsed.isVideo) {
      setResolvedVideoUrl(undefined);
      return;
    }
    if (!parsed.isChunkedAvatar) {
      setResolvedVideoUrl(parsed.cleanSrc);
      return;
    }
    if (!parsed.mediaId) {
      setVideoFailed(true);
      return;
    }

    let cancelled = false;
    void resolveChunkedAvatarUrl(parsed.mediaId, parsed.mimeType)
      .then((objUrl) => {
        if (!cancelled) setResolvedVideoUrl(objUrl);
      })
      .catch(() => {
        if (!cancelled) setVideoFailed(true);
      });

    return () => {
      cancelled = true;
    };
  }, [parsed.rawSrc, parsed.isVideo, parsed.isChunkedAvatar, parsed.mediaId, parsed.mimeType, parsed.cleanSrc]);

  if (parsed.isVideo && !videoFailed) {
    return (
      <>
        {parsed.posterUrl && (
          <AvatarPrimitive.Image
            ref={ref}
            src={parsed.posterUrl}
            className={cn("aspect-square h-full w-full object-cover", className)}
            {...props}
          />
        )}
        {resolvedVideoUrl && (
          <video
            src={resolvedVideoUrl}
            poster={parsed.posterUrl}
            autoPlay
            muted
            loop
            playsInline
            onLoadedData={() => setVideoReady(true)}
            onError={() => setVideoFailed(true)}
            className={cn(
              "aspect-square h-full w-full object-cover absolute inset-0 z-10 transition-opacity duration-200",
              videoReady ? "opacity-100" : "opacity-0",
              className
            )}
          />
        )}
      </>
    );
  }

  const staticFallback = parsed.isVideo
    ? parsed.posterUrl
    : resolveMediaUrl(parsed.cleanSrc || src);

  return (
    <AvatarPrimitive.Image
      ref={ref}
      src={staticFallback}
      className={cn("aspect-square h-full w-full object-cover", className)}
      {...props}
    />
  );
});
AvatarImage.displayName = AvatarPrimitive.Image.displayName;

const AvatarFallback = React.forwardRef<
  React.ElementRef<typeof AvatarPrimitive.Fallback>,
  React.ComponentPropsWithoutRef<typeof AvatarPrimitive.Fallback>
>(({ className, ...props }, ref) => (
  <AvatarPrimitive.Fallback
    ref={ref}
    className={cn(
      "flex h-full w-full items-center justify-center rounded-full bg-muted",
      className
    )}
    {...props}
  />
));
AvatarFallback.displayName = AvatarPrimitive.Fallback.displayName;

export { Avatar, AvatarImage, AvatarFallback };
