import { useEffect, useRef, useState } from "react";

export function useClipboard() {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<number | undefined>(undefined);
  const attempt = useRef(0);

  useEffect(
    () => () => {
      attempt.current++;
      window.clearTimeout(timer.current);
    },
    [],
  );

  async function write(text: string) {
    const id = ++attempt.current;
    window.clearTimeout(timer.current);
    setStatus("idle");
    try {
      await navigator.clipboard.writeText(text);
      if (id !== attempt.current) return;
      setStatus("copied");
    } catch {
      if (id !== attempt.current) return;
      setStatus("failed");
    }
    timer.current = window.setTimeout(() => setStatus("idle"), 1800);
  }

  return { status, write };
}
