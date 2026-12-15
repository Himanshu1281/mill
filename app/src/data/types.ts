export type SaudaType = 'truck' | 'ton' | 'bags';
export type BasisKey = 'qtl' | '50kg' | '88kg' | '89kg' | 'qtl1' | 'qtl2' | 'bag';

export interface Product { id: string; name: string; hsn: string; cat: string }
export interface Variant {
  id: string; p: string; name: string;
  /** bag weight in quintals (10 for a loose ton) */
  qtl: number; colour: string;
  /** bardana weight in quintals */
  bardana: number; tax: boolean; katte: number; unit: 'bag' | 'ton';
}
export interface Party {
  id: string; name: string; addr: string; gstin: string; loc: string; gst: number;
  /** katte rate override by bag weight, e.g. { '0.1': 10 } */
  katte: Record<string, number>;
  phone?: string; pan?: string; state?: string;
}
export interface Broker { id: string; name: string; phone: string; comm: string }
export interface SaudaItem { p: string; rate: number | string; basis: BasisKey }
export interface HistoryEntry { at: string; by: string; lines: string[] }
export interface SaudaFields {
  type: SaudaType; party: string; broker: string; qty: number | string;
  truckWt: number | string; truckUnit: 'ton' | 'quintal'; terms: 'Ex-Mill' | 'FOR';
  items: SaudaItem[]; loadBy: string; remark: string;
}
export interface Sauda extends SaudaFields {
  id: string; date: string; status: 'Open' | 'Cancelled' | 'Closed'; history: HistoryEntry[];
}
export type SchedStatus = 'Sauda not linked' | 'Waiting for approval' | 'Approved' | 'Rejected' | 'Dispatched';
export interface SchedItem { v: string; q: number | string; rate?: number | string }
export interface Schedule {
  id: string; party: string; sauda: string; broker: string; date: string; instr: string;
  status: SchedStatus; approvals: string[]; items: SchedItem[];
  log?: { at: string; t: string }[];
}
export interface DraftLine { v: string; sch: number | null; act: number | string; ov: number | string }
export interface DispatchDraft {
  party: string; sch: string; sauda: string; billTo: string; shipTo: string; truck: string; date: string;
  weight: number | string; frRate: number | string; adv: number | string; bal: number | string; gst: number | string;
  tcs: number | string; other: number | string; wa: boolean; tally: boolean; maker: string; checker: string;
  own: boolean; svc: { p: string; amt: number | string }[]; lines: DraftLine[];
}
export interface Dispatch {
  id: string; date: string; party: string; sch: string; truck: string; sauda: string;
  bags: number; weight: number; grand: number; draft: DispatchDraft;
}
export interface Approval {
  id: string; kind: 'Sauda edit' | 'Quantity variance'; sauda: string; ref?: string; from: string; at: string;
  status: 'Pending' | 'Approved' | 'Rejected' | 'Withdrawn'; reason?: string;
  changes?: SaudaFields | null; lines: string[];
}
export interface State {
  cats: string[]; products: Product[]; variants: Variant[]; parties: Party[]; brokers: Broker[];
  saudas: Sauda[]; schedules: Schedule[]; dispatches: Dispatch[]; approvals: Approval[];
  seq: { s: number; l: number; d: number; a: number };
}
