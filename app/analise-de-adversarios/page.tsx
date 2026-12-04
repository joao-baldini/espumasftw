import type { Metadata } from "next";
import { SiteHeader } from "@/components/site-header";
import { espumasMapPool } from "@/lib/scout/espumas";
import { ScoutApp } from "./scout-app";
import styles from "./scout.module.css";

export const metadata: Metadata = {
  title: "Análise de adversários — Espumas",
  description: "Coloque o Riot ID dos cinco adversários e receba elo, agentes, stats e um plano de jogo contra eles.",
};

export default function OpponentAnalysisPage() {
  return <div className={`app-shell ${styles.shell}`}>
    <SiteHeader active="scout" />
    <ScoutApp espumas={espumasMapPool()} />
  </div>;
}
