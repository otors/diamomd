import { useRef } from "react";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { highlightMarkdown } from "./markdown-highlight";

// A camada colorida (div) e o <textarea> precisam ter EXATAMENTE a mesma tipografia, espaçamento e rolagem.
const shared =
  "overflow-y-scroll px-18 pt-13 pb-40 text-lg/[1.8] tracking-[0.01em] break-words whitespace-pre-wrap [scrollbar-width:thin]";

export function MarkdownTextarea({
  value,
  onChange,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  const highlightRef = useRef<HTMLDivElement>(null);

  return (
    <div className={cn("relative", className)}>
      {/* Camada visual: mesmo texto, colorido. O \n final evita que a última linha vazia "suma". */}
      <div
        ref={highlightRef}
        aria-hidden
        className={cn(
          shared,
          "pointer-events-none absolute inset-0 text-foreground [scrollbar-color:transparent_transparent]",
        )}
      >
        {highlightMarkdown(value)}
        {"\n"}
      </div>
      {/* Camada de edição: texto transparente, só o cursor e a seleção aparecem. */}
      <Textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onScroll={(event) => {
          if (highlightRef.current) highlightRef.current.scrollTop = event.currentTarget.scrollTop;
        }}
        aria-label="Conteúdo Markdown"
        placeholder="Comece a escrever em Markdown..."
        spellCheck="false"
        className={cn(
          shared,
          "absolute inset-0 h-full min-h-0 w-full field-sizing-fixed resize-none rounded-none border-0 bg-transparent text-transparent caret-primary shadow-none [scrollbar-color:var(--border)_transparent] selection:bg-primary/30 selection:text-transparent focus-visible:ring-0 md:text-lg/[1.8] dark:bg-transparent",
        )}
      />
    </div>
  );
}