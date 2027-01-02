import type { WebGpuRuntimeConfig } from "examslice";
import {
  type ComputedRef,
  computed,
  getCurrentInstance,
  getCurrentScope,
  onMounted,
  onScopeDispose,
  shallowRef,
  watch,
} from "vue";
import type { RuntimeFactory } from "./internal.js";
import { binding, createSlicer, type SlicerActions, type SlicerSnapshot } from "./slicer.js";

export interface UseExamSlicerOptions {
  config?: WebGpuRuntimeConfig;
  autoInit?: boolean;
  runtimeFactory?: RuntimeFactory;
}
export type UseExamSlicerReturn = SlicerActions & {
  [K in keyof SlicerSnapshot]: ComputedRef<SlicerSnapshot[K]>;
};

export function useExamSlicer(options: UseExamSlicerOptions = {}): UseExamSlicerReturn {
  const read = () => binding(options.config, options.runtimeFactory);
  const store = createSlicer(read(), read);
  const snapshot = shallowRef<SlicerSnapshot>(store.getSnapshot());
  store.subscribe(() => {
    snapshot.value = store.getSnapshot();
  });
  const field = <K extends keyof SlicerSnapshot>(key: K) => computed(() => snapshot.value[key]);

  let mounted = false;
  const start = () => {
    mounted = true;
    if (options.autoInit) void store.actions.init().catch(() => {});
  };
  if (getCurrentScope()) {
    watch(
      read,
      (next) => {
        if (store.bind(next) && mounted && options.autoInit)
          void store.actions.init().catch(() => {});
      },
      { flush: "sync" },
    );
    onScopeDispose(store.close);
  }
  if (getCurrentInstance()) onMounted(start);
  else if (typeof window !== "undefined" || options.runtimeFactory) start();

  return {
    ...store.actions,
    status: field("status"),
    isLoading: field("isLoading"),
    result: field("result"),
    nodes: field("nodes"),
    backend: field("backend"),
    capability: field("capability"),
    error: field("error"),
    progress: field("progress"),
    pageWidth: field("pageWidth"),
    pageHeight: field("pageHeight"),
  };
}
