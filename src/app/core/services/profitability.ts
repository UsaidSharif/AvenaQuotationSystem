import type { QuotationRecord, QuoteCurrency } from '../models/domain.models';
import { localDay } from './order-tracking';
import { mt } from './mixed-quote';

export const categories = ['Rice purchase','Processing','Packaging','Printing and artwork','Labour and loading',
  'Inland transport','Clearing and forwarding','Port charges','Documentation','Inspection and certificates',
  'Ocean freight','Insurance','Destination charges','Bank charges','Financing','Agent commission',
  'Demurrage and detention','Other costs','Contingency and risk'] as const;
type Category = typeof categories[number];
export interface Expense {
  id:string; date:string; category:Category; currency:QuoteCurrency; amount:number; rate:number;
  line:string; shipment:string; reference:string; note:string;
}
export interface CostSheet {
  entries:Expense[]; closed:boolean; sales:number|null; salesCurrency:QuoteCurrency; salesRate:number;
}
export function blankSheet(q:QuotationRecord):CostSheet {
  return {entries:[],closed:false,sales:null,salesCurrency:'USD',salesRate:q.calculation.quotationFxRate};
}
export function products(q:QuotationRecord) {
  return (q.lines ?? [{...q.snapshots,id:'single',quantity:q.calculation.loading.totalNetMt,calculation:q.calculation}])
    .map((l,i)=>({...l,index:i,name:l.product.variety+' '+l.product.process,
      pack:l.packaging.retailBagKg+' kg · '+l.packaging.description}));
}
export function usd(e:Expense){return e.currency==='PKR'?e.amount/e.rate:e.amount;}
const positive=(n:number)=>Number.isFinite(n)&&n>0;
export function referenceWarnings(quotes:QuotationRecord[], currentId:string, entries:Expense[]) {
  const here = new Map<string,number[]>();
  const other = new Map<string,Set<string>>();
  entries.forEach((entry,i)=>{
    const key=entry.reference.trim().toUpperCase();
    if(key) here.set(key,[...(here.get(key)??[]),i+1]);
  });
  for(const q of quotes){
    if(!q.order || q.id===currentId) continue;
    for(const e of q.order.costing?.entries??[]){
      const key=e.reference.trim().toUpperCase();
      if(here.has(key)) other.set(key,(other.get(key)??new Set<string>()).add(q.order.number));
    }
  }
  return Array.from(here).filter(([key,positions])=>positions.length>1||other.has(key))
    .map(([key,positions])=>key+' · expenses '+positions.join(', ')+(other.has(key)?' · also in '+[...other.get(key)!].join(', '):''));
}

export function costError(q:QuotationRecord,s:CostSheet,allowLegacy=false):string {
  if(!s || !Array.isArray(s.entries) || typeof s.closed!=='boolean' ||
    !['USD','PKR'].includes(s.salesCurrency) || !Number.isFinite(s.salesRate) ||
    (s.sales!==null && (!Number.isFinite(s.sales)||s.sales<0||
      (s.salesCurrency==='PKR'&&(!positive(s.salesRate)||!Number.isFinite(s.sales/s.salesRate)))))) return 'Check the sales amount and exchange rate.';
  if(s.closed && s.sales===null && !allowLegacy) return 'Enter actual sales before closing costing. Enter 0 if there were no sales.';
  if(s.closed && !s.entries.length) return 'Enter expenses before closing costing.';
  const ids=new Set<string>();
  const lines=products(q);
  for(const [i,e] of s.entries.entries()){
    const prefix='Expense '+(i+1)+' · ';
    if(!e || ![e.id,e.date,e.line,e.shipment,e.reference,e.note].every(v=>typeof v==='string') ||
      !e.id.trim() || ids.has(e.id) || !categories.includes(e.category) || !['PKR','USD'].includes(e.currency)) return prefix+'Invalid or duplicate entry.';
    ids.add(e.id);
    if(!positive(e.amount)||!Number.isFinite(e.rate)||(e.currency==='PKR'&&!positive(e.rate))||!Number.isFinite(usd(e))) return prefix+'Enter a positive amount and exchange rate.';
    if(!/^\d{4}-\d\d-\d\d$/.test(e.date)||!Number.isFinite(Date.parse(e.date))||
      new Date(e.date).toISOString().slice(0,10)!==e.date || e.date>localDay()) return prefix+'Enter a valid expense date through today.';
    const line=lines.find(l=>l.id===e.line);
    const load=q.order?.tracking?.shipments.find(x=>x.id===e.shipment);
    if(e.line && !line) return prefix+'Select an existing product line.';
    if(e.shipment && !load) return prefix+'Reassign the expense before removing its shipment.';
    if(line && load && !(load.amounts?.[line.index] ?? load.quantity)) return prefix+'This product is absent from the selected shipment.';
  }
  return '';
}

