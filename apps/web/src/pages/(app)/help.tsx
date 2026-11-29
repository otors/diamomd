import { MainHeader } from "@/components/main-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { createFileRoute } from "@tanstack/react-router";
import { ChevronDown, ExternalLink, HelpCircle, MessageSquare, Search, Sparkles, Tag } from "lucide-react";
import React, { useMemo, useState } from "react";

export const Route = createFileRoute("/(app)/help")({
  component: HelpFAQPage,
  head: () => ({
    meta: [{ title: "Help & FAQ | Diamo.md" }],
  }),
});

interface FAQItem {
  id: string;
  category: string;
  question: string;
  answer: React.ReactNode;
}

const FAQ_ITEMS: FAQItem[] = [
  {
    id: "faq-1",
    category: "Sync & CRDT",
    question: "How does offline editing and synchronization work in Diamo.md?",
    answer: (
      <>
        Diamo.md is engineered with a <strong>local-first philosophy</strong>. When editing documents without an active
        internet connection, your changes are tracked locally via{" "}
        <strong>Conflict-free Replicated Data Types (CRDTs)</strong> powered by <strong>Yjs</strong>. The moment your
        connectivity is restored, the client automatically synchronizes binary state updates with the server room—
        <em>guaranteeing zero data loss and conflict-free merging</em> with any edits made concurrently by other
        collaborators.
      </>
    ),
  },
  {
    id: "faq-2",
    category: "Collaboration",
    question: "Is real-time collaboration supported on anonymous notes, or is an account required?",
    answer: (
      <>
        <strong>Yes, real-time collaboration works out of the box on anonymous notes!</strong> Anyone visiting the same
        path under the <code>/a/</code> prefix (such as <code>/a/my-shared-draft</code>) connects to the identical live
        session via <strong>WebSockets</strong>. Registering an account is <em>only necessary</em> when you wish to
        claim ownership of private vaults, secure custom username URLs (<code>/u/yourname/</code>), and manage access
        permissions.
      </>
    ),
  },
  {
    id: "faq-3",
    category: "Shortcuts & Editor",
    question: "Are there keyboard shortcuts to switch between Markdown editing and rendered preview?",
    answer: (
      <>
        <strong>Absolutely.</strong> You can instantly toggle between the CodeMirror editor and the rich Markdown
        preview by using the view-mode switch in the document header or pressing{" "}
        <strong>
          <kbd className="px-1.5 py-0.5 rounded bg-muted border border-border text-xs font-mono">Cmd + P</kbd>
        </strong>{" "}
        (<em>macOS</em>) /{" "}
        <strong>
          <kbd className="px-1.5 py-0.5 rounded bg-muted border border-border text-xs font-mono">Ctrl + P</kbd>
        </strong>{" "}
        (<em>Windows/Linux</em>). In addition, standard shortcuts like{" "}
        <strong>
          <kbd className="px-1.5 py-0.5 rounded bg-muted border border-border text-xs font-mono">Cmd/Ctrl + B</kbd>
        </strong>{" "}
        for <strong>bold</strong>,{" "}
        <strong>
          <kbd className="px-1.5 py-0.5 rounded bg-muted border border-border text-xs font-mono">Cmd/Ctrl + I</kbd>
        </strong>{" "}
        for <em>italics</em>, and{" "}
        <strong>
          <kbd className="px-1.5 py-0.5 rounded bg-muted border border-border text-xs font-mono">Cmd/Ctrl + K</kbd>
        </strong>{" "}
        for inline links are fully supported.
      </>
    ),
  },
  {
    id: "faq-4",
    category: "Architecture",
    question: "How are notes synchronized under the hood?",
    answer: (
      <>
        Synchronization utilizes the <strong>Yjs binary update protocol</strong> transmitted over persistent{" "}
        <strong>WebSocket</strong> connections (<code>/sync</code>). Each unique note path resolves to an isolated
        collaborative room on the Fastify backend. Updates are batched and persisted to PostgreSQL using{" "}
        <em>incremental document snapshots</em>, ensuring optimal network throughput and{" "}
        <em>sub-millisecond typing responsiveness</em>.
      </>
    ),
  },
  {
    id: "faq-5",
    category: "Vaults & Folders",
    question: "Can I organize notes into folders and nested subfolders within a vault?",
    answer: (
      <>
        <strong>Yes.</strong> Diamo.md features a clean hierarchical structure. You can organize documents by using
        forward slashes in the path or using the vault tree explorer on the sidebar. For instance, creating a document
        at <code>projects/design/gem-notes.md</code> will <em>automatically structure</em> the parent directories{" "}
        <code>projects</code> and <code>design</code> within your personal vault, allowing{" "}
        <em>effortless folding and navigation</em>.
      </>
    ),
  },
  {
    id: "faq-6",
    category: "Markdown Syntax",
    question: "Which Markdown extensions and formatting features are supported?",
    answer: (
      <>
        The editor natively supports the full <strong>GitHub Flavored Markdown (GFM)</strong> specification. This
        includes <em>interactive task lists</em> (<code>[x] Completed</code>), <em>responsive tables</em>,{" "}
        <em>fenced code blocks with multi-language highlighting</em>, <em>strikethrough</em>, and{" "}
        <em>styled blockquote callouts</em>. Syntax rendering updates live alongside your typing.
      </>
    ),
  },
  {
    id: "faq-7",
    category: "Storage & Accounts",
    question: "Are anonymous notes saved in the browser if the tab is accidentally closed?",
    answer: (
      <>
        For anonymous notes created under <code>/a/</code>, state is continuously preserved across the active backend
        room while in use. However, to <em>permanently protect your notes against browser cache clearouts</em> and
        guarantee long-term recovery, we recommend creating a free account to bind notes directly into your{" "}
        <strong>private encrypted vault</strong>.
      </>
    ),
  },
];

