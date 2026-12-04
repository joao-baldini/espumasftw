import { translateTier } from "./ranks";
import type { ScoutAgent, ScoutMap, ScoutPlayer, ScoutResult } from "./types";

// Cliente da HenrikDev API (dados públicos de VALORANT). Só roda no servidor: a chave nunca vai para o navegador.
const BASE = "https://api.henrikdev.xyz/valorant";
const MATCHES = 10;
const TTL = 15 * 60 * 1000;
// v2: inclui KAST.
const cache = new Map<string, { at: number; result: ScoutResult }>();

class HenrikError extends Error {
  constructor(public status: number, message: string, public retryAfter = 60) { super(message); }
}

async function henrik<T>(path: string, key: string): Promise<T> {
  const response = await fetch(`${BASE}${path}`, { headers: { Authorization: key, Accept: "application/json" }, cache: "no-store" });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { errors?: Array<{ message?: string }> } | null;
    const reset = Number(response.headers.get("x-ratelimit-reset") ?? response.headers.get("retry-after"));
    throw new HenrikError(response.status, body?.errors?.[0]?.message ?? response.statusText, Number.isFinite(reset) && reset > 0 ? reset : 60);
  }
  return (await response.json() as { data: T }).data;
}

export function parseRiotId(value: string): { name: string; tag: string } | null {
  const [name, tag, ...rest] = value.trim().split("#");
  if (!name?.trim() || !tag?.trim() || rest.length) return null;
  return { name: name.trim(), tag: tag.trim() };
}

type Account = { puuid: string; region: string; account_level: number; name: string; tag: string };
type Mmr = {
  current?: { tier?: { id: number; name: string }; rr?: number; elo?: number };
  peak?: { tier?: { id: number; name: string } };
};
type Team = { team_id: string; won: boolean; rounds: { won: number; lost: number } };
type MatchPlayer = {
  puuid: string; name: string; tag: string; team_id: string; party_id: string;
  agent: { id: string; name: string };
  stats: { score: number; kills: number; deaths: number; assists: number; headshots: number; bodyshots: number; legshots: number; damage: { dealt: number } };
};
type Match = {
  metadata: { match_id: string; map: { name: string }; started_at: string; is_completed: boolean };
  players: MatchPlayer[]; teams: Team[];
  rounds: Array<{ winning_team: string; winning_team_role: "Attacker" | "Defender" }>;
  kills: Array<{ round: number; time_in_round_in_ms: number; killer: { puuid: string; team: string }; victim: { puuid: string }; assistants?: Array<{ puuid: string }> }>;
};

const seg = encodeURIComponent;

export async function scoutPlayer(riotId: string, key: string): Promise<ScoutResult> {
  const parsed = parseRiotId(riotId);
  if (!parsed) return { status: "error", riotId, message: "Use o formato Nome#TAG." };
  const cacheKey = `${parsed.name}#${parsed.tag}`.toLowerCase();
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < TTL) return hit.result;

  let result: ScoutResult;
  try {
    result = await fetchPlayer(parsed.name, parsed.tag, key);
  } catch (error) {
    if (error instanceof HenrikError) {
      if (error.status === 429) return { status: "rate_limited", riotId, message: "Limite da API atingido. Tentando de novo em instantes.", retryAfter: error.retryAfter };
      if (error.status === 404) result = { status: "not_found", riotId, message: "Conta não encontrada. Confira o nome e a tag." };
      else if (error.status === 401) return { status: "error", riotId, message: "A HenrikDev recusou a chave do servidor (401). Confira HENRIKDEV_API_KEY na Vercel e faça um redeploy." };
      else if (error.status === 403 || /private/i.test(error.message)) result = { status: "private", riotId, message: "Perfil privado: fica fora da análise." };
      else return { status: "error", riotId, message: `A API respondeu ${error.status}: ${error.message}` };
    } else {
      return { status: "error", riotId, message: "Não foi possível falar com a API agora." };
    }
  }
  cache.set(cacheKey, { at: Date.now(), result });
  return result;
}

async function fetchPlayer(name: string, tag: string, key: string): Promise<ScoutResult> {
  const account = await henrik<Account>(`/v2/account/${seg(name)}/${seg(tag)}`, key);
  const region = account.region || "br";
  const [mmr, matches] = await Promise.all([
    henrik<Mmr>(`/v3/mmr/${region}/pc/${seg(account.name)}/${seg(account.tag)}`, key).catch((error) => {
      if (error instanceof HenrikError && error.status === 429) throw error;
      return null;
    }),
    henrik<Match[]>(`/v4/matches/${region}/pc/${seg(account.name)}/${seg(account.tag)}?mode=competitive&size=${MATCHES}`, key).catch((error) => {
      if (error instanceof HenrikError && error.status === 429) throw error;
      return [] as Match[];
    }),
  ]);
  return { status: "ok", player: summarize(account, mmr, matches) };
}

