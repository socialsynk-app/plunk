import {Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Label, Textarea} from '@plunk/ui';
import {useState, type ReactNode} from 'react';
import {toast} from 'sonner';

/** Every operator write needs a reason of at least 3 characters (same rule as the API's zod schemas). */
export const NOTE_MIN = 3;

export function NoteDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  destructive,
  noteLabel = 'Reason (recorded in the audit log)',
  children,
  extraValid = true,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  destructive?: boolean;
  noteLabel?: string;
  /** Extra form fields rendered above the note. */
  children?: ReactNode;
  extraValid?: boolean;
  onSubmit: (note: string) => Promise<unknown>;
}) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const valid = note.trim().length >= NOTE_MIN && extraValid;

  async function submit() {
    setBusy(true);
    try {
      await onSubmit(note.trim());
      setNote('');
      onOpenChange(false);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={o => !busy && onOpenChange(o)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <div className="space-y-4">
          {children}
          <div className="space-y-1.5">
            <Label htmlFor="admin-note">{noteLabel}</Label>
            <Textarea
              id="admin-note"
              value={note}
              onChange={e => setNote(e.target.value)}
              rows={3}
              maxLength={500}
              placeholder="At least 3 characters"
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button variant={destructive ? 'destructive' : 'default'} onClick={submit} disabled={!valid || busy}>
            {busy ? 'Working…' : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
