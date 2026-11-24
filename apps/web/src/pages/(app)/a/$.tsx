import EditorPage from "@/app/layouts/EditorPage";
import { useAnonymousNote, type AnonymousNoteController } from "@/app/hooks/use-anonymous-note";
import { useResolveNote } from "@/app/hooks/use-resolve-note";
import { useVault } from "@/app/hooks/use-vault";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";

const DEFAULT_FILE_PATH = "Welcome";

function splitAnonymousPath(splat = "") {
  const slashIndex = splat.indexOf("/");
  if (slashIndex === -1) return { root: splat, subPath: "" };
  return { root: splat.slice(0, slashIndex), subPath: splat.slice(slashIndex + 1) };
}

export const Route = createFileRoute("/(app)/a/$")({
  beforeLoad: ({ params }) => {
    const { root, subPath } = splitAnonymousPath(params._splat);
    if (root && !subPath) {
      throw redirect({
        to: "/a/$",
        params: { _splat: `${root}/${DEFAULT_FILE_PATH}` },
        replace: true,
      });
    }
  },
  head: ({ params }) => ({ meta: [{ title: `${noteTitle(params._splat)} | Diamo.md` }] }),
  component: RouteComponent,
});

function noteTitle(splat?: string) {
  return splat?.split("/").filter(Boolean).at(-1) ?? "Untitled";
}

function RouteComponent() {
  const { _splat } = Route.useParams();
  const navigate = useNavigate();
  const { root, subPath } = splitAnonymousPath(_splat);
  const vault = useVault(root);
  const resolved = useResolveNote({ vault, subPath });
  const noteId = resolved.status === "ready" ? resolved.noteId : null;
  const noteController = useAnonymousNote({ noteId });

  const anonymousNote: AnonymousNoteController =
    vault.status === "error"
      ? {
          load: { status: "error", message: vault.error ?? "Couldn't open this vault." },
          save: noteController.save,
          change: noteController.change,
          retry: vault.retry,
          discard: noteController.discard,
        }
      : resolved.status === "error"
        ? {
            load: {
              status: "error",
              message: resolved.error ?? "Couldn't open this note.",
              fallbackSubPath: resolved.isFolderError ? DEFAULT_FILE_PATH : undefined,
            },
            save: noteController.save,
            change: noteController.change,
            retry: resolved.retry,
            discard: noteController.discard,
          }
        : vault.status === "loading" || resolved.status === "loading" || resolved.status === "idle"
          ? {
              load: { status: "loading" },
              save: noteController.save,
              change: noteController.change,
              retry: noteController.retry,
              discard: noteController.discard,
            }
          : noteController;

  return (
    <EditorPage
      key={root}
      notePath={_splat ?? ""}
      activeFilePath={subPath}
      onNavigateNote={(nextSubPath, options) => {
        if (!root || !nextSubPath || nextSubPath === subPath) return;
        void navigate({ to: "/a/$", params: { _splat: `${root}/${nextSubPath}` }, replace: options?.replace });
      }}
      anonymousNote={anonymousNote}
      vault={vault}
    />
  );
}
