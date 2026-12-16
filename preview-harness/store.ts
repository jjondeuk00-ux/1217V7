type Row = Record<string, any>;
type Predicate = (row: Row) => boolean;
export const DATA_KEY = 'kkojip-preview:data:v1';
export const FILE_KEY = 'kkojip-preview:files:v1';

export function readLocal<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback; }
  catch { return fallback; }
}

const ok = (data: any = null, count: number | null = null) => ({ data, error: null, count });
const fail = (message: string, code = 'MOCK_ERROR') => ({ data: null, error: { message, code }, count: null });
const eq = (a: any, b: any) => a == null || b == null ? a == null && b == null : String(a) === String(b);
const split = (input: string) => {
  const result: string[] = [];
  let depth = 0, quoted = false, start = 0;
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (c === '"' && input[i - 1] !== '\\') quoted = !quoted;
    if (quoted) continue;
    if (c === '(' || c === '{') depth++;
    else if (c === ')' || c === '}') depth--;
    else if (c === ',' && depth === 0) { result.push(input.slice(start, i).trim()); start = i + 1; }
  }
  return [...result, input.slice(start).trim()].filter(Boolean);
};
const literal = (s: string): any => s === 'null' ? null : s === 'true' ? true : s === 'false' ? false : s.replace(/^"(.*)"$/, '$1');
const get = (row: Row, column: string) => column.replace(/->>?/g, '.').split('.').reduce((value, key) => value?.[key], row as any);
const compare = (a: any, b: any) => (typeof a === 'number' && b != null && b !== '' ? a - Number(b) : a < b ? -1 : a > b ? 1 : 0);
const contains = (value: any, part: any): boolean => Array.isArray(part)
  ? Array.isArray(value) && part.every((p) => value.some((v) => contains(v, p)))
  : part !== null && typeof part === 'object'
    ? value != null && Object.entries(part).every(([k, p]) => contains(value[k], p))
    : eq(value, part);
function test(a: any, op: string, b: any): boolean {
  switch (op) {
    case 'eq': return eq(a, b);
    case 'neq': return a != null && b != null && !eq(a, b);
    case 'is': return b === null ? a == null : eq(a, b);
    case 'in': return a != null && (Array.isArray(b) ? b : split(String(b).slice(1, -1)).map(literal)).some((v: any) => eq(a, v));
    case 'gt': return a != null && compare(a, b) > 0;
    case 'gte': return a != null && compare(a, b) >= 0;
    case 'lt': return a != null && compare(a, b) < 0;
    case 'lte': return a != null && compare(a, b) <= 0;
    case 'like': case 'ilike': return a != null && new RegExp(`^${String(b).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.')}$`, op === 'ilike' ? 'is' : 's').test(String(a));
    case 'cs': case 'contains': return contains(a, typeof b === 'string' && b.startsWith('{') ? split(b.slice(1, -1)).map(literal) : b);
    default: return false;
  }
}
function expression(input: string): Predicate {
  const group = /^(and|or)\((.*)\)$/.exec(input);
  if (group) {
    const branches = split(group[2]).map(expression);
    return (row) => group[1] === 'and' ? branches.every((p) => p(row)) : branches.some((p) => p(row));
  }
  const match = /^([^.]*)\.(not\.)?([^.]+)\.(.*)$/.exec(input);
  if (!match) return () => false;
  return (row) => Boolean(match[2]) !== test(get(row, match[1]), match[3], literal(match[4]));
}

