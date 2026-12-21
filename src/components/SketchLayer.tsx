import { useDeferredValue, useMemo } from 'react';
import { useEditorStore } from '../store/useEditorStore';
import { lineStatuses } from '../lib/problems';
import { isHorizontal, legLength, pathLength, segments, type SegmentHit } from '../lib/sketch';
import type { Point } from '../lib/sketch';
import { legDir, leftNormal, outwardSide, sidesFromNeighbours } from '../lib/sketchFill';
import type { SketchPath } from '../types';
import { cornerKinds, type CornerKind, type LineSpan } from '../lib/span';

/**
 * The drawn layout, under the formwork.
 *
 * Reference geometry, so it is deliberately quiet: this is the thing the
 * panels are being set out to, not a thing on the drawing. It sits below the
 * pieces and reads as a drafting underlay rather than as something built.
 *
 * One SVG in world coordinates. Stroke widths are divided by the zoom so a
 * line stays a hairline at any magnification — the same trick the pieces use
 * for their selection outlines.
 */
interface Props {
  worldW: number;
  worldH: number;
  top: number;
  /** where the pen's next vertex would land, for the rubber band */
  preview?: { x: number; y: number } | null;
  /** the leg or junction under the pointer */
  hover?: SegmentHit | null;
  /** where a click would put a new junction, already on the line */
  addAt?: { x: number; y: number } | null;
}

