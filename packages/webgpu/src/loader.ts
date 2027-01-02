import type { ModelCache } from "./cache.js";
import {
  DEFAULT_MODEL_MANIFEST,
  type ModelArtifact,
  type ModelManifest,
  type ModelMirror,
  resolveArtifactUrl,
} from "./manifest.js";
import { abortable, readBoundedBytes } from "./response.js";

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
  signal?: AbortSignal;
  /** Per-artifact deadline in milliseconds (default 180000). */
  timeoutMs?: number;
  /** Ceiling for unchecked or unknown-size artifacts (default 256 MiB). */
  maxBytes?: number;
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

interface PendingLoad {
  controller: AbortController;
  progress: Set<(event: ModelLoadProgress) => void>;
  bytes: Promise<Uint8Array>;
}

const pendingLoads = new WeakMap<ModelCache, Map<string, PendingLoad>>();

// Only a digest of the source enters cache filenames and in-flight keys.
const AUTH_PARAM =
  /^(?:token|sig|signature|key|apikey|api_key|auth|authorization|access_token|expires|policy|credential|x-(?:amz|goog|oss)-.*)$/i;
function sourceIdentity(url: string): string {
  const source = new URL(url, globalThis.location?.href ?? "https://local.invalid/");
  for (const name of new Set(source.searchParams.keys())) {
    if (AUTH_PARAM.test(name)) source.searchParams.delete(name);
  }
  source.searchParams.sort();
  return source.origin + source.pathname + source.search;
}

async function sourceNamespace(source: string): Promise<string> {
  const bytes = new TextEncoder().encode(source);
  const digest = await computeSha256Hex(bytes);
  if (digest) return digest;
  return opaqueKey(bytes);
}

