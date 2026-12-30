# Avena Quotation System — Angular Offline PWA (Local File Edition)

A browser-based quotation, costing and proforma-invoice system for **AVENA AGRO FOODS PRIVATE LIMITED**.

## Shipment documents in v3.1

In **Orders & shipments**, open an order, enter each shipment’s quantity and references, and select **Save order**. Open **Commercial Invoice** or **Packing List** on the relevant shipment. Each pair has a stable suffix such as S01 or S02. The packing list references its matching invoice. The invoice uses the agreed unit price and shipment weight. Check calculated package counts, tare and volume against actual loading before issue.

Each document can be finalized and printed separately. The first final copy locks the shipment quantity and buyer PO for the pair. Later tracking updates affect drafts only. Each final copy retains the shipment details and date at issue. The order history and JSON backup include these records.

## Orders and shipments in v3.0

Open an accepted Final quotation in Preview and choose **Convert to sales order**. Use **Orders & shipments** to find an order by buyer, PO, booking, vessel, container or bill of lading. The order keeps its original quotation revision. Previous orders start as Confirmed.

Set a delivery target and production stage. Add a shipment and check the values copied from the quotation. For partial shipments, reduce the first quantity and add another shipment for the balance. Record actual departure, arrival and delivery in sequence, then select **Save order**. Dates and locations are manual. Overdue indicators use the device's local date. Order history and shipment information travel with the JSON backup.

The quotation preview covers the full quoted quantity. Use the shipment links for partial consignments. Reprints of archived records use saved data with the current template. Retain issued PDFs for exact copies. Check buyer instructions, bank requirements, customs rules and actual weights before issue.

## Documents and split payments in v2.7

In **Buyer & terms**, select **Split payment · multiple methods**. The starting schedule is 70% LC at sight and 30% TT against documents. Choose **Advance TT** on the second line for a prepaid 30% share. Add additional portions as needed. Each portion needs a positive percentage and a trigger. Percentages must total 100%. Financing uses each share's credit days and the annual rate under **Profit & commission**. Advance TT and sight LC have zero credit days. Only Advance TT counts toward the prepaid amount.

The buyer's previous quotations can supply payment and documentary instructions. Review the standard terms under **Document controls**. Payment, currency, shipping and packaging selections update the generated text. Custom wording can be restored to the current defaults with **Reset standard wording**.

Under **Company & Defaults**, upload a logo or authorized signature before saving the quotation. Images are stored in the company profile, snapshots and backups. Signatures are opt-in per final preview.

Each invoice, contract and packing list can be finalized separately. The saved final copy retains its original values. Revisions and duplicates start with draft supporting documents. Compare revisions from the quotation preview. An accepted Final quotation can be converted to a sales order reference with a buyer PO. This records the order on the quotation without tracking shipment or payment collection.

The preview suggests a PDF filename and records print requests, including cancelled dialogs. Browser settings control the actual destination and filename. Drafts carry a watermark. Use a current Chrome or Edge browser with A4 paper and browser headers and footers disabled.

## Sales dashboard in v2.6

Choose a quotation year and select a month to filter the totals, rankings, follow-ups and recent records. Select the month again to clear it. The chart shows months with issued quotations. All values use the saved USD calculation.

Each quotation number contributes its highest non-draft revision, or its latest draft if none has been issued. Drafts are excluded from sales totals. Accepted and rejected quotations determine the decision percentages. Estimated profit and weighted margin use accepted quotes only. These figures use the quotation date and current status, so they do not represent payment receipts or historical status changes.

Sent and negotiating quotes appear in follow-ups. Overdue quotes stay visible but leave the active pipeline. Expiry uses the same validity period as the printed quotation. The dashboard shows the disk mirror status separately from downloaded backups.

## Reverse costing and supplier comparison in v2.5

Open **Product & packing** or **Profit & commission**. Enter the buyer's target in USD per metric ton, including when the quotation displays PKR. The maximum rice purchase price in PKR per metric ton uses the selected mill's processing and other charges. It preserves the chosen profit scenario after the selling price rounds up. For example, a USD 1,002 ceiling with USD 5 increments permits a rounded quote up to USD 1,000.

The comparison uses the same shipment, currency conversion, packaging, payment terms and commission for every mill offering that product. It groups current rates with enough stock first, then rates needing confirmation, then unavailable rates. Within each group, it sorts by rice plus processing and other mill charges. A zero stock entry means stock needs confirmation.

Profit is in USD for the full order at the exact target, or at each mill's rounded selling price when no target is entered. **Use rate** changes the supplier for this quotation. It does not change master prices. Review any rate and costing warnings before relying on the estimates.

## Quotation workflow in v2.4

The wizard checks earlier steps when you jump ahead. Correct highlighted fields before continuing. Review lists checks that block Final status. Saving as Final requires confirmation and locks that revision.

Unsaved edits are kept temporarily in this tab's session storage. Refreshing the same quotation with the same saved session version offers recovery. Leaving and confirming discard clears these edits. Save the quotation to include it in your database and JSON backups.

Older files with blank average grain length or chalky grain limits keep these values as unspecified.

## Storage since v2.3

The browser stores the working database in IndexedDB. **Download backup** exports a full JSON copy. **Link disk file** optionally mirrors saves to a file on your computer. After upgrading, check your working records and link the intended file again.

Read [Working data and backups](LOCAL-FILE-STORAGE.md) for recovery, importing and handling conflicting edits.

