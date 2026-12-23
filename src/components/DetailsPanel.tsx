import { POST_KIT_PARTS } from '../lib/posts';
import { DRAW_STEP_CM } from '../lib/geometry';
import { useMemo, useState } from 'react';
import { useEditorStore } from '../store/useEditorStore';
import { ADMIN_ONLY_TITLE, useCanEditDrawings, useCanManageCatalog } from '../store/useAuthStore';
import type { Material } from '../types';
import { categoryLabel } from '../data/categories';
import { totalStock } from '../lib/inventory';
import { PiecePreview } from './ShapeSvg';
import { Icon } from './Icon';
import { legAngle, legLength, pathLength, segments } from '../lib/sketch';
import { keepWheelOffNumber } from '../lib/numberField';
import type { SketchPath } from '../types';
import { LengthCheckPanel } from './LengthCheckPanel';
import { findWallMate } from '../lib/wallPen';

/** Inspector for the current selection — one piece in detail, or a group summary. */
export function DetailsPanel() {
  const pieces = useEditorStore((s) => s.pieces);
  const materials = useEditorStore((s) => s.materials);
  const selectedIds = useEditorStore((s) => s.selectedIds);
  const rotateSelected = useEditorStore((s) => s.rotateSelected);
  const deleteSelected = useEditorStore((s) => s.deleteSelected);
  const duplicateSelected = useEditorStore((s) => s.duplicateSelected);
  const openDialog = useEditorStore((s) => s.openDialog);
  const canManage = useCanManageCatalog();

  const selectedPieces = useMemo(
    () => pieces.filter((p) => selectedIds.includes(p.id)),
    [pieces, selectedIds],
  );

  const selectedSketches = useEditorStore((s) =>
    s.sketch.filter((k) => s.selectedSketchIds.includes(k.id)),
  );

  // A drawn run is a selection too, and until it could be measured and filled
  // from here, picking one put nothing at all in the inspector. Several at once
  // is the normal case for a building — a layout is a few runs that meet — and
  // that used to fall through to the empty state with no way to fill any of it.
  if (!selectedPieces.length && selectedSketches.length === 1) {
    return <SketchDetails path={selectedSketches[0]} />;
  }
  if (!selectedPieces.length && selectedSketches.length > 1) {
    return <SketchGroupDetails paths={selectedSketches} />;
  }

  if (!selectedPieces.length) {
    return (
      <div className="empty">
        მონიშნე ხაზვის ხაზი - აქ გამოჩნდება მისი ზომები, აწყობის შემოწმება და რა პანელებით
        ჯობია მისი შევსება. ელემენტის მონიშნვით - მისი დეტალები.
        <br />
        <br />
        ცარიელ ადგილას თრევით მონიშნავ რამდენიმეს ერთდროულად. ხაზის მხარეზე <kbd>Shift</kbd> +
        დაწკაპუნება - რეკომენდაცია მხოლოდ იმ მხარისთვის; <kbd>Shift</kbd> + <kbd>Ctrl</kbd> + დაწკაპუნება - შეერთებული ხაზები და მათზე მდგომი ელემენტები; <kbd>Ctrl</kbd> + დაწკაპუნება თითო
        ხაზს ამატებს ან აკლებს.
      </div>
    );
  }

  const actions = (
    <div className="row-actions">
      <button className="btn small" onClick={() => rotateSelected(90)} title="მარჯვნივ 90°"><Icon name="rotate-cw" /> 90°
      </button>
      <button className="btn small" onClick={() => rotateSelected(-90)} title="მარცხნივ 90°"><Icon name="rotate-ccw" /> 90°
      </button>
      <button className="btn small" onClick={duplicateSelected}><Icon name="copy" /> დუბლირება
      </button>
      <button className="btn small" onClick={() => openDialog({ kind: 'array' })}><Icon name="array" /> მასივი
      </button>
      {selectedPieces.length > 1 && (
        <button
          className="btn small"
          onClick={() => openDialog({ kind: 'templates' })}
          title="მონიშნული ელემენტები (და მონიშნული ხაზები) შაბლონად - შემდეგ ნებისმიერ ნახაზში ჩაისმება"
        >
          <Icon name="copy" /> შაბლონად შენახვა
        </button>
      )}
      <button className="btn small danger" onClick={deleteSelected}><Icon name="trash" /> წაშლა
      </button>
    </div>
  );

  // ── Group summary ─────────────────────────────────────────────────────────
  if (selectedPieces.length > 1) {
    const counts = new Map<string, number>();
    for (const p of selectedPieces) counts.set(p.materialId, (counts.get(p.materialId) ?? 0) + 1);

    // Stacked courses sit exactly on top of each other in plan, so without
    // this a selection of four levels looks identical to one.
    const levels = [...new Set(selectedPieces.map((p) => Math.round(p.z ?? 0)))].sort(
      (a, b) => a - b,
    );

    return (
      <div className="details">
        <div className="kv">
          <span className="k">მონიშნულია</span>
          <b>{selectedPieces.length} ელემენტი</b>
        </div>
        <div className="kv">
          <span className="k">სიმაღლე ძირიდან</span>
          <span>
            {levels.length === 1
              ? `${levels[0]} სმ`
              : `${levels.length} რიგი · ${levels[0]}–${levels[levels.length - 1]} სმ`}
          </span>
        </div>
        <div className="kv">
          <span className="k">გადაწევა სიმაღლეზე</span>
          <NudgeElevation />
        </div>
        <div className="kv">
          <span className="k">დასმულია</span>
          <OriginField pieces={selectedPieces} />
        </div>
        <div className="kv">
          <span className="k" title="რამდენ ცალს ნიშნავს თითო მონიშნული ნიშანი">რაოდენობა (თითო ნიშანი)</span>
          <QtyField pieces={selectedPieces} />
        </div>
        <UnseenField pieces={selectedPieces} />
        {[...counts.entries()].map(([materialId, n]) => {
          const m = materials.find((x) => x.id === materialId);
          if (!m) return null;
          return (
            <div className="kv" key={materialId}>
              <span className="k">{m.name}</span>
              <span>{n}</span>
            </div>
          );
        })}
        {actions}
      </div>
    );
  }

  // ── Single piece ──────────────────────────────────────────────────────────
  const piece = selectedPieces[0];
  const material = materials.find((m) => m.id === piece.materialId);
  if (!material) return <div className="empty">მასალა კატალოგში ვერ მოიძებნა.</div>;

  return (
    <div className="details">
      <div className="details-preview">
        <PiecePreview material={material} box={84} />
      </div>

      <div className="kv">
        <span className="k">დასახელება</span>
        <b>{material.name}</b>
      </div>
      <div className="kv">
        <span className="k">კატეგორია</span>
        <span>{categoryLabel(material.category)}</span>
      </div>
      <div className="kv">
        <span className="k">ზომა</span>
        <span>
          {material.w} × {material.h} სმ
        </span>
      </div>
      <div className="kv">
        <span className="k">კოორდინატი</span>
        <PositionField x={piece.x} y={piece.y} />
      </div>
      <div className="kv">
        <span className="k">მოტრიალება</span>
        <RotationField rot={piece.rot} />
      </div>
      <div className="kv">
        <span className="k" title="ნახაზზე ამ ტიპის ყველა ელემენტის ზომა - მხოლოდ ხედი, რაოდენობას არ ცვლის">
          ზომა ნახაზზე (ყველა ასეთი)
        </span>
        <ScaleField materialId={material.id} />
      </div>
      <div className="kv">
        <span className="k">სიმაღლე ძირიდან</span>
        <ElevationField z={piece.z ?? 0} />
      </div>
      <div className="kv">
        <span className="k">დასმულია</span>
        <OriginField pieces={[piece]} />
      </div>
      {POST_KIT_PARTS[material.id] && (
        // A დგარი kit is one object; this is what is in it (2026-12-12).
        <div className="kv">
          <span className="k">შედგენილობა</span>
          <span>{POST_KIT_PARTS[material.id].map(([id, c]) => `${useEditorStore.getState().materials.find((x) => x.id === id)?.name ?? id}${c > 1 ? ` × ${c}` : ''}`).join(' + ')}</span>
        </div>
      )}
      <div className="kv">
        <span className="k">მარაგი</span>
        <span>{totalStock(material)} ცალი</span>
      </div>
      <div className="kv">
        <span className="k">წონა (ერთის)</span>
        <WeightField material={material} />
      </div>
      <div className="kv">
        <span className="k" title="რამდენ ცალს ნიშნავს ეს ერთი ნიშანი ნახაზზე - სიაში და PDF-ში ამდენად ითვლება">
          რაოდენობა (ეს ნიშანი)
        </span>
        <QtyField pieces={[piece]} />
      </div>
      <UnseenField pieces={[piece]} />
      <div className="kv">
        <span className="k">სიმაღლე</span>
        <span>
          {material.h} სმ
          {(piece.z ?? 0) > 0 ? ` · ძირიდან ${Math.round(piece.z ?? 0)} სმ` : ''}
        </span>
      </div>

      {actions}
      <button
        className="btn small full"
        style={{ marginTop: 6 }}
        disabled={!canManage}
        title={canManage ? undefined : ADMIN_ONLY_TITLE}
        onClick={() => openDialog({ kind: 'material', materialId: material.id })}
      ><Icon name="pencil" /> კომპონენტის რედაქტირება
      </button>
    </div>
  );
}

