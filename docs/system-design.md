# Tetra Distribution: System & Workflow Design

How a single-warehouse, GST-registered FMCG distributor runs day to day, and how the software supports each step. Written from the operations manager's seat: every screen exists because a person needs it to move goods, money, or information.

---

## 1. Business model in one paragraph

We buy from manufacturers/suppliers, hold stock in one warehouse, and sell on credit or cash to retail shops (kirana, supermarkets, medical, horeca) through field salesmen who visit shops on fixed routes ("beats"). Orders are picked and packed in the warehouse, invoiced with GST, delivered by our vehicles, and paid for in cash/UPI/cheque, often days later. Profit depends on four things: **stock availability, order fill rate, on-time delivery, and collecting money on time.** The system is built around those four.

---

## 2. People and roles

| Role | Who | Main device | What they own |
|---|---|---|---|
| **Owner / Admin** | Proprietor, ops manager | Desktop | Masters, pricing, credit limits, approvals, users, reports |
| **Sales Manager** | Supervises salesmen | Desktop + phone | Beats, targets, order review, customer approval |
| **Salesman** | Field staff | Phone (PWA, offline) | Shop visits, orders, collections, new shop leads |
| **Warehouse / Inventory** | Storekeeper | Tablet / desktop | Goods inward, stock, adjustments, picking, packing |
| **Delivery** | Driver / delivery boy | Phone | Delivery confirmation, proof of delivery, cash on delivery, returns pickup |
| **Accounts** | Accountant | Desktop | Invoices, payments, ledger, GST reports, credit follow-up |

Small teams combine roles (owner = admin + accounts; storekeeper = inventory + packer). One login holds one role; admin sees everything.

**Segregation rules (fraud control)**
- A salesman cannot change price, GST rate, or credit limit, and cannot approve their own over-limit order.
- Stock changes only happen through documents (GRN, invoice, return, adjustment with reason), never by editing a number.
- Payments are recorded by the person who received the money and reconciled by accounts.
- Invoices are never deleted or edited after issue; mistakes are corrected with a credit note.

---

## 3. Master data

| Master | Key fields | Owner |
|---|---|---|
| **Company** | Legal name, GSTIN, state code, address, bank/UPI details, invoice prefix, FY start (1 Apr) | Admin |
| **Product** | SKU, name, brand, category, HSN, GST %, price (excl. GST), MRP, unit, case size, min order qty, barcode, image, active | Admin / Inventory |
| **Category / Brand** | Name, sort order | Inventory |
| **Customer (shop)** | Shop name, owner, phone, GSTIN (optional; B2B if present), state code, address, geo-pin, beat, salesman, credit limit, credit days, type, active/blocked | Created by salesman; reviewed by Sales Manager/Admin |
| **Beat (route)** | Name, day(s) of week, salesman, ordered list of shops | Sales Manager |
| **Supplier** | Name, GSTIN, state, contact, payment terms | Admin |
| **Vehicle** | Number, driver, capacity | Admin |
| **User** | Name, phone, role, active | Admin |

