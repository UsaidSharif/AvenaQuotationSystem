import { BackupBundle, QuotationRecord } from '../models/domain.models';

// Version 1 wire format after applying legacy defaults. A trailing ? marks optional fields.
const choices: Record<string, string[]> = {
  "TradeTerm": [
    "LOCAL",
    "EXW",
    "FCA",
    "FOB",
    "CFR",
    "CNF",
    "CIF",
    "DAP",
    "DDP"
  ],
  "QuoteScenario": [
    "Minimum",
    "Target",
    "Premium"
  ],
  "QuoteCurrency": [
    "USD",
    "PKR"
  ],
  "QuoteStatus": [
    "Draft",
    "Sent",
    "Under Negotiation",
    "Accepted",
    "Rejected",
    "Expired"
  ],
  "DocumentStatus": [
    "Draft",
    "Final"
  ],
  "ContainerType": [
    "20' Dry FCL",
    "40' Dry FCL",
    "LCL"
  ],
  "ProfitMethod": [
    "margin",
    "markup"
  ],
  "CommissionMethod": [
    "none",
    "invoice-percent",
    "usd-per-mt",
    "fixed-per-container"
  ],
  "PaymentMethod": [
    "advance-tt",
    "tt",
    "lc-at-sight",
    "usance-lc",
    "cad",
    "dp",
    "da",
    "open-account",
    "custom"
  ],
  "BrandingType": [
    "Plain / Generic",
    "Private Label",
    "OEM Packing"
  ],
  "OuterPackType": [
    "Carton",
    "Master Bag",
    "None"
  ],
  "VesselService": [
    "Direct Vessel",
    "Transshipment",
    "To Be Confirmed"
  ],
  "PrintableDocumentType": [
    "quotation",
    "proforma",
    "sales-contract",
    "commercial-invoice",
    "packing-list"
  ]
};
const shapes: Record<string, Record<string, string>> = {
  "BaseRecord": {
    "string": "id createdAt updatedAt"
  },
  "CompanyProfile": {
    "BaseRecord": "",
    "string": "legalName tradingName tagline address processingFacility cityCountry phone email website ntn strn secpRegistration rexId pswId bankName bankBranch accountIban swiftCode bankAddress authorizedSignatory authorizedDesignation"
  },
  "AppSettings": {
    "BaseRecord": "",
    "number": "spotExchangeRate fxBufferPercent minimumProfitPercent targetProfitPercent premiumProfitPercent contingencyPercent bankCostPercent priceRoundingUsdPerMt defaultValidityDays defaultShipmentDays defaultNetMt20Ft defaultNetMt40Ft exportQuoteSequenceStart"
  },
  "Buyer": {
    "BaseRecord": "",
    "string": "companyName contactPerson country city email phone address notes"
  },
  "Product": {
    "BaseRecord": "",
    "string": "code commodity variety process sortexStatus millingDegreePolish samplingBasis gmoStatus referenceSample cropYear hsCode origin notes",
    "measurement": "aglMm chalkyGrainsMaxPercent",
    "number": "brokenPercent moistureMaxPercent yellowGrainsMaxPercent damagedDiscolouredMaxPercent paddyGrainsPercent foreignMatterPercent otherVarietiesAdmixtureMaxPercent moqMt"
  },
  "SupplierPrice": {
    "BaseRecord": "",
    "string": "supplierName productId validFrom validTo notes",
    "number": "ricePricePkrPerMt processingPkrPerMt otherPkrPerMt stockMt"
  },
  "PackagingOption": {
    "BaseRecord": "",
    "string": "code description bagType printing artworkReference artworkApproval closure palletization cylinderPlateCharges specialPackingNotes packingCostBasis supplier validTo",
    "BrandingType": "brandingType",
    "OuterPackType": "outerPackType",
    "number": "retailBagKg bagsPerCarton cartonNetKg bagsPerMasterBag masterBagRatePkr masterBagTareKg approxGrossWeightKg bagRatePkr cartonRatePkr bagTareGrams cartonTareKg lengthCm widthCm heightCm volumeCbm?"
  },
  "OriginCharges": {
    "number": "inlandTransportPkr containerPositioningPkr stuffingPkr customsDocsPkr portTerminalPkr vgmPkr sealPkr certificatesPkr inspectionPkr additionalPkr"
  },
  "LogisticsRate": {
    "BaseRecord": "",
    "string": "laneCode portOfLoading portOfDischarge country shippingLine forwarder validTo",
    "ContainerType": "containerType",
    "OriginCharges": "originCharges",
    "number": "oceanFreightUsd freightSurchargeUsd lclFreightUsdPerCbm lclFreightUsdPerMt minimumLclFreightUsd fixedInsuranceUsd insurancePercentOfCfr destinationDeliveryUsd destinationCustomsClearanceUsd destinationDutiesTaxesUsd transitDays freeDays",
    "boolean": "freightIncludesInsurance?"
  },
  "CommissionAgent": {
    "BaseRecord": "",
    "string": "code name territory paymentTiming notes",
    "CommissionMethod": "method",
    "number": "rate"
  },
  "QuotationInput": {
    "string": "quoteDate buyerId productId supplierPriceId packagingId logisticsId paymentTerms paymentTrigger agentId",
    "number": "validityDays containers netMtPerContainer advancePercent balancePercent paymentTenorDays paymentFinancingAnnualPercent paymentBankChargesUsd paymentRiskBufferPercent shipmentDays spotExchangeRate fxBufferPercent minimumProfitPercent targetProfitPercent premiumProfitPercent contingencyPercent bankCostPercent priceRoundingUsdPerMt buyerTargetUsdPerMt",
    "TradeTerm": "tradeTerm",
    "QuoteScenario": "scenario",
    "QuoteCurrency": "quoteCurrency",
    "ContainerType": "containerType",
    "PaymentMethod": "paymentMethod",
    "ProfitMethod": "profitMethod"
  },
  "QuotationDocumentDetails": {
    "string": "revisionNo buyerRfqRef incotermNamedPlace priceBasis finalInvoiceBasis shipmentPlan lcOpeningDeadline partialShipment transshipment containerStuffing stuffingDate sealNumber etd eta shipmentCommencement latestShipmentDateText lcExpiryPlace presentationPeriod lcConfirmation confirmationCharges bankCharges amendmentCharges documentDiscrepancyCharges draftLcReview lcGoverningRules freightValidity insuranceForCif taxesDuties specialLegalization buyerDocumentaryWording finalShipmentInstructions standardDocumentsIncluded additionalDocuments commercialConditions qualityPackingInspectionTerms shipmentDocumentationTerms paymentSecurityTerms authenticityAcceptanceTerms securityNotice buyerAcknowledgement proformaInvoiceNumber proformaInvoiceDate salesContractNumber salesContractDate commercialInvoiceNumber commercialInvoiceDate packingListNumber packingListDate purchaseOrderRef billOfLadingNumber vesselName voyageNumber containerNumbers consigneeDetails notifyParty",
    "DocumentStatus": "documentStatus proformaInvoiceStatus salesContractStatus commercialInvoiceStatus packingListStatus",
    "number": "quantityTolerancePercent verifiedGrossMassKg",
    "VesselService": "vesselService"
  },
  "LoadingResult": {
    "number": "totalNetMt totalNetKg totalBags totalCartons totalMasterBags totalPackagingTareKg grossCargoPerContainerKg cargoVolumePerContainerCbm payloadLimitKg usableVolumeCbm recommendedMaxCartons recommendedMaxNetMt weightUtilizationPercent volumeUtilizationPercent",
    "boolean": "withinLimits"
  },
  "CostBreakdown": {
    "number": "productAndProcessingPkr packagingPkr originChargesPkr localChargesPkr directFobUsd contingencyUsd bankCostUsd exwCostUsd fcaCostUsd fobCostUsd freightUsd cfrCostUsd fixedInsuranceUsd variableInsuranceUsd cifCostUsd destinationDeliveryUsd destinationCustomsClearanceUsd destinationDutiesTaxesUsd dapCostUsd ddpCostUsd paymentFinancingUsd paymentBankChargesUsd paymentRiskBufferUsd paymentCostsUsd selectedTermCostUsd"
  },
  "QuoteCalculation": {
    "number": "quotationFxRate selectedProfitPercent quotedPriceUsdPerMt invoiceTotalUsd commissionUsd netProfitUsd actualGrossMarginPercent breakEvenUsdPerMt buyerTargetDifferenceUsdPerMt",
    "LoadingResult": "loading",
    "CostBreakdown": "costs",
    "string[]": "warnings"
  },
  "QuotationSnapshots": {
    "Buyer": "buyer",
    "Product": "product",
    "SupplierPrice": "supplier",
    "PackagingOption": "packaging",
    "LogisticsRate": "logistics",
    "CommissionAgent": "agent",
    "CompanyProfile": "company"
  },
  "QuotationRecord": {
    "BaseRecord": "",
    "string": "quoteNumber lockedAt? revisionOfId? revisionRootId? notes",
    "QuoteStatus": "status",
    "boolean": "isLocked?",
    "QuotationInput": "input",
    "QuotationDocumentDetails": "document",
    "QuoteCalculation": "calculation",
    "number": "calculationVersion?",
    "QuotationSnapshots": "snapshots"
  },
  "BackupBundle": {
    "1": "version",
    "string": "exportedAt",
    "CompanyProfile": "company",
    "AppSettings": "settings",
    "Buyer[]": "buyers",
    "Product[]": "products",
    "SupplierPrice[]": "supplierPrices",
    "PackagingOption[]": "packaging",
    "LogisticsRate[]": "logistics",
    "CommissionAgent[]": "agents",
    "QuotationRecord[]": "quotations"
  }
};

