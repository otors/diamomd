import { API_PREFIX } from "@diamomd/shared";
import {
  noteResponseSchema,
  syncTicketResponseSchema,
  type NoteResponse,
  type SyncTicketResponse,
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

/** Reads a note's metadata by id. */
export async function getNote(id: string, signal?: AbortSignal): Promise<NoteResponse> {
  const response = await fetch(`${API_PREFIX}/notes/${encodeURIComponent(id)}`, { signal });
  if (!response.ok) throw await readError(response);
  return noteResponseSchema.parse(await response.json());
}

/** Requests a short-lived, single-use ticket to open a note's sync WebSocket. */
export async function createSyncTicket(id: string, signal?: AbortSignal): Promise<SyncTicketResponse> {
  const response = await fetch(`${API_PREFIX}/notes/${encodeURIComponent(id)}/sync-ticket`, {
    method: "POST",
    signal,
  });
  if (!response.ok) throw await readError(response);
  return syncTicketResponseSchema.parse(await response.json());
}
