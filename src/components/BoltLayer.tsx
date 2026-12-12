import { useMemo, type PointerEvent as ReactPointerEvent } from 'react';
import { useEditorStore, useKindsOn } from '../store/useEditorStore';
import {
  LATCH_DEPTH_CM,
  LATCH_LEN_CM,
  NUT_CM,
  WASHER_CM,
  WASHER_T_CM,
  WING_HUB_CM,
  WING_SPAN_CM,
  type Bolt,
  type BoltKind,
  type LatchSpot,
  type Rod,
  type RodEnd,
} from '../lib/bolts';
import { markedRodLength, planMarks } from '../lib/boltMarks';
import { BOLT_COLORS as C } from '../lib/boltStyle';

/**
 * A კონექტორი mark on every joint that takes one - see `lib/bolts.ts` for which.
 *
 * Drawn the way the user sketched it: a yellow disc with a bolt across it and a
 * red stroke through, sitting on the joint. Screen space, like the gap marks,
 * so the stroke stays crisp; the disc grows with the zoom until it is about a
 * panel thick, and never shrinks past something a pointer could find.
 *
 * A mark can be taken hold of: pressing on it puts a real კუთხის კონექტორი
 * there and starts dragging it (`onGrab`), so a joint the rule got wrong for
 * this site is moved, not argued with. A joint with a connector already placed
 * on it shows that piece instead of a mark.
 */
// A quarter smaller than it was (the user, 2026-10-23), so it no longer covers
// what shares its joint.
export const MIN_R_PX = 3.75;
export const MAX_R_PX = 10.5;
export const R_CM = 4.5;

/** The mark's radius in screen px at a zoom. */
export const markRadiusPx = (zoom: number) => Math.max(MIN_R_PX, Math.min(MAX_R_PX, R_CM * zoom));

/**
 * The mark itself: disc, bolt, red stroke. `px` is one screen pixel in the
 * units it is drawn in, so the strokes stay the same on screen whether it is
 * drawn in screen space here or in world cm as a placed piece.
 */
/**
 * The coloured ring round each kind of connector disc (the user, 2026-11-07):
 * a soft glow so the three read apart at a glance - blue the 25 სმ
 * კონექტორი, pink the წაჭრილი გაიკა, green the whole-head 40.
 */
export const RING = {
  connector: '#2f9bff',
  halfHead: '#ff4fa3',
  fullHead: '#22c55e',
} as const;

export function ConnectorGlyph({
  cx,
  cy,
  r,
  px = 1,
  kind = 'tee',
  label = '25',
  head = 'none',
  ring,
}: {
  cx: number;
  cy: number;
  r: number;
  px?: number;
  kind?: BoltKind;
  /** its length in cm, written in the disc (the user, 2026-11-07): 25 for a connector, 40 for the 40 სმ შტირი */
  label?: string;
  /**
   * The head at the top of the red stroke, as the user drew it: none for a
   * connector, a cut-open ring for the წაჭრილი გაიკა (half head), a whole one
   * for the full head.
   */
  head?: 'none' | 'half' | 'full';
  /** the glowing ring's colour; by default the one its head names - see `RING` */
  ring?: string;
}) {
  const glow = ring ?? (head === 'half' ? RING.halfHead : head === 'full' ? RING.fullHead : RING.connector);
  const d = r * 0.7;
  const disc = kind === 'corner' ? C.corner : C.tee;
  const hr = r * 0.17;
  // The red stroke, 30% shorter than it was (the user, 2026-11-07).
  const s = d * 0.7;
  const hx = cx - s * 0.6;
  const hy = cy - s;
  return (
    <g className={`bolt-glyph ${kind}`}>
      {/* the glow: a soft wide halo, then the ring itself - plain strokes, so
          the printed sheet draws it too */}
      <circle className="bolt-halo" cx={cx} cy={cy} r={r + 2 * px} fill="none" stroke={glow} strokeOpacity={0.3} style={{ strokeWidth: 4.5 * px }} />
      <circle className="bolt-disc" cx={cx} cy={cy} r={r} fill={disc.fill} stroke={glow} style={{ strokeWidth: 1.8 * px }} />
      <line
        className="bolt-bar"
        x1={cx - d}
        y1={cy}
        x2={cx + d}
        y2={cy}
        stroke={C.bar}
        strokeLinecap="round"
        style={{ strokeWidth: 2 * px }}
      />
      <line
        className="bolt-slash"
        stroke={C.slash}
        strokeLinecap="round"
        x1={cx - s * 0.6}
        y1={cy - s}
        x2={cx + s * 0.6}
        y2={cy + s}
        style={{ strokeWidth: 1.6 * px }}
      />
      {head === 'full' && (
        <circle cx={hx} cy={hy - hr * 0.6} r={hr} fill="none" stroke={C.slash} style={{ strokeWidth: 1.4 * px }} />
      )}
      {head === 'half' && (
        // A ring with a bite out of its top-left: the head cut down.
        <path
          d={`M ${hx - hr * 0.7} ${hy - hr * 1.3} A ${hr} ${hr} 0 1 0 ${hx + hr * 0.2} ${hy - hr * 1.6}`}
          fill="none"
          stroke={C.slash}
          strokeLinecap="round"
          style={{ strokeWidth: 1.4 * px }}
        />
      )}
      {label && (
        <text
          x={cx + d * 0.62}
          y={cy - d * 0.12}
          textAnchor="middle"
          fontSize={r * 0.42}
          fontWeight={600}
          fill={C.slash}
          style={{ stroke: 'none' }}
        >
          {label}
        </text>
      )}
    </g>
  );
}

