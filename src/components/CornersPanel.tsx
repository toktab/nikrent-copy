import { useMemo, useState } from 'react';
import { useEditorStore } from '../store/useEditorStore';
import { cornerMarks } from '../lib/cornerFill';

/** The two heights a შიდა კუთხე profile comes in; 300 unless he says otherwise. */
const HEIGHTS = [300, 150] as const;

/**
 * კუთხეები - every corner's შიდა კუთხე in one go (the user, 2026-12-21).
 *
 * With the tab open every corner of the drawing is tinted: green where a
 * შიდა კუთხე profile goes - the line's panels inside its bend - and red where
 * it does not, the outer face's corners with the concrete in the bend. A
 * click on a tint turns it. Then one button puts a შიდა კუთხე 300 (or 150)
 * into every green corner that has none yet. It replaced the per-corner
 * suggestions this tab used to show.
 */
export function CornersPanel() {
  const sketch = useEditorStore((s) => s.sketch);
  const colors = useEditorStore((s) => s.cornerColors);
  const fill = useEditorStore((s) => s.fillInnerCorners);
  const setToast = useEditorStore((s) => s.setToast);
  const [height, setHeight] = useState<number>(300);

  const marks = useMemo(() => cornerMarks(sketch, colors), [sketch, colors]);
  const green = marks.filter((m) => m.green).length;

  const run = () => {
    const { added, missing } = fill(height);
    setToast(
      missing
        ? `კატალოგში შიდა კუთხე ${height} არ არის.`
        : added
          ? `ჩაიდგა ${added} შიდა კუთხე ${height}.`
          : 'მწვანე კუთხეებში შიდა კუთხე უკვე დგას.',
    );
  };

  return (
    <div className="corners-panel">
      {!marks.length ? (
        <p className="hint-note">დახაზე ხაზი კუთხით - აქ მისი კუთხეები გამოჩნდება.</p>
      ) : (
        <>
          <p className="hint-note">
            მწვანე კუთხეებში ჩაიდგმება შიდა კუთხე, წითელში - არა. დააწკაპუნე ფერზე ნახაზზე, რომ შეცვალო.
          </p>
          <div className="kv">
            <span className="k">კუთხეები</span>
            <span className="v">
              <span className="corner-count works">{green} მწვანე</span> ·{' '}
              <span className="corner-count skips">{marks.length - green} წითელი</span>
            </span>
          </div>
          <div className="kv">
            <span className="k">სიმაღლე (სმ)</span>
            <span className="pen-face">
              {HEIGHTS.map((h) => (
                <button
                  key={h}
                  className={`btn small${height === h ? ' engaged' : ''}`}
                  aria-pressed={height === h}
                  onClick={() => setHeight(h)}
                >
                  {h}
                </button>
              ))}
            </span>
          </div>
          <button className="btn primary corners-fill" disabled={!green} onClick={run}>
            შევსება - შიდა კუთხე {height}
          </button>
        </>
      )}
    </div>
  );
}
