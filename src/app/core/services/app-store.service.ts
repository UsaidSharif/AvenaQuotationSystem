import { blankPO, BuyerPO, poError, productionError } from './buyer-po';
import { createPassword, PasswordRecord, verifyPassword } from './final-password';
import { issueChecks } from './export-documents';
import { correctedDocument } from './final-edits';
import { Injectable, WritableSignal, computed, inject, signal } from '@angular/core';
import {
  AppSettings, BackupBundle, Buyer, CommissionAgent, CompanyProfile, LogisticsRate,
  PackagingOption, PrintableDocumentType, Product, QuotationInput, QuotationRecord, SupplierPrice,
} from '../models/domain.models';
import {
  demoAgents, demoBuyers, demoCompany, demoLogistics, demoPackaging,
  demoProducts, demoSettings, demoSupplierPrices,
} from '../data/demo-data';
import { createDefaultQuotationDocument } from '../data/quotation-document.defaults';
import { revisionKey, validateBundle } from './bundle-validation';
import { allocationError } from './mixed-quote';
import { costError, CostSheet } from './profitability';
import { LocalFileDataService } from './local-file-data.service';
import { Tracking, localDay, numberLoads, orderSummary, partialAllowed, shipmentStatus, trackingError } from './order-tracking';
import { issueShipment, shipmentCopy, ShippingDocument } from './shipment-documents';
import { createId, nowIso } from '../../shared/utils/ids';
import { inferPaymentMethod } from '../../shared/utils/commercial-terms';
import { QuotationValidationService } from './quotation-validation.service';
import { deriveDocumentNumber, docFields, linkedTypes, freezeDocument, pdfName } from '../../shared/utils/document-identifiers';
import { QUOTATION_CALCULATION_VERSION, QuotationCalculatorService } from './quotation-calculator.service';

function normalizeProduct(item: Product): Product {
  return {
    ...item,
    yellowGrainsMaxPercent: item.yellowGrainsMaxPercent ?? 0,
    damagedDiscolouredMaxPercent: item.damagedDiscolouredMaxPercent ?? 0,
    paddyGrainsPercent: item.paddyGrainsPercent ?? 0,
    aglMm: item.aglMm ?? null,
    chalkyGrainsMaxPercent: item.chalkyGrainsMaxPercent ?? null,
    foreignMatterPercent: item.foreignMatterPercent ?? 0,
    otherVarietiesAdmixtureMaxPercent: item.otherVarietiesAdmixtureMaxPercent ?? 0,
    sortexStatus: item.sortexStatus ?? 'As per agreed specification',
    millingDegreePolish: item.millingDegreePolish ?? 'As per agreed specification',
    samplingBasis: item.samplingBasis ?? 'As per buyer’s requirement',
    gmoStatus: item.gmoStatus ?? 'N/A',
    referenceSample: item.referenceSample ?? 'N/A',
    moqMt: item.moqMt ?? 0,
  };
}

function normalizePackaging(item: PackagingOption): PackagingOption {
  const legacySingleBagVolumeCbm = item.volumeCbm == null
    && (item.outerPackType === 'None' || item.bagsPerCarton <= 1)
    && Number(item.retailBagKg) > 0
    ? Number(item.retailBagKg) / 50 * 0.06
    : 0;
  return {
    ...item,
    bagType: item.bagType ?? item.description ?? 'As agreed',
    brandingType: item.brandingType ?? 'Private Label',
    outerPackType: item.outerPackType ?? 'Carton',
    bagsPerMasterBag: item.bagsPerMasterBag ?? 0,
    masterBagRatePkr: item.masterBagRatePkr ?? 0,
    masterBagTareKg: item.masterBagTareKg ?? 0,
    volumeCbm: item.volumeCbm ?? legacySingleBagVolumeCbm,
    approxGrossWeightKg: item.approxGrossWeightKg ?? item.retailBagKg,
    printing: item.printing ?? 'As agreed',
    artworkReference: item.artworkReference ?? 'N/A',
    artworkApproval: item.artworkApproval ?? 'As agreed before production',
    closure: item.closure ?? 'As agreed',
    palletization: item.palletization ?? 'As per loading plan',
    cylinderPlateCharges: item.cylinderPlateCharges ?? 'As agreed',
    specialPackingNotes: item.specialPackingNotes ?? 'As per buyer’s requirement',
    packingCostBasis: item.packingCostBasis ?? 'Included only as stated in the final price',
  };
}