export function SketchLayer({ worldW, worldH, top, preview, hover, addAt }: Props) {
  const sketch = useEditorStore((s) => s.sketch);
  const selected = useEditorStore((s) => s.selectedSketchIds);
  const part = useEditorStore((s) => s.selectedSketchPart);
  const span = useEditorStore((s) => s.selectedSpan);
  const penPoints = useEditorStore((s) => s.penPoints);
  const tool = useEditorStore((s) => s.tool);
  const dotCut = useEditorStore((s) => s.dotCut);
  const zoom = useEditorStore((s) => s.zoom);
  // The კუთხეები tab open: every corner marked, green where it fills and red
  // where it does not (the user, 2026-12-21).
  const cornersOn = useEditorStore((s) => s.inspectorOpen && s.inspectorTab === 'corners');

  /**
   * Which way each line's panels will stand, worked out across the whole
   * layout rather than line by line - a line's neighbour knows better than the
   * line does. Resolved with the same function the fill uses, so the ticks
   * below promise exactly what gets built.
   */
  const sides = useMemo(
    () => sidesFromNeighbours(sketch, { height: 1, includeCorners: true }),
    [sketch],
  );

  /**
   * Which lines are done, wrong, or still bare - coloured on the drawing, so
   * what is left to do shows without opening anything. Deferred: a drag moves
   * pieces every frame, and the colours can follow a beat behind it.
   */
  const pieces = useDeferredValue(useEditorStore((s) => s.pieces));
  const materials = useEditorStore((s) => s.materials);
  const status = useMemo(
    () => lineStatuses(sketch, pieces, new Map(materials.map((m) => [m.id, m]))),
    [sketch, pieces, materials],
  );

  // The pen's target is drawn even on an empty surface: the first vertex is
  // the one that most needs to land on a square, and with nothing else on the
  // drawing there was nothing to render and so nothing to aim with.
  if (!sketch.length && !penPoints.length && !(tool === 'pen' && preview)) return null;
  const chosen = new Set(selected);
  // One stretch picked out of one line: only that stretch is drawn picked, not
  // the whole line around it (the user, 2026-12-21). A double click picks the
  // whole line, and then all of it lights up.
  const partOnly = !!part && selected.length === 1 && selected[0] === part.pathId;
  const hair = 1.5 / zoom;

  // The leg the new junction would land on, for measuring against its ends.
  const hoveredPath = hover ? sketch.find((k) => k.id === hover.pathId) : undefined;
  const hoveredLeg = hoveredPath ? (segments(hoveredPath)[hover!.index] ?? null) : null;

  return (
    <svg
      className="sketch-layer"
      style={{ left: 0, top, width: worldW, height: worldH }}
      viewBox={`0 ${top} ${worldW} ${worldH}`}
      // The pen needs the surface underneath to hear the pointer, and a line
      // is picked by proximity in the canvas rather than by hitting it.
      pointerEvents="none"
    >
      {sketch.map((path, i) => (
        <g key={path.id} className={`line-${status.get(path.id) ?? 'empty'}`}>
          <PathShape
            path={path}
            side={sides[i] ?? outwardSide(path)}
            chosen={chosen.has(path.id) && !partOnly}
            hair={hair}
            hover={hover?.pathId === path.id ? hover : null}
            part={part?.pathId === path.id && chosen.has(path.id) ? part : null}
          />
        </g>
      ))}

      {cornersOn &&
        sketch.map((path, i) =>
          cornerKinds(path, sides[i] ?? outwardSide(path)).map((c) => (
            <CornerTint key={`${path.id}:${c.x}:${c.y}`} corner={c} hair={hair} />
          )),
        )}

      {/* The stretch picked out of the line, corner to corner - what the
          recommendation tab is filling. */}
      {span && selected.length === 1 && selected[0] === span.pathId && <SpanMark span={span} hair={hair} />}

      {/* Where the pen is, which is never quite where the pointer is.
          The vertex lands on a corner of the grid, so the corner it has picked
          is drawn on the corner rather than under the hand — otherwise the only
          way to find out where a click would go is to click. */}
      {tool === 'pen' && preview && <PenTarget at={preview} hair={hair} />}

      {/* The junction a click would add, sitting on the line it would go on,
          and how far it is from the junctions either side of it. Placing one is
          a measurement — "a wall goes off 120 from that corner" — so the two
          numbers have to be there before the click, not after it. */}
      {addAt && <AddMark at={addAt} leg={hoveredLeg} hair={hair} />}

      {/* The წერტილები tool on a dot already there: the length either side of
          it, so a dot put down earlier can be read back the same way. */}
      {tool === 'dots' && hoveredPath && hover?.vertex !== undefined && (
        <DotLengths path={hoveredPath} vertex={hover.vertex} hair={hair} />
      )}

      {/* Cutting: the stretch a click would take out, in red, with its length. */}
      {tool === 'dots' && dotCut && hoveredLeg && hover?.vertex === undefined && (
        <CutMark leg={hoveredLeg} hair={hair} />
      )}

      {/* The path in progress: same geometry, drawn as provisional. */}
      {tool === 'pen' && penPoints.length > 0 && (
        <>
          {/* Each leg already placed, measured. Reading the run back as it is
              drawn is the difference between laying out a plan and guessing. */}
          {segments({ id: 'draft', points: penPoints }).map(([a, b], i) => (
            <LegLabel key={i} a={a} b={b} hair={hair} className="sketch-measure" />
          ))}
          <polyline
            className="sketch-draft"
            points={penPoints.map((p) => `${p.x},${p.y}`).join(' ')}
            strokeWidth={hair * 1.2}
          />
          {penPoints.map((p, i) => (
            <circle key={i} className="sketch-vertex" cx={p.x} cy={p.y} r={hair * 2.6} />
          ))}
          {/* The leg that would be drawn by the next click, already squared
              and snapped, so the constraint is visible before committing. */}
          {preview && (
            <>
              <line
                className="sketch-rubber"
                x1={penPoints[penPoints.length - 1].x}
                y1={penPoints[penPoints.length - 1].y}
                x2={preview.x}
                y2={preview.y}
                strokeWidth={hair}
              />
              {/* The leg you are about to commit, and what the run comes to if
                  you do. Both are decisions being made right now. */}
              <LegLabel
                a={penPoints[penPoints.length - 1]}
                b={preview}
                hair={hair}
                className="sketch-measure live"
                extra={`სულ ${Math.round(
                  pathLength({ id: 'd', points: [...penPoints, preview] }),
                )}`}
              />
              {/* How far the run still is from closing, and whether it is
                  lined up to. */}
              {penPoints.length > 1 && <CloseGuide first={penPoints[0]} at={preview} hair={hair} />}
            </>
          )}
        </>
      )}
    </svg>
  );
}

/**
 * One leg's length, set just off the line and along it — the same place a
 * dimension goes on a drawing, and clear of the line it describes.
 */
/**
 * The stretch picked out of a line, drawn over it in its own colour with its
 * own length - the empty part between the pieces either side, beside the
 * whole leg's length the dimension layer shows (the user, 2026-11-01: both at
 * once, told apart at a glance). The label sits on the line itself: the leg's
 * own length is set off to one side of it, and a wall's other face, with its
 * lengths, is a few centimetres away on the other.
 */
