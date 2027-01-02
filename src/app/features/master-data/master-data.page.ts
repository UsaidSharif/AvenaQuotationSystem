import { ChangeDetectionStrategy, Component, HostListener, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  Buyer, CommissionAgent, LogisticsRate, PackagingOption, Product, SupplierPrice,
} from '../../core/models/domain.models';
import { AppStoreService } from '../../core/services/app-store.service';
import { todayIso } from '../../shared/utils/ids';

@Component({
  imports: [FormsModule],
  templateUrl: './master-data.page.html',
  styleUrl: './master-data.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MasterDataPage {
  readonly store = inject(AppStoreService);
  // Keep incomplete edits separate from every record included in a file write.
  readonly rows = {
    product: structuredClone(this.store.products()),
    supplier: structuredClone(this.store.supplierPrices()),
    packaging: structuredClone(this.store.packaging()),
    logistics: structuredClone(this.store.logistics()),
    agent: structuredClone(this.store.agents()),
    buyer: structuredClone(this.store.buyers()),
  };
  private readonly originals = new Map<object,string>(
    Object.values(this.rows).flat().map(row => [row, JSON.stringify(row)] as const)
  );
  private readonly pending = new Set<object>();
  get dirty() { return this.pending.size > 0; }
  edited(row: object) {
    if (this.originals.get(row) === JSON.stringify(row)) this.pending.delete(row);
    else this.pending.add(row);
    this.message.set('');
  }
  isPending(row: object) { return this.pending.has(row); }
  canLeave() {
    return !this.store.fileBusy() && (!this.dirty || confirm('Discard unsaved master data changes?'));
  }
  @HostListener('window:beforeunload', ['$event'])
  warn(event: BeforeUnloadEvent) { if (this.dirty) event.preventDefault(); }

  readonly active = signal<'products'|'suppliers'|'packaging'|'logistics'|'agents'|'buyers'>('products');
  readonly message = signal('');
  readonly expanded = signal<Set<string>>(new Set());
  readonly error = signal('');

  setTab(value: 'products'|'suppliers'|'packaging'|'logistics'|'agents'|'buyers'): void { this.active.set(value); this.message.set(''); this.error.set(''); }
  isExpanded(id: string): boolean { return this.expanded().has(id); }
  toggleExpanded(id: string): void {
    const next = new Set(this.expanded());
    next.has(id) ? next.delete(id) : next.add(id);
    this.expanded.set(next);
  }
  productName(id: string): string { const p = this.store.products().find(item => item.id === id); return p ? `${p.code} — ${p.variety}` : 'Unknown product'; }

  async addProduct(): Promise<void> {
    const item = this.store.newRecord<Product>('product', {
      code: 'NEW', commodity: 'Rice', variety: '', process: '', brokenPercent: 0, aglMm: 0,
      moistureMaxPercent: 14, yellowGrainsMaxPercent: 0, damagedDiscolouredMaxPercent: 0,
      paddyGrainsPercent: 0, chalkyGrainsMaxPercent: 0, foreignMatterPercent: 0,
      otherVarietiesAdmixtureMaxPercent: 0, sortexStatus: 'Color Sorted', millingDegreePolish: 'Double Polished',
      samplingBasis: 'As per buyer’s requirement', gmoStatus: 'Non GMO - subject to certification if required',
      referenceSample: 'N/A', cropYear: '', moqMt: 25, hsCode: '10063010', origin: 'Pakistan', notes: '',
      id: '', createdAt: '', updatedAt: '',
    });
    this.rows.product.unshift(item);
    this.edited(item);
    this.expanded.update(current => new Set(current).add(item.id));
  }

  async addSupplier(): Promise<void> {
    const item = this.store.newRecord<SupplierPrice>('supplier', {
      supplierName: '', productId: this.store.products()[0]?.id ?? '', ricePricePkrPerMt: 0,
      processingPkrPerMt: 0, otherPkrPerMt: 0, validFrom: todayIso(), validTo: todayIso(), stockMt: 0, notes: '',
      id: '', createdAt: '', updatedAt: '',
    });
    this.rows.supplier.unshift(item);
    this.edited(item);
  }

  async addPackaging(): Promise<void> {
    const item = this.store.newRecord<PackagingOption>('pack', {
      code: 'NEW-PACK', description: '', bagType: 'BOPP laminated bags', retailBagKg: 1,
      brandingType: 'Private Label', outerPackType: 'Carton', bagsPerMasterBag: 0,
      masterBagRatePkr: 0, masterBagTareKg: 0,
      bagsPerCarton: 1, cartonNetKg: 1, approxGrossWeightKg: 1, printing: 'Buyer private-label',
      artworkReference: 'N/A', artworkApproval: 'Required in writing before production', closure: 'Machine stitched',
      palletization: "Cargo palletized on the floor of 20’ FCL container", cylinderPlateCharges: 'After the approval of design',
      specialPackingNotes: 'As per buyer’s requirement', packingCostBasis: 'Included only as stated in the final price except cylinder charges',
      bagRatePkr: 0, cartonRatePkr: 0, bagTareGrams: 0, cartonTareKg: 0,
      lengthCm: 0, widthCm: 0, heightCm: 0, volumeCbm: 0, supplier: '', validTo: todayIso(),
      id: '', createdAt: '', updatedAt: '',
    });
    this.rows.packaging.unshift(item);
    this.edited(item);
    this.expanded.update(current => new Set(current).add(item.id));
  }

  async addLogistics(): Promise<void> {
    const item = this.store.newRecord<LogisticsRate>('lane', {
      laneCode: 'NEW-LANE', portOfLoading: 'Qasim Port / Karachi, Pakistan', portOfDischarge: '', country: '',
      containerType: "20' Dry FCL", originCharges: {
        inlandTransportPkr: 0, containerPositioningPkr: 0, stuffingPkr: 0, customsDocsPkr: 0,
        portTerminalPkr: 0, vgmPkr: 0, sealPkr: 0, certificatesPkr: 0, inspectionPkr: 0, additionalPkr: 0,
      }, oceanFreightUsd: 0, freightSurchargeUsd: 0, freightIncludesInsurance: false,
      lclFreightUsdPerCbm: 0, lclFreightUsdPerMt: 0, minimumLclFreightUsd: 0,
      fixedInsuranceUsd: 0, insurancePercentOfCfr: 0.3,
      destinationDeliveryUsd: 0, destinationCustomsClearanceUsd: 0, destinationDutiesTaxesUsd: 0,
      shippingLine: '', forwarder: '', transitDays: 0, freeDays: 0, validTo: todayIso(),
      id: '', createdAt: '', updatedAt: '',
    });
    this.rows.logistics.unshift(item);
    this.edited(item);
    this.expanded.update(current => new Set(current).add(item.id));
  }

  async addAgent(): Promise<void> {
    const item = this.store.newRecord<CommissionAgent>('agent', {
      code: 'NEW', name: '', method: 'none', rate: 0, territory: '', paymentTiming: 'After buyer payment', notes: '',
      id: '', createdAt: '', updatedAt: '',
    });
    this.rows.agent.unshift(item);
    this.edited(item);
  }

  async addBuyer(): Promise<void> {
    const item = this.store.newRecord<Buyer>('buyer', {
      companyName: '', contactPerson: '', country: '', city: '', email: '', phone: '', address: '', notes: '',
      id: '', createdAt: '', updatedAt: '',
    });
    this.rows.buyer.unshift(item);
    this.edited(item);
    this.expanded.update(current => new Set(current).add(item.id));
  }

  async saved(row: object, action: Promise<void>): Promise<void> {
    this.error.set('');
    try {
      await action;
      this.originals.set(row, JSON.stringify(row));
      this.pending.delete(row);
      this.message.set(this.dirty ? 'Record saved. Other edits are still unsaved.' : 'Record saved.');
      setTimeout(() => this.message.set(''), 1800);
    } catch (error: unknown) {
      this.error.set(error instanceof Error ? error.message : 'Unable to save this record.');
    }
  }

  async remove(kind: 'product'|'supplier'|'packaging'|'logistics'|'agent'|'buyer', id: string): Promise<void> {
    const list: {id: string}[] = this.rows[kind];
    const index = list.findIndex(row => row.id === id);
    if (index < 0 || this.store.fileBusy() || !confirm('Delete this record?')) return;
    const row = list[index];
    if (!this.originals.has(row)) {
      list.splice(index,1);
      this.pending.delete(row);
      this.error.set('');
      return;
    }
    this.error.set('');
    try {
      if (kind === 'product') await this.store.deleteProduct(id);
      else if (kind === 'supplier') await this.store.deleteSupplierPrice(id);
      else if (kind === 'packaging') await this.store.deletePackaging(id);
      else if (kind === 'logistics') await this.store.deleteLogistics(id);
      else if (kind === 'agent') await this.store.deleteAgent(id);
      else await this.store.deleteBuyer(id);
      list.splice(index,1);
      this.originals.delete(row);
      this.pending.delete(row);
    } catch (error: unknown) {
      this.error.set(error instanceof Error ? error.message : 'Unable to delete this record.');
    }
  }
  readonly copy = <T>(value: T) => structuredClone(value);
}