/**
 * Elevation of the piece's underside.
 *
 * The plan cannot show this — two pieces at different heights occupy the same
 * footprint — so this field and the 3D view are the only places a stack is
 * visible at all. Committed on blur and Enter like the rotation field, so
 * typing "300" does not pass through 3, then 30.
 */
function ElevationField({ z }: { z: number }) {
  const setElevation = useEditorStore((s) => s.setElevation);
  const snapStep = useEditorStore((s) => s.snapStep);
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? String(Math.round(z * 10) / 10);

  const commit = (raw: string) => {
    const n = Number(raw.replace(',', '.'));
    if (Number.isFinite(n)) setElevation(n);
    setDraft(null);
  };

  return (
    <span className="rot-field">
      <input
        type="number"
        step={snapStep}
        min={0}
        value={value}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit((e.target as HTMLInputElement).value);
        }}
      />
      <span className="deg">სმ</span>
    </span>
  );
}

/**
 * Raising a mixed selection has to be relative — setting one elevation on four
 * courses would collapse them into each other.
 */
function NudgeElevation() {
  const nudgeElevation = useEditorStore((s) => s.nudgeElevation);
  const snapStep = useEditorStore((s) => s.snapStep);
  const step = Math.max(1, snapStep);

  return (
    <span className="row-actions" style={{ marginTop: 0 }}>
      <button
        className="btn small"
        onClick={() => nudgeElevation(step)}
        title={`ყველა მონიშნული ${step} სმ-ით მაღლა`}
      >
        <Icon name="arrow-up" /> +{step}
      </button>
      <button
        className="btn small"
        onClick={() => nudgeElevation(-step)}
        title={`ყველა მონიშნული ${step} სმ-ით დაბლა`}
      >
        <Icon name="arrow-down" /> −{step}
      </button>
    </span>
  );
}