/**
 * A corner's mark while კუთხეები is open: a see-through square in the quarter
 * its panels stand in - inside the bend, green, for a corner the tab fills;
 * outside it, red, for one it leaves. 25 cm a side, so it reads as the place
 * the corner profile goes, and never less than a few pixels.
 */
function CornerTint({ corner: c, hair }: { corner: CornerKind; hair: number }) {
  const s = Math.max(25, hair * 14);
  // Inside the bend is between the two legs; outside it, the opposite quarter.
  const k = c.works ? s : -s;
  const u = { x: c.back.x * k, y: c.back.y * k };
  const w = { x: c.on.x * k, y: c.on.y * k };
  const pts = [
    [c.x, c.y],
    [c.x + u.x, c.y + u.y],
    [c.x + u.x + w.x, c.y + u.y + w.y],
    [c.x + w.x, c.y + w.y],
  ];
  return (
    <polygon
      className={`corner-tint ${c.works ? 'works' : 'skips'}`}
      points={pts.map((p) => p.join(',')).join(' ')}
      strokeWidth={hair}
    />
  );
}

function SpanMark({ span, hair }: { span: LineSpan; hair: number }) {
  const pts = span.points;
  // The longest leg of the stretch carries the label.
  let best = 0;
  let bestLen = -1;
  for (let i = 0; i + 1 < pts.length; i++) {
    const len = legLength(pts[i], pts[i + 1]);
    if (len > bestLen) {
      best = i;
      bestLen = len;
    }
  }
  const a = pts[best];
  const b = pts[best + 1] ?? a;
  // A third of the way along rather than halfway: the leg's own length is at
  // its middle, and a stretch's middle is usually close to that.
  const mx = a.x + (b.x - a.x) * 0.3;
  const my = a.y + (b.y - a.y) * 0.3;
  const text = `${Math.round(span.length * 10) / 10} სმ`;
  const font = hair * 8;
  const w = text.length * font * 0.62 + hair * 8;
  const h = font * 1.6;
  const tick = (p: { x: number; y: number }, q: { x: number; y: number }, key: string) => {
    const m = leftNormal(legDir(p, q));
    return (
      <line
        key={key}
        className="sketch-span-tick"
        x1={p.x + m.x * hair * 7}
        y1={p.y + m.y * hair * 7}
        x2={p.x - m.x * hair * 7}
        y2={p.y - m.y * hair * 7}
        strokeWidth={hair * 2}
      />
    );
  };
  return (
    <g className="sketch-span-mark" pointerEvents="none">
      <polyline
        className="sketch-span"
        points={pts.map((p) => `${p.x},${p.y}`).join(' ')}
        strokeWidth={hair * 6}
        fill="none"
      />
      {pts.length > 1 && tick(pts[0], pts[1], 'start')}
      {pts.length > 1 && tick(pts[pts.length - 1], pts[pts.length - 2], 'end')}
      <rect className="sketch-span-pill" x={mx - w / 2} y={my - h / 2} width={w} height={h} rx={h / 2} />
      <text className="sketch-span-label" x={mx} y={my} fontSize={font} textAnchor="middle" dominantBaseline="central">
        {text}
      </text>
    </g>
  );
}

function LegLabel({
  a,
  b,
  hair,
  className,
  extra,
}: {
  a: { x: number; y: number };
  b: { x: number; y: number };
  hair: number;
  className: string;
  extra?: string;
}) {
  const len = Math.round(legLength(a, b));
  if (!len) return null;
  const across = isHorizontal(a, b);
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  return (
    <text
      className={className}
      x={across ? mx : mx + hair * 4}
      y={across ? my - hair * 3 : my}
      fontSize={hair * 8}
      textAnchor={across ? 'middle' : 'start'}
      dominantBaseline={across ? 'auto' : 'middle'}
    >
      {len} სმ{extra ? ` · ${extra}` : ''}
    </text>
  );
}

