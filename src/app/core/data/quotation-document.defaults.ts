import { PackagingOption, PaymentPart, PaymentMethod, QuotationDocumentDetails, TradeTerm } from '../models/domain.models';
import { inferPaymentMethod, isLcPayment, paymentMethodLabel } from '../../shared/utils/commercial-terms';

export function createDefaultQuotationDocument(
  paymentTerms = '100% Advance TT',
  shipmentDays = 10,
  tradeTerm: TradeTerm = 'FOB',
  structuredPaymentMethod?: PaymentMethod,
  options?: { parts?: PaymentPart[]; packaging?: PackagingOption; currency: string; place: string; plan: string; sample?: string },
): QuotationDocumentDetails {
  const paymentMethod = structuredPaymentMethod ?? inferPaymentMethod(paymentTerms);
  const paymentLower = paymentTerms.toLowerCase();
  const lcBased = isLcPayment(paymentMethod) || options?.parts?.some(p => isLcPayment(p.method));
  const pack = options?.packaging;
  const branded = !pack || pack.brandingType !== 'Plain / Generic';
  const outer = pack?.outerPackType === 'Carton' ? pack.bagsPerCarton + ' bags per carton'
    : pack?.outerPackType === 'Master Bag' ? pack.bagsPerMasterBag + ' bags per master bag' : 'no outer pack';
  const packing = pack ? [pack.description, pack.retailBagKg + ' kg ' + pack.bagType, outer, pack.brandingType,
    branded ? 'written artwork approval required before printing' : 'standard marking without custom artwork'].join(', ') : '';
  const requirements = [
    paymentLower.includes('advance') ? 'receipt of the agreed advance' : '',
    lcBased ? 'receipt of a workable LC' : '',
    branded ? 'artwork approval' : '',
    'final shipping instructions',
  ].filter(Boolean);
  const commencement = 'After ' + requirements.join(', ');
  const latest = 'Within ' + shipmentDays + ' days after all commencement conditions are met';
  const basis = [tradeTerm, options?.place].filter(Boolean).join(' ') + ' · ' + (options?.currency || 'USD') + ' per MT';
  const taxes = tradeTerm === 'LOCAL'
    ? 'As mutually agreed for local sale'
    : tradeTerm === 'DDP'
      ? 'Seller’s account through import clearance, duties and applicable taxes as expressly costed for the named destination'
      : tradeTerm === 'DAP'
        ? 'Import clearance, duties and taxes are for buyer’s account; seller delivers ready for unloading at the named place'
        : `Buyer’s account as per ${tradeTerm === 'CNF' ? 'CFR cost basis' : tradeTerm} - Incoterms 2020`;
  const freightIncluded = ['CFR', 'CNF', 'CIF', 'DAP', 'DDP'].includes(tradeTerm);

  return {
    revisionNo: '00',
    buyerRfqRef: 'N/A',
    documentStatus: 'Draft',
    quantityTolerancePercent: 5,
    incotermNamedPlace: '',
    priceBasis: basis,
    finalInvoiceBasis: 'Based on actual shipped quantity within agreed tolerance',
    shipmentPlan: options?.plan || '',
    lcOpeningDeadline: lcBased ? 'As per agreed LC opening schedule' : 'N/A',
    partialShipment: 'Not Allowed',
    transshipment: 'Not Allowed',
    vesselService: 'To Be Confirmed',
    containerStuffing: 'Seller’s mill / nominated warehouse',
    stuffingDate: '',
    sealNumber: '',
    verifiedGrossMassKg: 0,
    etd: '',
    eta: '',
    shipmentCommencement: commencement,
    latestShipmentDateText: latest,
    lcExpiryPlace: lcBased ? 'To be agreed' : 'N/A',
    presentationPeriod: lcBased ? 'To be agreed' : 'N/A',
    lcConfirmation: lcBased ? 'As agreed' : 'N/A',
    confirmationCharges: lcBased ? 'As agreed' : 'N/A',
    bankCharges: 'Inside Pakistan: seller; outside Pakistan: buyer, unless agreed otherwise',
    amendmentCharges: lcBased ? 'Buyer’s account unless caused by seller' : 'N/A',
    documentDiscrepancyCharges: lcBased ? 'For account of the party causing the discrepancy' : 'N/A',
    draftLcReview: lcBased ? 'Required before LC issuance' : 'N/A',
    lcGoverningRules: lcBased ? 'UCP 600 unless otherwise agreed' : 'N/A',
    freightValidity: freightIncluded ? 'As per freight quotation validity' : 'N/A',
    insuranceForCif: tradeTerm === 'CIF' ? 'Included as stated in the quotation' : 'N/A',
    taxesDuties: taxes,
    specialLegalization: 'N/A',
    buyerDocumentaryWording: 'N/A',
    finalShipmentInstructions: 'Required before production and booking',
    standardDocumentsIncluded: tradeTerm === 'LOCAL' ? 'Commercial Invoice | Packing List' : (tradeTerm === 'CIF' ? 'Insurance Certificate | ' : '') + 'Commercial Invoice | Packing List | Certificate of Origin | Phytosanitary Certificate | Fumigation Certificate | Full Set of Clean On-Board Bills of Lading',
    additionalDocuments: (tradeTerm === 'CIF' || tradeTerm === 'LOCAL' ? '' : 'Insurance Certificate | ') + 'Weight & Quality Certificate | Inspection Certificate | Health Certificate | Laboratory Analysis Report | Halal Certificate | Chamber-Attested or Legalized Documents',
    commercialConditions: [
      `Price basis: ${basis}. ${tradeTerm === 'LOCAL' ? 'Local delivery as agreed.' : tradeTerm === 'CNF' ? 'CNF is costed on a CFR basis.' : 'Incoterms 2020.'}`,
      'Offer scope: The unit price is based only on the quality, quantity, packing, marking, destination and shipment terms stated in the quotation and Annex A.',
      'Total value: The final invoice value will be based on actual shipped quantity within the agreed tolerance multiplied by the agreed unit price.',
      `Freight validity: ${freightIncluded ? 'As stated in Annex A and subject to carrier validity.' : 'N/A'}`,
      tradeTerm === 'DDP'
        ? 'Included destination costs: Only destination delivery, import-clearance charges, duties and taxes expressly entered in this quotation are included.'
        : 'Excluded costs: Destination customs duties, taxes, import clearance, demurrage, detention and buyer-requested services are excluded unless expressly included.',
    ].join('\n'),
    qualityPackingInspectionTerms: [
      'Quality: Product will be supplied according to the specifications stated in the quotation, Annex A and the final Proforma Invoice or sales contract.',
      packing ? 'Packaging: ' + packing + '.' : 'Packaging: Bag material, size, printing, private-label or OEM artwork, marking, master-bag configuration and special packing requirements require written approval before production.',
      'Inspection: Third-party inspection, laboratory testing, special certification, legalization or destination-specific registration must be agreed before order confirmation, including related charges.',
      'Reference sample: ' + (options?.sample || 'N/A'),
    ].join('\n'),
    shipmentDocumentationTerms: [
      `Shipment commencement: ${commencement}. ${latest}. ${options?.plan || ''}`,
      'Schedule: ETD and ETA are estimates subject to production, port operations, carrier schedules, vessel space, transshipment routing and events beyond the seller’s reasonable control.',
      'Container controls: Stuffing location/date, seal number and VGM are recorded when available and remain subject to the final carrier documents.',
      'Document wording: Buyer-required wording and legalization instructions must be provided before finalization of order to reduce discrepancies and delays.',
      'Document originals: N/A',
    ].join('\n'),
    paymentSecurityTerms: [
      `Payment method: ${paymentTerms || paymentMethodLabel(paymentMethod)}.`,
      `LC review: ${lcBased ? 'Required before LC issuance' : 'N/A'}`,
      'Bank charges: Charges inside Pakistan are for the seller and charges outside Pakistan are for the buyer unless agreed otherwise. Confirmation charges are allocated as written in Annex A.',
      'Beneficiary details: Bank and beneficiary details are intentionally excluded from the quotation and will be issued only on the final Proforma Invoice after commercial acceptance.',
      'No payment substitution: Any change in beneficiary or bank details is valid only when confirmed through an official @avenaagrofoods.com email and independently verified by the buyer.',
    ].join('\n'),
    authenticityAcceptanceTerms: [
      'Authenticity: The quotation is valid only when issued from an official @avenaagrofoods.com email address and signed by an authorized representative of AVENA AGRO FOODS (PRIVATE) LIMITED.',
      'Quotation status: This document is an offer and does not by itself constitute a final sales contract.',
      'Final acceptance: Supply remains subject to written order confirmation, acceptance of the final Proforma Invoice or sales contract, workable payment terms, and availability of product, packaging and shipment space.',
      'Revision control: Only the latest quotation revision issued by the seller is valid; earlier revisions are superseded unless expressly reinstated in writing.',
    ].join('\n'),
    securityNotice: 'SECURITY NOTICE: Verify any change to beneficiary, banking or payment instructions by calling the official Avena contact number shown in this document before remitting funds.',
    buyerAcknowledgement: 'Receipt may be acknowledged separately; commercial acceptance is confirmed only by the final Proforma Invoice or sales contract.',
    proformaInvoiceNumber: '',
    proformaInvoiceDate: '',
    proformaInvoiceStatus: 'Draft',
    salesContractNumber: '',
    salesContractDate: '',
    salesContractStatus: 'Draft',
    commercialInvoiceNumber: '',
    commercialInvoiceDate: '',
    commercialInvoiceStatus: 'Draft',
    packingListNumber: '',
    packingListDate: '',
    packingListStatus: 'Draft',
    purchaseOrderRef: 'N/A',
    billOfLadingNumber: '',
    vesselName: '',
    voyageNumber: '',
    containerNumbers: '',
    consigneeDetails: '',
    notifyParty: 'Same as consignee unless otherwise stated',
  };
}
