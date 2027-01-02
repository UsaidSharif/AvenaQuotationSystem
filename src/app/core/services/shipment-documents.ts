import { QuotationRecord, PrintableDocumentType } from '../models/domain.models';
import { documentNumber } from '../../shared/utils/document-identifiers';
import { localDay, numberLoads } from './order-tracking';
import { shipmentPacking } from './quotation-calculator.service';
import { allocationError, mixedShipment } from './mixed-quote';

export type ShippingDocument = 'commercial-invoice' | 'packing-list';
export function isShippingDocument(type:PrintableDocumentType): type is ShippingDocument {
  return type === 'commercial-invoice' || type === 'packing-list';
}

export function issueShipment(q:QuotationRecord,id:string,type:ShippingDocument,date:string) {
  const t = q.order?.tracking;
  const s = t?.shipments.find(item=>item.id===id);
  if (!t || !s || !q.order || t.stage==='Cancelled') throw new Error('Shipment unavailable.');
  numberLoads(t);
  const key = type==='commercial-invoice' ? 'invoiceDate' : 'packingDate';
  if (s.issued?.[key]) throw new Error('Document is already final.');
  const { issued, ...load } = s;
  s.issued ??= {po:q.order.buyerReference,invoiceDate:'',packingDate:''};
  s.issued[type==='commercial-invoice' ? 'invoice' : 'packing'] = load;
  s.issued[key] = date;
}

export function shipmentCopy(q:QuotationRecord,id:string,type:ShippingDocument): QuotationRecord | undefined {
  const shipments = q.order?.tracking?.shipments;
  const s = shipments?.find(item=>item.id===id);
  if (!s || !shipments || !q.order) return;
  const corrected=q.shipmentCopies?.find(item=>item.shipment===id && item.type===type);
  if(corrected)return corrected.copy;
  const f = s.issued;
  const load = (type==='commercial-invoice' ? f?.invoice : f?.packing) ?? s;
  const serial = s.serial ?? shipments.indexOf(s)+1;
  const suffix = '-S'+String(serial).padStart(2,'0');
  const number = (kind:ShippingDocument) => documentNumber(q,kind)+suffix;
  const p = shipmentPacking(load.quantity,q.snapshots.packaging);
  const containers = Math.max(1,load.containers.split(/[,;\s]+/).filter(Boolean).length);
  const document = {
    ...q.document,
    commercialInvoiceNumber:number('commercial-invoice'), packingListNumber:number('packing-list'),
    commercialInvoiceDate:q.shipmentCopies?.find(v=>v.shipment===id&&v.type==='commercial-invoice')?.copy.document.commercialInvoiceDate||f?.invoiceDate || localDay(), packingListDate:f?.packingDate || localDay(),
    purchaseOrderRef:(f?.po ?? q.order.buyerReference) || q.document.purchaseOrderRef,
    vesselName:load.vessel, voyageNumber:load.voyage, billOfLadingNumber:load.bill,
    containerNumbers:load.containers, sealNumber:load.seals, etd:load.etd, eta:load.eta,
    invoiceFreight:load.invoiceFreight,invoiceInsurance:load.invoiceInsurance,invoiceAdvance:load.invoiceAdvance,
    actualCarrier:load.carrier,containerPlan:load.containerPlan??'',lotDetails:load.lotDetails??'',
    creditDate:load.creditDate||q.document.creditDate,issuingBank:load.issuingBank||q.document.issuingBank,
    creditNumber:load.creditNumber||q.document.creditNumber||q.order.po?.lcRef||'',poDate:q.order.po?.date||q.document.poDate,
    shipmentDate:load.departed, shippingMarks:load.marks || '', transportMode:load.mode || '',
    stuffingDate:load.stuffing || '', verifiedGrossMassKg:load.vgm || 0
  };
  document.commercialInvoiceStatus = f?.invoiceDate ? 'Final' : 'Draft';
  document.packingListStatus = f?.packingDate ? 'Final' : 'Draft';
  if(q.lines && allocationError(q.lines,[load])) return;
  return {
    ...q, frozen:undefined, order:undefined, document,
    input:{...q.input,containers,netMtPerContainer:load.quantity/containers},
    snapshots:{...q.snapshots,logistics:{...q.snapshots.logistics,shippingLine:load.carrier}},
    calculation:{...q.calculation,invoiceTotalUsd:q.calculation.quotedPriceUsdPerMt*load.quantity,
      loading:{...q.calculation.loading,totalNetMt:load.quantity,totalNetKg:p.totalNetKg,
        totalBags:p.totalBags,totalCartons:p.totalCartons,totalMasterBags:p.totalMasterBags,
        totalPackagingTareKg:p.totalPackagingTareKg,cargoVolumePerContainerCbm:p.totalCargoVolumeCbm/containers,
        grossCargoPerContainerKg:(p.totalNetKg+p.totalPackagingTareKg)/containers}},
    ...(q.lines ? mixedShipment(q,load.amounts!,containers) : {})
  };
}
