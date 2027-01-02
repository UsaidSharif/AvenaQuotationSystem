import {classification,issueChecks} from '../../core/services/export-documents';
import { correctionRecord, titles } from '../../core/services/final-edits';
import type { PrintableDocumentType } from '../../core/models/domain.models';
import { documentStatus } from '../../shared/utils/document-identifiers';
import { CurrencyPipe, DecimalPipe } from '@angular/common';
import { Allocation, QuoteLine } from '../../core/models/domain.models';
import { mixedCost, mt } from '../../core/services/mixed-quote';
import { shipmentPacking } from '../../core/services/quotation-calculator.service';

interface ItemDraft {
  id:string; productId:string; supplierPriceId:string; packagingId:string;
  quantity:number; profit:number|null; share:number;
}
import { ChangeDetectionStrategy, Component, HostListener, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { compareSuppliers } from '../../core/services/supplier-comparison';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  CommissionAgent, ContainerType, DocumentStatus, LogisticsRate, PackagingOption, Product,
  PaymentPart, PaymentMethod, ProfitMethod, QuoteCalculation, QuoteCurrency, QuoteScenario, QuotationDocumentDetails, VesselService,
  QuotationInput, QuotationRecord, SupplierPrice, TradeTerm,
} from '../../core/models/domain.models';
import { AppStoreService } from '../../core/services/app-store.service';
import { QUOTATION_CALCULATION_VERSION } from '../../core/services/quotation-calculator.service';
import { QuotationCalculatorService } from '../../core/services/quotation-calculator.service';
import { QuotationValidationService } from '../../core/services/quotation-validation.service';
import { createDefaultQuotationDocument } from '../../core/data/quotation-document.defaults';
import { createId, nowIso, todayIso } from '../../shared/utils/ids';
import { isLcPayment, paymentMethodLabel, paymentMethodOptions, splitError, splitWording } from '../../shared/utils/commercial-terms';
import { deriveDocumentNumber, documentNumber, docFields, linkedTypes } from '../../shared/utils/document-identifiers';

