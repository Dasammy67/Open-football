import type { GameClient } from "./gameData";

export async function signOut(client: GameClient): Promise<void> {
  const { error } = await client.auth.signOut();
  if (error) throw error;
}
