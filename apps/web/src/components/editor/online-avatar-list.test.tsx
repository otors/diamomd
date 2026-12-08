import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { WebsocketProvider } from "y-websocket";
import * as Y from "yjs";
import { getGemIcon } from "@/components/icons/gems";
import { createOnlineUsersStore, type OnlineUser } from "@/lib/collab/online-users";
import { GEM_NAMES } from "@/lib/collab/user-identity";
import { MAX_VISIBLE, OnlineAvatarListView } from "./online-avatar-list";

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

  it("renders up to MAX_VISIBLE avatars with gem icons, user colors, and accessibility attributes", () => {
    const users = [
      makeUser(1, "Swift Diamond", "#dc2626", true),
      makeUser(2, "Bright Ruby", "#1d4ed8"),
      makeUser(3, "Serene Pearl", "#047857"),
    ];

    const html = renderList(users);

    expect(html).toContain('role="list"');
    expect(html).toContain('aria-label="Online users"');
    expect(html.match(/role="listitem"/g)).toHaveLength(3);
    expect(html).toContain('aria-label="Swift Diamond (you)"');
    expect(html).toContain('aria-label="Bright Ruby"');
    expect(html).toContain('aria-label="Serene Pearl"');
    expect(html).toContain("background-color:#dc2626");
    expect(html).toContain("background-color:#1d4ed8");
    expect(html).toContain("background-color:#047857");
    expect(html).toContain('data-gem="diamond"');
    expect(html).toContain('data-gem="ruby"');
    expect(html).toContain('data-gem="pearl"');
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

  it("matches every gem name 1-to-1 regardless of adjective and falls back deterministically by name", () => {
    const dedicatedGems = [
      "Diamond",
      "Amethyst",
      "Sapphire",
      "Emerald",
      "Ruby",
      "Opal",
      "Topaz",
      "Quartz",
      "Tourmaline",
      "Jade",
      "Onyx",
      "Agate",
      "Citrine",
      "Beryl",
      "Pearl",
      "Zircon",
    ];
    for (const gemName of dedicatedGems) {
      expect(getGemIcon(`Fearless ${gemName}`).id).toBe(gemName.toLowerCase());
      expect(getGemIcon(`Fearless ${gemName} #2`).id).toBe(gemName.toLowerCase());
    }

    // Gems without a dedicated icon still resolve consistently for the same name across calls.
    expect(GEM_NAMES).toContain("Garnet");
    expect(getGemIcon("Fearless Garnet").id).toBe(getGemIcon("Fearless Garnet").id);
    expect(getGemIcon("Fearless Garnet #2").id).toBe(getGemIcon("Fearless Garnet #2").id);
    expect(getGemIcon("Anonymous").id).toBe(getGemIcon("Anonymous").id);
  });

  it("renders the matching gem icon for the user's gem name even when multiple users share the same name", () => {
    const users = [
      makeUser(1, "Fearless Quartz", "#dc2626", true),
      makeUser(2, "Bright Quartz", "#1d4ed8"),
      makeUser(3, "Cosmic Onyx", "#047857"),
    ];

    const html = renderList(users);
    const renderedGems = Array.from(html.matchAll(/data-gem="([^"]+)"/g), (match) => match[1]);

    expect(renderedGems).toEqual(["quartz", "quartz", "onyx"]);
  });
});