## Included

- Angular 22 standalone application
- Offline PWA service worker and installable manifest
- Browser storage with optional disk mirroring and separate save indicators
- Validated JSON imports, duplicate revision checks and protection against stale saves across tabs
- Product, supplier/mill, packaging, logistics, commission-agent and buyer records
- PKR cost entry with automatic USD conversion and FX safety buffer
- LOCAL, EXW, FCA, FOB, CFR, CNF (CFR cost basis), CIF, DAP and DDP calculations
- DAP destination-delivery and DDP import-clearance, duty and tax costing
- 20-foot/40-foot FCL and CBM/MT/minimum-basis LCL freight calculations
- Logistics rates can be marked as including cargo insurance to prevent charging insurance twice
- Product crop year and MOQ controls
- PP, BOPP, non-woven, jute and master-bag packaging with private-label/OEM controls
- Structured 100% Advance TT, TT, LC at Sight, Usance LC, CAD, D/P, D/A and Open Account terms
- Payment financing is calculated on the unpaid balance; bank charges and risk buffer are added separately
- Stuffing location/date, seal number, VGM, ETD/ETA, POL/POD, transshipment and direct-vessel controls
- Minimum, target and premium profit scenarios
- Commission as invoice percentage, USD/MT or fixed/container
- Container weight and volume estimates are informational only; verify actual loading and volume separately
- Automatic warnings for missing/expired rates and below-break-even target prices
- Saved quotation history with edit, duplicate, status and delete actions
- Four-page Avena standard export quotation print/PDF view, matching the supplied company quotation format
- Dedicated Proforma Invoice, Sales Contract, Commercial Invoice and Packing List print/PDF modes
- Independent document numbers, dates, Draft/Final status, shipment references and mode-specific pre-PDF checks
- Editable per-quotation commercial controls, LC/shipment controls, documents and terms & conditions
- AAF-EQ-#### export quotation numbering with revision control
- Commercial quotation and proforma-invoice print/PDF view
- CSV quotation register export
- Netlify SPA configuration

## Browser requirement

Use a current **Google Chrome** or **Microsoft Edge** browser. Direct local-file access requires a secure context:

- Netlify HTTPS address: supported
- `http://localhost`: supported for development
- ordinary LAN HTTP IP such as `http://192.168.x.x`: direct file access may not be available

## Required software

Angular 22 supports Node.js `^22.22.3`, `^24.15.0`, or `^26.0.0`.

Check:

```bash
node --version
npm --version
```

## Run on Windows

1. Extract the ZIP.
2. Open the extracted project folder.
3. Run:

```bash
npm install
npm start
```

The app opens at `http://localhost:4200`.

On the first screen choose either:

- **Open existing data file** — select your current `avena-data.json`
- **Create new data file** — start a browser session with demo data

Use **Data File & Backups** to link a disk copy or download a backup.

## Test the production PWA

```bash
npm run build:pwa
npm run serve:pwa
```

Open `http://localhost:8080` in Chrome or Edge.

The Angular service worker caches application assets for offline use. The working database is stored separately in IndexedDB.

## Deploy to Netlify

A `netlify.toml` file is included.

Build command:

```text
npm run build:pwa
```

Publish directory:

```text
dist/avena-quotation-pwa/browser
```

After deployment, open the HTTPS Netlify URL in Chrome or Edge and select your local `avena-data.json` file.

## First-time business setup

1. Create a new session and link a disk copy in your Documents folder.
2. Open **Company & Defaults** and complete address, contact, export IDs and bank details.
3. Open **Master Data → Supplier Prices** and enter current AL-Saeed / other mill prices.
4. Open **Master Data → Packaging** and enter actual packaging rates and confirmed dimensions.
5. Open **Master Data → Logistics** and enter destination ports, charges, freight and validity.
6. Create quotations, review the editable document controls, and resolve warnings before printing.
7. Choose Quotation, Proforma Invoice, Sales Contract, Commercial Invoice or Packing List in the preview, then print/save the selected PDF.
8. Download dated JSON backups periodically and before replacing a session.

## Important limitations

- Clearing site data removes the working database. Keep a separate JSON backup.
- Different computers and browser profiles do not synchronize automatically.
- Container payload and volume limits are planning values. Confirm carrier equipment, CSC plate and road limits.
- Demo specifications and dimensions must be replaced with actual agreed values.

## Folder map

```text
src/app/core/models/                   Business models
src/app/core/data/                     Starter/demo master data + standard quotation wording
src/app/core/services/local-file-data.service.ts  Direct file read/write
src/app/core/services/app-store.service.ts        In-memory state + file persistence
src/app/core/services/quotation-calculator.service.ts  Calculation engine
src/app/features/                      Dashboard, quote wizard, history, print, master data, settings, data-file management
public/                                PWA manifest and icons
ngsw-config.json                       Offline app-cache configuration
netlify.toml                           Netlify build + SPA redirect
```

## v2.3 safety workflow

- **Final = locked:** saving a quotation as Final freezes that revision. Use **Create Revision / New revision** for later changes.
- **Data file** — Closing preserves the working session. Importing or creating a replacement disconnects the old disk link.
- **Pre-PDF validation:** the quotation preview blocks Print / Save PDF when critical commercial/document checks fail.

See [Working data and backups](LOCAL-FILE-STORAGE.md) for the current storage workflow.
