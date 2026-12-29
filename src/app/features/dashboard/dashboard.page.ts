import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { CurrencyPipe, DatePipe, DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { AppStoreService } from '../../core/services/app-store.service';
import { currentQuotes, summarize } from './sales-analytics';

function localDay(): string {
  const date = new Date();
  return [date.getFullYear(), String(date.getMonth()+1).padStart(2,'0'), String(date.getDate()).padStart(2,'0')].join('-');
}

@Component({
  imports: [RouterLink, CurrencyPipe, DatePipe, DecimalPipe],
  templateUrl: './dashboard.page.html',
  styleUrl: './dashboard.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardPage {
  readonly store = inject(AppStoreService);
  readonly today = signal(localDay());
  readonly year = signal('');
  readonly month = signal('');
  readonly all = computed(() => currentQuotes(this.store.quotations()));
  readonly years = computed(() => [...new Set(this.all().map(q => q.input.quoteDate.slice(0,4)))].sort().reverse());
  readonly annual = computed(() => this.all().filter(q => q.input.quoteDate.startsWith(this.year())));
  readonly trend = computed(() => summarize(this.annual(), this.today()));
  readonly filtered = computed(() => this.annual().filter(q => q.input.quoteDate.startsWith(this.month())));
  readonly report = computed(() => this.month() ? summarize(this.filtered(),this.today()) : this.trend());
  readonly rankings = computed(() => [
    { title: 'Top buyers', rows: this.report().buyers },
    { title: 'Top products', rows: this.report().products },
  ]);
  constructor() {
    const timer = window.setInterval(() => this.today.set(localDay()), 60000);
    inject(DestroyRef).onDestroy(() => window.clearInterval(timer));
  }
  setYear(value: string): void {
    this.year.set(value);
    this.month.set('');
  }
}
