export type SaudaType = 'truck' | 'ton' | 'bags';
export type BasisKey = 'qtl' | '50kg' | '49kg' | '48kg' | '45kg' | '44kg' | '88kg' | '89kg' | 'qtl1' | 'qtl2';

export interface Product {
  id: string; name: string; hsn: string; cat: string;
  /** services only: the usual amount (a unit rate, or a fixed amount), changeable on the bill; how they are billed (a quantity × rate, or a fixed amount) and their GST % */
  svcUnit?: string; svcTax?: number | string; svcRate?: number | string;
}
export interface Variant {
  id: string; p: string; name: string;
  /** the name printed on bills, e.g. MAIDA IST 49 KG (required; the variant name is the one used day to day) */
  bill?: string;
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
export interface HistoryEntry { at: string; by: string; lines: string[] }
export interface SaudaFields {
  type: SaudaType; party: string; broker: string; qty: number | string;
  truckWt: number | string; truckUnit: 'ton' | 'quintal'; terms: 'Ex-Mill' | 'FOR';
  items: SaudaItem[]; loadBy: string; remark: string;
  /** by-bags saudas: the weight of one bag in kg (sauda balance goes down by weight) */
  bagKg?: number | string;
  /** the sauda date (today by default, can be changed) and the party's purchase-order number (optional) */
  date?: string; po?: string;
  /** who booked the sauda (a name; there are no logins yet) */
  by?: string;
}
export interface Sauda extends SaudaFields {
  id: string; date: string; status: 'Open' | 'Cancelled' | 'Closed'; history: HistoryEntry[];
  /** a new sauda waits for approval, but work on it is not blocked */
  approved?: boolean | 'rejected';
  /** sent on WhatsApp */
  wa?: WaSend[];
}
export type SchedStatus = 'Sauda not linked' | 'Waiting for approval' | 'Approved' | 'Rejected' | 'Dispatched';
export interface SchedItem { v: string; q: number | string; rate?: number | string }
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
  /** a sample sent with this dispatch: its rate (₹ a bag or pack) is typed in ov; it does not reduce the sauda balance */
  smp?: boolean;
  /** changes made to this line on the dispatch (rate or quantity), with who made them */
  eds?: { at: string; by: string; t: string }[];
}
export type WaTo = 'Party' | 'Broker' | 'Admin group';
export interface WaSend { to: WaTo; at: string }
export interface DispatchDraft {
  party: string;
  /** sender's name at the top of the dispatch summary; empty means the mill's name */
  sender?: string | null;
  /** the party's purchase order number(s), comma separated, and the ASN number (optional); both go on the bill */
  po?: string; asn?: string;
  /** the loading schedules going in this truck: any number, each from a sauda of the same party */
  schs: string[];
  /** driver of the truck (optional); the phone goes in the party's WhatsApp message */
  driver?: string; driverPh?: string;
  /** freight to be added to the bill: the party won't pay the driver, so we pay and add it (an amount, ₹) */
  frAddAmt?: number | string;
  /** bill and tax invoice numbers come from billing (a later step); kept only for older records */
  billNo?: string; taxNo?: string;
  /** the sauda, when there is no schedule (entered directly) */
  sauda: string;
  /** a second loading schedule in the same truck (another sauda of the same party) */
  billTo: string; shipTo: string; truck: string; date: string;
  weight: number | string; frRate: number | string; adv: number | string; bal: number | string; gst: number | string;
  tcs: number | string; other: number | string; wa: boolean; /** old: dispatches no longer go to Tally (only bills will) */ tally?: boolean; maker: string; checker: string;
  own: boolean;
  /** who to send the summary to on WhatsApp when it is saved */
  waTo?: WaTo[];
  /** cash discount, copied from the party when the dispatch is saved; afterwards only an admin changes it */
  cdPct?: number; cdDays?: number;
  /** set when an admin changed the CD while making the dispatch: what changed and why */
  cdNote?: string;
  /** 2: rates and freight are rounded to 2 decimals, as Tally does. Not set on dispatches saved before 28-12-2026: they keep 3, so their totals don't change */
  dp?: 2;
  svc: { p: string; amt: number | string }[]; lines: DraftLine[];
}
export interface Dispatch {
  id: string; date: string; party: string; sch: string; truck: string; sauda: string;
  bags: number; weight: number; grand: number; draft: DispatchDraft;
  /** when it was first saved (ms) */
  created?: number;
  /** Draft: saved but not final, changes nothing yet. Final: deducted from the sauda. */
  state?: 'Draft' | 'Final' | 'Cancelled';
  /** an admin's cancel: when, who, why; a cancelled dispatch gives its bags back to the sauda */
  cancelled?: { at: string; by: string; why: string };
  /** when it was made final (ms), for the 6-hour edit window */
  finalAt?: number;
  wa?: WaSend[]; edits?: { at: string; t: string }[];
}
export interface Approval {
  id: string; kind: 'New sauda' | 'Sauda edit' | 'Quantity variance' | 'Product edit' | 'Variant edit' | 'Sauda close' | 'Dispatch edit' | 'Dispatch cancel'; sauda: string; ref?: string; from: string; at: string;
  /** Sauda close: what the sauda becomes once approved, and the login that asked (they can't approve it themselves) */
  close?: 'Cancelled' | 'Closed'; fromLogin?: string;
  /** product or variant edit: what changes once approved */
  master?: { id: string; set: Partial<Product> | Partial<Variant> };
  status: 'Pending' | 'Approved' | 'Rejected' | 'Withdrawn'; reason?: string;
  changes?: SaudaFields | null; lines: string[];
}
/** a bill for services (e.g. grinding), made apart from the dispatch */
export interface ServiceBill {
  id: string; date: string; party: string; remark: string;
  /** who the bill is made out to and where the work goes; empty: the party. shipTo 'SAME': same as bill to */
  billTo?: string; shipTo?: string;
  /** name and GST % are kept as billed, so later edits in Service master don't change old bills */
  lines: { p: string; q: number | string; rate: number | string; name?: string; g?: number }[];
  /** TCS added to the bill (optional): an amount in ₹, or a % of the amount with GST */
  tcs?: number | string; tcsType?: 'amt' | '%';
  wa?: WaSend[];
}
/** One day's rate of a base product at one location (Rate Card). The latest on or before a day is the rate in force. */
export interface RateEntry {
  id: string; date: string; loc: string; p: string; rate: number; basis: BasisKey;
  /** who set it and when (ms) */
  by: string; at: number;
}
/** A company the mill bills from (2–3 of them): its details, bank, number series, declarations, logo and signature fill the bill. */
export interface Company {
  id: string; name: string; addr: string; gstin: string; state: string; pan: string;
  cin?: string; fssai?: string; email?: string; phone?: string; iso?: string;
  bankHolder?: string; bankName?: string; bankAcc?: string; bankIfsc?: string;
  /** number series: prefix and the starting number for the financial year it was set in (startFy); every other year starts at 1 */
  taxPrefix: string; taxStart: number; supPrefix: string; supStart: number; startFy: string;
  declTax?: string; declSupply?: string; terms?: string; court?: string;
  /** PIN code of the address, for e-way bills; turnover over ₹5 crore: every tax invoice to a registered party needs an IRN (unset = yes) */
  pin?: string; einv?: boolean;
  /** PNG / JPG as a data URL, shown on the bill */
  logo?: string; sign?: string;
}
export interface BillLine { name: string; hsn: string; qty: number; unit: string; qtl: number; rate: number; amt: number; g: number;
  /** sold loose (by weight): the alternative unit is kg */
  loose?: boolean;
  /** a service: no weight; without a unit it is a fixed amount */
  svc?: boolean }
