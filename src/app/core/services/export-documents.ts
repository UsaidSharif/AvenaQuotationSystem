import type {Product,QuotationRecord,PrintableDocumentType} from '../models/domain.models';
import {paymentMethodLabel,isLcPayment} from '../../shared/utils/commercial-terms';
import {lineRecords} from './mixed-quote';
import {documentNumber} from '../../shared/utils/document-identifiers';

export function classification(p:Product){
  const code=p.hsCode?.replace(/[.\s]/g,'');
  if(code==='10063010' && /\b(ir\s*-?\s*64|irri|non[- ]?basmati)/i.test(p.variety))
    return '1006.3010 is the Pakistan Basmati code. Verify the product and PCT before issue.';
  if(code==='10063090' && /\bbasmati\b/i.test(p.variety) && !/non[- ]?basmati/i.test(p.variety))
    return 'Check the Basmati classification against Pakistan PCT 1006.3010.';
  return '';
}

export function parts(q:QuotationRecord,total:number){
  const rows=q.input.paymentMethod==='split'?q.input.paymentParts??[]:[];
  const cents=Math.round(total*100);
  let used=0,percent=0;
  return rows.map((p,i)=>{
    percent+=p.percent;
    const end=i===rows.length-1?cents:Math.round(cents*percent/100);
    const amount=(end-used)/100;
    used=end;
    return {amount,percent:p.percent,label:p.method==='advance-tt'?'Advance TT':paymentMethodLabel(p.method)};
  });
}

const small='zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
function words(n:number):string{
  if(n<20)return small[n];
  if(n<100)return 'zero ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')[Math.floor(n/10)]+(n%10?' '+small[n%10]:'');
  const scale=n>=1e12?1e12:n>=1e9?1e9:n>=1e6?1e6:n>=1000?1000:100;
  const label=scale===1e12?'trillion':scale===1e9?'billion':scale===1e6?'million':scale===1000?'thousand':'hundred';
  return words(Math.floor(n/scale))+' '+label+(n%scale?' '+words(n%scale):'');
}
export function amountWords(value:number,currency:string){
  const cents=Math.round(value*100);
  if(!Number.isSafeInteger(cents)||cents<0)return '';
  const whole=Math.floor(cents/100);
  const valueText=words(whole);
  return valueText[0].toUpperCase()+valueText.slice(1)+' '+(currency==='PKR'?'Pakistani rupee':'US dollar')+(whole===1?'':'s')+' and '+String(cents%100).padStart(2,'0')+'/100 only';
}

