import { Injectable } from '@angular/core';
import { splitError } from '../../shared/utils/commercial-terms';
import {
  AppSettings,
  CommissionAgent,
  LogisticsRate,
  PackagingOption,
  Product,
  QuoteCalculation,
  QuotationInput,
  SupplierPrice,
} from '../models/domain.models';

export function shipmentPacking(totalNetMt: number, packaging: PackagingOption) {
  const totalNetKg = totalNetMt * 1000;
  const totalBags = packaging.retailBagKg > 0 ? Math.ceil(totalNetKg / packaging.retailBagKg) : 0;
  const outerPackType = packaging.outerPackType ?? 'Carton';
  const totalCartons = outerPackType === 'Carton' && packaging.bagsPerCarton > 0
    ? Math.ceil(totalBags / packaging.bagsPerCarton) : 0;
  const totalMasterBags = outerPackType === 'Master Bag' && packaging.bagsPerMasterBag > 0
    ? Math.ceil(totalBags / packaging.bagsPerMasterBag) : 0;
  const outerPackCount = outerPackType === 'Carton'
    ? totalCartons
    : outerPackType === 'Master Bag'
      ? totalMasterBags
      : totalBags;
  const outerPackTareKg = outerPackType === 'Carton'
    ? packaging.cartonTareKg
    : outerPackType === 'Master Bag'
      ? packaging.masterBagTareKg
      : 0;
  const totalPackagingTareKg = (totalBags * packaging.bagTareGrams / 1000) + (outerPackCount * outerPackTareKg);
  const dimensionVolumeCbm = packaging.lengthCm * packaging.widthCm * packaging.heightCm / 1_000_000;
  const declaredVolumeCbm = packaging.volumeCbm ?? 0;
  const isBagOnly = outerPackType === 'None' || (outerPackType === 'Carton' && packaging.bagsPerCarton <= 1);
  const estimatedSingleBagVolumeCbm = packaging.retailBagKg > 0
    ? packaging.retailBagKg / 50 * 0.06
    : 0;
  const outerPackVolumeCbm = declaredVolumeCbm > 0
    ? declaredVolumeCbm
    : isBagOnly && estimatedSingleBagVolumeCbm > 0
      ? estimatedSingleBagVolumeCbm
      : dimensionVolumeCbm;
  const totalCargoVolumeCbm = outerPackCount * outerPackVolumeCbm;
  return { totalNetKg, totalBags, totalCartons, totalMasterBags, totalPackagingTareKg, outerPackType, outerPackTareKg, outerPackVolumeCbm, totalCargoVolumeCbm };
}

export const QUOTATION_CALCULATION_VERSION = 2;

interface CalculationLookups {
  product: Product;
  supplier: SupplierPrice;
  packaging: PackagingOption;
  logistics: LogisticsRate;
  agent: CommissionAgent;
  settings: AppSettings;
}

@Injectable({ providedIn: 'root' })
export class QuotationCalculatorService {
  calculate(rawInput: QuotationInput, data: CalculationLookups, allocation?: {quantity:number; share:number; freight:number}): QuoteCalculation {
    const warnings: string[] = [];
    const nonNegative = (value: unknown, label: string): number => {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        warnings.push(`${label} is missing or invalid; using 0.`);
        return 0;
      }
      if (value < 0) {
        warnings.push(`${label} cannot be negative; using 0.`);
        return 0;
      }
      return value;
    };

