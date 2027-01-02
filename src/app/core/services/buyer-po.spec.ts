import {describe,it,expect} from 'vitest';
import {blankPO, verificationError, releaseError, requirements, productionError, poError} from './buyer-po';
import type {QuotationRecord} from '../models/domain.models';
import {localDay} from './order-tracking';

function sample(){
  return {input:{paymentMethod:'split',paymentParts:[{method:'advance-tt',percent:30},{method:'lc-at-sight',percent:70}],quoteCurrency:'USD'},
    calculation:{invoiceTotalUsd:10000,quotationFxRate:280},order:{number:'SO-1',buyerReference:'PO-1',po:blankPO()}} as unknown as QuotationRecord;
}
describe('Buyer purchase orders',()=>{
  it('requires complete checks and written resolution',()=>{
    const q=sample(),p=q.order!.po!;
    expect(verificationError(q)).toBeTruthy();
    p.date=localDay();p.checked.fill(true);p.discrepancy='Wrong packing';
    expect(verificationError(q)).toMatch(/resolve/i);
    p.resolution='Buyer amended the PO';
    expect(verificationError(q)).toBe('');
  });
  it('checks both payment portions before release',()=>{
    const q=sample(),p=q.order!.po!;
    expect(requirements(q)).toMatchObject({advance:3000,lc:7000});
    p.confirmed=localDay();p.approver='QA';p.termsVerified=true;
    expect(releaseError(q)).toMatch(/advance/i);
    p.advanceReceived=3000;p.bankRef='TT1';p.received=localDay();
    expect(releaseError(q)).toMatch(/LC/);
    p.lcRef='LC1';p.expiry='2099-01-01';p.latest='2098-12-01';p.lcChecks.fill(true);
    expect(releaseError(q)).toBe('');
    p.latest='2020-01-01';
    expect(releaseError(q)).toBeTruthy();
  });
  it('allows legacy tracking and blocks premature production on new orders',()=>{
    const q=sample();
    expect(productionError(q,'In production')).toBeTruthy();
    expect(productionError(q,'Confirmed')).toBe('');
    delete q.order!.po;
    expect(productionError(q,'Ready')).toBe('');
  });
  it('calculates local currency advances and avoids treating deferred TT as an advance',()=>{
    const q=sample();
    q.input.quoteCurrency='PKR';
    expect(requirements(q)).toMatchObject({advance:840000,lc:1960000});
    q.input.paymentParts![0].method='tt';
    expect(requirements(q).advance).toBe(0);
    q.input.paymentMethod='advance-tt';
    expect(requirements(q)).toMatchObject({advance:2800000,lc:0});
    q.input.paymentMethod='usance-lc';
    q.input.advancePercent=0;
    expect(requirements(q)).toMatchObject({advance:0,lc:2800000});
  });
  it('validates historical release against the original approval date',()=>{
    const q=sample(),p=q.order!.po!;
    p.checked.fill(true);p.lcChecks.fill(true);
    Object.assign(p,{date:'2025-01-01',confirmed:'2025-01-02',released:'2025-01-03',
      latest:'2025-01-15',expiry:'2025-02-01',lcRef:'LC1',bankRef:'TT1',
      received:'2025-01-02',advanceReceived:3000,termsVerified:true,approver:'QA'});
    expect(poError(q)).toBe('');
    p.date='2025-02-30';
    expect(poError(q)).toBeTruthy();
  });
  it('validates attachment and release data on open',()=>{
    const q=sample(),p=q.order!.po!;
    expect(poError(q)).toBe('');
    p.attachment={name:'bad.pdf',data:'javascript:bad'};
    expect(poError(q)).toBeTruthy();
    delete p.attachment;p.released=localDay();
    expect(poError(q)).toBeTruthy();
  });
});
