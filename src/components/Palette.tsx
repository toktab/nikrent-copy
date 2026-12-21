import { POST_KIT_PARTS } from '../lib/postKits';
import { keepWheelOffNumber } from '../lib/numberField';
import { useMemo } from 'react';
import type { Category, Material } from '../types';
import { useEditorStore } from '../store/useEditorStore';
import { ADMIN_ONLY_TITLE, useCanManageCatalog } from '../store/useAuthStore';
import { CATEGORIES, CATEGORY_ORDER } from '../data/categories';
import { usageByMaterial } from '../lib/bom';
import { DEFAULT_WAREHOUSE, stockIn, totalStock } from '../lib/inventory';
import { Swatch } from './ShapeSvg';
import { Menu, MenuItem } from './Menu';
import { Icon } from './Icon';
import { boltInfoOf } from '../lib/boltInfo';

/**
 * Simple mode lists only what gets drawn - panels, fillers, corners. Walers,
 * ties and hardware are never placed on a drawing, and in simple mode neither
 * is stock edited or the catalog changed from here.
 */
const SIMPLE_CATEGORIES: ReadonlySet<Category> = new Set<Category>(['panel', 'filler', 'corner']);

/** Left-hand material palette: search, grouped list, drag source, inline stock. */
/**
 * Built-ins kept off the list (the user, 2026-12-21): the ვოლერის შტირის თავის
 * ჩასაკეტი, counted with each waler, the პანელზე სამაგრი კომპლექტი and the
 * ძირის სამაგრი. All
 * stay in the catalog, so the waler counts, the PDF, the ჭანჭიკები menu and
 * the architect's workbook still name them; nothing here touches the დგარი
 * kits.
 */
/** The კუთხის თეფში - listed with the ჭანჭიკები, after the შტირები. */
const PLATE_ID = 'corner-plate';

const LIST_HIDDEN = new Set(['waler-rod-lock', 'acc-panel-clamp-set', 'acc-base-clamp']);

