import type { Metadata } from "next";
import Link from "next/link";
import { Atualizador } from "@/app/_componentes/Atualizador";
import { exigir, fuso, texto } from "@/app/_dados";
import { sessaoAtual } from "@/server/auth/sessao";
import { listarEtiquetas } from "@/server/crm/contatos";
import { listarFunis } from "@/server/crm/funis";
import { situacaoDoCanal } from "@/server/whatsapp/canal";
import { type FiltroDaCaixa, listarConversas } from "@/server/whatsapp/conversas";
import { acaoVersao } from "./actions";
import { ListaDeConversas } from "./ListaDeConversas";

export const metadata: Metadata = { title: "Conversas" };

const FILTROS: FiltroDaCaixa[] = ["todas", "nao_lidas", "equipe", "ia", "esperando"];

export default async function PaginaConversas(props: PageProps<"/conversas">) {
  const { ctx } = await sessaoAtual();
  const sp = await props.searchParams;
  const [funis, etiquetas, canal] = await Promise.all([
    listarFunis(ctx).then(exigir),
    listarEtiquetas(ctx).then(exigir),
    situacaoDoCanal(ctx).then(exigir),
  ]);
  const etapas = funis.flatMap((f) =>
    f.etapas.map((e) => ({ id: e.id, nome: funis.length > 1 ? `${f.nome}: ${e.nome}` : e.nome })),
  );
  // Endereço antigo ou digitado à mão: valor que não existe vira "sem filtro", nunca erro.
  const pedido = {
    busca: texto(sp.busca).slice(0, 100),
    filtro: FILTROS.find((f) => f === texto(sp.filtro)) ?? "todas",
    etapaId: etapas.find((e) => e.id === texto(sp.etapa))?.id ?? null,
    etiqueta: etiquetas.find((e) => e === texto(sp.etiqueta)) ?? null,
  };
  const pagina = exigir(await listarConversas(ctx, pedido));
  return (
    <div className="pilha">
      <Atualizador consultar={acaoVersao} />
      <div className="cabecalho">
        <h1>Conversas</h1>
      </div>
      {canal.canal?.estado !== "conectado" && (
        <p className="aviso atencao">
          O WhatsApp deste espaço não está conectado. <Link href="/config/whatsapp">Conectar agora</Link>
        </p>
      )}
      <ListaDeConversas pagina={pagina} pedido={pedido} etapas={etapas} etiquetas={etiquetas} fuso={fuso()} />
    </div>
  );
}
