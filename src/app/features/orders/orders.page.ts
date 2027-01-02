import { Component, computed, inject, signal, DestroyRef } from '@angular/core';
import { DatePipe, CurrencyPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { lineSummary } from '../../core/services/mixed-quote';
import { AppStoreService } from '../../core/services/app-store.service';
import { localDay, orderSummary } from '../../core/services/order-tracking';

import { poStatus } from '../../core/services/buyer-po';
@Component({
  selector: 'app-orders',
  imports: [DatePipe, CurrencyPipe, RouterLink],
  templateUrl: './orders.page.html', styleUrl: './orders.scss'
})
export class OrdersPage {
  readonly poStatus=poStatus;
  readonly lineSummary=lineSummary;
  readonly store = inject(AppStoreService);
  readonly today = signal(localDay());
  readonly search = signal('');
  readonly filter = signal('All');
  readonly rows = computed(() => this.store.quotations().flatMap(q => {
    if (!q.order) return [];
    const order = q.order, t = order.tracking, total = q.calculation.loading.totalNetMt;
    const keys = [order.number, order.buyerReference, q.quoteNumber, q.snapshots.buyer.companyName,
      lineSummary(q), q.snapshots.logistics.portOfDischarge,
      ...(t?.shipments ?? []).flatMap(s => [s.booking,s.carrier,s.bill,s.containers,s.vessel,s.seals,s.location,s.voyage])];
    return [{q,order,total, keys:keys.join(' ').toLowerCase(), updated:t?.history[0]?.at ?? order.createdAt,
      ...orderSummary(t,total,this.today())}];
  }).sort((a,b) => b.updated.localeCompare(a.updated)));
  readonly eligible = computed(() => {
    const taken = new Set(this.rows().map(r => r.q.quoteNumber.trim().toUpperCase()));
    return this.store.quotations().filter(q => q.status === 'Accepted' && q.document.documentStatus === 'Final'
      && !taken.has(q.quoteNumber.trim().toUpperCase()));
  });
  readonly groups = computed(() => {
    const rows = this.rows().filter(r => r.keys.includes(this.search().trim().toLowerCase()));
    return new Map([['All',rows],['Active',rows.filter(r=>!r.closed)],['Overdue',rows.filter(r=>r.late)],
      ['PO review',rows.filter(r=>!r.closed && r.order.po && !r.order.po.confirmed)],
      ['Awaiting release',rows.filter(r=>!r.closed && r.order.po?.confirmed && !r.order.po.released)],
      ['Delivered',rows.filter(r=>r.status==='Delivered')],['Cancelled',rows.filter(r=>r.status==='Cancelled')]]);
  });
  constructor() {
    const timer = setInterval(() => this.today.set(localDay()),60000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }
}