function normalizeLogistics(item: LogisticsRate): LogisticsRate {
  return {
    ...item,
    lclFreightUsdPerCbm: item.lclFreightUsdPerCbm ?? 0,
    lclFreightUsdPerMt: item.lclFreightUsdPerMt ?? 0,
    minimumLclFreightUsd: item.minimumLclFreightUsd ?? 0,
    destinationDeliveryUsd: item.destinationDeliveryUsd ?? 0,
    destinationCustomsClearanceUsd: item.destinationCustomsClearanceUsd ?? 0,
    destinationDutiesTaxesUsd: item.destinationDutiesTaxesUsd ?? 0,
    freightIncludesInsurance: item.freightIncludesInsurance ?? false,
  };
}

function normalizeQuotationInput(item: QuotationInput): QuotationInput {
  const paymentMethod = item.paymentMethod ?? inferPaymentMethod(item.paymentTerms);
  const fullAdvance = paymentMethod === 'advance-tt';
  return {
    ...item,
    paymentMethod,
    advancePercent: item.advancePercent ?? (fullAdvance ? 100 : 0),
    balancePercent: item.balancePercent ?? (fullAdvance ? 0 : 100),
    paymentTenorDays: item.paymentTenorDays ?? 0,
    paymentTrigger: item.paymentTrigger ?? (fullAdvance ? 'Before production' : 'As agreed'),
    paymentFinancingAnnualPercent: item.paymentFinancingAnnualPercent ?? 0,
    paymentBankChargesUsd: item.paymentBankChargesUsd ?? 0,
    paymentRiskBufferPercent: item.paymentRiskBufferPercent ?? 0,
  };
}

function sortByUpdatedAt<T extends { updatedAt: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
}

@Injectable({ providedIn: 'root' })
export class AppStoreService {
  private readonly validator = inject(QuotationValidationService);
  private readonly file = inject(LocalFileDataService);
  private readonly calculator = inject(QuotationCalculatorService);

  readonly ready = signal(false);
  private readonly passwordRecord=signal<PasswordRecord|undefined>(undefined);
  private readonly editAccess=signal(false);
  readonly finalEditing=this.editAccess.asReadonly();
  readonly hasFinalPassword=computed(()=>!!this.passwordRecord());
  private accessGeneration=0;

  lockFinalEditing(){
    this.accessGeneration++;
    this.editAccess.set(false);
  }

  async authorizeFinalEditing(current:string,replacement?:string){
    this.requireDataFile();
    const generation=++this.accessGeneration;
    const checkSession=()=>{
      if(generation!==this.accessGeneration || this.externalChange())
        throw new Error('File or session changed. Reopen the linked file and try again.');
    };
    const saved=this.passwordRecord();
    if(saved)await verifyPassword(saved,current);
    else if(replacement===undefined)throw new Error('Set a password first.');
    if(replacement!==undefined){
      const record=await createPassword(replacement);
      checkSession();
      await this.file.writeCurrent({...this.exportBundle(),finalEditPassword:record});
      checkSession();
      this.passwordRecord.set(record);
    }
    checkSession();
    this.editAccess.set(true);
  }

  async correctFinal(edit:QuotationRecord,type:PrintableDocumentType,shipment:string){
    const original=this.findQuotation(edit.id);
    if(!original)throw new Error('Quotation unavailable.');
    const issue=issueChecks(edit,type)[0];
    if(issue)throw new Error(issue);
    const result=correctedDocument(original,edit,type,shipment,this.finalEditing());
    const errors=this.validator.errors(edit,type);
    if(errors.length)throw new Error(errors[0].message);
    await this.saveDocumentChange(result);
  }
  readonly company = signal<CompanyProfile>(structuredClone(demoCompany));
  readonly settings = signal<AppSettings>(structuredClone(demoSettings));
  readonly buyers = signal<Buyer[]>([]);
  readonly products = signal<Product[]>([]);
  readonly supplierPrices = signal<SupplierPrice[]>([]);
  readonly packaging = signal<PackagingOption[]>([]);
  readonly logistics = signal<LogisticsRate[]>([]);
  readonly agents = signal<CommissionAgent[]>([]);
  readonly quotations = signal<QuotationRecord[]>([]);
  readonly quoteCount = computed(() => this.quotations().length);

  readonly dataFileConnected = this.file.connected;
  readonly dataFileName = this.file.fileName;
  readonly diskStatus = this.file.diskStatus;
  readonly externalChange = this.file.externalChange;
  readonly integrityWarning = this.file.integrityWarning;
  checkForChanges(force=false) { return this.file.checkForChanges(force); }
  readonly diskWarning = this.file.diskWarning;
  readonly fileBusy = this.file.busy;
  readonly fileApiSupported = this.file.fileApiSupported;

  async openDataFile(): Promise<void> {
    this.loadBundle(await this.file.openDataFile(bundle => this.prepareBundle(bundle)));
  }

