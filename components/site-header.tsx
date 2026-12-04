import Link from "next/link";

export function SiteHeader({ active = "compositions" }: { active?: "compositions" | "vlr" | "scout" }) {
  return <header className="topbar">
    <Link className="brand" href="/" aria-label="Espumas, início"><span className="brand-mark">E</span><div><strong>ESPUMAS</strong><small>VALORANT</small></div></Link>
    <nav className="site-nav" aria-label="Navegação do site">
      <Link href="/" aria-current={active === "compositions" ? "page" : undefined}>Composições</Link>
      <Link href="/vlr-dos-espumas" aria-current={active === "vlr" ? "page" : undefined}>VLR dos Espumas</Link>
      <Link href="/analise-de-adversarios" aria-current={active === "scout" ? "page" : undefined}><span className="nav-long">Análise de adversários</span><span className="nav-short">Adversários</span></Link>
    </nav>
    <div className="topbar-right"><span className="team-chip"><span className="team-dot" /> CAMPEONATO</span><span className="edition">TEMPORADA 2026</span></div>
  </header>;
}
