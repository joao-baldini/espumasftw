"use client";
/* eslint-disable @next/next/no-img-element -- ícones pequenos e externos (elos) */

import { useEffect, useMemo, useRef, useState } from "react";
import { agentInfo, buildReport, ESPUMAS_AVG_TIER, format, type PlanItem, type PlayerLine, type Report } from "@/lib/scout/report";
import { tierColor, tierIcon, tierName } from "@/lib/scout/ranks";
import type { EspumasMap, ScoutPlayer, ScoutResult } from "@/lib/scout/types";
import styles from "./scout.module.css";

type Slot = { id: string; state: "idle" | "loading" | "waiting" | "done" | "skipped" | "failed"; message?: string; player?: ScoutPlayer };
const SLOTS = 5;
const STORAGE = "espumas:scout";
const MAP_THUMBS = new Set(["abyss", "ascent", "bind", "corrode", "haven", "lotus", "split", "summit", "sunset"]);
const { pct, dec } = format;
const int = (value: number) => Math.round(value).toLocaleString("pt-BR");
const PLAN_LABEL = { elo: "Elo", ameaca: "Ameaça", alvo: "Alvo", veto: "Veto" } as const;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function ScoutApp({ espumas }: { espumas: EspumasMap[] }) {
  const [team, setTeam] = useState("");
  const [ids, setIds] = useState<string[]>(Array(SLOTS).fill(""));
  const [slots, setSlots] = useState<Slot[]>([]);
  const [running, setRunning] = useState(false);
  const runId = useRef(0);
  const autoStarted = useRef(false);

  // Link compartilhável (?time=...&ids=a#1,b#2) ou a última análise deste navegador.
  useEffect(() => {
    // Lê a URL e o armazenamento local depois da hidratação, para o HTML do servidor bater com o do navegador.
    const timer = setTimeout(() => {
      const params = new URLSearchParams(window.location.search);
      const shared = params.get("ids")?.split(",").filter(Boolean);
      let saved: { team?: string; ids?: string[] } | null = null;
      try { saved = JSON.parse(localStorage.getItem(STORAGE) ?? "null"); } catch { /* sem armazenamento */ }
      const initial = shared?.length ? shared : saved?.ids;
      const initialTeam = shared?.length ? params.get("time") ?? "" : saved?.team ?? "";
      if (initial?.length) setIds([...initial, ...Array(SLOTS).fill("")].slice(0, SLOTS));
      setTeam(initialTeam);
      if (shared?.length && !autoStarted.current) { autoStarted.current = true; void analyze(shared, initialTeam); }
    }, 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function analyze(list = ids, teamName = team) {
    const riotIds = list.map((id) => id.trim()).filter(Boolean);
    if (!riotIds.length) return;
    const run = ++runId.current;
    setRunning(true);
    try { localStorage.setItem(STORAGE, JSON.stringify({ team: teamName, ids: riotIds })); } catch { /* ok */ }
    const url = new URL(window.location.href);
    url.searchParams.set("ids", riotIds.join(","));
    if (teamName.trim()) url.searchParams.set("time", teamName.trim()); else url.searchParams.delete("time");
    window.history.replaceState(null, "", url);

    const next: Slot[] = riotIds.map((id) => ({ id, state: "idle" }));
    setSlots([...next]);
    const update = (index: number, slot: Partial<Slot>) => {
      if (run !== runId.current) return;
      next[index] = { ...next[index], ...slot };
      setSlots([...next]);
    };
    // Um jogador por vez para respeitar o limite da API (30 requisições por minuto).
    for (let i = 0; i < riotIds.length; i++) {
      for (let attempt = 0; attempt < 3; attempt++) {
        if (run !== runId.current) return;
        update(i, { state: "loading", message: undefined });
        let result: ScoutResult;
        try {
          const response = await fetch(`/api/scout?riotId=${encodeURIComponent(riotIds[i])}`);
          result = await response.json();
        } catch {
          result = { status: "error", riotId: riotIds[i], message: "Falha de conexão." };
        }
        if (result.status === "rate_limited") {
          update(i, { state: "waiting", message: `Limite da API: aguardando ${result.retryAfter}s` });
          await wait(result.retryAfter * 1000 + 500);
          continue;
        }
        if (result.status === "ok") update(i, { state: "done", player: result.player });
        else update(i, { state: result.status === "error" ? "failed" : "skipped", message: result.message });
        break;
      }
      if (next[i].state === "waiting") update(i, { state: "failed", message: "A API continuou limitando. Tente de novo em 1 minuto." });
    }
    if (run === runId.current) setRunning(false);
  }

  const players = slots.flatMap((slot) => slot.player ? [slot.player] : []);
  const finished = slots.length > 0 && !running;
  const report = useMemo(() => finished && players.length ? buildReport(players, espumas) : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [finished, slots, espumas]);

  function onPaste(index: number, text: string) {
    const parts = text.split(/[\n,;]+/).map((part) => part.trim()).filter((part) => part.includes("#"));
    if (parts.length < 2) return false;
    setIds((current) => { const copy = [...current]; parts.forEach((part, j) => { if (index + j < SLOTS) copy[index + j] = part; }); return copy; });
    return true;
  }

  return <main className={styles.main}>
    <section className={styles.hero}>
      <div className="section-kicker"><span className="pink-line" />SCOUTING <span className="kicker-slash">/</span> PREMIER DE FÉRIAS 2026/27</div>
      <h1>Análise de adversários</h1>
      <p>Coloque o Riot ID dos cinco adversários. O relatório traz elo, agentes, stats das últimas competitivas, mapas e um plano de jogo contra eles. Perfis privados ficam fora da conta.</p>
    </section>

    <form className={styles.form} onSubmit={(event) => { event.preventDefault(); void analyze(); }}>
      <label className={styles.teamField}>
        <span>Time adversário</span>
        <input value={team} onChange={(event) => setTeam(event.target.value)} placeholder="Ex.: Os Maga las" maxLength={40} />
      </label>
      <div className={styles.idGrid}>
        {ids.map((id, index) => <label key={index} className={styles.idField}>
          <span>Jogador {index + 1}</span>
          <input value={id} placeholder="Nome#TAG" maxLength={40} autoComplete="off" spellCheck={false}
            onChange={(event) => setIds((current) => current.map((value, j) => j === index ? event.target.value : value))}
            onPaste={(event) => { if (onPaste(index, event.clipboardData.getData("text"))) event.preventDefault(); }} />
        </label>)}
      </div>
      <div className={styles.formBottom}>
        <small>Dica: cole uma lista com os cinco IDs no primeiro campo. Cada jogador leva alguns segundos.</small>
        <button type="submit" disabled={running || !ids.some((id) => id.includes("#"))}>{running ? "Analisando…" : "Gerar relatório"}</button>
      </div>
    </form>

    {slots.length > 0 && <ol className={styles.progress} aria-live="polite">
      {slots.map((slot) => <li key={slot.id} data-state={slot.state}>
        <span className={styles.dot} />
        <strong>{slot.player?.riotId ?? slot.id}</strong>
        <small>{slot.state === "done" ? `${slot.player!.matches} competitivas lidas` : slot.state === "loading" ? "buscando…" : slot.state === "idle" ? "na fila" : slot.message}</small>
      </li>)}
    </ol>}

    {report && <ReportView report={report} team={team.trim() || "Adversário"} excluded={slots.filter((slot) => slot.state === "skipped" || slot.state === "failed")} />}
    {finished && !players.length && <p className={styles.empty}>Nenhum perfil pôde ser lido. Confira os Riot IDs e tente de novo.</p>}
  </main>;
}

function ReportView({ report, team, excluded }: { report: Report; team: string; excluded: Slot[] }) {
  return <div className={styles.report}>
    <section className={styles.summary}>
      <div className={styles.summaryTeam}>
        <span className="eyebrow">Relatório de scouting</span>
        <h2>{team}</h2>
        <small>{report.lines.length} de {report.lines.length + excluded.length} jogadores analisados · {report.matches} partidas competitivas</small>
      </div>
      <Stat label="Elo médio" tier={report.avgTier} value={tierName(report.avgTier)} />
      <Stat label="Maior elo" tier={report.maxTier} value={tierName(report.maxTier)} />
      <Stat label="Nosso elo médio" tier={ESPUMAS_AVG_TIER} value={tierName(ESPUMAS_AVG_TIER)} />
      <Stat label="Vitórias recentes" value={pct(report.winRate)} />
    </section>
    {excluded.length > 0 && <p className={styles.excluded}>Fora da análise: {excluded.map((slot) => `${slot.id} (${slot.message})`).join(" · ")}</p>}

    <section className={styles.block}>
      <header><span className="eyebrow">Jogadores</span><h3>Ordenados por nível de ameaça</h3></header>
      <div className={styles.players}>{report.lines.map((line, index) => <PlayerCard key={line.player.puuid} line={line} rank={index} total={report.lines.length} />)}</div>
    </section>

    <div className={styles.twoCols}>
      <section className={styles.block}>
        <header><span className="eyebrow">Composição provável</span><h3>Agente principal de cada um</h3></header>
        <div className={styles.comp}>
          {report.lines.map((line) => {
            const info = line.main ? agentInfo(line.main.id) : undefined;
            return <div key={line.player.puuid}>
              {info ? <img src={info.icon} alt="" /> : <span className={styles.noAgent}>?</span>}
              <strong>{line.main?.name ?? "—"}</strong>
              <small>{line.mainRole} · {line.player.name}</small>
            </div>;
          })}
        </div>
        <SideBars attack={report.sides.attack} defense={report.sides.defense} />
      </section>
      <section className={styles.block}>
        <header><span className="eyebrow">Mapas</span><h3>Veto sugerido</h3></header>
        <div className={styles.veto}>
          {report.bans.map((map) => <MapCard key={`b-${map.name}`} map={map} kind="Banir" />)}
          {report.picks.map((map) => <MapCard key={`p-${map.name}`} map={map} kind="Escolher" />)}
          {!report.bans.length && !report.picks.length && <p className={styles.muted}>Ainda não há partidas suficientes para sugerir um veto.</p>}
        </div>
        <table className={styles.mapTable}>
          <thead><tr><th>Mapa</th><th>Eles</th><th>Nós</th></tr></thead>
          <tbody>{report.maps.map((map) => <tr key={map.name}>
            <td>{map.name}</td>
            <td>{map.them.games ? <>{map.them.wins}V {map.them.games - map.them.wins}D <small>{pct(map.them.wins / map.them.games)}</small></> : <small>não jogaram</small>}</td>
            <td>{map.us ? <>{map.us.wins}V {map.us.games - map.us.wins}D <small>{pct(map.us.wins / map.us.games)}</small></> : <small>sem registro</small>}</td>
          </tr>)}</tbody>
        </table>
      </section>
    </div>
    <GamePlan plan={report.plan} />
    <p className={styles.source}>Dados das últimas 10 competitivas de cada jogador via HenrikDev API, lidos em {report.lines[0] ? new Date(report.lines[0].player.fetchedAt).toLocaleString("pt-BR") : "—"}. A campanha dos Espumas vem do VLR dos Espumas.</p>
  </div>;
}

function Stat({ label, value, tier }: { label: string; value: string; tier?: number }) {
  const icon = tier ? tierIcon(tier) : null;
  return <div className={styles.stat} style={tier ? { ["--tier" as string]: tierColor(tier) } : undefined}>
    {icon && <img src={icon} alt="" />}
    <span><small>{label}</small><strong>{value}</strong></span>
  </div>;
}

function PlayerCard({ line, rank, total }: { line: PlayerLine; rank: number; total: number }) {
  const { player } = line;
  const icon = tierIcon(line.tier);
  const badge = rank === 0 ? "Ameaça principal" : rank === total - 1 && total >= 3 ? "Elo mais vulnerável" : null;
  return <article className={styles.player} style={{ ["--tier" as string]: tierColor(line.tier) }}>
    <header>
      {icon ? <img className={styles.rankIcon} src={icon} alt="" /> : <span className={styles.rankIcon} />}
      <div>
        <strong>{player.name}<small>#{player.tag}</small></strong>
        <span>{player.rank.current ?? "Sem rank atual"}{player.rank.rr !== null && player.rank.current ? ` · ${player.rank.rr} RR` : ""}</span>
        <small>Pico: {player.rank.peak ?? "—"} · Nível {player.level}</small>
      </div>
      <div className={styles.threat} title="Nível de ameaça (desempenho recente + elo)"><b>{Math.round(line.threat)}</b><small>ameaça</small></div>
    </header>
    {badge && <span className={rank === 0 ? styles.badgeHot : styles.badgeCold}>{badge}</span>}
    {player.rounds ? <>
      <dl className={styles.numbers}>
        <div><dt>Score</dt><dd>{int(line.avgScore)}</dd></div>
        <div><dt>K/D</dt><dd>{dec(line.kd)}</dd></div>
        <div><dt>ADR</dt><dd>{Math.round(line.adr)}</dd></div>
        <div><dt>HS%</dt><dd>{pct(line.hs)}</dd></div>
        <div><dt>FK/FD</dt><dd>{player.fk}/{player.fd}</dd></div>
        <div><dt>Vitórias</dt><dd>{player.wins}/{player.matches}</dd></div>
      </dl>
      <ul className={styles.agents}>
        {player.agents.slice(0, 4).map((agent) => {
          const info = agentInfo(agent.id);
          return <li key={agent.id}>
            {info && <img src={info.icon} alt="" />}
            <span className={styles.agentName}><strong>{agent.name}</strong><small>{agent.games} {agent.games === 1 ? "partida" : "partidas"} · {agent.wins}V</small></span>
            <span className={styles.agentStat}><small>Score</small><b>{int(agent.score / agent.games)}</b></span>
            <span className={styles.agentStat}><small>K/D</small><b>{dec(agent.kills / Math.max(1, agent.deaths))}</b></span>
          </li>;
        })}
      </ul>
      <div className={styles.recent} aria-label="Últimas partidas">
        {player.recent.map((match) => <span key={match.matchId} data-won={match.won} title={`${match.map} · ${match.agent} · ${match.score[0]}-${match.score[1]} · ${match.kills}/${match.deaths}/${match.assists} · score ${int(match.points)}`} />)}
      </div>
    </> : <p className={styles.muted}>Sem competitivas recentes para analisar. Entrou só pelo elo.</p>}
  </article>;
}

function SideBars({ attack, defense }: { attack: number | null; defense: number | null }) {
  if (attack === null || defense === null) return null;
  return <div className={styles.sides}>
    {[["Ataque", attack], ["Defesa", defense]].map(([label, value]) => <div key={label as string}>
      <span>{label} <b>{pct(value as number)}</b></span>
      <i><em style={{ width: pct(value as number) }} /></i>
    </div>)}
    <small>Rounds ganhos por lado nas partidas analisadas</small>
  </div>;
}

function MapCard({ map, kind }: { map: Report["maps"][number]; kind: "Banir" | "Escolher" }) {
  const thumb = MAP_THUMBS.has(map.slug) ? `/maps/${map.slug}-thumb.png` : null;
  return <div className={styles.mapCard} data-kind={kind}>
    {thumb && <img src={thumb} alt="" />}
    <span className={styles.mapShade} />
    <small>{kind}</small>
    <strong>{map.name}</strong>
    <span>Eles {map.them.wins}/{map.them.games} · Nós {map.us ? `${map.us.wins}/${map.us.games}` : "—"}</span>
  </div>;
}

function GamePlan({ plan }: { plan: PlanItem[] }) {
  if (!plan.length) return null;
  return <section className={styles.planBlock}>
    <header><span className="eyebrow">Plano de jogo</span><h3>Como jogar contra eles</h3></header>
    <ol className={styles.plan}>
      {plan.map((item, index) => <li key={item.kind} data-kind={item.kind}>
        <span className={styles.planIndex}>{String(index + 1).padStart(2, "0")}</span>
        <div className={styles.planBody}>
          <span className={styles.planTag}>{PLAN_LABEL[item.kind]}</span>
          <strong>{item.title}</strong>
          <p>{item.text}</p>
        </div>
        <div className={styles.planVisual}><PlanVisual item={item} /></div>
      </li>)}
    </ol>
  </section>;
}

function PlanVisual({ item }: { item: PlanItem }) {
  if (item.kind === "elo") return <div className={styles.versus}>
    {([["Eles", item.their], ["Nós", item.ours]] as const).map(([label, tier]) => <span key={label} style={{ ["--tier" as string]: tierColor(tier) }}>
      {tierIcon(tier) && <img src={tierIcon(tier)!} alt="" />}<small>{label}</small><b>{tierName(tier)}</b>
    </span>)}
  </div>;
  if (item.kind === "veto") return <div className={styles.vetoMini}>
    {item.bans.map((map) => <MapCard key={`b-${map.name}`} map={map} kind="Banir" />)}
    {item.picks.map((map) => <MapCard key={`p-${map.name}`} map={map} kind="Escolher" />)}
  </div>;
  const { line } = item;
  const agent = line.main ? agentInfo(line.main.id) : undefined;
  const icon = tierIcon(line.tier);
  return <div className={styles.planPlayer} style={{ ["--tier" as string]: tierColor(line.tier) }}>
    {agent && <img className={styles.planAgent} src={agent.icon} alt="" />}
    <span><b>{line.player.name}</b><small>{line.main?.name ?? "—"} · K/D {dec(line.kd)} · score {int(line.avgScore)}</small></span>
    {icon && <img className={styles.planRank} src={icon} alt="" />}
  </div>;
}
