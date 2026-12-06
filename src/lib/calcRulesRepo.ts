import { EMPTY_RULES, normalizeCalcRules, type CalcRules } from './calcRules';
import { isConfigured, requireSupabase } from './supabase';

/**
 * Where the დათვლა rules are kept (2026-12-06): one row for the whole company
 * in `calc_rules` (migration 0017), so a rule set on one computer counts on
 * every one, and a copy in this browser so they hold offline and in the
 * solo build. Before 0017 is run the rules stay in this browser only, and the
 * window says so.
 */

const KEY = 'kubi.calcRules.v1';

export function readLocalRules(): CalcRules {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? normalizeCalcRules(JSON.parse(raw)) : EMPTY_RULES;
  } catch {
    return EMPTY_RULES;
  }
}

export function writeLocalRules(rules: CalcRules): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(rules));
  } catch {
    // Storage full or blocked: the rules still hold for this session.
  }
}

/** True once the server has said there is no calc_rules table yet. */
let tableMissing = false;
export const calcRulesServerMissing = () => tableMissing;

const missing = (message: string) => /calc_rules|PGRST205|does not exist|schema cache/i.test(message);

/** The company's rules from the server; null with no server, or no table yet. */
export async function fetchServerRules(): Promise<CalcRules | null> {
  if (!isConfigured) return null;
  const { data, error } = await requireSupabase().from('calc_rules').select('rules').eq('id', 1).maybeSingle();
  if (error) {
    if (missing(error.message)) {
      tableMissing = true;
      return null;
    }
    throw new Error(error.message);
  }
  tableMissing = false;
  return normalizeCalcRules((data as { rules?: unknown } | null)?.rules ?? {});
}

/** Saves the rules for everyone. Says where they landed. */
export async function saveServerRules(rules: CalcRules): Promise<'server' | 'local'> {
  writeLocalRules(rules);
  if (!isConfigured || tableMissing) return 'local';
  const { error } = await requireSupabase().from('calc_rules').upsert({ id: 1, rules });
  if (error) {
    if (missing(error.message)) {
      tableMissing = true;
      return 'local';
    }
    throw new Error(error.message);
  }
  return 'server';
}