/** Exact angle for the selection: any degree, not just quarter turns. */
/**
 * How big every piece of this kind is drawn (the user, 2026-11-08): one
 * setting per catalog item, so all the discs of one kind change together.
 */
function ScaleField({ materialId }: { materialId: string }) {
  const scale = useEditorStore((s) => s.materialScale[materialId] ?? 1);
  const setScale = useEditorStore((s) => s.setMaterialScale);
  const pct = Math.round(scale * 100);
  return (
    <span className="rot-field">
      <input
        type="number"
        step={10}
        min={25}
        max={400}
        value={pct}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (Number.isFinite(n) && n > 0) setScale(materialId, n / 100);
        }}
      />
      <span className="deg">%</span>
      <input
        className="rot-slider"
        type="range"
        min={25}
        max={400}
        step={5}
        value={pct}
        onChange={(e) => setScale(materialId, Number(e.target.value) / 100)}
      />
    </span>
  );
}

function RotationField({ rot }: { rot: number }) {
  const setRotation = useEditorStore((s) => s.setRotation);
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? String(Math.round(rot * 10) / 10);

  const commit = (raw: string) => {
    const n = Number(raw.replace(',', '.'));
    if (Number.isFinite(n)) setRotation(n);
    setDraft(null);
  };

  return (
    <span className="rot-field">
      <input
        type="number"
        step={1}
        value={value}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit((e.target as HTMLInputElement).value);
        }}
      />
      <span className="deg">°</span>
      <input
        className="rot-slider"
        type="range"
        min={0}
        max={359}
        step={1}
        value={Math.round(rot)}
        onChange={(e) => setRotation(Number(e.target.value))}
      />
    </span>
  );
}

