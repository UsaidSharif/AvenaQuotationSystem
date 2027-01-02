import { ExportService } from '../../core/services/export.service';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { QuoteStatus } from '../../core/models/domain.models';
import { lineSummary } from '../../core/services/mixed-quote';
import { AppStoreService } from '../../core/services/app-store.service';

@Component({
  imports: [RouterLink, FormsModule, CurrencyPipe, DatePipe],
  templateUrl: './quotation-list.page.html',
  styleUrl: './quotation-list.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class QuotationListPage {
  private readonly exporter = inject(ExportService);
  exportCsv(): void {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([this.exporter.quotationCsv(this.store.quotations())], {type: 'text/csv;charset=utf-8'}));
    link.download = 'avena-quotation-history.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  readonly lineSummary=lineSummary;
  readonly store = inject(AppStoreService);
  private readonly router = inject(Router);
  readonly search = signal('');
  readonly status = signal<'All' | QuoteStatus>('All');
  readonly error = signal('');
  readonly statuses: ('All' | QuoteStatus)[] = ['All','Draft','Sent','Under Negotiation','Accepted','Rejected','Expired'];
  readonly filtered = computed(() => {
    const query = this.search().trim().toLowerCase();
    return this.store.quotations().filter(quote => {
      const statusMatch = this.status() === 'All' || quote.status === this.status();
      const text = [quote.quoteNumber,quote.order?.number,quote.order?.buyerReference,quote.document.purchaseOrderRef,
        quote.document.proformaInvoiceNumber,quote.document.salesContractNumber,quote.document.commercialInvoiceNumber,
        quote.document.packingListNumber,quote.snapshots.buyer.companyName,quote.snapshots.buyer.country,lineSummary(quote)].join(' ').toLowerCase();
      return statusMatch && (!query || text.includes(query));
    });
  });

  duplicate(id: string): void {
    void this.router.navigate(['/quotes/new'], { queryParams: { copy: id } });
  }

  async changeStatus(id: string, status: QuoteStatus): Promise<void> {
    try { await this.store.updateQuotationStatus(id, status); }
    catch (error: unknown) { this.error.set(error instanceof Error ? error.message : 'Unable to update quotation status.'); }
  }

  async remove(id: string): Promise<void> {
    if (!confirm('Delete this quotation? This cannot be undone.')) return;
    try { await this.store.deleteQuotation(id); }
    catch (error: unknown) { this.error.set(error instanceof Error ? error.message : 'Unable to delete quotation.'); }
  }
}