    const input: QuotationInput = {
      ...rawInput,
      containers: nonNegative(rawInput.containers, 'Containers'),
      netMtPerContainer: nonNegative(rawInput.netMtPerContainer, 'Net MT per container'),
      spotExchangeRate: nonNegative(rawInput.spotExchangeRate, 'Spot exchange rate'),
      fxBufferPercent: nonNegative(rawInput.fxBufferPercent, 'FX buffer percent'),
      minimumProfitPercent: nonNegative(rawInput.minimumProfitPercent, 'Minimum profit percent'),
      targetProfitPercent: nonNegative(rawInput.targetProfitPercent, 'Target profit percent'),
      premiumProfitPercent: nonNegative(rawInput.premiumProfitPercent, 'Premium profit percent'),
      contingencyPercent: nonNegative(rawInput.contingencyPercent, 'Contingency percent'),
      bankCostPercent: nonNegative(rawInput.bankCostPercent, 'Bank cost percent'),
      priceRoundingUsdPerMt: nonNegative(rawInput.priceRoundingUsdPerMt, 'Price rounding increment'),
      buyerTargetUsdPerMt: nonNegative(rawInput.buyerTargetUsdPerMt, 'Buyer target price'),
      advancePercent: nonNegative(rawInput.advancePercent ?? 0, 'Advance percent'),
      balancePercent: nonNegative(rawInput.balancePercent ?? 0, 'Balance percent'),
      paymentTenorDays: nonNegative(rawInput.paymentTenorDays ?? 0, 'Payment tenor'),
      paymentFinancingAnnualPercent: nonNegative(rawInput.paymentFinancingAnnualPercent ?? 0, 'Payment financing rate'),
      paymentBankChargesUsd: nonNegative(rawInput.paymentBankChargesUsd ?? 0, 'Payment bank charges'),
      paymentRiskBufferPercent: nonNegative(rawInput.paymentRiskBufferPercent ?? 0, 'Payment risk buffer'),
    };

    const supplier: SupplierPrice = {
      ...data.supplier,
      ricePricePkrPerMt: nonNegative(data.supplier.ricePricePkrPerMt, 'Rice purchase price'),
      processingPkrPerMt: nonNegative(data.supplier.processingPkrPerMt, 'Processing cost'),
      otherPkrPerMt: nonNegative(data.supplier.otherPkrPerMt, 'Other product cost'),
    };
    const packaging: PackagingOption = {
      ...data.packaging,
      retailBagKg: nonNegative(data.packaging.retailBagKg, 'Retail bag weight'),
      bagsPerCarton: nonNegative(data.packaging.bagsPerCarton, 'Bags per carton'),
      cartonNetKg: nonNegative(data.packaging.cartonNetKg, 'Carton net weight'),
      bagsPerMasterBag: nonNegative(data.packaging.bagsPerMasterBag ?? 0, 'Bags per master bag'),
      masterBagRatePkr: nonNegative(data.packaging.masterBagRatePkr ?? 0, 'Master bag rate'),
      masterBagTareKg: nonNegative(data.packaging.masterBagTareKg ?? 0, 'Master bag tare'),
      bagRatePkr: nonNegative(data.packaging.bagRatePkr, 'Bag rate'),
      cartonRatePkr: nonNegative(data.packaging.cartonRatePkr, 'Carton rate'),
      bagTareGrams: nonNegative(data.packaging.bagTareGrams, 'Bag tare'),
      cartonTareKg: nonNegative(data.packaging.cartonTareKg, 'Carton tare'),
      lengthCm: nonNegative(data.packaging.lengthCm, 'Carton length'),
      widthCm: nonNegative(data.packaging.widthCm, 'Carton width'),
      heightCm: nonNegative(data.packaging.heightCm, 'Carton height'),
      volumeCbm: data.packaging.volumeCbm == null
        ? 0
        : nonNegative(data.packaging.volumeCbm, 'Outer package volume'),
    };
    const rawOrigin = data.logistics.originCharges;
    const logistics: LogisticsRate = {
      ...data.logistics,
      originCharges: {
        inlandTransportPkr: nonNegative(rawOrigin?.inlandTransportPkr, 'Inland transport charge'),
        containerPositioningPkr: nonNegative(rawOrigin?.containerPositioningPkr, 'Container positioning charge'),
        stuffingPkr: nonNegative(rawOrigin?.stuffingPkr, 'Stuffing charge'),
        customsDocsPkr: nonNegative(rawOrigin?.customsDocsPkr, 'Customs and documents charge'),
        portTerminalPkr: nonNegative(rawOrigin?.portTerminalPkr, 'Port terminal charge'),
        vgmPkr: nonNegative(rawOrigin?.vgmPkr, 'VGM charge'),
        sealPkr: nonNegative(rawOrigin?.sealPkr, 'Seal charge'),
        certificatesPkr: nonNegative(rawOrigin?.certificatesPkr, 'Certificates charge'),
        inspectionPkr: nonNegative(rawOrigin?.inspectionPkr, 'Inspection charge'),
        additionalPkr: nonNegative(rawOrigin?.additionalPkr, 'Additional origin charge'),
      },
      oceanFreightUsd: nonNegative(data.logistics.oceanFreightUsd, 'Ocean freight'),
      freightSurchargeUsd: nonNegative(data.logistics.freightSurchargeUsd, 'Freight surcharge'),
      lclFreightUsdPerCbm: nonNegative(data.logistics.lclFreightUsdPerCbm ?? 0, 'LCL freight per CBM'),
      lclFreightUsdPerMt: nonNegative(data.logistics.lclFreightUsdPerMt ?? 0, 'LCL freight per MT'),
      minimumLclFreightUsd: nonNegative(data.logistics.minimumLclFreightUsd ?? 0, 'Minimum LCL freight'),
      fixedInsuranceUsd: nonNegative(data.logistics.fixedInsuranceUsd, 'Fixed insurance'),
      insurancePercentOfCfr: nonNegative(data.logistics.insurancePercentOfCfr, 'Insurance percent'),
      destinationDeliveryUsd: nonNegative(data.logistics.destinationDeliveryUsd ?? 0, 'Destination delivery charge'),
      destinationCustomsClearanceUsd: nonNegative(data.logistics.destinationCustomsClearanceUsd ?? 0, 'Destination customs clearance charge'),
      destinationDutiesTaxesUsd: nonNegative(data.logistics.destinationDutiesTaxesUsd ?? 0, 'Destination duties and taxes'),
    };
    const agent: CommissionAgent = {
      ...data.agent,
      rate: nonNegative(data.agent.rate, 'Commission rate'),
    };

