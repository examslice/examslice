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
    return this.store.get(key) ?? null;
  }

  async set(key: string, data: Uint8Array): Promise<void> {
    this.store.set(key, data);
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

  constructor(dirName = "examslice-models") {
    this.dirName = dirName;
  }

  private async getDir(): Promise<FileSystemDirectoryHandle | null> {
    if (typeof navigator === "undefined" || !navigator.storage?.getDirectory) {
      return null;
    }
    const root = await navigator.storage.getDirectory();
    return root.getDirectoryHandle(this.dirName, { create: true });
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
    await writable.write(copy);
    await writable.close();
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
