import type { ModelCache } from "./cache.js";
import {
  DEFAULT_MODEL_MANIFEST,
  resolveArtifactUrl,
  type ModelArtifact,
  type ModelManifest,
  type ModelMirror,
} from "./manifest.js";

export interface ModelLoadProgress {
  artifactId: string;
  filename: string;
  loadedBytes: number;
  totalBytes: number;
  fromCache: boolean;
}

export interface ModelLoaderOptions {
  manifest?: ModelManifest;
  mirror?: ModelMirror;
  /**
   * Optional custom base URL (e.g. `"/models"` for local Studio dev or a private CDN).
   * Overrides `manifest.mirrors[mirror]` when provided.
   */
  baseUrl?: string;
  cache: ModelCache;
  verifySha256?: boolean;
  fetchFn?: typeof fetch;
  onProgress?: (progress: ModelLoadProgress) => void;
}

async function computeSha256Hex(bytes: Uint8Array): Promise<string | null> {
  if (typeof globalThis.crypto?.subtle?.digest !== "function") {
    return null;
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", copy);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Fetches ONNX / dictionary artifacts with OPFS/Memory caching, streaming progress,
 * and optional SHA-256 integrity verification.
 */
export class ModelLoader {
  readonly manifest: ModelManifest;
  readonly mirror: ModelMirror;
  readonly baseUrl?: string;
  readonly cache: ModelCache;
  readonly verifySha256: boolean;
  private readonly fetchFn: typeof fetch;
  private readonly onProgress?: (progress: ModelLoadProgress) => void;

  constructor(options: ModelLoaderOptions) {
    this.manifest = options.manifest ?? DEFAULT_MODEL_MANIFEST;
    this.mirror = options.mirror ?? this.manifest.defaultMirror;
    this.baseUrl = options.baseUrl;
    this.cache = options.cache;
    this.verifySha256 = options.verifySha256 ?? true;
    this.fetchFn = options.fetchFn ?? globalThis.fetch.bind(globalThis);
    this.onProgress = options.onProgress;
  }

  /**
   * Returns a human-readable integrity problem for `bytes`, or null when the
   * bytes match the manifest. Only runs when verification was requested, so
   * `verifySha256: false` keeps the unchecked fast path for local dev and
   * custom mirrors whose artifacts intentionally differ from the manifest.
   */
  private async verifyBytes(artifact: ModelArtifact, bytes: Uint8Array): Promise<string | null> {
    if (!this.verifySha256) {
      return null;
    }
    if (artifact.sizeBytes > 0 && bytes.byteLength !== artifact.sizeBytes) {
      return `size mismatch for ${artifact.filename}: expected ${artifact.sizeBytes} bytes, got ${bytes.byteLength}`;
    }
    if (artifact.sha256) {
      const actual = await computeSha256Hex(bytes);
      if (actual === null) {
        return (
          `SHA-256 verification unavailable for ${artifact.filename}: ` +
          "crypto.subtle.digest is not available in this environment " +
          "(set verifySha256: false to opt out)"
        );
      }
      if (actual !== artifact.sha256) {
        return `SHA-256 mismatch for ${artifact.filename}: expected ${artifact.sha256}, got ${actual}`;
      }
    }
    return null;
  }

  getArtifact(id: string): ModelArtifact {
    const found = this.manifest.artifacts.find((a) => a.id === id);
    if (!found) {
      throw new Error(`Unknown ExamSlice model artifact: ${id}`);
    }
    return found;
  }

  resolveUrl(artifact: ModelArtifact): string {
    if (this.baseUrl) {
      return `${this.baseUrl.replace(/\/+$/, "")}/${artifact.filename}`;
    }
    return resolveArtifactUrl(artifact, this.manifest, this.mirror);
  }

  async loadBytes(artifactId: string): Promise<Uint8Array> {
    const artifact = this.getArtifact(artifactId);
    const cacheKey = `${artifact.filename}__${artifact.sha256.slice(0, 12) || "v1"}`;

    const cached = await this.cache.get(cacheKey);
    if (cached && cached.byteLength > 0) {
      // A cache hit must pass the same integrity check as a download. A
      // truncated OPFS write or a stale entry would otherwise be returned
      // forever and the artifact could never recover without the user
      // manually clearing site storage.
      const cacheProblem = await this.verifyBytes(artifact, cached);
      if (cacheProblem === null) {
        this.onProgress?.({
          artifactId: artifact.id,
          filename: artifact.filename,
          loadedBytes: cached.byteLength,
          totalBytes: artifact.sizeBytes || cached.byteLength,
          fromCache: true,
        });
        return cached;
      }
      try {
        await this.cache.delete(cacheKey);
      } catch {
        // Eviction is best effort: the refetch below overwrites the entry.
      }
    }

    const url = this.resolveUrl(artifact);
    const resp = await this.fetchFn(url);
    if (!resp.ok) {
      throw new Error(`Failed to fetch model ${artifact.filename} (${resp.status} ${resp.statusText}) from ${url}`);
    }

    const totalBytes =
      Number(resp.headers.get("content-length") ?? 0) || artifact.sizeBytes || 0;

    let bytes: Uint8Array;
    if (resp.body && typeof resp.body.getReader === "function") {
      const reader = resp.body.getReader();
      const chunks: Uint8Array[] = [];
      let loaded = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          loaded += value.byteLength;
          this.onProgress?.({
            artifactId: artifact.id,
            filename: artifact.filename,
            loadedBytes: loaded,
            totalBytes,
            fromCache: false,
          });
        }
      }
      bytes = new Uint8Array(loaded);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
      }
    } else {
      bytes = new Uint8Array(await resp.arrayBuffer());
      this.onProgress?.({
        artifactId: artifact.id,
        filename: artifact.filename,
        loadedBytes: bytes.byteLength,
        totalBytes: totalBytes || bytes.byteLength,
        fromCache: false,
      });
    }

    const downloadProblem = await this.verifyBytes(artifact, bytes);
    if (downloadProblem !== null) {
      // Never cache bytes that failed verification, or the bad entry would
      // poison every later load.
      throw new Error(downloadProblem);
    }

    await this.cache.set(cacheKey, bytes);
    return bytes;
  }

  async loadText(artifactId: string): Promise<string> {
    const bytes = await this.loadBytes(artifactId);
    return new TextDecoder("utf-8").decode(bytes);
  }
}
