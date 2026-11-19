import {
  noteResponseSchema,
  openNoteResponseSchema,
  type NoteResponse,
  type OpenNoteResponse,
} from "@diamomd/shared/notes";

type ApiErrorBody = {
  error?: string;
  code?: string;
  message?: string;
};

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export async function readError(response: Response): Promise<ApiError> {
  let body: ApiErrorBody | undefined;
  try {
    body = (await response.json()) as ApiErrorBody;
  } catch {
    // The API may answer without a JSON body (e.g. a proxy or server error page).
  }
  return new ApiError(
    body?.message ?? (response.statusText || "The request failed."),
    response.status,
    body?.error ?? body?.code,
  );
}

/** The note path exactly as it appears in the address bar (still percent-encoded). */
export function anonymousPathFromLocation(): string {
  const { pathname } = window.location;
  return pathname.startsWith("/a/") ? pathname.slice("/a/".length) : pathname;
}

/** Opens (and creates, when missing) the anonymous note at an encoded path. */
export async function openAnonymousNote(path: string, signal?: AbortSignal): Promise<OpenNoteResponse> {
  const response = await fetch("/notes/anonymous/open", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ path }),
    signal,
  });
  if (!response.ok) throw await readError(response);
  return openNoteResponseSchema.parse(await response.json());
}

/** Reads a note's text by id. */
export async function getNote(id: string, signal?: AbortSignal): Promise<NoteResponse> {
  const response = await fetch(`/notes/${encodeURIComponent(id)}`, { signal });
  if (!response.ok) throw await readError(response);
  return noteResponseSchema.parse(await response.json());
}

/** Replaces a note's whole text. The API answers 204, so there is no body to read. */
export async function saveNoteText(
  id: string,
  text: string,
  options?: { signal?: AbortSignal; keepalive?: boolean },
): Promise<void> {
  const response = await fetch(`/notes/${encodeURIComponent(id)}/text`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text }),
    signal: options?.signal,
    keepalive: options?.keepalive,
  });
  if (!response.ok) throw await readError(response);
}