function summarize(account: Account, mmr: Mmr | null, matches: Match[]): ScoutPlayer {
  const player: ScoutPlayer = {
    riotId: `${account.name}#${account.tag}`, name: account.name, tag: account.tag, puuid: account.puuid,
    region: account.region, level: account.account_level,
    rank: {
      current: translateTier(mmr?.current?.tier?.name), tierId: mmr?.current?.tier?.id ?? 0,
      rr: mmr?.current?.rr ?? null, elo: mmr?.current?.elo ?? null,
      peak: translateTier(mmr?.peak?.tier?.name), peakTierId: mmr?.peak?.tier?.id ?? 0,
    },
    matches: 0, wins: 0, rounds: 0, kills: 0, deaths: 0, assists: 0, score: 0, damage: 0,
    headshots: 0, shots: 0, fk: 0, fd: 0, kast: 0,
    sides: { attack: { won: 0, played: 0 }, defense: { won: 0, played: 0 } },
    agents: [], maps: [], partyMates: [], recent: [], fetchedAt: new Date().toISOString(),
  };
  const agents = new Map<string, ScoutAgent>();
  const maps = new Map<string, ScoutMap>();
  const mates = new Map<string, ScoutPlayer["partyMates"][number]>();

  for (const match of matches) {
    const me = match.players.find((entry) => entry.puuid === account.puuid);
    if (!me || !match.metadata.is_completed || !match.rounds.length) continue;
    const team = match.teams.find((entry) => entry.team_id === me.team_id);
    if (!team) continue;
    const rounds = match.rounds.length;
    const s = me.stats;
    player.matches++; if (team.won) player.wins++;
    player.rounds += rounds; player.kills += s.kills; player.deaths += s.deaths; player.assists += s.assists;
    player.score += s.score; player.damage += s.damage.dealt;
    player.headshots += s.headshots; player.shots += s.headshots + s.bodyshots + s.legshots;

    // Primeira kill e primeira morte de cada round.
    const firsts = new Map<number, Match["kills"][number]>();
    for (const kill of match.kills) {
      const current = firsts.get(kill.round);
      if (!current || kill.time_in_round_in_ms < current.time_in_round_in_ms) firsts.set(kill.round, kill);
    }
    for (const kill of firsts.values()) {
      if (kill.killer.puuid === me.puuid) player.fk++;
      if (kill.victim.puuid === me.puuid) player.fd++;
    }
    // Lado em cada round: quem venceu tinha o papel `winning_team_role`.
    for (const round of match.rounds) {
      const won = round.winning_team === me.team_id;
      const role = won ? round.winning_team_role : round.winning_team_role === "Attacker" ? "Defender" : "Attacker";
      const side = role === "Attacker" ? player.sides.attack : player.sides.defense;
      side.played++; if (won) side.won++;
    }

    // KAST: rounds com kill, assistência, sobrevivência ou morte trocada por um aliado em até 5 segundos.
    let kastRounds = 0;
    for (let round = 0; round < rounds; round++) {
      const roundKills = match.kills.filter((kill) => kill.round === round);
      const death = roundKills.find((kill) => kill.victim.puuid === me.puuid);
      const counted = !death
        || roundKills.some((kill) => kill.killer.puuid === me.puuid || kill.assistants?.some((mate) => mate.puuid === me.puuid))
        || roundKills.some((kill) => kill.victim.puuid === death.killer.puuid && kill.killer.team === me.team_id
          && kill.time_in_round_in_ms >= death.time_in_round_in_ms && kill.time_in_round_in_ms - death.time_in_round_in_ms <= 5000);
      if (counted) kastRounds++;
    }
    player.kast += kastRounds;

    const agent = agents.get(me.agent.id) ?? { id: me.agent.id, name: me.agent.name, games: 0, wins: 0, kills: 0, deaths: 0, score: 0, rounds: 0, kast: 0 };
    agent.games++; if (team.won) agent.wins++;
    agent.kills += s.kills; agent.deaths += s.deaths; agent.score += s.score; agent.rounds += rounds; agent.kast += kastRounds;
    agents.set(agent.id, agent);

    const mapName = match.metadata.map.name;
    const map = maps.get(mapName) ?? { name: mapName, games: 0, wins: 0, roundsWon: 0, roundsLost: 0 };
    map.games++; if (team.won) map.wins++;
    map.roundsWon += team.rounds.won; map.roundsLost += team.rounds.lost;
    maps.set(mapName, map);

    for (const mate of match.players) {
      if (mate.puuid === me.puuid || mate.party_id !== me.party_id) continue;
      const entry = mates.get(mate.puuid) ?? { puuid: mate.puuid, name: mate.name, tag: mate.tag, games: 0 };
      entry.games++; mates.set(mate.puuid, entry);
    }

    player.recent.push({
      matchId: match.metadata.match_id, date: match.metadata.started_at, map: mapName,
      agent: me.agent.name, agentId: me.agent.id, won: team.won, score: [team.rounds.won, team.rounds.lost],
      kills: s.kills, deaths: s.deaths, assists: s.assists, acs: Math.round(s.score / rounds), kast: kastRounds / rounds,
    });
  }

  player.agents = [...agents.values()].sort((a, b) => b.games - a.games || b.score / b.rounds - a.score / a.rounds);
  player.maps = [...maps.values()].sort((a, b) => b.games - a.games);
  player.partyMates = [...mates.values()].sort((a, b) => b.games - a.games);
  return player;
}
