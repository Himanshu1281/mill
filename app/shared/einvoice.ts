/*
 * E-invoice (IRN and signed QR code) and e-way bill of a Tax Invoice.
 * The rules, and the invoice in the government's own format (INV-01, version 1.1), shared by the app and the API.
 * One call registers the invoice on the portal and, when it is needed, makes its e-way bill too.
 */

/** an e-way bill is needed for a tax invoice over this amount (₹) */
export const EWAY_OVER = 50000;
/** an IRN needs a GST-registered buyer, and a company over ₹5 crore turnover (ticked in Company master; unset = yes) */
export const needsIrn = (b: { kind: string; co: { einv?: boolean } }, buyerGstin?: string) => b.kind === 'tax' && b.co.einv !== false && !!buyerGstin;
/** services have no goods to move, so no e-way bill */
export const needsEway = (b: { kind: string; total: number; svc?: string }) => b.kind === 'tax' && !b.svc && b.total > EWAY_OVER;
export const PIN_RE = /^[1-9]\d{5}$/;
/** the PIN code written in an address, if there is one */
export const pinIn = (addr?: string) => /(?:^|\D)([1-9]\d{2}\s?\d{3})(?!\d)/.exec(addr || '')?.[1].replace(/\s/g, '') || '';

/** POST /api/einvoice */
export interface EinvAsk { bill: string; pinFrom?: string; pinTo?: string; pinShip?: string; km?: number | string }
/** what the portal gave, as it is kept on the bill */
export interface EinvDone { irn: string; ack: string; ackAt: string; qr: string; eway?: string; ewayAt?: string; ewayTill?: string }

type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const r2 = (x: number) => Math.round(+(x * 100).toFixed(6)) / 100;
const dmy = (s: string) => String(s || '').split('-').reverse().join('/');
const UNIT: Record<string, string> = { 'Kt.': 'BAG', Ton: 'MTS', t: 'MTS', Qtl: 'QTL' };
const place = (x: R, pin: string) => {
  const addr = String(x.addr || '').replace(/\s+/g, ' ').trim();
  return { Gstin: x.gstin, LglNm: String(x.name || '').slice(0, 100), Addr1: addr.slice(0, 100), ...(addr.length > 100 ? { Addr2: addr.slice(100, 200) } : {}),
    Loc: String(x.loc || x.state || '').slice(0, 50), Pin: +pin, Stcd: String(x.gstin || '').slice(0, 2) };
};

/** the invoice in the portal's format, or (a string) what is missing */
export function einvPayload(b: R, buyer: R, ship: R, ask: EinvAsk) {
  if (b.kind !== 'tax') return 'Only a Tax Invoice is registered on the e-invoice portal';
  const co = b.co as R;
  if (!co?.gstin) return 'The company has no GSTIN. Add it in Company master';
  if (!buyer.gstin) return 'The buyer has no GSTIN, so this invoice does not get an IRN';
  const shipped = b.shipTo && b.shipTo !== b.party, way = needsEway(b as { kind: string; total: number; svc?: string });
  const pinFrom = ask.pinFrom || '', pinTo = ask.pinTo || '', pinShip = ask.pinShip || '';
  if (!PIN_RE.test(pinFrom)) return "Enter the mill's 6-digit PIN code";
  if (!PIN_RE.test(pinTo)) return "Enter the buyer's 6-digit PIN code";
  if (shipped && !PIN_RE.test(pinShip)) return "Enter the ship-to party's 6-digit PIN code";
  if (shipped && !ship.gstin) return 'The ship-to party has no GSTIN. Add it in Parties';
  const km = +(ask.km || 0);
  if (!(km >= 0 && km <= 4000)) return 'The distance should be between 0 and 4,000 km';
  if (String(b.no).length > 16) return `The invoice number ${b.no} is over 16 characters. Use a shorter prefix in Company master`;
  if (!String(co.addr || '').trim() || !String(buyer.addr || '').trim()) return `Add the address of ${String(co.addr || '').trim() ? buyer.name : co.name}`;
  const noHsn = (b.lines as R[]).find((l) => !/^\d{4,8}$/.test(String(l.hsn || '')));
  if (noHsn) return `${noHsn.name} has no ${noHsn.svc ? 'SAC code. Add it in Service master' : 'HSN code. Add it in Products & variants'}`;
  const inter = String(co.gstin).slice(0, 2) !== String(buyer.gstin).slice(0, 2);
  const items = (b.lines as R[]).map((l, i) => {
    const half = r2((l.amt * l.g) / 200), igst = inter ? r2((l.amt * l.g) / 100) : 0, cgst = inter ? 0 : half;
    return { SlNo: String(i + 1), PrdDesc: String(l.name).slice(0, 300), IsServc: l.svc ? 'Y' : 'N', HsnCd: String(l.hsn), Qty: l.qty, Unit: UNIT[l.unit] || 'OTH', UnitPrice: l.rate,
      TotAmt: l.amt, Discount: 0, AssAmt: l.amt, GstRt: l.g, IgstAmt: igst, CgstAmt: cgst, SgstAmt: cgst, TotItemVal: r2(l.amt + igst + cgst * 2) };
  });
  return {
    Version: '1.1',
    TranDtls: { TaxSch: 'GST', SupTyp: 'B2B', RegRev: 'N' },
    DocDtls: { Typ: 'INV', No: String(b.no), Dt: dmy(b.date) },
    SellerDtls: place({ ...co, loc: co.loc || b.co.state }, pinFrom),
    BuyerDtls: { ...place(buyer, pinTo), Pos: String(buyer.gstin).slice(0, 2) },
    ...(shipped ? { ShipDtls: place(ship, pinShip) } : {}),
    ItemList: items,
    ValDtls: { AssVal: b.taxable, IgstVal: b.igst, CgstVal: b.cgst, SgstVal: b.sgst, OthChrg: r2((b.tcs || 0) + (b.other || 0)), RndOffAmt: b.round, TotInvVal: b.total },
    ...(way ? { EwbDtls: { TransMode: '1', Distance: km, VehNo: String(b.vehicle || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase(), VehType: 'R',
      ...(b.bilty ? { TransDocNo: String(b.bilty).slice(0, 15), TransDocDt: dmy(b.date) } : {}) } } : {}),
  };
}

/** the portal's answer: the numbers, or (a string) why it said no */
export function einvReply(x: unknown): EinvDone | string {
  const o = ((Array.isArray(x) ? x[0] : x) || {}) as R, a = (o.govt_response || o) as R;
  if (a.Irn && a.SignedQRCode) return { irn: String(a.Irn), ack: String(a.AckNo ?? ''), ackAt: String(a.AckDt ?? ''), qr: String(a.SignedQRCode),
    ...(a.EwbNo ? { eway: String(a.EwbNo), ewayAt: String(a.EwbDt ?? ''), ewayTill: String(a.EwbValidTill ?? '') } : {}) };
  const why = (Array.isArray(a.ErrorDetails) ? a.ErrorDetails : []).map((e: R) => e.error_message || e.ErrorMessage).filter(Boolean).join('; ');
  return `The portal did not accept the invoice${why ? `: ${why}` : ''}`;
}
