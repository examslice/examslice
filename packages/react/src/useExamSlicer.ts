import type { WebGpuRuntimeConfig } from "examslice";
import {
  useEffect,
  useInsertionEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { RuntimeFactory } from "./internal.js";
import { binding, createSlicer, type SlicerActions, type SlicerSnapshot } from "./slicer.js";

export interface UseExamSlicerOptions {
  config?: WebGpuRuntimeConfig;
  autoInit?: boolean;
  /** Keep this reference stable across renders to reuse the same runtime. */
  runtimeFactory?: RuntimeFactory;
}

export interface UseExamSlicerReturn extends SlicerSnapshot, SlicerActions {}

const useCommitEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export function useExamSlicer({
  config,
  autoInit = false,
  runtimeFactory,
}: UseExamSlicerOptions = {}): UseExamSlicerReturn {
  const next = binding(config, runtimeFactory);
  const committed = useRef(next);
  // Child layout effects may call retained actions before our own layout effect.
  const [store] = useState(() => createSlicer(next, () => committed.current));
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  useInsertionEffect(() => {
    committed.current = next;
  }, [next]);
  useCommitEffect(() => {
    store.open();
    return store.close;
  }, [store]);
  useCommitEffect(() => {
    store.bind(committed.current);
  });
  const {
    signature,
    factory,
    config: { cache, signal, fetchFn },
  } = next;
  // biome-ignore lint/correctness/useExhaustiveDependencies: Reinitialize only on changes to the committed runtime binding.
  useEffect(() => {
    if (autoInit && store.getSnapshot().status === "idle") {
      void store.actions.init().catch(() => {});
    }
  }, [autoInit, store, signature, factory, cache, signal, fetchFn]);
  return { ...state, ...store.actions };
}
