import agents from "@/app/agents.json";
import { tierName } from "./ranks";
import type { EspumasMap, ScoutAgent, ScoutPlayer } from "./types";

export type Role = "Duelista" | "Iniciador" | "Controlador" | "Sentinela";
const AGENTS = new Map(agents.map((agent) => [agent.id, agent]));
export const agentInfo = (id: string) => AGENTS.get(id);
export const agentRole = (id: string) => (AGENTS.get(id)?.role ?? "Flex") as Role | "Flex";

/** Elo médio da line que vai jogar o Premier de Férias 2026/27 (Radiante, Imortal, Ascendente, Diamante, Platina). */
export const ESPUMAS_TIERS = [27, 24, 21, 18, 15];
export const ESPUMAS_AVG_TIER = Math.round(ESPUMAS_TIERS.reduce((a, b) => a + b, 0) / ESPUMAS_TIERS.length);

export type PlayerLine = {
  player: ScoutPlayer; tier: number;
  acs: number; kd: number; adr: number; hs: number; kpr: number;
  fkpr: number; fdpr: number; winRate: number; threat: number;
  main: ScoutAgent | null; mainRole: Role | "Flex"; roles: Array<{ role: Role | "Flex"; games: number }>;
};

export type MapLine = {
  name: string; slug: string;
  them: { games: number; wins: number; players: number };
  us: EspumasMap | null;
  edge: number;
};

export type PlanItem = { tag: string; title: string; text: string };

export type Report = {
  lines: PlayerLine[];
  avgTier: number; maxTier: number; minTier: number;
  matches: number; winRate: number;
  sides: { attack: number | null; defense: number | null };
  maps: MapLine[]; bans: MapLine[]; picks: MapLine[];
  duos: Array<{ a: string; b: string; games: number }>;
  roleCount: Record<string, number>;
  plan: PlanItem[];
};

const ratio = (a: number, b: number) => (b ? a / b : 0);
const pct = (value: number) => `${Math.round(value * 100)}%`;
const dec = (value: number, digits = 2) => value.toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const smooth = (wins: number, games: number) => (wins + 1) / (games + 2);

export function playerLine(player: ScoutPlayer): PlayerLine {
  const tier = player.rank.tierId >= 3 ? player.rank.tierId : player.rank.peakTierId;
  const acs = ratio(player.score, player.rounds);
  const kd = ratio(player.kills, Math.max(1, player.deaths));
  const roles = new Map<Role | "Flex", number>();
  for (const agent of player.agents) roles.set(agentRole(agent.id), (roles.get(agentRole(agent.id)) ?? 0) + agent.games);
  const main = player.agents[0] ?? null;
  // Ameaça: mistura desempenho recente (ACS e K/D) com o elo. Escala aproximada de 0 a 100.
  const threat = player.rounds
    ? Math.min(100, (acs / 260) * 45 + Math.min(kd, 2) / 1.4 * 25 + (tier / 27) * 30)
    : (tier / 27) * 60;
  return {
    player, tier, acs, kd, adr: ratio(player.damage, player.rounds), hs: ratio(player.headshots, player.shots),
    kpr: ratio(player.kills, player.rounds), fkpr: ratio(player.fk, player.rounds), fdpr: ratio(player.fd, player.rounds),
    winRate: ratio(player.wins, player.matches), threat, main, mainRole: main ? agentRole(main.id) : "Flex",
    roles: [...roles.entries()].map(([role, games]) => ({ role, games })).sort((a, b) => b.games - a.games),
  };
}

