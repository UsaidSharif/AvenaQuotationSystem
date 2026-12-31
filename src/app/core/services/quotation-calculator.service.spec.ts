import { describe, expect, it } from 'vitest';
import {
  AppSettings,
  CommissionAgent,
  LogisticsRate,
  PackagingOption,
  Product,
  QuotationInput,
  SupplierPrice,
  TradeTerm,
} from '../models/domain.models';
import { QuotationCalculatorService } from './quotation-calculator.service';
import { compareSuppliers } from './supplier-comparison';
import { allocationError, mixedCost, mixedShipment } from './mixed-quote';
import type { QuotationRecord } from '../models/domain.models';

type CalculationLookups = Parameters<QuotationCalculatorService['calculate']>[1];

const recordDates = {
  id: 'fixture',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

function input(overrides: Partial<QuotationInput> = {}): QuotationInput {
  return {
    quoteDate: '2026-01-15',
    validityDays: 7,
    buyerId: 'buyer-1',
    tradeTerm: 'FOB',
    scenario: 'Target',
    quoteCurrency: 'USD',
    productId: 'product-1',
    supplierPriceId: 'supplier-1',
    packagingId: 'packaging-1',
    logisticsId: 'logistics-1',
    containerType: "20' Dry FCL",
    containers: 2,
    netMtPerContainer: 10,
    paymentTerms: '100% Advance',
    paymentMethod: 'advance-tt',
    advancePercent: 100,
    balancePercent: 0,
    paymentTenorDays: 0,
    paymentTrigger: 'Before production',
    paymentFinancingAnnualPercent: 0,
    paymentBankChargesUsd: 0,
    paymentRiskBufferPercent: 0,
    shipmentDays: 10,
    agentId: 'agent-none',
    spotExchangeRate: 300,
    fxBufferPercent: 5,
    profitMethod: 'markup',
    minimumProfitPercent: 5,
    targetProfitPercent: 10,
    premiumProfitPercent: 20,
    contingencyPercent: 2,
    bankCostPercent: 1,
    priceRoundingUsdPerMt: 0.01,
    buyerTargetUsdPerMt: 0,
    ...overrides,
  };
}

function lookups(): CalculationLookups {
  const product: Product = {
    ...recordDates,
    id: 'product-1',
    code: 'RICE',
    commodity: 'Rice',
    variety: '1121 Basmati',
    process: 'Steam',
    brokenPercent: 2,
    aglMm: 8.2,
    moistureMaxPercent: 12,
    yellowGrainsMaxPercent: 0,
    damagedDiscolouredMaxPercent: 0,
    paddyGrainsPercent: 0,
    chalkyGrainsMaxPercent: 0,
    foreignMatterPercent: 0,
    otherVarietiesAdmixtureMaxPercent: 0,
    sortexStatus: 'Sortexed',
    millingDegreePolish: 'Double polished',
    samplingBasis: 'Agreed sample',
    gmoStatus: 'Non-GMO',
    referenceSample: 'REF-1',
    cropYear: '2025/26',
    moqMt: 0,
    hsCode: '1006',
    origin: 'Pakistan',
    notes: '',
  };

  const supplier: SupplierPrice = {
    ...recordDates,
    id: 'supplier-1',
    supplierName: 'Test Mill',
    productId: product.id,
    ricePricePkrPerMt: 100_000,
    processingPkrPerMt: 10_000,
    otherPkrPerMt: 5_000,
    validFrom: '2026-01-01',
    validTo: '2026-12-31',
    stockMt: 1_000,
    notes: '',
  };

  const packaging: PackagingOption = {
    ...recordDates,
    id: 'packaging-1',
    code: '10KG-X2',
    description: '2 x 10 kg carton',
    bagType: 'Bag',
    brandingType: 'Plain / Generic',
    outerPackType: 'Carton',
    retailBagKg: 10,
    bagsPerCarton: 2,
    cartonNetKg: 20,
    bagsPerMasterBag: 0,
    masterBagRatePkr: 0,
    masterBagTareKg: 0,
    approxGrossWeightKg: 21.2,
    printing: 'Printed',
    artworkReference: 'ART-1',
    artworkApproval: 'Approved',
    closure: 'Sealed',
    palletization: 'None',
    cylinderPlateCharges: 'Included',
    specialPackingNotes: '',
    packingCostBasis: 'Per unit',
    bagRatePkr: 10,
    cartonRatePkr: 100,
    bagTareGrams: 100,
    cartonTareKg: 1,
    lengthCm: 50,
    widthCm: 40,
    heightCm: 20,
    supplier: 'Test Packaging',
    validTo: '2026-12-31',
  };

  const logistics: LogisticsRate = {
    ...recordDates,
    id: 'logistics-1',
    laneCode: 'PK-TEST-20',
    portOfLoading: 'Port Qasim, Pakistan',
    portOfDischarge: 'Hamad Port, Qatar',
    country: 'Qatar',
    containerType: "20' Dry FCL",
    originCharges: {
      inlandTransportPkr: 50_000,
      containerPositioningPkr: 10_000,
      stuffingPkr: 20_000,
      customsDocsPkr: 15_000,
      portTerminalPkr: 30_000,
      vgmPkr: 5_000,
      sealPkr: 2_000,
      certificatesPkr: 8_000,
      inspectionPkr: 10_000,
      additionalPkr: 5_000,
    },
    oceanFreightUsd: 1_000,
    freightSurchargeUsd: 100,
    lclFreightUsdPerCbm: 0,
    lclFreightUsdPerMt: 0,
    minimumLclFreightUsd: 0,
    fixedInsuranceUsd: 50,
    insurancePercentOfCfr: 1,
    destinationDeliveryUsd: 0,
    destinationCustomsClearanceUsd: 0,
    destinationDutiesTaxesUsd: 0,
    shippingLine: 'Test Line',
    forwarder: 'Test Forwarder',
    transitDays: 10,
    freeDays: 7,
    validTo: '2026-12-31',
  };

  const agent: CommissionAgent = {
    ...recordDates,
    id: 'agent-none',
    code: 'NONE',
    name: 'No agent',
    method: 'none',
    rate: 0,
    territory: '',
    paymentTiming: '',
    notes: '',
  };

  const settings: AppSettings = {
    ...recordDates,
    id: 'settings-main',
    spotExchangeRate: 300,
    fxBufferPercent: 5,
    minimumProfitPercent: 5,
    targetProfitPercent: 10,
    premiumProfitPercent: 20,
    contingencyPercent: 2,
    bankCostPercent: 1,
    priceRoundingUsdPerMt: 0.01,
    defaultValidityDays: 7,
    defaultShipmentDays: 10,
    defaultNetMt20Ft: 10,
    defaultNetMt40Ft: 20,
    exportQuoteSequenceStart: 1010,
  };

  return { product, supplier, packaging, logistics, agent, settings };
}

function zeroOriginCharges(data: CalculationLookups): void {
  for (const key of Object.keys(data.logistics.originCharges) as Array<keyof typeof data.logistics.originCharges>) {
    data.logistics.originCharges[key] = 0;
  }
}

function numericLeaves(value: unknown): number[] {
  if (typeof value === 'number') return [value];
  if (!value || typeof value !== 'object') return [];
  return Object.values(value).flatMap(numericLeaves);
}

describe('QuotationCalculatorService', () => {
  const calculator = new QuotationCalculatorService();
  for (const basis of ['weight','volume','value','manual'] as const) {
    it('counts shared charges once with '+basis+' allocation',()=>{
      const data=lookups();
      const args=input({paymentBankChargesUsd:65});
      const items=[8,12].map((quantity,i)=>({id:String(i),quantity,profit:null,share:i?70:30,
        product:data.product,supplier:data.supplier,packaging:{...data.packaging,retailBagKg:i?5:10,volumeCbm:0.02}}));
      const base=calculator.calculate(args,data);
      const {result,lines}=mixedCost(calculator,args,data,items,basis);
      expect(result.costs.freightUsd).toBeCloseTo(base.costs.freightUsd);
      expect(result.costs.originChargesPkr).toBeCloseTo(base.costs.originChargesPkr);
      expect(result.costs.paymentBankChargesUsd).toBeCloseTo(65);
      expect(result.loading.totalBags).toBe(3200);
      expect(allocationError(lines,[{quantity:10,amounts:[9,1]}])).toMatch(/exceeds/);
      const part=mixedShipment({lines,calculation:result} as QuotationRecord,[0,4],1);
      expect(part.lines.length).toBe(1);
      expect(part.calculation.invoiceTotalUsd).toBeCloseTo(4*lines[1].calculation.quotedPriceUsdPerMt);
    });
  }
  it('finances each deferred portion for its own tenor', () => {
    const result = calculator.calculate(input({ paymentMethod: 'split', advancePercent: 20, balancePercent: 80,
      paymentFinancingAnnualPercent: 12, paymentParts: [
        {method:'advance-tt', percent:20, days:0, trigger:'Before production'},
        {method:'usance-lc', percent:70, days:90, trigger:'From shipment'},
        {method:'tt', percent:10, days:30, trigger:'From shipment'},
      ] }), lookups());
    expect(result.costs.paymentFinancingUsd).toBeCloseTo(result.costs.fobCostUsd * 0.12 * 66 / 365, 9);
  });

  describe('reverse costing and supplier comparison', () => {
    it.each(['LOCAL','EXW','FCA','FOB','CFR','CNF','CIF','DAP','DDP'] as TradeTerm[])('finds the last affordable paisa for %s', tradeTerm => {
      const data = lookups();
      const quote = input({ tradeTerm, buyerTargetUsdPerMt: 1102.25, priceRoundingUsdPerMt: 5,
        balancePercent: 70, advancePercent: 30, paymentMethod: 'tt', paymentTenorDays: 90,
        paymentFinancingAnnualPercent: 12, paymentBankChargesUsd: 80, paymentRiskBufferPercent: 2 });
      for (const method of ['none','invoice-percent','fixed-per-container','usd-per-mt'] as const) {
        data.agent = { ...data.agent, method, rate: 3 };
        for (const profitMethod of ['markup','margin'] as const) {
          quote.profitMethod = profitMethod;
          const limit = compareSuppliers(calculator, quote, data, [data.supplier]).limit!;
          expect(limit).toBeGreaterThan(0);
          const price = (ricePricePkrPerMt: number) => calculator.calculate(quote, {
            ...data, supplier: { ...data.supplier, ricePricePkrPerMt },
          }).quotedPriceUsdPerMt;
          expect(price(limit)).toBeLessThanOrEqual(1100);
          expect(price(limit + 0.01)).toBeGreaterThan(1102.25);
        }
      }
    });

    it('orders available suppliers by total mill cost and keeps other products out', () => {
      const data = lookups();
      const mill = data.supplier;
      const suppliers = [mill, { ...mill, id: 'lower', ricePricePkrPerMt: 105000, processingPkrPerMt: 0 },
        { ...mill, id: 'old', validTo: '2025-01-01', ricePricePkrPerMt: 1 },
        { ...mill, id: 'other', productId: 'another' }];
      const result = compareSuppliers(calculator, input(), data, suppliers);
      expect(result.rows.map(r => r.supplier.id)).toEqual(['lower', mill.id, 'old']);
      expect(result.rows[0].millCost).toBe(110000);
      expect(result.rows[2].status).toBe('Expired');
      expect(result.limit).toBeNull();
      expect(compareSuppliers(calculator, input({buyerTargetUsdPerMt: 1}), data, suppliers).limit).toBeNull();
      expect(mill.ricePricePkrPerMt).toBe(100000);
    });
  });

  describe('base cost and loading calculations', () => {
    it('calculates quantities, packaging, origin costs, and utilization from independent units', () => {
      const result = calculator.calculate(input(), lookups());

      expect(result.quotationFxRate).toBe(285);
      expect(result.loading.totalNetMt).toBe(20);
      expect(result.loading.totalNetKg).toBe(20_000);
      expect(result.loading.totalBags).toBe(2_000);
      expect(result.loading.totalCartons).toBe(1_000);
      expect(result.loading.totalPackagingTareKg).toBe(1_200);
      expect(result.loading.grossCargoPerContainerKg).toBe(10_600);
      expect(result.loading.cargoVolumePerContainerCbm).toBe(20);
      expect(result.loading.weightUtilizationPercent).toBeCloseTo(37.857_142_857, 8);
      expect(result.loading.volumeUtilizationPercent).toBeCloseTo(60.606_060_606, 8);
      expect(result.loading.withinLimits).toBe(true);

      expect(result.costs.productAndProcessingPkr).toBe(2_300_000);
      expect(result.costs.packagingPkr).toBe(120_000);
      expect(result.costs.originChargesPkr).toBe(310_000);
      expect(result.costs.directFobUsd).toBeCloseTo(9_578.947_368, 6);
      expect(result.costs.contingencyUsd).toBeCloseTo(191.578_947, 6);
      expect(result.costs.bankCostUsd).toBeCloseTo(95.789_474, 6);
    });

    it('uses the lower 40-foot payload and higher volume planning limits', () => {
      const result = calculator.calculate(
        input({ containerType: "40' Dry FCL" }),
        { ...lookups(), logistics: { ...lookups().logistics, containerType: "40' Dry FCL" } },
      );

      expect(result.loading.payloadLimitKg).toBe(26_500);
      expect(result.loading.usableVolumeCbm).toBe(60.3);
      expect(result.loading.recommendedMaxCartons).toBeGreaterThan(0);
    });

    it('uses a 28 MT payload and approximately 33 CBM for a 20-foot container', () => {
      const result = calculator.calculate(input(), lookups());

      expect(result.loading.payloadLimitKg).toBe(28_000);
      expect(result.loading.usableVolumeCbm).toBe(33);
    });

    it('uses the declared 50 kg bag volume instead of oversized legacy dimensions', () => {
      const data = lookups();
      data.packaging.retailBagKg = 50;
      data.packaging.bagsPerCarton = 1;
      data.packaging.cartonNetKg = 50;
      data.packaging.cartonTareKg = 0;
      data.packaging.volumeCbm = 0.06;

      const result = calculator.calculate(input({ netMtPerContainer: 10 }), data);

      expect(result.loading.cargoVolumePerContainerCbm).toBeCloseTo(12, 10);
      expect(result.loading.recommendedMaxNetMt).toBeCloseTo(27.5, 10);
    });

    it('treats 25 kg bags with no outer covering as individual packages', () => {
      const data = lookups();
      data.packaging.outerPackType = 'None';
      data.packaging.retailBagKg = 25;
      data.packaging.bagsPerCarton = 0;
      data.packaging.cartonNetKg = 0;
      data.packaging.cartonTareKg = 0;
      data.packaging.volumeCbm = undefined;

      const result = calculator.calculate(input({ netMtPerContainer: 10 }), data);

      expect(result.loading.totalBags).toBe(800);
      expect(result.loading.totalCartons).toBe(0);
      expect(result.loading.totalPackagingTareKg).toBe(0.1 * 800);
      expect(result.loading.cargoVolumePerContainerCbm).toBeCloseTo(12, 10);
    });
  });

  describe('trade terms', () => {
    it.each([
      ['EXW', 8_745.964_912],
      ['FCA', 9_649.473_684],
      ['FOB', 9_866.315_789],
      ['CFR', 12_066.315_789],
      ['CNF', 12_066.315_789],
      ['CIF', 12_286.978_947],
    ] satisfies Array<[TradeTerm, number]>)('selects the correct %s cost stack', (tradeTerm, expectedCost) => {
      const result = calculator.calculate(input({ tradeTerm }), lookups());
      expect(result.costs.selectedTermCostUsd).toBeCloseTo(expectedCost, 6);
    });

    it('calculates LOCAL pricing without freight or export-origin charges on a local lane', () => {
      const data = lookups();
      const exwWithoutOrigin = calculator.calculate(input({ tradeTerm: 'EXW', quoteCurrency: 'PKR' }), data);

      const result = calculator.calculate(input({ tradeTerm: 'LOCAL', quoteCurrency: 'PKR' }), data);

      expect(result.costs.selectedTermCostUsd).toBeCloseTo(exwWithoutOrigin.costs.selectedTermCostUsd, 10);
      expect(result.costs.selectedTermCostUsd).toBeLessThan(result.costs.fobCostUsd);
    });

    it('adds destination carriage for DAP and import clearance, duties, and taxes for DDP', () => {
      const data = lookups();
      data.logistics.destinationDeliveryUsd = 500;
      data.logistics.destinationCustomsClearanceUsd = 100;
      data.logistics.destinationDutiesTaxesUsd = 200;

      const dap = calculator.calculate(input({ tradeTerm: 'DAP' }), data);
      const ddp = calculator.calculate(input({ tradeTerm: 'DDP' }), data);

      expect(dap.costs.destinationDeliveryUsd).toBe(1_000);
      expect(dap.costs.dapCostUsd).toBeCloseTo(dap.costs.cfrCostUsd + 1_000, 10);
      expect(ddp.costs.destinationCustomsClearanceUsd).toBe(200);
      expect(ddp.costs.destinationDutiesTaxesUsd).toBe(400);
      expect(ddp.costs.ddpCostUsd).toBeCloseTo(dap.costs.dapCostUsd + 600, 10);
    });

    it('identifies CNF as commercial shorthand while applying CFR costing', () => {
      const result = calculator.calculate(input({ tradeTerm: 'CNF' }), lookups());
      expect(result.costs.selectedTermCostUsd).toBeCloseTo(result.costs.cfrCostUsd, 10);
      expect(result.warnings).toContain('CNF is commercial shorthand; the quotation uses a CFR Incoterms 2020 cost basis.');
    });
  });

  describe('profit scenarios, methods, and rounding', () => {
    it('applies markup to cost and margin to sales as different formulas', () => {
      const markup = calculator.calculate(input({ profitMethod: 'markup' }), lookups());
      const margin = calculator.calculate(input({ profitMethod: 'margin' }), lookups());

      expect(markup.quotedPriceUsdPerMt).toBeCloseTo(542.65, 8);
      expect(margin.quotedPriceUsdPerMt).toBeCloseTo(548.13, 8);
      expect(margin.quotedPriceUsdPerMt).toBeGreaterThan(markup.quotedPriceUsdPerMt);
      expect(markup.actualGrossMarginPercent).toBeCloseTo(9.091_346, 5);
      expect(margin.actualGrossMarginPercent).toBeCloseTo(10, 3);
    });

    it.each([
      ['Minimum', 5],
      ['Target', 10],
      ['Premium', 20],
    ] as const)('uses the %s scenario percentage', (scenario, expectedPercent) => {
      const result = calculator.calculate(input({ scenario }), lookups());
      expect(result.selectedProfitPercent).toBe(expectedPercent);
    });

    it('rounds the per-MT selling price to the configured increment', () => {
      const result = calculator.calculate(input({ priceRoundingUsdPerMt: 25 }), lookups());
      expect(result.quotedPriceUsdPerMt % 25).toBe(0);
      expect(result.invoiceTotalUsd).toBe(result.quotedPriceUsdPerMt * result.loading.totalNetMt);
    });

    it('falls back to a one-dollar increment when rounding is zero', () => {
      const result = calculator.calculate(input({ priceRoundingUsdPerMt: 0 }), lookups());
      expect(Number.isInteger(result.quotedPriceUsdPerMt)).toBe(true);
    });

    it('rounds upward instead of reducing the calculated selling price', () => {
      const result = calculator.calculate(input({ priceRoundingUsdPerMt: 25 }), lookups());

      expect(result.invoiceTotalUsd).toBeGreaterThanOrEqual(result.costs.selectedTermCostUsd + result.netProfitUsd);
      expect(result.quotedPriceUsdPerMt).toBeGreaterThanOrEqual(525);
    });
  });

  describe('commission and break-even calculations', () => {
    it('supports no commission', () => {
      const result = calculator.calculate(input({ profitMethod: 'margin' }), lookups());
      expect(result.commissionUsd).toBe(0);
      expect(result.breakEvenUsdPerMt).toBeCloseTo(493.315_789, 6);
    });

    it('supports commission as a percentage of the final invoice', () => {
      const data = lookups();
      data.agent.method = 'invoice-percent';
      data.agent.rate = 5;
      const result = calculator.calculate(input({ profitMethod: 'margin' }), data);

      expect(result.commissionUsd).toBeCloseTo(result.invoiceTotalUsd * 0.05, 10);
      expect(result.breakEvenUsdPerMt).toBeCloseTo(519.279_778, 6);
      expect(result.actualGrossMarginPercent).toBeCloseTo(10, 2);
    });

    it('supports commission in USD per metric ton', () => {
      const data = lookups();
      data.agent.method = 'usd-per-mt';
      data.agent.rate = 5;
      const result = calculator.calculate(input({ profitMethod: 'margin' }), data);

      expect(result.commissionUsd).toBe(100);
      expect(result.breakEvenUsdPerMt).toBeCloseTo(498.315_789, 6);
    });

    it('supports fixed commission per container', () => {
      const data = lookups();
      data.agent.method = 'fixed-per-container';
      data.agent.rate = 75;
      const result = calculator.calculate(input({ profitMethod: 'markup' }), data);

      expect(result.commissionUsd).toBe(150);
      expect(result.breakEvenUsdPerMt).toBeCloseTo(500.815_789, 6);
    });

    it('warns and remains finite when margin plus invoice commission is extreme', () => {
      const data = lookups();
      data.agent.method = 'invoice-percent';
      data.agent.rate = 5;
      const result = calculator.calculate(input({ profitMethod: 'margin', targetProfitPercent: 94 }), data);

      expect(result.warnings).toContain('Profit margin plus commission is too high to calculate safely.');
      expect(numericLeaves(result).every(Number.isFinite)).toBe(true);
    });
  });

  describe('FX, freight, and insurance', () => {
    it('reduces the spot FX rate by the safety buffer and raises the USD cost', () => {
      const buffered = calculator.calculate(input({ fxBufferPercent: 5 }), lookups());
      const unbuffered = calculator.calculate(input({ fxBufferPercent: 0 }), lookups());

      expect(buffered.quotationFxRate).toBe(285);
      expect(unbuffered.quotationFxRate).toBe(300);
      expect(buffered.costs.fobCostUsd).toBeGreaterThan(unbuffered.costs.fobCostUsd);
    });

    it('adds ocean freight and surcharge once per container for CFR', () => {
      const result = calculator.calculate(input({ tradeTerm: 'CFR' }), lookups());
      expect(result.costs.freightUsd).toBe(2_200);
      expect(result.costs.cfrCostUsd - result.costs.fobCostUsd).toBeCloseTo(2_200, 10);
    });

    it('adds fixed and CFR-percentage insurance for CIF', () => {
      const result = calculator.calculate(input({ tradeTerm: 'CIF' }), lookups());
      expect(result.costs.fixedInsuranceUsd).toBe(100);
      expect(result.costs.variableInsuranceUsd).toBeCloseTo(result.costs.cfrCostUsd * 0.01, 10);
      expect(result.costs.cifCostUsd).toBeCloseTo(
        result.costs.cfrCostUsd + result.costs.fixedInsuranceUsd + result.costs.variableInsuranceUsd,
        10,
      );
    });

    it('warns when required freight and insurance are zero', () => {
      const data = lookups();
      data.logistics.oceanFreightUsd = 0;
      data.logistics.freightSurchargeUsd = 0;
      data.logistics.fixedInsuranceUsd = 0;
      data.logistics.insurancePercentOfCfr = 0;
      const result = calculator.calculate(input({ tradeTerm: 'CIF' }), data);

      expect(result.warnings).toContain('Freight is zero for a CFR/CNF/CIF/DAP/DDP quotation.');
      expect(result.warnings).toContain('Insurance is zero for a CIF quotation.');
    });
  });

  describe('container limits', () => {
    it('detects a payload breach independently of volume', () => {
      const data = lookups();
      data.packaging.lengthCm = 1;
      data.packaging.widthCm = 1;
      data.packaging.heightCm = 1;
      const result = calculator.calculate(input({ netMtPerContainer: 28 }), data);

      expect(result.loading.weightUtilizationPercent).toBeGreaterThan(100);
      expect(result.loading.volumeUtilizationPercent).toBeLessThan(100);
      expect(result.loading.withinLimits).toBe(false);
      expect(result.warnings).toContain('Gross cargo exceeds the planning payload.');
    });

    it('detects a volume breach independently of payload', () => {
      const data = lookups();
      data.packaging.lengthCm = 100;
      data.packaging.widthCm = 100;
      data.packaging.heightCm = 100;
      const result = calculator.calculate(input(), data);

      expect(result.loading.weightUtilizationPercent).toBeLessThan(100);
      expect(result.loading.volumeUtilizationPercent).toBeGreaterThan(100);
      expect(result.loading.withinLimits).toBe(false);
      expect(result.warnings).toContain('Outer-pack volume exceeds the usable container volume.');
    });

    it('calculates LCL freight by the greater CBM, MT, or minimum basis without FCL limits', () => {
      const data = lookups();
      data.logistics.containerType = 'LCL';
      data.logistics.lclFreightUsdPerCbm = 100;
      data.logistics.lclFreightUsdPerMt = 50;
      data.logistics.minimumLclFreightUsd = 500;
      const result = calculator.calculate(input({ containerType: 'LCL' }), data);

      expect(result.costs.freightUsd).toBe(4_200);
      expect(result.loading.payloadLimitKg).toBe(0);
      expect(result.loading.usableVolumeCbm).toBe(0);
      expect(result.loading.withinLimits).toBe(true);
    });

    it('calculates master-bag counts, cost, and tare weight', () => {
      const data = lookups();
      data.packaging.outerPackType = 'Master Bag';
      data.packaging.bagsPerMasterBag = 10;
      data.packaging.masterBagRatePkr = 50;
      data.packaging.masterBagTareKg = 0.5;
      const result = calculator.calculate(input(), data);

      expect(result.loading.totalCartons).toBe(0);
      expect(result.loading.totalMasterBags).toBe(200);
      expect(result.loading.totalPackagingTareKg).toBe(300);
      expect(result.costs.packagingPkr).toBe(30_000);
    });
  });

  describe('break-even and warnings', () => {
    it('reports the buyer-target difference and warns below break-even', () => {
      const result = calculator.calculate(input({ buyerTargetUsdPerMt: 450 }), lookups());
      expect(result.buyerTargetDifferenceUsdPerMt).toBeCloseTo(450 - result.quotedPriceUsdPerMt, 10);
      expect(result.warnings).toContain('Buyer target price is below break-even.');
    });

    it('warns when the order quantity is below the product MOQ', () => {
      const data = lookups();
      data.product.moqMt = 25;
      const result = calculator.calculate(input(), data);
      expect(result.warnings).toContain('Order quantity is below the product MOQ of 25 MT.');
    });

    it('includes tenor financing, bank charges, and payment-risk buffer in break-even cost', () => {
      const result = calculator.calculate(input({
        paymentMethod: 'usance-lc',
        advancePercent: 0,
        balancePercent: 100,
        paymentTenorDays: 90,
        paymentFinancingAnnualPercent: 10,
        paymentBankChargesUsd: 100,
        paymentRiskBufferPercent: 2,
      }), lookups());
      const baseCost = result.costs.fobCostUsd;

      expect(result.costs.paymentFinancingUsd).toBeCloseTo(baseCost * 0.1 * 90 / 365, 10);
      expect(result.costs.paymentRiskBufferUsd).toBeCloseTo(baseCost * 0.02, 10);
      expect(result.costs.paymentCostsUsd).toBeCloseTo(
        result.costs.paymentFinancingUsd + 100 + result.costs.paymentRiskBufferUsd,
        10,
      );
      expect(result.costs.selectedTermCostUsd).toBeCloseTo(baseCost + result.costs.paymentCostsUsd, 10);
    });

    it('finances only the unpaid portion of a split payment', () => {
      const result = calculator.calculate(input({
        paymentMethod: 'tt', advancePercent: 30, balancePercent: 70,
        paymentTenorDays: 90, paymentFinancingAnnualPercent: 10,
      }), lookups());
      expect(result.costs.paymentFinancingUsd).toBeCloseTo(result.costs.fobCostUsd * 0.7 * 0.1 * 90 / 365, 10);
    });

    it('warns about expired rates, placeholder ports, FCA review, and container mismatches', () => {
      const data = lookups();
      data.supplier.validTo = '2026-01-14';
      data.packaging.validTo = '2026-01-14';
      data.logistics.validTo = '2026-01-14';
      data.logistics.portOfDischarge = '[Confirm exact port]';
      data.logistics.containerType = "40' Dry FCL";

      const cfr = calculator.calculate(input({ tradeTerm: 'CFR' }), data);
      const fca = calculator.calculate(input({ tradeTerm: 'FCA' }), data);

      expect(cfr.warnings).toEqual(expect.arrayContaining([
        'Confirm the exact destination port before issuing the quotation.',
        'Selected logistics rate is for a different container type.',
        'Supplier price validity has expired.',
        'Packaging price validity has expired.',
        'Logistics rate validity has expired.',
      ]));
      expect(fca.warnings).toContain('For FCA, confirm the exact named place and review which origin charges are included.');
    });

    it('warns when a supplier price starts after the quotation date', () => {
      const data = lookups();
      data.supplier.validFrom = '2026-02-01';

      const result = calculator.calculate(input(), data);

      expect(result.warnings).toContain('Supplier price is not yet valid for the quotation date.');
    });

    it('warns when payment percentages do not total 100%', () => {
      const result = calculator.calculate(input({ advancePercent: 30, balancePercent: 30 }), lookups());

      expect(result.warnings).toContain('Advance and balance percentages must total 100%.');
    });
  });

  describe('defensive numeric inputs', () => {
    it('returns a zero, finite calculation for zero quantity', () => {
      const result = calculator.calculate(input({ containers: 0, netMtPerContainer: 0 }), lookups());

      expect(result.loading.totalNetMt).toBe(0);
      expect(result.invoiceTotalUsd).toBe(0);
      expect(result.quotedPriceUsdPerMt).toBe(0);
      expect(result.breakEvenUsdPerMt).toBe(0);
      expect(numericLeaves(result).every(Number.isFinite)).toBe(true);
    });

    it('normalizes negative quantities and costs instead of producing negative financial costs', () => {
      const data = lookups();
      data.supplier.ricePricePkrPerMt = -100_000;
      data.packaging.bagRatePkr = -10;
      data.logistics.oceanFreightUsd = -1_000;
      data.agent.rate = -5;
      const result = calculator.calculate(
        input({ containers: -2, netMtPerContainer: -10, contingencyPercent: -2 }),
        data,
      );

      expect(result.loading.totalNetMt).toBe(0);
      expect(result.invoiceTotalUsd).toBe(0);
      expect(numericLeaves(result.costs).every(value => value >= 0 && Number.isFinite(value))).toBe(true);
      expect(result.warnings.some(warning => warning.includes('cannot be negative'))).toBe(true);
    });

    it('normalizes missing and non-finite numbers and records warnings', () => {
      const malformedInput = input();
      malformedInput.spotExchangeRate = undefined as unknown as number;
      malformedInput.fxBufferPercent = Number.NaN;
      const data = lookups();
      data.packaging.retailBagKg = undefined as unknown as number;
      data.logistics.originCharges.vgmPkr = Number.POSITIVE_INFINITY;

      const result = calculator.calculate(malformedInput, data);

      expect(numericLeaves(result).every(Number.isFinite)).toBe(true);
      expect(result.quotationFxRate).toBe(0);
      expect(result.warnings.some(warning => warning.includes('missing or invalid'))).toBe(true);
    });

    it('handles very large but finite commercial quantities without overflow', () => {
      const data = lookups();
      data.supplier.ricePricePkrPerMt = 1_000_000_000_000;
      data.packaging.retailBagKg = 50;
      data.packaging.bagsPerCarton = 1;
      data.packaging.cartonNetKg = 50;
      const result = calculator.calculate(
        input({ containers: 1_000_000, netMtPerContainer: 1_000, priceRoundingUsdPerMt: 1_000 }),
        data,
      );

      expect(result.loading.totalNetMt).toBe(1_000_000_000);
      expect(result.loading.withinLimits).toBe(false);
      expect(numericLeaves(result).every(Number.isFinite)).toBe(true);
    });

    it('uses safe zero-dollar results and a warning when the FX buffer removes the whole rate', () => {
      const result = calculator.calculate(input({ fxBufferPercent: 100 }), lookups());
      expect(result.quotationFxRate).toBe(0);
      expect(result.quotedPriceUsdPerMt).toBe(0);
      expect(result.warnings).toContain('Enter a valid PKR/USD exchange rate and FX safety buffer.');
    });
  });
});
