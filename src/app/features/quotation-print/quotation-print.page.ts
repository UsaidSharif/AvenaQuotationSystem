import { CurrencyPipe, DatePipe, DecimalPipe } from '@angular/common';
import { NgTemplateOutlet } from '@angular/common';
import { lineRecords } from '../../core/services/mixed-quote';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { PrintableDocumentType, QuotationRecord } from '../../core/models/domain.models';
import { AppStoreService } from '../../core/services/app-store.service';
import { QuotationValidationService } from '../../core/services/quotation-validation.service';
import { isShippingDocument, shipmentCopy } from '../../core/services/shipment-documents';
import {
  pdfName,
  documentDate as resolveDocumentDate,
  documentNumber as resolveDocumentNumber,
  documentStatus as resolveDocumentStatus,
} from '../../shared/utils/document-identifiers';

@Component({
  imports: [RouterLink, CurrencyPipe, DatePipe, DecimalPipe, NgTemplateOutlet],
  templateUrl: './quotation-print.page.html',
  styleUrls: ['./quotation-print.page.scss', './document-tools.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class QuotationPrintPage implements OnInit {
  readonly lineRecords=lineRecords;
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  readonly store = inject(AppStoreService);
  private readonly validator = inject(QuotationValidationService);
  readonly id = this.route.snapshot.paramMap.get('id') ?? '';
  readonly shipmentId = this.route.snapshot.paramMap.get('shipmentId');
  readonly source = computed(() => this.store.findQuotation(this.id));
  readonly shipment = computed(() => this.source()?.order?.tracking?.shipments.find(s=>s.id===this.shipmentId));
  readonly quote = computed(() => {
    const type = this.documentType();
    const source = this.source();
    if (this.shipmentId) return source && isShippingDocument(type) ? shipmentCopy(source,this.shipmentId,type) : undefined;
    return type === 'quotation' ? source : source?.frozen?.[type] ?? source;
  });
  readonly working = signal(false);
  async convert(): Promise<void> {
    const reference = prompt('Create a sales order from this accepted revision. Enter the buyer PO reference, or leave blank if pending.', this.source()?.document.purchaseOrderRef || '');
    if (reference === null) return;
    this.working.set(true);
    try { await this.store.convertToOrder(this.id,reference); }
    catch (error) { this.validationMessage.set(error instanceof Error ? error.message : 'Could not save order.'); }
    finally { this.working.set(false); }
  }
  readonly signed = signal(false);
  readonly filename = computed(() => this.quote() ? pdfName(this.quote()!,this.documentType()) : '');
  readonly compareId = signal('');
  readonly revisions = computed(() => this.store.quotations().filter(q => q.id !== this.id && q.quoteNumber === this.source()?.quoteNumber));
  readonly comparison = computed(() => this.revisions().find(q => q.id === this.compareId()));
  readonly documentType = signal<PrintableDocumentType>('quotation');
  readonly validationIssues = computed(() => {
    const record = this.quote();
    if (!record) return [];
    const issues = this.validator.validateForDocument(record, this.documentType());
    if (this.shipmentId && this.documentStatus(record)==='Draft') {
      const bags = record.calculation.loading.totalNetKg / record.snapshots.packaging.retailBagKg;
      if (this.documentType()==='packing-list' && Math.abs(bags-Math.round(bags))>1e-7)
        issues.push({code:'part-bag',level:'warning',message:'Quantity does not fill an exact number of bags. Check the rounded-up count and actual weights before issue.'});
      if (this.source()?.order?.tracking?.stage==='Cancelled')
        issues.push({code:'cancelled',level:'error',message:'This order is cancelled. Only final copies can be printed.'});
      const s = this.shipment();
      const other = s?.issued?.invoice ?? s?.issued?.packing;
      if (s && other && (['bill','vessel','voyage','containers','seals','departed','carrier','mode'] as const)
        .some(k => other[k] && other[k] !== s[k]))
        issues.push({code:'pair',level:'warning',message:'Shipping details differ from the other final document. Verify both copies before issue.'});
    }
    return issues;
  });
  readonly validationErrors = computed(() => this.validationIssues().filter(item => item.level === 'error'));
  readonly validationWarnings = computed(() => this.validationIssues().filter(item => item.level === 'warning'));
  readonly validationMessage = signal('');
  readonly recalculating = signal(false);
  readonly recalculationMessage = signal('');
  readonly recalculationError = signal('');

  ngOnInit(): void {
    this.compareId.set(this.revisions()[0]?.id ?? '');
    const type = this.route.snapshot.queryParamMap.get('document');
    if (this.shipmentId) {
      this.setDocument(type==='packing-list' ? type : 'commercial-invoice');
      return;
    }
    if (type === 'proforma' || type === 'commercial-invoice' || type === 'sales-contract' || type === 'packing-list') this.setDocument(type);
  }

  setDocument(type: PrintableDocumentType): void {
    if (this.working()) return;
    if (this.shipmentId && this.route.snapshot.queryParamMap.get('document') !== type)
      void this.router.navigate([], {relativeTo:this.route,queryParams:{document:type},replaceUrl:true});
    this.signed.set(false);
    this.documentType.set(type);
    this.validationMessage.set('');
  }

  async recalculateSavedDraft(): Promise<void> {
    const current = this.quote();
    if (!current || this.store.isQuotationLocked(current) || this.recalculating()) return;
    this.recalculating.set(true);
    this.recalculationMessage.set('');
    this.recalculationError.set('');
    try {
      await this.store.recalculateDraftQuotation(current.id);
      this.recalculationMessage.set('Draft recalculated with current rules and saved to the data file.');
    } catch (error: unknown) {
      this.recalculationError.set(error instanceof Error ? error.message : 'The Draft could not be recalculated.');
    } finally {
      this.recalculating.set(false);
    }
  }
  async documentAction(finalize: boolean): Promise<void> {
    if (this.working() || !this.quote() || this.validationErrors().length) return;
    if (finalize && !confirm('Lock ' + this.documentNumber(this.quote()!) + ' as Final? ' +
      (this.shipmentId ? 'This copy and the shipment quantity will be locked.' : 'Future edits require a new quotation revision.'))) return;
    this.working.set(true);
    this.validationMessage.set('');
    try {
      const type = this.documentType();
      if (this.shipmentId && isShippingDocument(type)) await this.store.shipmentAction(this.id,this.shipmentId,type,finalize);
      else await this.store.documentAction(this.id,type,finalize);
      if (!finalize) {
        const previous = document.title;
        try {
          document.title = this.filename().replace(/\.pdf$/, '');
          window.print();
        } finally { document.title = previous; }
      }
    } catch (error) {
      this.validationMessage.set(error instanceof Error ? error.message : 'Document action failed.');
    } finally { this.working.set(false); }
  }

  unitPrice(record: QuotationRecord): number {
    return record.input.quoteCurrency === 'PKR'
      ? record.calculation.quotedPriceUsdPerMt * record.calculation.quotationFxRate
      : record.calculation.quotedPriceUsdPerMt;
  }

  totalValue(record: QuotationRecord): number {
    return record.input.quoteCurrency === 'PKR'
      ? record.calculation.invoiceTotalUsd * record.calculation.quotationFxRate
      : record.calculation.invoiceTotalUsd;
  }

  validUntil(record: QuotationRecord): Date {
    const value = new Date(`${record.input.quoteDate}T00:00:00`);
    value.setDate(value.getDate() + record.input.validityDays);
    return value;
  }

  documentNumber(record: QuotationRecord, type = this.documentType()): string {
    return resolveDocumentNumber(record, type);
  }

  documentDate(record: QuotationRecord, type = this.documentType()): string {
    return resolveDocumentDate(record, type);
  }

  documentStatus(record: QuotationRecord, type = this.documentType()): string {
    return resolveDocumentStatus(record, type);
  }

  productDisplay(record: QuotationRecord): string {
    const product = record.snapshots.product;
    const variety = product.variety.trim();
    const process = product.process.trim();
    const lowerVariety = variety.toLowerCase();
    const significant = process.toLowerCase().split(/[\/() -]+/).filter(word => word.length > 3);
    const containsProcess = significant.some(word => lowerVariety.includes(word));
    const base = containsProcess || !process ? variety : `${variety} ${process}`;
    return /\brice\b/i.test(base) ? base : `${base} Rice`;
  }

  destinationPort(record: QuotationRecord): string {
    return ['CFR', 'CNF', 'CIF', 'DAP', 'DDP'].includes(record.input.tradeTerm)
      ? record.snapshots.logistics.portOfDischarge || 'N/A'
      : 'N/A';
  }

  incotermText(record: QuotationRecord): string {
    if (record.input.tradeTerm === 'LOCAL') return `Local Delivery — ${record.document.incotermNamedPlace || record.snapshots.logistics.portOfDischarge}`;
    const place = record.document.incotermNamedPlace || this.fallbackNamedPlace(record);
    if (record.input.tradeTerm === 'CNF') return `CNF ${place} (commercial shorthand, CFR cost basis)`;
    return `${record.input.tradeTerm} ${place} — Incoterms® 2020`;
  }

  shipmentPlan(record: QuotationRecord): string {
    if (record.document.shipmentPlan) return record.document.shipmentPlan;
    if (record.input.containerType === 'LCL') return `${record.calculation.loading.totalNetMt} MT LCL, subject to final consolidation plan`;
    const size = record.input.containerType.startsWith("20'") ? '20 ft FCL' : '40 ft FCL';
    return `${record.input.containers} x ${size}, subject to final loading plan`;
  }



  footerPhone(record: QuotationRecord): string {
    const parts = (record.snapshots.company.phone || '').split('/').map(value => value.trim()).filter(Boolean);
    return parts.at(-1) || record.snapshots.company.phone || '';
  }

  approxGrossWeight(record: QuotationRecord): number {
    return record.snapshots.packaging.approxGrossWeightKg || record.snapshots.packaging.retailBagKg;
  }

  tareWeight(record: QuotationRecord): number {
    return record.calculation.loading.totalPackagingTareKg;
  }

  grossWeight(record: QuotationRecord): number {
    return record.calculation.loading.totalNetKg + this.tareWeight(record);
  }

  packageCount(record: QuotationRecord): number {
    const loading = record.calculation.loading;
    return loading.totalMasterBags || loading.totalCartons || loading.totalBags;
  }

  packageType(record: QuotationRecord): string {
    const loading = record.calculation.loading;
    if (loading.totalMasterBags) return 'Master Bags';
    if (loading.totalCartons) return 'Cartons';
    return 'Bags';
  }

  packageDimensions(record: QuotationRecord): string {
    const packaging = record.snapshots.packaging;
    if (packaging.lengthCm <= 0 || packaging.widthCm <= 0 || packaging.heightCm <= 0) return 'N/A';
    return `${packaging.lengthCm} x ${packaging.widthCm} x ${packaging.heightCm} cm`;
  }

  consignee(record: QuotationRecord): string {
    return record.document.consigneeDetails?.trim()
      || [record.snapshots.buyer.companyName, record.snapshots.buyer.address, record.snapshots.buyer.city, record.snapshots.buyer.country]
        .filter(Boolean).join(', ');
  }

  percent(value: number | null, suffix = ' maximum'): string {
    if (value == null) return 'Not specified';
    return `${Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}%${suffix}`;
  }

  contractAcceptance(value: string): string[] {
    return this.splitTerms(value).map(term =>
      term === 'Quotation status: This document is an offer and does not by itself constitute a final sales contract.'
        ? 'Quotation status: The referenced quotation was an offer. This sales contract records the agreed terms.'
        : term);
  }

  splitTerms(value: string): string[] {
    return (value || '').split(/\r?\n/).map(item => item.trim()).filter(Boolean);
  }

  termLabel(value: string): string {
    const index = value.indexOf(':');
    return index >= 0 ? value.slice(0, index + 1) : '';
  }

  termBody(value: string): string {
    const index = value.indexOf(':');
    return index >= 0 ? ` ${value.slice(index + 1).trim()}` : value;
  }

  private fallbackNamedPlace(record: QuotationRecord): string {
    if (record.input.tradeTerm === 'EXW') return record.snapshots.company.processingFacility || record.snapshots.company.address;
    if (record.input.tradeTerm === 'FCA' || record.input.tradeTerm === 'FOB') return record.snapshots.logistics.portOfLoading;
    return record.snapshots.logistics.portOfDischarge;
  }
}
