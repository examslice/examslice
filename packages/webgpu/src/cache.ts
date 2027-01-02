export interface ModelCache {
  get(key: string): Promise<Uint8Array | null>;
  set(key: string, data: Uint8Array): Promise<void>;
  delete(key: string): Promise<void>;
}

/**
 * In-memory cache used for tests and environments where OPFS is unavailable.
 */
export class MemoryModelCache implements ModelCache {
  private readonly store = new Map<string, Uint8Array>();

  private usedBytes = 0;

  constructor(private readonly maxBytes = Infinity) {
    if (maxBytes !== Infinity && (!Number.isSafeInteger(maxBytes) || maxBytes <= 0)) {
      throw new RangeError("Invalid model cache size");
    }
  }

  async get(key: string): Promise<Uint8Array | null> {
    const stored = this.store.get(key);
    // Hand out a copy so a caller mutating the returned bytes (or the array
    // it originally passed to set) cannot corrupt the cached artifact.
    return stored ? new Uint8Array(stored) : null;
  }

  async set(key: string, data: Uint8Array): Promise<void> {
    this.remove(key);
    if (data.byteLength > this.maxBytes || data.byteLength === 0) return;
    while (this.usedBytes + data.byteLength > this.maxBytes) {
      this.remove(this.store.keys().next().value!);
    }
    this.store.set(key, new Uint8Array(data));
    this.usedBytes += data.byteLength;
  }

  async delete(key: string): Promise<void> {
    this.remove(key);
  }

  private remove(key: string) {
    this.usedBytes -= this.store.get(key)?.byteLength ?? 0;
    this.store.delete(key);
  }
}

/**
 * Browser IndexedDB cache used as a persistent middle tier when OPFS is
 * unavailable or denied (e.g. sandboxed iframes or restricted storage contexts).
 */
export class IndexedDbModelCache implements ModelCache {
  private readonly dbName: string;
  private readonly storeName: string;
  private unavailable = false;
  private dbPromise: Promise<IDBDatabase | null> | null = null;

  constructor(dbName = "examslice-models", storeName = "artifacts") {
    this.dbName = dbName;
    this.storeName = storeName;
  }

  private disableStorage(): void {
    this.unavailable = true;
    this.dbPromise = null;
  }

  private async openDb(): Promise<IDBDatabase | null> {
    if (this.unavailable || typeof indexedDB === "undefined" || !indexedDB?.open) {
      return null;
    }
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise<IDBDatabase | null>((resolve) => {
      try {
        const request = indexedDB.open(this.dbName, 1);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(this.storeName)) {
            db.createObjectStore(this.storeName);
          }
        };
        request.onsuccess = () => {
          const db = request.result;
          db.onversionchange = () => {
            db.close();
            this.dbPromise = null;
          };
          resolve(db);
        };
        request.onerror = () => {
          this.disableStorage();
          resolve(null);
        };
        request.onblocked = () => {
          this.dbPromise = null;
          resolve(null);
        };
      } catch {
        this.disableStorage();
        resolve(null);
      }
    });
    return this.dbPromise;
  }

  async get(key: string): Promise<Uint8Array | null> {
    const db = await this.openDb();
    if (!db) return null;
    try {
      return await new Promise<Uint8Array | null>((resolve, reject) => {
        const tx = db.transaction(this.storeName, "readonly");
        const req = tx.objectStore(this.storeName).get(key);
        req.onsuccess = () => {
          const value = req.result;
          if (value instanceof Uint8Array) {
            resolve(new Uint8Array(value));
          } else if (value instanceof ArrayBuffer) {
            resolve(new Uint8Array(value.slice(0)));
          } else if (ArrayBuffer.isView(value)) {
            resolve(new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength)));
          } else {
            resolve(null);
          }
        };
        req.onerror = () => reject(req.error ?? new Error("IndexedDB read failed"));
        tx.onabort = () => reject(tx.error ?? new Error("IndexedDB read aborted"));
      });
    } catch (error) {
      if (error instanceof Error && ["SecurityError", "NotAllowedError", "InvalidStateError"].includes(error.name)) {
        this.disableStorage();
      }
      return null;
    }
  }

  async set(key: string, data: Uint8Array): Promise<void> {
    if (data.byteLength === 0) return;
    const db = await this.openDb();
    if (!db) throw new Error("IndexedDB unavailable");
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(this.storeName, "readwrite");
        tx.objectStore(this.storeName).put(copy, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("IndexedDB write failed"));
        tx.onabort = () => reject(tx.error ?? new Error("IndexedDB write aborted"));
      });
    } catch (error) {
      if (error instanceof Error && ["SecurityError", "NotAllowedError", "InvalidStateError"].includes(error.name)) {
        this.disableStorage();
      }
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    const db = await this.openDb();
    if (!db) return;
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(this.storeName, "readwrite");
        tx.objectStore(this.storeName).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("IndexedDB delete failed"));
        tx.onabort = () => reject(tx.error ?? new Error("IndexedDB delete aborted"));
      });
    } catch (error) {
      if (error instanceof Error && ["SecurityError", "NotAllowedError", "InvalidStateError"].includes(error.name)) {
        this.disableStorage();
      }
    }
  }
}