    const quoteDate = new Date(`${input.quoteDate}T00:00:00`);
    const totalNetMt = allocation?.quantity ?? Math.max(0, input.containers) * Math.max(0, input.netMtPerContainer);
    const { totalNetKg, totalBags, totalCartons, totalMasterBags, totalPackagingTareKg, outerPackType, outerPackTareKg, outerPackVolumeCbm, totalCargoVolumeCbm } = shipmentPacking(totalNetMt, packaging);
    const grossCargoPerContainerKg = input.containers > 0
      ? (totalNetKg + totalPackagingTareKg) / input.containers : 0;
    const cargoVolumePerContainerCbm = input.containers > 0
      ? totalCargoVolumeCbm / input.containers : 0;

    const isLcl = input.containerType === 'LCL';
    const container = isLcl
      ? { payloadKg: 0, usableVolumeCbm: 0 }
      : input.containerType === "40' Dry FCL"
      ? { payloadKg: 26_500, usableVolumeCbm: 60.3 }
      : { payloadKg: 28_000, usableVolumeCbm: 33 };
    const bagsPerOuterPack = outerPackType === 'Carton'
      ? packaging.bagsPerCarton
      : outerPackType === 'Master Bag'
        ? packaging.bagsPerMasterBag
        : 1;
    const outerPackNetKg = outerPackType === 'Carton' && packaging.cartonNetKg > 0
      ? packaging.cartonNetKg
      : bagsPerOuterPack * packaging.retailBagKg;
    const grossCartonWeightKg = outerPackNetKg
      + (bagsPerOuterPack * packaging.bagTareGrams / 1000)
      + outerPackTareKg;
    const maxByWeight = !isLcl && grossCartonWeightKg > 0 ? Math.floor(container.payloadKg / grossCartonWeightKg) : 0;
    const maxByVolume = !isLcl && outerPackVolumeCbm > 0 ? Math.floor(container.usableVolumeCbm / outerPackVolumeCbm) : 0;
    const recommendedMaxCartons = Math.min(maxByWeight || 0, maxByVolume || 0);
    const recommendedMaxNetMt = recommendedMaxCartons * outerPackNetKg / 1000;
    const weightUtilizationPercent = container.payloadKg > 0 ? grossCargoPerContainerKg / container.payloadKg * 100 : 0;
    const volumeUtilizationPercent = container.usableVolumeCbm > 0 ? cargoVolumePerContainerCbm / container.usableVolumeCbm * 100 : 0;
    const withinLimits = isLcl || (weightUtilizationPercent <= 100 && volumeUtilizationPercent <= 100);
    if (weightUtilizationPercent > 100) warnings.push('Gross cargo exceeds the planning payload.');
    if (volumeUtilizationPercent > 100) warnings.push('Outer-pack volume exceeds the usable container volume.');