// Synchronous FNV-1a keeps in-flight registration atomic even without SubtleCrypto.
// Used for cache naming only, never for artifact verification.
function opaqueKey(bytes: Uint8Array): string {
  let hash = 0xcbf29ce484222325n;
  for (const byte of bytes) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
  return hash.toString(16);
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
  private readonly signal?: AbortSignal;
  private readonly timeoutMs: number;
  private readonly maxBytes: number;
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
    this.signal = options.signal;
    this.timeoutMs = options.timeoutMs ?? 180_000;
    this.maxBytes = options.maxBytes ?? 256 * 1024 * 1024;
    if (
      !Number.isSafeInteger(this.maxBytes) ||
      this.maxBytes <= 0 ||
      !Number.isSafeInteger(this.timeoutMs) ||
      this.timeoutMs <= 0 ||
      this.timeoutMs > 2_147_483_647
    ) {
      throw new RangeError("Invalid model download limit");
    }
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
    if (!this.baseUrl) return resolveArtifactUrl(artifact, this.manifest, this.mirror);
    const base = this.baseUrl.split(/[?#]/, 1)[0]!;
    return `${base.replace(/\/+$/, "")}/${artifact.filename}${this.baseUrl.slice(base.length)}`;
  }

  async loadBytes(artifactId: string): Promise<Uint8Array> {
    this.signal?.throwIfAborted();
    const artifact = this.getArtifact(artifactId);
    const url = this.resolveUrl(artifact);
    const urlIdentity = sourceIdentity(url);
    const contentPinned = this.verifySha256 && artifact.sha256.length > 0;
    const source = contentPinned ? null : urlIdentity;
    const inFlightIdentity = opaqueKey(new TextEncoder().encode(urlIdentity));
    const limit = this.verifySha256 && artifact.sizeBytes > 0 ? artifact.sizeBytes : this.maxBytes;
    const key = JSON.stringify([inFlightIdentity, artifact.filename, artifact.sha256, limit]);
    const pending = pendingLoads.get(this.cache) ?? new Map<string, PendingLoad>();
    pendingLoads.set(this.cache, pending);
    let load = pending.get(key);
    const joined = Boolean(load);
    if (!load) {
      const controller = new AbortController();
      const progress = new Set<(event: ModelLoadProgress) => void>();
      const bytes = this.readArtifact(artifact, source, url, limit, controller.signal, (event) => {
        for (const notify of progress) notify(event);
        controller.signal.throwIfAborted();
      }).finally(() => {
        if (pending.get(key)?.controller === controller) pending.delete(key);
      });
      load = { controller, progress, bytes };
      pending.set(key, load);
    }

    // Each subscriber owns its deadline. Abort the underlying fetch only
    // when the last subscriber leaves.
    const caller = new AbortController();
    const abort = () => caller.abort(this.signal?.reason);
    this.signal?.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(
      () => caller.abort(new DOMException("Model download timed out", "TimeoutError")),
      this.timeoutMs,
    );
    const notify = (event: ModelLoadProgress) => {
      try {
        this.onProgress?.(event);
      } catch (err) {
        caller.abort(err);
      }
    };
    load.progress.add(notify);
    try {
      const bytes = await abortable(load.bytes, caller.signal);
      return joined ? new Uint8Array(bytes) : bytes;
    } finally {
      clearTimeout(timer);
      this.signal?.removeEventListener("abort", abort);
      load.progress.delete(notify);
      if (!load.progress.size && pending.get(key) === load) {
        pending.delete(key);
        load.controller.abort(caller.signal.reason);
      }
    }
  }

  private async readArtifact(
    artifact: ModelArtifact,
    source: string | null,
    url: string,
    limit: number,
    signal: AbortSignal,
    progress: (event: ModelLoadProgress) => void,
  ): Promise<Uint8Array> {
    const namespace = source === null ? "" : `unchecked_${await sourceNamespace(source)}__`;
    const cacheKey = `${namespace}${artifact.filename}__${artifact.sha256.slice(0, 12) || "v1"}`;
    signal.throwIfAborted();
    let cached: Uint8Array | null = null;
    try {
      cached = await this.cache.get(cacheKey);
    } catch {
      console.warn("ExamSlice cache read failed, downloading model");
    }
    signal.throwIfAborted();
    if (cached && cached.byteLength > 0 && cached.byteLength <= limit) {
      // A cache hit must pass the same integrity check as a download. A
      // truncated OPFS write or a stale entry would otherwise be returned
      // forever and the artifact could never recover without the user
      // manually clearing site storage.
      const cacheProblem = await this.verifyBytes(artifact, cached);
      signal.throwIfAborted();
      if (cacheProblem === null) {
        progress({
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

    signal.throwIfAborted();
    const resp = await abortable(this.fetchFn(url, { signal }), signal);
    if (!resp.ok) {
      void resp.body?.cancel().catch(() => undefined);
      throw new Error(`Failed to fetch model ${artifact.filename} (${resp.status})`);
    }
    const parsedLen = Number(resp.headers.get("content-length"));
    const headerLen = Number.isFinite(parsedLen) && parsedLen > 0 ? parsedLen : 0;
    const totalBytes = headerLen || artifact.sizeBytes || 0;
    const bytes = await readBoundedBytes(resp, limit, signal, (loadedBytes) => {
      progress({
        artifactId: artifact.id,
        filename: artifact.filename,
        loadedBytes,
        totalBytes,
        fromCache: false,
      });
    });

    const downloadProblem = await this.verifyBytes(artifact, bytes);
    if (downloadProblem !== null) {
      // Never cache bytes that failed verification, or the bad entry would
      // poison every later load.
      throw new Error(downloadProblem);
    }

    signal.throwIfAborted();
    try {
      await this.cache.set(cacheKey, bytes);
    } catch {
      console.warn("ExamSlice cache write failed, using downloaded model without persistence");
    }
    return bytes;
  }

  async loadText(artifactId: string): Promise<string> {
    const bytes = await this.loadBytes(artifactId);
    return new TextDecoder("utf-8").decode(bytes);
  }
}