function check(value: unknown, type: string, path: string): void {
  if (type === 'measurement' && (value === null || Number.isFinite(value))) return;
  if (type.endsWith('[]') && Array.isArray(value)) {
    const ids = new Set<string>();
    value.forEach((item, index) => {
      check(item, type.slice(0, -2), path + '[' + index + ']');
      if (typeof item === 'string') return;
      if (ids.has(item.id)) throw new Error('Duplicate ID in ' + path + ' at row ' + (index + 1));
      ids.add(item.id);
    });
    return;
  }
  if (shapes[type] && value && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    for (const [kind, fields] of Object.entries(shapes[type])) {
      if (!fields) { check(value, kind, path); continue; }
      for (const field of fields.split(' ')) {
        const key = field.replace(/\?$/, '');
        if (field.endsWith('?') && record[key] === undefined) continue;
        check(record[key], kind, path + '.' + key);
      }
    }
    if (type === 'BaseRecord' && !String(record['id']).trim()) throw new Error('Missing ID in ' + path);
    return;
  }
  if (type === '1' && value === 1 || type === 'number' && Number.isFinite(value)
    || type === 'string' && typeof value === 'string' || type === 'boolean' && typeof value === 'boolean'
    || typeof value === 'string' && choices[type]?.includes(value)) return;
  throw new Error('Invalid or missing ' + path + ' (expected ' + type + ').');
}

export function revisionKey(quoteNumber: string, revisionNo: string): string {
  const number = quoteNumber.trim().toUpperCase();
  const revision = revisionNo.trim().toUpperCase().replace(/^0+(?=\d+$)/, '');
  if (!number || !revision) throw new Error('Quotation number and revision are required.');
  return JSON.stringify([number, revision]);
}

export function validateBundle(bundle: BackupBundle): void {
  check(bundle, 'BackupBundle', 'data');
  const seen = new Set<string>();
  for (const quote of bundle.quotations) {
    const key = revisionKey(quote.quoteNumber, quote.document.revisionNo);
    if (seen.has(key)) throw new Error('Duplicate revision ' + quote.document.revisionNo + ' for ' + quote.quoteNumber);
    seen.add(key);
  }
}