    const calculatedFxRate = input.spotExchangeRate * (1 - input.fxBufferPercent / 100);
    const quotationFxRate = Number.isFinite(calculatedFxRate) && calculatedFxRate > 0 ? calculatedFxRate : 0;
    if (quotationFxRate <= 0) warnings.push('Enter a valid PKR/USD exchange rate and FX safety buffer.');
    if (input.fxBufferPercent > 25) warnings.push('FX safety buffer should be between 0% and 25%.');

    const productAndProcessingPkr = (
      supplier.ricePricePkrPerMt + supplier.processingPkrPerMt + supplier.otherPkrPerMt
    ) * totalNetMt;
    const packagingPkr = packaging.bagRatePkr * totalBags
      + packaging.cartonRatePkr * totalCartons
      + packaging.masterBagRatePkr * totalMasterBags;
    const originPerContainerPkr = Object.values(logistics.originCharges).reduce((sum, value) => sum + Number(value || 0), 0);
    const fcaOriginPerContainerPkr = logistics.originCharges.inlandTransportPkr
      + logistics.originCharges.containerPositioningPkr
      + logistics.originCharges.stuffingPkr
      + logistics.originCharges.customsDocsPkr
      + logistics.originCharges.vgmPkr
      + logistics.originCharges.sealPkr
      + logistics.originCharges.certificatesPkr
      + logistics.originCharges.inspectionPkr
      + logistics.originCharges.additionalPkr;
    // Apportion fixed costs only after computing physical quantities.
    if (allocation) input.containers *= allocation.share;
    const originChargesPkr = originPerContainerPkr * input.containers;
    const localChargesPkr = originChargesPkr;
    const baseGoodsPkr = productAndProcessingPkr + packagingPkr;
    const directExwPkr = baseGoodsPkr;
    const directFcaPkr = baseGoodsPkr + fcaOriginPerContainerPkr * input.containers;
    const directFobPkr = baseGoodsPkr + originChargesPkr;
    const directExwUsd = quotationFxRate > 0 ? directExwPkr / quotationFxRate : 0;
    const directFcaUsd = quotationFxRate > 0 ? directFcaPkr / quotationFxRate : 0;
    const directFobUsd = quotationFxRate > 0 ? directFobPkr / quotationFxRate : 0;
    const addCommercialFactors = (directUsd: number) => directUsd * (1 + input.contingencyPercent / 100 + input.bankCostPercent / 100);
    const exwCostUsd = addCommercialFactors(directExwUsd);
    const fcaCostUsd = addCommercialFactors(directFcaUsd);
    const contingencyUsd = directFobUsd * input.contingencyPercent / 100;
    const bankCostUsd = directFobUsd * input.bankCostPercent / 100;
    const fobCostUsd = directFobUsd + contingencyUsd + bankCostUsd;
    const lclVariableFreightUsd = Math.max(
      logistics.lclFreightUsdPerCbm * totalCargoVolumeCbm,
      logistics.lclFreightUsdPerMt * totalNetMt,
      logistics.minimumLclFreightUsd * input.containers,
    );
    const freightUsd = allocation ? allocation.freight * allocation.share : isLcl
      ? (lclVariableFreightUsd > 0 ? lclVariableFreightUsd : logistics.oceanFreightUsd * input.containers)
        + logistics.freightSurchargeUsd * input.containers
      : (logistics.oceanFreightUsd + logistics.freightSurchargeUsd) * input.containers;
    const cfrCostUsd = fobCostUsd + freightUsd;
    const insuranceIncludedInFreight = logistics.freightIncludesInsurance === true;
    const fixedInsuranceUsd = insuranceIncludedInFreight ? 0 : logistics.fixedInsuranceUsd * input.containers;
    const variableInsuranceUsd = insuranceIncludedInFreight ? 0 : cfrCostUsd * logistics.insurancePercentOfCfr / 100;
    const cifCostUsd = cfrCostUsd + fixedInsuranceUsd + variableInsuranceUsd;
    const destinationDeliveryUsd = logistics.destinationDeliveryUsd * input.containers;
    const destinationCustomsClearanceUsd = logistics.destinationCustomsClearanceUsd * input.containers;
    const destinationDutiesTaxesUsd = logistics.destinationDutiesTaxesUsd * input.containers;
    const dapCostUsd = cfrCostUsd + destinationDeliveryUsd;
    const ddpCostUsd = dapCostUsd + destinationCustomsClearanceUsd + destinationDutiesTaxesUsd;
    const selectedTermBaseCostUsd = input.tradeTerm === 'LOCAL'
      ? exwCostUsd
      : input.tradeTerm === 'CIF'
        ? cifCostUsd
        : input.tradeTerm === 'CFR' || input.tradeTerm === 'CNF'
          ? cfrCostUsd
          : input.tradeTerm === 'DAP'
            ? dapCostUsd
            : input.tradeTerm === 'DDP'
              ? ddpCostUsd
              : input.tradeTerm === 'EXW'
                ? exwCostUsd
                : input.tradeTerm === 'FCA'
                  ? fcaCostUsd
                  : fobCostUsd;
    const partError = input.paymentMethod === 'split' ? splitError(input.paymentParts) : '';
    if (partError) warnings.push(partError);
    const weightedDays = input.paymentMethod === 'split'
      ? (partError ? 0 : input.paymentParts!.reduce((sum,p) => sum + p.days * p.percent / 100, 0))
      : input.paymentTenorDays * input.balancePercent / 100;
    const paymentFinancingUsd = selectedTermBaseCostUsd * input.paymentFinancingAnnualPercent / 100 * weightedDays / 365;
    const paymentBankChargesUsd = input.paymentBankChargesUsd * (allocation?.share ?? 1);
    const paymentRiskBufferUsd = selectedTermBaseCostUsd * input.paymentRiskBufferPercent / 100;
    const paymentCostsUsd = paymentFinancingUsd + paymentBankChargesUsd + paymentRiskBufferUsd;
    const selectedTermCostUsd = selectedTermBaseCostUsd + paymentCostsUsd;

