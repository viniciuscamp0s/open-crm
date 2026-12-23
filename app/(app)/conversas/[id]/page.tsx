import type { Metadata } from "next";
import Link from "next/link";
import { Conversa } from "@/app/_componentes/Conversa";
import { exigir, fuso } from "@/app/_dados";
import { sessaoAtual } from "@/server/auth/sessao";
import { abrirConversa } from "@/server/whatsapp/conversas";

export const metadata: Metadata = { title: "Conversa" };

export default async function PaginaConversa(props: PageProps<"/conversas/[id]">) {
  const { ctx } = await sessaoAtual();
  const { id } = await props.params;
  const conversa = exigir(await abrirConversa(ctx, id));
  return (
    <div className="pilha">
      <p className="sutil">
        <Link href="/conversas">← Conversas</Link>
      </p>
      <Conversa key={conversa.id} inicial={conversa} fuso={fuso()} />
    </div>
  );
}
