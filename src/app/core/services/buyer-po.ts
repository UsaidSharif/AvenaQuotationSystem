import type {QuotationRecord} from '../models/domain.models';
import {isLcPayment} from '../../shared/utils/commercial-terms';
import {localDay} from './order-tracking';

export const checks=[
  'Buyer identity, PO and quotation revision',
  'Product specifications, quality and tolerances',
  'Quantity, packaging, artwork and branding',
  'Unit prices, currency and contract total',
  'Trade term, named place and destination',
  'Payment terms and bank requirements',
  'Shipment deadline and partial shipments',
  'Documents, inspection, penalties and additional conditions'
];
export const lcChecklist=[
  'Operative LC received and authenticated through our bank',
  'Buyer, beneficiary, amount and currency match the agreement',
  'Shipment, expiry and presentation dates are workable',
  'Documents and conditions reviewed, amendments resolved'
];
export interface BuyerPO {
  date:string; checked:boolean[]; discrepancy:string; resolution:string;
  attachment?:{name:string;data:string};
  confirmed:string; released:string; approver:string;
  advanceReceived:number|null; bankRef:string; received:string;
  lcRef:string; expiry:string; latest:string; lcChecks:boolean[]; termsVerified:boolean;
}
export function blankPO():BuyerPO{
  return {date:'',checked:checks.map(()=>false),discrepancy:'',resolution:'',confirmed:'',released:'',
    approver:'',advanceReceived:null,bankRef:'',received:'',lcRef:'',expiry:'',latest:'',
    lcChecks:lcChecklist.map(()=>false),termsVerified:false};
}
export function requirements(q:QuotationRecord){
  const i=q.input, parts=i.paymentParts??[],split=i.paymentMethod==='split';
  const portion=(method:(value:typeof i.paymentMethod)=>boolean)=>parts.reduce((n,p)=>n+(method(p.method)?p.percent:0),0);
  const upfront=split?portion(m=>m==='advance-tt'):i.paymentMethod==='advance-tt'?100:i.advancePercent||0;
  const credit=split?portion(isLcPayment):isLcPayment(i.paymentMethod)?100-upfront:0;
  const rate=i.quoteCurrency==='PKR'?q.calculation.quotationFxRate:1;
  const total=q.calculation.invoiceTotalUsd*rate;
  return {total,rate,upfront,credit,advance:Math.round(total*upfront)/100,lc:Math.round(total*credit)/100};
}
export function verificationError(q:QuotationRecord){
  const o=q.order!,p=o.po!;
  if(!o.buyerReference.trim() || /^(n\/a|pending|tba|-)$/i.test(o.buyerReference.trim()) || !p.date) return 'Enter the buyer PO number and date.';
  if(!p.checked.every(Boolean))return 'Complete all PO checks before issuing confirmation.';
  if(p.discrepancy.trim()&&!p.resolution.trim())return 'Resolve the discrepancy and record the buyer’s agreement.';
  if(!requirements(q).total)return 'A positive contract value is required.';
  return '';
}
export function releaseError(q:QuotationRecord,day=localDay()){
  const p=q.order!.po!,r=requirements(q);
  if(!p.confirmed)return 'Issue the sales order confirmation first.';
  if(r.upfront>0&&(!p.advanceReceived || p.advanceReceived<r.advance || !p.bankRef.trim() || !p.received || p.received>day))
    return 'Verify the full advance, receipt date and bank reference.';
  if(r.credit>0&&(!p.lcRef.trim() || !p.expiry || !p.latest || p.latest<day || p.expiry<p.latest || !p.lcChecks.every(Boolean)))
    return 'Verify the LC reference, shipment deadline, expiry and all LC checks.';
  if(!p.termsVerified||!p.approver.trim())return 'Confirm payment prerequisites and enter the approver’s name.';
  return '';
}
export function productionError(q:QuotationRecord, stage:string){
  return q.order?.po && !q.order.po.released && ['In production','Ready'].includes(stage)
    ? 'Approve production release in Buyer PO before moving to this stage.' : '';
}
export function poStatus(q:QuotationRecord){
  const p=q.order?.po;
  if(!p)return 'Legacy order';
  if(q.order?.tracking?.stage==='Cancelled')return 'Cancelled';
  return p.released?'Production released':p.confirmed?'Confirmation issued':
    p.discrepancy.trim()&&!p.resolution.trim()?'Discrepancy open':'PO review';
}
export const attachmentLimit=5*1024*1024;
export function validAttachment(file:NonNullable<BuyerPO['attachment']>){
  if(!file||typeof file.name!=='string'||typeof file.data!=='string'||file.data.length>Math.ceil(attachmentLimit/3)*4+40||
    /[\\/\u0000-\u001f]/.test(file.name))return false;
  const match=/^data:(application\/pdf|image\/png|image\/jpeg);base64,([a-zA-Z0-9+/]+={0,2})$/.exec(file.data);
  if(!match||match[2].length%4)return false;
  const data=atob(match[2]);
  return data.length<=attachmentLimit && (match[1]==='application/pdf'?/\.pdf$/i.test(file.name)&&data.startsWith('%PDF-'):
    match[1]==='image/png'?/\.png$/i.test(file.name)&&data.startsWith('\x89PNG\r\n\x1a\n'):
    /\.jpe?g$/i.test(file.name)&&data.startsWith('\xff\xd8\xff'));
}
export function poError(q:QuotationRecord){
  const p=q.order?.po;
  if(p===undefined)return '';
  if(!p || ![p.date,p.discrepancy,p.resolution,p.confirmed,p.released,p.approver,p.bankRef,p.received,p.lcRef,p.expiry,p.latest].every(v=>typeof v==='string')
    || typeof p.termsVerified!=='boolean'|| !Array.isArray(p.checked)||p.checked.length!==checks.length||
    !Array.isArray(p.lcChecks)||p.lcChecks.length!==lcChecklist.length||![...p.checked,...p.lcChecks].every(v=>typeof v==='boolean')
    || (p.advanceReceived!==null && (!Number.isFinite(p.advanceReceived)||p.advanceReceived<0)))return 'Invalid buyer PO record.';
  const today=localDay();
  for(const d of [p.date,p.received,p.confirmed,p.released,p.expiry,p.latest]){
    if(d&&(!/^\d{4}-\d{2}-\d{2}$/.test(d)||!Number.isFinite(Date.parse(d))||new Date(d).toISOString().slice(0,10)!==d))return 'Invalid PO or payment date.';
  }
  if(p.date>(p.confirmed||today)||p.confirmed>today||p.received>today||p.released>today||(p.released&&p.released<p.confirmed))return 'Check the PO, confirmation, receipt and release dates.';
  if(p.attachment!==undefined&&!validAttachment(p.attachment))return 'Choose a PDF, PNG or JPEG buyer PO up to 5 MB.';
  if(p.confirmed && verificationError(q))return verificationError(q);
  if(p.released)return releaseError(q,p.released);
  return '';
}
