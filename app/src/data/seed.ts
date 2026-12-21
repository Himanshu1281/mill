import { addDays, today } from '../lib/format';
import type { State } from './types';

/* Sample data. Resets on refresh; the live system will load this from the backend. */
const MORE_PARTIES: [string, string, string][] = [
  ['Agarwal Kirana Store', 'Delhi NCR', 'Shahdara, Delhi'], ['Annapurna Traders', 'Haridwar', 'Jwalapur, Haridwar'],
  ['Bharat Provision Store', 'Roorkee', 'Civil Lines, Roorkee'], ['Choudhary General Store', 'Meerut', 'Abu Lane, Meerut'],
  ['Durga Flour Agency', 'Haldwani', 'Nainital Road, Haldwani'], ['Gupta & Sons', 'Delhi NCR', 'Mandoli, Delhi'],
  ['Jain Grain Merchants', 'Muzaffarnagar', 'Mandi, Muzaffarnagar'], ['Kashyap Stores', 'Rishikesh', 'Dehradun Road, Rishikesh'],
  ['Laxmi Bhandar', 'Kashipur', 'Station Road, Kashipur'], ['Mittal Trading Co.', 'Saharanpur', 'Court Road, Saharanpur'],
  ['Om Sai Traders', 'Delhi NCR', 'Khora, Ghaziabad'], ['Pandey Kirana', 'Rudrapur', 'Gandhi Park, Rudrapur'],
  ['Rawat Departmental Store', 'Dehradun', 'Prem Nagar, Dehradun'], ['Shree Balaji Foods', 'Meerut', 'Partapur, Meerut'],
  ['Singhal Atta Agency', 'Haridwar', 'Ranipur More, Haridwar'], ['Tyagi Provisions', 'Muzaffarnagar', 'Khatauli, Muzaffarnagar'],
  ['Verma Wholesale', 'Haldwani', 'Kaladhungi Road, Haldwani'], ['Yadav Brothers', 'Kashipur', 'Ramnagar Road, Kashipur'],
];

