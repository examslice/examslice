import type { WebGpuRuntimeConfig } from "examslice";
import type { RuntimeFactory } from "./internal.js";
import { binding, createSlicer, type SlicerSnapshot } from "./slicer.js";

export interface ExamSliceControllerOptions {
  config?: WebGpuRuntimeConfig;
  runtimeFactory?: RuntimeFactory;
}
export type ExamSliceControllerSnapshot = SlicerSnapshot;

/** A restartable controller. Call updateConfig to replace its configuration. */
export class ExamSliceController extends EventTarget {
  private readonly store;
  private options: ExamSliceControllerOptions;
  constructor(options: ExamSliceControllerOptions = {}) {
    super();
    this.options = options;
    const read = () => binding(this.options.config, this.options.runtimeFactory);
    this.store = createSlicer(read(), read);
    this.store.subscribe(() => this.dispatchEvent(new Event("change")));
  }

  updateConfig(config: WebGpuRuntimeConfig, factory = this.options.runtimeFactory) {
    this.options = { config, runtimeFactory: factory };
    this.store.bind(binding(config, factory));
  }
  getSnapshot(): ExamSliceControllerSnapshot {
    return { ...this.store.getSnapshot() };
  }
  subscribe(listener: (snapshot: ExamSliceControllerSnapshot) => void) {
    return this.store.subscribe(() => listener(this.getSnapshot()));
  }
  get status() {
    return this.store.getSnapshot().status;
  }
  get backend() {
    return this.store.getSnapshot().backend;
  }
  get capability() {
    return this.store.getSnapshot().capability;
  }
  get progress() {
    return this.store.getSnapshot().progress;
  }
  get error() {
    return this.store.getSnapshot().error;
  }
  get nodes() {
    return this.store.getSnapshot().nodes;
  }
  get result() {
    return this.store.getSnapshot().result;
  }
  get isLoading() {
    return this.store.getSnapshot().isLoading;
  }
  get pageWidth() {
    return this.store.getSnapshot().pageWidth;
  }
  get pageHeight() {
    return this.store.getSnapshot().pageHeight;
  }
  get init() {
    return this.store.actions.init;
  }
  get slice() {
    return this.store.actions.slice;
  }
  get sliceBlocks() {
    return this.store.actions.sliceBlocks;
  }
  get reset() {
    return this.store.actions.reset;
  }
  get cancel() {
    return this.store.actions.cancel;
  }
  get dispose() {
    return this.store.actions.dispose;
  }
  get addManualNode() {
    return this.store.actions.addManualNode;
  }
  get updateNodeBox() {
    return this.store.actions.updateNodeBox;
  }
  get setNodes() {
    return this.store.actions.setNodes;
  }
  get mergeNodes() {
    return this.store.actions.mergeNodes;
  }
  get deleteNode() {
    return this.store.actions.deleteNode;
  }
  get deleteNodes() {
    return this.store.actions.deleteNodes;
  }
}
