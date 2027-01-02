import {expect,it} from 'vitest';
import {amountWords,parts,manifest,classification} from './export-documents';
import {demoProducts} from '../data/demo-data';
import type {QuotationRecord} from '../models/domain.models';

it('checks IR64 against the Basmati tariff',()=>{
 expect(classification({...demoProducts[0],hsCode:'10063010'})).toBeTruthy();
 expect(classification(demoProducts[0])).toBe('');
 expect(classification(demoProducts[1])).toBe('');
});
it('reconciles split payments to the last cent',()=>{
 const record={input:{paymentMethod:'split',paymentParts:[{method:'lc-at-sight',percent:70},{method:'advance-tt',percent:30}]}} as QuotationRecord;
 expect(parts(record,100.05).map(p=>p.amount)).toEqual([70.04,30.01]);
 expect(amountWords(15025.5,'USD')).toBe('Fifteen thousand twenty five US dollars and 50/100 only');
});
it('checks container allocations against the shipment',()=>{
 const rows='AA, S1, 10, 250, 251\nBB, S2, 10, 250, 251';
 expect(manifest(rows,'AA BB','S1 S2',20,500).error).toBe('');
 expect(manifest(rows,'AA BB','S1 S2',21,500).error).toBeTruthy();
 expect(manifest(rows,'AA BB','S1 S2',20,600).error).toBeTruthy();
 expect(manifest(rows,'AA BB','S2 S1',20,500).error).toBeTruthy();
});
