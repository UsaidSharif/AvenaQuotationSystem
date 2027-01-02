import { poStatus, productionError } from '../../core/services/buyer-po';
import { Component, HostListener, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AppStoreService } from '../../core/services/app-store.service';
import { delay, emptyShipment, localDay, orderSummary, partialAllowed, shipmentStatus, stages, Tracking, trackingError } from '../../core/services/order-tracking';
import { createId } from '../../shared/utils/ids';
import { numberLoads } from '../../core/services/order-tracking';
import { allocationError, lineSummary, mt } from '../../core/services/mixed-quote';
import type { Shipment } from '../../core/services/order-tracking';

@Component({
  selector:'app-order', imports:[DatePipe,FormsModule,RouterLink],
  templateUrl:'./order.page.html', styleUrl:'./orders.scss'
})
export class OrderPage {
  readonly store = inject(AppStoreService);
  readonly id = inject(ActivatedRoute).snapshot.paramMap.get('id') ?? '';
  get quote() { return this.store.findQuotation(this.id); }
  readonly poStatus=poStatus;
  readonly stages = stages;
  readonly documents=['Certificate of origin','Phytosanitary certificate','Fumigation certificate','Bill of lading','Inspection certificate','Health certificate','Insurance certificate','Export declaration'];
  markDocument(s:Tracking['shipments'][number],name:string,done:boolean){
    s.checklist=(s.checklist??[]).filter(x=>x!==name);
    if(done)s.checklist.push(name);
  }
  readonly status = shipmentStatus;
  readonly delay = delay;
  readonly fields = [
    ['carrier','Carrier'],['booking','Booking reference'],['vessel','Vessel'],['voyage','Voyage'],
    ['bill','Bill of lading'],['containers','Container numbers'],['seals','Seal numbers'],['location','Latest location']
  ] as const;
  readonly dates = [['etd','Expected departure'],['eta','Expected arrival'],['departed','Actual departure'],
    ['arrived','Actual arrival'],['delivered','Actual delivery']] as const;
  get today() { return localDay(); }
  get total() { return this.quote?.calculation.loading.totalNetMt ?? 0; }
  get partial() { return partialAllowed(this.quote?.document.partialShipment ?? ''); }
  get summary() { return orderSummary(this.draft,this.total,this.today); }
  readonly lineSummary=lineSummary;
  get issue() { return (this.quote && this.quote.order?.tracking?.stage!==this.draft.stage && productionError(this.quote,this.draft.stage)) || allocationError(this.quote?.lines,this.draft.shipments) || trackingError(this.draft,this.total,this.partial,this.today); }
  remainingLine(index:number){
    return mt((this.quote?.lines?.[index].quantity ?? 0)-this.draft.shipments.reduce((n,s)=>n+(s.amounts?.[index]||0),0));
  }
  changeAmount(s:Shipment,index:number,value:number){
    s.amounts![index]=value ?? 0;
    s.quantity=mt(s.amounts!.reduce((n,v)=>n+v,0));
  }
  readonly busy = signal(false);
  readonly error = signal('');
  readonly saved = signal(false);
  draft!: Tracking;
  reference = '';
  private initial = '';
  constructor() { this.reset(); }
  reset() {
    const order = this.quote?.order;
    this.reference = order?.buyerReference ?? '';
    this.draft = structuredClone(order?.tracking ?? {stage:'Confirmed',due:'',notes:'',shipments:[],history:[]});
    numberLoads(this.draft);
    this.initial = this.snapshot();
    this.error.set('');
    this.saved.set(false);
  }
  private snapshot() { return JSON.stringify([this.reference,this.draft]); }
  get dirty() { return this.snapshot() !== this.initial; }
  canLeave() { return !this.busy() && (!this.dirty || confirm('Discard unsaved order changes?')); }
  @HostListener('window:beforeunload',['$event'])
  warn(event:BeforeUnloadEvent) { if(this.dirty) event.preventDefault(); }
  add() {
    const q = this.quote;
    if (!q || this.summary.closed || this.summary.remaining <= 0) return;
    const s = emptyShipment(createId('shipment'), this.summary.remaining);
    if(q.lines) s.amounts=q.lines.map((_,i)=>this.remainingLine(i));
    const d = q.document;
    s.carrier = q.snapshots.logistics.shippingLine || '';
    s.mode = d.transportMode || '';
    s.marks = d.shippingMarks || '';
    s.stuffing = '';
    s.vgm = 0;
    if (!this.draft.shipments.length) Object.assign(s,{vessel:d.vesselName || '',voyage:d.voyageNumber || '',
      bill:d.billOfLadingNumber || '',containers:d.containerNumbers || '',seals:d.sealNumber || '',
      etd:d.etd || '',eta:d.eta || '',departed:d.shipmentDate || ''});
    this.draft.shipments.push(s);
    numberLoads(this.draft);
  }
  async save() {
    if (this.busy() || this.issue || !this.dirty) return;
    this.busy.set(true);
    try {
      await this.store.updateOrder(this.id,this.reference,this.draft);
      this.reset();
      this.saved.set(true);
    } catch (e) { this.error.set(e instanceof Error ? e.message : 'Could not save order.'); }
    finally { this.busy.set(false); }
  }
}
