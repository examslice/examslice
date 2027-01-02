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

  async get(key: string): Promise<Uint8Array | null> {
    const stored = this.store.get(key);
    // Hand out a copy so a caller mutating the returned bytes (or the array
    // it originally passed to set) cannot corrupt the cached artifact.
    return stored ? new Uint8Array(stored) : null;
  }

  async set(key: string, data: Uint8Array): Promise<void> {
    this.store.set(key, new Uint8Array(data));
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }
}

/**
 * Browser Origin Private File System (OPFS) cache for persistent ONNX weights.
 */
export class OpfsModelCache implements ModelCache {
  private readonly dirName: string;
  private unavailable = false;

  constructor(dirName = "examslice-models") {
    this.dirName = dirName;
  }

  private async getDir(): Promise<FileSystemDirectoryHandle | null> {
    if (this.unavailable || typeof navigator === "undefined" || !navigator.storage?.getDirectory) {
      return null;
    }
    try {
      const root = await navigator.storage.getDirectory();
      return await root.getDirectoryHandle(this.dirName, { create: true });
    } catch {
      if (!this.unavailable) console.warn("ExamSlice OPFS unavailable, continuing without persistence");
      this.unavailable = true;
      return null;
    }
  }

  async get(key: string): Promise<Uint8Array | null> {
    const dir = await this.getDir();
    if (!dir) return null;
    try {
      const handle = await dir.getFileHandle(key);
      const file = await handle.getFile();
      return new Uint8Array(await file.arrayBuffer());
    } catch {
      return null;
    }
  }

  async set(key: string, data: Uint8Array): Promise<void> {
    const dir = await this.getDir();
    if (!dir) return;
    const handle = await dir.getFileHandle(key, { create: true });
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
  }

  async delete(key: string): Promise<void> {
    const dir = await this.getDir();
    if (!dir) return;
    try {
      await dir.removeEntry(key);
    } catch {
      // Ignore missing entry
    }
  }
}
