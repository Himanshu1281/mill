# Mill Software – Sales Module Requirements

Sources:
- Kickoff meeting, 14 Dec 2026 (Kushagra Agarwal, Rao Yadav, Sagar Goel): full Fireflies transcript.
- Handwritten notebook pages (two sets): field lists for Sauda, Loading Details and Dispatch Summary.
- Filled sample dispatch sheet (Goyal Store Loni, truck …CT/2206, 13.11.2026).

Scope of this phase: the **Sales module**: Product Master → Sauda (booking) → Loading Schedule → Dispatch Summary → Bill.
We are adapting the existing mill software we showed in the demo. Other modules will be covered in a later meeting.

## 0. Review of the prototype, 15 Dec 2026 (internal, Kushagra + Zryth)

What was approved: masters (products with variants, Chokar, new category), parties, brokers with commission, the sauda screen (Truck / Ton / Bags, party and broker drop-downs, rate-basis drop-down), the dispatch calculation (bill-to / ship-to, freight, maker / checker, WhatsApp and Tally flags).

What must change before the client demo:
1. **Quantity in tons.** A sauda is booked in its own terms (5 trucks / 100 quintal / 1 000 bags), but the final quantity is always shown **in tons** as a calculation: booked, lifted and balance.
2. **Sauda edit with approval.** An Edit sauda button is needed, including at the loading-schedule step. If the sauda picked at loading doesn't match (other item, other rate or quantity), the user edits the sauda there; the edit goes for **approval** and takes effect only once approved. Keep a **history of sauda changes**.
3. **Schedule follows the sauda.** On picking a sauda, show its ID and its quantities (booked / lifted / balance), and pre-fill one item row per product in the sauda. "Add item" must offer the sauda's other products, not repeat the same one. The selected sauda must not reset while items are being added.
4. **Reports in the client's format.** Starting with the dispatch summary sheet layout, plus sauda register, loading register and approval / change log.
5. **Cancel / remove.** Every add form needs a Cancel. Wrong entries must be removable.
6. **General UI polish.**
7. Flow to show end to end: booking dashboard → schedule → dispatch summary → Tally connector.

Next: final demo the same day, shared with the client; client feedback call the next day; a second round of fixes and feedback; then lock. About 50–60 % of the requirements have been gathered so far.

---

```
Sauda (Booking)  ──►  Loading Schedule  ──►  Dispatch Summary  ──►  Bill / Tally / WhatsApp
   Sauda is optional at Schedule; Schedule is optional at Dispatch.
   Dispatch is the final step: everything must be linked and complete there.
```

---

## 1. Masters

### 1.1 Product master (primary product + variants)
- [ ] **Primary (base) product**, e.g. Atta: name, **HSN code**, category.
- [ ] **Secondary product = variant (packing)** of the base, e.g. Atta 50 kg, 10 kg, 5 kg, 26 kg.
- [ ] Variant fields:
  - name
  - **bag colour** (variants are told apart by bag colour)
  - **bag weight**: net weight in quintal, e.g. 0.49 / 0.50 / 0.10 / 0.05. Pulled automatically into dispatch, never typed by hand.
  - **bardana weight**
  - taxable / non-taxable and **GST %**
  - **location-wise price** (existing Locations tab)
  - **katte rate** default (see §6)
- [ ] Variant price formula (offset ±, multiplier, divisor) from a base variant. The client will confirm after seeing the software; otherwise we build from their Excel product sheet.
- [ ] Special items:
  - **Maida Loose**: separate item, sold by **ton**, goes in bulkers.
  - **Chokar**: rate is per quintal + 1 kg (or + 2 kg), i.e. bag weight included.
- [ ] Products: Atta, Maida, Suji, Dalia, wheat products (Maida Ist, MPM, Rawa, Chakki Atta, Chakki Atta AF, Mill Atta, Tandoori Atta, Chokar on the sample sheet). Full list comes from Sagar's product sheet.
- [ ] **Services** such as Grinding: added at **billing**, not at sauda.

