export function abortReason(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException("The operation was aborted", "AbortError");
}

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortReason(signal);
}

export function combineAbortSignals(signals: readonly (AbortSignal | undefined)[]): {
  signal: AbortSignal | undefined;
  dispose: () => void;
} {
  const active = signals.filter((signal): signal is AbortSignal => signal !== undefined);
  if (active.length <= 1) return { signal: active[0], dispose: () => {} };
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.any === "function") {
    return { signal: AbortSignal.any(active), dispose: () => {} };
  }
  const controller = new AbortController();
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    for (const signal of active) signal.removeEventListener("abort", onAbort);
  };
  const onAbort = (event: Event) => {
    cleanup();
    controller.abort(abortReason(event.target as AbortSignal));
  };
  const aborted = active.find((signal) => signal.aborted);
  if (aborted) controller.abort(abortReason(aborted));
  else for (const signal of active) signal.addEventListener("abort", onAbort, { once: true });
  return {
    signal: controller.signal,
    dispose: cleanup,
  };
}

/** Enforce one deadline across both headers and body, including custom transports. */
export async function postBoundedJson(
  fetchFn: typeof fetch,
  url: string,
  request: { headers: Record<string, string>; body: string },
  options: { service: string; timeoutMs: number; signal?: AbortSignal; maxResponseBytes?: number },
): Promise<unknown> {
  const { timeoutMs, service } = options;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2_147_483_647) {
    throw new RangeError("Invalid timeoutMs");
  }
  const controller = new AbortController();
  const combined = combineAbortSignals([options.signal, controller.signal]);
  const signal = combined.signal!;
  const timer = setTimeout(
    () => controller.abort(new DOMException(`${service} timed out`, "TimeoutError")),
    timeoutMs,
  );
  try {
    throwIfAborted(signal);
    const response = await abortable(fetchFn(url, { ...request, method: "POST", signal }), signal);
    if (!response.ok) {
      void response.body?.cancel().catch(() => undefined);
      throw new Error(`${service} request failed (${response.status} ${response.statusText})`);
    }
    return await readBoundedJson(response, signal, options.maxResponseBytes);
  } finally {
    clearTimeout(timer);
    combined.dispose();
  }
}

/** Also handles custom fetch implementations which ignore the request signal. */
export async function abortable<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
  let onAbort: () => void;
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(abortReason(signal));
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    return await Promise.race([operation, aborted]);
  } finally {
    signal.removeEventListener("abort", onAbort!);
  }
}

/** Limit decoded bytes, independent of compressed or missing Content-Length. */
export async function readBoundedBytes(
  response: Response,
  limit: number,
  signal: AbortSignal,
  progress?: (loaded: number) => void,
): Promise<Uint8Array> {
  const reader = response.body?.getReader();
  let finished = false;
  let loaded = 0;
  const chunks: Uint8Array[] = [];
  const accept = (chunk: Uint8Array) => {
    loaded += chunk.byteLength;
    if (loaded > limit) throw new RangeError(`Response size mismatch: exceeded ${limit} bytes`);
    if (chunk.byteLength) chunks.push(chunk);
    progress?.(loaded);
  };
  try {
    if (!Number.isSafeInteger(limit) || limit <= 0) throw new RangeError("Invalid byte limit");
    throwIfAborted(signal);
    if (reader) {
      for (;;) {
        const item = await abortable(reader.read(), signal);
        if (item.done) break;
        accept(item.value);
      }
    } else {
      accept(new Uint8Array(await abortable(response.arrayBuffer(), signal)));
    }
    finished = true;
  } finally {
    if (reader) {
      if (!finished) void reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
  }
  if (chunks.length === 1) return chunks[0]!;
  const bytes = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export async function readBoundedJson(
  response: Response,
  signal: AbortSignal,
  maxResponseBytes = 8 * 1024 * 1024,
): Promise<unknown> {
  const bytes = await readBoundedBytes(response, maxResponseBytes, signal);
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error("Invalid JSON response");
  }
}
