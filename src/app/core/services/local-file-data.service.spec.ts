import { afterEach, describe, expect, it, vi } from 'vitest';
import { demoCompany, demoSettings } from '../data/demo-data';
import { BackupBundle } from '../models/domain.models';
import { LocalFileDataService } from './local-file-data.service';

function setup() {
  const bundle: BackupBundle = {
    version: 1, exportedAt: new Date().toISOString(), company: demoCompany, settings: demoSettings,
    products: [], buyers: [], agents: [], packaging: [], logistics: [], supplierPrices: [], quotations: [],
  };
  const disk = { text: JSON.stringify(bundle), permission: 'granted', corrupt: false, reads:0 };
  const handle = {
    name: 'test.json',
    queryPermission: async () => disk.permission,
    requestPermission: async () => disk.permission,
    getFile: async () => {
      const snapshot = disk.text;
      return { text: async () => {disk.reads++;return snapshot;}, size: snapshot.length, lastModified: 123 };
    },
    createWritable: vi.fn(async () => {
      let pending = '';
      return {
        write: async (text: string) => { pending = text; },
        close: async () => { disk.text = disk.corrupt ? '' : pending; },
        abort: async () => {},
      };
    }),
  };
  vi.stubGlobal('showOpenFilePicker', async () => [handle]);
  vi.stubGlobal('showSaveFilePicker', async () => handle);
  const service = new LocalFileDataService();
  return { service, disk, handle, bundle, open: () => service.openDataFile(value => value) };
}

describe('linked data file', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('skips repeated reads while idle but checks equal-size replacements before saving',async()=>{
    const {service,open,disk}=setup();
    const data=await open();
    await service.checkForChanges();
    await service.checkForChanges();
    expect(disk.reads).toBe(1);
    disk.text=disk.text.replace('"version":1','"version":2');
    await expect(service.writeCurrent(data)).rejects.toThrow('changed elsewhere');
  });

  it('links without writing and verifies consecutive updates', async () => {
    const { open, disk, service, handle } = setup();
    const data = await open();
    expect(handle.createWritable).not.toHaveBeenCalled();
    for (const name of ['First', 'Second']) {
      data.company.tradingName = name;
      await service.writeCurrent(data);
      expect(JSON.parse(disk.text).company.tradingName).toBe(name);
      expect(service.diskStatus()).toMatch(/^Saved/);
    }
  });

  it('rejects stale writes before opening the stream', async () => {
    const { open, disk, service, handle } = setup();
    const data = await open();
    disk.text = 'external change';
    await expect(service.writeCurrent(data)).rejects.toThrow('changed elsewhere');
    expect(handle.createWritable).not.toHaveBeenCalled();
    expect(disk.text).toBe('external change');
  });

  it('never reports success after failed verification', async () => {
    const { open, disk, service } = setup();
    const data = await open();
    disk.corrupt = true;
    await expect(service.writeCurrent(data)).rejects.toThrow('verify');
    expect(service.diskWarning()).toBe(true);
    expect(service.busy()).toBe(false);
  });

  it('refuses a read-only file and protects existing data on creation', async () => {
    const { open, disk, service, handle, bundle } = setup();
    await expect(service.createDataFile(bundle)).rejects.toThrow('already has data');
    disk.permission = 'denied';
    await expect(open()).rejects.toThrow('Allow editing');
    expect(service.connected()).toBe(false);
    expect(handle.createWritable).not.toHaveBeenCalled();
  });

  it('detects a change before a write is attempted', async () => {
    const { open, disk, service } = setup();
    await open();
    disk.text += ' ';
    await service.checkForChanges();
    expect(service.externalChange()).toContain('changed elsewhere');
  });

  it('rechecks the file when retrying a temporary lock', async () => {
    const { open, service, handle } = setup();
    const data = await open();
    handle.createWritable.mockRejectedValueOnce(new DOMException('Locked', 'NoModificationAllowedError'));
    await service.writeCurrent(data);
    expect(handle.createWritable).toHaveBeenCalledTimes(2);
  });

  it('stops retrying if a different editor updates the file', async () => {
    const { open, service, handle, disk } = setup();
    const data = await open();
    handle.createWritable.mockImplementationOnce(async () => {
      disk.text = 'new external version';
      throw new DOMException('Locked', 'NoModificationAllowedError');
    });
    await expect(service.writeCurrent(data)).rejects.toThrow('changed elsewhere');
    expect(handle.createWritable).toHaveBeenCalledTimes(1);
    expect(disk.text).toBe('new external version');
  });

  it('allows existing incomplete records to be corrected without adding new ones', async () => {
    const { open, service, disk, bundle } = setup();
    disk.text = JSON.stringify({...bundle,company:{...bundle.company,legalName:' '}});
    const data = await open();
    expect(service.integrityWarning()).toContain('company');
    await service.writeCurrent(data);
    data.company.legalName = 'Avena';
    await service.writeCurrent(data);
    expect(service.integrityWarning()).toBe('');
    data.company.legalName = ' ';
    await expect(service.writeCurrent(data)).rejects.toThrow('company');
    expect(JSON.parse(disk.text).company.legalName).toBe('Avena');
  });

  it('does not retry a write after an uncertain close', async () => {
    const { open, service, handle } = setup();
    const data = await open();
    const stream = await handle.createWritable();
    handle.createWritable.mockClear().mockResolvedValueOnce({...stream, close: async () => {
      throw new DOMException('Disk unavailable', 'NotReadableError');
    }});
    await expect(service.writeCurrent(data)).rejects.toThrow();
    expect(handle.createWritable).toHaveBeenCalledTimes(1);
  });

  it('blocks a blank company before writing', async () => {
    const { open, service, handle } = setup();
    const data = await open();
    data.company.legalName = ' ';
    await expect(service.writeCurrent(data)).rejects.toThrow(/company/i);
    expect(handle.createWritable).not.toHaveBeenCalled();
  });
});