/** A Tax Invoice (taxable items) or Bill of Supply (non-taxable items), made from a final dispatch or a service bill. */
export interface Bill {
  id: string; kind: 'tax' | 'supply'; no: string; fy: string; n: number;
  /** what it was made from: a dispatch, or a service bill (dispatch is then empty) */
  company: string; dispatch: string; svc?: string; date: string;
  /** buyer (bill to) and consignee (ship to): party ids */
  party: string; shipTo: string;
  vehicle: string; bilty?: string; pay: string; dest: string; po?: string; asn?: string;
  /** e-way bill: number, when it was made and until when it is valid (as the portal gives them) */
  eway?: string; ewayAt?: string; ewayTill?: string;
  /** e-invoice: IRN, acknowledgement no. and date, and the signed QR code's text */
  irn?: string; ack?: string; ackAt?: string; qr?: string;
  /** for the e-way bill: PIN codes of the mill, the buyer and the ship-to party, and the distance (km; 0 = the portal works it out) */
  pinFrom?: string; pinTo?: string; pinShip?: string; km?: number;
  lines: BillLine[];
  taxable: number; igst: number; cgst: number; sgst: number; tcs: number;
  /** other charges typed on the dispatch */
  other?: number;
  round: number; total: number;
  /** the company's details as billed, so a later change in the company master doesn't change this bill */
  co: Omit<Company, 'logo' | 'sign'>;
  showSign: boolean; at: string; by: string;
}
export interface State {
  cats: string[]; products: Product[]; variants: Variant[]; parties: Party[]; brokers: Broker[];
  saudas: Sauda[]; schedules: Schedule[]; dispatches: Dispatch[]; approvals: Approval[]; svcBills: ServiceBill[]; rates: RateEntry[];
  companies: Company[]; bills: Bill[];
  seq: { s: number; l: number; d: number; a: number; sv: number };
}