/**
 * Browser 3-tier persistent ONNX weight cache:
 * Origin Private File System (OPFS) -> IndexedDB -> In-Memory fallback.
 */
export class OpfsModelCache implements ModelCache {
  private readonly dirName: string;
  private unavailable = false;
  private readonly idb: IndexedDbModelCache;
  private readonly memory = new MemoryModelCache(256 * 1024 * 1024);

  private disableStorage(): void {
    if (!this.unavailable) {
      console.warn("ExamSlice OPFS unavailable, falling back to IndexedDB/in-memory cache");
    }
    this.unavailable = true;
  }

  constructor(dirName = "examslice-models") {
    this.dirName = dirName;
    this.idb = new IndexedDbModelCache(dirName);
  }

  private async getDir(): Promise<FileSystemDirectoryHandle | null> {
    if (this.unavailable || typeof navigator === "undefined") return null;
    try {
      if (!navigator.storage?.getDirectory) return null;
      const root = await navigator.storage.getDirectory();
      return await root.getDirectoryHandle(this.dirName, { create: true });
    } catch {
      this.disableStorage();
      return null;
    }
  }

  private async getFallback(key: string): Promise<Uint8Array | null> {
    const fromIdb = await this.idb.get(key);
    if (fromIdb) return fromIdb;
    return this.memory.get(key);
  }

  private async setFallback(key: string, data: Uint8Array): Promise<void> {
    try {
      await this.idb.set(key, data);
      await this.memory.delete(key);
    } catch {
      await this.memory.set(key, data);
    }
  }

  async get(key: string): Promise<Uint8Array | null> {
    const dir = await this.getDir();
    if (!dir) return this.getFallback(key);
    try {
      const handle = await dir.getFileHandle(key);
      const file = await handle.getFile();
      return new Uint8Array(await file.arrayBuffer());
    } catch (error) {
      if (error instanceof Error && ["SecurityError", "NotAllowedError"].includes(error.name)) {
        this.disableStorage();
      }
      return this.getFallback(key);
    }
  }

  async set(key: string, data: Uint8Array): Promise<void> {
    const dir = await this.getDir();
    if (!dir) return this.setFallback(key, data);
    let existed = false;
    try {
      await dir.getFileHandle(key);
      existed = true;
    } catch {
      existed = false;
    }
    let createdHandle = false;
    try {
      const handle = await dir.getFileHandle(key, { create: true });
      createdHandle = !existed;
      if (typeof handle.createWritable !== "function") {
        throw new TypeError("OPFS createWritable is not supported");
      }
      const writable = await handle.createWritable();
      const copy = new Uint8Array(data.byteLength);
      copy.set(data);
      try {
        await writable.write(copy);
        await writable.close();
      } catch (error) {
        // Abort so a failed or interrupted write does not commit a truncated
        // file under the final cache key.
        await writable.abort().catch(() => undefined);
        throw error;
      }
    } catch (error) {
      if (createdHandle && typeof dir.removeEntry === "function") {
        await dir.removeEntry(key).catch(() => undefined);
      }
      if (error instanceof Error && ["SecurityError", "NotAllowedError"].includes(error.name)) {
        this.disableStorage();
      } else {
        console.warn("ExamSlice OPFS write failed, falling back to IndexedDB/in-memory cache");
      }
      await this.setFallback(key, data);
    }
  }

  async delete(key: string): Promise<void> {
    const dir = await this.getDir();
    await this.idb.delete(key);
    await this.memory.delete(key);
    if (!dir) return;
    try {
      await dir.removeEntry(key);
    } catch (error) {
      if (error instanceof Error && ["SecurityError", "NotAllowedError"].includes(error.name)) {
        this.disableStorage();
      }
    }
  }
}
