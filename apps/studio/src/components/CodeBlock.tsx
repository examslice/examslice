import { useState, type ReactNode } from "react";
import { Highlight, type Language, type PrismTheme } from "prism-react-renderer";
import { Check, Copy as CopyIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useStudio } from "../context/StudioContext.js";

const EXAMSLICE_PRISM_THEME: PrismTheme = {
  plain: {
    color: "#e2e8f0",
    backgroundColor: "#0b1120",
  },
  styles: [
    {
      types: ["comment", "prolog", "doctype", "cdata"],
      style: { color: "#64748b", fontStyle: "italic" },
    },
    {
      types: ["punctuation", "operator"],
      style: { color: "#94a3b8" },
    },
    {
      types: ["property", "tag", "constant", "symbol", "deleted"],
      style: { color: "#7dd3fc" },
    },
    {
      types: ["boolean", "number"],
      style: { color: "#fbbf24" },
    },
    {
      types: ["selector", "attr-name", "string", "char", "builtin", "inserted"],
      style: { color: "#6ee7b7" },
    },
    {
      types: ["atrule", "attr-value", "keyword"],
      style: { color: "#a5b4fc" },
    },
    {
      types: ["function", "class-name"],
      style: { color: "#60a5fa" },
    },
    {
      types: ["regex", "important", "variable"],
      style: { color: "#f472b6" },
    },
  ],
};

interface CodeBlockProps {
  code: string;
  language?: Language;
  filename?: string;
  showLineNumbers?: boolean;
  headerRight?: ReactNode;
  className?: string;
  preClassName?: string;
  framed?: boolean;
}

const LANG_BADGE: Record<string, string> = {
  ts: "TS",
  tsx: "TSX",
  typescript: "TS",
  javascript: "JS",
  js: "JS",
  json: "JSON",
  bash: "SH",
  shell: "SH",
};

export function CodeBlock({
  code,
  language = "typescript",
  filename,
  showLineNumbers = true,
  headerRight,
  className,
  preClassName,
  framed = true,
}: CodeBlockProps) {
  const { copy } = useStudio();
  const [copied, setCopied] = useState(false);

  const trimmed = code.trimEnd();
  const langLabel = LANG_BADGE[language] ?? language.toUpperCase();

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(trimmed);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div
      className={cn(
        "overflow-hidden bg-[#0b1120] text-slate-100",
        framed && "rounded-xl border border-slate-800/90 shadow-sm",
        className,
      )}
    >
      {/* Clean IDE-style Header */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-800/90 bg-slate-900/90 px-3.5 py-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex items-center gap-1.5" aria-hidden="true">
            <span className="size-2.5 rounded-full bg-slate-700" />
            <span className="size-2.5 rounded-full bg-slate-700" />
            <span className="size-2.5 rounded-full bg-slate-700" />
          </div>
          {filename ? (
            <span className="truncate font-mono text-[11.5px] text-slate-300">{filename}</span>
          ) : null}
          <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-400">
            {langLabel}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {headerRight}
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => void handleCopy()}
            className="h-6 px-2 text-[11px] text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            {copied ? (
              <>
                <Check className="size-3 text-emerald-400" />
                {copy.copied}
              </>
            ) : (
              <>
                <CopyIcon className="size-3" />
                {copy.copyCode}
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Syntax Highlighted Code Body */}
      <Highlight theme={EXAMSLICE_PRISM_THEME} code={trimmed} language={language}>
        {({ style, tokens, getLineProps, getTokenProps }) => (
          <pre
            style={style}
            className={cn(
              "overflow-x-auto p-4 font-mono text-[12px] leading-[1.65]",
              preClassName,
            )}
          >
            {tokens.map((line, i) => {
              const lineProps = getLineProps({ line });
              return (
                <div
                  key={i}
                  {...lineProps}
                  className={cn(
                    "table-row transition-colors hover:bg-white/[0.03]",
                    lineProps.className,
                  )}
                >
                  {showLineNumbers ? (
                    <span className="table-cell select-none pr-4 text-right text-[11px] text-slate-600">
                      {i + 1}
                    </span>
                  ) : null}
                  <span className="table-cell">
                    {line.map((token, key) => (
                      <span key={key} {...getTokenProps({ token })} />
                    ))}
                  </span>
                </div>
              );
            })}
          </pre>
        )}
      </Highlight>
    </div>
  );
}
