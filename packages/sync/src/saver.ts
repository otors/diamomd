import type * as Y from "yjs";
import type { PersistenceErrorContext, SyncPersistence } from "./persistence.js";

export interface SaverOptions {
  debounceMs: number;
  maxDebounceMs: number;
  onError: (error: unknown, context: PersistenceErrorContext) => void;
  onClean: () => void;
}

const FIRST_RETRY_MS = 1000;
const MAX_RETRY_MS = 30_000;

export class DocumentSaver {
  readonly #name: string;
  readonly #doc: Y.Doc;
  readonly #persistence: SyncPersistence;
  readonly #options: SaverOptions;
  #dirty = false;
  #lastChangedAt = new Date();
  #firstUnsavedAt: number | undefined;
  #failures = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #running = 0;
  #queue: Promise<void> = Promise.resolve();

  constructor(name: string, doc: Y.Doc, persistence: SyncPersistence, options: SaverOptions) {
    this.#name = name;
    this.#doc = doc;
    this.#persistence = persistence;
    this.#options = options;
  }

  get isClean(): boolean {
    return !this.#dirty && this.#running === 0;
  }

  markChanged(): void {
    const now = new Date();
    this.#dirty = true;
    this.#lastChangedAt = now;
    this.#firstUnsavedAt ??= now.getTime();
    // While retrying, the backoff decides when to try again, not the typing.
    if (this.#failures === 0) this.#scheduleDebounced();
  }

  saveNow(): Promise<void> {
    clearTimeout(this.#timer);
    return this.#run();
  }

  async flush(timeoutMs: number): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      await this.saveNow();
      clearTimeout(this.#timer);
      if (this.isClean) return true;
      const wait = Math.min(this.#retryDelay(), deadline - Date.now());
      if (wait <= 0) return false;
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }

  dispose(): void {
    clearTimeout(this.#timer);
  }

  #scheduleDebounced(): void {
    const { debounceMs, maxDebounceMs } = this.#options;
    const now = Date.now();
    const saveAt = Math.min(now + debounceMs, (this.#firstUnsavedAt ?? now) + maxDebounceMs);
    this.#setTimer(saveAt - now);
  }

  #setTimer(delayMs: number): void {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.#run(), Math.max(0, delayMs));
  }

  // Queued so saves never overlap: each one writes the whole document, and an older one must not land last.
  #run(): Promise<void> {
    this.#running++;
    const run = this.#queue
      .then(() => this.#store())
      .finally(() => {
        this.#running--;
        if (this.isClean) this.#options.onClean();
      });
    this.#queue = run;
    return run;
  }

  async #store(): Promise<void> {
    if (!this.#dirty) return;
    clearTimeout(this.#timer);
    const changedAt = this.#lastChangedAt;
    this.#dirty = false;
    this.#firstUnsavedAt = undefined;

    try {
      await this.#persistence.store(this.#name, this.#doc, changedAt);
      this.#failures = 0;
    } catch (error) {
      this.#dirty = true;
      this.#firstUnsavedAt ??= Date.now();
      this.#failures++;
      this.#options.onError(error, { documentName: this.#name, operation: "store" });
      this.#setTimer(this.#retryDelay());
    }

    if (this.#failures === 0 && this.#dirty) this.#scheduleDebounced();
  }

  #retryDelay(): number {
    return Math.min(FIRST_RETRY_MS * 2 ** Math.max(0, this.#failures - 1), MAX_RETRY_MS);
  }
}