### 1.2 Categories
- [ ] We configure the initial categories from the client's list (the previous client used Flour / Besan / …; this client has different ones, e.g. Suji).
- [ ] Users can create and edit categories later.

### 1.3 Party master
- [ ] Party name, address, GST details.
- [ ] Bill-to and Ship-to can be different parties or addresses (head office billed, goods shipped elsewhere; same as in Tally).
- [ ] **GST rate option** on the party (or on the sauda): % applied to taxable items.
- [ ] **Party-level katte rate** override (see §6).
- [ ] Location / region (Dehradun, Delhi, Rudrapur…): sauda conditions differ by location.

### 1.4 Broker master (new module)
- [ ] Create, edit and list brokers. Fields will come from the detail sheet Rao is sharing.
- [ ] A sauda can be booked **by broker** or **directly by party**.

---

## 2. Sauda (deal booking)

| # | Field | Rules |
|---|---|---|
| 1 | Sauda type | **Radio button: Truck / Quintal (Ton) / Bags** |
| 2 | Party | |
| 3 | Quantity | One **total** quantity for the sauda, not per product. Truck → no. of trucks; Ton/Quintal → tons; Bags → total bags (e.g. multi-location companies buy by bag) |
| 4 | Approx. weight per truck (gaadi) | **Only when Truck is selected**, e.g. 15–20 t. Unit selectable: quintal or ton |
| 5 | Freight terms | **Ex-Mill** (our responsibility ends at the mill) or **FOR** (delivered to party) |
| 6 | Broker | From broker master; optional for direct party saudas |
| 7 | Item-wise rates | Multiple items. **Only base category rates** are entered, manually, each with its **rate basis**: per quintal / 50 kg / 88 kg / 89 kg, or per bag. Chokar: quintal + 1 kg or a direct bag rate (e.g. a 49 kg sauda) |
| 8 | Loading condition | **Date**: all goods to be lifted by this date |
| 9 | Remark | Any other conditions |
| – | Sauda no. and date | Auto-generated |

Rules
- [ ] Variant rates are **not shown** at sauda time. They are calculated from the base rate at loading and billing.
- [ ] **Ex-Mill sauda → freight fields are locked at billing**, so freight can't be entered by mistake.
- [ ] Sauda balance: the actual bags/weight loaded are **deducted from the sauda quantity** at each loading.
- [ ] **Alert** when the loading date is near or passed ("lift your goods or the sauda will be cancelled").
- [ ] Booked, lifted and balance always also shown **in tons**. Truck = trucks × approx. weight. Bags = estimated from bag weight until loaded; actual from loaded weight.
- [ ] Sauda list on the dashboard.
- [ ] **Edit sauda** from the sauda list and from the loading schedule. Every edit after booking is **subject to approval** and takes effect only once approved. Each change is kept in a history: who, when, old → new.

---

## 3. Loading Details (Scheduling)

| # | Field | Rules |
|---|---|---|
| 1 | Party name | Selecting a party lists that party's open saudas |
| 2 | Sauda | **Optional.** Example: the party calls in the morning for a loading and the sauda is made by afternoon. The loading is recorded now and the sauda linked later |
| 3 | Broker | Taken from the sauda and **locked**. Editable only when no sauda is selected |
| 4 | Item-wise details | Pre-filled with one row per product in the selected sauda. Product variant (e.g. Atta 50) + **no. of bags, always bag-wise**. Exception: Maida Loose in **tons**. Rate column optional (Sagar: "can be given, not required") |
| 5 | Loading date | Date the truck must leave |
| 6 | Loading instruction | Free text, e.g. "load atta first, then suji" |

