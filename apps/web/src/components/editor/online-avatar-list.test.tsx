import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { WebsocketProvider } from "y-websocket";
import * as Y from "yjs";
import { createOnlineUsersStore, DEFAULT_DISPLAY_NAME, type OnlineUser } from "@/lib/collab/online-users";
import { ANIMAL_ICONS, getAnonymousAnimalIcon } from "./anonymous-animal-icons";
import { getAvatarInitials, MAX_VISIBLE, OnlineAvatarListView } from "./online-avatar-list";

let roomCounter = 0;

function nextRoomName(): string {
  roomCounter += 1;
  return `online-avatar-list-test-${roomCounter}`;
}

function makeUser(clientId: number, name: string, color: string, isLocal = false): OnlineUser {
  return { clientId, name, color, isLocal };
}

function renderList(users: OnlineUser[]): string {
  return renderToStaticMarkup(createElement(OnlineAvatarListView, { users }));
}

describe("OnlineAvatarListView", () => {
  const disposables: Array<{ provider: WebsocketProvider; doc: Y.Doc }> = [];

  function createClient(room: string, clientId: number, name: string, color: string) {
    const doc = new Y.Doc();
    doc.clientID = clientId;
    const provider = new WebsocketProvider("ws://localhost:1234", room, doc, { connect: false });
    provider.connectBc();
    provider.awareness.setLocalStateField("user", { name, color });
    disposables.push({ provider, doc });
    return { doc, provider };
  }

  afterEach(() => {
    while (disposables.length > 0) {
      const item = disposables.pop();
      item?.provider.awareness.setLocalState(null);
      item?.provider.destroy();
      item?.doc.destroy();
    }
  });

  it("renders nothing when there are no online users", () => {
    expect(renderList([])).toBe("");
  });

  it("renders up to MAX_VISIBLE avatars with initials, user colors, and accessibility attributes", () => {
    const users = [
      makeUser(1, "Swift Diamond", "#dc2626", true),
      makeUser(2, "Bright Ruby", "#1d4ed8"),
      makeUser(3, "Alice", "#047857"),
    ];

    const html = renderList(users);

    expect(html).toContain('role="list"');
    expect(html).toContain('aria-label="Online users"');
    expect(html.match(/role="listitem"/g)).toHaveLength(3);
    expect(html).toContain('aria-label="Swift Diamond (you)"');
    expect(html).toContain('aria-label="Bright Ruby"');
    expect(html).toContain('aria-label="Alice"');
    expect(html).toContain("background-color:#dc2626");
    expect(html).toContain("background-color:#1d4ed8");
    expect(html).toContain("background-color:#047857");
    expect(html).not.toContain(">SD<");
    expect(html).not.toContain(">BR<");
    expect(html).toContain(">AL<");
    expect(html.match(/<svg/g)).toHaveLength(2);
    expect(html).not.toContain('data-slot="avatar-group-count"');

    // Local user appears before remote users in the markup.
    expect(html.indexOf("Swift Diamond (you)")).toBeLessThan(html.indexOf("Bright Ruby"));
  });

  it("caps visible avatars at MAX_VISIBLE and renders +N overflow bubble", () => {
    const users = [
      makeUser(1, "Local User", "#dc2626", true),
      makeUser(2, "User Two", "#1d4ed8"),
      makeUser(3, "User Three", "#047857"),
      makeUser(4, "User Four", "#c2410c"),
      makeUser(5, "User Five", "#7c3aed"),
      makeUser(6, "User Six", "#0e7490"),
    ];

    const html = renderList(users);

    expect(MAX_VISIBLE).toBe(4);
    // 4 visible avatars + 1 overflow bubble = 5 listitems
    expect(html.match(/role="listitem"/g)).toHaveLength(5);
    expect(html).toContain('aria-label="Local User (you)"');
    expect(html).toContain('aria-label="User Four"');
    expect(html).not.toContain('aria-label="User Five"');
    expect(html).toContain('data-slot="avatar-group-count"');
    expect(html).toContain(">+2<");
    expect(html).toContain('aria-label="2 more online users"');
  });

  it("updates rendered output when collaborators join and leave via real Y.Doc + Awareness", () => {
    const room = nextRoomName();
    const local = createClient(room, 100, "Local Gem", "#dc2626");
    const store = createOnlineUsersStore(local.provider.awareness);

    const initialHtml = renderList(store.getSnapshot());
    expect(initialHtml).toContain('aria-label="Local Gem (you)"');
    expect(initialHtml.match(/role="listitem"/g)).toHaveLength(1);

    const peer = createClient(room, 50, "Remote Opal", "#1d4ed8");
    const afterJoinHtml = renderList(store.getSnapshot());
    expect(afterJoinHtml.match(/role="listitem"/g)).toHaveLength(2);
    expect(afterJoinHtml).toContain('aria-label="Remote Opal"');
    // Local user stays first even though its clientId (100) is higher than peer's (50).
    expect(afterJoinHtml.indexOf("Local Gem (you)")).toBeLessThan(afterJoinHtml.indexOf("Remote Opal"));

    peer.provider.awareness.setLocalState(null);
    const afterLeaveHtml = renderList(store.getSnapshot());
    expect(afterLeaveHtml.match(/role="listitem"/g)).toHaveLength(1);
    expect(afterLeaveHtml).not.toContain("Remote Opal");
  });

  it("handles more than 20 users by capping visible avatars and showing the +N overflow count", () => {
    const users = Array.from({ length: 25 }, (_, index) =>
      makeUser(index + 1, `User ${index + 1}`, "#1d4ed8", index === 0),
    );

    const html = renderList(users);

    expect(html.match(/role="listitem"/g)).toHaveLength(MAX_VISIBLE + 1);
    expect(html).toContain('aria-label="User 1 (you)"');
    expect(html).toContain('aria-label="User 4"');
    expect(html).not.toContain('aria-label="User 5"');
    expect(html).toContain(">+21<");
    expect(html).toContain('aria-label="21 more online users"');
  });

  it("computes avatar initials cleanly", () => {
    expect(getAvatarInitials("Swift Diamond")).toBe("SD");
    expect(getAvatarInitials("Alice")).toBe("AL");
    expect(getAvatarInitials("  ")).toBe("?");
  });

  it("renders distinct animal SVG icons for anonymous users instead of initials", () => {
    expect(ANIMAL_ICONS.length).toBeGreaterThanOrEqual(16);

    const users = [
      makeUser(1, DEFAULT_DISPLAY_NAME, "#dc2626", true),
      makeUser(2, DEFAULT_DISPLAY_NAME, "#1d4ed8"),
      makeUser(3, "Alice", "#047857"),
    ];

    const html = renderList(users);

    expect(html).toContain('aria-label="Anonymous (you)"');
    expect(html).toContain('aria-label="Anonymous"');
    expect(html).toContain('aria-label="Alice"');
    expect(html).not.toContain(">AN<");
    expect(html).toContain(">AL<");
    expect(html.match(/<svg/g)).toHaveLength(2);

    // Different clientIds map deterministically to different animal SVGs.
    const icon1 = renderToStaticMarkup(createElement("div", null, getAnonymousAnimalIcon(1)));
    const icon2 = renderToStaticMarkup(createElement("div", null, getAnonymousAnimalIcon(2)));
    expect(icon1).not.toBe(icon2);
    expect(renderToStaticMarkup(createElement("div", null, getAnonymousAnimalIcon(1)))).toBe(icon1);
  });
});
