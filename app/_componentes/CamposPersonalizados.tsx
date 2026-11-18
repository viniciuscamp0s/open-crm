import { centavosParaCampo } from "@/lib/dinheiro";
import { formatarTelefone } from "@/lib/telefone";
import type { CampoDef } from "@/server/db/tipos";

// Entradas dos campos personalizados dentro de um formulário. O nome de cada entrada é "campo:<chave>"
// (lido por lerCamposPersonalizados em app/_acoes.ts).

export function EntradasDeCampos({
  defs,
  valores,
  obrigatorios = new Set(),
}: {
  defs: CampoDef[];
  valores: Record<string, unknown>;
  obrigatorios?: Set<string>;
}) {
  if (defs.length === 0) return null;
  return (
    <div className="linha-form">
      {defs.map((d) => {
        const nome = `campo:${d.chave}`;
        const v = valores[d.chave];
        const rotulo = `${d.rotulo}${obrigatorios.has(d.chave) ? " *" : ""}`;
        switch (d.tipo) {
          case "sim_nao":
            return (
              <label key={d.id} className="marcar">
                <input type="hidden" name="__simnao" value={d.chave} />
                <input type="checkbox" name={nome} defaultChecked={v === true} /> {rotulo}
              </label>
            );
          case "selecao":
            return (
              <label key={d.id}>
                {rotulo}
                <select name={nome} defaultValue={typeof v === "string" ? v : ""}>
                  <option value="">—</option>
                  {d.opcoes.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.rotulo}
                    </option>
                  ))}
                </select>
              </label>
            );
          case "data":
            return (
              <label key={d.id}>
                {rotulo}
                <input type="date" name={nome} defaultValue={typeof v === "string" ? v : ""} />
              </label>
            );
          case "moeda":
            return (
              <label key={d.id}>
                {rotulo}
                <input
                  name={nome}
                  inputMode="decimal"
                  placeholder="0,00"
                  defaultValue={typeof v === "number" ? centavosParaCampo(v) : ""}
                />
              </label>
            );
          default:
            return (
              <label key={d.id}>
                {rotulo}
                <input
                  name={nome}
                  type={d.tipo === "email" ? "email" : d.tipo === "telefone" ? "tel" : "text"}
                  inputMode={d.tipo === "numero" ? "decimal" : undefined}
                  defaultValue={
                    d.tipo === "telefone"
                      ? formatarTelefone(v as string)
                      : v === undefined || v === null
                        ? ""
                        : String(v)
                  }
                />
              </label>
            );
        }
      })}
    </div>
  );
}
