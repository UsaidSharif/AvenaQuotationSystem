import { Injectable, computed, signal } from '@angular/core';
import { BackupBundle } from '../models/domain.models';

type WritableFileStream = {
  write(data: Blob | string): Promise<void>;
  close(): Promise<void>;
};

type NativeFileHandle = {
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<WritableFileStream>;
  queryPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
};

type FilePickerType = {
  description: string;
  accept: Record<string, string[]>;
};

type FileSystemWindow = Window & {
  showSaveFilePicker(options?: {
    suggestedName?: string;
    excludeAcceptAllOption?: boolean;
    types?: FilePickerType[];
  }): Promise<NativeFileHandle>;
};

type SessionRecord = {
  revision?: number;
  closed?: boolean;
  handle?: NativeFileHandle;
  diskSavedAt?: string;
  fileName: string;
  lastSavedAt: string;
  bundle: BackupBundle;
};

/**
 * Persistence strategy:
 * 1. Always store the working bundle in IndexedDB (reliable in Chrome).
 * 2. Import/export JSON via normal file input / download (no special permission).
 * 3. Optionally mirror to a File System Access handle when Chrome allows it.
 */
@Injectable({ providedIn: 'root' })
export class LocalFileDataService {
  private readonly dbName = 'avena-quotation';
  private readonly storeName = 'session';
  private readonly sessionKey = 'current';
  private readonly active = signal(false);
  readonly fileName = signal('');
  readonly lastSavedAt = signal('');
  readonly connected = computed(() => this.active());
  readonly fileApiSupported = signal(this.detectFileApiSupport());

  private revision = 0;
  get sessionRevision(): number { return this.revision; }
  private current: SessionRecord | null = null;
  private busy = false;
  readonly closedName = signal('');
  readonly diskStatus = signal('No disk file linked');
  readonly diskWarning = signal(false);
  readonly conflict = signal(false);

  async restoreDataFile(): Promise<BackupBundle | null> {
    const session = await this.readSession();
    this.revision = session?.revision ?? 0;
    this.current = session;
    if (!session) return null;
    if (session.closed) {
      this.closedName.set(session.fileName);
      return null;
    }
    return session.bundle;
  }

  closedBundle(): BackupBundle {
    if (!this.current?.closed) throw new Error('No closed session available.');
    return this.current.bundle;
  }

  showSession(): void {
    const session = this.current!;
    this.active.set(!session.closed);
    this.closedName.set(session.closed ? session.fileName : '');
    this.fileName.set(session.fileName);
    this.lastSavedAt.set(session.lastSavedAt);
    this.diskWarning.set(!!session.handle && !session.diskSavedAt);
    this.diskStatus.set(!session.handle ? 'No disk file linked' : session.diskSavedAt
      ? 'Disk saved · ' + new Date(session.diskSavedAt).toLocaleString()
      : 'Disk copy unconfirmed. Retry with Save now or download a backup.');
  }

  async openDataFile(prepare: (bundle: BackupBundle) => BackupBundle): Promise<void> {
    const file = await this.pickJsonFileWithInput();
    const bundle = prepare(this.parseBundle(await file.text()));
    await this.createDataFile(bundle, file.name);
  }

  async createDataFile(bundle: BackupBundle, fileName = 'avena-data.json'): Promise<void> {
    if (this.current && !confirm('Replace the working session? Save a backup first if you need the previous data. Unsaved form edits will be lost.')) {
      throw new DOMException('Cancelled', 'AbortError');
    }
    await this.exclusive(async () => {
      await this.commit({ fileName, bundle, lastSavedAt: new Date().toISOString() });
    });
  }

  async setClosed(closed: boolean): Promise<void> {
    await this.exclusive(async () => {
      if (!this.current) throw new Error('No saved session available.');
      await this.commit({ ...this.current, closed });
    });
  }

  async writeCurrent(bundle: BackupBundle): Promise<void> {
    await this.exclusive(async () => {
      if (!this.current || !this.active()) throw new Error('Open an Avena session first.');
      const exportedAt = new Date().toISOString();
      const next = { ...this.current, bundle: { ...bundle, exportedAt }, lastSavedAt: exportedAt, diskSavedAt: undefined };
      await this.commit(next);
      if (next.handle) await this.mirror(next.handle);
    });
  }

  private async mirror(handle: NativeFileHandle): Promise<void> {
    this.diskStatus.set('Updating disk copy…');
    this.diskWarning.set(false);
    try {
      if (!navigator.locks || !await this.ensureReadWrite(handle)) throw new Error('Disk permission unavailable.');
      await this.writeToHandle(handle, this.current!.bundle);
      await this.commit({ ...this.current!, diskSavedAt: new Date().toISOString() });
    } catch {
      this.diskWarning.set(true);
      this.diskStatus.set('Browser saved. Disk copy unconfirmed. Retry with Save now or download a backup.');
    }
  }

