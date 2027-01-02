import {parts} from '../../core/services/export-documents';
import {Component,HostListener,inject,signal} from '@angular/core';
import {DatePipe,DecimalPipe} from '@angular/common';
import {FormsModule} from '@angular/forms';
import {ActivatedRoute,RouterLink} from '@angular/router';
import {AppStoreService} from '../../core/services/app-store.service';
import {attachmentLimit,blankPO,BuyerPO,checks,lcChecklist,poError,poStatus,releaseError,requirements,validAttachment,verificationError} from '../../core/services/buyer-po';
import {localDay} from '../../core/services/order-tracking';
import {lineRecords} from '../../core/services/mixed-quote';
import {documentNumber} from '../../shared/utils/document-identifiers';

@Component({
  imports:[FormsModule,RouterLink,DatePipe,DecimalPipe],
  templateUrl:'./buyer-po.page.html',styleUrls:['./orders.scss','./buyer-po.scss']
})
export class BuyerPOPage {
  readonly store=inject(AppStoreService);
  readonly id=inject(ActivatedRoute).snapshot.paramMap.get('id')!;
  get q(){return this.store.findQuotation(this.id);}
  readonly checks=checks;
  readonly lcChecks=lcChecklist;
  readonly lines=lineRecords;
  readonly parts=parts;
  readonly number=documentNumber;
  readonly requirements=requirements;
  readonly status=poStatus;
  get today(){return localDay();}
  readonly busy=signal(false);
  readonly error=signal('');
  readonly notice=signal('');
  p!:BuyerPO;
  reference='';
  initial='';
  savedAttachment?:BuyerPO['attachment'];
  constructor(){this.reset();}
  reset(){
    const o=this.q?.order;
    this.reference=o?.buyerReference??'';
    this.p=structuredClone(o?.po??blankPO());
    this.savedAttachment=this.p.attachment;
    this.initial=this.snapshot();
    this.changed();
  }
  snapshot(){return JSON.stringify([this.reference,{...this.p,attachment:undefined}]);}
  get dirty(){return this.savedAttachment!==this.p.attachment || this.snapshot()!==this.initial;}
  canLeave(){return !this.busy()&&(!this.dirty||confirm('Discard unsaved buyer PO changes?'));}
  @HostListener('window:beforeunload',['$event'])
  warn(event:BeforeUnloadEvent){if(this.dirty||this.busy())event.preventDefault();}
  changed(){this.error.set('');this.notice.set('');}
  resetChecks(){
    this.p.checked.fill(false);
    this.changed();
  }
  get cancelled(){return this.q?.order?.tracking?.stage==='Cancelled';}
  get locked(){return this.busy()||this.cancelled||!!this.p.released;}
  get issue(){
    const q=this.q!;
    if(!q?.order || this.p.released)return '';
    if(this.cancelled)return 'This order has been cancelled.';
    if(this.p.confirmed && q.order.tracking?.stage==='On hold')return 'Clear the order hold before release.';
    const draft={...q,order:{...q.order,buyerReference:this.reference,po:this.p}};
    return this.p.confirmed?releaseError(draft):verificationError(draft);
  }
  async attach(input:HTMLInputElement){
    const file=input.files?.[0];input.value='';
    if(!file||this.locked||this.p.confirmed)return;
    this.changed();this.busy.set(true);
    try{
      if(file.size>attachmentLimit)throw new Error('The PO attachment exceeds 5 MB.');
      const data=await new Promise<string>((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(String(reader.result));
        reader.onerror=()=>reject(new Error('Could not read the selected file.'));
        reader.readAsDataURL(file);
      });
      const attachment={name:file.name,data};
      if(!validAttachment(attachment))throw new Error('Choose a valid PDF, PNG or JPEG.');
      this.p.attachment=attachment;
      this.resetChecks();
    }catch(e){this.error.set(e instanceof Error?e.message:'Attachment failed.');}
    finally{this.busy.set(false);}
  }
  download(){
    const file=this.p.attachment;
    if(!file)return;
    const link=document.createElement('a');
    link.href=file.data;link.download=file.name;link.click();
  }
  async save(action:'save'|'issue'|'release'){
    const q=this.q;
    if(!q?.order||this.locked)return;
    this.changed();
    const problem=poError({...q,order:{...q.order,po:this.p,buyerReference:this.reference}});
    if(problem){this.error.set(problem);return;}
    if(action!=='save'&&this.issue){this.error.set(this.issue);return;}
    if(action==='issue'&&!confirm('Issue the sales order confirmation? This locks the buyer PO number, date, attachment and review.'))return;
    if(action==='release'&&!confirm('Approve production for '+q.order.number+' and lock payment checks?'))return;
    this.busy.set(true);
    try{
      await this.store.saveBuyerPO(this.id,this.reference,this.p,action);
      this.reset();
      this.notice.set(action==='save'?'Buyer PO saved':action==='issue'?'Confirmation issued':'Production released');
    }catch(e){this.error.set(e instanceof Error?e.message:'Could not save buyer PO.');}
    finally{this.busy.set(false);}
  }
  print(){
    if(!this.p.confirmed||this.cancelled)return;
    const previous=document.title;
    try{document.title='Confirmation-'+this.q!.order!.number;window.print();}
    finally{document.title=previous;}
  }
}
