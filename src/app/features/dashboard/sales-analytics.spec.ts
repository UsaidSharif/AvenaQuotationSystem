import { describe, expect, it } from 'vitest';
import { QuotationRecord, QuoteStatus } from '../../core/models/domain.models';
import { summarize, currentQuotes } from './sales-analytics';

function quote(number: string, status: QuoteStatus, value: number, revision = '00', date = '2026-12-29', days = 7) {
  return { id: number + revision, quoteNumber: number, status, document: {revisionNo: revision},
    input: {quoteDate: date, validityDays: days},
    snapshots: {buyer: {id: 'b', companyName: 'Buyer'}, product: {id: 'p', variety: 'Rice', process: 'Steam'}},
    calculation: {invoiceTotalUsd: value, netProfitUsd: 20, loading: {totalNetMt: 10}} } as QuotationRecord;
}
describe('sales dashboard', () => {
  it('counts the latest commercial revision, even with a newer draft', () => {
    const records = [quote('A','Draft',500,'11'), quote('A','Sent',200,'09'), quote('A','Accepted',300,'10')];
    expect(currentQuotes(records).map(q => q.id)).toEqual(['A10']);
  });
  it('uses decided quotes for acceptance and weights margin by accepted value', () => {
    const result = summarize([quote('A','Accepted',100),quote('B','Accepted',300),quote('C','Rejected',400),
      quote('D','Sent',100),quote('E','Draft',900)], '2026-12-29');
    expect(result.quoted).toBe(900);
    expect(result.accepted).toBe(400);
    expect(result.profit).toBe(40);
    expect(result.margin).toBe(10);
    expect(result.decisions).toBe(3);
    expect(result.buyers[0].value).toBe(400);
    expect(result.products[0].tonnes).toBe(20);
    expect(result.months[0].accepted).toBe(400);
  });
  it('separates overdue quotes from the active pipeline across year boundaries', () => {
    const result = summarize([quote('A','Sent',100),quote('B','Under Negotiation',300,'00','2026-12-22'),
      quote('C','Sent',50,'00','2026-12-20'),quote('D','Sent',80,'00','2026-12-29',8)],'2026-12-29');
    expect(result.followups.map(item => item.days)).toEqual([-2,0,7,8]);
    expect(result.soon).toBe(2);
    expect(result.pipeline).toBe(480);
  });
  it('does not invent ratios for empty data', () => {
    expect(summarize([], '2026-12-29').margin).toBeNull();
    expect(summarize([], '2026-12-29').decisions).toBe(0);
  });
});