export function buildReport(players: ScoutPlayer[], espumas: EspumasMap[]): Report {
  const lines = players.map(playerLine).sort((a, b) => b.threat - a.threat);
  const tiers = lines.map((line) => line.tier).filter((tier) => tier >= 3);
  const avgTier = tiers.length ? Math.round(tiers.reduce((a, b) => a + b, 0) / tiers.length) : 0;
  const matches = players.reduce((sum, p) => sum + p.matches, 0);
  const wins = players.reduce((sum, p) => sum + p.wins, 0);
  const attack = players.reduce((acc, p) => [acc[0] + p.sides.attack.won, acc[1] + p.sides.attack.played], [0, 0]);
  const defense = players.reduce((acc, p) => [acc[0] + p.sides.defense.won, acc[1] + p.sides.defense.played], [0, 0]);

  // Mapas: soma das partidas de cada jogador e compara com a campanha dos Espumas.
  const pool = new Map<string, MapLine>();
  const ensure = (name: string) => {
    const entry = pool.get(name) ?? { name, slug: name.toLowerCase().replace(/[^a-z]/g, ""), them: { games: 0, wins: 0, players: 0 }, us: null, edge: 0 };
    pool.set(name, entry); return entry;
  };
  for (const player of players) for (const map of player.maps) {
    const entry = ensure(map.name);
    entry.them.games += map.games; entry.them.wins += map.wins; entry.them.players++;
  }
  for (const map of espumas) ensure(map.name).us = map;
  const maps = [...pool.values()].map((map) => {
    const ours = map.us ? smooth(map.us.wins, map.us.games) : 0.5;
    const theirs = smooth(map.them.wins, map.them.games);
    // Conforto deles cresce com o volume de jogos no mapa.
    const comfort = Math.log2(1 + map.them.games) / 4;
    return { ...map, edge: ours - theirs - comfort * (theirs - 0.35) };
  }).sort((a, b) => b.them.games - a.them.games || a.name.localeCompare(b.name));
  const ranked = [...maps].sort((a, b) => a.edge - b.edge);
  const bans = ranked.filter((map) => map.them.games >= 2).slice(0, 2);
  const picks = [...ranked].reverse().filter((map) => !bans.includes(map) && (map.us?.games ?? 0) > 0).slice(0, 2);

  // Duplas que jogam na mesma party.
  const byPuuid = new Map(players.map((p) => [p.puuid, p]));
  const duoMap = new Map<string, { a: string; b: string; games: number }>();
  for (const player of players) for (const mate of player.partyMates) {
    if (!byPuuid.has(mate.puuid)) continue;
    const key = [player.puuid, mate.puuid].sort().join(":");
    if (!duoMap.has(key)) duoMap.set(key, { a: player.name, b: byPuuid.get(mate.puuid)!.name, games: mate.games });
  }
  const duos = [...duoMap.values()].filter((duo) => duo.games >= 2).sort((a, b) => b.games - a.games);

  const roleCount: Record<string, number> = {};
  for (const line of lines) roleCount[line.mainRole] = (roleCount[line.mainRole] ?? 0) + 1;

  const report: Report = {
    lines, avgTier, maxTier: Math.max(0, ...tiers), minTier: tiers.length ? Math.min(...tiers) : 0,
    matches, winRate: ratio(wins, matches),
    sides: { attack: attack[1] ? attack[0] / attack[1] : null, defense: defense[1] ? defense[0] / defense[1] : null },
    maps, bans, picks, duos, roleCount, plan: [],
  };
  report.plan = gamePlan(report);
  return report;
}