const CATEGORIES = [
  "All Categories",
  "Sync & CRDT",
  "Collaboration",
  "Shortcuts & Editor",
  "Architecture",
  "Vaults & Folders",
  "Markdown Syntax",
  "Storage & Accounts",
] as const;

function HelpFAQPage() {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("All Categories");
  const [openItems, setOpenItems] = useState<Record<string, boolean>>({
    "faq-1": true,
    "faq-2": true,
  });

  const toggleItem = (id: string) => {
    setOpenItems((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  const expandAll = () => {
    setOpenItems(
      FAQ_ITEMS.reduce(
        (acc, item) => {
          acc[item.id] = true;
          return acc;
        },
        {} as Record<string, boolean>,
      ),
    );
  };

  const collapseAll = () => {
    setOpenItems({});
  };

  const filteredItems = useMemo(() => {
    return FAQ_ITEMS.filter((item) => {
      const matchesSearch =
        searchQuery.trim() === "" ||
        item.question.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.category.toLowerCase().includes(searchQuery.toLowerCase());

      const matchesCategory = selectedCategory === "All Categories" || item.category === selectedCategory;

      return matchesSearch && matchesCategory;
    });
  }, [searchQuery, selectedCategory]);

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <MainHeader />

      <main className="flex-1 w-full max-w-4xl mx-auto px-4 py-8 md:py-12">
        {/* Hero Section */}
        <div className="mb-8 flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-muted text-muted-foreground border border-border">
              <Sparkles className="size-3.5 text-primary" />
              Frequently Asked Questions
            </span>
          </div>

          <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-foreground">
            How can we help you polish your gems?
          </h1>
          <p className="text-base text-muted-foreground">
            Find answers to common questions about Diamo.md&apos;s local-first editor, real-time collaboration, vaults,
            and syntax.
          </p>
        </div>

        {/* Search and Filters */}
        <div className="flex flex-col sm:flex-row gap-3 mb-6 items-center justify-between">
          <div className="relative w-full sm:max-w-xs">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground pointer-events-none" />
            <Input
              type="search"
              placeholder="Search FAQ questions…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 h-9 bg-card border-border hover:border-slate-400 dark:hover:border-slate-600 transition-colors"
            />
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            <button
              type="button"
              onClick={expandAll}
              className="text-xs text-muted-foreground hover:text-foreground transition-colors underline-offset-4 hover:underline"
            >
              Expand all
            </button>
            <span className="text-muted-foreground/40 text-xs">•</span>
            <button
              type="button"
              onClick={collapseAll}
              className="text-xs text-muted-foreground hover:text-foreground transition-colors underline-offset-4 hover:underline"
            >
              Collapse all
            </button>
          </div>
        </div>

        {/* Category Pills */}
        <div className="flex flex-wrap gap-1.5 mb-6">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`text-xs px-2.5 py-1 rounded-md transition-all border ${
                selectedCategory === cat
                  ? "bg-primary text-primary-foreground border-primary font-medium shadow-xs"
                  : "bg-card text-muted-foreground border-border hover:text-foreground hover:bg-muted/60 hover:border-slate-300 dark:hover:border-slate-700"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <Separator className="mb-6 opacity-60" />

        {/* FAQ Accordion List */}
        <div className="flex flex-col gap-3">
          {filteredItems.length === 0 ? (
            <div className="p-8 text-center rounded-lg border border-dashed border-border bg-card/50">
              <HelpCircle className="size-8 mx-auto mb-2 text-muted-foreground opacity-60" />
              <p className="text-sm font-medium text-foreground">No questions found</p>
              <p className="text-xs text-muted-foreground mt-1">
                Try adjusting your search query or selected category.
              </p>
            </div>
          ) : (
            filteredItems.map((item) => {
              const isOpen = Boolean(openItems[item.id]);

              return (
                <div
                  key={item.id}
                  className={`group rounded-xl border transition-all duration-200 bg-card overflow-hidden ${
                    isOpen
                      ? "border-slate-400/80 dark:border-slate-600 shadow-xs"
                      : "border-border hover:border-slate-400/60 dark:hover:border-slate-700 hover:shadow-xs"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleItem(item.id)}
                    aria-expanded={isOpen}
                    className="w-full flex items-center justify-between gap-4 p-4 md:p-5 text-left cursor-pointer transition-colors hover:bg-muted/30 select-none"
                  >
                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-muted text-muted-foreground border border-border/70">
                          <Tag className="size-3" />
                          {item.category}
                        </span>
                      </div>
                      <h2 className="text-base font-semibold text-foreground tracking-tight group-hover:text-primary transition-colors">
                        {item.question}
                      </h2>
                    </div>

                    <div
                      className={`size-7 rounded-md border border-border flex items-center justify-center shrink-0 text-muted-foreground transition-transform duration-200 ${
                        isOpen ? "rotate-180 bg-muted text-foreground" : "group-hover:text-foreground"
                      }`}
                    >
                      <ChevronDown className="size-4" />
                    </div>
                  </button>

                  {isOpen && (
                    <div className="px-4 pb-4 md:px-5 md:pb-5 pt-0 text-sm leading-relaxed text-muted-foreground border-t border-border/40 mt-1 animate-in fade-in duration-200">
                      <div className="pt-3">{item.answer}</div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer Support Banner */}
        <div className="mt-12 rounded-xl border border-border bg-card/60 p-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-center sm:text-left">
          <div className="flex flex-col gap-1">
            <h3 className="text-base font-semibold text-foreground">Still have questions?</h3>
            <p className="text-sm text-muted-foreground">
              Join the community discussions or explore the open-source repository on GitHub.
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <Button
              nativeButton={false}
              variant="outline"
              size="sm"
              render={<a href="/community" className="inline-flex items-center gap-1.5" />}
            >
              <MessageSquare className="size-4" />
              Community
            </Button>
            <Button
              nativeButton={false}
              size="sm"
              render={
                <a
                  href="https://github.com/otors/diamomd"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5"
                />
              }
            >
              GitHub
              <ExternalLink className="size-3.5" />
            </Button>
          </div>
        </div>
      </main>
    </div>
  );
}