function ids(s:string){return s.trim().split(/[,;\s]+/).filter(Boolean);}
export function manifest(text:string,containers:string,seals:string,count:number,net:number){
  const rows=text.trim().split(/\r?\n/).filter(Boolean).map(line=>{
    const [id,seal,n,kg,gross,...extra]=line.split(',').map(x=>x.trim());
    return {id,seal,count:Number(n),net:Number(kg),gross:Number(gross),extra};
  });
  const boxes=ids(containers),locks=ids(seals);
  let error='';
  if(!rows.length)return {rows,error:boxes.length>1?'Enter the allocation for each container.':''};
  if(rows.length!==boxes.length||locks.length!==boxes.length||new Set(boxes.map(x=>x.toUpperCase())).size!==boxes.length||new Set(locks.map(x=>x.toUpperCase())).size!==locks.length||
    rows.some((r,i)=>r.id!==boxes[i]||r.seal!==locks[i]||r.extra.length||!Number.isInteger(r.count)||r.count<=0||
      !Number.isFinite(r.net+r.gross)||r.net<=0||r.gross<r.net))
    error='Check container and seal order, whole package counts and measured weights.';
  else if(rows.reduce((n,r)=>n+r.count,0)!==count||Math.abs(rows.reduce((n,r)=>n+r.net,0)-net)>0.001)
    error='Container packages and net weight must match the shipment totals.';
  return {rows,error};
}
export function packageTotal(q:QuotationRecord){
  return lineRecords(q).reduce((sum,r)=>{
    const l=r.calculation.loading;
    return sum+(l.totalMasterBags||l.totalCartons||l.totalBags);
  },0);
}
export function allocation(q:QuotationRecord){
  const d=q.document;
  return manifest(d.containerPlan??'',d.containerNumbers,d.sealNumber,packageTotal(q),q.calculation.loading.totalNetKg);
}
export function gross(q:QuotationRecord){
  const a=allocation(q);
  return a.rows.length&&!a.error?a.rows.reduce((n,r)=>n+r.gross,0):q.calculation.loading.totalNetKg+q.calculation.loading.totalPackagingTareKg;
}
export function issueChecks(q:QuotationRecord,type:PrintableDocumentType){
  const d=q.document, problems:string[]=[];
  const missing=(value?:string)=>!value?.trim()||/^(tbc|tbd|n\/?a|to be confirmed|marks to confirm|-)$/i.test(value.trim());
  if(q.input.tradeTerm!=='LOCAL'){
    for(const item of lineRecords(q)){
      const p=item.snapshots.product;
      const code=p.hsCode?.replace(/[.\s]/g,'');
      if(!/^\d{8}$/.test(code))problems.push('Verify the eight-digit Pakistan PCT code for '+p.variety+'.');
      const issue=classification(p);
      if(issue)problems.push(issue);
    }
  }
  if(type==='proforma' && !d.piValidity && q.input.quoteDate){
    const end=new Date(q.input.quoteDate+'T00:00:00Z');
    end.setUTCDate(end.getUTCDate()+q.input.validityDays);
    if(end.getTime()<Date.parse(d.proformaInvoiceDate))problems.push('Enter an updated PI validity date for this expired quotation.');
  }
  if(type==='proforma' && d.piValidity && d.piValidity<d.proformaInvoiceDate)problems.push('PI validity ends before the invoice date.');
  if(type==='sales-contract' && [d.governingLaw,d.disputeTerms,d.claimTerms].some(missing))
    problems.push('Complete governing law, dispute resolution and claims in Contract conditions.');
  if(type!=='commercial-invoice'&&type!=='packing-list')return problems;
  if(type==='commercial-invoice'){
    const total=q.calculation.invoiceTotalUsd*(q.input.quoteCurrency==='PKR'?q.calculation.quotationFxRate:1);
    const charges=[d.invoiceAdvance,d.invoiceFreight,d.invoiceInsurance];
    if(charges.some(v=>v&&!/^\d+(\.\d{1,2})?$/.test(v))||
      Number(d.invoiceAdvance||0)>Math.round(total*100)/100||
      Math.round((Number(d.invoiceFreight||0)+Number(d.invoiceInsurance||0))*100)>Math.round(total*100))
      problems.push('Check advance, freight and insurance against the invoice total. Use positive amounts with up to two decimals.');
  }
  if(!d.shipmentDate||missing(d.transportMode)||missing(d.actualCarrier||q.snapshots.logistics.shippingLine))
    problems.push('Enter the actual shipment date, transport mode and carrier. Use Draft before shipment.');
  if(q.input.tradeTerm!=='LOCAL' && (/sea|ocean|vessel|maritime/i.test(d.transportMode??'')||['FOB','CNF','CFR','CIF'].includes(q.input.tradeTerm)) &&
    [d.vesselName,d.voyageNumber,d.billOfLadingNumber].some(missing))problems.push('Complete vessel, voyage and bill of lading for sea shipment.');
  if(q.input.tradeTerm!=='LOCAL'&&q.input.containerType!=='LCL' &&
    (missing(d.containerNumbers)||missing(d.sealNumber)||ids(d.containerNumbers).length!==ids(d.sealNumber).length||
      ids(d.containerNumbers).length!==q.input.containers))problems.push('Enter one container number and seal per container.');
  if(type==='packing-list'&&missing(d.shippingMarks))problems.push('Confirm shipping marks or enter No marks.');
  if(type==='commercial-invoice' && (isLcPayment(q.input.paymentMethod)||q.input.paymentMethod==='split'&&q.input.paymentParts?.some(p=>isLcPayment(p.method))) &&
     [d.creditNumber,d.creditDate,d.issuingBank].some(missing))problems.push('Enter LC number, date and issuing bank before issuing the invoice.');
  const a=allocation(q);
  if(a.error)problems.push(a.error);
  else if(a.rows.length && d.verifiedGrossMassKg>0 && d.verifiedGrossMassKg<=gross(q))
    problems.push('Container VGM must include container tare in addition to measured gross cargo.');
  return problems;
}
function cargoIdentity(record:QuotationRecord){
  return lineRecords(record).map(r=>[r.snapshots.product.id,r.snapshots.product.hsCode,r.snapshots.product.origin,
    r.snapshots.packaging.id,r.snapshots.packaging.retailBagKg,r.calculation.loading.totalNetKg]);
}
export function pairWarnings(invoice:QuotationRecord,packing:QuotationRecord){
  const result:string[]=[];
  if(documentNumber(invoice,'commercial-invoice')!==documentNumber(packing,'commercial-invoice') ||
    invoice.document.commercialInvoiceDate!==packing.document.commercialInvoiceDate)
    result.push('Packing list references a different commercial invoice number or date. Correct the packing list before sending.');
  if((['purchaseOrderRef','shippingMarks','containerNumbers','sealNumber','billOfLadingNumber','shipmentDate','vesselName','voyageNumber','containerPlan','actualCarrier','transportMode'] as const)
    .some(k=>(invoice.document[k]??'')!==(packing.document[k]??''))||
    invoice.calculation.loading.totalNetKg!==packing.calculation.loading.totalNetKg||packageTotal(invoice)!==packageTotal(packing)||
    invoice.snapshots.buyer.id!==packing.snapshots.buyer.id||
    invoice.snapshots.buyer.companyName!==packing.snapshots.buyer.companyName||
    JSON.stringify(cargoIdentity(invoice))!==JSON.stringify(cargoIdentity(packing)))
    result.push('Invoice and packing list differ. Reconcile buyer, PO, shipment references, packages and weights.');
  return result;
}
