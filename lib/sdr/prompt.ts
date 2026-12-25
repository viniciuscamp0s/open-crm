import { REGRAS_FIXAS } from "@/lib/sdr/regras-fixas";
import { formatarTelefone } from "@/lib/telefone";
import type { ParRespostaFormulario } from "@/lib/meta/cadastro";

// Montagem do que o SDR lê antes de responder (docs/sdr.md). Puro.
// A ordem importa para o cache do provedor: as regras fixas, o prompt da empresa e a base vêm primeiro e
// mudam pouco (parte cacheável); o contato e a conversa vêm depois.

export const LIMITE_BASE_CARACTERES = 60_000;
export const LIMITE_HISTORICO = 30;

export { REGRAS_FIXAS };

export type ItemBase = { tipo: "faq" | "pdf"; titulo: string; conteudo: string };

export function montarSistema(p: {
  nomeAtendente: string | null;
  nomeEmpresa: string;
  promptEmpresa: string;
  base: ItemBase[];
  perguntas?: readonly string[];
}): { texto: string; fontes: string; cortado: boolean } {
  const quem = p.nomeAtendente?.trim()
    ? `Seu nome é ${p.nomeAtendente.trim()} e você atende pela empresa ${p.nomeEmpresa}.`
    : `Você atende pela empresa ${p.nomeEmpresa}.`;
  let restante = LIMITE_BASE_CARACTERES;
  let cortado = false;
  const blocos: string[] = [];
  for (const item of p.base) {
    const bloco =
      item.tipo === "faq"
        ? `Pergunta: ${item.titulo}\nResposta: ${item.conteudo}`
        : `Documento: ${item.titulo}\n${item.conteudo}`;
    if (bloco.length > restante) {
      cortado = true;
      if (restante > 500) blocos.push(bloco.slice(0, restante));
      break;
    }
    blocos.push(bloco);
    restante -= bloco.length;
  }
  const base = blocos.join("\n\n---\n\n");
  const instrucoes = p.promptEmpresa.trim();
  const texto = [
    REGRAS_FIXAS,
    quem,
    `# Instruções da empresa\n${instrucoes || "(sem instruções adicionais)"}`,
    `# Base de conhecimento\n${base || "(vazia)"}`,
    blocoDasPerguntas(p.perguntas ?? []),
  ]
    .filter(Boolean)
    .join("\n\n");
  // A conferência só aceita preço e link que estejam nessas fontes.
  return { texto, fontes: `${instrucoes}\n\n${base}`, cortado };
}

function blocoDasPerguntas(perguntas: readonly string[]): string {
  if (!perguntas.length) return "";
  return [
    "# Perguntas antes de encaminhar",
    "Antes de chamar a equipe com qualificado, faça estas perguntas, uma por mensagem, nesta ordem e com estas palavras, e por último a do prazo. Só pule a que o contato já respondeu na própria conversa: o cadastro do formulário e o que o CRM já tem não substituem nenhuma. Qualquer resposta serve e nenhuma se repete. Em respondidas, informe os números das que o contato já respondeu (\"não sei\" não é resposta).",
    ...perguntas.map((pergunta, i) => `${i + 1}. "${pergunta}"`),
  ].join("\n");
}

export type DadosDoContato = {
  nome: string;
  telefone: string | null;
  email: string | null;
  empresa: string | null;
  negocios: { titulo: string; etapa: string; status: string }[];
};

/**
 * Dado cadastrado por terceiros (nome vindo do formulário público, por exemplo) entra no prompt numa linha só e
 * curto: sem quebra de linha não dá para abrir uma seção nova de instruções dentro do bloco do contato.
 */
export function dadoDeTerceiro(texto: string, max = 80): string {
  const limpo = [...texto].map((ch) => (/[\p{Cc}\u2028\u2029]/u.test(ch) ? " " : ch)).join("").replace(/\s+/g, " ").trim();
  return limpo.length > max ? `${limpo.slice(0, max - 1)}…` : limpo;
}

export function blocoDoContato(c: DadosDoContato): string {
  const linhas = [
    `Nome no CRM: ${dadoDeTerceiro(c.nome)}`,
    `Telefone: ${c.telefone ? formatarTelefone(c.telefone) : "não informado"}`,
    `E-mail: ${c.email ? dadoDeTerceiro(c.email, 120) : "não informado"}`,
  ];
  if (c.empresa) linhas.push(`Empresa: ${dadoDeTerceiro(c.empresa)}`);
  if (c.negocios.length) {
    const negocios = c.negocios
      .slice(0, 5)
      .map((n) => `${dadoDeTerceiro(n.titulo)} (etapa ${dadoDeTerceiro(n.etapa, 40)}, ${n.status})`);
    linhas.push(`Negócios: ${negocios.join("; ")}`);
  }
  return `# Contato\n${linhas.join("\n")}`;
}

export function blocoDoCadastro(pares: ParRespostaFormulario[], aberturaEnviada: boolean): string {
  if (!pares.length) return "";
  const linhas = pares.slice(0, 12).map((p) => `- ${dadoDeTerceiro(p.pergunta, 200)}: ${dadoDeTerceiro(p.resposta, 300)}`);
  if (aberturaEnviada) {
    linhas.push(
      "A abertura da conversa já foi enviada por nós (as primeiras mensagens do histórico). Não se apresente de novo: siga a partir da pergunta da abertura e não pergunte o que o cadastro já respondeu.",
    );
  }
  return `# CADASTRO DO FORMULÁRIO\n${linhas.join("\n")}`;
}

export type MensagemDaConversa = { autor: string; tipo: string; texto: string | null };
export type Turno = { papel: "contato" | "atendente"; texto: string };

const DESCRICAO_MIDIA: Record<string, string> = {
  imagem: "uma imagem",
  audio: "um áudio",
  video: "um vídeo",
  documento: "um documento",
  figurinha: "uma figurinha",
  outro: "uma mensagem que não é texto",
};

/** Últimas mensagens → turnos para a IA. Começa sempre por uma fala do contato (exigência dos provedores). */
export function historicoParaIA(mensagens: MensagemDaConversa[]): Turno[] {
  const turnos: Turno[] = [];
  for (const m of mensagens.slice(-LIMITE_HISTORICO)) {
    const papel = m.autor === "contato" ? "contato" : "atendente";
    let texto = m.texto?.trim() ?? "";
    if (m.tipo !== "texto") {
      const midia = `[${papel === "contato" ? "o contato enviou" : "enviamos"} ${DESCRICAO_MIDIA[m.tipo] ?? DESCRICAO_MIDIA.outro}]`;
      texto = texto ? `${midia} ${texto}` : midia;
    }
    if (!texto) continue;
    const ultimo = turnos.at(-1);
    if (ultimo && ultimo.papel === papel) ultimo.texto += `\n${texto}`;
    else turnos.push({ papel, texto });
  }
  while (turnos[0] && turnos[0].papel !== "contato") turnos.shift();
  return turnos;
}
