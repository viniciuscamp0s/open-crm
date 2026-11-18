import { formatarDataHora } from "@/lib/agenda";
import type { EventoComAutor } from "@/server/crm/linha-do-tempo";

const DESCRICAO: Record<string, (texto: string | null) => string> = {
  nota: () => "Nota",
  contato_criado: () => "Contato criado",
  empresa_criada: () => "Empresa criada",
  negocio_criado: (t) => `Negócio criado${t ? `: ${t}` : ""}`,
  etapa_mudou: (t) => `Mudou para a etapa ${t ?? ""}`,
  negocio_ganho: () => "Negócio ganho",
  negocio_perdido: (t) => `Negócio perdido${t ? ` (motivo: ${t})` : ""}`,
  negocio_reaberto: () => "Negócio reaberto",
  tarefa_criada: (t) => `Tarefa criada: ${t ?? ""}`,
  tarefa_concluida: (t) => `Tarefa concluída: ${t ?? ""}`,
  importado: () => "Importado de planilha",
};

export function LinhaDoTempo({ eventos, fuso }: { eventos: EventoComAutor[]; fuso: string }) {
  if (eventos.length === 0) return <p className="sutil">Nada registrado ainda.</p>;
  return (
    <ol className="tempo">
      {eventos.map((e) => (
        <li key={e.id}>
          <div className="quando">
            {formatarDataHora(e.criado_em, fuso)}
            {e.autor_nome ? ` · ${e.autor_nome}` : ""}
          </div>
          <div>{(DESCRICAO[e.tipo] ?? (() => e.tipo))(e.texto)}</div>
          {e.tipo === "nota" && e.texto && <div style={{ whiteSpace: "pre-wrap" }}>{e.texto}</div>}
        </li>
      ))}
    </ol>
  );
}
