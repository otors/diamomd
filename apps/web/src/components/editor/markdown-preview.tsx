import Markdown from "react-markdown";
import rehypeRaw from "rehype-raw";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import { markdownSanitizeSchema } from "@/lib/markdown-sanitize";
import { cn } from "@/lib/utils";
import { ExternalEmbedFrame } from "./external-embed-frame";

type MarkdownPreviewProps = {
  value: string;
  className?: string;
  externalEmbedsEnabled?: boolean;
  onEnableExternalEmbeds?: () => void;
};

// HTML embutido passa por `rehype-raw` + `rehype-sanitize` com schema estrito,
// e `iframe`s são isolados em `ExternalEmbedFrame` com `sandbox` e validação de URL.
export function MarkdownPreview({
  value,
  className,
  externalEmbedsEnabled = true,
  onEnableExternalEmbeds,
}: MarkdownPreviewProps) {
  return (
    <article
      className={cn(
        "prose-app prose max-w-none prose-a:text-blue-600 prose-code:before:content-none prose-code:after:content-none dark:prose-a:text-blue-400 [&_:not(pre)>code]:rounded-md [&_:not(pre)>code]:bg-muted [&_:not(pre)>code]:px-1.5 [&_:not(pre)>code]:py-0.5 [&_:not(pre)>code]:font-normal [&_details]:my-4 [&_details]:rounded-lg [&_details]:border [&_details]:border-border [&_details]:px-4 [&_details]:py-2 [&_kbd]:rounded [&_kbd]:border [&_kbd]:border-border [&_kbd]:bg-muted [&_kbd]:px-1.5 [&_kbd]:py-0.5 [&_kbd]:font-mono [&_kbd]:text-xs [&_summary]:cursor-pointer [&_summary]:font-medium",
        className,
      )}
    >
      <Markdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeRaw, [rehypeSanitize, markdownSanitizeSchema]]}
        components={{
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {children}
            </a>
          ),
          iframe: (props) => (
            <ExternalEmbedFrame
              {...props}
              embedsEnabled={externalEmbedsEnabled}
              onEnableEmbeds={onEnableExternalEmbeds}
            />
          ),
        }}
      >
        {value}
      </Markdown>
    </article>
  );
}