type Line=ReturnType<typeof products>[number];
function estimates(q:QuotationRecord,l:Line){
  const result=new Map<Category,number>();
  const calc=l.calculation,c=calc.costs,fx=calc.quotationFxRate,term=q.input.tradeTerm;
  const origin=q.snapshots.logistics.originCharges;
  const count=q.input.containers*('share' in l && typeof l.share==='number'?l.share/100:1);
  const set=(name:Category,value:number)=>result.set(name,Number.isFinite(value)?value:0);
  set('Rice purchase',l.quantity*l.supplier.ricePricePkrPerMt/fx);
  set('Processing',l.quantity*l.supplier.processingPkrPerMt/fx);
  set('Packaging',c.packagingPkr/fx);
  if(!['EXW','LOCAL'].includes(term)){
    const factor=count/fx;
    set('Inland transport',(origin.inlandTransportPkr+origin.containerPositioningPkr)*factor);
    set('Labour and loading',origin.stuffingPkr*factor);
    set('Documentation',(origin.customsDocsPkr+origin.vgmPkr+origin.sealPkr)*factor);
    set('Inspection and certificates',(origin.inspectionPkr+origin.certificatesPkr)*factor);
    if(term!=='FCA')set('Port charges',origin.portTerminalPkr*factor);
  }
  if(['CFR','CNF','CIF','DAP','DDP'].includes(term))set('Ocean freight',c.freightUsd);
  if(term==='CIF')set('Insurance',c.fixedInsuranceUsd+c.variableInsuranceUsd);
  if(term==='DAP'||term==='DDP')set('Destination charges',c.destinationDeliveryUsd+
    (term==='DDP'?c.destinationCustomsClearanceUsd+c.destinationDutiesTaxesUsd:0));
  const base=term==='LOCAL'||term==='EXW'?c.exwCostUsd:term==='FCA'?c.fcaCostUsd:c.fobCostUsd;
  const direct=base/(1+(q.input.contingencyPercent+q.input.bankCostPercent)/100);
  set('Bank charges',direct*q.input.bankCostPercent/100+c.paymentBankChargesUsd);
  set('Contingency and risk',direct*q.input.contingencyPercent/100+c.paymentRiskBufferUsd);
  set('Financing',c.paymentFinancingUsd);
  set('Agent commission',calc.commissionUsd);
  // Reconcile additional supplier and origin costs, including older quotation formats.
  const remainder=c.selectedTermCostUsd+calc.commissionUsd-[...result.values()].reduce((a,b)=>a+b,0);
  set('Other costs',Math.abs(remainder)<1e-7?0:remainder);
  return result;
}
function zeros(){return {mt:0,quoted:0,sales:0,estimate:0,spent:0,cost:0,fx:0,salesFx:0,costFx:0,containers:0,unassignedMt:0};}
type Totals=ReturnType<typeof zeros>;
export interface Row extends Totals {
  id:string; order:string; buyer:string; country:string; product:string; packaging:string; shipment:string;
  supplier:string; destination:string;
  lineId:string; shipmentId:string; closed:boolean; date:string;
}
export function sum(rows:Totals[]){
  const t=zeros();
  for(const r of rows) for(const key of Object.keys(t) as (keyof Totals)[])t[key]+=r[key];
  return t;
}
export function summary(t:Totals){
  const profit=t.sales-t.cost, planned=t.quoted-t.estimate;
  return {...t,profit,planned,variance:profit-planned,costVariance:t.cost-t.estimate,
    perContainer:t.containers>0 && !t.unassignedMt?profit/t.containers:null,margin:t.sales?100*profit/t.sales:null,perMt:t.mt?profit/t.mt:null};
}