  async recoverEarlierQuotes(): Promise<string> {
    const { readPreviousFile } = await import('./legacy-quotes');
    const previous = await readPreviousFile();
    if (!previous?.bundle) return 'No earlier records found in this browser.';
    if (previous.fileName !== this.dataFileName() ||
        previous.bundle.company.id !== this.company().id ||
        previous.bundle.company.legalName !== this.company().legalName) {
      return 'The old filename or company differs. Open the original file to recover quotations.';
    }
    const bundle = this.exportBundle();
    const existing = new Set(bundle.quotations.map(q => q.id));
    const missing = previous.bundle.quotations.filter(q => !existing.has(q.id) &&
      !this.quotations().some(current => revisionKey(current.quoteNumber, current.document.revisionNo)
        === revisionKey(q.quoteNumber, q.document.revisionNo)));
    if (!missing.length) return 'No missing quotations found. Existing records are never replaced.';
    const selected = missing.filter(q => confirm(
      'Add ' + q.quoteNumber + ' (revision ' + q.document.revisionNo + ') for ' +
      q.snapshots.buyer.companyName + ' to ' + this.dataFileName() + '?'));
    if (!selected.length) return 'No changes made.';
    bundle.quotations.unshift(...selected);
    const prepared = this.prepareBundle(bundle);
    await this.file.writeCurrent(prepared);
    this.loadBundle(prepared);
    return 'Quotations added to the file: ' + selected.length;
  }

  async createNewDataFile(): Promise<void> {
    const bundle = this.demoBundle();
    await this.file.createDataFile(bundle);
    this.loadBundle(bundle);
  }

  isFilePickerCancellation(error: unknown): boolean {
    return this.file.isUserCancellation(error);
  }

  async saveCompany(value: CompanyProfile): Promise<void> {
    const previous = this.company();
    const record = { ...value, id: 'company-main', updatedAt: nowIso() };
    this.company.set(record);
    try { await this.persist(); }
    catch (error) { this.company.set(previous); throw error; }
  }

  async saveSettings(value: AppSettings): Promise<void> {
    const previous = this.settings();
    const record = { ...value, id: 'settings-main', updatedAt: nowIso() };
    this.settings.set(record);
    try { await this.persist(); }
    catch (error) { this.settings.set(previous); throw error; }
  }

  saveBuyer = (value: Buyer) => this.saveCollection(this.buyers, value);
  saveProduct = (value: Product) => this.saveCollection(this.products, value);
  saveSupplierPrice = (value: SupplierPrice) => this.saveCollection(this.supplierPrices, value);
  savePackaging = (value: PackagingOption) => this.saveCollection(this.packaging, value);
  saveLogistics = (value: LogisticsRate) => this.saveCollection(this.logistics, value);
  saveAgent = (value: CommissionAgent) => this.saveCollection(this.agents, value);

  deleteBuyer = (id: string) => this.deleteCollection(this.buyers, id);
  deleteProduct = (id: string) => this.deleteCollection(this.products, id);
  deleteSupplierPrice = (id: string) => this.deleteCollection(this.supplierPrices, id);
  deletePackaging = (id: string) => this.deleteCollection(this.packaging, id);
  deleteLogistics = (id: string) => this.deleteCollection(this.logistics, id);
  deleteAgent = (id: string) => this.deleteCollection(this.agents, id);

  hasRevision(number: string, revision: string, exceptId: string): boolean {
    const key = revisionKey(number, revision);
    return this.quotations().some(item => item.id !== exceptId && revisionKey(item.quoteNumber, item.document.revisionNo) === key);
  }

  async saveQuotation(value: QuotationRecord): Promise<void> {
    const previous = this.quotations();
    const existing = previous.find(item => item.id === value.id);
    if (existing && this.isQuotationLocked(existing)) {
      throw new Error(`Revision ${existing.document.revisionNo} of ${existing.quoteNumber} is Final and locked. Create a new revision instead.`);
    }

    const timestamp = nowIso();
    if (this.hasRevision(value.quoteNumber, value.document.revisionNo, value.id)) {
      throw new Error('This quotation number and revision already exist. Choose a different revision.');
    }
    if(value.document.documentStatus==='Final'){
      const problem=issueChecks(value,'quotation')[0];
      if(problem)throw new Error(problem);
    }
    const shouldLock = value.document.documentStatus === 'Final';
    const record: QuotationRecord = {
      ...value,
      calculationVersion: QUOTATION_CALCULATION_VERSION,
      isLocked: shouldLock,
      lockedAt: shouldLock ? (value.lockedAt || timestamp) : undefined,
      revisionRootId: value.revisionRootId || value.revisionOfId || value.id,
      updatedAt: timestamp,
    };

    record.documentHistory = [...(existing?.documentHistory ?? [])];
    record.finalHistory = existing?.finalHistory;
    record.shipmentCopies = existing?.shipmentCopies;
    record.frozen = { ...existing?.frozen };
    record.document = { ...record.document };
    for (const type of linkedTypes) {
      const [number,date,status] = docFields[type];
      if (existing?.document[status] === 'Final') {
        record.frozen[type] ??= freezeDocument(existing);
        record.document[status] = 'Final';
        record.document[number] = existing.document[number];
        record.document[date] = existing.document[date];
      } else if (record.document[status] === 'Final') {
        this.issue(record,type);
      }
    }
    if (shouldLock) record.documentHistory.unshift({ action:'Finalized', file:pdfName(record,'quotation'), at:timestamp });
    this.quotations.set(sortByUpdatedAt([record, ...previous.filter(item => item.id !== record.id)]));
    try { await this.persist(); }
    catch (error) { this.quotations.set(previous); throw error; }
  }

