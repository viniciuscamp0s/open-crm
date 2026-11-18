import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { exigir } from "@/app/_dados";
import { pode } from "@/lib/papeis";
import { sessaoAtual } from "@/server/auth/sessao";
import { listarCampos, paraDefinicao } from "@/server/crm/campos";
import { Importador } from "./Importador";

export const metadata: Metadata = { title: "Importar planilha" };

export default async function PaginaImportar() {
  const { ctx } = await sessaoAtual();
  if (!pode(ctx.papel, "importar")) redirect("/painel");
  const [contato, empresa, negocio] = await Promise.all(
    (["contato", "empresa", "negocio"] as const).map(async (e) =>
      exigir(await listarCampos(ctx, e)).map(paraDefinicao),
    ),
  );
  return (
    <div className="pilha">
      <div className="cabecalho">
        <h1>Importar planilha</h1>
      </div>
      <p className="sutil">
        Contato repetido (mesmo telefone ou, sem telefone, mesmo e-mail) é completado, não duplicado. Empresa
        repetida é achada pelo nome. Negócio é sempre criado.
      </p>
      <Importador campos={{ contato: contato ?? [], empresa: empresa ?? [], negocio: negocio ?? [] }} />
    </div>
  );
}