function containerCount(value:string) {
  // A space or hyphen within a container number does not indicate another load.
  const ids=value.toUpperCase().replace(/\b([A-Z]{4})[\s-]*(\d{6})[\s-]?(\d)\b/g,'$1$2$3')
    .split(/[,;\s]+/).filter(Boolean);
  if(ids.some(id=>['N/A','NA','TBA','TBD','-','PENDING','UNKNOWN'].includes(id))) return 0;
  return new Set(ids).size;
}

export function report(q:QuotationRecord,s=q.order?.costing ?? blankSheet(q)){
  const order=q.order!;
  const loads=order.tracking?.shipments ?? [];
  const fx=q.calculation.quotationFxRate;
  const cancelled=order.tracking?.stage==='Cancelled';
  const sales=s.sales===null?(cancelled?0:q.calculation.invoiceTotalUsd):s.sales/(s.salesCurrency==='PKR'?s.salesRate:1);
  const closed=s.closed && s.sales!==null;
  const rows:Row[]=[];
  const budgets=new Map<string,ReturnType<typeof estimates>>();
  for(const l of products(q)){
    budgets.set(l.id,estimates(q,l));
    let remaining=l.quantity;
    for(const [i,load] of [...loads,undefined].entries()){
      const quantity=load?(load.amounts?.[l.index] ?? load.quantity):remaining;
      remaining=mt(remaining-quantity);
      if(quantity<=0) continue;
      const quoted=l.calculation.invoiceTotalUsd*quantity/l.quantity;
      const share=q.calculation.invoiceTotalUsd?quoted/q.calculation.invoiceTotalUsd:quantity/q.calculation.loading.totalNetMt;
      const count=q.input.containerType==='LCL'?0:containerCount(load?.containers??'');
      const salesFx=s.salesCurrency==='PKR'&&s.sales!==null&&fx>0?(sales-s.sales/fx)*share:0;
      rows.push({...zeros(),id:q.id,order:order.number,date:order.createdAt,buyer:q.snapshots.buyer.companyName,
        supplier:l.supplier.supplierName?.trim() || 'Unspecified supplier',
        destination:[q.snapshots.logistics.portOfDischarge,q.snapshots.logistics.country].filter(Boolean).join(', ') || 'Unspecified destination',
        containers:count&&load ? count*quantity/load.quantity : 0,unassignedMt:count?0:quantity,
        country:q.snapshots.buyer.country,product:l.name,packaging:l.pack,lineId:l.id,shipmentId:load?.id ?? '',
        shipment:order.number+' · '+(load?'Shipment '+(load.serial??i+1):'Unallocated'),mt:quantity,
        closed,quoted,sales:sales*share,fx:salesFx,salesFx});
    }
  }
  const breakdown=categories.map(category=>{
    const expected=rows.map(r=>(budgets.get(r.lineId)?.get(category)??0)*r.mt/
      (q.lines?.find(l=>l.id===r.lineId)?.quantity ?? q.calculation.loading.totalNetMt));
    const estimate=expected.reduce((a,b)=>a+b,0);
    let spent=0;
    const recorded=new Map<Row,number>();
    for(const e of s.entries.filter(e=>e.category===category)){
      const targets=rows.filter(r=>(!e.line||e.line===r.lineId)&&(!e.shipment||e.shipment===r.shipmentId));
      const tonnes=targets.reduce((n,r)=>n+r.mt,0);
      const amount=usd(e);
      spent+=amount;
      for(const row of targets){
        const part=amount*row.mt/tonnes;
        recorded.set(row,(recorded.get(row)??0)+part);
        row.spent+=part;
        if(e.currency==='PKR'&&fx>0){
          const impact=(e.amount/fx-amount)*row.mt/tonnes;
          row.costFx+=impact;
          row.fx+=impact;
        }
      }
    }
    // A cost overrun on one shipment cannot pay for an unrecorded cost on another.
    let residual=0;
    rows.forEach((r,i)=>{
      const remaining=closed||cancelled?0:Math.max(0,expected[i]-(recorded.get(r)??0));
      r.estimate+=expected[i];
      r.cost+=remaining;
      residual+=remaining;
    });
    return {category,estimate,spent,variance:spent-estimate,cost:spent+residual};
  });
  for(const r of rows)r.cost+=r.spent;
  const missing=breakdown.filter(c=>c.estimate>=0.005 && !c.spent).map(c=>c.category);
  return {rows,total:sum(rows),breakdown,missing};
}