  private issue(record: QuotationRecord, type: Exclude<PrintableDocumentType,'quotation'>): void {
    const problem=issueChecks(record,type)[0];
    if(problem)throw new Error(type+' · '+problem);
    const errors = this.validator.errors(record,type);
    if (errors.length) throw new Error(type + ' cannot be finalized. ' + errors[0].message);
    const snapshot=freezeDocument(record);
    if(record.order?.buyerReference) snapshot.document.purchaseOrderRef=record.order.buyerReference;
    if(record.order?.po?.date)snapshot.document.poDate=record.order.po.date;
    record.frozen![type] = snapshot;
    record.documentHistory!.unshift({ action:'Finalized', file:pdfName(record,type), at:nowIso() });
  }

  async documentAction(id: string, type: PrintableDocumentType, finalize: boolean): Promise<void> {
    const previous = this.quotations();
    const current = this.findQuotation(id);
    if (!current) throw new Error('Quotation not found.');
    const record = { ...current, document: {...current.document}, frozen: {...current.frozen},
      documentHistory: [...(current.documentHistory ?? [])] };
    if (finalize) {
      if (type === 'quotation' || record.document[docFields[type][2]] === 'Final') throw new Error('Document is locked.');
      record.document[docFields[type][2]] = 'Final';
      this.issue(record,type);
    } else {
      const printed = type === 'quotation' ? record : record.frozen[type] ?? record;
      record.documentHistory.unshift({action:'Print requested',file:pdfName(printed,type),at:nowIso()});
    }
    await this.saveDocumentChange(record);
  }

  private async saveDocumentChange(record: QuotationRecord): Promise<void> {
    this.requireDataFile();
    const bundle = this.exportBundle();
    bundle.quotations = bundle.quotations.map(q => q.id === record.id ? record : q);
    await this.file.writeCurrent(bundle);
    this.quotations.update(quotes => quotes.map(q => q.id === record.id ? record : q));
  }

  async convertToOrder(id: string, buyerReference: string): Promise<void> {
    const previous = this.quotations();
    const quote = this.findQuotation(id);
    if (!quote || quote.document.documentStatus !== 'Final' || quote.status !== 'Accepted') {
      throw new Error('Only accepted final quotations can be converted.');
    }
    if (previous.some(q => q.quoteNumber.trim().toUpperCase() === quote.quoteNumber.trim().toUpperCase() && q.order)) throw new Error('An order already exists for this quotation.');
    const order = { number: 'SO-' + quote.quoteNumber, createdAt: nowIso(), buyerReference: /^(n\/a|pending|tba|-)$/i.test(buyerReference.trim())?'':buyerReference.trim(), po:blankPO() };
    await this.saveDocumentChange({ ...quote, order });
  }

  async saveBuyerPO(id:string,reference:string,draft:BuyerPO,action:'save'|'issue'|'release'){
    const source=this.findQuotation(id);
    if(!source?.order) throw new Error('Order not found.');
    const q=structuredClone(source), order=q.order!, old=order.po;
    const tracking=order.tracking??={stage:'Confirmed',due:'',notes:'',history:[],shipments:[]};
    if(tracking.stage==='Cancelled'||old?.released)throw new Error('This review is locked.');
    const p=structuredClone(draft);
    if(p.confirmed!==(old?.confirmed??'') || p.released)throw new Error('Reload the current PO.');
    const ref=reference.trim();
    if(old?.confirmed && (ref!==order.buyerReference || (['date','checked','attachment','discrepancy','resolution'] as const)
      .some(k=>JSON.stringify(p[k])!==JSON.stringify(old[k]))))throw new Error('The confirmed buyer PO is locked.');
    if(ref!==order.buyerReference && tracking.shipments.some(s=>s.issued)) throw new Error('Issued shipment documents lock the buyer PO number.');
    if(action==='issue'){
      if(old?.confirmed)throw new Error('Confirmation already issued.');
      p.confirmed=localDay();
    }
    if(action==='release'){
      if(!old?.confirmed || tracking.stage==='On hold')throw new Error('Confirm the order and clear any hold first.');
      p.released=localDay();
    }
    order.buyerReference=ref;
    order.po=p;
    const problem=poError(q);
    if(problem)throw new Error(problem);
    const events=[action==='issue'?'Sales order confirmation issued':action==='release'?'Production released by '+p.approver.trim():'Buyer PO saved'];
    if(ref)events.push(ref);
    if(p.discrepancy.trim() && p.discrepancy!==old?.discrepancy)events.push('Discrepancy recorded');
    if(p.resolution.trim() && p.resolution!==old?.resolution)events.push('Resolution recorded');
    if(p.bankRef&&p.bankRef!==old?.bankRef)events.push('Advance reference recorded');
    if(p.lcRef&&p.lcRef!==old?.lcRef)events.push('LC reference recorded');
    tracking.history.unshift({at:nowIso(),text:events.join(' · ')});
    await this.saveDocumentChange(q);
  }