/**
 * A drawn run: what it measures, and what to do with it.
 *
 * The legs are listed because a layout is specified leg by leg — "the north
 * wall is 4.27 m" — and dragging cannot land on 427 however carefully it is
 * done. Reading them back is half the value; typing over one is the other half.
 */
/**
 * The ranked ways to fill what is selected sit right under these details, in
 * the same tab. On a line with many legs they are below the fold, so this takes
 * you down to them rather than leaving you to find the scroll.
 */
function RecommendButton() {
  return (
    <button
      className="btn small"
      title="საუკეთესო ვარიანტები - როგორ შეივსოს ეს ხაზი"
      onClick={() =>
        document.getElementById('recommendations')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }
    >
      <Icon name="sliders" /> რეკომენდაცია ↓
    </button>
  );
}

/**
 * By hand or by the fill - see `Piece.auto`. Two buttons rather than a
 * checkbox: a mixed selection is neither, and either button makes it one.
 */
function OriginField({ pieces }: { pieces: Array<{ auto?: true }> }) {
  const setSelectedAuto = useEditorStore((s) => s.setSelectedAuto);
  const auto = pieces.filter((p) => p.auto).length;
  const allAuto = auto === pieces.length;
  const allHand = auto === 0;
  return (
    <span className="pen-face">
      <button
        className={`btn small${allHand ? ' engaged' : ''}`}
        aria-pressed={allHand}
        onClick={() => setSelectedAuto(false)}
        title="ხელით დასმული - შევსება მას არ შეცვლის, როცა „ხელით დასმულის შენარჩუნება“ ჩართულია"
      >
        ხელით
      </button>
      <button
        className={`btn small${allAuto ? ' engaged' : ''}`}
        aria-pressed={allAuto}
        onClick={() => setSelectedAuto(true)}
        title="ავტომატური - შევსება მას თავისუფლად ჩაანაცვლებს"
      >
        ავტომატური
      </button>
    </span>
  );
}

