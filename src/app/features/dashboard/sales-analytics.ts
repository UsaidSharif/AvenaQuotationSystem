import { QuotationRecord } from '../../core/models/domain.models';
import { lineRecords } from '../../core/services/mixed-quote';

export function currentQuotes(records: QuotationRecord[]): QuotationRecord[] {
  const selected = new Map<string, QuotationRecord>();
  const order = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
  for (const q of records) {
    const key = q.quoteNumber.trim().toUpperCase();
    const prev = selected.get(key);
    if (prev) {
      if (q.status === 'Draft' && prev.status !== 'Draft') continue;
      if ((q.status === 'Draft') === (prev.status === 'Draft') &&
        order.compare(q.document.revisionNo, prev.document.revisionNo) <= 0) continue;
    }
    selected.set(key, q);
  }
  return [...selected.values()].sort((a,b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
}

function leaders(quotes: QuotationRecord[], type: 'buyer' | 'product') {
  const groups = new Map<string, {id: string; name: string; count: number; value: number; tonnes: number}>();
  for (const quote of quotes) {
    const counted=new Set<string>();
    for (const q of type==='product'?lineRecords(quote):[quote]) {
    const { buyer, product } = q.snapshots;
    const id = q.snapshots[type].id;
    const name = type === 'buyer' ? buyer.companyName : [product.variety, product.process].join(' ').trim();
    const row = groups.get(id) ?? {id, name, count: 0, value: 0, tonnes: 0};
    if(!counted.has(id)) row.count++;
    counted.add(id);
    row.value += q.calculation.invoiceTotalUsd;
    row.tonnes += q.calculation.loading.totalNetMt;
    groups.set(id, row);
    }
  }
  return [...groups.values()].sort((a,b) => b.value - a.value || a.name.localeCompare(b.name)).slice(0,5);
}

export function summarize(records: QuotationRecord[], today: string) {
  const issued = records.filter(q => q.status !== 'Draft');
  const won = issued.filter(q => q.status === 'Accepted');
  const rejected = issued.filter(q => q.status === 'Rejected').length;
  const decisions = won.length + rejected;
  const total = (quotes: QuotationRecord[]) => quotes.reduce((sum,q) => sum + q.calculation.invoiceTotalUsd, 0);
  const accepted = total(won);
  const profit = won.reduce((sum,q) => sum + q.calculation.netProfitUsd, 0);
  // Date-only arithmetic keeps the expiry window independent of daylight saving.
  const followups = issued.filter(q => q.status === 'Sent' || q.status === 'Under Negotiation')
    .map(q => ({ q, days: (Date.parse(q.input.quoteDate) - Date.parse(today)) / 86400000 + q.input.validityDays }))
    .sort((a,b) => a.days - b.days);
  const active = followups.filter(item => item.days >= 0);
  const series = new Map<string, {month: string; quoted: number; accepted: number}>();
  for (const q of issued) {
    const month = q.input.quoteDate.slice(0,7);
    const row = series.get(month) ?? {month, quoted: 0, accepted: 0};
    row.quoted += q.calculation.invoiceTotalUsd;
    if (q.status === 'Accepted') row.accepted += q.calculation.invoiceTotalUsd;
    series.set(month,row);
  }
  const months = [...series.values()].sort((a,b) => b.month.localeCompare(a.month));
  return {
    issued: issued.length, quoted: total(issued), accepted, profit, margin: accepted > 0 ? profit / accepted * 100 : null,
    won: won.length, rejected, decisions, drafts: records.length - issued.length,
    followups, soon: active.filter(item => item.days <= 7).length, overdue: followups.length - active.length,
    negotiating: active.filter(item => item.q.status === 'Under Negotiation').length,
    pipeline: total(active.map(item => item.q)), active: active.length,
    months, peak: months.reduce((max,row) => Math.max(max,row.quoted),1),
    buyers: leaders(won,'buyer'), products: leaders(won,'product'),
  };
}
