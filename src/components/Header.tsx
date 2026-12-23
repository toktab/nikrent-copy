import { useMemo } from 'react';
import { useEditorStore, useKindsOn } from '../store/useEditorStore';
import { undoWithCheck } from '../lib/undoGuard';
import { buildBom } from '../lib/bom';
import {
  exportCatalogFile,
  parseCatalogFile,
  parseLayoutFile,
} from '../lib/catalogFile';
import { isLegacyBritania, legacyBritaniaToV1, schemaToSketchPaths } from '../lib/detectImport';
import type { LegacyDetectedDoc } from '../lib/detection/types';
import { pickFile, readFileAsText } from '../lib/files';
import { isConfigured } from '../lib/supabase';
// Counted, not written: the warning said 41 long after there were 51.
import { SEED_IDS_IN_ORDER } from '../data/seedCatalog';
import { materialIdsOnServer } from '../lib/repo';
import { combo, overrideLabel } from '../lib/platform';
import { ADMIN_ONLY_TITLE, selectIsAdmin, useAuthStore, useCanManageCatalog } from '../store/useAuthStore';
import { logActivity } from '../lib/activityLog';
import { VIEW_HINT, VIEW_LABEL, VIEW_ORDER } from '../lib/projection';
import { BrandMark } from './BrandMark';
import { ProjectsMenuList } from './ProjectsMenu';
import { STATUS_LABEL, statusOf } from '../lib/inventory';
import { PresenceBar } from './PresenceBar';
import { SyncBadge } from './SyncBadge';
import { ProfileMenu } from './ProfileMenu';
import { Menu, MenuItem, MenuLabel, MenuSep } from './Menu';
import { Tooltip } from './Tooltip';
import { Icon } from './Icon';
import { RemainingButton } from './RemainingButton';
import { BoltsButton } from './BoltsButton';
import { ReplaceButton } from './ReplaceButton';
import { SearchButton } from './SearchButton';
import { ProblemsButton } from './ProblemsButton';
import { SimpleSteps } from './SimpleSteps';
import { UnderlayControls } from './UnderlayControls';

/**
 * Grid steps that match the catalog.
 *
 * The panels are 30 / 45 / 60 / 75 / 90 cm, whose common module is 15. The old
 * list offered 10 and 25: a 25 cm grid lands only one of the five panel widths
 * on a grid line, and 10 lands three. Both spent most of their time pulling
 * panels off the joints they were supposed to butt against.
 */
const SNAP_STEPS = [5, 15, 30];

/**
 * Snapping, as one choice rather than two independent switches.
 *
 * Edge is the default and very nearly always the right answer: formwork is not
 * laid out on a grid, it is parts butting against parts, and an absolute grid
 * stops being true the moment a 24 cm corner or a 5 cm filler enters the run —
 * everything after it sits permanently off-grid. The grid earns its place for
 * one job only, setting the first pieces out on the building's axes.
 */
type SnapMode = 'edge' | 'grid' | 'off';
const SNAP_LABEL: Record<SnapMode, string> = {
  edge: 'კიდეზე',
  grid: 'ბადეზე',
  off: 'გამორთ.',
};

const SNAP_HINT: Record<SnapMode, string> = {
  edge: 'პანელები ეკვრება მეზობლის კიდეს - ფორმვორკისთვის ეს სჭირდება',
  grid: 'ბადეზეც და კიდეზეც - ღერძებზე გასატანად',
  off: 'თავისუფალი განთავსება',
};