function SketchDetails({ path }: { path: SketchPath }) {
  const openDialog = useEditorStore((s) => s.openDialog);
  const deleteSelected = useEditorStore((s) => s.deleteSelected);
  const duplicateSelected = useEditorStore((s) => s.duplicateSelected);
  const part = useEditorStore((s) => s.selectedSketchPart);
  const closeSketchPath = useEditorStore((s) => s.closeSketchPath);
  const setSketchPerimeter = useEditorStore((s) => s.setSketchPerimeter);
  const legs = segments(path);
  // Unset on a line drawn with the free კედელი pen until a side is picked
  // here; the fill reads it as გარე meanwhile.
  const perimeter = path.perimeter;
  const closed = !!path.closed && path.points.length > 2;
  const picked = part?.pathId === path.id && part.kind === 'leg' ? part.index : null;

  return (
    <div className="details">
      <div className="kv">
        <span className="k">მონიშნულია</span>
        <b>{closed ? 'ჩაკეტილი კონტური' : 'ხაზი'}</b>
      </div>
      <div className="kv">
        <span className="k">სულ სიგრძე</span>
        <b>{Math.round(pathLength(path))} სმ</b>
      </div>
      {/* Which face of the pour this line is, and so which side the panels
          stand on. Nothing in the coordinates says it, and getting it wrong
          builds the whole run inside the concrete. */}
      <div className="kv">
        <span className="k">პერიმეტრი</span>
        <span className="pen-face">
          {(
            [
              ['outer', 'გარე', 'ბეტონი ხაზის შიგნითაა - პანელები გარეთ დგება'],
              ['inner', 'შიდა', 'ბეტონი ხაზის გარეთაა - პანელები შიგნით დგება'],
            ] as const
          ).map(([face, label, why]) => (
            <button
              key={face}
              className={`btn small${perimeter === face ? ' engaged' : ''}`}
              onClick={() => setSketchPerimeter([path.id], face)}
              aria-pressed={perimeter === face}
              title={why}
            >
              {label}
            </button>
          ))}
        </span>
      </div>
      {!perimeter && (
        <p className="hint-note" style={{ margin: 0 }}>
          კედლის ხაზი - აირჩიე, რომელ მხარეს დადგეს პანელები: გარე თუ შიდა.
        </p>
      )}
      <WallSideRow path={path} />
      {part?.pathId === path.id && part.kind === 'vertex' && (
        <div className="kv">
          <span className="k">კვანძი</span>
          <b>
            #{part.index + 1} · {Math.round(path.points[part.index]?.x ?? 0)},{' '}
            {Math.round(path.points[part.index]?.y ?? 0)}
          </b>
        </div>
      )}
      <div className="kv">
        <span className="k">მონაკვეთი</span>
        <span>
          {legs.length} · {legs.length > 1 ? `${legs.length - (closed ? 0 : 1)} კუთხე` : 'სწორი'}
        </span>
      </div>

      <div className="leg-list">
        {legs.map(([a, b], i) => (
          <div className={`kv${picked === i ? ' picked' : ''}`} key={i}>
            <span className="k">{i + 1}.</span>
            <span className="leg-fields">
              <LegField pathId={path.id} index={i} cm={legLength(a, b)} locked={closed} />
              {/* The bearing, typed. Dragging can put a wall at roughly forty
                  degrees; only a field can put it at forty. */}
              <AngleField pathId={path.id} index={i} deg={legAngle(a, b)} locked={closed} />
            </span>
          </div>
        ))}
      </div>

      <div className="row-actions">
        <button
          className="btn small primary"
          onClick={() => openDialog({ kind: 'sketch-fill', pathIds: [path.id] })}
        >
          <Icon name="wall" /> შევსება ყალიბით
        </button>
        <RecommendButton />
        {/* Joining the two ends after the fact. Drawing back onto the first
            point closes a run as it is drawn, but a run that was finished open
            had no way back to a loop short of redrawing it. */}
        {path.points.length > 2 && (
          <button
            className="btn small"
            onClick={() => closeSketchPath(path.id, !closed)}
            title={
              closed
                ? 'ბოლო წერტილი აღარ შეუერთდება პირველს'
                : 'ბოლო წერტილი შეუერთდება პირველს და კონტური ჩაიკეტება'
            }
          >
            <Icon name={closed ? 'close' : 'check'} />{' '}
            {closed ? 'კონტურის გახსნა' : 'ბოლოების შეერთება'}
          </button>
        )}
        <button className="btn small" onClick={duplicateSelected} title="Ctrl + D">
          <Icon name="copy" /> დუბლირება
        </button>
        <button className="btn small danger" onClick={deleteSelected}>
          <Icon name="trash" /> წაშლა
        </button>
      </div>

      {closed && (
        <p className="hint-note">
          ჩაკეტილ კონტურში მონაკვეთის სიგრძის აკრეფა შეუძლებელია - ცვლილებას სხვაგან
          წასასვლელი არ აქვს და კონტური იშლება. გადაათრიე მონაკვეთი ნახაზზე.
        </p>
      )}

      <LengthCheckPanel paths={[path]} />
    </div>
  );
}

