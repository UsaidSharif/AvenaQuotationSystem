import { QuotationInput, SupplierPrice } from '../models/domain.models';
import { QuotationCalculatorService } from './quotation-calculator.service';

type Lookups = Parameters<QuotationCalculatorService['calculate']>[1];

function rateStatus(supplier: SupplierPrice, date: string, quantity: number): string {
  if (!(supplier.ricePricePkrPerMt > 0)) return 'Price missing';
  if (supplier.processingPkrPerMt < 0 || supplier.otherPkrPerMt < 0) return 'Invalid charges';
  if (supplier.validFrom && supplier.validFrom > date) return 'Not yet valid';
  if (supplier.validTo && supplier.validTo < date) return 'Expired';
  if (supplier.stockMt > 0 && supplier.stockMt < quantity) return 'Short stock';
  if (!supplier.validTo) return 'Check validity';
  if (!(supplier.stockMt > 0)) return 'Confirm stock';
  return '';
}

// The quoted price is a nondecreasing staircase because the selling price rounds up.
// Search integer paisa using exactly the same rounding and charges as the saved quote.
function purchaseLimit(calculator: QuotationCalculatorService, input: QuotationInput, data: Lookups): number | null {
  const target = input.buyerTargetUsdPerMt;
  if (!(target > 0) || !Number.isFinite(target)) return null;
  const fits = (paisa: number) => {
    const result = calculator.calculate(input, {
      ...data, supplier: { ...data.supplier, ricePricePkrPerMt: paisa / 100 },
    });
    return result.quotedPriceUsdPerMt <= target;
  };
  if (!fits(0)) return null;
  let low = 0;
  let high = 1;
  while (fits(high)) {
    high *= 2;
    if (!Number.isSafeInteger(high)) return null;
  }
  while (high - low > 1) {
    const mid = low + Math.floor((high - low) / 2);
    if (fits(mid)) low = mid;
    else high = mid;
  }
  return low / 100;
}

export function compareSuppliers(calculator: QuotationCalculatorService, input: QuotationInput,
  data: Lookups, suppliers: SupplierPrice[]) {
  const { agent } = data;
  const selected = calculator.calculate(input, data);
  const quantity = selected.loading.totalNetMt;
  const rate = agent.method === 'invoice-percent' ? agent.rate / 100 : 0;
  const target = input.buyerTargetUsdPerMt;
  const invalid = selected.quotationFxRate <= 0 || quantity <= 0 || !Number.isInteger(input.containers)
    || input.priceRoundingUsdPerMt < 0.01 || input.fxBufferPercent > 25 || rate >= 1
    || (input.profitMethod === 'margin' && selected.selectedProfitPercent / 100 + rate >= 1)
    || selected.warnings.some(w => w.includes('using 0.') || w.includes('must total 100%'));
  const rows = suppliers.filter(s => s.productId === input.productId).map(supplier => {
    const result = calculator.calculate({ ...input, supplierPriceId: supplier.id }, { ...data, supplier });
    const status = rateStatus(supplier, input.quoteDate, quantity);
    const millCost = supplier.ricePricePkrPerMt + supplier.processingPkrPerMt + supplier.otherPkrPerMt;
    const revenue = target > 0 ? target * quantity : result.invoiceTotalUsd;
    const commission = agent.method === 'invoice-percent' ? revenue * rate : result.commissionUsd;
    const profit = revenue - result.costs.selectedTermCostUsd - commission;
    const rank = !status ? 0 : ['Check validity', 'Confirm stock'].includes(status) ? 1 : 2;
    return { supplier, status, rank, millCost, profit, price: result.quotedPriceUsdPerMt,
      saving: selected.costs.selectedTermCostUsd - result.costs.selectedTermCostUsd };
  }).sort((a,b) => a.rank - b.rank || a.millCost - b.millCost || a.supplier.supplierName.localeCompare(b.supplier.supplierName));
  const limit = invalid ? null : purchaseLimit(calculator, input, data);
  const difference = limit == null ? null : Math.round((limit - data.supplier.ricePricePkrPerMt) * 100) / 100;
  return { rows, limit, difference, invalid, target, quantity, selected, supplier: data.supplier };
}
