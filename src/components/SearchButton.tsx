import { useMemo, useState } from 'react';
import { useEditorStore } from '../store/useEditorStore';
import { boltInfoOf } from '../lib/boltInfo';
import { pieceQty } from '../lib/geometry';
import { boltGroups } from '../lib/boltMarks';
import { AUTO_KINDS } from '../lib/boltKinds';
import { fullHeadTotals, rodSizes } from '../lib/bolts';
import { cornerConnectorSpots, cornerConnectorTotals, FULL_HEAD_NAME, HALF_HEAD_NAME, smallNutTotals, SMALL_NUT_NAME } from '../lib/cornerConnectors';
import { Menu, MenuItem, MenuLabel, MenuSep } from './Menu';
import { Icon } from './Icon';

/**
 * ძებნა in the top bar (the user, 2026-12-06): find on the drawing where
 * things went. It was a row of chips at the foot of the ჭანჭიკები menu and
 * made that menu long and cluttered, so it is a menu of its own.
 *
 * Every part on the drawing, by kind. A click lights that kind up (the view
 * stays where it is); it stays lit whatever else is clicked or drawn, and only the same
 * button here turns it off - several can be lit at once.
 */
export function SearchButton() {
  const pieces = useEditorStore((s) => s.pieces);
  const materials = useEditorStore((s) => s.materials);
  const lit = useEditorStore((s) => s.foundMaterialIds);
  const toggleFound = useEditorStore((s) => s.toggleFound);
  const clearFound = useEditorStore((s) => s.clearFound);
  const [query, setQuery] = useState('');

  const groups = useMemo(() => {
    const byId = new Map(materials.map((m) => [m.id, m]));
    const by = new Map<string, { id: string; name: string; marks: number; qty: number; bolt: boolean }>();
    for (const p of pieces) {
      const m = byId.get(p.materialId);
      if (!m) continue;
      const had = by.get(m.id) ?? {
        id: m.id,
        name: m.name,
        marks: 0,
        qty: 0,
        bolt: boltInfoOf(m) !== null || m.category === 'waler',
      };
      had.marks += 1;
      had.qty += pieceQty(p);
      by.set(m.id, had);
    }
    // The worked-out ones too (the user, 2026-12-12: "the შტირი wasn't there") -
    // rods, nuts and the rest are marks, not pieces, and were never listed.
    // Lit by kind ('kind:rods'): the layers draw them whatever the eye says.
    const places = (groups: Array<{ places: number }>) => groups.reduce((n, g) => n + g.places, 0);
    const worked = (id: string, name: string, marks: number) => {
      if (marks > 0) by.set(id, { id, name, marks, qty: marks, bolt: true });
    };
    const g = boltGroups(pieces, byId, AUTO_KINDS);
    const rodNames = rodSizes(pieces, byId, materials).map((s) => s.material.name);
    worked('kind:rods', `შტირი${rodNames.length ? ` - ${rodNames.join(', ')}` : ''}`, places(g.rods));
    worked('kind:nuts', 'ქანჩი + დისკო', places(g.nuts));
    worked('kind:latches', 'ჩამკეტი fix', places(g.latches));
    worked('kind:connectors', 'კონექტორი 25 სმ (T-შეერთება)', places(g.connectors));
    const spots = cornerConnectorSpots(pieces, byId);
    const cc = cornerConnectorTotals(spots);
    worked('kind:cornerConnectors', 'კონექტორი 25 სმ - კუთხეში', places(cc.groups) + places(cc.innerGroups));
    worked('kind:halfHead', HALF_HEAD_NAME, places(cc.halfGroups));
    worked('kind:fullHead', FULL_HEAD_NAME, places(fullHeadTotals(pieces, byId, { fullHead: true, walers: false }).groups));
    worked('kind:smallNuts', SMALL_NUT_NAME, places(smallNutTotals(spots, pieces, byId).groups));
    const all = [...by.values()].sort((a, b) => b.marks - a.marks);
    return { bolts: all.filter((k) => k.bolt), parts: all.filter((k) => !k.bolt) };
  }, [pieces, materials]);
  // Everything in the catalog that is not on the drawing, so a search never
  // comes up empty for a part that exists - shown, not lit.
  const absent = useMemo(() => {
    const on = new Set(pieces.map((p) => p.materialId));
    return materials.filter((m) => !on.has(m.id)).map((m) => ({ id: m.id, name: m.name }));
  }, [pieces, materials]);

  const q = query.trim().toLowerCase().replace(/\s+/g, '');
  // A ჩაკერება is written on the plan as "ჩ5" / "ჩ10", and that is what people
  // type - so a filler answers to its plan label as well as its catalog name.
  const plan = useMemo(() => {
    const by = new Map<string, string>();
    for (const m of materials) if (m.category === 'filler') by.set(m.id, `ჩ${m.w}`);
    return by;
  }, [materials]);
  const match = (k: { id?: string; name: string }) =>
    !q ||
    k.name.toLowerCase().replace(/\s+/g, '').includes(q) ||
    (k.id !== undefined && (plan.get(k.id)?.toLowerCase() === q || plan.get(k.id)?.toLowerCase().startsWith(q) === true));
  const bolts = groups.bolts.filter(match);
  const parts = groups.parts.filter(match);
  // Still lit, though nothing of it is left on the drawing.
  const gone = lit.filter((id) => !groups.bolts.some((k) => k.id === id) && !groups.parts.some((k) => k.id === id));

  const row = (k: { id: string; name: string; marks: number }) => {
    const on = lit.includes(k.id);
    return (
      <MenuItem
        key={k.id}
        on={on}
        title={on ? 'ჩართულია - დააჭირე გამოსართავად' : `${k.name} - ${k.marks} ნიშანი: ნახაზზე გაფერადდება და ასე დარჩება`}
        trail={
          <span className="search-trail">
            <span className="search-count">{k.marks}</span>
            {on ? <Icon name="eye" size={13} /> : <Icon name="eye-off" size={13} />}
          </span>
        }
        onClick={() => toggleFound(k.id)}
      >
        {k.name}
      </MenuItem>
    );
  };

  return (
    <Menu
      align="right"
      trigger={(open) => (
        <button
          className={`btn search-btn${open ? ' active' : ''}${lit.length ? ' lit' : ''}`}
          title="ძებნა - სად დგას ნახაზზე ესა თუ ის ნაწილი"
        >
          <Icon name="search" />
          <span className="btn-label">ძებნა</span>
          {lit.length > 0 && <span className="search-badge">{lit.length}</span>}
        </button>
      )}
    >
      {() => (
        <div className="search-menu">
          <div className="search-field">
            <Icon name="search" size={13} />
            <input
              type="text"
              value={query}
              placeholder="ნაწილის სახელი…"
              onChange={(e) => setQuery(e.target.value)}
              autoFocus
            />
          </div>
          {lit.length > 0 && (
            <>
              <MenuItem icon="eye-off" onClick={clearFound}>
                ყველას გამორთვა ({lit.length})
              </MenuItem>
              <MenuSep />
            </>
          )}
          <div className="search-list">
            {bolts.length > 0 && (
              <>
                <MenuLabel>ჭანჭიკები და ვოლერები</MenuLabel>
                {bolts.map(row)}
              </>
            )}
            {parts.length > 0 && (
              <>
                {bolts.length > 0 && <MenuSep />}
                <MenuLabel>პანელები და დანარჩენი</MenuLabel>
                {parts.map(row)}
              </>
            )}
            {!bolts.length && !parts.length && (
              <div className="replace-hint">{pieces.length ? 'ასეთი ნაწილი ნახაზზე არ არის' : 'ნახაზზე ჯერ არაფერი დგას'}</div>
            )}
            {q && absent.filter(match).length > 0 && (
              <>
                <MenuSep />
                <MenuLabel>კატალოგში - ამ ნახაზზე არ დგას</MenuLabel>
                {absent.filter(match).map((k) => (
                  <MenuItem key={k.id} disabled title="ნახაზზე ჯერ არ არის">
                    {k.name}
                  </MenuItem>
                ))}
              </>
            )}
            {gone.length > 0 && !q && (
              <div className="replace-hint">{gone.length} ჩართული ნაწილი ნახაზზე აღარ დგას</div>
            )}
          </div>
        </div>
      )}
    </Menu>
  );
}