/**
 * A შტირი is drawn as a thin bar - thinner than its catalog 3 cm, so it reads
 * as a rod through the wall and not a board across it - but never so thin it
 * disappears when zoomed out.
 */
const ROD_MIN_PX = 2;
const ROD_CM = 1.6;

/**
 * A ქანჩი + დისკო seen from above, on the face at (`x`, `y`) facing `rot`:
 * the washer, a thin plate across the rod flat against the face, the nut on
 * it, and the light wing piece past the nut - one item, as the user set it
 * (2026-10-23), not a ჩამკეტი fix of its own. True size in cm times `scale`
 * (units per cm), but never smaller than a few of `px` (units per screen
 * pixel), so it stays readable zoomed out.
 */
/** The ბარაშკა პატარა's colours: the default nut's, in bronze-brown (the user, 2026-11-08). */
const SMALL = {
  washer: { fill: '#b08257', stroke: '#5a3a1c' },
  nut: { fill: '#7a5230', stroke: '#3d2610' },
  wing: { fill: '#d1a77a', stroke: '#6b4523' },
  wingHole: '#7a5230',
};

export function NutGlyph({
  x,
  y,
  rot,
  scale,
  px = 1,
  brown = false,
}: {
  x: number;
  y: number;
  rot: number;
  scale: number;
  px?: number;
  /** the ბარაშკა პატარა, brown so it reads apart from the default ქანჩი + დისკო */
  brown?: boolean;
}) {
  const col = brown ? SMALL : C;
  const wt = Math.max(WASHER_T_CM * scale, 2 * px);
  const ww = Math.max(WASHER_CM * scale, 9 * px);
  const nut = Math.max(NUT_CM * scale, 4 * px);
  const hub = Math.max(WING_HUB_CM * scale, 4 * px);
  const wings = Math.max(WING_SPAN_CM * scale, 11 * px);
  return (
    <g className={`nut-glyph${brown ? ' brown' : ''}`} transform={`translate(${x} ${y}) rotate(${rot})`}>
      <rect className="nut-washer" fill={col.washer.fill} stroke={col.washer.stroke} x={0} y={-ww / 2} width={wt} height={ww} rx={wt / 3} style={{ strokeWidth: px }} />
      <rect className="nut-nut" fill={col.nut.fill} stroke={col.nut.stroke} x={wt} y={-nut / 2} width={nut} height={nut} rx={nut / 5} style={{ strokeWidth: px }} />
      <g transform={`translate(${wt + nut + hub / 2} 0)`}>
        <WingShape hub={hub} wings={wings} px={px} brown={brown} />
      </g>
    </g>
  );
}

/**
 * A wing nut seen from above, centred on the rod with its wings across it: a
 * rounded hub and two lobes, in the hub's own units. The end of every
 * ქანჩი + დისკო.
 */
export function WingShape({ hub, wings, px = 1, brown = false }: { hub: number; wings: number; px?: number; brown?: boolean }) {
  const lobe = wings / 2 - hub / 2;
  const w = hub * 0.55;
  const col = brown ? SMALL : C;
  return (
    <g className="wing-shape" style={{ strokeWidth: px }}>
      <rect className="wing-lobe" fill={col.wing.fill} stroke={col.wing.stroke} x={-w / 2} y={-wings / 2} width={w} height={wings} rx={w / 2} />
      <rect className="wing-hub" fill={col.wing.fill} stroke={col.wing.stroke} x={-hub / 2} y={-hub / 2} width={hub} height={hub} rx={hub / 3} />
      <circle className="wing-hole" fill={col.wingHole} r={Math.max(hub * 0.16, lobe * 0.05)} />
    </g>
  );
}

