const DIVISIONS: Array<[string, string]> = [
  ["Iron", "Ferro"], ["Bronze", "Bronze"], ["Silver", "Prata"], ["Gold", "Ouro"], ["Platinum", "Platina"],
  ["Diamond", "Diamante"], ["Ascendant", "Ascendente"], ["Immortal", "Imortal"],
];

/** Nome do elo em português a partir do id do tier (3 = Ferro 1 … 27 = Radiante). */
export function tierName(tierId: number): string {
  if (tierId >= 27) return "Radiante";
  if (tierId < 3) return "Sem rank";
  const division = DIVISIONS[Math.floor((tierId - 3) / 3)];
  return `${division[1]} ${((tierId - 3) % 3) + 1}`;
}

export function translateTier(name: string | null | undefined): string | null {
  if (!name || /unrated|unranked/i.test(name)) return null;
  if (/radiant/i.test(name)) return "Radiante";
  const found = DIVISIONS.find(([en]) => name.startsWith(en));
  return found ? name.replace(found[0], found[1]) : name;
}

export function tierIcon(tierId: number): string | null {
  if (tierId < 3) return null;
  return `https://media.valorant-api.com/competitivetiers/03621f52-342b-cf4e-4f86-9350a49c6d04/${Math.min(tierId, 27)}/smallicon.png`;
}

/** Cor do elo, usada nas barras e chips. */
export function tierColor(tierId: number): string {
  if (tierId >= 27) return "#f5c95c";
  if (tierId >= 24) return "#e2475f";
  if (tierId >= 21) return "#3fd68a";
  if (tierId >= 18) return "#c48cf2";
  if (tierId >= 15) return "#3fb6d6";
  if (tierId >= 12) return "#e8c35a";
  if (tierId >= 9) return "#b9c2c8";
  if (tierId >= 6) return "#b0825c";
  return "#7d7f87";
}