  async downloadBackup(bundle: BackupBundle, suggestedName = 'avena-data.json'): Promise<void> {
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = suggestedName;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  async linkDiskFile(): Promise<void> {
    this.requireFileApi();
    if (!navigator.locks) throw new Error('Disk linking requires browser locking support. Use Download backup.');
    await this.exclusive(async () => {
      if (!this.current || !this.active()) throw new Error('Open an Avena session first.');
      const handle = await this.fileApi().showSaveFilePicker({
        suggestedName: this.fileName(), types: [this.jsonFileType()],
      });
      await this.commit({ ...this.current, handle, fileName: handle.name, diskSavedAt: undefined });
      await this.mirror(handle);
      if (this.diskWarning()) throw new Error(this.diskStatus());
    });
  }

  // Keep the disk write inside the same cross-tab lock as the browser update.
  private async exclusive(action: () => Promise<void>): Promise<void> {
    if (this.busy) throw new Error('Another save is in progress. Please retry.');
    this.busy = true;
    try {
      if (navigator.locks) await navigator.locks.request('avena-session-write', action);
      else await action();
    } finally { this.busy = false; }
  }

  async saveTextFile(contents: string, suggestedName: string, mimeType: string, extension: string): Promise<void> {
    if (this.fileApiSupported()) {
      try {
        const handle = await this.fileApi().showSaveFilePicker({
          suggestedName,
          excludeAcceptAllOption: false,
          types: [{
            description: extension.toUpperCase().replace('.', '') + ' file',
            accept: { [mimeType]: [extension] },
          }],
        });
        const writable = await handle.createWritable();
        await writable.write(new Blob([contents], { type: `${mimeType};charset=utf-8` }));
        await writable.close();
        return;
      } catch (error: unknown) {
        if (this.isUserCancellation(error)) throw error;
        // Fall through to download.
      }
    }

    const blob = new Blob([contents], { type: `${mimeType};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = suggestedName;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  isUserCancellation(error: unknown): boolean {
    return error instanceof DOMException && error.name === 'AbortError';
  }

  private pickJsonFileWithInput(): Promise<File> {
    return new Promise((resolve, reject) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.json,application/json';
      input.style.display = 'none';

      const cleanup = () => {
        input.removeEventListener('change', onChange);
        input.removeEventListener('cancel', onCancel);
        input.remove();
      };

      const onChange = () => {
        const selected = input.files?.[0];
        cleanup();
        if (!selected) {
          reject(new DOMException('The user aborted a request.', 'AbortError'));
          return;
        }
        resolve(selected);
      };

      const onCancel = () => {
        cleanup();
        reject(new DOMException('The user aborted a request.', 'AbortError'));
      };

      input.addEventListener('change', onChange);
      input.addEventListener('cancel', onCancel);
      document.body.appendChild(input);
      input.click();
    });
  }

  private async ensureReadWrite(handle: NativeFileHandle): Promise<boolean> {
    if (!handle.queryPermission || !handle.requestPermission) return true;
    const mode = { mode: 'readwrite' as const };
    if ((await handle.queryPermission(mode)) === 'granted') return true;
    try {
      return (await handle.requestPermission(mode)) === 'granted';
    } catch {
      return false;
    }
  }

  private async writeToHandle(handle: NativeFileHandle, bundle: BackupBundle): Promise<void> {
    const writable = await handle.createWritable();
    const payload: BackupBundle = { ...bundle, exportedAt: new Date().toISOString() };
    await writable.write(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
    await writable.close();
  }

  private parseBundle(text: string): BackupBundle {
    const normalized = text.replace(/^\uFEFF/, '').trim();
    if (!normalized) {
      throw new Error(
        'That file is empty. Use Documents\\avena-data.json (restored copy), or Documents\\Avena Quotation System\\avena-data.json after refresh.',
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

  private openDb(name: string, store: string): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(store)) db.createObjectStore(store);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  private async readSession(): Promise<SessionRecord | null> {
    const db = await this.openDb(this.dbName, this.storeName);
    return new Promise((resolve, reject) => {
      const tx = db.transaction(this.storeName, 'readonly');
      const req = tx.objectStore(this.storeName).get(this.sessionKey);
      req.onsuccess = () => resolve((req.result as SessionRecord | undefined) ?? null);
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
  }

  // Compare and update in one transaction, including on browsers without Web Locks.
  private async commit(record: SessionRecord): Promise<void> {
    const db = await this.openDb(this.dbName, this.storeName);
    const next = { ...record, bundle: structuredClone(record.bundle), revision: this.revision + 1 };
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(this.storeName, 'readwrite');
        const store = tx.objectStore(this.storeName);
        const read = store.get(this.sessionKey);
        read.onsuccess = () => {
          const saved = read.result as SessionRecord | undefined;
          if ((saved?.revision ?? 0) !== this.revision || !!saved !== !!this.current) {
            this.conflict.set(true);
            tx.abort();
            return;
          }
          try { store.put(next, this.sessionKey); }
          catch (error) { tx.abort(); reject(error); }
        };
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(this.conflict()
          ? new Error('Another tab changed this session. Reload before saving.')
          : tx.error ?? new Error('Browser save failed.'));
      });
      this.current = next;
      this.revision = next.revision;
      this.showSession();
    } finally { db.close(); }
  }

  private detectFileApiSupport(): boolean {
    if (typeof window === 'undefined') return false;
    const candidate = window as Partial<FileSystemWindow>;
    return window.isSecureContext && typeof candidate.showSaveFilePicker === 'function';
  }

  private requireFileApi(): void {
    if (!this.fileApiSupported()) {
      throw new Error('Disk file linking requires Chrome or Edge on HTTPS (or localhost).');
    }
  }

  private fileApi(): FileSystemWindow {
    return window as unknown as FileSystemWindow;
  }

  private jsonFileType(): FilePickerType {
    return {
      description: 'Avena JSON data file',
      accept: { 'application/json': ['.json'] },
    };
  }
}