function PathShape({
  path,
  side,
  chosen,
  hair,
  hover,
  part,
}: {
  path: SketchPath;
  /** which way the panels will stand, as the fill worked it out */
  side: 1 | -1;
  chosen: boolean;
  hair: number;
  hover: SegmentHit | null;
  part: { kind: 'leg' | 'vertex'; index: number } | null;
}) {
  const legs = segments(path);
  // What the pointer is over, and what is being worked on, said separately: one
  // is a promise about the next click and the other is a statement about the
  // last one, and a layout being edited needs both at once.
  const hotLeg = hover && hover.vertex === undefined ? hover.index : null;
  const hotVertex = hover?.vertex ?? null;
  const pickedLeg = part?.kind === 'leg' ? part.index : null;
  const pickedVertex = part?.kind === 'vertex' ? part.index : null;

  /**
   * Which side of the line the formwork will stand on, drawn as short ticks
   * off each leg the way a section arrow is. The one thing about a line that
   * its coordinates do not record is which face of the pour it is, and finding
   * out by filling it and looking is a poor way to ask.
   */
  return (
    <g className={`sketch-path${chosen ? ' chosen' : ''}${path.perimeter === 'inner' ? ' inner' : ''}`}>
      {legs.map(([a, b], i) => {
        const d = legDir(a, b);
        const nrm = leftNormal(d);
        const reach = hair * 5;
        return [0.3, 0.7].map((t) => {
          const x = a.x + (b.x - a.x) * t;
          const y = a.y + (b.y - a.y) * t;
          return (
            <line
              key={`s${i}-${t}`}
              className="sketch-side"
              x1={x}
              y1={y}
              x2={x + side * nrm.x * reach}
              y2={y + side * nrm.y * reach}
              strokeWidth={hair}
            />
          );
        });
      })}
      {/* Drawn twice: a dark rim, then the line on top of it. A single stroke
          disappeared wherever it ran along a grid line, and a layout set out
          on the module runs along one nearly the whole way. */}
      {legs.map(([a, b], i) => (
        <line
          key={`u${i}`}
          className="sketch-under"
          x1={a.x}
          y1={a.y}
          x2={b.x}
          y2={b.y}
          strokeWidth={hair * 3.4}
        />
      ))}
      {legs.map(([a, b], i) => (
        <line
          key={i}
          className={pickedLeg === i ? 'picked' : hotLeg === i ? 'hot' : undefined}
          x1={a.x}
          y1={a.y}
          x2={b.x}
          y2={b.y}
          strokeWidth={hair * (pickedLeg === i ? 3 : hotLeg === i ? 2.6 : 1.8)}
        />
      ))}
      {/* Leg lengths and the run's total are drawn by the dimension layer, which
          puts each at the middle of what it measures and keeps them clear of
          each other. The total used to sit at the run's first corner, where it
          read as the length of the leg beside it. */}
      {/* Vertices, so a corner reads as a decision rather than a kink. */}
      {path.points.map((p, i) => (
        <circle
          key={i}
          className={`sketch-vertex${
            pickedVertex === i ? ' picked' : hotVertex === i ? ' hot' : ''
          }`}
          cx={p.x}
          cy={p.y}
          r={hair * (pickedVertex === i ? 4.2 : hotVertex === i ? 3.6 : 2.4)}
        />
      ))}
    </g>
  );
}

/**
 * The grid corner the pen has hold of.
 *
 * A crosshair rather than a dot, because the two arms say WHICH corner: they
 * run along the two grid lines that cross there, so the mark reads as being on
 * the intersection even when the pointer has drifted a couple of centimetres
 * off it. The whole point of ruling the surface in fives is being able to set
 * out to it, and that needs the pen to show where it has landed.
 */
function PenTarget({ at, hair }: { at: Point; hair: number }) {
  const arm = hair * 10;
  return (
    <g className="pen-target">
      <line x1={at.x - arm} y1={at.y} x2={at.x + arm} y2={at.y} strokeWidth={hair} />
      <line x1={at.x} y1={at.y - arm} x2={at.x} y2={at.y + arm} strokeWidth={hair} />
      <circle cx={at.x} cy={at.y} r={hair * 2.2} strokeWidth={hair} />
    </g>
  );
}

/**
 * A junction about to be placed, with the two distances that decide where.
 *
 * Both ends of the leg get a figure, because "120 from this corner" and "180
 * from that one" are the same placement described from either side and people
 * work from whichever end they measured from on site.
 */
