import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";

// Sem `rehype-raw`: HTML cru dentro do Markdown aparece como texto, então o preview nunca executa scripts.
export function MarkdownPreview({ value, className }: { value: string; className?: string }) {
  return (
    <article
      className={cn(
        "prose-app prose max-w-none prose-a:text-blue-600 prose-code:before:content-none prose-code:after:content-none dark:prose-a:text-blue-400 [&_:not(pre)>code]:rounded-md [&_:not(pre)>code]:bg-muted [&_:not(pre)>code]:px-1.5 [&_:not(pre)>code]:py-0.5 [&_:not(pre)>code]:font-normal",
        className,
      )}
    >
      <Markdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {children}
            </a>
          ),
        }}
      >
        {value}
      </Markdown>
    </article>
  );
}
