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
 * Browser Origin Private File System (OPFS) cache for persistent ONNX weights.
 */
export class OpfsModelCache implements ModelCache {
  private readonly dirName: string;
  private unavailable = false;
  private readonly memory = new MemoryModelCache(256 * 1024 * 1024);

  private disableStorage(): void {
    if (!this.unavailable) console.warn("ExamSlice OPFS unavailable, using in-memory cache");
    this.unavailable = true;
  }

  constructor(dirName = "examslice-models") {
    this.dirName = dirName;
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

  async get(key: string): Promise<Uint8Array | null> {
    const dir = await this.getDir();
    if (!dir) return this.memory.get(key);
    try {
      const handle = await dir.getFileHandle(key);
      const file = await handle.getFile();
      return new Uint8Array(await file.arrayBuffer());
    } catch (error) {
      if (error instanceof Error && ["SecurityError", "NotAllowedError"].includes(error.name)) {
        this.disableStorage();
      }
      return this.memory.get(key);
    }
  }

  async set(key: string, data: Uint8Array): Promise<void> {
    const dir = await this.getDir();
    if (!dir) return this.memory.set(key, data);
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
        console.warn("ExamSlice OPFS write failed, using in-memory cache for entry");
      }
      await this.memory.set(key, data);
    }
  }

  async delete(key: string): Promise<void> {
    const dir = await this.getDir();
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