    const selectedProfitPercent = input.scenario === 'Minimum'
      ? input.minimumProfitPercent
      : input.scenario === 'Premium'
        ? input.premiumProfitPercent
        : input.targetProfitPercent;
    const profitRate = selectedProfitPercent / 100;
    const commissionRate = agent.method === 'invoice-percent' ? agent.rate / 100 : 0;
    const fixedCommissionUsd = agent.method === 'usd-per-mt'
      ? agent.rate * totalNetMt
      : agent.method === 'fixed-per-container'
        ? agent.rate * input.containers
        : 0;

    let rawInvoiceUsd = 0;
    if (input.profitMethod === 'markup') {
      rawInvoiceUsd = agent.method === 'invoice-percent'
        ? selectedTermCostUsd * (1 + profitRate) / Math.max(0.0001, 1 - commissionRate)
        : (selectedTermCostUsd + fixedCommissionUsd) * (1 + profitRate);
    } else {
      rawInvoiceUsd = agent.method === 'invoice-percent'
        ? selectedTermCostUsd / Math.max(0.0001, 1 - profitRate - commissionRate)
        : (selectedTermCostUsd + fixedCommissionUsd) / Math.max(0.0001, 1 - profitRate);
    }

    const rounding = Math.max(0.01, input.priceRoundingUsdPerMt || 1);
    const rawPriceUsdPerMt = totalNetMt > 0 ? rawInvoiceUsd / totalNetMt : 0;
    // Commercial rounding must not reduce the price below the calculated target.
    const roundedQuotient = Math.ceil((rawPriceUsdPerMt / rounding) - 1e-9);
    const quotedPriceUsdPerMt = Number.isFinite(roundedQuotient)
      ? Number((Math.max(0, roundedQuotient) * rounding).toFixed(10))
      : 0;
    const invoiceTotalUsd = quotedPriceUsdPerMt * totalNetMt;
    const commissionUsd = agent.method === 'invoice-percent' ? invoiceTotalUsd * commissionRate : fixedCommissionUsd;
    const netProfitUsd = invoiceTotalUsd - selectedTermCostUsd - commissionUsd;
    const actualGrossMarginPercent = invoiceTotalUsd > 0 ? netProfitUsd / invoiceTotalUsd * 100 : 0;
    const breakEvenInvoiceUsd = agent.method === 'invoice-percent'
      ? selectedTermCostUsd / Math.max(0.0001, 1 - commissionRate)
      : selectedTermCostUsd + fixedCommissionUsd;
    const breakEvenUsdPerMt = totalNetMt > 0 ? breakEvenInvoiceUsd / totalNetMt : 0;
    const buyerTargetDifferenceUsdPerMt = input.buyerTargetUsdPerMt > 0
      ? input.buyerTargetUsdPerMt - quotedPriceUsdPerMt : 0;

