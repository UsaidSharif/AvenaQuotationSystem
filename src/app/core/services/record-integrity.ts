import { BackupBundle } from '../models/domain.models';
import { documentNumber, documentStatus, linkedTypes } from '../../shared/utils/document-identifiers';

const normalized = (text: string) => text.trim().toUpperCase();

// Key each problem by record so a legacy issue can be repaired without blocking unrelated edits.
export function integrityIssues(data: BackupBundle) {
  const issues = new Map<string, string>();
  function requireValue(id: string, condition: unknown, message: string) {
    if (!condition) issues.set(id, message);
  }
  requireValue('company', data.company.legalName.trim(), 'Enter the company legal name.');
  requireValue('rate', data.settings.spotExchangeRate > 0, 'Enter a positive exchange rate.');
  requireValue('sequence', Number.isSafeInteger(data.settings.exportQuoteSequenceStart) &&
    data.settings.exportQuoteSequenceStart > 0, 'Enter a positive whole quotation sequence number.');
  const products = new Set(data.products.map(p => p.id));
  for (const p of data.products) {
    requireValue('code:'+p.id, p.code.trim(), 'Enter a product code.');
    requireValue('variety:'+p.id, p.variety.trim(), 'Enter a product variety for ' + p.code + '.');
  }
  for (const s of data.supplierPrices) {
    requireValue('supplier:'+s.id, s.supplierName.trim(), 'Enter a supplier name.');
    requireValue('product:'+s.id+':'+s.productId, products.has(s.productId),
      'Select a saved product for ' + s.supplierName + ' before removing its current product.');
    requireValue('price:'+s.id, s.ricePricePkrPerMt >= 0 && s.processingPkrPerMt >= 0 && s.stockMt >= 0,
      'Supplier prices, processing costs and stock cannot be negative.');
    requireValue('dates:'+s.id, s.validFrom && s.validTo && s.validFrom <= s.validTo, 'Check the supplier price dates.');
  }
  for (const p of data.packaging) {
    requireValue('pack:'+p.id, p.code.trim() && p.description.trim(), 'Enter a packaging code and description.');
    requireValue('weight:'+p.id, p.retailBagKg > 0, 'Bag size must be greater than zero.');
  }
  for (const l of data.logistics) requireValue('lane:'+l.id, l.laneCode.trim() && l.portOfDischarge.trim(),
    'Enter a lane code and discharge port.');
  for (const a of data.agents) requireValue('agent:'+a.id, a.name.trim(), 'Enter an agent name.');
  for (const b of data.buyers) requireValue('buyer:'+b.id, b.companyName.trim(), 'Enter a buyer company name.');

  const owners = new Map<string, {id:string; reference:string}>();
  function reserve(kind:string, value:string, id:string, reference:string) {
    const key = kind + ':' + normalized(value);
    const owner = owners.get(key);
    if (!owner) owners.set(key, {id,reference});
    else if (owner.id !== id) {
      const pair = [owner.id,id].sort().join('|');
      issues.set(key + ':' + pair, 'Duplicate ' + kind + ' number ' + value.trim() +
        ' on ' + owner.reference + ' and ' + reference + '. Choose a different number.');
    }
  }
  for (const q of [...data.quotations].sort((a,b) => a.id.localeCompare(b.id))) {
    const family = q.revisionRootId || q.revisionOfId || q.id;
    const reference = q.quoteNumber + ' rev ' + q.document.revisionNo;
    reserve('quotation', q.quoteNumber, family, reference);
    for (const type of linkedTypes) {
      const number = documentNumber(q,type);
      reserve(type, number, family, reference);
      if (documentStatus(q,type) === 'Final') reserve('final '+type,number,q.id,reference);
      if (type !== 'commercial-invoice' && type !== 'packing-list') continue;
      const loads = q.order?.tracking?.shipments ?? [];
      loads.forEach((load,index) => {
        const suffix = '-S' + String(load.serial ?? index + 1).padStart(2,'0');
        const issued=q.shipmentCopies?.find(v=>v.shipment===load.id && v.type===type);
        reserve(type, issued ? documentNumber(issued.copy,type) : number + suffix, q.id + '/' + load.id, reference + suffix);
      });
    }
  }
  return issues;
}
