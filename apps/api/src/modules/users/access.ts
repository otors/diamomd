export function canCreateTreasure(viewerId: string | null, ownerId: string): boolean {
  return viewerId === ownerId;
}