  async shipmentAction(id:string, shipmentId:string, type:ShippingDocument, finalize:boolean) {
    const source = this.findQuotation(id);
    if (!source?.order?.tracking) throw new Error('Order not found.');
    const q = structuredClone(source);
    const t = q.order!.tracking!;
    if (finalize) issueShipment(q,shipmentId,type,localDay());
    const copy = shipmentCopy(q,shipmentId,type);
    if (!copy) throw new Error('Shipment not found.');
    if (!finalize && t.stage==='Cancelled' && copy.document[docFields[type][2]] !== 'Final')
      throw new Error('Cancelled orders cannot issue new documents.');
    const problem=finalize && issueChecks(copy,type)[0];
    if(problem)throw new Error(problem);
    const errors = this.validator.errors(copy,type);
    if (errors.length) throw new Error(errors[0].message);
    const action = finalize ? 'Finalized' : 'Print requested';
    const file = pdfName(copy,type);
    const at = nowIso();
    (q.documentHistory ??= []).unshift({action,file,at});
    t.history.unshift({at,text:action+' · '+file});
    await this.saveDocumentChange(q);
  }

  async saveCosts(id:string, changes:CostSheet, confirmed=false):Promise<void>{
    const q=this.findQuotation(id);
    if(!q?.order) throw new Error('Order not found.');
    if(changes.closed && !confirmed) throw new Error('Confirm actual sales and expenses before closing.');
    const error=costError(q,changes);
    if(error) throw new Error(error);
    const order=structuredClone(q.order);
    if(order.costing?.closed && JSON.stringify({...order.costing,closed:false})!==JSON.stringify(changes))
      throw new Error('Reopen costing before making changes.');
    const tracking=order.tracking ??= {stage:'Confirmed',due:'',notes:'',history:[],shipments:[]};
    const action=changes.closed?'Costing closed · confirmed sales '+changes.salesCurrency+' '+changes.sales:order.costing?.closed?'Costing reopened':'Actual costs saved';
    tracking.history.unshift({at:nowIso(),text:action+' · '+changes.entries.length+' expenses'});
    order.costing=structuredClone(changes);
    await this.saveDocumentChange({...q,order});
  }

