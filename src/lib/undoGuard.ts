import { useEditorStore } from '../store/useEditorStore';

/**
 * Ask before an undo that would leave the drawing empty.
 *
 * Why (the user, 2026-12-22): the architect drew a whole outline as one pen
 * line, came back an hour later and pressed Ctrl + Z, and the one step undo
 * had to take back was that line - the drawing went blank, he took it for the
 * app losing his project, and by the time anyone looked the tab had been
 * reloaded and the redo was gone. An undo that empties a drawing is almost
 * never what was meant, so it asks first; every other undo stays one key.
 */

interface UndoView {
  tool: string;
  penPoints: readonly unknown[];
  pieces: readonly unknown[];
  sketch: readonly unknown[];
  measures: readonly unknown[];
  past: ReadonlyArray<{ pieces: readonly unknown[]; sketch: readonly unknown[]; measures: readonly unknown[] }>;
}

/** True when the next undo would take a drawing with something on it to nothing. */
export function undoWouldEmpty(s: UndoView): boolean {
  // Mid-line, undo walks the points of the line in hand - nothing is removed.
  if (s.tool === 'pen' && s.penPoints.length) return false;
  const previous = s.past[s.past.length - 1];
  if (!previous) return false;
  const hasNow = s.pieces.length > 0 || s.sketch.length > 0 || s.measures.length > 0;
  const hasAfter = previous.pieces.length > 0 || previous.sketch.length > 0 || previous.measures.length > 0;
  return hasNow && !hasAfter;
}

/** Undo, through a confirm window when it would empty the drawing. */
export function undoWithCheck(): void {
  const s = useEditorStore.getState();
  if (!undoWouldEmpty(s)) {
    s.undo();
    return;
  }
  // A second Ctrl + Z while the window is open must not slip past it.
  if (s.dialog?.kind === 'confirm') return;
  s.openDialog({
    kind: 'confirm',
    title: 'ნახაზი დაცარიელდება',
    message:
      'ეს დაბრუნება (Ctrl + Z) ნახაზიდან ყველაფერს წაშლის - ნახაზი ცარიელი დარჩება. ' +
      'გავაგრძელო? თუ შემთხვევით მოხდა, გამეორება (Ctrl + Y) ნახაზს დააბრუნებს, სანამ გვერდი არ განახლდება.',
    confirmLabel: 'დაბრუნება',
    danger: true,
    onConfirm: () => useEditorStore.getState().undo(),
  });
}