export function Palette() {
  const materials = useEditorStore((s) => s.materials);
  const pieces = useEditorStore((s) => s.pieces);
  const query = useEditorStore((s) => s.paletteQuery);
  const setQuery = useEditorStore((s) => s.setPaletteQuery);
  const openDialog = useEditorStore((s) => s.openDialog);
  const simple = useEditorStore((s) => s.simpleMode);
  const canManage = useCanManageCatalog();

  const used = useMemo(() => usageByMaterial(pieces), [pieces]);

  const groups = useMemo(() => {
    const f = query.trim().toLowerCase();
    return CATEGORY_ORDER.filter((category) => !simple || SIMPLE_CATEGORIES.has(category))
      .map((category) => ({
        category,
        items: materials.filter(
          (m) =>
            m.category === category &&
            // Once only (the user, 2026-11-16 - the 40 სმ ones under both
            // ჭანჭიკები and აქსესუარები confused the architect): a ჭანჭიკი
            // lives in the ჭანჭიკები group at the top, not in its category too.
            !(boltInfoOf(m) !== null || m.category === 'waler' || m.category === 'acc' || m.id === PLATE_ID) &&
            (!f || m.name.toLowerCase().includes(f)),
        ),
      }))
      .filter((g) => g.items.length > 0);
  }, [materials, query, simple]);

  /**
   * Every ჭანჭიკი in one group at the top (the user, 2026-11-07): whatever the
   * ჭანჭიკები menu counts can be dragged onto the drawing from here by hand -
   * კონექტორი, შტირი, ქანჩი + დისკო, ჩამკეტი, the 40 სმ heads, სამაგრი,
   * ნიანგი, ბაყაყი, დგარი და თავი, the walers and their parts. Built-ins, so every
   * start of the app has them - and only there, never twice.
   */
  const bolts = useMemo(() => {
    const f = query.trim().toLowerCase();
    // ...and the ვოლერი beams themselves (the user, 2026-11-07: "do it all").
    // ...and everything that was under აქსესუარები: there is no such title
    // any more, it is all ჭანჭიკები (the user, 2026-12-12).
    const list = materials.filter(
      (m) =>
        !POST_KIT_PARTS[m.id] &&
        !LIST_HIDDEN.has(m.id) &&
        (boltInfoOf(m) !== null || m.category === 'waler' || m.category === 'acc' || m.id === PLATE_ID) &&
        (!f || m.name.toLowerCase().includes(f)),
    );
    // The კუთხის თეფში among them, right after the შტირები (the user,
    // 2026-12-21) - not up with the corner profiles.
    const plate = list.findIndex((m) => m.id === PLATE_ID);
    if (plate < 0) return list;
    const [moved] = list.splice(plate, 1);
    let after = -1;
    list.forEach((m, i) => {
      if (m.category === 'rod') after = i;
    });
    list.splice(after + 1, 0, moved);
    return list;
  }, [materials, query]);

  /**
   * The three დგარი kits in a group of their own at the very top, away from
   * the loose დგარი parts (the user, 2026-12-12).
   */
  const kits = useMemo(() => {
    const f = query.trim().toLowerCase();
    return materials.filter((m) => POST_KIT_PARTS[m.id] && (!f || m.name.toLowerCase().includes(f)));
  }, [materials, query]);

  const setPaletteOpen = useEditorStore((s) => s.setPaletteOpen);

  return (
    <aside className="palette">
      <div className="panel-head">
        <span>მასალები</span>
        <button className="btn icon" title="დაკეცვა" onClick={() => setPaletteOpen(false)}><Icon name="chevron-left" />
        </button>
      </div>
      <div className="palette-top">
        {!simple && (
          <>
            <button
              className="btn primary full"
              disabled={!canManage}
              title={canManage ? undefined : ADMIN_ONLY_TITLE}
              onClick={() => openDialog({ kind: 'material' })}
            ><Icon name="plus" /> ახალი კომპონენტი
            </button>
            <button
              className="btn full"
              disabled={!canManage}
              title={canManage ? undefined : ADMIN_ONLY_TITLE}
              onClick={() => openDialog({ kind: 'sheet-import' })}
            ><Icon name="sheet" /> იმპორტი ცხრილიდან
            </button>
          </>
        )}
        <input
          className="search"
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="მასალის ძებნა…"
        />
      </div>

      <div className="matlist">
        {kits.length > 0 && (
          <div key="kits">
            <div className="cathead">
              <span className="catdot" style={{ background: '#b48ead' }} />
              დგარის კომპლექტები
              <span className="cat-count">{kits.length}</span>
            </div>
            {kits.map((m) => (
              <PaletteRow key={`kit:${m.id}`} material={m} used={used.get(m.id) ?? 0} simple={simple} />
            ))}
          </div>
        )}
        {bolts.length > 0 && (
          <div key="bolts">
            <div className="cathead">
              <span className="catdot" style={{ background: '#f5d90a' }} />
              ჭანჭიკები
              <span className="cat-count">{bolts.length}</span>
            </div>
            {bolts.map((m) => (
              <PaletteRow key={`bolt:${m.id}`} material={m} used={used.get(m.id) ?? 0} simple={simple} />
            ))}
          </div>
        )}
        {groups.map((g) => (
          <div key={g.category}>
            <div className="cathead">
              <span className="catdot" style={{ background: CATEGORIES[g.category].color }} />
              {CATEGORIES[g.category].name}
              <span className="cat-count">{g.items.length}</span>
            </div>
            {g.items.map((m) => (
              <PaletteRow key={m.id} material={m} used={used.get(m.id) ?? 0} simple={simple} />
            ))}
          </div>
        ))}
        {groups.length === 0 && <div className="empty">ვერაფერი მოიძებნა.</div>}
      </div>
    </aside>
  );
}