  async updateOrder(id: string, reference: string, changes: Tracking): Promise<void> {
    const quote = this.findQuotation(id);
    if (!quote?.order) throw new Error('Order not found.');
    const tracking = structuredClone(changes);
    numberLoads(tracking);
    const total = quote.calculation.loading.totalNetMt;
    const day = localDay();
    const error = allocationError(quote.lines,tracking.shipments) || trackingError(tracking,total,partialAllowed(quote.document.partialShipment),day);
    if (error) throw new Error(error);
    const before = quote.order.tracking;
    if(quote.order.po && reference.trim()!==quote.order.buyerReference)throw new Error('Change the reference in Buyer PO.');
    if(before?.stage!==tracking.stage && productionError(quote,tracking.stage))throw new Error(productionError(quote,tracking.stage));
    if(quote.order.po && !quote.order.po.released && tracking.shipments.some(s=>s.departed && !before?.shipments.find(t=>t.id===s.id)?.departed))
      throw new Error('Release production in Buyer PO before recording dispatch.');
    if(quote.order.costing){
      const issue=costError({...quote,order:{...quote.order,tracking}},quote.order.costing,true);
      if(issue) throw new Error(issue);
      const pattern=(t?:Tracking)=>JSON.stringify((t?.shipments??[]).map(s=>[s.id,s.quantity,s.amounts]));
      if(quote.order.costing.closed && (pattern(before)!==pattern(tracking) ||
         (before?.stage==='Cancelled')!==(tracking.stage==='Cancelled')))
        throw new Error('Reopen costing before changing shipment quantities or cancellation status.');
    }
    const events: string[] = [];
    if (reference.trim() !== quote.order.buyerReference) events.push('Buyer PO ' + (reference.trim() || 'cleared'));
    if ((before?.stage ?? 'Confirmed') !== tracking.stage) events.push(tracking.stage);
    if ((before?.due ?? '') !== tracking.due) events.push('Delivery target ' + (tracking.due || 'cleared'));
    if ((before?.notes ?? '') !== tracking.notes) events.push('Order notes updated');
    for (const [i,s] of tracking.shipments.entries()) {
      const old = before?.shipments.find(item => item.id === s.id);
      if (JSON.stringify(old) !== JSON.stringify(s)) {
          events.push('Shipment ' + s.serial + ' · ' + (s.booking || s.containers || s.carrier || 'Load') + ' · ' +
          s.quantity + ' MT · ' + shipmentStatus(s) + ' ' + (s.delivered || s.arrived || s.departed || s.eta || ''));
      }
    }
    for (const old of before?.shipments ?? []) {
      const current = tracking.shipments.find(s => s.id === old.id);
      if (old.issued && (!current || old.serial !== current.serial || current.quantity !== old.quantity ||
        JSON.stringify(current.amounts)!==JSON.stringify(old.amounts) || JSON.stringify(current.issued) !== JSON.stringify(old.issued))) throw new Error('Issued shipment documents and their quantity are locked.');
      if (old.departed && tracking.stage === 'Cancelled') throw new Error('An order with dispatched goods cannot be cancelled.');
      if (tracking.shipments.some(s => s.id === old.id)) continue;
      if (old.departed) throw new Error('Dispatched shipments cannot be removed.');
      events.push('Removed planned shipment · ' + old.quantity + ' MT');
    }
    if (!events.length) return;
    const status = orderSummary(tracking,total,day).status;
    tracking.history = [{at: nowIso(), text: events.join(' / ') + ' — ' + status}, ...(before?.history ?? [])];
    await this.saveDocumentChange({...quote, order:{...quote.order, buyerReference:reference.trim(), tracking}});
  }

  hasFinalDocument(quote: QuotationRecord): boolean {
    return this.isQuotationLocked(quote) || linkedTypes.some(type => quote.document[docFields[type][2]] === 'Final');
  }

  async deleteQuotation(id: string): Promise<void> {
    const quote = this.findQuotation(id);
    if (quote && this.hasFinalDocument(quote)) {
      throw new Error('Quotations with final documents cannot be deleted. Keep the revision for audit history.');
    }
    const previous = this.quotations();
    this.quotations.set(previous.filter(item => item.id !== id));
    try { await this.persist(); }
    catch (error) { this.quotations.set(previous); throw error; }
  }

  findQuotation(id: string): QuotationRecord | undefined {
    return this.quotations().find(item => item.id === id);
  }

  needsQuotationRecalculation(quote: QuotationRecord): boolean {
    return (quote.calculationVersion ?? 0) < QUOTATION_CALCULATION_VERSION;
  }

  async recalculateDraftQuotation(id: string): Promise<QuotationRecord> {
    const quote = this.findQuotation(id);
    if (!quote) throw new Error('Quotation could not be found.');
    if (this.isQuotationLocked(quote)) {
      throw new Error('Final quotations keep their saved calculation. Create a revision to use current calculation rules.');
    }

    const recalculated: QuotationRecord = {
      ...quote,
      calculation: this.calculator.calculate(quote.input, {
        product: quote.snapshots.product,
        supplier: quote.snapshots.supplier,
        packaging: quote.snapshots.packaging,
        logistics: normalizeLogistics(quote.snapshots.logistics),
        agent: quote.snapshots.agent,
        settings: this.settings(),
      }),
      calculationVersion: QUOTATION_CALCULATION_VERSION,
    };
    await this.saveQuotation(recalculated);
    return this.findQuotation(id)!;
  }

  isQuotationLocked(quote: QuotationRecord): boolean {
    return quote.isLocked === true || quote.document.documentStatus === 'Final';
  }

  nextRevisionNo(quoteNumber: string): string {
    const revisions = this.quotations()
      .filter(item => item.quoteNumber === quoteNumber)
      .map(item => Number.parseInt(item.document.revisionNo || '0', 10))
      .filter(value => Number.isFinite(value));
    const next = revisions.length ? Math.max(...revisions) + 1 : 1;
    return String(next).padStart(2, '0');
  }

  nextQuoteNumber(_dateValue: string, tradeTerm: string): string {
    if (tradeTerm === 'LOCAL') {
      const numbers = this.quotations()
        .map(q => /^AAF-LQ-(\d+)$/.exec(q.quoteNumber.trim().toUpperCase())?.[1])
        .filter((value): value is string => !!value)
        .map(Number);
      const next = numbers.length ? Math.max(...numbers) + 1 : 1001;
      return `AAF-LQ-${next}`;
    }

    const numbers = this.quotations()
      .map(q => /^AAF-EQ-(\d+)$/.exec(q.quoteNumber.trim().toUpperCase())?.[1])
      .filter((value): value is string => !!value)
      .map(Number);
    const start = Math.max(1, Number(this.settings().exportQuoteSequenceStart || 1010));
    const next = numbers.length ? Math.max(...numbers) + 1 : start;
    return `AAF-EQ-${next}`;
  }

