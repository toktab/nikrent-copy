import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import {
  displayName,
  groupActivity,
  groupVerb,
  type ActivityEntry,
  type ActivityGroup,
} from '../lib/activityGroups';
import { selectIsAdmin, useAuthStore } from '../store/useAuthStore';
import { Icon } from '../components/Icon';

/**
 * ლოგები - every action by every person, opened in its own tab from the ⋯ menu
 * (the user, 2026-12-08).
 *
 * Grouped into stretches of work ("ნინომ შეცვალა „ბლოკი 2“ 10:32 - 10:47") with
 * an arrow that opens the single actions and their details. Each stretch shows
 * the address it came from; an admin names an address once ("ბადრის კომპიუტერი")
 * and every line from it shows the name.
 *
 * Admin only - the database refuses everyone else (migration 0018), and the page
 * says so instead of showing an empty list.
 */

const PAGE = 400;

// Written out by hand: many browsers ship no Georgian date names, and
// Intl then falls back to "December 8, 2:11 AM".
const MONTHS = ['იანვარი', 'თებერვალი', 'მარტი', 'აპრილი', 'მაისი', 'ივნისი', 'ივლისი', 'აგვისტო', 'სექტემბერი', 'ოქტომბერი', 'ნოემბერი', 'დეკემბერი'];
const pad = (n: number) => String(n).padStart(2, '0');
const fmtDay = {
  format: (ms: number) => {
    const d = new Date(ms);
    return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  },
};
const fmtTime = {
  format: (ms: number) => {
    const d = new Date(ms);
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  },
};
const fmtTimeSec = {
  format: (ms: number) => `${fmtTime.format(ms)}:${pad(new Date(ms).getSeconds())}`,
};

function dayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