/** One leg's length, typed. Committed on blur and Enter, like the others. */
function LegField({
  pathId,
  index,
  cm,
  locked,
}: {
  pathId: string;
  index: number;
  cm: number;
  locked: boolean;
}) {
  const setLegLength = useEditorStore((s) => s.setLegLength);
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? String(Math.round(cm * 10) / 10);

  const commit = (raw: string) => {
    const typed = Number(raw.replace(',', '.'));
    // On the drawing's 5 cm (DRAW_STEP_CM), as everything else is drawn.
    const n = Math.round(typed / DRAW_STEP_CM) * DRAW_STEP_CM;
    if (Number.isFinite(n) && n > 0) {
      setLegLength(pathId, index, n);
      if (Math.abs(n - typed) > 0.01) useEditorStore.getState().setToast(`${typed} სმ დამრგვალდა ${n} სმ-მდე - ნახაზი 5 სმ-იან ბადეზეა.`);
    }
    setDraft(null);
  };

  return (
    <span className="rot-field">
      <input
        type="number"
        min={1}
        step="any"
        value={value}
        disabled={locked}
        data-leg-field={`${pathId}:${index}`}
        title="მონაკვეთის ზუსტი სიგრძე - აკრიფე და Enter. ნახაზზე მონაკვეთზე ორჯერ დაწკაპუნება აქ მოგიყვანს"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onWheel={keepWheelOffNumber}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit((e.target as HTMLInputElement).value);
        }}
      />
      <span className="deg">სმ</span>
    </span>
  );
}

/** One leg's bearing in degrees, typed. Committed on blur and Enter. */
function AngleField({
  pathId,
  index,
  deg,
  locked,
}: {
  pathId: string;
  index: number;
  deg: number;
  locked: boolean;
}) {
  const setLegAngle = useEditorStore((s) => s.setLegAngle);
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? String(deg);

  const commit = (raw: string) => {
    const n = Number(raw.replace(',', '.'));
    if (Number.isFinite(n)) setLegAngle(pathId, index, n);
    setDraft(null);
  };

  return (
    <span className="rot-field">
      <input
        type="number"
        step="any"
        value={value}
        disabled={locked}
        title="მიმართულება - 0° აღმოსავლეთით, საათის ისრის მიმართულებით"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onWheel={keepWheelOffNumber}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit((e.target as HTMLInputElement).value);
        }}
      />
      <span className="deg">°</span>
    </span>
  );
}

/**
 * Several drawn runs at once — the shape of a real layout.
 *
 * A building is a few runs that happen to meet, so this is the selection people
 * actually have when they want the formwork for it. Filling them one at a time
 * meant retyping the same thickness and height for each and adding the
 * summaries up by hand, and until now the inspector showed nothing here at all.
 */
/**
 * A wall drawn with the კედელი pen is a line and its mate a thickness to one
 * side. Which side was the pen's guess; this puts the wall - its body and its
 * second face - on the other side of the line, and the panels with it.
 */
function WallSideRow({ path, only }: { path: SketchPath; only?: string }) {
  const sketch = useEditorStore((s) => s.sketch);
  const flipWallSide = useEditorStore((s) => s.flipWallSide);
  const found = useMemo(() => findWallMate(path, sketch), [path, sketch]);
  if (!found || (only && found.mate.id !== only)) return null;
  return (
    <div className="kv">
      <span className="k">კედელი · {found.thickness} სმ</span>
      <button
        className="btn small"
        onClick={() => flipWallSide(path.id)}
        title="კედლის სისქე და მეორე მხარე ხაზის მეორე მხარეს გადავა - პანელებიც შესაბამისად"
      >
        <Icon name="rotate-cw" /> მეორე მხარეს
      </button>
    </div>
  );
}

