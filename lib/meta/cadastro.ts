type CampoGraph = { name?: unknown; values?: unknown };
export type ParRespostaFormulario = { pergunta: string; resposta: string };

const BASICOS = new Set(["full_name", "first_name", "last_name", "phone_number", "email"]);

function legivel(texto: string): string {
  const limpo = texto.trim().replace(/_/g, " ").replace(/\s+/g, " ");
  return limpo ? limpo[0]?.toLocaleUpperCase("pt-BR") + limpo.slice(1) : "Pergunta";
}

function respostaLegivel(texto: string): string {
  return /^[\p{Ll}\d]+(?:_[\p{Ll}\d]+)+$/u.test(texto) ? texto.replace(/_/g, " ") : texto;
}

export function lerCadastroMeta(
  fieldData: unknown,
  perguntas: Record<string, string> = {},
): { corpo: Record<string, string>; pares: ParRespostaFormulario[] } {
  const corpo: Record<string, string> = {};
  const pares: ParRespostaFormulario[] = [];
  if (!Array.isArray(fieldData)) return { corpo, pares };
  for (const campo of fieldData.slice(0, 100) as CampoGraph[]) {
    if (typeof campo?.name !== "string" || !Array.isArray(campo.values)) continue;
    const chave = campo.name.trim().toLowerCase();
    if (!chave) continue;
    const valores = campo.values
      .filter((v): v is string | number => typeof v === "string" || typeof v === "number")
      .map(String)
      .map((v) => v.trim())
      .filter(Boolean);
    if (!valores.length) continue;
    const resposta = valores.join(", ");
    corpo[chave] = resposta;
    if (!BASICOS.has(chave) && pares.length < 12) {
      pares.push({
        pergunta: (perguntas[chave]?.trim() || legivel(chave)).slice(0, 200),
        resposta: respostaLegivel(resposta).slice(0, 300),
      });
    }
  }
  return { corpo, pares };
}
