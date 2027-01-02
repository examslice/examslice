/** Also handles custom fetch implementations which ignore the request signal. */
export async function abortable<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
  let onAbort: () => void;
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(signal.reason);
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
    signal.throwIfAborted();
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
