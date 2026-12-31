import { BackupBundle } from '../models/domain.models';

// Only invoked by the explicit migration link. Never create or update browser records.
export async function readPreviousFile(): Promise<{fileName: string; bundle: BackupBundle} | undefined> {
  const name = 'avena-quotation';
  if (!(await indexedDB.databases()).some(db => db.name === name)) return;
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name);
    request.onupgradeneeded = () => request.transaction?.abort();
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      try {
        if (!db.objectStoreNames.contains('session')) return resolve(undefined);
        const query = db.transaction('session', 'readonly').objectStore('session').get('current');
        query.onsuccess = () => resolve(query.result);
        query.onerror = () => reject(query.error);
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
}
