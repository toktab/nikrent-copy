/**
 * Turns the activity log's rows into what the ლოგები page shows: one line per
 * stretch of work - "გიორგიმ შეცვალა ნახაზი „ბლოკი 2“, 10:32 - 10:47, 23
 * მოქმედება" - that opens into the single actions.
 *
 * A stretch is consecutive rows by the same person on the same drawing with no
 * pause longer than `GAP_MS`. Pure, so it is tested on its own.
 */

export interface ActivityEntry {
  id: number;
  occurred_at: string;
  user_id: string | null;
  user_email: string;
  user_name: string;
  ip: string;
  action: string;
  label: string;
  summary: string;
  details: { lines?: string[]; count?: number; settings?: unknown } | null;
  doc_id: string | null;
  doc_name: string | null;
}

export interface ActivityGroup {
  key: string;
  userId: string | null;
  userName: string;
  docId: string | null;
  docName: string | null;
  /** newest first, as the page lists them */
  entries: ActivityEntry[];
  /** epoch ms of the first and last action */
  from: number;
  to: number;
  /** every address the stretch came from, usually one */
  ips: string[];
}

/** A pause this long starts a new stretch, even by the same person on the same drawing. */
export const GAP_MS = 20 * 60 * 1000;

export function displayName(e: Pick<ActivityEntry, 'user_name' | 'user_email'>): string {
  return e.user_name.trim() || e.user_email || 'უცნობი';
}

/** `rows` newest first, as the server returns them. */
export function groupActivity(rows: ActivityEntry[]): ActivityGroup[] {
  const groups: ActivityGroup[] = [];
  let cur: ActivityGroup | null = null;
  for (const r of rows) {
    const at = Date.parse(r.occurred_at);
    if (
      cur &&
      cur.userId === r.user_id &&
      cur.docId === r.doc_id &&
      cur.from - at <= GAP_MS
    ) {
      cur.entries.push(r);
      cur.from = at;
      if (r.ip && !cur.ips.includes(r.ip)) cur.ips.push(r.ip);
      continue;
    }
    cur = {
      key: `${r.id}`,
      userId: r.user_id,
      userName: displayName(r),
      docId: r.doc_id,
      docName: r.doc_name,
      entries: [r],
      from: at,
      to: at,
      ips: r.ip ? [r.ip] : [],
    };
    groups.push(cur);
  }
  return groups;
}

/** The verb of a stretch: exporting and signing in are not "editing". */
export function groupVerb(g: ActivityGroup): string {
  const kinds = new Set(g.entries.map((e) => e.action));
  if (kinds.size === 1) {
    const only = [...kinds][0];
    if (only === 'sign_in') return 'შევიდა სისტემაში';
    if (only === 'sign_out') return 'გავიდა სისტემიდან';
    if (only.startsWith('export_')) return 'გაიტანა ექსპორტი';
    if (only === 'switchDocument') return 'გახსნა ნახაზი';
  }
  return 'შეცვალა';
}

