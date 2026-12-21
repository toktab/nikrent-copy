import { POST_KIT_PARTS } from '../lib/postKits';
import { keepWheelOffNumber } from '../lib/numberField';
import { useMemo, useState } from 'react';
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

/**
 * Built-ins kept off the list (the user, 2026-12-21): the ვოლერის შტირის თავის
 * ჩასაკეტი, counted with each waler, the პანელზე სამაგრი კომპლექტი and the
 * ძირის სამაგრი. All stay in the catalog, so the waler counts, the PDF, the
 * ჭანჭიკები menu and the architect's workbook still name them; nothing here
 * touches the დგარი kits.
 */
/** The კუთხის თეფში - listed with the ჭანჭიკები, after the შტირები. */
const PLATE_ID = 'corner-plate';

const LIST_HIDDEN = new Set(['waler-rod-lock', 'acc-panel-clamp-set', 'acc-base-clamp']);

/** Left-hand material palette: search, grouped list, drag source, inline stock. */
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

  /*
   * The list as the user arranged it (2026-12-21): a row hidden with ⋯ →
   * დამალვა is left out until დამალულის ჩვენება, and each group keeps the
   * order ⋯ → ზემოთ / ქვემოთ gave it.
   */
  const hiddenIds = useEditorStore((s) => s.paletteHidden ?? []);
  const order = useEditorStore((s) => s.paletteOrder ?? []);
  const [showHidden, setShowHidden] = useState(false);
  const hidden = useMemo(() => new Set(hiddenIds), [hiddenIds]);
  const arrange = useMemo(() => {
    const rank = new Map(order.map((id, i) => [id, i]));
    return (list: Material[]) => {
      const kept = list.filter((m) => showHidden || !hidden.has(m.id));
      // Stable: a row the user never moved keeps its place after the ones they did.
      return kept
        .map((m, i) => ({ m, r: rank.get(m.id) ?? order.length + i }))
        .sort((a, b) => a.r - b.r)
        .map((x) => x.m);
    };
  }, [order, hidden, showHidden]);
  const shownKits = arrange(kits);
  const shownBolts = arrange(bolts);
  const shownGroups = groups.map((g) => ({ ...g, items: arrange(g.items) })).filter((g) => g.items.length > 0);
  const hiddenCount = [...kits, ...bolts, ...groups.flatMap((g) => g.items)].filter((m) => hidden.has(m.id)).length;
  const row = (m: Material, group: Material[], key: string) => (
    <PaletteRow
      key={key}
      material={m}
      used={used.get(m.id) ?? 0}
      simple={simple}
      group={group.map((x) => x.id)}
      hidden={hidden.has(m.id)}
    />
  );

  return (
    <aside className="palette">
      <div className="panel-head">
        <span>მასალები</span>
        <button className="btn icon" title="დაკეცვა" onClick={() => setPaletteOpen(false)}>
          <Icon name="chevron-left" />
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
            >
              <Icon name="plus" /> ახალი კომპონენტი
            </button>
            <button
              className="btn full"
              disabled={!canManage}
              title={canManage ? undefined : ADMIN_ONLY_TITLE}
              onClick={() => openDialog({ kind: 'sheet-import' })}
            >
              <Icon name="sheet" /> იმპორტი ცხრილიდან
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
        {shownKits.length > 0 && (
          <div key="kits">
            <div className="cathead">
              <span className="catdot" style={{ background: '#b48ead' }} />
              დგარის კომპლექტები
              <span className="cat-count">{shownKits.length}</span>
            </div>
            {shownKits.map((m) => row(m, shownKits, `kit:${m.id}`))}
          </div>
        )}
        {shownBolts.length > 0 && (
          <div key="bolts">
            <div className="cathead">
              <span className="catdot" style={{ background: '#f5d90a' }} />
              ჭანჭიკები
              <span className="cat-count">{shownBolts.length}</span>
            </div>
            {shownBolts.map((m) => row(m, shownBolts, `bolt:${m.id}`))}
          </div>
        )}
        {shownGroups.map((g) => (
          <div key={g.category}>
            <div className="cathead">
              <span className="catdot" style={{ background: CATEGORIES[g.category].color }} />
              {CATEGORIES[g.category].name}
              <span className="cat-count">{g.items.length}</span>
            </div>
            {g.items.map((m) => row(m, g.items, m.id))}
          </div>
        ))}
        {shownGroups.length === 0 && <div className="empty">ვერაფერი მოიძებნა.</div>}
        {hiddenCount > 0 && (
          <button className="btn small ghost full palette-hidden-toggle" onClick={() => setShowHidden(!showHidden)}>
            <Icon name={showHidden ? 'eye-off' : 'eye'} size={14} />{' '}
            {showHidden ? 'დამალულის დამალვა' : `დამალული (${hiddenCount}) - ჩვენება`}
          </button>
        )}
      </div>
    </aside>
  );
}

function PaletteRow({
  material: m,
  used,
  simple,
  group,
  hidden,
}: {
  material: Material;
  used: number;
  simple: boolean;
  /** the ids of its group as the list shows them - what ზემოთ / ქვემოთ moves among */
  group: string[];
  /** hidden with ⋯ → დამალვა, shown only while დამალულის ჩვენება is on */
  hidden: boolean;
}) {
  const setPaletteHidden = useEditorStore((s) => s.setPaletteHidden);
  const movePaletteItem = useEditorStore((s) => s.movePaletteItem);
  const at = group.indexOf(m.id);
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
    <div className={`mat${shortage && !simple ? ' shortage' : ''}${hidden ? ' hidden-row' : ''}`}>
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
            title={warehouses.length > 1 ? `მარაგი: ${warehouses[0].name} (სულ ${stock})` : 'მარაგი (ცალი)'}
            disabled={!canManage}
            onChange={(e) => setStock(m.id, primaryWarehouse, Number(e.target.value))}
          />
        </>
      )}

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
            {/* Arranging the list - anyone, simple mode too (2026-12-21). */}
            <MenuItem
              icon="arrow-up"
              disabled={at <= 0}
              onClick={() => {
                movePaletteItem(m.id, -1, group);
              }}
            >
              ზემოთ
            </MenuItem>
            <MenuItem
              icon="arrow-down"
              disabled={at < 0 || at >= group.length - 1}
              onClick={() => {
                movePaletteItem(m.id, 1, group);
              }}
            >
              ქვემოთ
            </MenuItem>
            <MenuItem
              icon={hidden ? 'eye' : 'eye-off'}
              onClick={() => {
                setPaletteHidden(m.id, !hidden);
                close();
              }}
            >
              {hidden ? 'გამოჩენა' : 'დამალვა'}
            </MenuItem>
            {!simple && (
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
                    m.builtin
                      ? 'ჩაშენებული კომპონენტი ყოველთვის რჩება - მისი რედაქტირება შეიძლება, წაშლა არა'
                      : canManage
                        ? undefined
                        : ADMIN_ONLY_TITLE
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
          </>
        )}
      </Menu>
    </div>
  );
}
