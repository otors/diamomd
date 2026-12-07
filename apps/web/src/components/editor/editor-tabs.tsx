import { Tabs as TabsPrimitive } from "@base-ui/react/tabs";
import { Plus, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

type EditorTabListProps = {
  tabs: string[];
  activeTab: string;
  onClose: (tab: string) => void;
  onNew?: () => void;
  /** Tabs that must stay open (for example, the note that belongs to the current route). */
  canClose?: (tab: string) => boolean;
};

// Precisa ficar dentro de um <Tabs> (Base UI), que já controla qual aba está ativa.
// Visual estilo Obsidian: a aba ativa tem a mesma cor do painel e "funde" com ele por
// cantos côncavos (::before / ::after); as inativas são transparentes e ganham uma "pílula" no hover.
export function EditorTabList({ tabs, activeTab, onClose, onNew, canClose }: EditorTabListProps) {
  const listRef = useRef<HTMLDivElement>(null);

  // Mantém a aba ativa visível quando há mais abas do que cabe na barra.
  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>('[aria-selected="true"]')
      ?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [activeTab, tabs.length]);

  return (
    <div className="shrink-0 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {/* A linha de baixo fica DENTRO da área rolável: assim a aba ativa pode cobri-la sem ser cortada. */}
      <div className="flex h-10 w-max min-w-full items-end border-b border-border bg-background px-2 pt-0.5">
        <TabsPrimitive.List ref={listRef} className="flex h-full min-w-0 items-end">
          {tabs.map((tab, index) => {
            const active = tab === activeTab;
            const nextActive = tabs[index + 1] === activeTab;
            const title = tab.split("/").pop()?.replace(/\.md$/i, "") ?? tab;
            const closable = canClose?.(tab) ?? true;

            return (
              <div
                key={tab}
                title={tab}
                className={cn(
                  "group/tab relative flex w-52 shrink-0 items-center",
                  active
                    ? "z-10 h-[calc(100%+1px)] rounded-t-lg bg-card pb-px before:absolute before:bottom-0 before:-left-2 before:size-2 before:[background:radial-gradient(circle_at_0_0,transparent_7.5px,var(--card)_8px)] after:absolute after:-right-2 after:bottom-0 after:size-2 after:[background:radial-gradient(circle_at_100%_0,transparent_7.5px,var(--card)_8px)]"
                    : "h-full py-1",
                )}
                // Clique com o botão do meio fecha a aba, como no Obsidian.
                onMouseDown={(event) => event.button === 1 && event.preventDefault()}
                onAuxClick={(event) => {
                  if (event.button === 1 && closable) {
                    event.preventDefault();
                    onClose(tab);
                  }
                }}
              >
                <TabsPrimitive.Tab
                  value={tab}
                  className={cn(
                    "flex h-full min-w-0 flex-1 items-center rounded-md px-3.5 pr-9 text-left text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50",
                    active ? "text-foreground" : "mx-0.5 text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  <span className="truncate">{title}</span>
                </TabsPrimitive.Tab>
                <button
                  type="button"
                  aria-label={`Fechar ${tab}`}
                  onClick={() => onClose(tab)}
                  className={cn(
                    "absolute top-1/2 right-2 flex size-6 -translate-y-1/2 items-center justify-center rounded-sm text-muted-foreground transition-opacity hover:bg-muted hover:text-foreground",
                    active ? "opacity-100" : "opacity-0 group-hover/tab:opacity-100 focus-visible:opacity-100",
                    !closable && "hidden",
                  )}
                >
                  <X className="size-4" />
                </button>
                {/* Divisor fino entre abas inativas; some ao lado da ativa e no hover. */}
                {!active && !nextActive && (
                  <span aria-hidden className="absolute top-3 right-0 bottom-3 w-px bg-border group-hover/tab:hidden" />
                )}
              </div>
            );
          })}
        </TabsPrimitive.List>
        {onNew && (
          <button
            type="button"
            aria-label="Novo arquivo"
            onClick={onNew}
            className="ml-1 flex size-8 shrink-0 items-center justify-center self-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <Plus className="size-4" />
          </button>
        )}
      </div>
    </div>
  );
}
