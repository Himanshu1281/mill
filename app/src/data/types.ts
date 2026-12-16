export type SaudaType = 'truck' | 'ton' | 'bags';
export type BasisKey = 'qtl' | '50kg' | '49kg' | '48kg' | '45kg' | '44kg' | '88kg' | '89kg' | 'qtl1' | 'qtl2';

export interface Product { id: string; name: string; hsn: string; cat: string }
export interface Variant {
  id: string; p: string; name: string;
  /** bag weight in quintals (10 for a loose ton) */
  qtl: number; colour: string;
  /** bardana weight in quintals */
  bardana: number; tax: boolean; katte: number; unit: 'bag' | 'ton';
  /** a bag made of small packs, e.g. 5 packs of 10 kg: the katte rate is added per pack */
  packs?: number; packQtl?: number;
}
export interface Place { addr: string; loc: string; state: string }
export interface Party {
  id: string; name: string; addr: string; gstin: string; loc: string; gst: number;
  /** katte rate override by bag weight, e.g. { '0.1': 10 } */
  katte: Record<string, number>;
  phone?: string; pan?: string; state?: string;
  /** the name used day to day; the official (GST) name stays on bills */
  nick?: string; phone2?: string; phone3?: string;
  contact?: string; contactPh?: string; accountant?: string; accountantPh?: string;
  /** proprietor or partners, so TDS can be traced to the firm */
  owners?: string;
  /** payment due in days; cash discount % if paid within cdDays */
  payDays?: number | ''; cd?: number | ''; cdDays?: number | '';
  panStatus?: string; places?: Place[];
}
export interface Broker {
  id: string; name: string; phone: string; comm: string;
  phone2?: string; phone3?: string; addr?: string; aadhaar?: string; pan?: string;
  /** commission as a % of the bill or a ₹ amount per bag */
  commType?: '%' | 'bag'; commVal?: number | '';
  /** sauda numbers for this broker: prefix and next number, e.g. RK-101 */
  series?: string; next?: number;
}
export interface SaudaItem { p: string; rate: number | string; basis: BasisKey }
/** a sample sent with the sauda: its own item, quantity and rate (₹ a bag or pack); it does not reduce the sauda balance */
export interface SaudaSample { v: string; q: number | string; rate: number | string }
export interface HistoryEntry { at: string; by: string; lines: string[] }
export interface SaudaFields {
  type: SaudaType; party: string; broker: string; qty: number | string;
  truckWt: number | string; truckUnit: 'ton' | 'quintal'; terms: 'Ex-Mill' | 'FOR';
  items: SaudaItem[]; loadBy: string; remark: string;
  /** by-bags saudas: the weight of one bag in kg (sauda balance goes down by weight) */
  bagKg?: number | string;
  samples?: SaudaSample[];
}
export interface Sauda extends SaudaFields {
  id: string; date: string; status: 'Open' | 'Cancelled' | 'Closed'; history: HistoryEntry[];
  /** a new sauda waits for approval, but work on it is not blocked */
  approved?: boolean | 'rejected';
}
export type SchedStatus = 'Sauda not linked' | 'Waiting for approval' | 'Approved' | 'Rejected' | 'Dispatched';
export interface SchedItem { v: string; q: number | string; rate?: number | string; /** a sample item of the sauda */ smp?: boolean }
export interface Schedule {
  id: string; party: string; sauda: string; broker: string; date: string; instr: string;
  status: SchedStatus; approvals: string[]; items: SchedItem[];
  log?: { at: string; t: string }[];
}
export interface DraftLine {
  v: string; sch: number | null; act: number | string; ov: number | string;
  /** the sauda this line is lifted from (its rate, and its balance goes down); the schedule it came from */
  sd?: string; from?: string;
  /** the variant as it was when this dispatch was saved, kept once the variant is later changed */
  snap?: Variant;
  /** a sample item: its rate comes from the sauda's sample, and it does not reduce the sauda balance */
  smp?: boolean;
}
export type WaTo = 'Party' | 'Broker' | 'Admin group';
export interface WaSend { to: WaTo; at: string }
export interface DispatchDraft {
  party: string;
  /** the loading schedules going in this truck: any number, each from a sauda of the same party */
  schs: string[];
  /** the sauda, when there is no schedule (entered directly) */
  sauda: string;
  /** a second loading schedule in the same truck (another sauda of the same party) */
  billTo: string; shipTo: string; truck: string; date: string;
  weight: number | string; frRate: number | string; adv: number | string; bal: number | string; gst: number | string;
  tcs: number | string; other: number | string; wa: boolean; tally: boolean; maker: string; checker: string;
  own: boolean;
  /** who to send the summary to on WhatsApp when it is saved */
  waTo?: WaTo[];
  /** cash discount, copied from the party when the dispatch is saved; afterwards only an admin changes it */
  cdPct?: number; cdDays?: number;
  /** set when an admin changed the CD while making the dispatch: what changed and why */
  cdNote?: string;
  svc: { p: string; amt: number | string }[]; lines: DraftLine[];
}
export interface Dispatch {
  id: string; date: string; party: string; sch: string; truck: string; sauda: string;
  bags: number; weight: number; grand: number; draft: DispatchDraft;
  /** Draft: saved but not final, changes nothing yet. Final: deducted from the sauda. */
  state?: 'Draft' | 'Final';
  /** when it was made final (ms), for the 6-hour edit window */
  finalAt?: number;
  wa?: WaSend[]; edits?: { at: string; t: string }[];
}
export interface Approval {
  id: string; kind: 'New sauda' | 'Sauda edit' | 'Quantity variance' | 'Product edit' | 'Variant edit'; sauda: string; ref?: string; from: string; at: string;
  /** product or variant edit: what changes once approved */
  master?: { id: string; set: Partial<Product> | Partial<Variant> };
  status: 'Pending' | 'Approved' | 'Rejected' | 'Withdrawn'; reason?: string;
  changes?: SaudaFields | null; lines: string[];
}
export interface State {
  cats: string[]; products: Product[]; variants: Variant[]; parties: Party[]; brokers: Broker[];
  saudas: Sauda[]; schedules: Schedule[]; dispatches: Dispatch[]; approvals: Approval[];
  seq: { s: number; l: number; d: number; a: number };
}
