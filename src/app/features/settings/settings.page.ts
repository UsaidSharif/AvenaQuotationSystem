import { ChangeDetectionStrategy, ChangeDetectorRef, Component, HostListener, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { AppStoreService } from '../../core/services/app-store.service';

@Component({
  imports: [ReactiveFormsModule],
  templateUrl: './settings.page.html',
  styleUrl: './settings.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SettingsPage implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly changeDetector = inject(ChangeDetectorRef);
  readonly store = inject(AppStoreService);
  readonly accessMode=signal<'setup'|'unlock'|'change'|null>(null);
  readonly checking=signal(false);
  readonly accessError=signal('');
  readonly credentials=this.fb.nonNullable.group({current:'',password:'',repeat:''});

  showAccess(mode:'setup'|'unlock'|'change'|null){
    this.credentials.reset();
    this.accessError.set('');
    this.accessMode.set(mode);
  }

  async authorize(){
    const mode=this.accessMode();
    if(!mode || this.checking())return;
    const {current,password,repeat}=this.credentials.getRawValue();
    if(mode!=='unlock' && password!==repeat){
      this.accessError.set('The new passwords do not match.');
      return;
    }
    this.checking.set(true);
    this.accessError.set('');
    try{
      await this.store.authorizeFinalEditing(current,mode==='unlock'?undefined:password);
      this.showAccess(null);
    }catch(error){
      this.credentials.controls.current.reset();
      this.accessError.set(error instanceof Error?error.message:'Could not enable final edits.');
    }finally{
      this.checking.set(false);
    }
  }
  readonly savedMessage = signal('');
  readonly error = signal('');

  readonly companyForm = this.fb.nonNullable.group({
    logoImage: [''], signatureImage: [''],
    legalName: ['', Validators.required], tradingName: [''], tagline: [''],
    address: [''], processingFacility: [''], cityCountry: ['Pakistan'],
    phone: [''], email: [''], website: [''], ntn: [''], strn: [''],
    secpRegistration: [''], rexId: [''], pswId: [''],
    bankName: [''], bankBranch: [''], accountIban: [''], swiftCode: [''], bankAddress: [''],
    authorizedSignatory: ['Muhammad Usaid Sharif'], authorizedDesignation: ['CEO'],
  });

  readonly defaultsForm = this.fb.nonNullable.group({
    spotExchangeRate: [285, [Validators.required, Validators.min(1)]], fxBufferPercent: [2, [Validators.required, Validators.min(0), Validators.max(25)]],
    minimumProfitPercent: [3, Validators.min(0)], targetProfitPercent: [5, Validators.min(0)], premiumProfitPercent: [8, Validators.min(0)],
    contingencyPercent: [1, Validators.min(0)], bankCostPercent: [0.5, Validators.min(0)], priceRoundingUsdPerMt: [1, Validators.min(0.01)],
    defaultValidityDays: [3, Validators.min(1)], defaultShipmentDays: [10, Validators.min(1)],
    defaultNetMt20Ft: [25, Validators.min(0.1)], defaultNetMt40Ft: [25, Validators.min(0.1)],
    exportQuoteSequenceStart: [1010, Validators.min(1)],
  });

  private companySnapshot = '';
  private defaultsSnapshot = '';
  get dirty() {
    return JSON.stringify(this.companyForm.getRawValue()) !== this.companySnapshot ||
      JSON.stringify(this.defaultsForm.getRawValue()) !== this.defaultsSnapshot;
  }
  canLeave() {
    return !this.checking() && !this.store.fileBusy() && (!this.dirty || confirm('Discard unsaved company or default settings?'));
  }
  @HostListener('window:beforeunload', ['$event'])
  warn(event: BeforeUnloadEvent) { if (this.dirty) event.preventDefault(); }

  ngOnInit(): void {
    this.companyForm.patchValue(this.store.company());
    this.defaultsForm.patchValue(this.store.settings());
    this.companySnapshot = JSON.stringify(this.companyForm.getRawValue());
    this.defaultsSnapshot = JSON.stringify(this.defaultsForm.getRawValue());
  }

  async setImage(input: HTMLInputElement, key: 'logoImage' | 'signatureImage'): Promise<void> {
    const file = input.files?.[0];
    if (!file) return;
    input.value = '';
    this.error.set('');
    try {
      if (!['image/png','image/jpeg'].includes(file.type) || file.size > 280000) throw new Error('Choose a PNG or JPEG up to 280 KB.');
      const image = await createImageBitmap(file);
      image.close();
      const reader = new FileReader();
      reader.onload = () => {
        this.companyForm.controls[key].setValue(String(reader.result));
        this.changeDetector.markForCheck();
      };
      reader.onerror = () => this.error.set('Could not read this image.');
      reader.readAsDataURL(file);
    } catch { this.error.set('Choose a readable PNG or JPEG up to 280 KB.'); }
  }

  async saveCompany(): Promise<void> {
    if (this.companyForm.invalid) {
      this.error.set('Enter the company legal name before saving.');
      return;
    }
    try {
      const values = this.companyForm.getRawValue();
      await this.store.saveCompany({ ...this.store.company(), ...values });
      this.companySnapshot = JSON.stringify(values);
      this.showSaved('Company details saved.');
    } catch (error: unknown) {
      this.error.set(error instanceof Error ? error.message : 'Unable to save company details.');
    }
  }

  async saveDefaults(): Promise<void> {
    if (this.defaultsForm.invalid) {
      this.error.set('Check the exchange rate and default settings before saving.');
      return;
    }
    try {
      const values = this.defaultsForm.getRawValue();
      await this.store.saveSettings({ ...this.store.settings(), ...values });
      this.defaultsSnapshot = JSON.stringify(values);
      this.showSaved('Default calculation settings saved.');
    } catch (error: unknown) {
      this.error.set(error instanceof Error ? error.message : 'Unable to save default settings.');
    }
  }

  private showSaved(text: string): void {
    this.error.set('');
    this.savedMessage.set(text);
    setTimeout(() => this.savedMessage.set(''), 1800);
  }
}
