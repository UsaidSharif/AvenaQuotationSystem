import { afterEach, describe, expect, it, vi } from 'vitest';
import { demoCompany, demoSettings } from '../data/demo-data';
import { BackupBundle } from '../models/domain.models';
import { LocalFileDataService } from './local-file-data.service';

function setup() {
  const bundle: BackupBundle = {
    version: 1, exportedAt: new Date().toISOString(), company: demoCompany, settings: demoSettings,
    products: [], buyers: [], agents: [], packaging: [], logistics: [], supplierPrices: [], quotations: [],
  };
  const disk = { text: JSON.stringify(bundle), permission: 'granted', corrupt: false };
  const handle = {
    name: 'test.json',
    queryPermission: async () => disk.permission,
    requestPermission: async () => disk.permission,
    getFile: async () => {
      const snapshot = disk.text;
      return { text: async () => snapshot, size: snapshot.length, lastModified: Date.now() };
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
});