    const freightTerms = ['CFR', 'CNF', 'CIF', 'DAP', 'DDP'];
    if (freightTerms.includes(input.tradeTerm) && (!logistics.portOfDischarge || /confirm|exact port|\[/.test(logistics.portOfDischarge.toLowerCase()))) {
      warnings.push('Confirm the exact destination port before issuing the quotation.');
    }
    if (input.tradeTerm === 'FCA') warnings.push('For FCA, confirm the exact named place and review which origin charges are included.');
    if (input.tradeTerm === 'CNF') warnings.push('CNF is commercial shorthand; the quotation uses a CFR Incoterms 2020 cost basis.');
    if (logistics.containerType !== input.containerType) warnings.push('Selected logistics rate is for a different container type.');
    if (supplier.ricePricePkrPerMt <= 0) warnings.push('Rice purchase price is zero. Update the supplier price.');
    if (freightTerms.includes(input.tradeTerm) && freightUsd <= 0) {
      warnings.push('Freight is zero for a CFR/CNF/CIF/DAP/DDP quotation.');
    }
    if (input.tradeTerm === 'CIF'
      && fixedInsuranceUsd + variableInsuranceUsd <= 0
      && !(insuranceIncludedInFreight && freightUsd > 0)) {
      warnings.push('Insurance is zero for a CIF quotation.');
    }
    if (input.tradeTerm === 'DAP' && destinationDeliveryUsd <= 0) {
      warnings.push('Destination delivery is zero for a DAP quotation.');
    }
    if (input.tradeTerm === 'DDP' && destinationDeliveryUsd <= 0) {
      warnings.push('Destination delivery is zero for a DDP quotation.');
    }
    if (input.tradeTerm === 'DDP' && destinationCustomsClearanceUsd + destinationDutiesTaxesUsd <= 0) {
      warnings.push('Import clearance, duties and taxes are zero for a DDP quotation.');
    }
    const productMoqMt = nonNegative(data.product.moqMt ?? 0, 'Product MOQ');
    if (productMoqMt > 0 && totalNetMt > 0 && totalNetMt < productMoqMt) {
      warnings.push(`Order quantity is below the product MOQ of ${productMoqMt} MT.`);
    }
    if (this.isExpired(supplier.validTo, quoteDate)) warnings.push('Supplier price validity has expired.');
    if (this.isExpired(packaging.validTo, quoteDate)) warnings.push('Packaging price validity has expired.');
    if (this.isExpired(logistics.validTo, quoteDate)) warnings.push('Logistics rate validity has expired.');
    if (this.isNotYetValid(supplier.validFrom, quoteDate)) warnings.push('Supplier price is not yet valid for the quotation date.');
    const paymentTotal = input.advancePercent + input.balancePercent;
    if (input.advancePercent > 100 || input.balancePercent > 100 || Math.abs(paymentTotal - 100) > 0.001) {
      warnings.push('Advance and balance percentages must total 100%.');
    }
    if (agent.method === 'invoice-percent' && agent.rate >= 100) {
      warnings.push('Invoice commission must be below 100%.');
    }
    if (input.profitMethod === 'margin' && profitRate >= 1) {
      warnings.push('Margin profit must be below 100%.');
    }
    if (input.profitMethod === 'margin' && profitRate + commissionRate >= 0.95) {
      warnings.push('Profit margin plus commission is too high to calculate safely.');
    }
    if (input.buyerTargetUsdPerMt > 0 && input.buyerTargetUsdPerMt < breakEvenUsdPerMt) {
      warnings.push('Buyer target price is below break-even.');
    }

    return {
      quotationFxRate,
      selectedProfitPercent,
      loading: {
        totalNetMt, totalNetKg, totalBags, totalCartons, totalMasterBags, totalPackagingTareKg,
        grossCargoPerContainerKg, cargoVolumePerContainerCbm,
        payloadLimitKg: container.payloadKg, usableVolumeCbm: container.usableVolumeCbm,
        recommendedMaxCartons, recommendedMaxNetMt,
        weightUtilizationPercent, volumeUtilizationPercent, withinLimits,
      },
      costs: {
        productAndProcessingPkr, packagingPkr, originChargesPkr, localChargesPkr, directFobUsd,
        contingencyUsd, bankCostUsd, exwCostUsd, fcaCostUsd, fobCostUsd, freightUsd, cfrCostUsd,
        fixedInsuranceUsd, variableInsuranceUsd, cifCostUsd,
        destinationDeliveryUsd, destinationCustomsClearanceUsd, destinationDutiesTaxesUsd,
        dapCostUsd, ddpCostUsd,
        paymentFinancingUsd, paymentBankChargesUsd, paymentRiskBufferUsd, paymentCostsUsd,
        selectedTermCostUsd,
      },
      quotedPriceUsdPerMt, invoiceTotalUsd, commissionUsd, netProfitUsd,
      actualGrossMarginPercent, breakEvenUsdPerMt, buyerTargetDifferenceUsdPerMt,
      warnings,
    };
  }

  private isExpired(value: string, quoteDate: Date): boolean {
    if (!value) return false;
    const expiry = new Date(`${value}T23:59:59`);
    return Number.isFinite(expiry.getTime()) && expiry < quoteDate;
  }

  private isNotYetValid(value: string, quoteDate: Date): boolean {
    if (!value || !Number.isFinite(quoteDate.getTime())) return false;
    const start = new Date(`${value}T00:00:00`);
    return Number.isFinite(start.getTime()) && start > quoteDate;
  }
}
