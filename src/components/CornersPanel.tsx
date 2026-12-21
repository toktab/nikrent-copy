import { useEffect, useMemo, useState } from 'react';
import { useEditorStore } from '../store/useEditorStore';
import { cornerKinds, cornerSpan } from '../lib/span';
import { sidesFromNeighbours } from '../lib/sketchFill';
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
 * The tab is for the შიდა კუთხე (the user, 2026-12-21): a corner whose
 * panels stand inside its bend. Every corner is marked on the drawing while
 * the tab is open, green where it works and red where it does not - a corner
 * whose panels stand outside the bend, the outer face's corner with the
 * concrete inside it. A red one is listed but not filled. The side is the
 * line's own panel side, the one its ticks show, never turned by hand here.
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
  /** each line's panel side - the same as the ticks on the drawing */
  const sides = useMemo(() => sidesFromNeighbours(sketch, { height: 1, includeCorners: true }), [sketch]);

  const path = useMemo(
    () => sketch.find((k) => k.id === (part?.pathId ?? selectedSketchIds[0])) ?? null,
    [sketch, part, selectedSketchIds],
  );
  const vertex = part?.kind === 'vertex' && path ? path.points[part.index] ?? null : null;
  const corners = useMemo(() => {
    if (!path) return [];
    const i = sketch.indexOf(path);
    return cornerKinds(path, sides[i] ?? 1);
  }, [path, sketch, sides]);
  const picked = vertex ? corners.find((c) => c.x === vertex.x && c.y === vertex.y) : undefined;

  // The picked corner as the stretch the suggestions fill, on the inside of
  // its bend - a red corner is not filled at all.
  useEffect(() => {
    if (!path || !vertex) return;
    const made = picked?.works ? cornerSpan(path.id, vertex, sketch, reach) : null;
    setSelectedSpan(made ? { ...made, side: made.inside ?? made.side } : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [part, path?.id, vertex?.x, vertex?.y, reach, picked?.works, sketch]);

  const pick = (x: number, y: number) => {
    if (!path) return;
    const index = path.points.findIndex((p) => p.x === x && p.y === y);
    if (index < 0) return;
    selectSketch(path.id);
    selectSketchPart({ pathId: path.id, kind: 'vertex', index });
  };

  const isCorner = !!picked;
  const ready = !!picked?.works && !!span && span.whole && span.points.length === 3;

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
                  className={`btn small corner-chip ${c.works ? 'works' : 'skips'}${on ? ' engaged' : ''}`}
                  aria-pressed={on}
                  onClick={() => pick(c.x, c.y)}
                  title={c.works ? 'შიდა კუთხე - ივსება' : 'გარე კუთხე - არ ივსება'}
                >
                  კუთხე {i + 1}
                </button>
              );
            })}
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
          {!isCorner && (
            <p className="hint-note">
              აირჩიე კუთხე - დააწკაპუნე წვეროზე ნახაზზე ან ზემოთ ღილაკზე. მწვანე კუთხეები ივსება, წითელი - არა.
            </p>
          )}
          {picked && !picked.works && (
            <p className="hint-note">ეს გარე კუთხეა - კუთხეები მხოლოდ შიდა კუთხეებს ავსებს (მწვანე).</p>
          )}
        </>
      )}
      <section className="section" hidden={!ready}>
        <h3 className="section-title">შემოთავაზებები</h3>
        <RecommendPanel active={ready} />
      </section>
    </div>
  );
}
