import { useEffect, useMemo, useRef, useState } from 'react';
import { useEditorStore } from '../store/useEditorStore';
import { cornerSpan, handSide, lineCorners } from '../lib/span';
import { RecommendPanel } from './RecommendPanel';

/** How far along each leg from the corner the suggestions fill, cm. */
const REACHES = [30, 45, 60, 90, 120, 150];

/**
 * კუთხეები - filling a layout one corner at a time (the user, 2026-12-12).
 *
 * After ხაზვა, click a corner of a drawn line (or pick a line and choose one
 * of its corners below): the corner and a stretch of each leg either side of
 * it become the question, and the same ranked suggestions as რეკომენდაცია -
 * with its დაზოგე / გამოიყენე chips - answer it.
 *
 * The tab is for the შიდა კუთხე (the user, 2026-12-21): it opens on the side
 * inside the bend, where the inner corner profile stands, whichever way the
 * line goes round. გარე კუთხე, the outside of the bend, is still one click
 * away but is no longer where it starts.
 */
export function CornersPanel() {
  const sketch = useEditorStore((s) => s.sketch);
  const selectedSketchIds = useEditorStore((s) => s.selectedSketchIds);
  const part = useEditorStore((s) => s.selectedSketchPart);
  const selectSketch = useEditorStore((s) => s.selectSketch);
  const selectSketchPart = useEditorStore((s) => s.selectSketchPart);
  const setSelectedSpan = useEditorStore((s) => s.setSelectedSpan);
  const span = useEditorStore((s) => s.selectedSpan);
  const [reach, setReach] = useState(90);
  /** which side of the bend: შიდა კუთხე (inside it, the default) or გარე კუთხე */
  const [face, setFace] = useState<'inside' | 'outside'>('inside');
  const pieces = useEditorStore((s) => s.pieces);
  const materials = useEditorStore((s) => s.materials);
  /** the corner the side was last read for - see the effect below */
  const sideReadFor = useRef<string | null>(null);

  const path = useMemo(
    () => sketch.find((k) => k.id === (part?.pathId ?? selectedSketchIds[0])) ?? null,
    [sketch, part, selectedSketchIds],
  );
  const vertex = part?.kind === 'vertex' && path ? path.points[part.index] ?? null : null;
  const corners = useMemo(() => (path ? lineCorners(path) : []), [path]);

  // The picked corner as the stretch the suggestions fill.
  useEffect(() => {
    if (!path || !vertex) return;
    const made = cornerSpan(path.id, vertex, sketch, reach);
    // A corner newly picked opens on the side he has already placed pieces
    // on by hand (the user, 2026-12-19) - those stay in every suggestion and
    // only the rest is offered. Read once per corner, so გარე / შიდა can still
    // be turned by hand after.
    const key = `${path.id}:${vertex.x}:${vertex.y}`;
    let side = face;
    if (made && sideReadFor.current !== key) {
      sideReadFor.current = key;
      const hand = handSide(made, pieces, materials);
      if (hand) {
        side = hand === made.inside ? 'inside' : 'outside';
        if (side !== face) setFace(side);
      }
    }
    const inside = made?.inside ?? 1;
    setSelectedSpan(made ? { ...made, side: side === 'inside' ? inside : (-inside as 1 | -1) } : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [part, path?.id, vertex?.x, vertex?.y, reach, face, sketch]);

  const pick = (x: number, y: number) => {
    if (!path) return;
    const index = path.points.findIndex((p) => p.x === x && p.y === y);
    if (index < 0) return;
    selectSketch(path.id);
    selectSketchPart({ pathId: path.id, kind: 'vertex', index });
  };

  const isCorner = !!vertex && corners.some((c) => c.x === vertex.x && c.y === vertex.y);
  const ready = isCorner && !!span && span.whole && span.points.length === 3;

  return (
    <div className="corners-panel">
      {!path ? (
        <p className="hint-note">
          დახაზე ხაზი, მერე დააწკაპუნე მის კუთხეზე (წვეროზე) - ან მონიშნე ხაზი და აირჩიე კუთხე აქ. შემოგთავაზებს,
          როგორ შეივსოს ეს კუთხე.
        </p>
      ) : (
        <>
          <div className="corner-chips" role="group" aria-label="კუთხეები">
            {corners.length === 0 && <span className="hint-note">ამ ხაზს კუთხე არ აქვს.</span>}
            {corners.map((c, i) => {
              const on = !!vertex && vertex.x === c.x && vertex.y === c.y;
              return (
                <button
                  key={`${c.x}:${c.y}`}
                  className={`btn small${on ? ' engaged' : ''}`}
                  aria-pressed={on}
                  onClick={() => pick(c.x, c.y)}
                  title={`${Math.round(c.x)}, ${Math.round(c.y)}`}
                >
                  კუთხე {i + 1}
                </button>
              );
            })}
          </div>
          <div className="kv">
            <span className="k">შევსება</span>
            <span className="pen-face">
              {(
                [
                  ['inside', 'შიდა კუთხე'],
                  ['outside', 'გარე კუთხე'],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  className={`btn small${face === k ? ' engaged' : ''}`}
                  aria-pressed={face === k}
                  onClick={() => setFace(k)}
                >
                  {label}
                </button>
              ))}
            </span>
          </div>
          <div className="kv">
            <span className="k">თითო მხარეს (სმ)</span>
            <span className="pen-face">
              {REACHES.map((r) => (
                <button
                  key={r}
                  className={`btn small${reach === r ? ' engaged' : ''}`}
                  aria-pressed={reach === r}
                  onClick={() => setReach(r)}
                >
                  {r}
                </button>
              ))}
            </span>
          </div>
          {!isCorner && <p className="hint-note">აირჩიე კუთხე - დააწკაპუნე წვეროზე ნახაზზე ან ზემოთ ღილაკზე.</p>}
        </>
      )}
      <section className="section" hidden={!ready}>
        <h3 className="section-title">შემოთავაზებები</h3>
        <RecommendPanel active={ready} />
      </section>
    </div>
  );
}