export const seed = (): State => ({
  cats: ['Atta', 'Maida', 'Suji / Rawa', 'Dalia', 'Chokar', 'Services'],
  products: [
    { id: 'P1', name: 'Chakki Atta', hsn: '1101', cat: 'Atta' }, { id: 'P2', name: 'Mill Atta', hsn: '1101', cat: 'Atta' },
    { id: 'P3', name: 'Tandoori Atta', hsn: '1101', cat: 'Atta' }, { id: 'P4', name: 'Maida', hsn: '1101', cat: 'Maida' },
    { id: 'P5', name: 'Rawa', hsn: '1103', cat: 'Suji / Rawa' }, { id: 'P6', name: 'Suji', hsn: '1103', cat: 'Suji / Rawa' },
    { id: 'P7', name: 'Dalia', hsn: '1104', cat: 'Dalia' }, { id: 'P8', name: 'Chokar', hsn: '2302', cat: 'Chokar' },
    { id: 'P10', name: 'Superfine Maida', hsn: '1101', cat: 'Maida' }, { id: 'P9', name: 'Grinding', hsn: '9988', cat: 'Services', svcUnit: 'qtl', svcTax: 5, svcRate: 50 },
  ],
  variants: [
    { id: 'V1', p: 'P1', name: 'Chakki Atta 49 kg', bill: 'CHAKKI ATTA 49 KG', qtl: 0.49, colour: 'Orange', bardana: 0.0015, tax: false, katte: 0, unit: 'bag' },
    { id: 'V2', p: 'P1', name: 'Chakki Atta 10 kg', bill: 'CHAKKI ATTA 10 KG', qtl: 0.1, colour: 'Orange', bardana: 0.0005, tax: true, katte: 9, unit: 'bag' },
    { id: 'V3', p: 'P1', name: 'Chakki Atta AF 49 kg', bill: 'CHAKKI ATTA AF 49 KG', qtl: 0.49, colour: 'Green', bardana: 0.0015, tax: false, katte: 0, unit: 'bag' },
    { id: 'V4', p: 'P2', name: 'Mill Atta 49 kg', bill: 'MILL ATTA 49 KG', qtl: 0.49, colour: 'Blue', bardana: 0.0015, tax: false, katte: 0, unit: 'bag' },
    { id: 'V5', p: 'P3', name: 'Tandoori Atta 49 kg', bill: 'TANDOORI ATTA 49 KG', qtl: 0.49, colour: 'Red', bardana: 0.0015, tax: false, katte: 0, unit: 'bag' },
    { id: 'V6', p: 'P4', name: 'Maida Ist 49 kg', bill: 'MAIDA IST 49 KG', qtl: 0.49, colour: 'White', bardana: 0.0015, tax: false, katte: 0, unit: 'bag' },
    { id: 'V7', p: 'P4', name: 'MPM 49 kg', bill: 'MPM 49 KG', qtl: 0.49, colour: 'Yellow', bardana: 0.0015, tax: false, katte: 0, unit: 'bag' },
    { id: 'V8', p: 'P4', name: 'Maida Loose', bill: 'MAIDA LOOSE', qtl: 10, colour: '—', bardana: 0, tax: false, katte: 0, unit: 'ton' },
    { id: 'V9', p: 'P5', name: 'Rawa 49 kg', bill: 'RAWA 49 KG', qtl: 0.49, colour: 'Brown', bardana: 0.0015, tax: false, katte: 0, unit: 'bag' },
    { id: 'V10', p: 'P6', name: 'Suji 49 kg', bill: 'SUJI 49 KG', qtl: 0.49, colour: 'Brown', bardana: 0.0015, tax: false, katte: 0, unit: 'bag' },
    { id: 'V11', p: 'P7', name: 'Dalia 5 kg', bill: 'DALIA 5 KG', qtl: 0.05, colour: 'Pink', bardana: 0.0003, tax: true, katte: 7, unit: 'bag' },
    { id: 'V12', p: 'P8', name: 'Chokar 49 kg', bill: 'CHOKAR 49 KG', qtl: 0.49, colour: 'Jute', bardana: 0.0015, tax: false, katte: 0, unit: 'bag' },
    /* sizes from the client's dispatch summary Excel */
    { id: 'V13', p: 'P4', name: 'Maida Ist 50 kg', bill: 'MAIDA IST 50 KG', qtl: 0.5, colour: 'White', bardana: 0.0015, tax: false, katte: 0, unit: 'bag' },
    { id: 'V14', p: 'P1', name: 'Chakki Atta 5 kg', bill: 'CHAKKI ATTA 5 KG', qtl: 0.05, colour: 'Orange', bardana: 0.0003, tax: true, katte: 8, unit: 'bag' },
    { id: 'V15', p: 'P4', name: 'Maida Ist 44 kg', bill: 'MAIDA IST 44 KG', qtl: 0.44, colour: 'White', bardana: 0.0015, tax: false, katte: 0, unit: 'bag' },
    { id: 'V16', p: 'P4', name: 'MPM 50 kg', bill: 'MPM 50 KG', qtl: 0.5, colour: 'Yellow', bardana: 0.0015, tax: false, katte: 0, unit: 'bag' },
    { id: 'V17', p: 'P5', name: 'Rawa 50 kg', bill: 'RAWA 50 KG', qtl: 0.5, colour: 'Brown', bardana: 0.0015, tax: false, katte: 0, unit: 'bag' },
    { id: 'V18', p: 'P6', name: 'Suji 50 kg', bill: 'SUJI 50 KG', qtl: 0.5, colour: 'Brown', bardana: 0.0015, tax: false, katte: 0, unit: 'bag' },
    { id: 'V19', p: 'P1', name: 'Chakki Atta 50 kg', bill: 'CHAKKI ATTA 50 KG', qtl: 0.5, colour: 'Orange', bardana: 0.0015, tax: false, katte: 0, unit: 'bag' },
    { id: 'V20', p: 'P2', name: 'Mill Atta 50 kg', bill: 'MILL ATTA 50 KG', qtl: 0.5, colour: 'Blue', bardana: 0.0015, tax: false, katte: 0, unit: 'bag' },
    { id: 'V21', p: 'P3', name: 'Tandoori Atta 44 kg', bill: 'TANDOORI ATTA 44 KG', qtl: 0.44, colour: 'Red', bardana: 0.0015, tax: false, katte: 0, unit: 'bag' },
    { id: 'V22', p: 'P7', name: 'Dalia 50 kg', bill: 'DALIA 50 KG', qtl: 0.5, colour: 'Pink', bardana: 0.0015, tax: false, katte: 0, unit: 'bag' },
    /* a 50 kg bag made of small packs: katte is added per pack */
    { id: 'V23', p: 'P10', name: 'Superfine Maida A (5 × 10 kg)', bill: 'SUPERFINE MAIDA A (5 × 10 KG)', qtl: 0.5, colour: 'White', bardana: 0.0015, tax: true, katte: 10, unit: 'bag', packs: 5, packQtl: 0.1 },
    { id: 'V24', p: 'P10', name: 'Superfine Maida B (10 × 5 kg)', bill: 'SUPERFINE MAIDA B (10 × 5 KG)', qtl: 0.5, colour: 'White', bardana: 0.0015, tax: true, katte: 8, unit: 'bag', packs: 10, packQtl: 0.05 },
  ],
  parties: [
    { id: 'C1', name: 'Goyal Store Loni', nick: 'Goyal Loni', addr: 'Loni, Ghaziabad', gstin: '09ABCDE1234F1Z5', loc: 'Delhi NCR', gst: 2.5, katte: { '0.1': 10, '0.05': 8 },
      phone: '9800000031', contact: 'Ramesh Goyal', contactPh: '9800000032', accountant: 'Sunil', accountantPh: '9800000033', owners: 'Ramesh Goyal (proprietor)',
      payDays: 15, cd: 1.5, cdDays: 7, places: [{ addr: 'Godown, Tronica City', loc: 'Delhi NCR', state: 'Uttar Pradesh' }] },
    { id: 'C2', name: 'Sharma Foods', addr: 'Rajpur Road, Dehradun', gstin: '05FGHIJ5678K1Z2', loc: 'Dehradun', gst: 2.5, katte: {}, payDays: 30, cd: 1, cdDays: 10 },
    { id: 'C3', name: 'Bansal Traders', addr: 'Kichha Road, Rudrapur', gstin: '05KLMNO9012P1Z8', loc: 'Rudrapur', gst: 2.5, katte: { '0.1': 7 } },
    ...MORE_PARTIES.map(([name, loc, addr], i) => ({ id: 'C' + (10 + i), name, addr, gstin: '', loc, gst: 2.5, katte: {} })),
  ],
  brokers: [
    { id: 'B1', name: 'R.K. Brokers', phone: '9800000010', comm: '₹2 / bag', commType: 'bag', commVal: 2, addr: 'Mandi Road, Meerut', series: 'RK', next: 101 },
    { id: 'B2', name: 'Mehta & Sons', phone: '9800000022', comm: '0.5%', commType: '%', commVal: 0.5 },
  ],
  saudas: [
    {
      id: 'S-1043', by: 'Sales desk', date: addDays(-12), party: 'C1', broker: 'B1', type: 'bags', qty: 1000, truckWt: '', truckUnit: 'ton', terms: 'FOR', status: 'Open',
      items: [{ p: 'P5', rate: 1691, basis: '50kg' }, { p: 'P6', rate: 1691, basis: '50kg' }, { p: 'P1', rate: 1571, basis: '50kg' },
        { p: 'P2', rate: 1611, basis: '50kg' }, { p: 'P3', rate: 1651, basis: '50kg' }, { p: 'P7', rate: 1643, basis: '50kg' }],
      loadBy: addDays(5), remark: 'Rates fixed till loading date.', history: [], bagKg: 50,
    },
    {
      id: 'S-1044', by: 'Office', date: addDays(-20), party: 'C2', broker: 'B2', type: 'truck', qty: 5, truckWt: 17, truckUnit: 'ton', terms: 'Ex-Mill', status: 'Open',
      items: [{ p: 'P1', rate: 2980, basis: '88kg' }, { p: 'P4', rate: 3150, basis: 'qtl' }], loadBy: addDays(-2), remark: '', history: [],
    },
    {
      id: 'S-1045', by: 'Sales desk', date: addDays(-3), party: 'C3', broker: '', type: 'ton', qty: 25, truckWt: '', truckUnit: 'ton', terms: 'FOR', status: 'Open',
      items: [{ p: 'P4', rate: 3120, basis: 'qtl' }, { p: 'P8', rate: 2150, basis: 'qtl1' }], loadBy: addDays(10), remark: 'Direct party sauda, no broker.', history: [],
    },
    {
      id: 'S-1046', by: 'Office', date: addDays(-4), party: 'C1', broker: 'B1', type: 'bags', qty: 1000, bagKg: 49, truckWt: '', truckUnit: 'ton', terms: 'FOR', status: 'Open',
      items: [{ p: 'P4', rate: 1620, basis: '50kg' }, { p: 'P5', rate: 1650, basis: '50kg' }, { p: 'P1', rate: 2670, basis: '89kg' }],
      loadBy: addDays(8), remark: 'Rates as in your dispatch summary Excel.', history: [],
    },
  ],
  schedules: [
    {
      id: 'L-0412', party: 'C1', sauda: 'S-1043', broker: 'B1', date: addDays(-1), instr: 'Load Chakki Atta first, then Suji and Rawa. Dalia packs on top.', status: 'Approved', approvals: [],
      items: [{ v: 'V9', q: 20 }, { v: 'V10', q: 5 }, { v: 'V1', q: 170 }, { v: 'V2', q: 400 }, { v: 'V11', q: 200 }, { v: 'V4', q: 30 }, { v: 'V5', q: 20 }],
    },
    { id: 'L-0413', party: 'C3', sauda: '', broker: '', date: addDays(1), instr: 'Phone order this morning; sauda to be linked.', status: 'Sauda not linked', approvals: [], items: [{ v: 'V8', q: 12 }] },
    { id: 'L-0414', party: 'C1', sauda: 'S-1043', broker: 'B1', date: today(), instr: '', status: 'Approved', approvals: [], items: [{ v: 'V1', q: 100 }, { v: 'V4', q: 50 }] },
    { id: 'L-0415', party: 'C1', sauda: 'S-1046', broker: 'B1', date: addDays(-1), instr: 'Truck UK06 CB 7977, as in the Excel.', status: 'Approved', approvals: [],
      items: [{ v: 'V6', q: 100 }, { v: 'V13', q: 50 }, { v: 'V9', q: 70 }, { v: 'V2', q: 100 }, { v: 'V14', q: 100 }] },
  ],
  dispatches: [],
  approvals: [{ id: 'A-07', kind: 'Sauda edit', sauda: 'S-1044', from: 'Sauda list', at: addDays(-1), status: 'Pending', changes: null, lines: ['Rate: Chakki Atta ₹2,980 → ₹2,950 per 88 kg'] }],
  svcBills: [],
  rates: [],
  companies: [],
  bills: [],
  seq: { s: 1047, l: 416, d: 101, a: 8, sv: 1 },
});