const defaults: Record<string, Row> = {
  notes: { fields: {}, causes: [], image_urls: [], wrong_count: 0, review_count: 0, pass: false },
  assignments: { owner_id: 'demo', done: false, status: null, progress: null },
  vocabulary: { learned: false, attempt_count: 0, wrong_count: 0, reviewed_at: null, folder_id: null, enriched: false },
  vocab_folders: { parent_id: null, sort_order: 0 },
  board_posts: { author_id: 'demo', is_notice: false, image_urls: [], image_url: null, status: 'active', board_type: 'question' },
  board_comments: { author_id: 'demo', parent_id: null, ai_generated: false, image_urls: [] },
  consult_requests: { student_id: 'demo', status: 'open', chosen_mentor_id: null, room_id: null },
  consult_offers: { mentor_id: 'demo' },
  market_purchases: { buyer_id: 'demo', status: 'active', opened_at: null },
};
const own = new Set(['notes', 'assignments', 'vocabulary', 'vocab_folders', 'vocab_quiz_sessions', 'sentences', 'user_points', 'push_subscriptions', 'my_exams', 'exam_scores']);
const keys: Record<string, string> = { vocab_progress: 'user_id,vocab_id', user_points: 'user_id', chat_reads: 'room_id,user_id', market_purchases: 'buyer_id,item_id', consult_payments: 'request_id', daily_quiz_progress: 'user_id,quiz_date' };
const id = () => globalThis.crypto?.randomUUID?.() ?? `mock-${Date.now()}-${Math.random().toString(36).slice(2)}`;
export function createStore(seed: Record<string, any>) {
  const data: Record<string, Row[]> = Object.fromEntries(Object.entries(seed).map(([table, value]) => [
    table, (Array.isArray(value) ? value : value == null ? [] : [value]).map((row) => ({
      ...(own.has(table) ? { user_id: 'demo' } : {}), ...defaults[table], ...row,
    })),
  ]));
  const dirty = readLocal<Record<string, Row[]>>(DATA_KEY, {});
  Object.assign(data, dirty);
  const rows = (table: string) => data[table] ?? [];
  const listeners = new Set<{ table?: string; event?: string; filter?: string; callback: (event: any) => void }>();
  function write(table: string, next: Row[], events: { eventType: string; new: Row; old: Row }[] = []) {
    const patch = { ...readLocal<Record<string, Row[]>>(DATA_KEY, {}), [table]: next };
    localStorage.setItem(DATA_KEY, JSON.stringify(patch));
    dirty[table] = next;
    data[table] = next;
    for (const event of events) queueMicrotask(() => {
      for (const l of listeners) {
        if (l.table && l.table !== table || l.event && l.event !== '*' && l.event !== event.eventType) continue;
        const [col, filter] = (l.filter || '').split('=');
        if (filter && !expression(`${col}.${filter}`)(event.eventType === 'DELETE' ? event.old : event.new)) continue;
        l.callback({ ...event, table, schema: 'public' });
      }
    });
  }
  function channel() {
    const entries: Array<typeof listeners extends Set<infer Entry> ? Entry : never> = [];
    const instance = {
      on: (_type: string, options: any, callback: (event: any) => void) => { entries.push({ ...options, callback }); return instance; },
      subscribe: () => { entries.forEach((e) => listeners.add(e)); return instance; },
      unsubscribe: () => { entries.forEach((e) => listeners.delete(e)); },
    };
    return instance;
  }
  function project(row: Row, columns: string): Row {
    const result: Row = {};
    for (const part of split(columns)) {
      if (part === '*') { Object.assign(result, row); continue; }
      const nested = /^(?:(\w+):)?(\w+)(?:![^(]+)?\((.*)\)$/.exec(part);
      if (nested) {
        const [, alias, table, selection] = nested;
        const fk = table === 'market_items' ? 'item_id' : `${table.replace(/s$/, '')}_id`;
        const linked = rows(table).find((v) => v.id === row[fk]) ?? row[table];
        result[alias ?? table] = Array.isArray(linked) ? linked.map((v) => project(v, selection)) : linked ? project(linked, selection) : null;
        continue;
      }
      const [a, b] = part.split(':');
      result[a] = get(row, b ?? a) ?? null;
    }
    return result;
  }
  function query(table: string): any {
    const filters: Predicate[] = [], ordering: [string, any][] = [];
    let operation = 'read', payload: Row | Row[] = {}, conflict = '', ignore = false;
    let columns = '*', returns = false, count = false, head = false;
    let start = 0, end = Infinity, cardinality = '';
    let executed: Promise<any> | undefined;
    const b: any = {
      select(c = '*', options: any = {}) { columns = c; returns = true; count = !!options.count; head = !!options.head; return b; },
      insert(value: Row | Row[]) { operation = 'insert'; payload = value; return b; },
      update(value: Row) { operation = 'update'; payload = value; return b; },
      upsert(value: Row | Row[], options: any = {}) { operation = 'upsert'; payload = value; conflict = options.onConflict || keys[table] || 'id'; ignore = !!options.ignoreDuplicates; return b; },
      delete() { operation = 'delete'; return b; },
      filter(col: string, op: string, val: any) { filters.push((r) => test(get(r, col), op, val)); return b; },
      not(col: string, op: string, val: any) { filters.push((r) => !test(get(r, col), op, val)); return b; },
      match(values: Row) { Object.entries(values).forEach(([col, val]) => b.eq(col, val)); return b; },
      or(input: string) { filters.push(expression(`or(${input})`)); return b; },
      order(col: string, opts: any = {}) { ordering.push([col, opts]); return b; },
      limit(n: number) { end = start + Math.max(0, n); return b; },
      range(from: number, to: number) { start = from; end = to + 1; return b; },
      single() { cardinality = 'single'; return b; },
      maybeSingle() { cardinality = 'maybeSingle'; return b; },
      abortSignal() { return b; },
      then(resolve: any, reject: any) { return (executed ??= Promise.resolve().then(run)).then(resolve, reject); },
    };
    for (const op of ['eq', 'neq', 'in', 'gt', 'gte', 'lt', 'lte', 'like', 'ilike', 'is', 'contains']) {
      b[op] = (col: string, val: any) => b.filter(col, op, val);
    }
    function run() {
      try {
        const all = rows(table), matches = (r: Row) => filters.every((predicate) => predicate(r));
        let output = all.filter(matches);
        const events: { eventType: string; new: Row; old: Row }[] = [];
        if (operation === 'insert' || operation === 'upsert') {
          const next = [...all];
          output = [];
          for (const input of Array.isArray(payload) ? payload : [payload]) {
            const index = operation === 'upsert' ? next.findIndex((r) => conflict.split(',').every((c) => input[c] != null && eq(r[c], input[c]))) : -1;
            if (index >= 0 && ignore) continue;
            const old = index >= 0 ? next[index] : {};
            const row = index >= 0 ? { ...old, ...input } : {
              id: id(), created_at: new Date().toISOString(), ...(own.has(table) ? { user_id: 'demo' } : {}),
              ...defaults[table], ...input,
            };
            if (index >= 0) next[index] = row; else next.push(row);
            events.push({ eventType: index >= 0 ? 'UPDATE' : 'INSERT', new: row, old });
            output.push(row);
          }
          write(table, next, events);
          if (table === 'consult_requests' && output.length) {
            const offers = output.map((request) => ({ id: id(), request_id: request.id, mentor_id: request.target_mentor_id || 'm1', created_at: new Date().toISOString() }));
            write('consult_offers', [...rows('consult_offers'), ...offers]);
          }
        } else if (operation === 'update') {
          output = [];
          const next = all.map((old) => {
            if (!matches(old)) return old;
            const row = { ...old, ...payload };
            output.push(row); events.push({ eventType: 'UPDATE', new: row, old }); return row;
          });
          write(table, next, events);
        } else if (operation === 'delete') {
          write(table, all.filter((r) => !matches(r)), output.map((old) => ({ eventType: 'DELETE', new: {}, old })));
        }
        if (ordering.length) output.sort((a, b) => {
          for (const [col, opts] of ordering) {
            const av = get(a, col), bv = get(b, col), asc = opts.ascending !== false;
            if (av == null || bv == null) {
              if (av == null && bv == null) continue;
              return (av == null) === (opts.nullsFirst ?? !asc) ? -1 : 1;
            }
            const comparison = compare(av, bv);
            if (comparison) return Math.sign(comparison) * (asc ? 1 : -1);
          }
          return 0;
        });
        const total = count ? output.length : null;
        if (head || operation !== 'read' && !returns) return ok(null, total);
        const list = output.slice(start, end).map((r) => project(r, columns));
        if (!cardinality) return ok(list, total);
        if (list.length > 1 || cardinality === 'single' && list.length === 0) return fail('Expected exactly one row', 'PGRST116');
        return ok(list[0] ?? null, total);
      } catch (error) { return fail(error instanceof Error ? error.message : String(error)); }
    }
    return b;
  }
  return { data, rows, write, query, channel };
}

const svg = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="80"><rect width="160" height="80" fill="#eee8f7"/><text x="14" y="44">Preview sample</text></svg>');
export function storage(bucket: string) {
  const key = (path: string) => `${bucket}/${path}`;
  const url = (path: string) => readLocal<Record<string, string>>(FILE_KEY, {})[key(path)] ?? svg;
  return {
    async upload(path: string, file: Blob, options?: { upsert?: boolean }) {
      try {
        const files = readLocal<Record<string, string>>(FILE_KEY, {});
        if (files[key(path)] && !options?.upsert) return fail('File already exists', '409');
        files[key(path)] = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(file);
        });
        localStorage.setItem(FILE_KEY, JSON.stringify({ ...readLocal(FILE_KEY, {}), [key(path)]: files[key(path)] }));
        return ok({ path, fullPath: key(path) });
      } catch (error) { return fail(String(error)); }
    },
    getPublicUrl: (path: string) => ({ data: { publicUrl: url(path) } }),
    createSignedUrl: async (path: string) => ok({ signedUrl: url(path) }),
    createSignedUrls: async (paths: string[]) => ok(paths.map((path) => ({ path, signedUrl: url(path), error: null }))),
    download: async (path: string) => ok(await (await fetch(url(path))).blob()),
    async remove(paths: string[]) {
      try {
        const files = readLocal<Record<string, string>>(FILE_KEY, {});
        for (const path of paths) delete files[key(path)];
        localStorage.setItem(FILE_KEY, JSON.stringify(files));
        return ok(paths.map((name) => ({ name })));
      } catch (error) { return fail(String(error)); }
    },
  };
}
