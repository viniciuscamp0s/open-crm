import "server-only";
import { z } from "zod";
import { lerMarca, logoValida, type Marca } from "@/lib/marca";
import { falha, ok, type Resultado } from "@/lib/resultado";
import { sistema } from "@/server/db/contexto";

// Chave e valor da instalação inteira (tabela `instalacao`, só caminho de sistema):
//   primeiro_acesso  → quando e por quem a porta do primeiro acesso foi usada
//   dono_instalacao  → id da primeira conta: única que cria espaços e muda a marca
//   marca            → nome, cor e logo de quem instalou

export async function lerChave<T = unknown>(chave: string): Promise<T | null> {
  const linha = await sistema()
    .selectFrom("instalacao")
    .select("valor")
    .where("chave", "=", chave)
    .executeTakeFirst();
  return (linha?.valor as T | undefined) ?? null;
}

export async function gravarChave(chave: string, valor: unknown): Promise<void> {
  await sistema()
    .insertInto("instalacao")
    .values({ chave, valor: JSON.stringify(valor) })
    .onConflict((oc) =>
      oc.column("chave").doUpdateSet({ valor: JSON.stringify(valor), atualizado_em: new Date() }),
    )
    .execute();
}

export async function donoDaInstalacao(): Promise<string | null> {
  const valor = await lerChave<{ userId?: string }>("dono_instalacao");
  return valor?.userId ?? null;
}

export async function ehDonoDaInstalacao(userId: string): Promise<boolean> {
  return (await donoDaInstalacao()) === userId;
}

export async function marcaAtual(): Promise<Marca> {
  return lerMarca(await lerChave("marca"));
}

const dadosMarca = z.object({
  nome: z.string().trim().min(1).max(60),
  cor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  logo: z.string().max(400_000).nullable().optional(),
  removerLogo: z.boolean().optional(),
});

export async function salvarMarca(userId: string, entrada: unknown): Promise<Resultado<Marca>> {
  if (!(await ehDonoDaInstalacao(userId))) return falha("sem_permissao");
  const v = dadosMarca.safeParse(entrada);
  if (!v.success)
    return falha(
      "dados_invalidos",
      v.error.issues.map((i) => String(i.path[0])),
    );
  const atual = await marcaAtual();
  let logo = atual.logo;
  if (v.data.removerLogo) logo = null;
  else if (v.data.logo) {
    if (!logoValida(v.data.logo)) return falha("logo_invalida");
    logo = v.data.logo;
  }
  const marca: Marca = { nome: v.data.nome, cor: v.data.cor.toLowerCase(), logo };
  await gravarChave("marca", marca);
  return ok(marca);
}
