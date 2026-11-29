import { MainHeader } from "@/components/main-header";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { createFileRoute } from "@tanstack/react-router";
import { Heart, HelpCircle, MessageSquare, Search, Share2, Sparkles, Tag } from "lucide-react";
import { useMemo, useState } from "react";

export const Route = createFileRoute("/(app)/community")({
  component: CommunityPage,
  head: () => ({
    meta: [{ title: "Community Discussions | Diamo.md" }],
  }),
});

interface MockPost {
  id: string;
  author: {
    username: string;
    displayName: string;
    avatarInitials: string;
    badge: string;
  };
  language: "PT" | "EN";
  category: string;
  title: string;
  content: string;
  timeAgo: string;
  repliesCount: number;
  likesCount: number;
}

const MOCK_POSTS: MockPost[] = [
  {
    id: "post-1",
    author: {
      username: "bot_rodrigo_fake",
      displayName: "Rodrigo [Mock User]",
      avatarInitials: "RO",
      badge: "Simulação",
    },
    language: "PT",
    category: "sincronização",
    title: "Como funciona a sincronização offline no Diamo.md?",
    content:
      "Se eu perder a conexão no meio de uma edição de notas longas, o motor de CRDT do sistema garante que nada seja perdido quando eu reconectar?",
    timeAgo: "há 15 minutos",
    repliesCount: 4,
    likesCount: 12,
  },
  {
    id: "post-2",
    author: {
      username: "not_a_real_sarah",
      displayName: "Sarah.test_account",
      avatarInitials: "ST",
      badge: "Mock Account",
    },
    language: "EN",
    category: "collaboration",
    title: "Is real-time collaboration supported on anonymous notes?",
    content:
      "When sharing an anonymous link under /a/, can multiple users edit the document concurrently without registering an account first?",
    timeAgo: "1 hour ago",
    repliesCount: 7,
    likesCount: 19,
  },
  {
    id: "post-3",
    author: {
      username: "placeholder_pedro",
      displayName: "Pedro (Placeholder)",
      avatarInitials: "PP",
      badge: "Mock",
    },
    language: "PT",
    category: "atalhos",
    title: "Existe atalho de teclado para alternar entre edição e preview?",
    content:
      "No CodeMirror tem algum keybinding padrão para dar toggle rápido entre a visualização markdown pura e o preview renderizado?",
    timeAgo: "há 3 horas",
    repliesCount: 2,
    likesCount: 8,
  },
  {
    id: "post-4",
    author: {
      username: "ai_gem_curious",
      displayName: "GemCurious_bot",
      avatarInitials: "GC",
      badge: "Fake Entity",
    },
    language: "EN",
    category: "architecture",
    title: "Under the hood, are notes synced using Yjs over WebSockets?",
    content:
      "The live typing response feels ultra snappy. Does each note resolve to an isolated Y.Doc room on the backend server?",
    timeAgo: "5 hours ago",
    repliesCount: 9,
    likesCount: 31,
  },
  {
    id: "post-5",
    author: {
      username: "mocked_mariana",
      displayName: "Mariana (Simulada)",
      avatarInitials: "MS",
      badge: "Mock User",
    },
    language: "PT",
    category: "cofres",
    title: "Consigo criar pastas aninhadas nos cofres direto pela barra lateral?",
    content:
      "Gostaria de saber se o explorador de arquivos permite criar estruturas de subpastas tipo pasta/subpasta/nota.md diretamente pela UI.",
    timeAgo: "há 8 horas",
    repliesCount: 5,
    likesCount: 14,
  },
  {
    id: "post-6",
    author: {
      username: "synth_dev_99",
      displayName: "SyntheticDev_99",
      avatarInitials: "SD",
      badge: "Synthetic",
    },
    language: "EN",
    category: "markdown",
    title: "Does Diamo.md support GFM task lists and code syntax highlights?",
    content:
      "Checking out markdown features: do task list checkboxes interactive toggles work inside preview, and how many languages are highlighted?",
    timeAgo: "12 hours ago",
    repliesCount: 3,
    likesCount: 11,
  },
  {
    id: "post-7",
    author: {
      username: "fake_thiago_dev",
      displayName: "Thiago [Mock]",
      avatarInitials: "TM",
      badge: "Simulado",
    },
    language: "PT",
    category: "exportação",
    title: "Há planos para exportação em lote de cofres completos?",
    content:
      "Seria muito prático ter uma opção para baixar todas as notas e pastas de um usuário em um arquivo comprimido .zip ou tarball.",
    timeAgo: "há 1 dia",
    repliesCount: 6,
    likesCount: 16,
  },
  {
    id: "post-8",
    author: {
      username: "pseudo_elena",
      displayName: "Elena.mock",
      avatarInitials: "EM",
      badge: "Mock Account",
    },
    language: "EN",
    category: "themes",
    title: "Can editor themes or syntax highlights be customized?",
    content:
      "The default dark and light slate themes look clean. Is there a way to select alternative CodeMirror color themes in the future?",
    timeAgo: "2 days ago",
    repliesCount: 8,
    likesCount: 22,
  },
  {
    id: "post-9",
    author: {
      username: "npc_marcos_silva",
      displayName: "NPC Marcos Silva",
      avatarInitials: "MS",
      badge: "NPC",
    },
    language: "PT",
    category: "armazenamento",
    title: "As notas anônimas ficam salvas no navegador caso eu feche a aba?",
    content:
      "Se eu estiver rascunhando em /a/meu-rascunho e fechar acidentalmente a janela, o conteúdo persiste no LocalStorage ou apenas na memória?",
    timeAgo: "há 3 dias",
    repliesCount: 11,
    likesCount: 27,
  },
];

