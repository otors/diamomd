import { Compartment, EditorState } from "@codemirror/state";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebsocketProvider } from "y-websocket";
import * as Y from "yjs";
import type { UseYjsRoomResult, YjsRoom } from "@/app/hooks/use-yjs-room";
import { createMarkdownEditorState, getEditorOverlayState, MarkdownEditor } from "./markdown-editor";

function renderEditor(yjsRoom: UseYjsRoomResult): string {
  return renderToStaticMarkup(
    createElement(MarkdownEditor, {
      noteId: "note-1",
      yjsRoom,
      requestSyncTicket: vi.fn(),
    }),
  );
}

describe("MarkdownEditor", () => {
  const disposables: Array<{ provider: WebsocketProvider; doc: Y.Doc; undoManager: Y.UndoManager }> = [];

  function createFakeRoom(): YjsRoom {
    const doc = new Y.Doc();
    const provider = new WebsocketProvider("ws://localhost:1234", "markdown-editor-test", doc, {
      connect: false,
      disableBc: true,
    });
    const ytext = doc.getText("content");
    const undoManager = new Y.UndoManager(ytext);
    disposables.push({ provider, doc, undoManager });
    return { ytext, provider, undoManager };
  }

  afterEach(() => {
    while (disposables.length > 0) {
      const item = disposables.pop();
      item?.undoManager.destroy();
      item?.provider.destroy();
      item?.doc.destroy();
    }
  });

  it("shows Loading… before the first sync (initialized: false)", () => {
    const html = renderEditor({
      room: null,
      synced: false,
      initialized: false,
      status: "connecting",
      permanentError: null,
      error: null,
    });

    expect(html).toContain("Loading…");
    expect(html).not.toContain("Couldn&#x27;t connect");
  });

  it("shows connection error overlay only when failing before first sync", () => {
    const html = renderEditor({
      room: null,
      synced: false,
      initialized: false,
      status: "disconnected",
      permanentError: "not_found",
      error: new Error("Not found"),
    });

    expect(html).toContain("Couldn&#x27;t connect to the live editor.");
    expect(html).not.toContain("Loading…");
  });

  it("keeps the editor mounted without Loading… when synced drops to false after initialized", () => {
    const room = createFakeRoom();
    const html = renderEditor({
      room,
      synced: false,
      initialized: true,
      status: "disconnected",
      permanentError: null,
      error: null,
    });

    expect(html).not.toContain("Loading…");
    expect(html).not.toContain("Couldn&#x27;t connect");
    expect(
      getEditorOverlayState({
        noteId: "note-1",
        initialized: true,
        permanentError: null,
        error: null,
      }),
    ).toBeNull();
  });

  it("keeps the editor visible and switches EditorState to readOnly on permanentError without recreating it", () => {
    const room = createFakeRoom();
    room.ytext.insert(0, "unsaved local text");

    const html = renderEditor({
      room,
      synced: false,
      initialized: true,
      status: "disconnected",
      permanentError: "forbidden",
      error: new Error("Forbidden"),
    });

    // Editor content stays visible (no blocking error overlay) so the user can copy text.
    expect(html).not.toContain("Loading…");
    expect(html).not.toContain("Couldn&#x27;t connect");

    const compartment = new Compartment();
    const initialState = createMarkdownEditorState(room, compartment, false);
    expect(initialState.readOnly).toBe(false);
    expect(initialState.doc.toString()).toBe("unsaved local text");

    const lockedState = initialState.update({
      effects: compartment.reconfigure(EditorState.readOnly.of(true)),
    }).state;
    expect(lockedState.readOnly).toBe(true);
    expect(lockedState.doc.toString()).toBe("unsaved local text");
  });

  it("creates read-only EditorState that preserves cursor/selection and generates no Yjs updates", () => {
    const room = createFakeRoom();
    room.ytext.insert(0, "hello world");
    const updates: Uint8Array[] = [];
    room.ytext.doc?.on("update", (u: Uint8Array) => updates.push(u));

    const compartment = new Compartment();
    const state = createMarkdownEditorState(room, compartment, true);
    expect(state.readOnly).toBe(true);
    expect(state.doc.toString()).toBe("hello world");

    // Selection still works in read-only mode without mutating Y.Doc.
    const selected = state.update({ selection: { anchor: 0, head: 5 } }).state;
    expect(selected.selection.main.from).toBe(0);
    expect(selected.selection.main.to).toBe(5);
    expect(selected.sliceDoc(selected.selection.main.from, selected.selection.main.to)).toBe("hello");
    expect(updates).toEqual([]);
  });
});