Controls
- [ ] **Item not in sauda** (e.g. sauda for atta, loading maida): warn the user and ask them to verify the rate. They must use **"Update sauda"** first; the change is **subject to approval** and takes effect only once approved. Notify the approver.
- [ ] **Quantity variance**: up to **5 %** above the sauda quantity is allowed. Above that: alert "Need approval – total quantity exceeds sauda quantity", and notify for approval.
- [ ] A schedule without a sauda **cannot be processed further** until a sauda is linked (at the latest on the dispatch summary).

---

## 4. Dispatch Summary

### 4.1 Header
| # | Field | Rules |
|---|---|---|
| 1 | Party name | |
| 2 | Loading schedule | **Optional.** Select it if one exists; otherwise enter details directly |
| 3 | Broker | From schedule or sauda; same rules as above |
| 4 | Sauda selection | Auto-filled if the schedule has a sauda, otherwise **select it here** (mandatory by this step) |
| 5 | Bill-to / Ship-to | Party or address; Ship-to can be "SAME" |
| 6 | Truck no. | The truck we send from the mill |
| 7 | Freight total rate | Per quintal (₹95 on the sample) |
| 8 | Freight advance | Advance paid to the transporter (freight head, not a bill advance) |
| 9 | Freight balance | Amount withheld (~10 %) until proof of delivery |
| – | Freight to pay | Amount the **party pays the trucker** on our behalf, so it is deducted from the bill |
| 11 | GST rate | Party level, shown on the summary (2.5 on the sample) |
| 12–13 | Sauda no. and sauda date | |
| – | Date, weight (truck weight) | From the sample sheet |

### 4.2 Freight formulas
- Freight total = weight (qtl) × freight total rate → 170 × 95 = **16 150**.
- **To pay = freight total − advance − balance** → 16 150 − 0 − 1 500 = **14 650** ✔ (matches the sample).
- Per-quintal to-pay rate = to pay ÷ total loaded weight → 14 650 / 171.03 = **85.66**.
- Freight to pay per bag = 85.66 × bag weight → 0.49 qtl bag = **41.97**.
- Freight is **locked for Ex-Mill** saudas.
- Maida Loose and other cases where we pay the freight ourselves: to pay = 0 (show full advance + balance).
- Freight Excel with all formulas to be shared by Sagar/Rao; check against it.

### 4.3 Item grid
| Column | Rule / formula (checked against the sample) |
|---|---|
| Particulars | Item variant |
| Bag weight | From variant master |
| Katte | **Scheduled bags (from schedule) vs actual bags loaded (entered)** |
| Sauda rate | Picked from the sauda (base category rate, in its rate basis) |
| Rate / unit | Sauda rate converted to this bag's weight, + katte rate for small packs. Examples: 1691 × 0.49/0.50 = **1657.18**; (1611 + 10) × 10/50 = **324.20** |
| Rate with GST | Taxable items only: rate/unit × (1 + GST %). Example: 324.20 × 1.025 = **332.31** |
| Freight to pay | Per bag, see §4.2 |
| Net (ex-mill) rate | Rate (with GST if applicable) − freight per bag. Example: 1657.18 − 41.97 = **1615.21** |
| Amount | Actual katte × net rate. Example: 20 × 1615.21 = **32 304.20** |

- [ ] Same item can appear on several rows.
- [ ] Totals: total katte, **total weight** (Σ katte × bag weight = 171.03 qtl).

### 4.4 Footer
- [ ] Total amount (before freight): ₹5 52 727.76; less freight to pay ₹14 650 = **Bill amount ₹5 38 077.76**.
- [ ] Total (Σ amounts), TCS, Round off, Other, **Grand total** (₹5 38 077.00).
- [ ] **Bill amount must match the summary total** (only rounding differences allowed); show a warning if not.
- [ ] Status flags: **Sauda no. linked, WhatsApp sent, Tally entry done**.
- [ ] Maker and Checked-by (maker / checker sign-off).
- [ ] Print / PDF in the same layout; send on WhatsApp.

---

