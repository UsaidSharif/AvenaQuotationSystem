import {describe,it,expect} from 'vitest';
import {QuotationRecord} from '../models/domain.models';
import {costError,report,summary,CostSheet,Expense} from './profitability';

function fixture(){
  const product={id:'rice',variety:'Rice',process:'Steam'};
  const packaging={id:'bag',description:'Plain',retailBagKg:5};
  const calc=(mt:number)=>({quotationFxRate:250,quotedPriceUsdPerMt:600,invoiceTotalUsd:600*mt,
    loading:{totalNetMt:mt},commissionUsd:10*mt,costs:{selectedTermCostUsd:490*mt}});
  return {id:'q',quoteNumber:'Q',input:{tradeTerm:'FOB',containers:1},calculation:calc(10),
    snapshots:{product,packaging,buyer:{companyName:'A',country:'PK'},supplier:{ricePricePkrPerMt:100000},
    logistics:{originCharges:{}}},order:{number:'SO-Q',tracking:{shipments:[{id:'s',quantity:4,serial:1}]}}} as unknown as QuotationRecord;
}
const bill:Expense={id:'x',category:'Rice purchase',currency:'PKR',amount:1000000,rate:200,
  date:'2026-01-01',reference:'M-1',note:'',line:'',shipment:''};
const sheet:CostSheet={entries:[bill],closed:true,sales:null,salesCurrency:'USD',salesRate:250};
describe('Actual costing',()=>{
  it('reconciles the quote, exchange effect and realized margin',()=>{
    const q=fixture(),r=report(q,sheet);
    expect(r.total).toMatchObject({estimate:5000,spent:5000,sales:6000,cost:5000,fx:-1000});
    expect(summary(r.total).profit).toBe(1000);
    expect(summary(r.total).margin).toBeCloseTo(16.66667);
    expect(r.rows.reduce((n,r)=>n+r.spent,0)).toBe(5000);
  });
  it('retains outstanding estimates until confirmed and counts partial orders once',()=>{
    const r=report(fixture(),{...sheet,closed:false});
    expect(r.total.cost).toBe(6000);
    expect(r.rows.map(r=>r.mt)).toEqual([4,6]);
    expect(r.rows[0].spent).toBe(2000);
  });
  it('keeps direct expenses in their shipment and converts actual sales',()=>{
    const r=report(fixture(),{...sheet,entries:[{...bill,shipment:'s'}],sales:1500000,salesCurrency:'PKR',salesRate:300});
    expect(r.rows[0].spent).toBe(5000);
    expect(r.rows[1].spent).toBe(0);
    expect(r.total.sales).toBe(5000);
  });
  it('rejects invalid rates, duplicate entries and missing shipment links',()=>{
    const q=fixture();
    expect(costError(q,sheet)).toBe('');
    for(const entries of [[bill,bill],[{...bill,rate:0}],[{...bill,shipment:'deleted'}],[{...bill,amount:-1}]])
      expect(costError(q,{...sheet,entries})).toBeTruthy();
  });
  it('keeps quoted costs out of the actual result and handles zero revenue',()=>{
    const q=fixture();
    const r=report(q,{...sheet,sales:0,entries:[{...bill,currency:'USD',amount:120}]});
    expect(summary(r.total)).toMatchObject({profit:-120,margin:null,perMt:-12,fx:0});
    expect(costError(q,{...sheet,closed:true,entries:[]})).toBeTruthy();
    expect(costError(q,{...sheet,sales:123,salesCurrency:'PKR',salesRate:0})).toBeTruthy();
  });
  it('excludes unearned sales from a cancelled order',()=>{
    const q=fixture();
    q.order!.tracking!.stage='Cancelled';
    expect(summary(report(q,{...sheet,closed:false}).total)).toMatchObject({sales:0,profit:-5000});
  });
  it('allocates only to the selected line and shipment',()=>{
    const q=fixture();
    const line={...q.snapshots,quantity:5,profit:null,share:50,calculation:{...q.calculation,invoiceTotalUsd:3000,
      costs:{...q.calculation.costs,selectedTermCostUsd:2450},commissionUsd:50}};
    q.lines=[{...line,id:'a'},{...line,id:'b'}];
    q.order!.tracking!.shipments[0].amounts=[0,4];
    const expense={...bill,shipment:'s',line:'b'};
    const r=report(q,{...sheet,entries:[expense]});
    expect(r.rows.filter(x=>x.spent)).toHaveLength(1);
    expect(r.rows.find(x=>x.spent)).toMatchObject({lineId:'b',shipmentId:'s',mt:4,spent:5000});
    expect(costError(q,{...sheet,entries:[{...expense,line:'a'}]})).toMatch(/absent/);
  });
});