/**
 * A ჩამკეტი fix seen from above, in its own units: the clamp lying along the
 * wall across the joint (local y), its jaws on the two frames, and the wedge
 * driven through it standing out of the face (local +x).
 */
export function ClampShape({ len, thick, px = 1 }: { len: number; thick: number; px?: number }) {
  const jaw = len * 0.18;
  const wedge = Math.max(thick * 0.45, px * 1.5);
  return (
    <g className="clamp-shape" style={{ strokeWidth: px }}>
      <rect className="clamp-body" fill={C.latch.fill} stroke={C.latch.stroke} x={-thick / 2} y={-len / 2} width={thick} height={len} rx={thick / 2.5} />
      <rect className="clamp-jaw" fill={C.latch.stroke} x={-thick / 2} y={-len / 2} width={thick} height={jaw} rx={thick / 2.5} />
      <rect className="clamp-jaw" fill={C.latch.stroke} x={-thick / 2} y={len / 2 - jaw} width={thick} height={jaw} rx={thick / 2.5} />
      <rect className="clamp-wedge" fill={C.latchWedge} stroke={C.latch.stroke} x={-thick / 2} y={-wedge / 2} width={thick * 1.6} height={wedge} rx={wedge / 3} />
    </g>
  );
}

/**
 * A ჩამკეტი fix at (`x`, `y`) - its middle, on the frame just in from the
 * outside of the face - facing out `rot`. Sizes as `NutGlyph`.
 */
export function ClampGlyph({
  x,
  y,
  rot,
  scale,
  px = 1,
}: {
  x: number;
  y: number;
  rot: number;
  scale: number;
  px?: number;
}) {
  const len = Math.max(LATCH_LEN_CM * scale, 9 * px);
  const thick = Math.max(LATCH_DEPTH_CM * scale, 3.5 * px);
  return (
    <g className="clamp-glyph" transform={`translate(${x} ${y}) rotate(${rot})`}>
      <ClampShape len={len} thick={thick} px={px} />
    </g>
  );
}

/** A placed შტირი, from tip to tip along its own x: the same thin bar as the marks. */
export function RodGlyph({ length, scale, px = 1 }: { length: number; scale: number; px?: number }) {
  const t = Math.max(ROD_CM * scale, ROD_MIN_PX * px);
  return (
    <g className="rod-glyph">
      <rect className="rod-hit" fill="none" x={-length / 2} y={-Math.max(t, 10 * px) / 2} width={length} height={Math.max(t, 10 * px)} />
      <rect className="rod-bar" fill={C.rod.fill} stroke={C.rod.stroke} x={-length / 2} y={-t / 2} width={length} height={t} rx={t / 2} />
    </g>
  );
}