function SketchGroupDetails({ paths }: { paths: SketchPath[] }) {
  const openDialog = useEditorStore((s) => s.openDialog);
  const deleteSelected = useEditorStore((s) => s.deleteSelected);
  const duplicateSelected = useEditorStore((s) => s.duplicateSelected);
  const total = paths.reduce((sum, p) => sum + pathLength(p), 0);
  const legs = paths.reduce((sum, p) => sum + segments(p).length, 0);
  const turns = paths.reduce(
    (sum, p) => sum + Math.max(0, segments(p).length - (p.closed ? 0 : 1)),
    0,
  );

  return (
    <div className="details">
      <div className="kv">
        <span className="k">მონიშნულია</span>
        <b>{paths.length} ხაზი</b>
      </div>
      <div className="kv">
        <span className="k">სულ სიგრძე</span>
        <b>{Math.round(total)} სმ</b>
      </div>
      <div className="kv">
        <span className="k">მონაკვეთი</span>
        <span>
          {legs} · {turns} კუთხე
        </span>
      </div>
      {paths.length === 2 && <WallSideRow path={paths[0]} only={paths[1].id} />}

      <div className="row-actions">
        <button
          className="btn small primary"
          onClick={() => openDialog({ kind: 'sketch-fill', pathIds: paths.map((p) => p.id) })}
        >
          <Icon name="wall" /> შევსება ყალიბით
        </button>
        <RecommendButton />
        <button className="btn small" onClick={duplicateSelected} title="Ctrl + D">
          <Icon name="copy" /> დუბლირება
        </button>
        <button className="btn small danger" onClick={deleteSelected}>
          <Icon name="trash" /> წაშლა
        </button>
      </div>

      <p className="hint-note">
        თითოეული ხაზი ცალკე იწყობა - კუთხე მხოლოდ იქ ჩნდება, სადაც ერთი ხაზი
        უხვევს, და არა იქ, სადაც ორი ხაზი ერთმანეთს ხვდება. ცალკე მონაკვეთის
        ზომებისთვის მონიშნე ერთი ხაზი.
      </p>

      <LengthCheckPanel paths={paths} />
    </div>
  );
}

/**
 * Exactly where a piece sits, typed.
 *
 * Rotation and elevation could both be typed and this could not, which left the
 * most ordinary precise instruction there is — move it a centimetre, so the
 * leftover beside it becomes a size the catalog stocks — with no way to say it.
 * Dragging cannot: a snap that is right nearly always is wrong exactly when the
 * point is to sit just off something.
 */
function PositionField({ x, y }: { x: number; y: number }) {
  const setPosition = useEditorStore((s) => s.setPosition);
  const [draft, setDraft] = useState<{ x: string; y: string } | null>(null);
  const shown = draft ?? {
    x: String(Math.round(x * 10) / 10),
    y: String(Math.round(y * 10) / 10),
  };

  const commit = (next: { x: string; y: string }) => {
    const nx = Number(next.x.replace(',', '.'));
    const ny = Number(next.y.replace(',', '.'));
    if (Number.isFinite(nx) && Number.isFinite(ny)) setPosition(nx, ny);
    setDraft(null);
  };

  const field = (axis: 'x' | 'y') => (
    <input
      type="number"
      step="any"
      value={shown[axis]}
      onChange={(e) => setDraft({ ...shown, [axis]: e.target.value })}
      onBlur={(e) => commit({ ...shown, [axis]: e.target.value })}
      onWheel={keepWheelOffNumber}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit({ ...shown, [axis]: (e.target as HTMLInputElement).value });
      }}
    />
  );

  return (
    <span className="leg-fields">
      <span className="rot-field">{field('x')}</span>
      <span className="rot-field">
        {field('y')}
        <span className="deg">სმ</span>
      </span>
    </span>
  );
}

