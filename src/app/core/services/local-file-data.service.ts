import { validateBundle } from './bundle-validation';
import { Injectable, signal } from '@angular/core';
import { BackupBundle } from '../models/domain.models';

type Handle = {
  name:string;
  getFile():Promise<File>;
  createWritable(options:{mode:'exclusive'}):Promise<{
    write(data:string):Promise<void>;
    close():Promise<void>;
    abort():Promise<void>;
  }>;
  queryPermission(options:{mode:'readwrite'}):Promise<PermissionState>;
  requestPermission(options:{mode:'readwrite'}):Promise<PermissionState>;
};
type PickerOptions={types:{description:string;accept:Record<string,string[]>}[]};
type Pickers={
  showOpenFilePicker(options:PickerOptions & {mode:'readwrite';multiple:false}):Promise<Handle[]>;
  showSaveFilePicker(options:PickerOptions & {suggestedName:string}):Promise<Handle>;
};
const json={types:[{description:'Avena data file',accept:{'application/json':['.json']}}]};
const stale='The file changed elsewhere. Your changes were not saved. Reopen the file before editing again.';

@Injectable({providedIn:'root'})
export class LocalFileDataService {
  private readonly picker=window as unknown as Pickers;
  readonly fileApiSupported=signal(window.isSecureContext && typeof this.picker.showOpenFilePicker==='function'
    && typeof this.picker.showSaveFilePicker==='function');
  readonly connected=signal(false);
  readonly fileName=signal('');
  readonly diskStatus=signal('');
  readonly diskWarning=signal(false);
  readonly busy=signal(false);
  private handle?:Handle;
  private baseline='';

  private async permission(handle:Handle){
    const options={mode:'readwrite'} as const;
    if(await handle.queryPermission(options)!=='granted' && await handle.requestPermission(options)!=='granted')
      throw new Error('Allow editing of the selected file to continue.');
  }

  async openDataFile(prepare:(bundle:BackupBundle)=>BackupBundle):Promise<BackupBundle>{
    const [handle]=await this.picker.showOpenFilePicker({...json,mode:'readwrite',multiple:false});
    await this.permission(handle);
    const file=await handle.getFile();
    const text=await file.text();
    const bundle=prepare(this.parseBundle(text));
    this.attach(handle,text,'Linked · '+new Date(file.lastModified).toLocaleString());
    return bundle;
  }

  async createDataFile(bundle:BackupBundle){
    const handle=await this.picker.showSaveFilePicker({...json,suggestedName:'avena-data.json'});
    await this.permission(handle);
    if((await handle.getFile()).size) throw new Error('This file already has data. Open it instead or choose a new filename.');
    this.handle=handle;
    this.baseline='';
    try{await this.writeCurrent(bundle);}
    catch(error){this.handle=undefined;throw error;}
    this.fileName.set(handle.name);
    this.connected.set(true);
  }

  private attach(handle:Handle,text:string,status:string){
    this.handle=handle;
    this.baseline=text;
    this.fileName.set(handle.name);
    this.diskWarning.set(false);
    this.diskStatus.set(status);
    this.connected.set(true);
  }

  async writeCurrent(bundle:BackupBundle){
    const handle=this.handle;
    if(!handle)throw new Error('Open your data file first.');
    if(this.busy())throw new Error('A save is in progress. Wait for it to finish and retry.');
    this.busy.set(true);
    this.diskWarning.set(false);
    this.diskStatus.set('Saving to file…');
    try{
      await this.permission(handle);
      const contents=JSON.stringify({...bundle,exportedAt:new Date().toISOString()},null,2);
      validateBundle(JSON.parse(contents));
      const check=async()=>{
        if(await (await handle.getFile()).text()!==this.baseline)throw new Error(stale);
      };
      const commit=async()=>{
        await check();
        const stream=await handle.createWritable({mode:'exclusive'});
        try{
          await stream.write(contents);
          // The writable stages the replacement until close. Reject a stale editor before publishing.
          await check();
          await stream.close();
        }catch(error){await stream.abort().catch(()=>{});throw error;}
        const written=await (await handle.getFile()).text();
        if(written!==contents)throw new Error('Could not verify the saved file. Reopen it to check the latest data.');
        this.baseline=written;
        this.diskStatus.set('Saved · '+new Date().toLocaleTimeString());
      };
      if(navigator.locks)await navigator.locks.request('avena-file-write',commit);
      else await commit();
    }catch(error){
      const message=error instanceof Error && error.message===stale ? stale :
        'File save not confirmed. '+(error instanceof Error?error.message:'Check file access and try again.');
      this.diskWarning.set(true);
      this.diskStatus.set(message);
      throw new Error(message);
    }finally{this.busy.set(false);}
  }

  isUserCancellation(error:unknown){return error instanceof DOMException && error.name==='AbortError';}

  private parseBundle(text: string): BackupBundle {
    const normalized = text.replace(/^\uFEFF/, '').trim();
    if (!normalized) {
      throw new Error(
        'This file is empty. Select your existing Avena JSON file.',
      );
    }

    let value: unknown;
    try {
      value = JSON.parse(normalized);
    } catch {
      const preview = normalized.slice(0, 40).replace(/\s+/g, ' ');
      throw new Error(
        `Not valid JSON (“${preview}${normalized.length > 40 ? '…' : ''}”). Choose avena-data.json — the file that starts with { "version": 1 }.`,
      );
    }

    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error('This file is not a supported Avena data file (expected a JSON object).');
    }

    const version = (value as { version?: unknown }).version;
    if (version !== 1) {
      throw new Error(
        `This file is not a supported Avena data file (version ${String(version ?? 'missing')}). Expected version 1.`,
      );
    }

    return value as BackupBundle;
  }

}