export function Header() {
  const snap = useEditorStore((s) => s.snap);
  const snapStep = useEditorStore((s) => s.snapStep);
  const zoom = useEditorStore((s) => s.zoom);
  const showLengths = useEditorStore((s) => s.showLengths);
  const measureHelper = useEditorStore((s) => s.measureStyle.helper);
  const setMeasureStyle = useEditorStore((s) => s.setMeasureStyle);
  const showNames = useEditorStore((s) => s.showNames);
  const forceLabels = useEditorStore((s) => s.forceLabels);
  const edgeSnap = useEditorStore((s) => s.edgeSnap);
  const showOverlaps = useEditorStore((s) => s.showOverlaps);
  const showGaps = useEditorStore((s) => s.showGaps);
  const tool = useEditorStore((s) => s.tool);
  const inspectorOpen = useEditorStore((s) => s.inspectorOpen);
  const inspectorTab = useEditorStore((s) => s.inspectorTab);
  const showSketch = useEditorStore((s) => s.showSketch);
  const viewMode = useEditorStore((s) => s.viewMode);
  const surfaceView = useEditorStore((s) => s.surfaceView);
  const materials = useEditorStore((s) => s.materials);
  const pieces = useEditorStore((s) => s.pieces);
  const sketch = useEditorStore((s) => s.sketch);
  const measures = useEditorStore((s) => s.measures);
  const selectedIds = useEditorStore((s) => s.selectedIds);
  // While drawing, undo and redo walk the points of the line in hand first.
  const canUndo = useEditorStore((s) => s.past.length > 0 || (s.tool === 'pen' && s.penPoints.length > 0));
  const canRedo = useEditorStore((s) => s.future.length > 0 || (s.tool === 'pen' && s.penRedo.length > 0));
  const documents = useEditorStore((s) => s.documents);
  const activeDocId = useEditorStore((s) => s.activeDocId);
  const warehouses = useEditorStore((s) => s.warehouses);
  const storageError = useEditorStore((s) => s.storageError);
  const simple = useEditorStore((s) => s.simpleMode);

  const setSnap = useEditorStore((s) => s.setSnap);
  const setSnapStep = useEditorStore((s) => s.setSnapStep);
  const setShowNames = useEditorStore((s) => s.setShowNames);
  const setForceLabels = useEditorStore((s) => s.setForceLabels);
  const setEdgeSnap = useEditorStore((s) => s.setEdgeSnap);
  const setShowOverlaps = useEditorStore((s) => s.setShowOverlaps);
  const showContacts = useEditorStore((s) => s.showContacts);
  const setShowContacts = useEditorStore((s) => s.setShowContacts);
  const setShowGaps = useEditorStore((s) => s.setShowGaps);
  const setTool = useEditorStore((s) => s.setTool);
  const dotCut = useEditorStore((s) => s.dotCut);
  const setDotCut = useEditorStore((s) => s.setDotCut);
  const penPerimeter = useEditorStore((s) => s.penPerimeter);
  const setPenPerimeter = useEditorStore((s) => s.setPenPerimeter);
  const setShowSketch = useEditorStore((s) => s.setShowSketch);
  const setViewMode = useEditorStore((s) => s.setViewMode);
  const setSurfaceView = useEditorStore((s) => s.setSurfaceView);
  const setSimpleMode = useEditorStore((s) => s.setSimpleMode);
  const rotateSelected = useEditorStore((s) => s.rotateSelected);
  const deleteSelected = useEditorStore((s) => s.deleteSelected);
  const duplicateSelected = useEditorStore((s) => s.duplicateSelected);
  const selectedSketchCount = useEditorStore((s) => s.selectedSketchIds.length);
  const redo = useEditorStore((s) => s.redo);
  const zoomBy = useEditorStore((s) => s.zoomBy);
  const fitToContent = useEditorStore((s) => s.fitToContent);
  const openDialog = useEditorStore((s) => s.openDialog);
  const setToast = useEditorStore((s) => s.setToast);
  const canManage = useCanManageCatalog();
  const isAdmin = useAuthStore(selectIsAdmin);

  // Real quantities of every ჭანჭიკი, not marks - quantities.ts.

  const bomKinds = useKindsOn();

  const shortages = useMemo(
    () => buildBom(materials, pieces, documents, activeDocId, bomKinds).shortageCount,
    [materials, pieces, documents, activeDocId, bomKinds],
  );
  const hasSelection = selectedIds.length > 0;
  // Duplicate also copies drawn lines, so a picked line is enough for it.
  const canDuplicate = hasSelection || selectedSketchCount > 0;
  const activeDoc = documents.find((d) => d.id === activeDocId);

  // Two booleans, one choice. Grid keeps edge snapping on underneath it —
  // within 8 screen pixels of a neighbour you always want the joint, whatever
  // the grid says, and there is no reading of "grid, and also let panels miss
  // each other by 3 cm" that anyone wants.
  const snapMode: SnapMode = snap ? 'grid' : edgeSnap ? 'edge' : 'off';
  const setSnapMode = (mode: SnapMode) => {
    setSnap(mode === 'grid');
    setEdgeSnap(mode !== 'off');
  };

  // ── file actions ──────────────────────────────────────────────────────────
  const importCatalog = async () => {
    const file = await pickFile('application/json,.json');
    if (!file) return;
    try {
      const {
        materials: incoming,
        warehouses: incomingWarehouses,
        skipped,
      } = parseCatalogFile(await readFileAsText(file));
      openDialog({
        kind: 'confirm',
        title: 'კატალოგის იმპორტი',
        message: `ფაილში ${incoming.length} მასალაა${skipped ? ` (${skipped} სტრიქონი გამოტოვდა)` : ''}. ეს ჩაანაცვლებს მიმდინარე კატალოგს და მარაგებს. გავაგრძელო?`,
        confirmLabel: 'ჩანაცვლება',
        onConfirm: () => {
          const dropped = useEditorStore.getState().replaceCatalog(incoming, incomingWarehouses);
          setToast(
            dropped > 0
              ? `კატალოგი ჩაიტვირთა. ${dropped} ელემენტი წაიშალა (მასალა აღარ არსებობს).`
              : 'კატალოგი ჩაიტვირთა.',
          );
        },
      });
    } catch (e) {
      setToast(`კატალოგის წაკითხვა ვერ მოხერხდა: ${(e as Error).message}`);
    }
  };

  const importLayout = async () => {
    const file = await pickFile('application/json,.json');
    if (!file) return;
    try {
      const text = await readFileAsText(file);
      const data = JSON.parse(text);

      // Check if this is a detection JSON (LegacyDetectedDoc) first.
      if (isLegacyBritania(data)) {
        const doc = data as LegacyDetectedDoc;
        const schema = legacyBritaniaToV1(doc, doc.source?.pdf || file.name);
        const sketchPaths = schemaToSketchPaths(schema);
        if (!sketchPaths.length) {
          setToast('დეტექციის ფაილში ელემენტები არ მოიძებნა.');
          return;
        }
        const apply = () => {
          useEditorStore.getState().appendSketch(sketchPaths);
          useEditorStore.getState().fitToContent();
          setToast(`დეტექციიდან ${sketchPaths.length} მონახაზი ჩაიტვირთა.`);
        };
        if (pieces.length || useEditorStore.getState().sketch.length) {
          openDialog({
            kind: 'confirm',
            title: 'დეტექციის იმპორტი',
            message: `მიმდინარე მონახაზს დაემატება ${sketchPaths.length} ელემენტი დეტექციიდან. გავაგრძელო?`,
            confirmLabel: 'დამატება',
            onConfirm: apply,
          });
        } else {
          apply();
        }
        return;
      }

      // Otherwise, a drawing file. It opens as a drawing of its own, so there
      // is nothing on screen to overwrite and nothing to confirm.
      const parsed = parseLayoutFile(text);

      // With a server, a material this screen lacks may already be there -
      // created by someone else since this tab loaded. Adding the file's older
      // copy would overwrite theirs, so the import waits for a reload instead.
      if (isConfigured) {
        const local = new Set(materials.map((m) => m.id));
        const missing = [...new Set(parsed.pieces.map((p) => p.materialId))].filter(
          (id) => !local.has(id),
        );
        const onServer = await materialIdsOnServer(missing);
        if (onServer.size) {
          setToast(
            `ფაილის ${onServer.size} მასალა სერვერზე უკვე არსებობს, ეს ეკრანი ძველია - გადატვირთე გვერდი და ისევ შემოიტანე.`,
          );
          return;
        }
      }

      const result = useEditorStore.getState().importDrawing(parsed, {
        // Without a server there is no one else's catalog to protect.
        addMissingMaterials: canManage || !isConfigured,
      });

      if (!result.created) {
        setToast(
          'ნახაზი ვერ ჩაიტვირთა - ფაილის მასალები ამ კატალოგში არ არის. ჯერ კატალოგი დააიმპორტე.',
        );
        return;
      }
      useEditorStore.getState().fitToContent();

      const name = parsed.meta.name || file.name;
      const report = [
        `„${name}“ ჩაიტვირთა ახალ ნახაზად: ${result.added} ელემენტი, ${parsed.sketch.length} ხაზი, ${parsed.measures.length} ზომა.`,
      ];
      if (result.addedMaterials) {
        report.push(`კატალოგს დაემატა ${result.addedMaterials} მასალა.`);
      }
      if (result.droppedPieces) {
        report.push(
          `${result.droppedPieces} ელემენტი გამოტოვდა - მასალა კატალოგში არ არის, ადმინისტრატორმა დაამატოს.`,
        );
      }
      if (result.mismatched) {
        report.push(`${result.mismatched} მასალის ზომა ამ კატალოგში განსხვავდება - დარჩა ადგილობრივი.`);
      }
      setToast(report.join(' '));
    } catch (e) {
      setToast(`ნახაზის წაკითხვა ვერ მოხერხდა: ${(e as Error).message}`);
    }
  };

  const clearAll = () => {
    if (!pieces.length) return;
    openDialog({
      kind: 'confirm',
      title: 'ზედაპირის გასუფთავება',
      message: `ყველა ელემენტი (${pieces.length}) წაიშალოს ზედაპირიდან? კატალოგი და მარაგები რჩება.`,
      confirmLabel: 'გასუფთავება',
      danger: true,
      onConfirm: () => useEditorStore.getState().clearPieces(),
    });
  };

  const resetCatalog = () => {
    openDialog({
      kind: 'confirm',
      title: 'კატალოგის აღდგენა',
      message:
        `კატალოგი დაუბრუნდება ${SEED_IDS_IN_ORDER.length} ჩაშენებულ Du მასალას. ყველა დამატებული კომპონენტი და შეყვანილი მარაგი წაიშლება. გავაგრძელო?`,
      confirmLabel: 'აღდგენა',
      danger: true,
      onConfirm: () => {
        useEditorStore.getState().resetCatalog();
        setToast('კატალოგი აღდგა.');
      },
    });
  };

  /** Admin-only controls say what they would do and why they can't. */
  const gate = (label: string) => (canManage ? undefined : label);

  return (
    <header className="header">
      {/* ── row 1: what you are looking at, and who else is ─────────────── */}
      <div className="row row-top">
        <div className="row-left">
          <BrandMark size={22} />
          <span className="sep" />

          <Menu
            trigger={(open) => (
              <button
                className={`doc-pick${open ? ' open' : ''}`}
                title={`მიმდინარე ნახაზი - ${STATUS_LABEL[statusOf(activeDoc)]}`}
              >
                <span className={`status-dot ${statusOf(activeDoc)}`} />
                <span className="doc-pick-name">{activeDoc?.name ?? 'ნახაზი'}</span>
                <span className="doc-pick-count">{activeDoc?.pieces.length ?? 0}</span>
                <Icon name="chevron-down" size={14} />
              </button>
            )}
          >
            {(close) => (
              <>
                <ProjectsMenuList close={close} />
                <MenuSep />
                <MenuItem
                  icon="folder"
                  onClick={() => {
                    openDialog({ kind: 'documents' });
                    close();
                  }}
                >
                  ნახაზების მართვა…
                </MenuItem>
              </>
            )}
          </Menu>
          {/* The drawing's own details - client, the products it uses - right
              beside its name (the user, 2026-11-01). */}
          <Tooltip
            label="ნახაზის ინფორმაცია"
            reason={activeDoc?.info?.clientName ? `კლიენტი: ${activeDoc.info.clientName}` : 'კლიენტი, პროდუქცია'}
          >
            <button
              className="btn icon"
              onClick={() => openDialog({ kind: 'drawing-info' })}
              aria-label="ნახაზის ინფორმაცია"
            >
              <Icon name="sheet" size={16} />
            </button>
          </Tooltip>
          {/* How every area and amount is counted, line by line (2026-12-05). */}
          <Tooltip label="დათვლა" reason="ფართობი და რაოდენობები - როგორ ითვლება">
            <button className="btn icon" onClick={() => openDialog({ kind: 'calc' })} aria-label="დათვლა">
              <Icon name="array" />
            </button>
          </Tooltip>
        </div>

        <ProblemsButton />
        <RemainingButton />
        <BoltsButton />
        <SearchButton />
        <ReplaceButton />

        {/* The architect's own sheet, faint under the drawing. Up here with
            the views rather than among the tools: it sets what you are
            looking at, like the view buttons beside it, instead of doing
            something to the drawing. */}
        <UnderlayControls />

        {/* Simple mode works in plan only, so the views go with it. */}
        {!simple && (
          <div className="seg" role="group" aria-label="ხედი">
            {VIEW_ORDER.map((v) => (
              <button
                key={v}
                className={viewMode === '2d' && surfaceView === v ? 'on' : undefined}
                aria-pressed={viewMode === '2d' && surfaceView === v}
                onClick={() => {
                  setViewMode('2d');
                  setSurfaceView(v);
                }}
                title={VIEW_HINT[v]}
              >
                {VIEW_LABEL[v]}
              </button>
            ))}
            <button
              className={viewMode === '3d' ? 'on' : undefined}
              aria-pressed={viewMode === '3d'}
              onClick={() => setViewMode('3d')}
              title="სივრცითი ხედი - რედაქტირებადი"
            >
              3D
            </button>
          </div>
        )}

        <div className="row-right">
          {/* The one switch that is always on screen: it takes away everything
              the drawing itself does not need, and brings it back. */}
          <button
            className={`btn small${simple ? ' engaged' : ''}`}
            onClick={() => setSimpleMode(!simple)}
            aria-pressed={simple}
            title={
              simple
                ? 'მარტივი რეჟიმი ჩართულია - დააჭირე ყველა ინსტრუმენტის დასაბრუნებლად'
                : 'მარტივი რეჟიმი - მხოლოდ ხაზვა, გაზომვა, ელემენტები და რეკომენდაცია'
            }
          >
            <Icon name="eye" size={14} /> <span className="simple-label">მარტივი</span>
          </button>

          {/* Everything that is used once a session rather than once a minute.
              These eleven actions used to be a permanent second toolbar. */}
          {!simple && (
            <Menu
              align="right"
              trigger={(open) => (
                <button
                  className={`btn icon ghost${open ? ' active' : ''}`}
                  aria-label="ნახაზისა და კატალოგის მოქმედებები"
                >
                  <Icon name="more" size={17} />
                </button>
              )}
            >
              {(close) => (
                <>
                  <MenuLabel>ნახაზი</MenuLabel>
                  <MenuItem
                    icon="sheet"
                    onClick={() => {
                      openDialog({ kind: 'title-block' });
                      close();
                    }}
                  >
                    შტამპი…
                  </MenuItem>
                  {/* A plan traced off a PDF has the right shape at a guessed
                      size; this sets the whole thing from one known figure. */}
                  <MenuItem
                    icon="array"
                    disabled={!sketch.length && !measures.length}
                    onClick={() => {
                      openDialog({ kind: 'drawing-size' });
                      close();
                    }}
                  >
                    ნახაზის ზომა…
                  </MenuItem>
                  {/* One window for both, with a switch for every part of the
                      drawing; these two only decide which tab it opens on. A
                      drawing of lines alone is still worth printing or taking along. */}
                  <MenuItem
                    icon="print"
                    disabled={!pieces.length && !sketch.length && !measures.length}
                    onClick={() => {
                      openDialog({ kind: 'export', tab: 'pdf' });
                      close();
                    }}
                  >
                    ექსპორტი - PDF…
                  </MenuItem>
                  <MenuItem
                    icon="download"
                    disabled={!pieces.length && !sketch.length && !measures.length}
                    onClick={() => {
                      openDialog({ kind: 'export', tab: 'json' });
                      close();
                    }}
                  >
                    ექსპორტი - JSON…
                  </MenuItem>
                  {/* His own workbook - კონსტრუქცია, ჯამი, ნაშთი, აწყობა, პრინტ -
                      with the counts already in, so the office keeps its file. */}
                  <MenuItem
                    icon="sheet"
                    disabled={!pieces.length && !sketch.length}
                    onClick={() => {
                      close();
                      void import('../lib/excelExport')
                        .then(({ exportArchitectWorkbook }) =>
                          exportArchitectWorkbook({
                            materials,
                            pieces,
                            sketch,
                            drawingName: activeDoc?.name ?? '',
                          }),
                        )
                        .then(() =>
                          logActivity({
                            action: 'export_excel',
                            label: 'Excel ექსპორტი - არქიტექტორის ფორმატი',
                            lines: [`${pieces.length} ელემენტი, ${sketch.length} ხაზი`],
                          }),
                        )
                        .catch((e) => setToast(`Excel ვერ შეიქმნა: ${(e as Error).message}`));
                    }}
                  >
                    Excel - არქიტექტორის ფორმატი
                  </MenuItem>
                  <MenuItem
                    icon="upload"
                    onClick={() => {
                      void importLayout();
                      close();
                    }}
                  >
                    ნახაზის იმპორტი
                  </MenuItem>
                  {/* Its own tab on purpose: there the whole screen is the
                      architect's PDF. What is traced there arrives here by
                      itself, with this window left open. */}
                  <MenuItem
                    icon="pen"
                    onClick={() => {
                      window.open('/trace', '_blank', 'noopener');
                      close();
                    }}
                  >
                    ხაზვა PDF-დან…
                  </MenuItem>
                  <MenuItem
                    icon="trash"
                    danger
                    disabled={!pieces.length}
                    onClick={() => {
                      clearAll();
                      close();
                    }}
                  >
                    ზედაპირის გასუფთავება
                  </MenuItem>

                  <MenuSep />
                  <MenuLabel>კატალოგი</MenuLabel>
                  <MenuItem
                    icon="download"
                    onClick={() => {
                      exportCatalogFile(materials, warehouses);
                      close();
                    }}
                  >
                    კატალოგის ექსპორტი
                  </MenuItem>
                  <MenuItem
                    icon="upload"
                    disabled={!canManage}
                    title={gate(ADMIN_ONLY_TITLE)}
                    onClick={() => {
                      void importCatalog();
                      close();
                    }}
                  >
                    კატალოგის იმპორტი
                  </MenuItem>
                  <MenuItem
                    icon="reset"
                    danger
                    disabled={!canManage}
                    title={gate(ADMIN_ONLY_TITLE)}
                    onClick={() => {
                      resetCatalog();
                      close();
                    }}
                  >
                    ჩაშენებული კატალოგის აღდგენა
                  </MenuItem>

                  <MenuSep />
                  <MenuLabel>მონაცემთა ბაზა</MenuLabel>
                  <MenuItem
                    icon="download"
                    onClick={() => {
                      openDialog({ kind: 'backup' });
                      close();
                    }}
                  >
                    სარეზერვო ასლი (ექსპორტი / იმპორტი)…
                  </MenuItem>
                  {/* Every action by every person, in its own tab (the user,
                      2026-12-08). Admin only: the log holds everyone's
                      addresses. Without `noopener` on purpose - a session kept
                      only for this browser window (no "remember me") lives in
                      sessionStorage, which a tab opened this way inherits. */}
                  {isConfigured && (
                    <MenuItem
                      icon="sheet"
                      disabled={!isAdmin}
                      title={isAdmin ? 'ყველა მომხმარებლის ყველა მოქმედება, დროით და IP-ით' : 'ლოგებს მხოლოდ ადმინისტრატორი ხედავს'}
                      onClick={() => {
                        window.open('/logs', '_blank');
                        close();
                      }}
                    >
                      ლოგები
                    </MenuItem>
                  )}
                </>
              )}
            </Menu>
          )}

          <SyncBadge />
          <PresenceBar />
          {/* The divider belongs to the account menu, not to the row: without a
              server there is no account, and a rule floating on its own at the
              right edge reads as a rendering fault. */}
          <ProfileMenu />
        </div>
      </div>

      {/* ── row 2: what you do to it ────────────────────────────────────── */}
      <div className="row row-tools">
        <Tooltip label="დაბრუნება" reason={combo(['mod', 'Z'])}>
          <button className="btn icon ghost" onClick={undoWithCheck} disabled={!canUndo} aria-label="დაბრუნება">
            <Icon name="undo" size={17} />
          </button>
        </Tooltip>
        <Tooltip label="გამეორება" reason={combo(['mod', 'shift', 'Z'])}>
          <button className="btn icon ghost" onClick={redo} disabled={!canRedo} aria-label="გამეორება">
            <Icon name="redo" size={17} />
          </button>
        </Tooltip>

        {/* Snapping and what the drawing shows: settings, not acts. Simple mode
            keeps whatever they were last set to. */}
        {!simple && (
          <>
            <span className="sep" />

            <Menu
              trigger={(open) => (
                <button className={`btn${open ? ' active' : ''}`} title={SNAP_HINT[snapMode]}>
                  <Icon name="grid" /> მიბმა: <b>{SNAP_LABEL[snapMode]}</b>
                  {snapMode === 'grid' && <span className="snap-step">{snapStep} სმ</span>}
                  <Icon name="chevron-down" size={12} />
                </button>
              )}
            >
              {(close) => (
                <>
                  <MenuLabel>მიბმა</MenuLabel>
                  {(['edge', 'grid', 'off'] as SnapMode[]).map((mode) => (
                    <MenuItem
                      key={mode}
                      on={mode === snapMode}
                      title={SNAP_HINT[mode]}
                      onClick={() => {
                        setSnapMode(mode);
                        if (mode !== 'grid') close();
                      }}
                    >
                      {SNAP_LABEL[mode]}
                    </MenuItem>
                  ))}
                  {/* Only when there is a grid to have a step. */}
                  {snapMode === 'grid' && (
                    <>
                      <MenuSep />
                      <MenuLabel>ბადის ბიჯი</MenuLabel>
                      {SNAP_STEPS.map((s) => (
                        <MenuItem
                          key={s}
                          on={s === snapStep}
                          onClick={() => {
                            setSnapStep(s);
                            close();
                          }}
                        >
                          {s} სმ
                          {/* The one step every panel width divides into. */}
                          {s === 15 && <span className="menu-note">პანელის მოდული</span>}
                        </MenuItem>
                      ))}
                    </>
                  )}
                </>
              )}
            </Menu>

            <Menu
              trigger={(open) => (
                <button className={`btn icon${open ? ' active' : ''}`} aria-label="ხედის პარამეტრები">
                  <Icon name="sliders" size={16} />
                </button>
              )}
            >
              <>
                <MenuItem
                  icon="eye"
                  onClick={() => openDialog({ kind: 'display-settings' })}
                  title="რა ზომა როდის ჩანდეს ეკრანზე"
                >
                  ზომების ჩვენება…
                </MenuItem>
                <MenuSep />
                <MenuLabel>წარწერები</MenuLabel>
                <MenuItem on={showNames} onClick={() => setShowNames(!showNames)}>
                  სახელები
                </MenuItem>
                <MenuItem
                  on={forceLabels}
                  onClick={() => setForceLabels(!forceLabels)}
                  title="წარწერები არ დაიმალოს ძალიან პატარა/დაშორებულ ხედზეც"
                >
                  ყოველთვის
                </MenuItem>
                <MenuSep />
                <MenuItem
                  on={showSketch}
                  onClick={() => setShowSketch(!showSketch)}
                  title="დახაზული გეგმის ჩვენება - გამორთვისას არც ჩანს, არც ებმება"
                >
                  მონახაზი
                </MenuItem>

                <MenuSep />
                <MenuLabel>შემოწმება</MenuLabel>
                {/* Edge snapping used to live here as a third toggle. It is the
                    snap control now — it was never a display option. */}
                <MenuItem
                  on={showOverlaps}
                  onClick={() => setShowOverlaps(!showOverlaps)}
                  title="გადაფარებული ელემენტების მონიშვნა"
                >
                  გადაფარება
                </MenuItem>
                <MenuItem
                  on={showContacts}
                  onClick={() => setShowContacts(!showContacts)}
                  title="მწვანე ხაზი - ელემენტები ერთმანეთს ეხება; წითელი - ცოტა აკლია (1-4 სმ ღრიჭო). ხაზვის ბოლოებზეც."
                >
                  შეხება
                </MenuItem>
                <MenuItem
                  on={showGaps}
                  onClick={() => setShowGaps(!showGaps)}
                  title="ყველა ღია ნაპრალი ნახაზზე - შეკვეთამდე შესამოწმებლად"
                >
                  ყველა ნაპრალი
                </MenuItem>
              </>
            </Menu>

            {/* Which lengths show, on screen and on paper - its own menu, because it
                is a table of choices rather than a switch. */}
            <Tooltip
              label="ზომების ჩვენება"
              reason={`რა ზომა როდის ჩანდეს ეკრანზე · D - ${showLengths ? 'ყველა ზომის დამალვა' : 'ზომების ჩვენება'}`}
            >
              <button
                className={`btn icon${showLengths ? '' : ' engaged'}`}
                onClick={() => openDialog({ kind: 'display-settings' })}
                aria-label="ზომების ჩვენება"
              >
                <Icon name="eye" size={16} />
              </button>
            </Tooltip>
          </>
        )}

        {/* The editor's own defaults - move step, panel thickness, what the
            plan shows. In simple mode too: hiding things is for everyone. */}
        <Tooltip label="პარამეტრები" reason="გადაადგილების ბიჯი, ელემენტის სისქე, ხილვადობა">
          <button
            className="btn icon"
            onClick={() => openDialog({ kind: 'settings' })}
            aria-label="პარამეტრები"
          >
            <Icon name="gear" size={16} />
          </button>
        </Tooltip>

        <span className="sep" />

        {/* Draw the layout first, fill it with formwork after. Grouped with the
            wizards because it is the same kind of thing: a way of getting a
            whole wall onto the drawing rather than a panel at a time. */}
        <Tooltip
          label="ხაზვა - გეგმის მონახაზი"
          reason={
            surfaceView === 'plan'
              ? `G - ხაზვა, Shift + G - შიდა პერიმეტრი, V - არჩევა · სწორი კუთხეები; ${overrideLabel()} - თავისუფალი კუთხე. Enter - დასრულება`
              : 'მხოლოდ გეგმაზე - მონახაზი გეგმის ხაზებია'
          }
        >
          <button
            className={`btn${tool === 'pen' ? ' engaged' : ''}`}
            onClick={() => setTool(tool === 'pen' ? 'select' : 'pen')}
            disabled={viewMode === '3d' || surfaceView !== 'plan'}
            aria-pressed={tool === 'pen'}
          >
            <Icon name="pen" /> <span className="btn-label">ხაზვა</span>
          </button>
        </Tooltip>

        {/* Which face of the pour is being drawn. Only while the pen is out,
            because with the pen away it is a setting for nothing — and while
            the pen IS out it is the one thing about the next line that the
            coordinates will not record. */}
        {tool === 'pen' && (
          <span className="pen-face" role="group" aria-label="პერიმეტრი">
            {(
              [
                ['outer', 'გარე', 'ბეტონი ხაზის შიგნითაა - პანელები გარეთ დგება'],
                ['inner', 'შიდა', 'ბეტონი ხაზის გარეთაა - პანელები შიგნით დგება'],
                // A free line, one line only: which face it is gets picked
                // once it is drawn, in the line's details (the user,
                // 2026-10-31). It used to draw the wall's second face as
                // well, which looked like the pen doubling the line.
                ['free', 'კედელი', 'თავისუფალი ხაზი - გარე თუ შიდა, მერე აირჩევ ხაზზე დაწკაპუნებით'],
              ] as const
            ).map(([face, label, why]) => (
              <button
                key={face}
                className={`btn small${penPerimeter === face ? ' engaged' : ''}`}
                onClick={() => setPenPerimeter(face)}
                aria-pressed={penPerimeter === face}
                title={why}
              >
                {label}
              </button>
            ))}
          </span>
        )}

        {/* კუთხეები - after ხაზვა, the corners filled one at a time (the user,
            2026-12-12): opens its tab; a click on a corner of a line picks it. */}
        <Tooltip
          label="კუთხეები - კუთხის შევსება"
          reason="დააწკაპუნე ხაზის კუთხეზე - მარჯვენა პანელში შემოგთავაზებს მის შევსებას (გარე ან შიდა)"
        >
          <button
            className={`btn${inspectorOpen && inspectorTab === 'corners' ? ' engaged' : ''}`}
            onClick={() => {
              const s = useEditorStore.getState();
              if (s.inspectorOpen && s.inspectorTab === 'corners') {
                s.setInspectorTab('recommend');
                return;
              }
              if (s.tool !== 'select') s.setTool('select');
              s.setInspectorOpen(true);
              s.setInspectorTab('corners');
            }}
            disabled={viewMode === '3d' || surfaceView !== 'plan'}
            aria-pressed={inspectorOpen && inspectorTab === 'corners'}
          >
            <Icon name="fit" /> <span className="btn-label early">კუთხეები</span>
          </button>
        </Tooltip>

        {/* Measuring sits beside drawing because it is the same kind of act:
            setting a line out against what is already there. */}
        <Tooltip
          label="გაზომვა - ზომის ხაზი"
          reason={
            surfaceView === 'plan'
              ? 'M - გაზომვა · მიიტანე კედელთან ან პანელთან, დააჭირე, მერე მეორე წერტილზე · Shift - 15° კუთხეები · Esc - გაუქმება'
              : 'მხოლოდ გეგმაზე'
          }
        >
          <button
            className={`btn${tool === 'measure' ? ' engaged' : ''}`}
            onClick={() => setTool(tool === 'measure' ? 'select' : 'measure')}
            disabled={viewMode === '3d' || surfaceView !== 'plan'}
            aria-pressed={tool === 'measure'}
          >
            <Icon name="ruler" /> <span className="btn-label early">გაზომვა</span>
          </button>
        </Tooltip>
        {tool === 'measure' && (
          <span className="pen-face" role="group" aria-label="გაზომვის დამხმარე">
            {/* The helper can be wrong about one particular line; this is the
                way to place that one by hand. */}
            <button
              className={`btn small${measureHelper ? ' engaged' : ''}`}
              onClick={() => setMeasureStyle({ helper: !measureHelper })}
              aria-pressed={measureHelper}
              title={
                measureHelper
                  ? 'დამხმარე ჩართულია: კედლის/პანელის აღმოჩენა, შეთავაზება, მაგნიტი. H - გამორთვა · Alt - დროებით'
                  : 'დამხმარე გამორთულია: თავისუფალი ხაზი. H - ჩართვა'
              }
            >
              <Icon name="magnet" size={14} /> {measureHelper ? 'დამხმარე' : 'თავისუფალი'}
            </button>
            {!simple && (
              <button
                className="btn icon small"
                onClick={() => openDialog({ kind: 'display-settings' })}
                title="ზომების ჩვენება და ზომის ხაზის პარამეტრები"
                aria-label="ზომების ჩვენება და ზომის ხაზის პარამეტრები"
              >
                <Icon name="sliders" size={14} />
              </button>
            )}
          </span>
        )}

        {/* ყველას შევსება was here, taken off the row at the user's request
            (2026-12-21): lines are filled from რეკომენდაცია, corners from
            კუთხეები. Simple mode's შევსება step still runs it. */}

        {/* Templates are a shortcut to a saved column or wall; simple mode draws
            the line and fills it instead. The კოლონა and კედელი wizard buttons
            were taken off this row at the user's request (2026-12-08). */}
        {!simple && (
          <>
            <button
              className="btn"
              onClick={() => openDialog({ kind: 'templates' })}
              title="შენახული შაბლონები - მონიშნულის შენახვა და ჩასმა"
            >
              <Icon name="copy" /> <span className="btn-label early">შაბლონები</span>
            </button>
          </>
        )}

        {/* წერტილები (the user, 2026-12-21): dots put on drawn lines by hand,
            the same dots a line gets at its corners, and the stretch between
            two of them cut out - then the pen draws on from there. */}
        <Tooltip
          label="წერტილები - წერტილის დასმა ხაზზე"
          reason={
            surfaceView === 'plan'
              ? 'დააწკაპუნე ხაზზე - დაისმება წერტილი, ორივე მხარის სიგრძე ჩანს · ამოჭრა - ორ წერტილს შორის ნაწილის წაშლა · Esc - გამოსვლა'
              : 'მხოლოდ გეგმაზე'
          }
        >
          <button
            className={`btn${tool === 'dots' ? ' engaged' : ''}`}
            onClick={() => setTool(tool === 'dots' ? 'select' : 'dots')}
            disabled={viewMode === '3d' || surfaceView !== 'plan'}
            aria-pressed={tool === 'dots'}
          >
            <Icon name="circle" /> <span className="btn-label">წერტილები</span>
          </button>
        </Tooltip>
        {tool === 'dots' && (
          <span className="pen-face" role="group" aria-label="წერტილები">
            <button
              className={`btn small${!dotCut ? ' engaged' : ''}`}
              onClick={() => setDotCut(false)}
              aria-pressed={!dotCut}
              title="დააწკაპუნე ხაზზე - დაისმება წერტილი"
            >
              <Icon name="plus" size={14} /> დასმა
            </button>
            <button
              className={`btn small${dotCut ? ' engaged' : ''}`}
              onClick={() => setDotCut(true)}
              aria-pressed={dotCut}
              title="დააწკაპუნე ხაზზე - ორ წერტილს შორის ნაწილი წაიშლება"
            >
              <Icon name="scissors" size={14} /> ამოჭრა
            </button>
          </span>
        )}

        <span className="sep" />

        {/* Act on the selection. Disabled with nothing selected, and each one
            says so rather than just going grey. */}
        <Tooltip
          label="მოტრიალება 90°"
          reason={hasSelection ? 'R · ზუსტი კუთხე „დეტალებში“' : 'ჯერ მონიშნე ელემენტი'}
        >
          <button
            className="btn icon ghost"
            onClick={() => rotateSelected(90)}
            disabled={!hasSelection}
            aria-label="მოტრიალება 90°"
          >
            <Icon name="rotate-cw" size={17} />
          </button>
        </Tooltip>
        {!simple && (
          <>
            <Tooltip
              label="დუბლირება"
              reason={canDuplicate ? combo(['mod', 'D']) : 'ჯერ მონიშნე ელემენტი ან ხაზი'}
            >
              <button
                className="btn icon ghost"
                onClick={duplicateSelected}
                disabled={!canDuplicate}
                aria-label="დუბლირება"
              >
                <Icon name="copy" size={17} />
              </button>
            </Tooltip>
            <Tooltip
              label="მასივი"
              reason={hasSelection ? 'ასლების გამრავლება ბადეზე' : 'ჯერ მონიშნე ელემენტი'}
            >
              <button
                className="btn icon ghost"
                onClick={() => openDialog({ kind: 'array' })}
                disabled={!hasSelection}
                aria-label="მასივი"
              >
                <Icon name="array" size={17} />
              </button>
            </Tooltip>
          </>
        )}
        <Tooltip
          label="წაშლა"
          reason={hasSelection ? combo(['del']) : 'ჯერ მონიშნე ელემენტი'}
        >
          <button
            className="btn icon ghost danger"
            onClick={deleteSelected}
            disabled={!hasSelection}
            aria-label="წაშლა"
          >
            <Icon name="trash" size={17} />
          </button>
        </Tooltip>

        <span className="flex-spacer" />

        <div className="zoom-group">
          <button
            className="btn icon small"
            onClick={() => zoomBy(1 / 1.2)}
            aria-label="დაშორება"
            title="დაშორება"
          >
            <Icon name="minus" size={15} />
          </button>
          <span className="zoomlabel">{Math.round(zoom * 100)}%</span>
          <button
            className="btn icon small"
            onClick={() => zoomBy(1.2)}
            aria-label="მიახლოება"
            title="მიახლოება"
          >
            <Icon name="plus" size={15} />
          </button>
          <button
            className="btn icon ghost"
            onClick={fitToContent}
            aria-label="ნახაზის ჩატევა ეკრანზე"
            title="ჩატევა"
          >
            <Icon name="fit" size={16} />
          </button>
        </div>
      </div>

      {/* Simple mode's four steps - draw, fill, check, send - with the current one lit. */}
      {simple && <SimpleSteps />}

      {storageError && (
        <div className="storage-banner">
          <Icon name="warning" /> {storageError}
        </div>
      )}
      {shortages > 0 && <ShortageBar count={shortages} simple={simple} />}
    </header>
  );
}

/**
 * Inventory cannot cover the drawing. This is the one number the yard cares
 * about, so it gets a line of its own under the toolbar rather than a badge
 * competing for space inside it.
 */
function ShortageBar({ count, simple }: { count: number; simple: boolean }) {
  const setInspectorOpen = useEditorStore((s) => s.setInspectorOpen);
  const setInspectorTab = useEditorStore((s) => s.setInspectorTab);
  const openDialog = useEditorStore((s) => s.openDialog);
  return (
    <div className="shortage-bar">
      <span className="badge shortage">დეფიციტი</span>
      <span>
        <b>{count}</b> კომპონენტს მარაგი არ ჰყოფნის ამ ნახაზისთვის.
      </span>
      {/* Simple mode has no bill-of-materials tab; the ნაშთი window says the
          same thing, row by row. */}
      <button
        className="btn small"
        onClick={() => {
          if (simple) {
            openDialog({ kind: 'remaining' });
            return;
          }
          setInspectorOpen(true);
          setInspectorTab('bom');
        }}
      >
        {simple ? 'ნაშთში ნახვა' : 'უწყისში ნახვა'}
      </button>
    </div>
  );
}
