import type { WebGpuRuntimeConfig } from "examslice";
import {
  type ComputedRef,
  computed,
  getCurrentInstance,
  getCurrentScope,
  type MaybeRefOrGetter,
  onMounted,
  onScopeDispose,
  shallowRef,
  toValue,
  watch,
} from "vue";
import type { RuntimeFactory } from "./internal.js";
import { binding, createSlicer, type SlicerActions, type SlicerSnapshot } from "./slicer.js";

export interface UseExamSlicerOptions {
  config?: MaybeRefOrGetter<WebGpuRuntimeConfig | undefined>;
  autoInit?: MaybeRefOrGetter<boolean | undefined>;
  runtimeFactory?: RuntimeFactory;
}
export type UseExamSlicerReturn = SlicerActions & {
  [K in keyof SlicerSnapshot]: ComputedRef<SlicerSnapshot[K]>;
};

export function useExamSlicer(options: UseExamSlicerOptions = {}): UseExamSlicerReturn {
  const read = () => binding(toValue(options.config), options.runtimeFactory);
  const readAutoInit = () => Boolean(toValue(options.autoInit));
  const store = createSlicer(read(), read);
  const snapshot = shallowRef<SlicerSnapshot>(store.getSnapshot());
  store.subscribe(() => {
    snapshot.value = store.getSnapshot();
  });
  const field = <K extends keyof SlicerSnapshot>(key: K) => computed(() => snapshot.value[key]);

  let mounted = false;
  const start = () => {
    mounted = true;
    if (readAutoInit() && store.getSnapshot().status === "idle") {
      void store.actions.init().catch(() => {});
    }
  };
  if (getCurrentScope()) {
    watch(
      () => [read(), readAutoInit()] as const,
      ([next, autoInit]) => {
        const changed = store.bind(next);
        if (mounted && autoInit && (changed || store.getSnapshot().status === "idle")) {
          void store.actions.init().catch(() => {});
        }
      },
    );
    onScopeDispose(store.close);
  }
  if (getCurrentInstance()) onMounted(start);
  else if (typeof window !== "undefined") start();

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