**Credit policy (manager's default)**
- Credit limit `0` = **cash/advance only**. Any order that would leave money owing goes to review.
- New shops start cash-only; after 3 clean orders the Sales Manager may grant a limit.
- Credit days default 7–15. An invoice past due + 7 days **blocks new credit orders** for that shop (cash orders still allowed).

---

## 4. Daily operating rhythm

| Time | Who | What happens | Screen |
|---|---|---|---|
| 08:00 | Sales Manager | Checks yesterday's sales, today's beats, overdue list | Admin dashboard |
| 08:30 | Warehouse | Receives supplier goods (GRN) | Inventory → Goods inward |
| 09:00–17:00 | Salesmen | Visit beat shops, take orders, collect payments, add new shops | Sales app |
| Continuous | Admin / Sales Mgr | Clear the *Needs review* queue | Orders board |
| 14:00 | Warehouse | Cut-off: confirmed orders batched into pick lists | Packing |
| 14:00–19:00 | Warehouse | Pick, pack, label boxes | Packing |
| 18:00–20:00 | Accounts | Invoice packed orders; e-way bills for consignments > ₹50,000 | Invoicing |
| 20:00 | Accounts | Cash handover from salesmen/drivers, reconcile | Collections |
| Next morning | Delivery | Load vehicle by route, deliver, collect proof of delivery and cash | Delivery app |
| Weekly | Warehouse | Cycle count (high-value SKUs weekly, all SKUs monthly) | Stock audit |
| Monthly | Accounts | GSTR-1 data, receivables ageing, salesman performance | Reports |

**Cut-off rule:** orders confirmed by 14:00 are delivered next morning; later orders the day after.

---

## 5. End-to-end order-to-cash flow

```
Salesman takes order ──► Server checks stock + credit + overdue
        │                          │
        │            all ok ───────┴─────── any check fails
        ▼                                         ▼
   PLACED (stock reserved)                NEEDS REVIEW (nothing reserved)
        │                                         │ Sales Mgr: approve / edit / split / reject
        ▼                                         ▼
   CONFIRMED ◄────────────────────────────────────┘
        │  (14:00 cut-off batch)
        ▼
   PICKING ──► PACKED (box count; short-picks released)
        │
        ▼
   INVOICED (GST invoice no., ledger debit, stock deducted)
        │
        ▼
   OUT FOR DELIVERY (trip: vehicle + driver + route)
        │
        ├──► DELIVERED (proof of delivery, COD collected)
        ├──► PARTIALLY DELIVERED (refused items → return + credit note)
        └──► FAILED (shop closed → back to warehouse, re-attempt)
        │
        ▼
   PAYMENT ──► ledger credit ──► invoice PAID / PART-PAID / OVERDUE
```

### Status rules

| Status | Stock effect | Moved by | Cancel allowed |
|---|---|---|---|
| `placed` | reserved += qty | System | Salesman (own), Admin |
| `needs_review` | none | System | Salesman (own), Admin |
| `confirmed` | reserved | Admin / Sales Mgr | Admin |
| `picking` | reserved | Warehouse | Admin |
| `packed` | reserved; short-picks released | Warehouse | Admin |
| `invoiced` | on_hand −= qty, reserved −= qty | Accounts / Admin | **No**: issue a credit note |
| `out_for_delivery` | none | Warehouse | No |
| `delivered` / `partially_delivered` / `failed` | returns added back on receipt | Delivery | No |
| `cancelled` | reservation released | per above | — |

Stock leaves the books at **invoice**, not at dispatch: the invoice is the legal sale document, and this prevents "invoiced but still in stock" mismatches.

---

## 6. Workflow details

### 6.1 Customer onboarding
1. Salesman adds the shop on the phone: name, owner, phone, address, GPS pin, GSTIN (if any), shop photo.
2. GSTIN is validated: format, and its first two digits must match the selected state.
3. Shop is created **active and cash-only**, assigned to the salesman and their beat.
4. Sales Manager reviews new shops weekly: confirms beat position, sets credit terms.

### 6.2 Beat planning and visits
- **Today's beat:** ordered shop list, each showing last order date, outstanding, overdue flag.
- **Visit outcome per shop:** order taken / no order (reason: enough stock, owner absent, closed, competitor, payment issue) / collection only.
- KPIs: visits ÷ planned, productive calls (orders) ÷ visits, lines per order.

### 6.3 Order capture (sales app, works offline)
1. Pick shop. The screen shows outstanding, available credit, overdue warning, and the last 3 orders with a **Repeat last order** button.
2. Catalog: search, category chips, "usually bought by this shop" first. Quantity in **cases or pieces** (case size from the product master).
3. Cart: GST preview (CGST+SGST same state, IGST other state), round-off, total, credit banner.
4. Place order. Offline orders are queued with a client id and synced later; retries never create duplicates.
5. The server is the source of truth: price, GST, stock and credit are recomputed there. The phone only previews.

**Automatic review triggers:**
- any line short on stock;
- order total > available credit, where available credit = limit − outstanding − open orders;
- shop has an invoice overdue by more than 7 days;
- new shop with an order > ₹10,000;
- any line qty > 5× the shop's usual.

### 6.4 Order review (Admin / Sales Manager)
- Queue of `needs_review` orders with the trigger reason shown.
- Actions: **Approve** (override; reason logged), **Edit qty / remove lines**, **Split** (ship available now, back-order the rest), **Reject** (reason sent to salesman).
- Approval reserves stock; if stock is still short, only the available qty can be confirmed.

### 6.5 Picking and packing
1. At cut-off, select confirmed orders, then **Generate pick list**: consolidated by product, sorted by rack/bin, plus a packing slip per order.
2. Picker marks each line picked or short. A short pick releases that reservation, records a reason, and recalculates the order total.
3. Pack: enter box count, print box labels (order no., shop, beat, box x of y).
4. Mark **Packed**; the order moves to the invoicing queue.

### 6.6 Invoicing
- One invoice per order. Gapless number per financial year: `INV/25-26/00001`.
- Contents: our GSTIN and address, buyer GSTIN (B2B) or name (B2C), place of supply, per line HSN/qty/rate/taxable/CGST+SGST or IGST, HSN summary, round-off, total in words, bank/UPI details, due date, terms.
- On issue: stock deducted, ledger **debit** posted, due date = invoice date + credit days.
- **E-way bill** if consignment value > ₹50,000 (number and vehicle stored). **E-invoice (IRN)** only once turnover > ₹5 Cr (future integration).
- Corrections after issue only via **credit note** (returns, rate difference) or **debit note**, each with its own number series.

### 6.7 Dispatch and delivery
1. Group invoiced orders by route into a **trip** (vehicle + driver). Trip sheet shows stops, boxes, and COD expected.
2. Driver's phone lists stops in route order. Each stop is one of:
   - **Delivered:** photo or signature as proof of delivery.
   - **Partial:** the driver picks the returned items and a reason: damaged, wrong item, refused, or expired.
   - **Failed:** the driver records a reason.
3. Cash/UPI collected at the stop is recorded as a payment.
4. Back at base, returned goods are counted in. Resaleable goods go back to stock; damaged ones go to the damaged bucket. A credit note is created for partial deliveries.
5. Trip closure compares expected and collected cash, and boxes out and back. Any mismatch is flagged to admin.

### 6.8 Collections and credit control
- Payments are recorded by the salesman, driver or accounts. Each has an amount, a mode (cash, UPI, cheque or bank) and a reference. It is allocated to invoices, oldest first by default.
- **Cheques** stay *pending* until cleared. A bounce reverses the credit and blocks credit for that shop.
- **Daily cash handover:** each collector's day total must be confirmed by accounts. Unconfirmed cash shows on the dashboard.
- **Ageing buckets:** 0–15, 16–30, 31–60, 60+ days. Salesmen see their own shops' overdue invoices on their beat.
- **Reminders:** a WhatsApp share of the customer statement (no paid API needed at first).

### 6.9 Returns and damages
- **Sales return** from a shop is inspected first. Resaleable goods go back to stock; damaged or expired goods go to the damaged bucket. A credit note is issued.
- **Warehouse damage/expiry:** adjustment with reason + photo; admin approval required above ₹1,000.
- **Purchase return** to supplier: debit note, stock out.

### 6.10 Purchasing and goods inward
1. The low-stock list (available < reorder level) prompts a **purchase order** to the supplier (optional in v1).
2. Goods arrive and are recorded on a **GRN**: supplier, bill no./date, and lines with qty, rate and GST. Stock goes up with movement type `purchase`.
3. Short, excess or damaged items against the bill are recorded on the GRN for supplier claims.
4. Supplier payables come later (v2).

### 6.11 Stock control
- Stock buckets: **on hand, reserved, available (= on hand − reserved), damaged.**
- Every change writes a movement row: type, qty, source document, user, time. Stock is never edited directly.
- **Cycle count:** the system proposes SKUs and the storekeeper enters physical qty. The variance is shown, and admin approves the adjustment.
- Reorder level per SKU drives the low-stock list. Batch/expiry tracking is optional later, for food, pharma and cosmetics.

---

## 7. Screens per role

**Salesman (phone, offline):** Home (today's beat, target vs achieved, orders, collections) · Beat shop list · Shop detail (outstanding, ledger, last orders, visit log) · New order · My orders · Record payment · Add shop · Sync status.

**Warehouse (tablet):** Stock (low / out / damaged filters) · Goods inward · Pick lists · Packing queue · Returns inward · Adjustments · Cycle count · Movement log · Products.

**Delivery (phone):** Today's trip · Stops in route order · Stop detail (deliver / partial / failed, proof, COD) · Trip closure.

**Accounts:** Invoicing queue · Invoices (PDF / print / share) · Credit & debit notes · Payments & cash handover · Ledger & statements · Ageing · GST reports.

**Admin / Sales Manager:** Dashboard · Orders board (kanban, realtime) · Review queue · Customers & credit · Beats · Products & prices · Users · Company settings · Reports.

---

## 8. Dashboards and KPIs

**Admin (today / month-to-date)**
- Sales value and order count vs the same period last month
- Orders by status (placed, needs review, packing, invoiced, out for delivery)
- **Fill rate** = qty invoiced ÷ qty ordered
- **On-time delivery %**
- Collections today; cash pending handover
- Receivables: total, overdue, 60+ days
- Low-stock and out-of-stock SKUs
- Top products, top shops, salesman leaderboard

**Salesman:** beat coverage %, productive calls %, lines per call, sales vs target, collections vs due, new shops.

**Warehouse:** same-day packed %, short-pick rate, stock accuracy (cycle-count variance), damage value.

---

## 9. Reports

| Report | Used for |
|---|---|
| Sales register (date, invoice, customer, taxable, GST, total) | Accounts, GST filing |
| **GSTR-1 data:** B2B invoice-wise, B2C by state & rate, HSN summary, credit notes | Monthly GST return |
| Sales by product / category / brand / salesman / beat / customer | Planning, incentives |
| Receivables ageing & customer statements | Credit control |
| Collections by collector & mode | Cash reconciliation |
| Stock summary & valuation | Inventory value |
| Stock movement ledger per SKU | Audit |
| Low stock / reorder | Purchasing |
| Returns & damages by reason | Quality, supplier claims |
| Fill rate & short-pick report | Service level |

All reports filter by date range and export to CSV/Excel.

---

## 10. Controls, audit and security

- Role-based access enforced in the **database** (row-level security), not only the UI.
- All money and stock changes go through server-side functions that validate role, ownership and state transitions.
- Audit trail on orders, prices, GST rates, credit limits and stock: who, when, old → new.
- Deactivating a user removes access immediately. Public signup is disabled; admin invites users.
- Daily database backups; invoice PDFs stored permanently.
- Gapless invoice numbering per FY; issued documents are never deleted.

---

## 11. Notifications

| Event | To | Channel |
|---|---|---|
| Order needs review | Sales Mgr / Admin | In-app, realtime |
| Order rejected / edited | Salesman | In-app |
| Order packed / invoiced | Salesman | In-app |
| Low stock | Inventory / Admin | Dashboard + daily digest |
| Invoice overdue | Salesman (on beat), Accounts | In-app; WhatsApp share to shop |
| Cash not handed over by 20:00 | Admin | In-app |
| Cheque bounced | Accounts, Salesman | In-app |

---

## 12. Build roadmap

| Phase | Scope | Status |
|---|---|---|
| 1 | Schema, roles, RLS, products, customers, credit ledger | Done |
| 2 | Salesman catalog, cart, GST, order placement, cancel | Done (security fixes pending) |
| 2.5 | Credit limit 0 = cash only, open-order exposure, overdue block, review reasons | Next |
| 3 | Orders board (realtime), review queue: approve / edit / split / reject | |
| 4 | Pick lists, packing, short picks, box labels | |
| 5 | GST invoice PDF, FY numbering, credit/debit notes, e-way bill no. | |
| 6 | Delivery trips, proof of delivery, COD, partial/failed delivery, returns inward | |
| 7 | Payments against invoices, cheque status, cash handover, ageing, WhatsApp statements | |
| 8 | GRN, adjustments with approval, cycle counts, damaged stock | |
| 9 | Beats, visit logging, targets, salesman KPIs | |
| 10 | Offline PWA (installable, queued orders), push notifications | |
| 11 | Reports, GSTR-1 export, dashboards | |
| Later | Purchase orders & payables, batch/expiry, schemes/discounts, e-invoice API, Tally export | |

New roles this design adds to the current code: **Sales Manager, Delivery, Accounts** (today only admin, salesman, inventory exist).

---

## 13. Open decisions

1. **Schemes / discounts:** any trade schemes (buy 10 get 1 free, % off a brand)? This affects invoice format and pricing.
2. **Batch / expiry tracking:** needed for any categories (food, pharma, cosmetics)?
3. **Delivery:** own vehicles only, or also transporters for out-of-town shops?
4. **Accounting export:** do you use Tally or another package that needs a daily export?
5. **Selling units:** cases only, pieces only, or both?
