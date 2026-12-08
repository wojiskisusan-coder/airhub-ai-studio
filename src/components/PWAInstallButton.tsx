import React, { useState } from 'react';
import { Check, Copy, Download, ExternalLink, Smartphone } from 'lucide-react';
import { toast } from 'sonner';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { Button } from './ui/button';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, isAndroid, isInIframe, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copied, setCopied] = useState(false);

  if (isInstalled) {
    return null;
  }

  const appUrl = typeof window !== 'undefined' ? window.location.origin : '';

  const copyUrl = async () => {
    if (!appUrl) return;
    try {
      await navigator.clipboard.writeText(appUrl);
      setCopied(true);
      toast.success('App URL copied — open it in Chrome to install');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Unable to copy link');
    }
  };

  if (isInIframe) {
    return (
      <>
        <Button
          type="button"
          size={compact ? 'sm' : 'default'}
          variant="outline"
          onClick={() => setShowGuide(true)}
          className="gap-1.5"
          title="Open in new browser tab to install app"
        >
          <ExternalLink className="w-4 h-4 shrink-0" />
          <span>{compact ? 'Install' : 'Open App to Install'}</span>
        </Button>

        {showGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
            onClick={() => setShowGuide(false)}
          >
            <div
              className="w-full max-w-sm rounded-2xl border border-border bg-card p-6 text-foreground shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="text-lg font-semibold">Install AirHub as an App</h3>
              <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
                This preview is running inside an embedded frame, so the browser disables the{' '}
                <strong>Install App</strong> prompt here. Open AirHub in its own browser tab, then tap{' '}
                <strong>Install</strong> or <strong>⋮ → Install app</strong>.
              </p>

              <a
                href={appUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm transition"
              >
                <ExternalLink className="w-4 h-4 shrink-0" />
                <span>Open in New Browser Tab</span>
              </a>

              <div className="mt-2 flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void copyUrl()}
                  className="flex-1 gap-1.5"
                >
                  {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copied ? 'Copied' : 'Copy App URL'}</span>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setShowGuide(false)}
                >
                  Close
                </Button>
              </div>
            </div>
          </div>
        )}
      </>
    );
  }

  if (isInstallable) {
    return (
      <Button
        type="button"
        size={compact ? 'sm' : 'default'}
        onClick={() => void install()}
        className="bg-primary hover:bg-primary/90 text-primary-foreground gap-1.5"
        title="Install App"
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>{compact ? 'Install' : isAndroid ? 'Install Android App' : 'Install App'}</span>
      </Button>
    );
  }

  return (
    <>
      <Button
        type="button"
        size={compact ? 'sm' : 'default'}
        variant="outline"
        onClick={() => setShowGuide(true)}
        className="gap-1.5"
        title="Install App"
      >
        <Smartphone className="w-4 h-4 shrink-0" />
        <span>
          {compact
            ? 'Install'
            : isAndroid
            ? 'Install on Android'
            : isIOS
            ? 'Install on iOS'
            : 'Install App'}
        </span>
      </Button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-border bg-card p-6 text-foreground shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-semibold">
              {isAndroid
                ? 'Install AirHub on Android'
                : isIOS
                ? 'Install AirHub on iPhone / iPad'
                : 'Install AirHub App'}
            </h3>
            {isAndroid ? (
              <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
                1. Make sure you are viewing this page directly in <strong>Chrome</strong>.
                <br />
                2. Tap the <strong>⋮ Menu</strong> button at the top right.
                <br />
                3. Tap <strong>Add to Home screen</strong> or <strong>Install app</strong>.
              </p>
            ) : isIOS ? (
              <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
                1. Tap the <strong>Share</strong> button in Safari toolbar.
                <br />
                2. Scroll down and tap <strong>Add to Home Screen</strong>.
              </p>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
                1. Look for the <strong>Install</strong> icon in your browser&apos;s address bar.
                <br />
                2. Or open the <strong>⋮ Menu → Cast, save, and share → Install page as app</strong>.
              </p>
            )}
            <Button
              type="button"
              variant="secondary"
              onClick={() => setShowGuide(false)}
              className="mt-4 w-full"
            >
              Close
            </Button>
          </div>
        </div>
      )}
    </>
  );
};