export function BoltLayer({
  onGrab,
  onGrabRod,
  onGrabLatch,
  onGrabNut,
}: {
  onGrab?: (e: ReactPointerEvent, bolt: Bolt) => void;
  onGrabRod?: (e: ReactPointerEvent, rod: Rod) => void;
  onGrabLatch?: (e: ReactPointerEvent, spot: LatchSpot) => void;
  onGrabNut?: (e: ReactPointerEvent, end: RodEnd) => void;
}) {
  const pieces = useEditorStore((s) => s.pieces);
  const materials = useEditorStore((s) => s.materials);
  const zoom = useEditorStore((s) => s.zoom);
  const panX = useEditorStore((s) => s.panX);
  const panY = useEditorStore((s) => s.panY);
  const stageW = useEditorStore((s) => s.stageW);
  const stageH = useEditorStore((s) => s.stageH);
  const tool = useEditorStore((s) => s.tool);

  const byId = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);
  // One mark per spot - a stacked course shares its joints and rods in plan.
  // The printed sheet draws from the same list.
  // Only the kinds the drawing has on - nothing appears by itself.
  const on = useKindsOn();
  const marks = useMemo(() => planMarks(pieces, byId, on), [pieces, byId, on]);
  // A kind switched off in the ჭანჭიკები menu leaves the plan, marks and all.
  const shown = useEditorStore((s) => s.boltsShown);
  // Lit from ძებნა: drawn whatever the eye says, and glowing (2026-12-12).
  const found = useEditorStore((s) => s.foundMaterialIds);
  const lit = (k: string) => found.includes('kind:' + k);
  const spots = shown.connectors || lit('connectors') ? marks.connectors : [];
  const rods = shown.rods || lit('rods') ? marks.rods : [];
  const ends = shown.nuts || lit('nuts') ? marks.nuts : [];
  const latches = shown.latches || lit('latches') ? marks.latches : [];

  if (spots.length === 0 && rods.length === 0 && ends.length === 0 && latches.length === 0) return null;
  const r = markRadiusPx(zoom);
  // Only the select tool takes hold of things; with the pen or the measure tool
  // out, a press on a mark is a press on the drawing under it.
  const grabbable = !!onGrab && tool === 'select';
  const rodsGrabbable = !!onGrabRod && tool === 'select';
  const latchesGrabbable = !!onGrabLatch && tool === 'select';
  const nutsGrabbable = !!onGrabNut && tool === 'select';
  const thick = Math.max(ROD_MIN_PX, ROD_CM * zoom);

  return (
    <svg className="bolt-layer" width={stageW} height={stageH} aria-hidden="true">
      {/* Bottom to top: the connector discs, then the rods, nuts and clamps
          over them - a disc on a joint must never hide what shares it. */}
      {spots.map((b) => {
        const x = b.x * zoom + panX;
        const y = b.y * zoom + panY;
        if (x < -r || y < -r || x > stageW + r || y > stageH + r) return null;
        return (
          <g
            key={`${b.x}:${b.y}`}
            className={`bolt${grabbable ? ' grabbable' : ''}${lit('connectors') ? ' bolt-lit' : ''}`}
            onPointerDown={grabbable ? (e) => onGrab(e, b) : undefined}
          >
            <ConnectorGlyph cx={x} cy={y} r={r} kind={b.kind} />
          </g>
        );
      })}
      {rods.map((rod) => {
        // As long as the catalog rod that would go there, so the tips stand
        // out past the nuts the way they do on site.
        const len = markedRodLength(materials, rod);
        const mid = (rod.from + rod.to) / 2;
        const a = (mid - len / 2) * zoom;
        const b = (mid + len / 2) * zoom;
        const at = rod.at * zoom;
        const hit = Math.max(thick, 10);
        const bar = (t: number) =>
          rod.dir === 'v'
            ? { x: at + panX - t / 2, y: a + panY, width: t, height: b - a }
            : { x: a + panX, y: at + panY - t / 2, width: b - a, height: t };
        const box = bar(hit);
        if (box.x > stageW || box.y > stageH || box.x + box.width < 0 || box.y + box.height < 0) return null;
        return (
          <g
            key={`rod:${rod.dir}:${rod.x}:${rod.y}`}
            className={`rod-mark${rodsGrabbable ? ' grabbable' : ''}${lit('rods') ? ' bolt-lit' : ''}`}
            onPointerDown={rodsGrabbable ? (e) => onGrabRod(e, rod) : undefined}
          >
            {/* a wider band nobody sees, so a thin rod is still easy to take hold of */}
            <rect className="rod-hit" {...box} />
            <rect className="rod-bar" {...bar(thick)} rx={thick / 2} />
          </g>
        );
      })}
      {/* ქანჩი + დისკო on every rod end nothing has been placed on. */}
      {ends.map((e) => (
        <g
          key={`nut:${e.x}:${e.y}:${e.rot}`}
          className={`nut-mark${nutsGrabbable ? ' grabbable' : ''}${lit('nuts') ? ' bolt-lit' : ''}`}
          onPointerDown={nutsGrabbable ? (ev) => onGrabNut(ev, e) : undefined}
        >
          <NutGlyph x={e.x * zoom + panX} y={e.y * zoom + panY} rot={e.rot} scale={zoom} />
        </g>
      ))}
      {/* ჩამკეტი fix by every rod end nothing has been placed on, topmost: the
          smallest thing here, and taken hold of like a rod. */}
      {latches.map((l) => (
        <g
          key={`latch:${l.x}:${l.y}`}
          className={`latch-mark${latchesGrabbable ? ' grabbable' : ''}${lit('latches') ? ' bolt-lit' : ''}`}
          onPointerDown={latchesGrabbable ? (e) => onGrabLatch(e, l) : undefined}
        >
          <ClampGlyph x={l.x * zoom + panX} y={l.y * zoom + panY} rot={l.rot} scale={zoom} />
        </g>
      ))}
    </svg>
  );
}
