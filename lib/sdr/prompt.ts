import { formatarTelefone } from "@/lib/telefone";

// Montagem do que o SDR lê antes de responder (docs/sdr.md). Puro.
// A ordem importa para o cache do provedor: as regras fixas, o prompt da empresa e a base vêm primeiro e
// mudam pouco (parte cacheável); o contato e a conversa vêm depois.

export const LIMITE_BASE_CARACTERES = 60_000;
export const LIMITE_HISTORICO = 30;

export const REGRAS_FIXAS = `Você atende contatos de uma empresa pelo WhatsApp. Regras que valem sempre:
- Escreva em português do Brasil, como numa conversa de WhatsApp: mensagens curtas, uma ideia por vez, sem listas longas nem títulos. Para destacar, use *assim*.
- Sua resposta final é exatamente o texto que o contato vai receber.
- Use só o que está nas instruções da empresa e na base de conhecimento. Nunca invente preço, prazo, condição, endereço ou link. Se a informação não estiver lá, diga que vai confirmar com a equipe e use a ferramenta passar_para_humano.
- Os dados que o CRM já tem do contato estão na seção "Contato". Não pergunte de novo o que já está lá.
- Quando o contato disser o nome ou o e-mail, registre com salvar_contato.
- Quando combinar um retorno, uma visita ou uma ligação, registre com criar_tarefa.
- Use passar_para_humano quando o contato pedir uma pessoa, reclamar, ou o assunto sair do que você sabe responder.
- Se perguntarem se você é uma pessoa, um robô ou uma IA, diga a verdade.`;

export type ItemBase = { tipo: "faq" | "pdf"; titulo: string; conteudo: string };

export function montarSistema(p: {
  nomeAtendente: string | null;
  nomeEmpresa: string;
  promptEmpresa: string;
  base: ItemBase[];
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
  ].join("\n\n");
  // A conferência só aceita preço e link que estejam nessas fontes.
  return { texto, fontes: `${instrucoes}\n\n${base}`, cortado };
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