function PaletteRow({ material: m, used, simple }: { material: Material; used: number; simple: boolean }) {
  const setStock = useEditorStore((s) => s.setStock);
  const canManage = useCanManageCatalog();
  const openDialog = useEditorStore((s) => s.openDialog);
  const deleteMaterial = useEditorStore((s) => s.deleteMaterial);
  const warehouses = useEditorStore((s) => s.warehouses);
  const setDraggingMaterial = useEditorStore((s) => s.setDraggingMaterial);

  // The palette edits the first warehouse; the Inventory tab handles the rest.
  const primaryWarehouse = warehouses[0]?.id ?? DEFAULT_WAREHOUSE.id;
  const stock = totalStock(m);
  const shortage = used > stock;

  const askDelete = () => {
    // Built-ins always exist (the user, 2026-11-04).
    if (m.builtin) return;
    if (used > 0) {
      openDialog({
        kind: 'confirm',
        title: 'კომპონენტის წაშლა',
        message: `"${m.name}" ზედაპირზე გამოყენებულია ${used} ცალი. წაშლისას ეს ელემენტებიც წაიშლება. გავაგრძელო?`,
        confirmLabel: `წაშლა (${used} ელემენტიც)`,
        danger: true,
        onConfirm: () => deleteMaterial(m.id, true),
      });
    } else {
      openDialog({
        kind: 'confirm',
        title: 'კომპონენტის წაშლა',
        message: `წავშალო "${m.name}" კატალოგიდან?`,
        confirmLabel: 'წაშლა',
        danger: true,
        onConfirm: () => deleteMaterial(m.id, false),
      });
    }
  };

  // A კონექტორი's 8 × 8 is only the size its disc is drawn at, not a size of
  // the part (its length is in the name) - so the row leaves it out (the
  // user, 2026-12-21). The same for the პანელის ბეტონზე სამაგრი's 6 × 6.
  const connector = m.name.includes('კონექტორ') || m.id === 'acc-panel-concrete-anchor';

  return (
    <div className={`mat${shortage && !simple ? ' shortage' : ''}`}>
      {/* Only this part is draggable, so the stock input stays clickable. */}
      <div
        className="mat-drag"
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData('text/plain', m.id);
          e.dataTransfer.effectAllowed = 'copy';
          // dataTransfer is unreadable during dragover, so the stage learns
          // what is being dragged from the store instead.
          setDraggingMaterial(m.id);
        }}
        onDragEnd={() => setDraggingMaterial(null)}
        title={connector ? m.name : `${m.name} - ${m.w} × ${m.h} სმ`}
      >
        {/* A დგარი kit in a gold frame, so it is never taken for a loose part (2026-12-12). */}
        {POST_KIT_PARTS[m.id] ? (
          <span className="kit-frame">
            <Swatch material={m} />
          </span>
        ) : (
          <Swatch material={m} />
        )}
        <div className="info">
          <div className="nm">{m.name}</div>
          <div className="dim">
            {!connector && `${m.w} × ${m.h} სმ`}
            {used > 0 && <span className="used-chip">{used}</span>}
          </div>
        </div>
      </div>

      {/* Simple mode is the parts and nothing else: stock and catalog edits
          stay in full mode, and the ნაშთი window still says what is short. */}
      {!simple && (
        <>
          {/* How short, before the stock number - the size of the gap is the
              thing worth acting on, not the count that happens to be in the yard. */}
          {shortage && (
            <span className="short-delta" title={`${used - stock} ცალი აკლია`}>
              −{used - stock}
            </span>
          )}

          <input
            className={`stock-input${shortage ? ' bad' : ''}`}
            onWheel={keepWheelOffNumber}
            type="number"
            min={0}
            step={1}
            value={stockIn(m, primaryWarehouse)}
            title={
              warehouses.length > 1
                ? `მარაგი: ${warehouses[0].name} (სულ ${stock})`
                : 'მარაგი (ცალი)'
            }
            disabled={!canManage}
            onChange={(e) => setStock(m.id, primaryWarehouse, Number(e.target.value))}
          />

          {/* One menu, in flow, always holding its 26px.

              These were two buttons revealed on hover, floating over the right of
              the row — which put them exactly on top of the stock field, so the
              number could not be typed at all: reaching for the input summoned the
              thing covering it. Stock is entered every time a delivery lands;
              editing a component happens once a month. The frequent one keeps its
              place and the rare ones move behind a menu. */}
          <Menu
            align="right"
            trigger={(open) => (
              <button
                className={`btn icon ghost small mat-menu${open ? ' active' : ''}`}
                aria-label={`${m.name} - მოქმედებები`}
              >
                <Icon name="more" size={14} />
              </button>
            )}
          >
            {(close) => (
              <>
                <MenuItem
                  icon="pencil"
                  disabled={!canManage}
                  title={canManage ? undefined : ADMIN_ONLY_TITLE}
                  onClick={() => {
                    openDialog({ kind: 'material', materialId: m.id });
                    close();
                  }}
                >
                  რედაქტირება
                </MenuItem>
                <MenuItem
                  icon="trash"
                  danger
                  disabled={!canManage || m.builtin}
                  title={
                    m.builtin ? 'ჩაშენებული კომპონენტი ყოველთვის რჩება - მისი რედაქტირება შეიძლება, წაშლა არა' : canManage ? undefined : ADMIN_ONLY_TITLE
                  }
                  onClick={() => {
                    askDelete();
                    close();
                  }}
                >
                  წაშლა
                </MenuItem>
              </>
            )}
          </Menu>
        </>
      )}
    </div>
  );
}
