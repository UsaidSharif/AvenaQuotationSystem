import {describe,it,expect} from 'vitest';
import { correctionRecord, correctedDocument } from './final-edits';
import type { QuotationRecord } from '../models/domain.models';

function sample(){
  return {id:'q',quoteNumber:'Q-5',document:{documentStatus:'Final',revisionNo:'00',
    proformaInvoiceStatus:'Final',proformaInvoiceNumber:'PI-A',proformaInvoiceDate:'2026-01-01'},
    order:{number:'SO-5',buyerReference:'PO-1',costing:{entries:[]}},input:{quoteDate:'2026-01-01'},snapshots:{},calculation:{},
    notes:'original'} as unknown as QuotationRecord;
}
describe('Final corrections',()=>{
  it('requires explicit access and retains the same identity',()=>{
    const q=sample();
    expect(()=>correctedDocument(q,q,'quotation','',false)).toThrow();
    expect(()=>correctedDocument(q,{...q,id:'wrong'},'quotation','',true)).toThrow();
  });
  it('keeps order data, older copies and other final documents independent',()=>{
    const q=sample();
    const updated=correctedDocument(q,{...q,notes:'changed'},'quotation','',true);
    expect(updated.order).toEqual(q.order);
    expect(updated.finalHistory?.[0].copy.notes).toBe('original');
    expect(updated.finalHistory?.[0].copy.order).toBeUndefined();
    expect(correctionRecord(updated,'proforma','')?.notes).toBe('original');
    const pi=correctedDocument(updated,{...q,notes:'PI edit'},'proforma','',true);
    expect(pi.frozen?.proforma?.notes).toBe('PI edit');
    expect(pi.notes).toBe('changed');
    expect(pi.finalHistory).toHaveLength(2);
    expect(pi.finalHistory?.[0].copy.finalHistory).toBeUndefined();
  });
});
