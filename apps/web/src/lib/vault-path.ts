export const DEFAULT_NOTE = "Welcome";

/** Splits "vault/sub/path" into the vault name and the path inside it. */
export function splitVaultPath(splat = "") {
  const slashIndex = splat.indexOf("/");
  if (slashIndex === -1) return { root: splat, subPath: "" };
  return { root: splat.slice(0, slashIndex), subPath: splat.slice(slashIndex + 1) };
}

export function noteTitle(splat?: string) {
  return splat?.split("/").filter(Boolean).at(-1) ?? "Untitled";
}
