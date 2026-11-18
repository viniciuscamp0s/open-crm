// Quem pode o quê dentro de um espaço. Uma tabela só: tela, ação de servidor e API consultam aqui.

export const PAPEIS = ["dono", "admin", "membro"] as const;
export type PapelNoEspaco = (typeof PAPEIS)[number];

export const ROTULO_DO_PAPEL: Record<PapelNoEspaco, string> = {
  dono: "Dono",
  admin: "Admin",
  membro: "Membro",
};

export type Acao =
  | "trabalhar" // contatos, empresas, negócios, tarefas, painel
  | "configurar" // funis, etapas, campos
  | "gerir_equipe" // convites, papéis
  | "importar"
  | "exportar"
  | "renomear_espaco";

const PERMISSOES: Record<Acao, readonly PapelNoEspaco[]> = {
  trabalhar: ["dono", "admin", "membro"],
  configurar: ["dono", "admin"],
  gerir_equipe: ["dono", "admin"],
  importar: ["dono", "admin"],
  exportar: ["dono", "admin"],
  renomear_espaco: ["dono"],
};

export function pode(papel: PapelNoEspaco | null | undefined, acao: Acao): boolean {
  return !!papel && PERMISSOES[acao].includes(papel);
}

/** Admin não promove ninguém a dono nem mexe no dono; só o dono passa o papel de dono. */
export function podeMudarPapel(quem: PapelNoEspaco, alvoAtual: PapelNoEspaco, novo: PapelNoEspaco): boolean {
  if (quem === "dono") return true;
  if (quem === "admin") return alvoAtual !== "dono" && novo !== "dono";
  return false;
}
