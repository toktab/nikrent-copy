import { useMemo } from 'react';
import { useEditorStore, useKindsOn } from '../store/useEditorStore';
import { buildBom } from '../lib/bom';
import { DetailsPanel } from './DetailsPanel';
import { BomPanel } from './BomPanel';
import { InventoryPanel } from './InventoryPanel';
import { RecommendPanel } from './RecommendPanel';
import { CornersPanel } from './CornersPanel';
import { BoltInfoPanel } from './BoltInfoPanel';
import { Icon } from './Icon';

/** Right-hand inspector with the working views. ნაშთი has its own window - see RemainingDialog. */
export function SidePanel() {
  const tab = useEditorStore((s) => s.inspectorTab);
  const setTab = useEditorStore((s) => s.setInspectorTab);
  const simple = useEditorStore((s) => s.simpleMode);
  const materials = useEditorStore((s) => s.materials);
  const pieces = useEditorStore((s) => s.pieces);
  const selected = useEditorStore((s) => s.selectedIds.length + s.selectedSketchIds.length);
  const documents = useEditorStore((s) => s.documents);
  const activeDocId = useEditorStore((s) => s.activeDocId);
  // Real quantities of every ჭანჭიკი, not marks - quantities.ts.
  const bomKinds = useKindsOn();
  const shortages = useMemo(
    () => buildBom(materials, pieces, documents, activeDocId, bomKinds).shortageCount,
    [materials, pieces, documents, activeDocId, bomKinds],
  );

  const setInspectorOpen = useEditorStore((s) => s.setInspectorOpen);

  // Simple mode keeps the one view the drawing is worked in; the bill of
  // materials and the stock stay a click away in full mode.
  const shown = simple ? (tab === 'corners' ? 'corners' : 'recommend') : tab;

  return (
    <aside className="inspector">
      <div className="panel-head">
        <button
          className="btn icon ghost small"
          title="დაკეცვა"
          aria-label="პანელის დაკეცვა"
          onClick={() => setInspectorOpen(false)}
        >
          <Icon name="chevron-right" />
        </button>
      </div>
      <div className="tabs" role="tablist">
        <button
          className={shown === 'recommend' ? 'tab active' : 'tab'}
          role="tab"
          aria-selected={shown === 'recommend'}
          onClick={() => setTab('recommend')}
        >
          რეკომენდაცია
          {selected > 0 && <span className="tab-badge sel">{selected}</span>}
        </button>
        <button
          className={shown === 'corners' ? 'tab active' : 'tab'}
          role="tab"
          aria-selected={shown === 'corners'}
          onClick={() => setTab('corners')}
          title="კუთხეების შევსება - თითო კუთხე, თავისი შემოთავაზებებით"
        >
          კუთხეები
        </button>
        {!simple && (
          <>
            <button
              className={shown === 'bom' ? 'tab active' : 'tab'}
              role="tab"
              aria-selected={shown === 'bom'}
              onClick={() => setTab('bom')}
            >
              უწყისი
            </button>
            <button
              className={shown === 'inventory' ? 'tab active' : 'tab'}
              role="tab"
              aria-selected={shown === 'inventory'}
              onClick={() => setTab('inventory')}
            >
              მარაგი
              {shortages > 0 && <span className="tab-badge">{shortages}</span>}
            </button>
          </>
        )}
      </div>

      <div className="tab-body">
        {shown === 'recommend' && <SelectionTab />}
        {shown === 'corners' && <CornersPanel />}
        {shown === 'bom' && <BomPanel />}
        {shown === 'inventory' && <InventoryPanel />}
      </div>
    </aside>
  );
}

/**
 * What is selected, and - for drawn lines - the ranked ways to fill them.
 *
 * One tab rather than two: a line's details (its legs, its side, whether what
 * stands on it adds up) and the answers for filling it are read together, and
 * flipping between two tabs to do that was the complaint. A selected piece has
 * nothing to recommend, so it gets its details alone, as before.
 */
function SelectionTab() {
  const pieces = useEditorStore((s) => s.selectedIds.length);
  const lines = useEditorStore((s) => s.selectedSketchIds.length);
  // Lines picked up with their panels (Shift + click) still get the
  // recommendations - that is how the outer face of a built wall is asked for.
  const recommend = lines > 0;
  // A worked-out mark picked on the plan is not a piece: it has its card alone.
  const mark = useEditorStore((s) => !!s.selectedMark);

  return (
    <>
      {recommend && <h3 className="section-title">დეტალები</h3>}
      {!(mark && !pieces && !lines) && <DetailsPanel />}
      <BoltInfoPanel />
      {/* Always mounted, only hidden: the height, filters and picks live in it,
          and they reset every time a panel was clicked and the line picked
          again. Hidden, it previews nothing on the drawing. */}
      <section id="recommendations" className="section" hidden={!recommend}>
        <h3 className="section-title">რეკომენდაცია</h3>
        <RecommendPanel active={recommend} />
      </section>
    </>
  );
}
