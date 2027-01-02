import { Component, HostListener, computed, inject, signal } from '@angular/core';
import { CurrencyPipe, DecimalPipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { AppStoreService } from '../../core/services/app-store.service';
import { localDay } from '../../core/services/order-tracking';
import { blankSheet, categories, costError, CostSheet, Expense, products, referenceWarnings, report, Row, sum, summary, usd } from '../../core/services/profitability';
import { createId } from '../../shared/utils/ids';

const groups = ['order','shipment','product','packaging','buyer','supplier','destination','country'] as const;
@Component({
  selector:'app-profit',
  imports:[FormsModule,RouterLink,CurrencyPipe,DecimalPipe],
  templateUrl:'./profit.page.html',styleUrl:'./profit.scss'
})
export class ProfitPage {
  readonly store=inject(AppStoreService);
  readonly id=inject(ActivatedRoute).snapshot.paramMap.get('id');
  readonly quote=computed(()=>this.id ? this.store.findQuotation(this.id) : undefined);
  readonly lines=computed(()=>this.quote()?products(this.quote()!):[]);
  readonly loads=computed(()=>this.quote()?.order?.tracking?.shipments ?? []);
  readonly categories=categories;
  readonly today=localDay();
  readonly groups=groups;
  readonly group=signal<typeof groups[number]>(this.id?'shipment':'order');
  readonly query=signal('');
  readonly filter=signal('all');
  readonly busy=signal(false);
  readonly error=signal('');
  readonly notice=signal('');
  sheet!:CostSheet;
  private original='';
  readonly version=signal(0);
  readonly issue=computed(()=>{
    this.version();
    const q=this.quote();
    return q?.order?costError(q,this.sheet,true):'';
  });
  readonly duplicates=computed(()=>{
    this.version();
    return this.id&&this.sheet?referenceWarnings(this.store.quotations(),this.id,this.sheet.entries):[];
  });
  readonly detail=computed(()=>{
    this.version();
    const q=this.quote();
    return q?.order&&!this.issue()?report(q,this.sheet):null;
  });
  readonly portfolio=computed(()=>this.id?[]:this.store.quotations().flatMap(q=>q.order?report(q).rows:[]));
  readonly rows=computed(()=>{
    if(this.id) return this.detail()?.rows??[];
    const query=this.query().trim().toLowerCase();
    return this.portfolio().filter(r=>(this.filter()==='all'||r.closed===(this.filter()==='closed')) &&
      [r.order,r.buyer,r.supplier,r.destination,r.country,r.product,r.packaging,r.shipment].join(' ').toLowerCase().includes(query));
  });
  readonly total=computed(()=>summary(sum(this.rows())));
  readonly open=computed(()=>this.rows().some(r=>!r.closed));
  readonly grouped=computed(()=>{
    const map=new Map<string,Row[]>();
    for(const r of this.rows()){
      const k=r[this.group()];
      if(!map.has(k)) map.set(k,[]);
      map.get(k)!.push(r);
    }
    return Array.from(map,([name,rows])=>({name,id:rows[0].id,buyer:rows[0].buyer,closed:rows.every(r=>r.closed),
      ...summary(sum(rows))})).sort((a,b)=>b.profit-a.profit);
  });
  constructor(){this.reset();}
  reset(){
    const q=this.quote();
    if(!q?.order)return;
    this.sheet=structuredClone(q.order.costing??blankSheet(q));
    this.original=JSON.stringify(this.sheet);
    this.changed();
  }
  changed(){
    if(this.sheet.salesCurrency==='USD')this.sheet.salesRate ||= this.quote()?.calculation.quotationFxRate || 1;
    for(const e of this.sheet.entries)if(e.currency==='USD')e.rate ||= this.quote()?.calculation.quotationFxRate || 1;
    this.version.update(v=>v+1);this.notice.set('');this.error.set('');
  }
  get dirty(){return !!this.sheet&&JSON.stringify(this.sheet)!==this.original;}
  canLeave(){return !this.busy()&&(!this.dirty||confirm('Discard unsaved cost changes?'));}
  @HostListener('window:beforeunload',['$event'])
  beforeUnload(event:BeforeUnloadEvent){if(this.dirty||this.busy())event.preventDefault();}
  add(){
    this.sheet.entries.unshift({id:createId('expense'),date:localDay(),category:'Rice purchase',amount:0,
      currency:'PKR',rate:this.quote()!.calculation.quotationFxRate,shipment:'',line:'',reference:'',note:''});
    this.changed();
  }
  remove(i:number){
    if(confirm('Remove this expense? Save costs to apply the change.')){
      this.sheet.entries.splice(i,1);
      this.changed();
    }
  }
  converted(e:Expense){return Number.isFinite(usd(e))?usd(e):null;}
  async save(action:'save'|'close'|'reopen'){
    if(!this.id || this.busy() || this.issue())return;
    if(action==='close'){
      if(this.sheet.sales===null || !this.sheet.entries.length) return;
      const missing=this.detail()?.missing??[];
      const t=this.total();
      const review=[
        'Close costing for '+this.quote()!.order!.number+'?',
        'Confirm actual sales of '+this.sheet.salesCurrency+' '+this.sheet.sales.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:6})+'.',
        'Recorded expenses USD '+t.spent.toFixed(2)+' · Final profit USD '+(t.sales-t.spent).toFixed(2),
        missing.length?'No expense recorded for '+missing.join(', ')+'. These will count as zero.':'',
        this.duplicates().length?'Review repeated Manager references\n'+this.duplicates().join('\n'):'',
        'Confirm that the sales amount and all expenses are complete.'
      ];
      if(!confirm(review.filter(Boolean).join('\n\n')))return;
    }
    if(action==='reopen'&&!confirm('Reopen costing? This order will return to projected reports.'))return;
    this.busy.set(true);
    try{
      await this.store.saveCosts(this.id,{...this.sheet,closed:action==='close'},action==='close');
      this.reset();
      this.notice.set(action==='close'?'Costing closed':action==='reopen'?'Costing reopened':'Costs saved');
    }catch(e){this.error.set(e instanceof Error?e.message:'Could not save costs.');}
    finally{this.busy.set(false);}
  }
  exportReport(){
    const rows=[['Group','Status','MT','Estimated sales USD','Estimated costs USD','Estimated profit USD','Sales USD',
      'Recorded costs USD','Cost used USD','Profit USD','Profit variance USD','Margin %','Profit per MT USD','FX impact USD','Sales FX USD','Expense FX USD','Cost variance USD','Profit per container USD'],
      ...this.grouped().map(r=>[r.name,r.closed?'Closed':'Projected',r.mt,r.quoted,r.estimate,r.planned,r.sales,
        r.spent,r.cost,r.profit,r.variance,r.margin,r.perMt,r.fx,r.salesFx,r.costFx,r.costVariance,r.perContainer])];
    const csv=rows.map(row=>row.map(v=>{
      if(typeof v==='number')return String(Number(v.toFixed(6)));
      const text=String(v??'').replaceAll('"','""');
      return '"'+(/^\s*[=+@-]/.test(text)?"'":'')+text+'"';
    }).join(',')).join('\r\n');
    const url=URL.createObjectURL(new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8'}));
    const a=document.createElement('a');
    a.href=url;a.download='profitability-'+this.group()+'-'+localDay()+'.csv';a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
}
