import React from 'react';
import { Loader2, ShieldAlert, Trash2 } from 'lucide-react';
import { formatBytes } from './AttachmentCard';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from './ui/dialog';

interface DeleteMessagesConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedCount: number;
  attachmentCount: number;
  attachmentTotalBytes: number;
  deleting: boolean;
  deletedSoFar: number;
  onConfirm: () => void;
}

export const DeleteMessagesConfirmDialog: React.FC<DeleteMessagesConfirmDialogProps> = ({
  open,
  onOpenChange,
  selectedCount,
  attachmentCount,
  attachmentTotalBytes,
  deleting,
  deletedSoFar,
  onConfirm,
}) => {
  const pct =
    selectedCount > 0 ? Math.min(100, Math.round((deletedSoFar / selectedCount) * 100)) : 0;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!deleting) onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-sm rounded-3xl bg-card border-border">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5 text-base font-bold text-destructive">
            <span className="w-8 h-8 rounded-full bg-destructive/15 grid place-items-center shrink-0">
              <Trash2 className="w-4 h-4 text-destructive" />
            </span>
            <span>
              Delete {selectedCount} {selectedCount === 1 ? 'message' : 'messages'}?
            </span>
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3 text-xs text-muted-foreground">
          <p className="leading-relaxed">
            This permanently deletes the selected{' '}
            {selectedCount === 1 ? 'message' : `${selectedCount} messages`} from this chat for
            everyone and cannot be undone.
          </p>

          {attachmentCount > 0 && (
            <div className="rounded-2xl bg-destructive/8 border border-destructive/20 px-3 py-2.5 flex items-start gap-2 text-foreground">
              <ShieldAlert className="w-4 h-4 text-destructive shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="font-semibold">
                  Removes {attachmentCount} attached{' '}
                  {attachmentCount === 1 ? 'file' : 'files'} ({formatBytes(attachmentTotalBytes)})
                </div>
                <div className="text-[11px] text-muted-foreground mt-0.5">
                  All encrypted chunks in Firestore will also be deleted immediately.
                </div>
              </div>
            </div>
          )}

          {deleting && (
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between text-[11px] font-medium text-foreground tabular-nums">
                <span>Deleting messages &amp; chunks…</span>
                <span>
                  {deletedSoFar} / {selectedCount}
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-secondary overflow-hidden">
                <div
                  className="h-full rounded-full bg-destructive transition-[width] duration-150"
                  style={{ width: `${Math.max(8, pct)}%` }}
                />
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            disabled={deleting}
            onClick={() => onOpenChange(false)}
            className="h-10 rounded-full px-4"
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={deleting || selectedCount === 0}
            onClick={onConfirm}
            className="h-10 rounded-full px-5 font-semibold"
          >
            {deleting ? (
              <>
                <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                Deleting…
              </>
            ) : (
              <>
                <Trash2 className="w-4 h-4 mr-1.5" />
                Delete Permanently
              </>
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
