import { describe, expect, it } from 'vitest';
import { QuotationRecord } from '../models/domain.models';
import { emptyShipment, trackingError, numberLoads } from './order-tracking';
import { shipmentCopy, issueShipment } from './shipment-documents';

function fixture() {
  return {
    quoteNumber:'AAF-EQ-123', input:{containers:3}, document:{commercialInvoiceNumber:'CI-123', packingListNumber:'PL-123',verifiedGrossMassKg:30000},
    order:{buyerReference:'PO-1', tracking:{shipments:[{...emptyShipment('a',15),bill:'A'}, {...emptyShipment('b',10),bill:'B'}]}},
    snapshots:{logistics:{},packaging:{retailBagKg:5,bagTareGrams:10,outerPackType:'Master Bag',bagsPerMasterBag:5,masterBagTareKg:0.1,volumeCbm:0.04}},
    calculation:{quotedPriceUsdPerMt:631,invoiceTotalUsd:15775,loading:{totalNetMt:25}}
  } as unknown as QuotationRecord;
}
describe('Shipment paperwork',()=>{
  it('does not recycle removed shipment numbers',()=>{
    const t=fixture().order!.tracking!;
    numberLoads(t);
    t.shipments.pop();
    t.shipments.push(emptyShipment('c',10));
    numberLoads(t);
    expect(t.shipments.map(s=>s.serial)).toEqual([1,3]);
  });
  it('rejects archive data belonging to another shipment',()=>{
    const q=fixture();
    const t=q.order!.tracking!;
    issueShipment(q,'a','packing-list','2026-12-01');
    Object.assign(t,{history:[],due:'',notes:'',stage:'Confirmed'});
    expect(trackingError(t,25,true,'2026-12-02')).toBe('');
    t.shipments[0].issued!.packing!.id='b';
    expect(trackingError(t,25,true,'2026-12-02')).toContain('Invalid shipment snapshot');
  });
  it('uses only the selected load, retaining the agreed unit price',()=>{
    const q=fixture();
    const doc=shipmentCopy(q,'b','packing-list')!;
    expect(doc.document).toMatchObject({commercialInvoiceNumber:'CI-123-S02',packingListNumber:'PL-123-S02',billOfLadingNumber:'B',verifiedGrossMassKg:0});
    expect(doc.calculation.invoiceTotalUsd).toBe(6310);
    expect(doc.calculation.loading).toMatchObject({totalNetKg:10000,totalBags:2000,totalMasterBags:400,totalPackagingTareKg:60,cargoVolumePerContainerCbm:16});
    expect(q.calculation.invoiceTotalUsd).toBe(15775);
    expect(shipmentCopy(q,'missing','packing-list')).toBeUndefined();
  });
  it('keeps a final pair linked after tracking updates and a removed sibling',()=>{
    const q=fixture();
    issueShipment(q,'b','commercial-invoice','2026-12-01');
    const loads=q.order!.tracking!.shipments;
    loads.shift();
    loads[0].bill='CHANGED';
    q.order!.buyerReference='CHANGED';
    const copy=shipmentCopy(q,'b','commercial-invoice')!;
    expect(shipmentCopy(q,'b','packing-list')!.document.billOfLadingNumber).toBe('CHANGED');
    expect(copy.document).toMatchObject({billOfLadingNumber:'B',purchaseOrderRef:'PO-1',commercialInvoiceStatus:'Final',packingListStatus:'Draft',commercialInvoiceNumber:'CI-123-S02'});
    issueShipment(q,'b','packing-list','2026-12-02');
    expect(shipmentCopy(q,'b','packing-list')!.document.packingListDate).toBe('2026-12-02');
    expect(()=>issueShipment(q,'b','packing-list','2026-12-03')).toThrow();
  });
});