/**
 * The weight of one, in kg - typed right here by anyone who may draw (the
 * user, 2026-11-16: editors too, saved to the database). Every piece of that
 * part takes it; the PDF's სულ წონა is read from it.
 */
function WeightField({ material }: { material: Material }) {
  const canEdit = useCanEditDrawings();
  const setMaterialWeight = useEditorStore((s) => s.setMaterialWeight);
  const [draft, setDraft] = useState<string | null>(null);
  if (!canEdit) return <span>{material.weight > 0 ? `${material.weight} კგ` : 'არ არის მითითებული'}</span>;
  const save = () => {
    if (draft === null) return;
    const n = Number(draft.trim().replace(',', '.'));
    if (draft.trim() && Number.isFinite(n) && n >= 0 && n !== material.weight) setMaterialWeight(material.id, n);
    setDraft(null);
  };
  return (
    <span className="weight-field">
      <input
        type="number"
        min={0}
        step={0.1}
        value={draft ?? (material.weight > 0 ? String(material.weight) : '')}
        placeholder="0"
        onWheel={keepWheelOffNumber}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') setDraft(null);
        }}
        style={{ width: 70, textAlign: 'right' }}
        aria-label="ერთის წონა, კგ"
      />{' '}
      კგ
    </span>
  );
}

/**
 * How many one mark stands for (Piece.qty, the user, 2026-12-05): a დგარი or a
 * ბარაშკა dragged anywhere - even hidden - to be counted 100 times on the list
 * and the PDF. For several marks at once, all take the number typed.
 */
function QtyField({ pieces }: { pieces: Array<{ qty?: number }> }) {
  const setSelectedQty = useEditorStore((s) => s.setSelectedQty);
  const [draft, setDraft] = useState<string | null>(null);
  const values = [...new Set(pieces.map((p) => p.qty ?? 1))];
  const shown = values.length === 1 ? String(values[0]) : '';
  const save = () => {
    if (draft === null) return;
    const n = Number(draft.trim());
    if (draft.trim() && Number.isFinite(n) && n >= 1) setSelectedQty(n);
    setDraft(null);
  };
  return (
    <span className="weight-field">
      <input
        type="number"
        min={1}
        step={1}
        value={draft ?? shown}
        placeholder={values.length > 1 ? 'სხვადასხვა' : '1'}
        onWheel={keepWheelOffNumber}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') setDraft(null);
        }}
        style={{ width: 70, textAlign: 'right' }}
        aria-label="რაოდენობა"
      />{' '}
      ც.
    </span>
  );
}

/**
 * While a შაბლონი is being edited: whether a piece shows when the template is
 * dropped (Piece.hidden). Outside template editing nothing is hidden this way.
 */
function UnseenField({ pieces }: { pieces: Array<{ hidden?: true }> }) {
  const editing = useEditorStore((s) => !!s.templateEdit);
  const setSelectedHidden = useEditorStore((s) => s.setSelectedHidden);
  if (!editing) return null;
  const hidden = pieces.filter((p) => p.hidden).length;
  return (
    <div className="kv">
      <span className="k">შაბლონში</span>
      <span className="pen-face">
        <button
          className={`btn small${hidden === 0 ? ' engaged' : ''}`}
          aria-pressed={hidden === 0}
          onClick={() => setSelectedHidden(false)}
        >
          ჩანს
        </button>
        <button
          className={`btn small${hidden === pieces.length ? ' engaged' : ''}`}
          aria-pressed={hidden === pieces.length}
          onClick={() => setSelectedHidden(true)}
          title="ჩასმისას არ გამოჩნდება, მაგრამ ითვლება"
        >
          უჩინარი
        </button>
      </span>
    </div>
  );
}