function AddMark({
  at,
  leg,
  hair,
}: {
  at: Point;
  leg: [Point, Point] | null;
  hair: number;
}) {
  const back = leg ? Math.round(legLength(leg[0], at)) : 0;
  const on = leg ? Math.round(legLength(at, leg[1])) : 0;
  return (
    <g>
      <circle className="sketch-add" cx={at.x} cy={at.y} r={hair * 3.4} strokeWidth={hair} />
      {leg && back > 0 && (
        <text
          className="sketch-measure live"
          x={(leg[0].x + at.x) / 2}
          y={(leg[0].y + at.y) / 2 - hair * 3}
          fontSize={hair * 8}
          textAnchor="middle"
        >
          {back} სმ
        </text>
      )}
      {leg && on > 0 && (
        <text
          className="sketch-measure live"
          x={(at.x + leg[1].x) / 2}
          y={(at.y + leg[1].y) / 2 - hair * 3}
          fontSize={hair * 8}
          textAnchor="middle"
        >
          {on} სმ
        </text>
      )}
    </g>
  );
}

/**
 * Where the run has to come back to, and how far off it is.
 *
 * Closing an outline means landing exactly on the point it started from, and by
 * eye that is a guess: the two ends look joined at any zoom where the whole run
 * fits on screen, and are two centimetres apart. So the distance back is always
 * shown, and the moment the pen lines up with the start on either axis a guide
 * is drawn all the way to it — which is the one thing that makes the last two
 * legs land square instead of nearly.
 *
 * The pen also snaps to the start point itself, so being told you are lined up
 * and then missing anyway is not possible.
 */
function CloseGuide({
  first,
  at,
  hair,
}: {
  first: Point;
  at: Point;
  hair: number;
}) {
  const dx = Math.abs(at.x - first.x);
  const dy = Math.abs(at.y - first.y);
  const onAxis = dx < 0.01 || dy < 0.01;
  const away = Math.round(Math.hypot(at.x - first.x, at.y - first.y));
  if (!away) return null;

  return (
    <g>
      {/* Lined up: the guide runs the whole way back, so the remaining leg is
          visibly the only thing left to draw. */}
      {onAxis && (
        <line
          className="sketch-close-guide"
          x1={at.x}
          y1={at.y}
          x2={first.x}
          y2={first.y}
          strokeWidth={hair}
        />
      )}
      <circle
        className={`sketch-close-target${onAxis ? ' aligned' : ''}`}
        cx={first.x}
        cy={first.y}
        r={hair * 4}
        strokeWidth={hair}
      />
      <text
        className={`sketch-measure live${onAxis ? ' aligned' : ''}`}
        x={(at.x + first.x) / 2}
        y={(at.y + first.y) / 2 - hair * 3}
        fontSize={hair * 8}
        textAnchor="middle"
      >
        {onAxis ? `დახურვამდე ${away} სმ` : `${away} სმ`}
      </text>
    </g>
  );
}

/**
 * The two lengths either side of a dot already on a line - the legs it joins,
 * each labelled at its middle.
 */
function DotLengths({ path, vertex, hair }: { path: SketchPath; vertex: number; hair: number }) {
  const n = path.points.length;
  const at = path.points[vertex];
  const prev = vertex > 0 ? path.points[vertex - 1] : path.closed && n > 2 ? path.points[n - 1] : null;
  const next = vertex < n - 1 ? path.points[vertex + 1] : path.closed && n > 2 ? path.points[0] : null;
  return (
    <g pointerEvents="none">
      <circle className="sketch-add" cx={at.x} cy={at.y} r={hair * 3.4} strokeWidth={hair} />
      {prev && <LegLabel a={prev} b={at} hair={hair} className="sketch-measure live" />}
      {next && <LegLabel a={at} b={next} hair={hair} className="sketch-measure live" />}
    </g>
  );
}

/** The stretch between two dots that a click with ამოჭრა would take out. */
function CutMark({ leg, hair }: { leg: [Point, Point]; hair: number }) {
  const [a, b] = leg;
  return (
    <g pointerEvents="none">
      <line className="sketch-cut" x1={a.x} y1={a.y} x2={b.x} y2={b.y} strokeWidth={hair * 5} />
      <LegLabel a={a} b={b} hair={hair} className="sketch-measure live cut" extra="ამოჭრა" />
    </g>
  );
}
