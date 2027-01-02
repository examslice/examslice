import type { ImageSliceRunOptions, PageSliceResult, SliceProgressEvent } from "examslice";
import type { WorkerRequest, WorkerResponse } from "examslice/worker";

type ProgressHandler = (event: SliceProgressEvent) => void;
type Reply = Extract<WorkerResponse, { type: "ready" | "result" }>;

interface PendingRequest {
  expected: Reply["type"];
  resolve: (message: Reply) => void;
  reject: (error: Error) => void;
  onProgress?: ProgressHandler;
}

export class StudioWorkerClient {
  private worker: Worker | null = null;
  private reqCounter = 0;
  private pending = new Map<number, PendingRequest>();
  private initialization: { key: string; promise: Promise<string> } | null = null;

  private onMessage = ({ data }: MessageEvent<WorkerResponse>) => {
    if (data.type === "error" && !data.id) {
      this.reset(new Error(data.message));
      return;
    }
    const id = Number(data.id);
    const request = this.pending.get(id);
    if (!request) return;
    if (data.type === "progress") {
      request.onProgress?.(data.event);
      return;
    }
    if (data.type === "error" || data.type === "disposed") {
      this.reset(new Error(data.type === "error" ? data.message : "Worker disposed"));
      return;
    }
    if (data.type !== request.expected) {
      this.reset(new Error(`Expected worker response: ${request.expected}`));
      return;
    }
    this.pending.delete(id);
    request.resolve(data);
  };

  private onError = (event: ErrorEvent) => {
    this.reset(new Error(event.message || "ExamSlice worker crashed"));
  };

  private onMessageError = () => {
    this.reset(new Error("ExamSlice worker message deserialization error"));
  };

  private reset(error: Error): void {
    const worker = this.worker;
    this.worker = null;
    this.initialization = null;
    for (const request of this.pending.values()) request.reject(error);
    this.pending.clear();
    if (worker) {
      worker.removeEventListener("message", this.onMessage);
      worker.removeEventListener("error", this.onError);
      worker.removeEventListener("messageerror", this.onMessageError);
      worker.terminate();
    }
  }

  private request(
    message: WorkerRequest,
    onProgress?: ProgressHandler,
    transfer: Transferable[] = [],
  ): Promise<Reply> {
    return new Promise((resolve, reject) => {
      this.pending.set(Number(message.id), {
        expected: message.type === "init" ? "ready" : "result",
        resolve,
        reject,
        onProgress,
      });
      try {
        if (!this.worker) {
          this.worker = new Worker(new URL("./slicer.worker.ts", import.meta.url), {
            type: "module",
          });
          this.worker.addEventListener("message", this.onMessage);
          this.worker.addEventListener("error", this.onError);
          this.worker.addEventListener("messageerror", this.onMessageError);
        }
        this.worker.postMessage(message, transfer);
      } catch (error) {
        this.reset(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  init(
    config: Extract<WorkerRequest, { type: "init" }>["config"],
    onProgress?: ProgressHandler,
  ): Promise<string> {
    const key = JSON.stringify([
      config.mirror,
      config.modelBaseUrl,
      config.preferredBackend,
      config.verifySha256,
      config.wasmPaths,
      config.wasmNumThreads,
      config.mode,
    ]);
    if (this.initialization?.key === key) return this.initialization.promise;
    if (this.initialization) this.dispose();

    const promise = this.request(
      { id: String(++this.reqCounter), type: "init", config },
      onProgress,
    ).then((reply) => {
      if (reply.type !== "ready") throw new Error("Expected worker readiness");
      return reply.backend;
    });
    // Construction and posting can fail synchronously and reset the worker.
    if (this.worker) this.initialization = { key, promise };
    return promise;
  }

  async sliceImageData(
    imageData: ImageData,
    options: Omit<ImageSliceRunOptions, "onProgress"> = {},
    onProgress?: ProgressHandler,
  ): Promise<PageSliceResult> {
    const buffer = imageData.data.slice().buffer;
    const reply = await this.request(
      {
        id: String(++this.reqCounter),
        type: "sliceImage",
        image: { width: imageData.width, height: imageData.height, buffer },
        options,
      },
      onProgress,
      [buffer],
    );
    if (reply.type !== "result") throw new Error("Expected worker slice result");
    return reply.result;
  }

  cancel(): void {
    const error = new Error("ExamSlice operation cancelled");
    error.name = "AbortError";
    this.reset(error);
  }

  dispose(): void {
    this.reset(new Error("ExamSlice worker disposed"));
  }
}
