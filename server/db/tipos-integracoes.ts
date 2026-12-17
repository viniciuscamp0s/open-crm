import type { ColumnType, Generated } from "kysely";
import type { ParRespostaFormulario } from "@/lib/meta/cadastro";
import type { Atualizado, Booleano, Criado, Inteiro, Json } from "./tipos";

export type StatusExecucao = "rodando" | "ok" | "parcial" | "ignorada" | "bloqueada" | "falhou";
export type StatusEntrega = "pendente" | "entregue" | "falhou";

export interface TabelaEventos {
  id: Generated<string>;
  workspace_id: string;
  tipo: string;
  contato_id: string | null;
  negocio_id: string | null;
  dados: Json<Record<string, unknown>>;
  cadeia: ColumnType<string[], string[] | undefined, string[]>;
  chave: string | null;
  criado_em: Criado;
}

export interface TabelaAutomacoes {
  id: Generated<string>;
  workspace_id: string;
  nome: string;
  ativo: Booleano;
  gatilho: string;
  dias_parado: number | null;
  condicoes: Json<unknown[]>;
  acoes: Json<unknown[]>;
  execucoes: Inteiro;
  ultima_execucao_em: Date | string | null;
  criado_por: string | null;
  criado_em: Criado;
  atualizado_em: Atualizado;
}

export interface TabelaAutomacaoExecucoes {
  id: Generated<string>;
  workspace_id: string;
  automacao_id: string;
  evento_id: string;
  alvo_id: string | null;
  status: StatusExecucao;
  detalhe: string | null;
  criado_em: Criado;
}

export interface TabelaChavesApi {
  id: Generated<string>;
  workspace_id: string;
  nome: string;
  prefixo: string;
  segredo_hash: string;
  criado_por: string | null;
  criado_em: Criado;
  ultimo_uso_em: Date | string | null;
  revogada_em: Date | string | null;
}

export interface TabelaWebhooksSaida {
  id: Generated<string>;
  workspace_id: string;
  nome: string;
  url: string;
  eventos: ColumnType<string[], string[] | undefined, string[]>;
  segredo_cifrado: string;
  ativo: Booleano;
  falhas_seguidas: Inteiro;
  desativado_motivo: string | null;
  criado_em: Criado;
  atualizado_em: Atualizado;
}

export interface TabelaWebhookEntregas {
  id: Generated<string>;
  workspace_id: string;
  webhook_id: string;
  evento_id: string;
  evento_tipo: string;
  corpo: Json<Record<string, unknown>>;
  status: ColumnType<StatusEntrega, StatusEntrega | undefined, StatusEntrega>;
  tentativas: Inteiro;
  ultimo_http: number | null;
  ultimo_erro: string | null;
  criado_em: Criado;
  entregue_em: Date | string | null;
}

export interface TabelaLinksEntrada {
  id: Generated<string>;
  workspace_id: string;
  nome: string;
  token: string;
  origem: string | null;
  funil_id: string | null;
  etapa_id: string | null;
  url_obrigado: string | null;
  ativo: Booleano;
  recebidos: Inteiro;
  ultimo_em: Date | string | null;
  criado_em: Criado;
}

export type EstadoMetaCadastro = "pendente" | "aberto" | "sem_abertura" | "sem_whatsapp" | "atrasado" | "fora_do_teste" | "ja_em_conversa" | "freio" | "erro";
export interface TabelaMetaPaginas {
  id: Generated<string>;
  workspace_id: string;
  page_id: string;
  nome: string | null;
  token_cifrado: string;
  funil_id: string | null;
  etapa_id: string | null;
  origem: ColumnType<string, string | undefined, string>;
  ligado: Booleano;
  ligado_desde: Date | string | null;
  abertura: string[];
  abrir: Booleano;
  freio_em: Date | string | null;
  falhas_seguidas: Inteiro;
  criado_em: Criado;
  atualizado_em: Atualizado;
}

export interface TabelaMetaCadastros {
  id: Generated<string>;
  workspace_id: string;
  pagina_id: string;
  leadgen_id: string;
  form_id: string | null;
  criado_na_meta: Date | string | null;
  estado: ColumnType<EstadoMetaCadastro, EstadoMetaCadastro | undefined, EstadoMetaCadastro>;
  motivo: string | null;
  contato_id: string | null;
  tentativa_em: Date | string | null;
  aberto_em: Date | string | null;
  criado_em: Criado;
}

export interface TabelaRespostasFormulario {
  id: Generated<string>;
  workspace_id: string;
  contato_id: string;
  pares: Json<ParRespostaFormulario[]>;
  origem: string | null;
  recebido_em: Criado;
}
