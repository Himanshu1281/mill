/*
 * The contract between the app and the API (netlify/functions/api.mts).
 * Each list in State is a Firestore collection, one document per record, keyed by the record's id.
 * Categories and the number series (seq) live together in one document, meta/app.
 */

/** the State lists stored as collections */
export const COLLS = ['products', 'variants', 'parties', 'brokers', 'saudas', 'schedules', 'dispatches', 'approvals', 'svcBills', 'rates', 'companies', 'bills'] as const;
export type Coll = (typeof COLLS)[number];

export interface Seq { s: number; l: number; d: number; a: number; sv: number }

/** POST /api/sync: what changed since the app last loaded or saved */
export interface SyncBody {
  /** records added or changed, whole */
  put: Partial<Record<Coll, { id: string }[]>>;
  /** ids of records added since the last save: if one already exists on the server, someone else took that number first */
  created: Partial<Record<Coll, string[]>>;
  /** ids of records removed */
  del: Partial<Record<Coll, string[]>>;
  /** the whole category list, when it changed */
  cats?: string[];
  /** the number series, when they moved: the server keeps the higher of its own and these */
  seq?: Seq;
}

export interface SyncResult { ok: true; seq: Seq }
export interface SyncConflict { ok: false; conflict: string[] }

/** GET /api/state, or GET /api/state?since=<at> for only what changed since then.
    empty: nothing saved yet (a new database). at: the server's time of this read, to ask for changes since.
    partial: only records saved since `since` (and the categories and series); del: records deleted since then.
    me: who is asking (so the app needs one call on start). */
export interface StateResult<M = unknown> {
  empty: boolean; at: string; partial?: boolean; me?: M;
  state: Record<Coll, { id: string }[]> & { cats: string[]; seq: Seq };
  del?: Partial<Record<Coll, string[]>>;
}

/** a final dispatch can be corrected for this many hours after it was made final */
export const EDIT_HOURS = 6;
