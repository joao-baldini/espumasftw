import { scoutPlayer } from "@/lib/scout/henrik";

const noStore = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const riotId = new URL(request.url).searchParams.get("riotId")?.slice(0, 40) ?? "";
  // Tolera espaços, aspas ou "Bearer " colados junto com a chave no painel.
  const key = process.env.HENRIKDEV_API_KEY?.trim().replace(/^["']|["']$/g, "").replace(/^Bearer\s+/i, "");
  if (!key) return Response.json({ status: "error", riotId, message: "A chave da HenrikDev API não está configurada no servidor." }, { status: 503, headers: noStore });

  const result = await scoutPlayer(riotId, key);
  const status = result.status === "ok" ? 200 : result.status === "rate_limited" ? 429 : result.status === "error" ? 502 : 200;
  return Response.json(result, { status, headers: result.status === "ok" ? { "Cache-Control": "private, max-age=600" } : noStore });
}