@Component({
  imports: [FormsModule, ReactiveFormsModule, RouterLink, CurrencyPipe, DecimalPipe],
  templateUrl: './quote-wizard.page.html',
  styleUrl: './quote-wizard.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class QuoteWizardPage implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  readonly store = inject(AppStoreService);
  private readonly calculator = inject(QuotationCalculatorService);
  private readonly validator = inject(QuotationValidationService);

  readonly requested=this.route.snapshot.queryParamMap.get('correct');
  readonly shipment=this.route.snapshot.queryParamMap.get('shipment')??'';
  target?:PrintableDocumentType;
  original?:QuotationRecord;
  readonly titles=titles;
  private initialPricing='';
  private withSaved<T extends {id:string}>(items:T[], saved:(T|undefined)[]){
    if(!this.original)return items;
    const map=new Map(items.map(item=>[item.id,item]));
    for(const item of saved)if(item)map.set(item.id,item);
    return Array.from(map.values());
  }
  readonly catalog={
    products:()=>this.withSaved(this.store.products(),[this.original?.snapshots.product,...(this.original?.lines??[]).map(l=>l.product)]),
    packaging:()=>this.withSaved(this.store.packaging(),[this.original?.snapshots.packaging,...(this.original?.lines??[]).map(l=>l.packaging)]),
    supplierPrices:()=>this.withSaved(this.store.supplierPrices(),[this.original?.snapshots.supplier,...(this.original?.lines??[]).map(l=>l.supplier)]),
    logistics:()=>this.withSaved(this.store.logistics(),[this.original?.snapshots.logistics]),
    buyers:()=>this.withSaved(this.store.buyers(),[this.original?.snapshots.buyer]),
    agents:()=>this.withSaved(this.store.agents(),[this.original?.snapshots.agent])
  };
  private pricingKey(){
    return JSON.stringify([this.buildInput(),this.items,this.form.controls.allocation.value]);
  }
  readonly step = signal(0);
  readonly calculation = signal<QuoteCalculation | null>(null);
  readonly saving = signal(false);
  readonly message = signal('');
  readonly paymentMethods = paymentMethodOptions;
  readonly steps = ['Buyer & terms', 'Product & packing', 'Shipment & freight', 'Profit & commission', 'Document controls', 'Review'];
  quoteTitle(): string { return this.target?'Edit final · '+titles[this.target]:this.revisionSourceId ? 'Create Quotation Revision' : this.existingId ? 'Edit Quotation' : 'Create New Quotation'; }

  existingId = '';
  existingStatus: QuotationRecord['status'] = 'Draft';
  existingQuoteNumber = '';
  revisionSourceId = '';
  revisionRootId = '';
  revisionSourceNo = '';

  readonly form = this.fb.nonNullable.group({
    items:this.fb.nonNullable.control<ItemDraft[]>([]),
    allocation:['weight' as Allocation],
    quoteDate: [todayIso(), Validators.required],
    validityDays: [3, [Validators.required, Validators.min(1)]],
    buyerId: ['', Validators.required],
    tradeTerm: ['FOB' as TradeTerm, Validators.required],
    scenario: ['Target' as QuoteScenario, Validators.required],
    quoteCurrency: ['USD' as QuoteCurrency, Validators.required],
    productId: ['', Validators.required],
    supplierPriceId: ['', Validators.required],
    packagingId: ['', Validators.required],
    logisticsId: ['', Validators.required],
    containerType: ["20' Dry FCL" as ContainerType, Validators.required],
    containers: [1, [Validators.required, Validators.min(1)]],
    netMtPerContainer: [25, [Validators.required, Validators.min(0.1)]],
    paymentParts: this.fb.nonNullable.control<PaymentPart[]>([]),
    paymentMethod: ['advance-tt' as PaymentMethod, Validators.required],
    paymentTerms: ['100% Advance TT', Validators.required],
    advancePercent: [100, [Validators.required, Validators.min(0), Validators.max(100)]],
    balancePercent: [0, [Validators.required, Validators.min(0), Validators.max(100)]],
    paymentTenorDays: [0, [Validators.required, Validators.min(0)]],
    paymentTrigger: ['Before production', Validators.required],
    paymentFinancingAnnualPercent: [0, [Validators.required, Validators.min(0)]],
    paymentBankChargesUsd: [0, [Validators.required, Validators.min(0)]],
    paymentRiskBufferPercent: [0, [Validators.required, Validators.min(0)]],
    shipmentDays: [10, [Validators.required, Validators.min(1)]],
    agentId: ['agent-none', Validators.required],
    spotExchangeRate: [285, [Validators.required, Validators.min(1)]],
    fxBufferPercent: [2, [Validators.required, Validators.min(0), Validators.max(25)]],
    profitMethod: ['margin' as ProfitMethod, Validators.required],
    minimumProfitPercent: [3, [Validators.required, Validators.min(0)]],
    targetProfitPercent: [5, [Validators.required, Validators.min(0)]],
    premiumProfitPercent: [8, [Validators.required, Validators.min(0)]],
    contingencyPercent: [1, [Validators.required, Validators.min(0)]],
    bankCostPercent: [0.5, [Validators.required, Validators.min(0)]],
    priceRoundingUsdPerMt: [1, [Validators.required, Validators.min(0.01)]],
    buyerTargetUsdPerMt: [0, [Validators.min(0)]],

    revisionNo: ['00', Validators.required],
    buyerRfqRef: ['N/A'],
    documentStatus: ['Draft' as DocumentStatus, Validators.required],
    quantityTolerancePercent: [5, [Validators.required, Validators.min(0), Validators.max(100)]],
    incotermNamedPlace: [''],
    priceBasis: [''],
    finalInvoiceBasis: [''],
    shipmentPlan: [''],
    lcOpeningDeadline: ['N/A'],
    partialShipment: ['Not Allowed'],
    transshipment: ['Not Allowed'],
    vesselService: ['To Be Confirmed' as VesselService],
    containerStuffing: ['Seller’s mill / nominated warehouse'],
    stuffingDate: [''],
    sealNumber: [''],
    verifiedGrossMassKg: [0, Validators.min(0)],
    etd: [''],
    eta: [''],
    shipmentCommencement: [''],
    latestShipmentDateText: [''],
    lcExpiryPlace: ['N/A'],
    presentationPeriod: ['N/A'],
    lcConfirmation: ['N/A'],
    confirmationCharges: ['N/A'],
    bankCharges: [''],
    amendmentCharges: ['N/A'],
    documentDiscrepancyCharges: ['N/A'],
    draftLcReview: ['N/A'],
    lcGoverningRules: ['N/A'],
    freightValidity: ['N/A'],
    insuranceForCif: ['N/A'],
    taxesDuties: [''],
    specialLegalization: ['N/A'],
    buyerDocumentaryWording: ['N/A'],
    finalShipmentInstructions: ['Required before production and booking'],
    standardDocumentsIncluded: [''],
    additionalDocuments: [''],
    commercialConditions: [''],
    qualityPackingInspectionTerms: [''],
    shipmentDocumentationTerms: [''],
    paymentSecurityTerms: [''],
    authenticityAcceptanceTerms: [''],
    securityNotice: [''],
    buyerAcknowledgement: [''],
    proformaInvoiceNumber: [''],
    proformaInvoiceDate: [todayIso(), Validators.required],
    proformaInvoiceStatus: ['Draft' as DocumentStatus, Validators.required],
    salesContractNumber: [''],
    salesContractDate: [todayIso(), Validators.required],
    salesContractStatus: ['Draft' as DocumentStatus, Validators.required],
    commercialInvoiceNumber: [''],
    commercialInvoiceDate: [todayIso(), Validators.required],
    commercialInvoiceStatus: ['Draft' as DocumentStatus, Validators.required],
    packingListNumber: [''],
    packingListDate: [todayIso(), Validators.required],
    packingListStatus: ['Draft' as DocumentStatus, Validators.required],
    purchaseOrderRef: ['N/A'],
    billOfLadingNumber: [''],
    shippingMarks: [''],
    transportMode: [''],
    shipmentDate: [''],
    invoiceFreight:[''],invoiceInsurance:[''],invoiceAdvance:[''],deliveryDeadline:[''],
    piValidity: [''],
    poDate: [''],
    importerId: [''],
    destinationCountry: [''],
    actualCarrier: [''],
    lotDetails: [''],
    containerPlan: [''],
    creditNumber: [''],
    creditDate: [''],
    issuingBank: [''],
    governingLaw: [''],
    disputeTerms: [''],
    claimTerms: [''],
    agreedTerms: [''],
    vesselName: [''],
    voyageNumber: [''],
    containerNumbers: [''],
    consigneeDetails: [''],
    notifyParty: ['Same as consignee unless otherwise stated'],
    notes: [''],
  });

  ngOnInit(): void {
    this.applyDefaultValues();
    this.refreshTerms();
    this.loadRequestedQuotation();
    if(this.original)this.initialPricing=this.pricingKey();
    this.previousTerms = this.standardTerms();

    this.form.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.message.set('');
      this.invalidField.set('');
      this.refreshTerms();
      this.recalculate();
    });
    this.form.controls.productId.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(productId => {
      const matches = this.catalog.supplierPrices().filter(item => item.productId === productId);
      if (!matches.some(item => item.id === this.form.controls.supplierPriceId.value)) {
        this.form.controls.supplierPriceId.setValue(matches[0]?.id ?? '');
      }
    });
    this.form.controls.containerType.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(type => {
      const settings = this.store.settings();
      this.form.controls.netMtPerContainer.setValue(type === "40' Dry FCL" ? settings.defaultNetMt40Ft : settings.defaultNetMt20Ft);
    });
    this.form.controls.logisticsId.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.refreshNamedPlace());
    this.form.controls.tradeTerm.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.applyTradeTerm());
    this.form.controls.paymentMethod.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(method => this.applyPaymentMethod(method));
    this.refreshTerms();
    this.recalculate();
  }

  readonly partMethods = paymentMethodOptions.filter(o => !['split','custom'].includes(o.value));
  readonly parts = this.form.controls.paymentParts;
  startSplit(): void {
    const method = this.form.controls.paymentMethod;
    method.markAsDirty();
    method.setValue('split');
  }

  buyerTemplates(): QuotationRecord[] {
    return this.store.quotations().filter(q => q.input.buyerId === this.form.controls.buyerId.value && q.id !== this.existingId);
  }

  reuseTerms(id: string): void {
    const source = this.buyerTemplates().find(q => q.id === id);
    if (!source || !confirm('Replace the current payment schedule and buyer document instructions with those from ' + source.quoteNumber + '?')) return;
    const { paymentMethod, paymentParts, paymentTerms, advancePercent, balancePercent, paymentTenorDays, paymentTrigger } = source.input;
    const { buyerDocumentaryWording, specialLegalization, buyerAcknowledgement } = source.document;
    this.form.markAsDirty();
    this.form.patchValue({paymentMethod, paymentParts:structuredClone(paymentParts ?? []), paymentTerms, advancePercent,
      balancePercent, paymentTenorDays, paymentTrigger, buyerDocumentaryWording, specialLegalization, buyerAcknowledgement},
      {emitEvent:false});
    this.form.updateValueAndValidity();
  }
  splitTotal(): number { return this.parts.value.reduce((sum,p) => sum + (p.percent || 0), 0); }

  private part(method: PaymentPart['method'], percent: number): PaymentPart {
    const credit = ['usance-lc','da','open-account'].includes(method);
    const trigger = method === 'advance-tt' ? 'Before production' : method === 'lc-at-sight' ? 'At sight'
      : credit ? 'From bill of lading date' : 'Against documents';
    return { method, percent, trigger, days: credit ? 90 : 0 };
  }

  setParts(parts: PaymentPart[]): void {
    this.parts.markAsDirty();
    this.parts.setValue(parts);
  }

  editPart(index: number, patch: Partial<PaymentPart>): void {
    this.setParts(this.parts.value.map((p,i) => i !== index ? p : patch.method
      ? this.part(patch.method, p.percent) : { ...p, ...patch }));
  }

  addPart(): void { this.setParts([...this.parts.value, this.part('tt', Math.max(0,100 - this.splitTotal()))]); }
  removePart(index: number): void { this.setParts(this.parts.value.filter((_,i) => i !== index)); }

  private standardTerms() {
    const f = this.form.getRawValue();
    const parts = f.paymentMethod === 'split' ? f.paymentParts : undefined;
    const generated = createDefaultQuotationDocument(f.paymentTerms, f.shipmentDays, f.tradeTerm, f.paymentMethod, {
      parts, packaging: this.selectedPackaging(), currency: f.quoteCurrency, place: f.incotermNamedPlace,
      plan: this.defaultShipmentPlan(), sample: this.selectedProduct()?.referenceSample,
    });
    if(this.items.length) {
      generated.qualityPackingInspectionTerms=generated.qualityPackingInspectionTerms
        .replace(/^Packaging:.*$/m,'Packaging: Follow the size, branding, artwork and packing specifications for each line in Annex A.')
        .replace(/^Reference sample:.*$/m,'Reference sample: As specified for each product in Annex A.');
    }
    generated.incotermNamedPlace = this.defaultNamedPlace();
    return generated;
  }

  private previousTerms?: QuotationDocumentDetails;
  private refreshTerms(): void {
    const f = this.form.controls;
    if (f.paymentMethod.value === 'split') {
      const parts = this.parts.value;
      const advance = parts.reduce((sum,p) => sum + (p.method === 'advance-tt' ? p.percent : 0),0);
      this.form.patchValue({ paymentTerms: splitWording(parts), advancePercent: advance, balancePercent: 100 - advance,
        paymentTenorDays: Math.max(0,...parts.map(p => p.days)), paymentTrigger: 'As specified per portion' }, {emitEvent:false});
    }
    const previous = this.previousTerms;
    const generated = this.standardTerms();
    for (const key of ['priceBasis','shipmentPlan','lcOpeningDeadline','lcExpiryPlace','presentationPeriod',
      'lcConfirmation','confirmationCharges','amendmentCharges','documentDiscrepancyCharges','draftLcReview',
      'lcGoverningRules','shipmentCommencement','latestShipmentDateText','paymentSecurityTerms','freightValidity',
      'insuranceForCif','taxesDuties','commercialConditions','qualityPackingInspectionTerms','shipmentDocumentationTerms',
      'standardDocumentsIncluded','additionalDocuments'] as const) {
      if (!previous || f[key].value === previous[key] || (!f[key].dirty && this.legacyDefault(key,f[key].value))) {
        f[key].setValue(generated[key], {emitEvent:false});
      } else if (!f[key].dirty && f[key].value && f[key].value.includes('\n')) {
        // Refresh unchanged clauses while retaining buyer-specific wording elsewhere in a section.
        const before = previous[key].split('\n');
        const after = generated[key].split('\n');
        const lines = f[key].value.split('\n').map(line => {
          const index = before.indexOf(line);
          if (index >= 0 && after[index]) return after[index];
          if (key === 'qualityPackingInspectionTerms' && line === 'Packaging: Bag material, size, printing, private-label or OEM artwork, marking, master-bag configuration and special packing requirements require written approval before production.') return after[1];
          if (key === 'commercialConditions' && line === 'Price basis: The quotation must state one selected trade term and one exact named place or port. Official Incoterms are identified as Incoterms 2020. Prices are in USD per metric ton unless stated otherwise.') return after[0];
          if (key === 'shipmentDocumentationTerms' && line === 'Shipment commencement: After receipt of 100% advance payment by TT, artwork approval and final shipping instructions.') return after[0];
          return line;
        });
        f[key].setValue(lines.join('\n'),{emitEvent:false});
      }
    }
    this.previousTerms = generated;
  }

  private legacyDefault(key: string, value: string): boolean {
    return (key === 'priceBasis' && value === 'USD per MT based on stated quality, packing, quantity and shipment terms')
      || (key === 'shipmentPlan' && value === '')
      || (key === 'shipmentCommencement' && value === 'After receipt of 100% advance payment by TT, artwork approval and final shipping instructions')
      || (key === 'latestShipmentDateText' && value === 'Within ' + this.form.controls.shipmentDays.value + ' days after receiving advance payment');
  }

  private freshReferences(): void {
    for (const type of linkedTypes) {
      const [number,date,status] = docFields[type];
      this.form.controls[number].setValue(this.availableReference(type),{emitEvent:false});
      this.form.controls[date].setValue(todayIso(),{emitEvent:false});
      this.form.controls[status].setValue('Draft',{emitEvent:false});
    }
    this.form.patchValue({ purchaseOrderRef:'N/A', billOfLadingNumber:'', vesselName:'', voyageNumber:'',
      containerNumbers:'', sealNumber:'', stuffingDate:'', shippingMarks:'', piValidity:'', invoiceFreight:'',invoiceInsurance:'',invoiceAdvance:'',deliveryDeadline:'', poDate:'', actualCarrier:'', containerPlan:'', lotDetails:'', creditNumber:'', creditDate:'', issuingBank:'', shipmentDate:'', transportMode:'', etd:'', eta:'', verifiedGrossMassKg:0 },{emitEvent:false});
  }

  readonly comparison = computed(() => {
    if (!this.calculation()) return null;
    const product = this.selectedProduct();
    const supplier = this.selectedSupplier();
    const packaging = this.selectedPackaging();
    const logistics = this.selectedLogistics();
    const agent = this.selectedAgent();
    if (!product || !supplier || !packaging || !logistics || !agent) return null;
    return compareSuppliers(this.calculator, this.buildInput(), {
      product, supplier, packaging, logistics, agent, settings: this.store.settings(),
    }, this.filteredSupplierPrices());
  });

  chooseSupplier(id: string): void {
    const control = this.form.controls.supplierPriceId;
    control.markAsDirty();
    control.setValue(id);
  }

  filteredSupplierPrices(): SupplierPrice[] {
    return this.catalog.supplierPrices().filter(item => item.productId === this.form.controls.productId.value);
  }

  selectedProduct(): Product | undefined { return this.catalog.products().find(item => item.id === this.form.controls.productId.value); }
  selectedSupplier(): SupplierPrice | undefined { return this.catalog.supplierPrices().find(item => item.id === this.form.controls.supplierPriceId.value); }
  selectedPackaging(): PackagingOption | undefined { return this.catalog.packaging().find(item => item.id === this.form.controls.packagingId.value); }
  selectedLogistics(): LogisticsRate | undefined { return this.catalog.logistics().find(item => item.id === this.form.controls.logisticsId.value); }
  selectedAgent(): CommissionAgent | undefined { return this.catalog.agents().find(item => item.id === this.form.controls.agentId.value); }

  selectedCostInclusions(): string[] {
    const term = this.form.controls.tradeTerm.value;
    const lane = this.selectedLogistics();
    const items = ['Rice, processing and packaging'];
    if (term === 'LOCAL') {
      items.push('No local delivery charge is currently added to the LOCAL cost basis.');
    } else if (term === 'FCA') {
      items.push('Configured FCA origin charges (port terminal charge excluded).');
    } else if (['FOB', 'CFR', 'CNF', 'CIF', 'DAP', 'DDP'].includes(term)) {
      items.push('Configured origin and export charges.');
    }
    if (['CFR', 'CNF', 'CIF', 'DAP', 'DDP'].includes(term)) {
      items.push(lane?.freightIncludesInsurance
        ? 'Freight and surcharge; selected freight rate is marked as including insurance.'
        : 'Freight and surcharge.');
    }
    if (term === 'CIF' && !lane?.freightIncludesInsurance) items.push('Separate cargo insurance premium.');
    if (term === 'DAP' || term === 'DDP') items.push('Destination delivery.');
    if (term === 'DDP') items.push('Import clearance, duties and taxes.');
    items.push('Contingency and bank-cost percentages are applied to the EXW/FCA/FOB cost base.');
    if (this.form.controls.paymentTenorDays.value > 0
      || this.form.controls.paymentBankChargesUsd.value > 0
      || this.form.controls.paymentRiskBufferPercent.value > 0) {
      items.push('Payment financing, bank charges and risk buffer are added after the trade-term cost.');
    }
    return items;
  }

  freightIncludesInsuranceInSelectedCost(): boolean {
    return ['CFR', 'CNF', 'CIF', 'DAP', 'DDP'].includes(this.form.controls.tradeTerm.value)
      && this.selectedLogistics()?.freightIncludesInsurance === true;
  }

  get hasCreditLetter(): boolean {
    const method=this.form.controls.paymentMethod.value;
    return method==='custom' || isLcPayment(method) ||
      (method==='split' && this.parts.value.some(p=>isLcPayment(p.method)));
  }

  complement(value:number|null, other:'advancePercent'|'balancePercent') {
    if(value==null || !Number.isFinite(value) || value<0 || value>100)return;
    this.form.controls[other].setValue(Number((100-value).toFixed(6)),{emitEvent:false});
    this.recalculate();
  }

  private applyPaymentMethod(method: PaymentMethod): void {
    if (method === 'split') {
      if (!this.parts.value.length) this.parts.setValue([this.part('lc-at-sight',70),this.part('tt',30)], {emitEvent:false});
      return;
    }
    const presets: Record<Exclude<PaymentMethod,'split'>, { advance: number; balance: number; tenor: number; trigger: string }> = {
      'advance-tt': { advance: 100, balance: 0, tenor: 0, trigger: 'Before production' },
      'tt': { advance: 0, balance: 100, tenor: 0, trigger: 'As agreed by TT' },
      'lc-at-sight': { advance: 0, balance: 100, tenor: 0, trigger: 'At sight against compliant documents' },
      'usance-lc': { advance: 0, balance: 100, tenor: 90, trigger: 'From bill of lading date' },
      'cad': { advance: 0, balance: 100, tenor: 0, trigger: 'Cash against documents' },
      'dp': { advance: 0, balance: 100, tenor: 0, trigger: 'Documents against payment' },
      'da': { advance: 0, balance: 100, tenor: 90, trigger: 'Documents against acceptance' },
      'open-account': { advance: 0, balance: 100, tenor: 30, trigger: 'From invoice / shipment date' },
      'custom': { advance: this.form.controls.advancePercent.value, balance: this.form.controls.balancePercent.value, tenor: this.form.controls.paymentTenorDays.value, trigger: this.form.controls.paymentTrigger.value },
    };
    const preset = presets[method];
    this.form.patchValue({
      paymentTerms: paymentMethodLabel(method),
      advancePercent: preset.advance,
      balancePercent: preset.balance,
      paymentTenorDays: preset.tenor,
      paymentTrigger: preset.trigger,
    }, { emitEvent: false });
    this.recalculate();
  }

  previewQuoteNumber(): string {
    return this.existingQuoteNumber || this.store.nextQuoteNumber(this.form.controls.quoteDate.value, this.form.controls.tradeTerm.value);
  }

  readonly finalIssues = signal<string[]>([]);

  canLeave(): boolean {
    if (this.saving()) return false;
    if (!this.form.dirty) return true;
    if (!confirm('Discard unsaved quotation edits and leave?')) return false;
    this.form.markAsPristine();
    return true;
  }

  @HostListener('window:beforeunload', ['$event'])
  warnOnExit(event: BeforeUnloadEvent): void {
    if (this.form.dirty) {
      event.preventDefault();
      event.returnValue = true;
    }
  }

  next(): void { this.goToStep(Math.min(5, this.step() + 1)); }

  previous(): void { this.goToStep(Math.max(0, this.step() - 1)); }

  goToStep(index: number): void {
    if (this.saving()) return;
    this.message.set('');
    if (index > this.step() && !this.validateThrough(index)) return;
    if (index === 5) {
      const record = this.buildRecord();
      if (!record) return;
      this.finalIssues.set([...new Set([...this.validator.errors(record,this.target??'quotation').map(issue => issue.message),
        ...issueChecks(record,this.target??'quotation'),
        ...linkedTypes.filter(t=>this.form.controls[docFields[t][2]].enabled&&record.document[docFields[t][2]]==='Final').flatMap(t=>issueChecks(record,t))])]);
    }
    this.step.set(index);
    requestAnimationFrame(()=>document.querySelector('.wizard-steps .active')?.scrollIntoView({block:'nearest',inline:'center'}));
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  readonly lines=signal<QuoteLine[]>([]);
  readonly lineError=signal('');
  get items(){return this.form.controls.items.value;}
  suppliersFor(id:string){return this.catalog.supplierPrices().filter(x=>x.productId===id);}
  addLine(){
    const f=this.form.getRawValue();
    const rows=this.items.slice();
    if(!rows.length) rows.push({id:createId('line'),productId:f.productId,supplierPriceId:f.supplierPriceId,
      packagingId:f.packagingId,quantity:mt(f.containers*f.netMtPerContainer),profit:null,share:100});
    const last=rows[rows.length-1];
    rows.push({...last,id:createId('line'),quantity:0,profit:null,share:0});
    this.setLines(rows);
  }
  updateLine(index:number,patch:Partial<ItemDraft>){
    if(patch.productId) patch.supplierPriceId=this.suppliersFor(patch.productId)[0]?.id ?? '';
    this.setLines(this.items.map((r,i)=>i===index?{...r,...patch}:r));
  }
  removeLine(index:number){this.setLines(this.items.filter((_,i)=>i!==index));}
  private setLines(rows:ItemDraft[]){
    const first=rows[0];
    this.form.markAsDirty();
    if(first) {
      this.form.patchValue({productId:first.productId,supplierPriceId:first.supplierPriceId,packagingId:first.packagingId},{emitEvent:false});
      if(rows.length===1 && first.profit!=null){
        const scenario=this.form.controls.scenario.value;
        const key=scenario==='Minimum'?'minimumProfitPercent':scenario==='Premium'?'premiumProfitPercent':'targetProfitPercent';
        this.form.controls[key].setValue(first.profit,{emitEvent:false});
      }
      const qty=mt(rows.reduce((n,r)=>n+(r.quantity||0),0));
      this.form.controls.netMtPerContainer.setValue(qty/Math.max(1,this.form.controls.containers.value),{emitEvent:false});
    }
    this.form.controls.items.setValue(rows.length===1?[]:rows);
  }
  private resolveItems(){
    const rows=this.items.map(row=>({...row,product:this.catalog.products().find(x=>x.id===row.productId)!,
      supplier:this.suppliersFor(row.productId).find(x=>x.id===row.supplierPriceId)!,
      packaging:this.catalog.packaging().find(x=>x.id===row.packagingId)!}));
    const basis=this.form.controls.allocation.value;
    for(const [i,r] of rows.entries()){
      const prefix='Line '+(i+1)+' · ';
      let issue='';
      if(!r.product||!r.supplier||!r.packaging) issue='Select a product, matching supplier and packaging.';
      else if(!(r.quantity>0)||mt(r.quantity)!==r.quantity) issue='Enter a positive quantity in MT, up to six decimals.';
      else if(!(r.packaging.retailBagKg>0)) issue='Check the package weight.';
      else if(r.profit!=null && (!Number.isFinite(r.profit)||r.profit<0||r.profit>=100)) issue='Enter a profit percentage from 0 to below 100.';
      else if(basis==='volume' && !(shipmentPacking(r.quantity,r.packaging).totalCargoVolumeCbm>0)) issue='Volume allocation needs package dimensions.';
      else if(basis==='manual' && !(r.share>0)) issue='Enter a positive share of common costs.';
      if(issue){this.lineError.set(prefix+issue);return [];}
    }
    if(basis==='manual' && rows.length && Math.abs(rows.reduce((n,r)=>n+r.share,0)-100)>0.000001){
      this.lineError.set('Shared cost percentages must total 100%.');return [];
    }
    return rows;
  }

  recalculate(): void {
    if(this.original && this.initialPricing===this.pricingKey()){
      this.lines.set(this.original.lines??[]);
      this.lineError.set('');
      this.calculation.set(this.original.calculation);
      return;
    }
    this.lines.set([]);
    this.lineError.set('');
    const rows=this.resolveItems();
    if(this.items.length){
      if(!rows.length){this.calculation.set(null);return;}
      this.form.controls.netMtPerContainer.setValue(mt(rows.reduce((n,r)=>n+r.quantity,0))/Math.max(1,this.form.controls.containers.value),{emitEvent:false});
    }
    const product = this.selectedProduct();
    const supplier = this.selectedSupplier();
    const packaging = this.selectedPackaging();
    const logistics = this.selectedLogistics();
    const agent = this.selectedAgent();
    if (!product || !supplier || !packaging || !logistics || !agent) {
      this.calculation.set(null);
      return;
    }
    if(rows.length){
      const {lines,result}=mixedCost(this.calculator,this.buildInput(),{product,supplier,packaging,logistics,agent,settings:this.store.settings()},rows,this.form.controls.allocation.value);
      this.lines.set(lines);this.calculation.set(result);return;
    }
    this.calculation.set(this.calculator.calculate(this.buildInput(), {
      product, supplier, packaging, logistics, agent, settings: this.store.settings(),
    }));
  }

  quotedPrice(): number {
    const result = this.calculation();
    if (!result) return 0;
    return this.form.controls.quoteCurrency.value === 'PKR'
      ? result.quotedPriceUsdPerMt * result.quotationFxRate : result.quotedPriceUsdPerMt;
  }

  invoiceTotal(): number {
    const result = this.calculation();
    if (!result) return 0;
    return this.form.controls.quoteCurrency.value === 'PKR'
      ? result.invoiceTotalUsd * result.quotationFxRate : result.invoiceTotalUsd;
  }

  resetDocumentControls(): void {
    this.form.markAsDirty();
    const currentRevision = this.form.controls.revisionNo.value;
    const currentDocumentStatus = this.form.controls.documentStatus.value;
    const currentBuyerRfqRef = this.form.controls.buyerRfqRef.value;
    const generatedDocumentControls = {
      proformaInvoiceNumber: this.form.controls.proformaInvoiceNumber.value,
      proformaInvoiceDate: this.form.controls.proformaInvoiceDate.value,
      proformaInvoiceStatus: this.form.controls.proformaInvoiceStatus.value,
      salesContractNumber: this.form.controls.salesContractNumber.value,
      salesContractDate: this.form.controls.salesContractDate.value,
      salesContractStatus: this.form.controls.salesContractStatus.value,
      commercialInvoiceNumber: this.form.controls.commercialInvoiceNumber.value,
      commercialInvoiceDate: this.form.controls.commercialInvoiceDate.value,
      commercialInvoiceStatus: this.form.controls.commercialInvoiceStatus.value,
      packingListNumber: this.form.controls.packingListNumber.value,
      packingListDate: this.form.controls.packingListDate.value,
      packingListStatus: this.form.controls.packingListStatus.value,
      purchaseOrderRef: this.form.controls.purchaseOrderRef.value,
      billOfLadingNumber: this.form.controls.billOfLadingNumber.value,
      vesselName: this.form.controls.vesselName.value,
      voyageNumber: this.form.controls.voyageNumber.value,
      containerNumbers: this.form.controls.containerNumbers.value,
      consigneeDetails: this.form.controls.consigneeDetails.value,
      notifyParty: this.form.controls.notifyParty.value,
    };
    const defaults = this.standardTerms();
    this.form.patchValue({
      ...defaults,
      revisionNo: currentRevision,
      documentStatus: currentDocumentStatus,
      buyerRfqRef: currentBuyerRfqRef,
      ...generatedDocumentControls,
    });
  }

  private buildRecord(): QuotationRecord | null {
    const buyer = this.catalog.buyers().find(item => item.id === this.form.controls.buyerId.value);
    const product = this.selectedProduct();
    const supplier = this.selectedSupplier();
    const packaging = this.selectedPackaging();
    const logistics = this.selectedLogistics();
    const agent = this.selectedAgent();
    if (!buyer || !product || !supplier || !packaging || !logistics || !agent || !this.calculation()) {
      this.message.set('Check the selected buyer, product, packaging, freight and commission before saving.');
      return null;
    }

    const timestamp = nowIso();
    const input = this.buildInput();
    const document = this.buildDocumentDetails();
    const record: QuotationRecord = {
      id: this.existingId || createId('quote'),
      ...(this.lines().length?{lines:structuredClone(this.lines()),allocation:this.form.controls.allocation.value}:{}),
      createdAt: this.existingId ? (this.store.findQuotation(this.existingId)?.createdAt ?? timestamp) : timestamp,
      updatedAt: timestamp,
      quoteNumber: this.previewQuoteNumber(),
      status: this.revisionSourceId ? 'Draft' : this.existingStatus,
      revisionOfId: this.revisionSourceId || undefined,
      revisionRootId: this.revisionRootId || undefined,
      input,
      document,
      calculation: this.calculation()!,
      calculationVersion: QUOTATION_CALCULATION_VERSION,
      snapshots: {
        buyer: structuredClone(buyer), product: structuredClone(product), supplier: structuredClone(supplier),
        packaging: structuredClone(packaging), logistics: structuredClone(logistics), agent: structuredClone(agent),
        company: structuredClone(this.original?.snapshots.company??this.store.company()),
      },
      notes: this.form.controls.notes.value,
    };

    return record;
  }

  async save(): Promise<void> {
    if (this.saving() || (this.requested&&!this.target) || !this.validateThrough(5)) return;
    const record = this.buildRecord();
    if (!record) return;
    if (record.document.documentStatus === 'Final') {
      const errors = this.validator.errors(record,this.target??'quotation');
      if (errors.length) {
        this.message.set(`Final quotation cannot be saved yet: ${errors[0].message}${errors.length > 1 ? ` (+${errors.length - 1} more checks)` : ''}`);
        this.step.set(5);
        return;
      }
    }

    const issuing = linkedTypes.filter(type => {
      const status = docFields[type][2];
      return record.document[status] === 'Final' && this.form.controls[status].enabled;
    });
    if (issuing.length && !confirm('Lock the following documents as Final? ' + issuing.join(', '))) return;
    if(this.target && !confirm('Replace the final '+titles[this.target]+' for '+record.quoteNumber+'? The previous copy will remain in history.'+
      (this.target==='quotation' && this.store.findQuotation(record.id)?.order?' Check linked order amounts, payment approvals and draft documents after saving.':'')+
      '\nPrevious total USD '+this.original!.calculation.invoiceTotalUsd.toFixed(2)+' · New total USD '+record.calculation.invoiceTotalUsd.toFixed(2)))return;
    if (!this.target && record.document.documentStatus === 'Final' && !confirm('Lock ' + record.quoteNumber + ' revision ' + record.document.revisionNo + ' as Final? Use New revision or enable final edits to make changes.')) return;
    this.saving.set(true);
    try {
      if(this.target)await this.store.correctFinal(record,this.target,this.shipment);
      else await this.store.saveQuotation(record);
      this.form.markAsPristine();
      this.saving.set(false);
      await this.router.navigate(this.shipment?['/orders',record.id,'shipments',this.shipment]:['/quotes',record.id,'print'],
        {queryParams:{document:this.target==='quotation'?undefined:this.target}});
    } catch (error: unknown) {
      this.message.set(error instanceof Error ? error.message : 'The quotation could not be saved.');
    } finally {
      this.saving.set(false);
    }
  }

  private applyDefaultValues(): void {
    const settings = this.store.settings();
    const product = this.catalog.products()[0];
    const supplier = this.catalog.supplierPrices().find(item => item.productId === product?.id);
    const packageOption = this.catalog.packaging()[0];
    const lane = this.catalog.logistics()[0];
    const documentDefaults = createDefaultQuotationDocument('100% Advance TT', settings.defaultShipmentDays, 'FOB', 'advance-tt');
    this.form.patchValue({
      validityDays: settings.defaultValidityDays,
      shipmentDays: settings.defaultShipmentDays,
      spotExchangeRate: settings.spotExchangeRate,
      fxBufferPercent: settings.fxBufferPercent,
      minimumProfitPercent: settings.minimumProfitPercent,
      targetProfitPercent: settings.targetProfitPercent,
      premiumProfitPercent: settings.premiumProfitPercent,
      contingencyPercent: settings.contingencyPercent,
      bankCostPercent: settings.bankCostPercent,
      priceRoundingUsdPerMt: settings.priceRoundingUsdPerMt,
      netMtPerContainer: settings.defaultNetMt20Ft,
      buyerId: this.catalog.buyers()[0]?.id ?? '', productId: product?.id ?? '',
      supplierPriceId: supplier?.id ?? '', packagingId: packageOption?.id ?? '',
      logisticsId: lane?.id ?? '', agentId: this.catalog.agents()[0]?.id ?? '',
      ...documentDefaults,
    }, { emitEvent: false });
    this.form.patchValue({
      proformaInvoiceNumber: this.defaultDocumentNumber('PI'),
      salesContractNumber: this.defaultDocumentNumber('SC'),
      commercialInvoiceNumber: this.defaultDocumentNumber('CI'),
      packingListNumber: this.defaultDocumentNumber('PL'),
      proformaInvoiceDate: todayIso(), salesContractDate: todayIso(),
      commercialInvoiceDate: todayIso(), packingListDate: todayIso(),
    }, { emitEvent: false });
    this.form.controls.incotermNamedPlace.setValue(this.defaultNamedPlace(), { emitEvent: false });
    this.form.controls.shipmentPlan.setValue('', { emitEvent: false });
  }

  private loadRequestedQuotation(): void {
    const editId = this.route.snapshot.paramMap.get('id');
    const copyId = this.route.snapshot.queryParamMap.get('copy');
    let source = this.store.findQuotation(editId || copyId || '');
    if (!source) return;
    if(editId && this.requested && this.store.finalEditing() && Object.hasOwn(titles,this.requested)){
      const type=this.requested as PrintableDocumentType;
      const snapshot=correctionRecord(source,type,this.shipment);
      const original=snapshot?structuredClone(snapshot):undefined;
      if(original && documentStatus(original,type)==='Final'){
        source=original;
        for(const product of [original.snapshots.product,...(original.lines??[]).map(l=>l.product)]){
          const master=this.store.products().find(p=>p.id===product.id);
          if(master&&master.hsCode!==product.hsCode&&(classification(product)||!/^\d{8}$/.test(product.hsCode.replace(/[.\s]/g,'')))&&
            !classification({...product,hsCode:master.hsCode})){
            product.hsCode=master.hsCode;
            this.message.set('A flagged PCT code was refreshed from Master Data. Verify the code before saving.');
          }
        }
        this.original=original;
        this.target=type;
      }
    }
    if(source.lines?.length) this.form.patchValue({allocation:source.allocation ?? 'weight',
      items:source.lines.map(l=>({id:l.id,productId:l.product.id,supplierPriceId:l.supplier.id,packagingId:l.packaging.id,
        quantity:l.quantity,profit:l.profit,share:l.share}))},{emitEvent:false});

    const document = source.document ?? createDefaultQuotationDocument(source.input.paymentTerms, source.input.shipmentDays, source.input.tradeTerm, source.input.paymentMethod);
    if (editId && !this.target && this.store.isQuotationLocked(source)) {
      this.revisionSourceId = source.id;
      this.revisionRootId = source.revisionRootId || source.id;
      this.revisionSourceNo = document.revisionNo;
      this.existingStatus = 'Draft';
      this.existingQuoteNumber = source.quoteNumber;
      this.form.patchValue({
        ...source.input,
        ...document,
        quoteDate: todayIso(),
        revisionNo: this.store.nextRevisionNo(source.quoteNumber),
        documentStatus: 'Draft',
        notes: source.notes,
      }, { emitEvent: false });
      this.freshReferences();
      return;
    }

    if (editId) {
      this.existingId = source.id;
      this.existingStatus = source.status;
      this.existingQuoteNumber = source.quoteNumber;
      this.revisionRootId = source.revisionRootId || source.id;
    }
    this.form.patchValue({
      ...source.input,
      ...document,
      revisionNo: copyId ? '00' : document.revisionNo,
      documentStatus: copyId ? 'Draft' : document.documentStatus,
      notes: source.notes,
    }, { emitEvent: false });
    if (copyId) {
      this.form.controls.quoteDate.setValue(todayIso(),{emitEvent:false});
      this.freshReferences();
    } else if(this.target){
      this.form.controls.documentStatus.disable({emitEvent:false});
      this.form.controls.revisionNo.disable({emitEvent:false});
      for(const type of linkedTypes){
        const [number,date,status]=docFields[type];
        this.form.controls[status].disable({emitEvent:false});
        if(type!==this.target && (this.target!=='quotation'||document[status]==='Final')){
          this.form.controls[number].disable({emitEvent:false});
          this.form.controls[date].disable({emitEvent:false});
        }
        if(this.shipment)this.form.controls[number].disable({emitEvent:false});
      }
      if(this.target==='commercial-invoice'||this.target==='packing-list'){
        const current=this.store.findQuotation(editId!)!.document;
        this.form.patchValue({proformaInvoiceNumber:current.proformaInvoiceNumber,proformaInvoiceDate:current.proformaInvoiceDate,
          proformaInvoiceStatus:current.proformaInvoiceStatus,salesContractStatus:current.salesContractStatus,
          salesContractDate:current.salesContractDate,salesContractNumber:current.salesContractNumber},{emitEvent:false});
      }
      if(this.target==='packing-list'&&this.shipment){
        const invoice=correctionRecord(this.store.findQuotation(editId!)!,'commercial-invoice',this.shipment);
        if(invoice)this.form.patchValue({commercialInvoiceNumber:invoice.document.commercialInvoiceNumber,commercialInvoiceDate:invoice.document.commercialInvoiceDate},{emitEvent:false});
      }
      if(this.target==='packing-list'&&!this.shipment){
        const live=this.store.findQuotation(editId!)!;
        this.form.patchValue({commercialInvoiceNumber:live.document.commercialInvoiceNumber,commercialInvoiceDate:live.document.commercialInvoiceDate},{emitEvent:false});
      }
      if(this.target!=='quotation'||this.route.snapshot.queryParamMap.has('controls'))this.step.set(4);
    } else {
      for (const type of linkedTypes) {
        const keys = docFields[type];
        if (document[keys[2]] === 'Final') for (const key of keys) this.form.controls[key].disable({emitEvent:false});
      }
    }
  }

  proposeClauses(){
    const field=this.form.controls.agreedTerms;
    if(field.value.trim())return;
    field.setValue([
      'Changes and priority: Both parties must sign amendments. Signed amendments take priority over this contract, then its annex and the referenced quotation. Conflicting PO terms require express written acceptance.',
      'Artwork: Buyer approval of final artwork, marks and packing is required before branded production. Later changes require written agreement on cost and delivery.',
      'Risk and ownership: Risk passes under the named delivery term. Title passes on full payment to the extent permitted by applicable law.',
      'Delay and default: Give prompt written notice of missed payment or performance. Agree a cure period in writing before suspension or cancellation. Document any committed costs and losses.',
      'Force majeure: Notify the other party promptly of events beyond reasonable control, provide evidence, mitigate delay and agree a revised schedule or termination in writing.',
      'Demurrage and detention: Each party bears documented charges attributable to its delay, subject to the agreed delivery term.',
      'Liability: Each party must mitigate loss. Any agreed limits remain subject to mandatory law.'
    ].join('\n'));
    field.markAsDirty();
  }

  private buildInput(): QuotationInput {
    const raw = this.form.getRawValue();
    return {
      quoteDate: raw.quoteDate, validityDays: raw.validityDays, buyerId: raw.buyerId,
      tradeTerm: raw.tradeTerm, scenario: raw.scenario, quoteCurrency: raw.quoteCurrency,
      productId: raw.productId, supplierPriceId: raw.supplierPriceId, packagingId: raw.packagingId,
      logisticsId: raw.logisticsId, containerType: raw.containerType, containers: raw.containers,
      netMtPerContainer: raw.netMtPerContainer, paymentTerms: raw.paymentTerms,
      paymentParts: raw.paymentMethod === 'split' ? raw.paymentParts : undefined,
      paymentMethod: raw.paymentMethod, advancePercent: raw.advancePercent, balancePercent: raw.balancePercent,
      paymentTenorDays: raw.paymentTenorDays, paymentTrigger: raw.paymentTrigger,
      paymentFinancingAnnualPercent: raw.paymentFinancingAnnualPercent,
      paymentBankChargesUsd: raw.paymentBankChargesUsd, paymentRiskBufferPercent: raw.paymentRiskBufferPercent,
      shipmentDays: raw.shipmentDays, agentId: raw.agentId, spotExchangeRate: raw.spotExchangeRate,
      fxBufferPercent: raw.fxBufferPercent, profitMethod: raw.profitMethod,
      minimumProfitPercent: raw.minimumProfitPercent, targetProfitPercent: raw.targetProfitPercent,
      premiumProfitPercent: raw.premiumProfitPercent, contingencyPercent: raw.contingencyPercent,
      bankCostPercent: raw.bankCostPercent, priceRoundingUsdPerMt: raw.priceRoundingUsdPerMt,
      buyerTargetUsdPerMt: raw.buyerTargetUsdPerMt ?? 0,
    };
  }

  private buildDocumentDetails(): QuotationDocumentDetails {
    const raw = this.form.getRawValue();
    return {
      revisionNo: raw.revisionNo, buyerRfqRef: raw.buyerRfqRef || 'N/A', documentStatus: raw.documentStatus,
      quantityTolerancePercent: raw.quantityTolerancePercent, incotermNamedPlace: raw.incotermNamedPlace || this.defaultNamedPlace(),
      priceBasis: raw.priceBasis, finalInvoiceBasis: raw.finalInvoiceBasis,
      shipmentPlan: raw.shipmentPlan || this.defaultShipmentPlan(), lcOpeningDeadline: raw.lcOpeningDeadline,
      partialShipment: raw.partialShipment, transshipment: raw.transshipment,
      vesselService: raw.vesselService, containerStuffing: raw.containerStuffing,
      stuffingDate: raw.stuffingDate, sealNumber: raw.sealNumber,
      verifiedGrossMassKg: raw.verifiedGrossMassKg ?? 0, etd: raw.etd, eta: raw.eta,
      shipmentCommencement: raw.shipmentCommencement, latestShipmentDateText: raw.latestShipmentDateText,
      lcExpiryPlace: raw.lcExpiryPlace, presentationPeriod: raw.presentationPeriod,
      lcConfirmation: raw.lcConfirmation, confirmationCharges: raw.confirmationCharges,
      bankCharges: raw.bankCharges, amendmentCharges: raw.amendmentCharges,
      documentDiscrepancyCharges: raw.documentDiscrepancyCharges, draftLcReview: raw.draftLcReview,
      lcGoverningRules: raw.lcGoverningRules, freightValidity: raw.freightValidity,
      insuranceForCif: raw.insuranceForCif, taxesDuties: raw.taxesDuties,
      specialLegalization: raw.specialLegalization, buyerDocumentaryWording: raw.buyerDocumentaryWording,
      finalShipmentInstructions: raw.finalShipmentInstructions, standardDocumentsIncluded: raw.standardDocumentsIncluded,
      additionalDocuments: raw.additionalDocuments, commercialConditions: raw.commercialConditions,
      qualityPackingInspectionTerms: raw.qualityPackingInspectionTerms,
      shipmentDocumentationTerms: raw.shipmentDocumentationTerms, paymentSecurityTerms: raw.paymentSecurityTerms,
      authenticityAcceptanceTerms: raw.authenticityAcceptanceTerms, securityNotice: raw.securityNotice,
      buyerAcknowledgement: raw.buyerAcknowledgement,
      proformaInvoiceNumber: raw.proformaInvoiceNumber || this.defaultDocumentNumber('PI'),
      proformaInvoiceDate: raw.proformaInvoiceDate || raw.quoteDate,
      proformaInvoiceStatus: raw.proformaInvoiceStatus,
      salesContractNumber: raw.salesContractNumber || this.defaultDocumentNumber('SC'),
      salesContractDate: raw.salesContractDate || raw.quoteDate,
      salesContractStatus: raw.salesContractStatus,
      commercialInvoiceNumber: raw.commercialInvoiceNumber || this.defaultDocumentNumber('CI'),
      commercialInvoiceDate: raw.commercialInvoiceDate || raw.quoteDate,
      commercialInvoiceStatus: raw.commercialInvoiceStatus,
      packingListNumber: raw.packingListNumber || this.defaultDocumentNumber('PL'),
      packingListDate: raw.packingListDate || raw.quoteDate,
      packingListStatus: raw.packingListStatus,
      purchaseOrderRef: raw.purchaseOrderRef || 'N/A', billOfLadingNumber: raw.billOfLadingNumber,
      invoiceFreight:raw.invoiceFreight,invoiceInsurance:raw.invoiceInsurance,invoiceAdvance:raw.invoiceAdvance,deliveryDeadline:raw.deliveryDeadline,
      piValidity: raw.piValidity,
      poDate: raw.poDate,
      importerId: raw.importerId,
      destinationCountry: raw.destinationCountry,
      actualCarrier: raw.actualCarrier,
      lotDetails: raw.lotDetails,
      containerPlan: raw.containerPlan,
      creditNumber: raw.creditNumber,
      creditDate: raw.creditDate,
      issuingBank: raw.issuingBank,
      governingLaw: raw.governingLaw,
      disputeTerms: raw.disputeTerms,
      claimTerms: raw.claimTerms,
      agreedTerms: raw.agreedTerms,
      shippingMarks: raw.shippingMarks, transportMode: raw.transportMode, shipmentDate: raw.shipmentDate,
      vesselName: raw.vesselName, voyageNumber: raw.voyageNumber,
      containerNumbers: raw.containerNumbers, consigneeDetails: raw.consigneeDetails,
      notifyParty: raw.notifyParty,
    };
  }

  private refreshNamedPlace(): void {
    this.form.controls.incotermNamedPlace.setValue(this.defaultNamedPlace(), { emitEvent: false });
  }

  private applyTradeTerm(): void {
    this.refreshNamedPlace();
    if (!this.existingId && !this.revisionSourceId) {
      for (const type of linkedTypes) {
        const control = this.form.controls[docFields[type][0]];
        if (!control.dirty) control.setValue(this.availableReference(type),{emitEvent:false});
      }
    }
  }

  private defaultNamedPlace(): string {
    const lane = this.selectedLogistics();
    const term = this.form.controls.tradeTerm.value;
    if (term === 'EXW') return this.store.company().processingFacility || this.store.company().address;
    if (term === 'FCA' || term === 'FOB') return lane?.portOfLoading ?? '';
    return lane?.portOfDischarge ?? '';
  }

  private defaultShipmentPlan(): string {
    const selected = this.form.controls.containerType.value;
    if (selected === 'LCL') return `${this.form.controls.netMtPerContainer.value} MT LCL shipment, subject to final consolidation plan`;
    const type = selected.startsWith("20'") ? '20 ft FCL' : '40 ft FCL';
    return `${this.form.controls.containers.value} x ${type}, subject to final loading plan`;
  }

  private defaultDocumentNumber(prefix: 'PI' | 'SC' | 'CI' | 'PL'): string {
    const type = { PI: 'proforma', SC: 'sales-contract', CI: 'commercial-invoice', PL: 'packing-list' }[prefix] as
      'proforma' | 'sales-contract' | 'commercial-invoice' | 'packing-list';
    return this.availableReference(type);
  }

  private availableReference(type: typeof linkedTypes[number]): string {
    const base = deriveDocumentNumber(this.previewQuoteNumber(), type);
    const used = new Set(this.store.quotations()
      .filter(q => q.id !== this.existingId)
      .map(q => documentNumber(q,type).toUpperCase()));
    if (!used.has(base.toUpperCase())) return base;
    // A local and an export quote can share a numeric suffix. Revisions also reuse the quote number.
    const suffix = this.revisionSourceId ? 'R' + this.form.controls.revisionNo.value :
      this.form.controls.tradeTerm.value === 'LOCAL' ? 'LQ' : 'EQ';
    const candidate = base + '-' + suffix;
    let value = candidate;
    for (let sequence = 2; used.has(value.toUpperCase()); sequence++) value = candidate + '-' + sequence;
    return value;
  }

  private validateThrough(end: number): boolean {
    const f = this.form.controls;
    const groups = [
      ['revisionNo','documentStatus','quoteDate','validityDays','buyerId','tradeTerm','scenario','quoteCurrency','paymentMethod','paymentTerms','advancePercent','balancePercent','paymentTenorDays','paymentTrigger','shipmentDays'],
      ['productId','supplierPriceId','packagingId'],
      ['logisticsId','incotermNamedPlace','containerType','containers','netMtPerContainer'],
      ['agentId','spotExchangeRate','fxBufferPercent','profitMethod','minimumProfitPercent','targetProfitPercent','premiumProfitPercent','contingencyPercent','bankCostPercent','priceRoundingUsdPerMt','paymentFinancingAnnualPercent','paymentBankChargesUsd','paymentRiskBufferPercent','buyerTargetUsdPerMt'],
    ];
    groups.push(Object.keys(f).filter(name => !groups.flat().includes(name)));
    for (let i = 0; i < end; i++) {
      for (const name of groups[i]) {
        const control = this.form.get(name)!;
        control.markAsTouched();
        if (control.invalid || (control.hasValidator(Validators.required) && typeof control.value === 'string' && !control.value.trim())) {
          const label = name.replace(/([A-Z])/g, ' $1').toLowerCase().replace(/ id$/, '');
          const rule = control.errors?.['min'] ? 'Minimum is ' + control.errors['min'].min
            : control.errors?.['max'] ? 'Maximum is ' + control.errors['max'].max : 'A value is required';
          return this.problem(i, name, 'Check ' + label + '. ' + rule + '.');
        }
      }
      if (i === 0) {
        if (!this.catalog.buyers().some(b => b.id === f.buyerId.value)) return this.problem(i, 'buyerId', 'Select an available buyer.');
        if (f.paymentMethod.value === 'split' && splitError(this.parts.value))
          return this.problem(i, 'paymentMethod', splitError(this.parts.value));
        if (Math.abs(f.advancePercent.value + f.balancePercent.value - 100) > 0.001)
          return this.problem(i, 'advancePercent', 'Advance and balance percentages must total 100%.');
        if (f.paymentMethod.value === 'advance-tt' && f.advancePercent.value !== 100)
          return this.problem(i, 'advancePercent', '100% Advance TT requires 100% advance. Choose TT for split payments.');
        if (['usance-lc','da','open-account'].includes(f.paymentMethod.value) && f.paymentTenorDays.value <= 0)
          return this.problem(i, 'paymentTenorDays', 'Enter a positive payment tenor for credit terms.');
        if (this.store.hasRevision(this.previewQuoteNumber(), f.revisionNo.value, this.existingId))
          return this.problem(i, 'revisionNo', 'This quotation number and revision already exist. Choose another revision.');
      }
      if (i === 1) {
        if(this.lineError()) return this.problem(i,'items',this.lineError());
        if (!this.selectedProduct()) return this.problem(i, 'productId', 'Select an available product.');
        if (this.selectedSupplier()?.productId !== f.productId.value) return this.problem(i, 'supplierPriceId', 'Choose a supplier price for this product.');
        if (!this.selectedPackaging()) return this.problem(i, 'packagingId', 'Choose available packaging.');
      }
      if (i === 2) {
        if (!this.selectedLogistics()) return this.problem(i, 'logisticsId', 'Select an available freight rate.');
        if (!Number.isInteger(f.containers.value)) return this.problem(i, 'containers', 'Use a whole number of containers or lots.');
      }
      if (i === 3 && !this.selectedAgent()) return this.problem(i, 'agentId', 'Choose an available commission option.');
      if (i === 4 && f.etd.value && f.eta.value && f.eta.value < f.etd.value)
        return this.problem(i, 'eta', 'Arrival cannot be earlier than departure.');
    }
    return true;
  }

  private problem(index: number, field: string, message: string): false {
    this.step.set(index);
    this.message.set(message);
    this.invalidField.set(field);
    requestAnimationFrame(() => {
      const element = document.querySelector<HTMLElement>('[formControlName="' + field + '"]');
      for(let node=element?.parentElement;node;node=node.parentElement){
        if(node instanceof HTMLDetailsElement)node.open=true;
      }
      element?.focus({ preventScroll: true });
      element?.scrollIntoView({ block: 'center' });
    });
    return false;
  }

  readonly invalidField = signal('');
  get dirty() { return this.form.dirty; }
}