export default function LogsPage() {
  const isAdmin = useAuthStore(selectIsAdmin);
  const [rows, setRows] = useState<ActivityEntry[]>([]);
  const [ipNames, setIpNames] = useState<Record<string, string>>({});
  const [myIp, setMyIp] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [userFilter, setUserFilter] = useState('');
  const [query, setQuery] = useState('');
  const [ipsOpen, setIpsOpen] = useState(false);

  const load = useCallback(async (before?: string) => {
    if (!supabase) return;
    setLoading(true);
    setError(null);
    let q = supabase
      .from('activity_log')
      .select('id, occurred_at, user_id, user_email, user_name, ip, action, label, summary, details, doc_id, doc_name')
      .order('occurred_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(PAGE);
    if (before) q = q.lt('occurred_at', before);
    const { data, error: err } = await q;
    setLoading(false);
    if (err) {
      setError(
        /does not exist|schema cache/i.test(err.message)
          ? 'ლოგების ცხრილი ჯერ არ არის ბაზაში - გაუშვი მიგრაცია 0018 (Supabase → SQL Editor).'
          : err.message,
      );
      return;
    }
    const got = (data ?? []) as ActivityEntry[];
    setRows((prev) => (before ? [...prev, ...got] : got));
    setMore(got.length === PAGE);
  }, []);

  const loadNames = useCallback(async () => {
    if (!supabase) return;
    const { data } = await supabase.from('ip_names').select('ip, name');
    const map: Record<string, string> = {};
    for (const r of (data ?? []) as Array<{ ip: string; name: string }>) map[r.ip] = r.name;
    setIpNames(map);
    const mine = await supabase.rpc('my_ip');
    if (typeof mine.data === 'string') setMyIp(mine.data);
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    void load();
    void loadNames();
  }, [isAdmin, load, loadNames]);

  const users = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of rows) if (r.user_id && !m.has(r.user_id)) m.set(r.user_id, displayName(r));
    return [...m].sort((a, b) => a[1].localeCompare(b[1]));
  }, [rows]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (userFilter && r.user_id !== userFilter) return false;
      if (!q) return true;
      const hay = [r.label, r.summary, r.doc_name ?? '', displayName(r), r.ip, ipNames[r.ip] ?? '', ...(r.details?.lines ?? [])]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [rows, userFilter, query, ipNames]);

  const groups = useMemo(() => groupActivity(filtered), [filtered]);

  const ips = useMemo(() => {
    const m = new Map<string, { count: number; users: Set<string>; last: number }>();
    for (const r of rows) {
      if (!r.ip) continue;
      const e = m.get(r.ip) ?? { count: 0, users: new Set<string>(), last: 0 };
      e.count++;
      e.users.add(displayName(r));
      e.last = Math.max(e.last, Date.parse(r.occurred_at));
      m.set(r.ip, e);
    }
    return [...m].sort((a, b) => b[1].last - a[1].last);
  }, [rows]);

  const saveName = async (ip: string, name: string) => {
    if (!supabase) return;
    const trimmed = name.trim();
    const { error: err } = trimmed
      ? await supabase.from('ip_names').upsert({ ip, name: trimmed, updated_at: new Date().toISOString() })
      : await supabase.from('ip_names').delete().eq('ip', ip);
    if (err) {
      window.alert(`სახელი ვერ შეინახა: ${err.message}`);
      return;
    }
    setIpNames((prev) => {
      const next = { ...prev };
      if (trimmed) next[ip] = trimmed;
      else delete next[ip];
      return next;
    });
  };

  const toggle = (key: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  if (!supabase) {
    return (
      <div className="logs-page">
        <p className="logs-empty">ლოგები მუშაობს მხოლოდ სერვერთან დაკავშირებისას.</p>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="logs-page">
        <h1>ლოგები</h1>
        <p className="logs-empty">ლოგების ნახვა შეუძლია მხოლოდ ადმინისტრატორს.</p>
      </div>
    );
  }

  let lastDay = '';

  return (
    <div className="logs-page">
      <header className="logs-head">
        <h1>
          <Icon name="sheet" /> ლოგები
        </h1>
        <div className="logs-tools">
          <select value={userFilter} onChange={(e) => setUserFilter(e.target.value)} aria-label="მომხმარებელი">
            <option value="">ყველა მომხმარებელი</option>
            {users.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          <input
            type="search"
            placeholder="ძებნა - ნახაზი, მოქმედება, IP…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button className={`btn${ipsOpen ? ' active' : ''}`} onClick={() => setIpsOpen(!ipsOpen)}>
            IP მისამართები ({ips.length})
          </button>
          <button className="btn" onClick={() => void load()} disabled={loading}>
            <Icon name="reset" size={14} /> განახლება
          </button>
        </div>
      </header>

      {ipsOpen && (
        <section className="logs-ips">
          <p className="logs-hint">
            დაარქვი სახელი თითო მისამართს (მაგ. „ბადრის კომპიუტერი“) - ლოგში IP-ის ნაცვლად სახელი გამოჩნდება.
            {myIp && (
              <>
                {' '}
                შენი ახლანდელი მისამართი: <b>{myIp}</b>
              </>
            )}
          </p>
          <table>
            <thead>
              <tr>
                <th>IP</th>
                <th>სახელი</th>
                <th>ვინ</th>
                <th>ბოლოს</th>
              </tr>
            </thead>
            <tbody>
              {ips.map(([ip, info]) => (
                <tr key={ip}>
                  <td className="mono">
                    {ip}
                    {ip === myIp && <span className="logs-me"> (შენ)</span>}
                  </td>
                  <td>
                    <IpNameField ip={ip} name={ipNames[ip] ?? ''} onSave={saveName} />
                  </td>
                  <td>{[...info.users].join(', ')}</td>
                  <td>{fmtDay.format(info.last)}, {fmtTime.format(info.last)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {error && <p className="login-error">{error}</p>}
      {!error && !loading && !groups.length && <p className="logs-empty">ჩანაწერი არ არის.</p>}

      <ol className="logs-list">
        {groups.map((g) => {
          const day = dayKey(g.to);
          const showDay = day !== lastDay;
          lastDay = day;
          const isOpen = open.has(g.key);
          return (
            <li key={g.key}>
              {showDay && <div className="logs-day">{fmtDay.format(g.to)}</div>}
              <button className={`logs-group${isOpen ? ' open' : ''}`} onClick={() => toggle(g.key)} aria-expanded={isOpen}>
                <Icon name={isOpen ? 'chevron-down' : 'chevron-right'} size={14} />
                <span className="logs-who">{g.userName}</span>
                <span className="logs-what">
                  {groupVerb(g)}
                  {g.docName ? <> ნახაზი <b>„{g.docName}“</b></> : null}
                </span>
                <span className="logs-when">
                  {fmtTime.format(g.from)}
                  {fmtTime.format(g.from) !== fmtTime.format(g.to) ? ` - ${fmtTime.format(g.to)}` : ''}
                </span>
                <span className="logs-count">{g.entries.length} მოქმ.</span>
                <span className="logs-ip">{g.ips.map((ip) => ipNames[ip] || ip).join(', ')}</span>
              </button>
              {isOpen && <GroupDetails g={g} ipNames={ipNames} />}
            </li>
          );
        })}
      </ol>

      {more && (
        <button
          className="btn logs-more"
          disabled={loading}
          onClick={() => void load(rows[rows.length - 1]?.occurred_at)}
        >
          {loading ? '…' : 'მეტის ჩატვირთვა'}
        </button>
      )}
      {loading && !rows.length && <p className="logs-empty">იტვირთება…</p>}
    </div>
  );
}

function GroupDetails({ g, ipNames }: { g: ActivityGroup; ipNames: Record<string, string> }) {
  return (
    <ul className="logs-entries">
      {g.entries.map((e) => {
        const lines = e.details?.lines ?? [];
        const settings = e.details?.settings;
        return (
          <li key={e.id}>
            <span className="logs-time">{fmtTimeSec.format(Date.parse(e.occurred_at))}</span>
            <span className="logs-label">
              {e.label}
              {e.details?.count && e.details.count > 1 ? <span className="logs-times"> × {e.details.count}</span> : null}
            </span>
            {lines.length > 0 && (
              <ul className="logs-lines">
                {lines.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
              </ul>
            )}
            {settings !== undefined && <SettingsView settings={settings} />}
            {g.ips.length > 1 && e.ip && <span className="logs-ip small">{ipNames[e.ip] || e.ip}</span>}
          </li>
        );
      })}
    </ul>
  );
}

/** Export settings as they were: switches on and off, then the plain values. */
function SettingsView({ settings }: { settings: unknown }) {
  if (!settings || typeof settings !== 'object') return null;
  const parts: string[] = [];
  for (const [k, v] of Object.entries(settings as Record<string, unknown>)) {
    // Already in the entry's first line, in words.
    if (k === 'sheet' || k === 'scale') continue;
    if (v && typeof v === 'object') {
      const on = Object.entries(v as Record<string, unknown>)
        .filter(([, x]) => x === true)
        .map(([n]) => LABELS[n] ?? n);
      const off = Object.entries(v as Record<string, unknown>)
        .filter(([, x]) => x === false)
        .map(([n]) => LABELS[n] ?? n);
      const vals = Object.entries(v as Record<string, unknown>)
        .filter(([, x]) => typeof x === 'number' || typeof x === 'string')
        .map(([n, x]) => `${LABELS[n] ?? n}: ${String(x)}`);
      if (on.length) parts.push(`${LABELS[k] ?? k} - ჩართული: ${on.join(', ')}`);
      if (off.length) parts.push(`${LABELS[k] ?? k} - გამორთული: ${off.join(', ')}`);
      if (vals.length) parts.push(`${LABELS[k] ?? k}: ${vals.join(', ')}`);
    } else {
      parts.push(`${LABELS[k] ?? k}: ${String(v)}`);
    }
  }
  return (
    <ul className="logs-lines settings">
      {parts.map((p, i) => (
        <li key={i}>{p}</li>
      ))}
    </ul>
  );
}

/** The export window's own words for its switches, so the log reads like the window. */
const LABELS: Record<string, string> = {
  sheet: 'ფურცელი',
  scale: 'მასშტაბი',
  visibility: 'ნაწილები',
  sizes: 'ზომები',
  options: 'პარამეტრები',
  legend: 'პირობითი აღნიშვნები',
  titleBlock: 'შტამპი',
  bomPage: 'მასალების უწყისი',
  pieces: 'ყალიბის ელემენტები',
  sketchLines: 'ხაზვის ხაზები',
  measureLines: 'გაზომვის ხაზები',
  connectors: 'კონექტორები (25 სმ)',
  smallNuts: 'ბარაშკა პატარა',
  rods: 'შტირები',
  nuts: 'ქანჩი + დისკო',
  latches: 'ჩამკეტი fix',
  holders: 'პანელის ბეტონზე სამაგრი',
  crocodiles: 'ნიანგი',
  frogs: 'ბაყაყი',
  props: 'დგარი და თავი',
  walers: 'ვოლერები',
  halfHead: 'კონექტორი 40 სმ ნახევარი თავით',
  fullHead: 'კონექტორი 20 სმ მთლიანი თავით',
  wall: 'პანელების და ჩაკერების ზომები',
  corner: 'კუთხეების ზომები',
  other: 'დანარჩენი ელემენტების ზომები',
  line: 'ხაზვის ხაზების სიგრძეები',
  measure: 'გაზომვის სიგრძეები',
  overall: 'ჯამური ზომები',
  materials: 'მასალების განმარტებები',
  sketch: 'ხაზვის ხაზები',
  measures: 'გაზომვის ხაზები',
  lengths: 'სიგრძეები',
  bom: 'მასალების უწყისი',
  prices: 'ფასი',
};

function IpNameField({ ip, name, onSave }: { ip: string; name: string; onSave: (ip: string, name: string) => Promise<void> }) {
  const [value, setValue] = useState(name);
  const [saving, setSaving] = useState(false);
  useEffect(() => setValue(name), [name]);
  const dirty = value.trim() !== name;
  return (
    <form
      className="logs-ipname"
      onSubmit={(e) => {
        e.preventDefault();
        setSaving(true);
        void onSave(ip, value).finally(() => setSaving(false));
      }}
    >
      <input value={value} placeholder="მაგ. ბადრის კომპიუტერი" onChange={(e) => setValue(e.target.value)} />
      <button className="btn small" type="submit" disabled={!dirty || saving}>
        {saving ? '…' : 'შენახვა'}
      </button>
    </form>
  );
}
