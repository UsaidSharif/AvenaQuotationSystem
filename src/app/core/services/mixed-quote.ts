import { Allocation, QuotationInput, QuoteLine, QuoteCalculation, QuotationRecord } from '../models/domain.models';
import { QuotationCalculatorService, shipmentPacking } from './quotation-calculator.service';

type Data = Parameters<QuotationCalculatorService['calculate']>[1];
type Item = Omit<QuoteLine,'calculation'>;
export const mt = (n:number) => Number(n.toFixed(6));
export function mixedCost(calculator:QuotationCalculatorService,input:QuotationInput,data:Data,items:Item[],basis:Allocation) {
  const lane=data.logistics;
  const volumes=items.map(x=>shipmentPacking(x.quantity,x.packaging).totalCargoVolumeCbm);
  const sum=(values:number[])=>values.reduce((a,b)=>a+b,0);
  const weight=mt(sum(items.map(x=>x.quantity)));
  const variable=input.containerType==='LCL' ? Math.max((lane.lclFreightUsdPerCbm||0)*sum(volumes),
    (lane.lclFreightUsdPerMt||0)*weight,(lane.minimumLclFreightUsd||0)*input.containers) : 0;
  const freight=(variable || lane.oceanFreightUsd*input.containers)+lane.freightSurchargeUsd*input.containers;
  function price(weights:number[]):QuoteLine[] {
    const total=sum(weights);
    return items.map((x,i)=>{
      const share=weights[i]/total;
      const profit=x.profit;
      const args=profit==null ? input : {...input,minimumProfitPercent:profit,targetProfitPercent:profit,premiumProfitPercent:profit};
      const combined=items.filter(r=>r.product.id===x.product.id).reduce((n,r)=>n+r.quantity,0);
      const product=combined>=x.product.moqMt ? {...x.product,moqMt:0} : x.product;
      return {...x,share:share*100,calculation:calculator.calculate(args,{...data,...x,product},{quantity:x.quantity,share,freight})};
    });
  }
  const weights=items.map(x=>x.quantity);
  let lines=price(basis==='manual'?items.map(x=>x.share):basis==='volume'?volumes:weights);
  // A weight-based quote supplies the reference selling values, avoiding circular pricing.
  if(basis==='value' && lines.every(l=>l.calculation.invoiceTotalUsd>0)) lines=price(lines.map(l=>l.calculation.invoiceTotalUsd));
  const result=structuredClone(lines[0].calculation);
  const total=(fn:(c:QuoteCalculation)=>number)=>sum(lines.map(l=>fn(l.calculation)));
  for(const k of Object.keys(result.costs) as (keyof typeof result.costs)[]) result.costs[k]=total(c=>c.costs[k]);
  for(const k of ['invoiceTotalUsd','commissionUsd','netProfitUsd'] as const) result[k]=total(c=>c[k]);
  result.quotedPriceUsdPerMt=result.invoiceTotalUsd/weight;
  result.actualGrossMarginPercent=result.invoiceTotalUsd?result.netProfitUsd/result.invoiceTotalUsd*100:0;
  result.breakEvenUsdPerMt=total(c=>c.breakEvenUsdPerMt*c.loading.totalNetMt)/weight;
  result.selectedProfitPercent=total(c=>c.selectedProfitPercent*c.loading.totalNetMt)/weight;
  result.buyerTargetDifferenceUsdPerMt=input.buyerTargetUsdPerMt?input.buyerTargetUsdPerMt-result.quotedPriceUsdPerMt:0;
  const load=result.loading;
  for(const k of ['totalBags','totalCartons','totalMasterBags','totalPackagingTareKg','grossCargoPerContainerKg',
    'cargoVolumePerContainerCbm','weightUtilizationPercent','volumeUtilizationPercent'] as const) load[k]=total(c=>c.loading[k]);
  load.totalNetMt=weight;
  load.totalNetKg=weight*1000;
  const used=Math.max(load.weightUtilizationPercent,load.volumeUtilizationPercent);
  load.withinLimits=used<=100;
  load.recommendedMaxNetMt=used ? weight/input.containers*100/used : 0;
  load.recommendedMaxCartons=0;
  result.warnings=lines.flatMap((x,i)=>x.calculation.warnings.map(w=>'Line '+(i+1)+' · '+w));
  if(!load.withinLimits) result.warnings.push('Combined cargo exceeds container weight or volume capacity.');
  return {lines,result};
}

export function lineSummary(q:QuotationRecord) {
  return q.lines?.map(l=>l.product.variety+' '+l.product.process+' · '+l.packaging.retailBagKg+' kg').join(' / ')
    ?? q.snapshots.product.variety+' '+q.snapshots.product.process;
}
export function lineRecords(q:QuotationRecord):QuotationRecord[] {
  return q.lines?.map(l=>({...q,lines:undefined,calculation:l.calculation,snapshots:{...q.snapshots,
    product:l.product,supplier:l.supplier,packaging:l.packaging}})) ?? [q];
}

export function allocationError(lines:QuoteLine[]|undefined,loads:{quantity:number;amounts?:number[]}[]) {
  if(!lines) return '';
  const used=lines.map(()=>0);
  for(const [i,s] of loads.entries()){
    if(!Array.isArray(s.amounts)||s.amounts.length!==lines.length||s.amounts.some(v=>!Number.isFinite(v)||v<0||mt(v)!==v)
      ||mt(s.amounts.reduce((a,b)=>a+b,0))!==s.quantity) return 'Check product quantities for shipment '+(i+1)+'.';
    for(const [j,v] of s.amounts.entries()){
      used[j]=mt(used[j]+v);
      if(used[j]>lines[j].quantity) return 'Line '+(j+1)+' exceeds the ordered quantity of '+lines[j].quantity+' MT.';
    }
  }
  return '';
}

export function mixedShipment(q:QuotationRecord,amounts:number[],containers:number) {
  const lines=q.lines!.flatMap((l,i)=>{
    const quantity=amounts[i];
    if(!quantity) return [];
    const p=shipmentPacking(quantity,l.packaging);
    const loading={...l.calculation.loading,...p,totalNetMt:quantity,cargoVolumePerContainerCbm:p.totalCargoVolumeCbm/containers};
    return [{...l,quantity,calculation:{...l.calculation,loading,invoiceTotalUsd:quantity*l.calculation.quotedPriceUsdPerMt}}];
  });
  const loading={...q.calculation.loading};
  for(const k of ['totalNetMt','totalNetKg','totalBags','totalMasterBags','totalCartons','totalPackagingTareKg','cargoVolumePerContainerCbm'] as const)
    loading[k]=lines.reduce((n,l)=>n+l.calculation.loading[k],0);
  const invoiceTotalUsd=lines.reduce((n,l)=>n+l.calculation.invoiceTotalUsd,0);
  return {lines,calculation:{...q.calculation,loading,invoiceTotalUsd,quotedPriceUsdPerMt:invoiceTotalUsd/loading.totalNetMt}};
}