  async updateQuotationStatus(id: string, status: QuotationRecord['status']): Promise<void> {
    const previous = this.quotations();
    const quote = previous.find(item => item.id === id);
    if (!quote) return;
    const updated = { ...quote, status, updatedAt: nowIso() };
    this.quotations.set(sortByUpdatedAt([updated, ...previous.filter(item => item.id !== id)]));
    try { await this.persist(); }
    catch (error) { this.quotations.set(previous); throw error; }
  }

  exportBundle(): BackupBundle {
    return {
      version: 1,
      exportedAt: nowIso(),
      finalEditPassword: this.passwordRecord(),
      company: structuredClone(this.company()),
      settings: structuredClone(this.settings()),
      buyers: structuredClone(this.buyers()),
      products: structuredClone(this.products()),
      supplierPrices: structuredClone(this.supplierPrices()),
      packaging: structuredClone(this.packaging()),
      logistics: structuredClone(this.logistics()),
      agents: structuredClone(this.agents()),
      quotations: structuredClone(this.quotations()),
    };
  }


  newRecord<T extends object>(prefix: string, defaults: T): T & { id: string; createdAt: string; updatedAt: string } {
    const timestamp = nowIso();
    return { ...defaults, id: createId(prefix), createdAt: timestamp, updatedAt: timestamp };
  }

  private async saveCollection<T extends { id: string; updatedAt: string }>(
    state: WritableSignal<T[]>,
    value: T,
  ): Promise<void> {
    const previous = state();
    const record = { ...value, updatedAt: nowIso() } as T;
    state.set(sortByUpdatedAt([...previous.filter(item => item.id !== record.id), record]));
    try { await this.persist(); }
    catch (error) { state.set(previous); throw error; }
  }

  private async deleteCollection<T extends { id: string }>(state: WritableSignal<T[]>, id: string): Promise<void> {
    const previous = state();
    state.set(previous.filter(item => item.id !== id));
    try { await this.persist(); }
    catch (error) { state.set(previous); throw error; }
  }

  private async persist(): Promise<void> {
    this.requireDataFile();
    await this.file.writeCurrent(this.exportBundle());
  }