## 5. GST and billing
- [ ] GST % set on the item (taxable items only), with a party/sauda-level option as Rao described. Calculated as a percentage and **added into "Rate with GST"**.
- [ ] Only taxable items get GST (on the sample, only the 10 kg and 5 kg packs).
- [ ] TCS on the bill.
- [ ] Grinding and other services added at billing.
- [ ] Tally: at least a "Tally entry done" flag. Export or integration to be decided.

---

## 6. Katte rate (small-pack add-on)
- [ ] Extra rate added for small packs: **10 kg, 5 kg, 26 kg** variants. On the sample sheet: **A10 = ₹10, A5 = ₹8**.
- [ ] Varies by party / region (e.g. some parties +7, some +8, some +9).
- [ ] Set at **product (variant) level** as the default and at **party level** as an override. **Party level takes priority**; if it is not set, the item-level value is used.
- [ ] **Not at broker level** (Sagar's decision).

---

## 6A. Reports (in the client's own formats)
- [ ] **Dispatch summary sheet**: same layout as the client's Excel (header, item grid, totals, Sauda no. / WhatsApp / Tally, maker and checker signs), ready to print / PDF.
- [ ] **Sauda register**: booked / lifted / balance in tons, lift-by date, status.
- [ ] **Loading register**: schedules by date with status.
- [ ] **Approval and sauda change log**.
- [ ] More formats to be collected from the client.

## 7. Alerts, approvals and WhatsApp
- [ ] Approval workflow:
  - sauda update / item not in sauda
  - quantity variance above 5 %
  - the change takes effect only after approval
- [ ] Alerts and notifications:
  - loading date near or passed
  - approval requests and results
  - over-variance
- [ ] **WhatsApp messages from the software.** The client must give a **new number with no chat history**, because connecting it to the WhatsApp API wipes old messages.

---

## 8. Inputs awaited from the client

| Item | Owner |
|---|---|
| Product sheet: variants, bag weights, rate basis, katte rates | Sagar Goel |
| Category list | Sagar Goel |
| Sauda booking flow sheet | Sagar Goel / Narendra (shared on the group) |
| Broker list and broker detail fields | Rao Yadav / Sagar Goel |
| Variant price formula (or Excel to copy) | Sagar Goel, after getting software access |
| Dispatch summary Excel with all formulas, incl. freight | Sagar Goel / Rao Yadav |
| Loading schedule field list | Rao Yadav (received) |
| New WhatsApp number | Sagar Goel |

## 9. Our next steps
- [ ] Give Sagar access to the demo software.
- [ ] Add the "By Truck" option to the existing order register.
- [ ] Build the broker module.
- [ ] Add rate-unit selection to sauda rates.
- [ ] Add loading and variance alerts.
- [ ] Add the "Update sauda" + approval flow.
- [ ] Add the scheduled vs actual columns on dispatch.
- [ ] Add GST calculation.
- [ ] Add party-level katte rate.
- [ ] Write up the three modules (Sauda, Schedule, Dispatch) and review them with the team.
- [ ] Schedule the next meeting to cover the remaining modules.

## 10. Questions still open
1. **Rate basis conversion:** the sample's "Sauda rate" behaves like a per-50 kg rate. Confirm the conversion when the sauda is per quintal or per 88 kg.
2. **Weight for freight:** freight total uses the truck weight (170) and to-pay per quintal uses the loaded weight (171.03). Is that right?
3. **Sauda rate edits:** some sauda rates were struck out by hand on the sample (2796.38 → 1571). Can the rate be edited at dispatch, and does that need approval?
4. **GST source:** item level vs party/sauda level — which wins?
5. **Balance freight:** is it always ~10 %, or entered by hand?
6. **"At last":** item 14 on the dispatch note page is unfinished. What was meant?
7. **Approvers:** who approves, and through which channel (in app / WhatsApp)?
8. **Multiple saudas:** can one dispatch cover several saudas or schedules?
9. **Tally:** export file, direct integration, or just a flag?