const CATEGORIES = ["Todos / All", "PT", "EN", "sincronização", "collaboration", "markdown", "architecture"] as const;

function CommunityPage() {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("Todos / All");
  const [likesState, setLikesState] = useState<Record<string, { count: number; liked: boolean }>>(() =>
    MOCK_POSTS.reduce(
      (acc, post) => {
        acc[post.id] = { count: post.likesCount, liked: false };
        return acc;
      },
      {} as Record<string, { count: number; liked: boolean }>,
    ),
  );

  const toggleLike = (postId: string) => {
    setLikesState((prev) => {
      const current = prev[postId];
      if (!current) return prev;
      return {
        ...prev,
        [postId]: {
          count: current.liked ? current.count - 1 : current.count + 1,
          liked: !current.liked,
        },
      };
    });
  };

  const filteredPosts = useMemo(() => {
    return MOCK_POSTS.filter((post) => {
      const matchesSearch =
        searchQuery.trim() === "" ||
        post.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        post.content.toLowerCase().includes(searchQuery.toLowerCase()) ||
        post.author.displayName.toLowerCase().includes(searchQuery.toLowerCase()) ||
        post.author.username.toLowerCase().includes(searchQuery.toLowerCase());

      const matchesCategory =
        selectedCategory === "Todos / All" ||
        (selectedCategory === "PT" && post.language === "PT") ||
        (selectedCategory === "EN" && post.language === "EN") ||
        post.category.toLowerCase() === selectedCategory.toLowerCase();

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
              Mock Community Feed
            </span>
          </div>

          <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-foreground">Community Discussions</h1>
          <p className="text-base text-muted-foreground">
            Explore questions, architectural insights, and tips from users polishing their gems in Diamo.md.
          </p>
        </div>

        {/* Search and Filter Controls */}
        <div className="flex flex-col sm:flex-row gap-3 mb-6 items-center justify-between">
          <div className="relative w-full sm:max-w-xs">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground pointer-events-none" />
            <Input
              type="search"
              placeholder="Buscar posts / Search discussions…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 h-9 bg-card border-border hover:border-slate-400 dark:hover:border-slate-600 transition-colors"
            />
          </div>

          <div className="flex flex-wrap gap-1.5 w-full sm:w-auto">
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
        </div>

        <Separator className="mb-6 opacity-60" />

        {/* Posts List */}
        <div className="flex flex-col gap-3.5">
          {filteredPosts.length === 0 ? (
            <div className="p-8 text-center rounded-lg border border-dashed border-border bg-card/50">
              <HelpCircle className="size-8 mx-auto mb-2 text-muted-foreground opacity-60" />
              <p className="text-sm font-medium text-foreground">Nenhum post encontrado</p>
              <p className="text-xs text-muted-foreground mt-1">Tente ajustar seus termos de busca ou filtros.</p>
            </div>
          ) : (
            filteredPosts.map((post) => {
              const likeInfo = likesState[post.id] ?? { count: post.likesCount, liked: false };

              return (
                <article
                  key={post.id}
                  className="group relative flex flex-col gap-3 rounded-xl border border-border bg-card p-4 md:p-5 shadow-xs transition-all duration-200 hover:border-slate-400/80 dark:hover:border-slate-600 hover:shadow-sm hover:-translate-y-0.5"
                >
                  {/* Post Header: User info, tag, time */}
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-3">
                      {/* Avatar */}
                      <div className="size-9 rounded-full bg-secondary border border-border/80 flex items-center justify-center text-xs font-semibold text-secondary-foreground shadow-xs transition-transform duration-200 group-hover:scale-105">
                        {post.author.avatarInitials}
                      </div>

                      <div className="flex flex-col leading-tight">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-foreground hover:underline cursor-pointer">
                            {post.author.displayName}
                          </span>
                          <span className="text-[11px] px-1.5 py-0.2 rounded bg-muted/80 text-muted-foreground border border-border/60">
                            {post.author.badge}
                          </span>
                        </div>
                        <span className="text-xs text-muted-foreground font-mono">@{post.author.username}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-muted/60 text-[11px] font-medium border border-border/60">
                        <Tag className="size-3" />
                        {post.category}
                      </span>
                      <span>•</span>
                      <span>{post.timeAgo}</span>
                    </div>
                  </div>

                  {/* Post Content */}
                  <div className="flex flex-col gap-1.5 pl-0 md:pl-12">
                    <h2 className="text-base font-semibold text-foreground tracking-tight group-hover:text-primary transition-colors">
                      {post.title}
                    </h2>
                    <p className="text-sm text-muted-foreground leading-relaxed">{post.content}</p>
                  </div>

                  {/* Post Footer: Interactions */}
                  <div className="flex items-center justify-between pt-1 pl-0 md:pl-12 text-xs text-muted-foreground">
                    <div className="flex items-center gap-4">
                      {/* Replies */}
                      <div className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground transition-colors cursor-pointer">
                        <MessageSquare className="size-4" />
                        <span>{post.repliesCount} respostas</span>
                      </div>

                      {/* Likes / Charm hover */}
                      <button
                        type="button"
                        onClick={() => toggleLike(post.id)}
                        className={`inline-flex items-center gap-1.5 transition-colors cursor-pointer select-none ${
                          likeInfo.liked ? "text-red-500 font-medium" : "text-muted-foreground hover:text-red-500/80"
                        }`}
                        aria-label="Curtir post"
                      >
                        <Heart
                          className={`size-4 transition-transform duration-150 ${
                            likeInfo.liked ? "fill-current scale-110" : "group-hover/btn:scale-110"
                          }`}
                        />
                        <span>{likeInfo.count}</span>
                      </button>

                      {/* Share */}
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                        title="Compartilhar"
                      >
                        <Share2 className="size-3.5" />
                      </button>
                    </div>

                    <span className="text-[11px] font-medium text-muted-foreground/80 uppercase tracking-wider bg-secondary/50 px-2 py-0.5 rounded">
                      {post.language}
                    </span>
                  </div>
                </article>
              );
            })
          )}
        </div>
      </main>
    </div>
  );
}