  private prepareBundle(bundle: BackupBundle): BackupBundle {
    this.validateBundle(bundle);
    if (!bundle.company.id || !bundle.company.legalName || !bundle.settings.id || !Number.isFinite(bundle.settings.spotExchangeRate)) {
      throw new Error('Incomplete company or settings data.');
    }
    for (const quote of bundle.quotations) {
      if (!quote?.snapshots?.company?.id || !quote.document?.revisionNo || !quote.document.documentStatus) {
        throw new Error('Missing quotation snapshot, revision or document status.');
      }
    }
    const company = { ...structuredClone(demoCompany), ...structuredClone(bundle.company) };
    const settings = { ...structuredClone(demoSettings), ...structuredClone(bundle.settings) };
    const products = structuredClone(bundle.products).map(normalizeProduct);
    const packaging = structuredClone(bundle.packaging).map(normalizePackaging);
    const logistics = structuredClone(bundle.logistics).map(normalizeLogistics);
    const quotations = structuredClone(bundle.quotations).map(item => {
      const input = normalizeQuotationInput(item.input);
      const product = normalizeProduct(item.snapshots.product);
      const pack = normalizePackaging(item.snapshots.packaging);
      const quoteLogistics = normalizeLogistics(item.snapshots.logistics);
      const quoteCompany = { ...structuredClone(demoCompany), ...item.snapshots.company };
      const defaults = createDefaultQuotationDocument(input.paymentTerms, input.shipmentDays, input.tradeTerm, input.paymentMethod);
      const namedPlace = input.tradeTerm === 'EXW'
        ? quoteCompany.processingFacility
        : input.tradeTerm === 'FCA' || input.tradeTerm === 'FOB'
          ? quoteLogistics.portOfLoading
          : quoteLogistics.portOfDischarge;
      const document = {
        ...defaults,
        ...(item.document ?? {}),
        incotermNamedPlace: item.document?.incotermNamedPlace ?? namedPlace,
        proformaInvoiceNumber: item.document?.proformaInvoiceNumber || deriveDocumentNumber(item.quoteNumber, 'proforma'),
        proformaInvoiceDate: item.document?.proformaInvoiceDate || item.input.quoteDate,
        salesContractNumber: item.document?.salesContractNumber || deriveDocumentNumber(item.quoteNumber, 'sales-contract'),
        salesContractDate: item.document?.salesContractDate || item.input.quoteDate,
        commercialInvoiceNumber: item.document?.commercialInvoiceNumber || deriveDocumentNumber(item.quoteNumber, 'commercial-invoice'),
        commercialInvoiceDate: item.document?.commercialInvoiceDate || item.input.quoteDate,
        packingListNumber: item.document?.packingListNumber || deriveDocumentNumber(item.quoteNumber, 'packing-list'),
        packingListDate: item.document?.packingListDate || item.input.quoteDate,
      };
      const costs = {
        ...item.calculation.costs,
        exwCostUsd: item.calculation.costs.exwCostUsd ?? item.calculation.costs.fobCostUsd,
        fcaCostUsd: item.calculation.costs.fcaCostUsd ?? item.calculation.costs.fobCostUsd,
        localChargesPkr: item.calculation.costs.localChargesPkr ?? item.calculation.costs.originChargesPkr,
        destinationDeliveryUsd: item.calculation.costs.destinationDeliveryUsd ?? 0,
        destinationCustomsClearanceUsd: item.calculation.costs.destinationCustomsClearanceUsd ?? 0,
        destinationDutiesTaxesUsd: item.calculation.costs.destinationDutiesTaxesUsd ?? 0,
        dapCostUsd: item.calculation.costs.dapCostUsd ?? item.calculation.costs.cfrCostUsd,
        ddpCostUsd: item.calculation.costs.ddpCostUsd ?? item.calculation.costs.cfrCostUsd,
        paymentFinancingUsd: item.calculation.costs.paymentFinancingUsd ?? 0,
        paymentBankChargesUsd: item.calculation.costs.paymentBankChargesUsd ?? 0,
        paymentRiskBufferUsd: item.calculation.costs.paymentRiskBufferUsd ?? 0,
        paymentCostsUsd: item.calculation.costs.paymentCostsUsd ?? 0,
      };
      const isLocked = item.isLocked ?? document.documentStatus === 'Final';
      return {
        ...item,
        isLocked,
        lockedAt: item.lockedAt ?? (isLocked ? item.updatedAt : undefined),
        revisionRootId: item.revisionRootId || item.revisionOfId || item.id,
        input,
        document,
        calculation: {
          ...item.calculation,
          loading: { ...item.calculation.loading, totalMasterBags: item.calculation.loading.totalMasterBags ?? 0 },
          costs,
        },
        snapshots: { ...item.snapshots, product, packaging: pack, logistics: quoteLogistics, company: quoteCompany },
      };
    });

    const prepared = { ...bundle, company, settings, products, packaging, logistics, quotations };
    validateBundle(prepared);
    return prepared;
  }

  private loadBundle(bundle: BackupBundle): void {
    this.lockFinalEditing();
    this.passwordRecord.set(bundle.finalEditPassword);
    this.company.set(bundle.company);
    this.settings.set(bundle.settings);
    this.buyers.set(sortByUpdatedAt(structuredClone(bundle.buyers)));
    this.products.set(sortByUpdatedAt(bundle.products));
    this.supplierPrices.set(sortByUpdatedAt(structuredClone(bundle.supplierPrices)));
    this.packaging.set(sortByUpdatedAt(bundle.packaging));
    this.logistics.set(sortByUpdatedAt(bundle.logistics));
    this.agents.set(sortByUpdatedAt(structuredClone(bundle.agents)));
    this.quotations.set(sortByUpdatedAt(bundle.quotations));
    this.ready.set(true);
  }

  private demoBundle(): BackupBundle {
    return {
      version: 1,
      exportedAt: nowIso(),
      company: structuredClone(demoCompany),
      settings: structuredClone(demoSettings),
      buyers: structuredClone(demoBuyers),
      products: structuredClone(demoProducts),
      supplierPrices: structuredClone(demoSupplierPrices),
      packaging: structuredClone(demoPackaging),
      logistics: structuredClone(demoLogistics),
      agents: structuredClone(demoAgents),
      quotations: [],
    };
  }

  private validateBundle(bundle: BackupBundle): void {
    if (bundle.version !== 1) throw new Error('Unsupported Avena data-file version.');
    const requiredArrays = [bundle.buyers, bundle.products, bundle.supplierPrices, bundle.packaging, bundle.logistics, bundle.agents, bundle.quotations];
    if (!bundle.company || !bundle.settings || requiredArrays.some(value => !Array.isArray(value))) {
      throw new Error('The selected JSON file is missing required Avena data.');
    }
  }

  private requireDataFile(): void {
    if (!this.dataFileConnected()) throw new Error('Open or create an Avena data file first.');
  }
}
