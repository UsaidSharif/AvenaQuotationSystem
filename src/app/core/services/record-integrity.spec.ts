import { describe, expect, it } from 'vitest';
import { demoCompany, demoSettings } from '../data/demo-data';
import { BackupBundle, QuotationRecord } from '../models/domain.models';
import { integrityIssues } from './record-integrity';

function quote(id:string, invoice:string, number='AAF-EQ-'+id) {
  return {id,quoteNumber:number,revisionRootId:id,document:{
    revisionNo:'00', commercialInvoiceNumber:invoice, commercialInvoiceStatus:'Draft'
  }} as QuotationRecord;
}
function issues(...quotations:QuotationRecord[]) {
  const data: BackupBundle = {version:1,exportedAt:new Date().toISOString(),company:demoCompany,
    settings:demoSettings,products:[],buyers:[],agents:[],packaging:[],logistics:[],supplierPrices:[],quotations};
  return [...integrityIssues(data).values()].join(' ');
}
describe('Document reference integrity',()=>{
  it('rejects duplicates regardless of whitespace or case',()=>{
    expect(issues(quote('1',' CI-22 '),quote('2','ci-22'))).toContain('Duplicate commercial-invoice');
  });
  it('allows related drafts and rejects unrelated quotations using the same number',()=>{
    const a=quote('1','CI-10');
    const b=quote('2','CI-10',a.quoteNumber);
    b.document.revisionNo='01';
    expect(issues(a,b)).toContain('Duplicate quotation');
    b.revisionRootId=a.id;
    expect(issues(a,b)).toBe('');
    a.document.commercialInvoiceStatus=b.document.commercialInvoiceStatus='Final';
    expect(issues(a,b)).toContain('Duplicate final commercial-invoice');
  });
  it('reserves the actual shipment serial even after another load is removed',()=>{
    const a=quote('1','CI-10');
    a.order={tracking:{shipments:[{id:'load',serial:3}]}} as unknown as QuotationRecord['order'];
    expect(issues(a,quote('2','ci-10-s03'))).toContain('Duplicate commercial-invoice');
    expect(issues(a,quote('2','ci-10-s01'))).toBe('');
  });
});
