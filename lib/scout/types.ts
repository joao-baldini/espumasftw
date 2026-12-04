export type SideRecord = { won: number; played: number };

export type ScoutAgent = { id: string; name: string; games: number; wins: number; kills: number; deaths: number; score: number; rounds: number; kast: number };
export type ScoutMap = { name: string; games: number; wins: number; roundsWon: number; roundsLost: number };
export type ScoutMate = { puuid: string; name: string; tag: string; games: number };
export type ScoutRecent = {
  matchId: string; date: string; map: string; agent: string; agentId: string; won: boolean;
  score: [number, number]; kills: number; deaths: number; assists: number; acs: number; kast: number;
};

export type ScoutRank = {
  current: string | null; tierId: number; rr: number | null; elo: number | null;
  peak: string | null; peakTierId: number;
};

export type ScoutPlayer = {
  riotId: string; name: string; tag: string; puuid: string; region: string; level: number;
  rank: ScoutRank;
  matches: number; wins: number; rounds: number;
  kills: number; deaths: number; assists: number; score: number; damage: number;
  headshots: number; shots: number; fk: number; fd: number; kast: number;
  sides: { attack: SideRecord; defense: SideRecord };
  agents: ScoutAgent[]; maps: ScoutMap[]; partyMates: ScoutMate[]; recent: ScoutRecent[];
  fetchedAt: string;
};

export type ScoutResult =
  | { status: "ok"; player: ScoutPlayer }
  | { status: "not_found" | "private" | "error"; riotId: string; message: string }
  | { status: "rate_limited"; riotId: string; message: string; retryAfter: number };

export type EspumasMap = { name: string; games: number; wins: number; roundsWon: number; roundsLost: number };