function gamePlan(report: Report): PlanItem[] {
  const plan: PlanItem[] = [];
  const { lines } = report;
  const active = lines.filter((line) => line.player.rounds > 0);
  if (!lines.length) return plan;

  const gap = report.avgTier - ESPUMAS_AVG_TIER;
  plan.push({
    tag: "Elo", title: gap >= 2 ? "Time acima do nosso no papel" : gap <= -2 ? "Somos favoritos no papel" : "Confronto equilibrado no papel",
    text: `Elo médio deles: ${tierName(report.avgTier)} (do ${tierName(report.minTier)} ao ${tierName(report.maxTier)}). O nosso: ${tierName(ESPUMAS_AVG_TIER)}. `
      + (gap >= 2 ? "Joguem com disciplina: utilidade completa, trade sempre e nada de duelo seco."
        : gap <= -2 ? "Imponham o ritmo cedo, mas sem relaxar: time de elo menor costuma apostar em rush e jogada surpresa."
          : "Quem errar menos ganha. Comunicação e economia vão decidir."),
  });

  const star = active[0];
  if (star) plan.push({
    tag: "Ameaça", title: `${star.player.name} é quem carrega`,
    text: `${star.player.rank.current ?? tierName(star.tier)}, ${Math.round(star.acs)} de ACS e K/D ${dec(star.kd)} nas últimas ${star.player.matches} competitivas${star.main ? `, principalmente de ${star.main.name}` : ""}. Descubram onde ele está cedo, não deem duelo isolado e troquem a kill sempre em dupla.`,
  });

  const entry = [...active].sort((a, b) => b.fkpr - a.fkpr)[0];
  if (entry && entry.fkpr >= 0.1) {
    const net = entry.player.fk - entry.player.fd;
    plan.push({
      tag: "Entrada", title: `${entry.player.name} abre os rounds`,
      text: `${entry.player.fk} first kills e ${entry.player.fd} first deaths em ${entry.player.rounds} rounds. `
        + (net >= 0 ? "Ganha mais do que perde: na defesa, joguem com crossfire e guardem utilidade para a entrada dele."
          : "Entra muito, mas morre primeiro com frequência: segurem ângulos fora do padrão e punam a entrada."),
    });
  }

  const weak = active.at(-1);
  if (weak && active.length >= 3) plan.push({
    tag: "Alvo", title: `Pressionem o lado do ${weak.player.name}`,
    text: `É o elo mais vulnerável no recorte (${weak.player.rank.current ?? tierName(weak.tier)}, K/D ${dec(weak.kd)}, ${Math.round(weak.acs)} de ACS). Descubram o site que ele segura e forcem as execuções por lá.`,
  });

  const { attack, defense } = report.sides;
  if (attack !== null && defense !== null && Math.abs(attack - defense) >= 0.06) {
    const strongerAttack = attack > defense;
    plan.push({
      tag: "Lados", title: strongerAttack ? "Melhores no ataque" : "Melhores na defesa",
      text: `Ganham ${pct(attack)} dos rounds de ataque e ${pct(defense)} dos de defesa. `
        + (strongerAttack ? "Se tiverem a escolha de lado, comecem na defesa para segurar o lado forte deles no primeiro tempo. Caprichem no retake."
          : "Se tiverem a escolha de lado, comecem no ataque contra a defesa mais fraca deles. No ataque, joguem default lento e executem com utilidade completa."),
    });
  }

  const aim = [...active].sort((a, b) => b.hs - a.hs)[0];
  if (aim && aim.hs >= 0.24) plan.push({
    tag: "Mira", title: `${aim.player.name} mira na cabeça`,
    text: `${pct(aim.hs)} de headshot. Evitem segurar ângulo parado na altura da cabeça: usem utilidade para tirar a visão dele antes do duelo.`,
  });

  const roles = report.roleCount;
  if (!roles.Controlador) plan.push({ tag: "Comp", title: "Sem smoker fixo", text: "Nenhum main joga de controlador. Esperem smokes improvisadas ou tardias: executem rápido em sites abertos e explorem os retakes sem visão bloqueada." });
  if ((roles.Duelista ?? 0) >= 2) plan.push({ tag: "Comp", title: "Time agressivo", text: `${roles.Duelista} jogadores têm duelista como principal. Esperem push e entradas rápidas: segurem crossfire, joguem para o retake e deixem eles se cansarem.` });
  if (!roles.Iniciador) plan.push({ tag: "Comp", title: "Pouca informação", text: "Ninguém joga de iniciador como principal. Fakes, lurks e rotações tardias tendem a funcionar." });
  if (!roles.Sentinela) plan.push({ tag: "Comp", title: "Flanco desprotegido", text: "Sem sentinela fixo: o lurk pelo flanco tem espaço e o pós-plant deles é mais frágil." });

  if (report.duos[0]) plan.push({
    tag: "Entrosamento", title: `${report.duos[0].a} e ${report.duos[0].b} jogam juntos`,
    text: `Jogaram ${report.duos[0].games} das últimas partidas na mesma party. Esperem jogadas coordenadas da dupla; separar os dois com utilidade quebra o entrosamento.`,
  });

  if (report.bans.length || report.picks.length) plan.push({
    tag: "Veto", title: "Mapas",
    text: [
      report.bans.length ? `Banir ${report.bans.map((map) => map.name).join(" e ")} (onde eles mais jogam e vencem).` : "",
      report.picks.length ? `Puxar para ${report.picks.map((map) => map.name).join(" ou ")} (nosso histórico é melhor que o deles).` : "",
    ].filter(Boolean).join(" "),
  });
  return plan;
}

export const format = { pct, dec };
