import { matches } from "@/lib/vlr/matches";
import type { EspumasMap } from "./types";

/** Campanha dos Espumas por mapa, a partir das partidas registradas no VLR dos Espumas. */
export function espumasMapPool(): EspumasMap[] {
  const pool = new Map<string, EspumasMap>();
  for (const match of matches) {
    const index = match.teams.findIndex((team) => team.crest === "espumas");
    if (index < 0) continue;
    for (const map of match.maps) {
      const [ours, theirs] = [map.score[index], map.score[1 - index]];
      const entry = pool.get(map.name) ?? { name: map.name, games: 0, wins: 0, roundsWon: 0, roundsLost: 0 };
      entry.games++; if (ours > theirs) entry.wins++;
      entry.roundsWon += ours; entry.roundsLost += theirs;
      pool.set(map.name, entry);
    }
  }
  return [...pool.values()].sort((a, b) => b.games - a.games);
}
