import type {PrintableDocumentType, QuotationRecord} from '../models/domain.models';
import {documentNumber,documentStatus,docFields,freezeDocument,linkedTypes,pdfName} from '../../shared/utils/document-identifiers';
import {isShippingDocument,shipmentCopy} from './shipment-documents';

export const titles: Record<PrintableDocumentType,string>={
  quotation:'Quotation',proforma:'Proforma Invoice','sales-contract':'Sales Contract',
  'commercial-invoice':'Commercial Invoice','packing-list':'Packing List'
};

export function correctionRecord(q:QuotationRecord,type:PrintableDocumentType,shipment:string){
  if(shipment)return isShippingDocument(type)?shipmentCopy(q,shipment,type):undefined;
  return type==='quotation'?q:q.frozen?.[type]??q;
}

export function correctedDocument(current:QuotationRecord,edit:QuotationRecord,type:PrintableDocumentType,
  shipment:string,enabled:boolean):QuotationRecord{
  if(!enabled)throw new Error('Enable final document edits in Company & Defaults first.');
  const prior=correctionRecord(current,type,shipment);
  if(!prior || documentStatus(prior,type)!=='Final' || documentStatus(edit,type)!=='Final' ||
     edit.id!==current.id || edit.quoteNumber!==current.quoteNumber || edit.document.revisionNo!==current.document.revisionNo)
    throw new Error('The original final document and revision must match.');
  const at=new Date().toISOString();
  const q=structuredClone(current);
  const copy=freezeDocument(edit);
  copy.updatedAt=at;
  q.frozen??={};
  // Early files may rely on the live quotation for a previously issued document.
  for(const key of linkedTypes){
    if(documentStatus(current,key)==='Final')q.frozen[key]??=freezeDocument(current);
  }
  if(q.order?.po?.confirmed && (type==='quotation'||type==='proforma')){
    q.order.confirmationCopy??=freezeDocument(current);
  }
  if(type==='quotation'||(!shipment&&isShippingDocument(type))){
    for(const load of current.order?.tracking?.shipments??[]){
      for(const key of ['commercial-invoice','packing-list'] as const){
        if(!load.issued?.[key==='packing-list'?'packingDate':'invoiceDate'])continue;
        if(q.shipmentCopies?.some(v=>v.shipment===load.id&&v.type===key))continue;
        const original=shipmentCopy(current,load.id,key);
        if(!original)throw new Error('Check the issued shipment before editing.');
        (q.shipmentCopies??=[]).push({shipment:load.id,type:key,copy:freezeDocument(original)});
      }
    }
  }
  if(type==='quotation'){
    for(const key of linkedTypes){
      const [number,date,status]=docFields[key];
      copy.document[status]=current.document[status];
      if(documentStatus(current,key)==='Final'){
        copy.document[number]=current.document[number];
        copy.document[date]=current.document[date];
      }
    }
    if(current.order?.costing?.closed && (copy.calculation.invoiceTotalUsd!==current.calculation.invoiceTotalUsd ||
        copy.calculation.loading?.totalNetMt!==current.calculation.loading?.totalNetMt))
      throw new Error('Reopen costing before changing the order value or weight.');
    Object.assign(q,copy,{lines:copy.lines,allocation:copy.allocation,isLocked:true,lockedAt:current.lockedAt,
      revisionOfId:current.revisionOfId,status:current.status});
  }else if(shipment){
    if(!isShippingDocument(type) || documentNumber(copy,type)!==documentNumber(prior,type) ||
       copy.calculation.loading.totalNetMt!==prior.calculation.loading.totalNetMt)
      throw new Error('Shipment number and quantity must match the issued shipment.');
    q.shipmentCopies=(q.shipmentCopies??[]).filter(v=>v.shipment!==shipment||v.type!==type);
    q.shipmentCopies.push({shipment,type,copy});
  }else{
    const [number,date]=docFields[type];
    q.document[number]=copy.document[number];
    q.document[date]=copy.document[date];
    q.frozen[type]=copy;
  }
  (q.finalHistory??=[]).unshift({type,shipment,at,copy:freezeDocument(prior)});
  (q.documentHistory??=[]).unshift({at,action:'Corrected final '+titles[type],file:pdfName(copy,type)});
  q.updatedAt=at;
  return q;
}
