import type { ColumnType, Generated, Insertable, Selectable, Updateable } from "kysely";
import type {
  TabelaAutomacaoExecucoes,
  TabelaAutomacoes,
  TabelaChavesApi,
  TabelaEventos,
  TabelaLinksEntrada,
  TabelaMetaCadastros,
  TabelaMetaPaginas,
  TabelaRespostasFormulario,
  TabelaWebhookEntregas,
  TabelaWebhooksSaida,
} from "./tipos-integracoes";
export type { EstadoMetaCadastro, StatusEntrega, StatusExecucao } from "./tipos-integracoes";

// Espelho das tabelas de db/migrations. Mudou a migração, muda aqui no mesmo commit.
// bigint e numeric chegam como number (server/db/conversores.ts); date chega como "AAAA-MM-DD".

export type Criado = ColumnType<Date, Date | string | undefined, never>;
export type Atualizado = ColumnType<Date, Date | string | undefined, Date | string>;
export type Json<T> = ColumnType<T, string | undefined, string>;

export type Papel = "dono" | "admin" | "membro";
export type Entidade = "contato" | "empresa" | "negocio";
export type StatusNegocio = "aberto" | "ganho" | "perdido";
export type TipoCampo = "texto" | "numero" | "moeda" | "data" | "selecao" | "sim_nao" | "telefone" | "email";
export type ValoresCampos = Record<string, unknown>;

export interface TabelaUsuario {
  id: string;
  name: string;
  email: string;
  emailVerified: ColumnType<boolean, boolean | undefined, boolean>;
  image: string | null;
  createdAt: Criado;
  updatedAt: Atualizado;
}

export interface TabelaWorkspaces {
  id: Generated<string>;
  nome: string;
  criado_por: string | null;
  criado_em: Criado;
}

export interface TabelaMembros {
  workspace_id: string;
  user_id: string;
  papel: Papel;
  criado_em: Criado;
}

export interface TabelaConvites {
  id: Generated<string>;
  workspace_id: string;
  token_hash: string;
  papel: "admin" | "membro";
  criado_por: string | null;
  criado_em: Criado;
  expira_em: Date | string;
  aceito_em: Date | null;
  aceito_por: string | null;
  cancelado_em: Date | null;
}

export interface TabelaInstalacao {
  chave: string;
  valor: Json<unknown>;
  atualizado_em: Atualizado;
}

export interface TabelaEmpresas {
  id: Generated<string>;
  workspace_id: string;
  nome: string;
  nome_busca: string;
  site: string | null;
  telefone: string | null;
  email: string | null;
  notas: string | null;
  campos: Json<ValoresCampos>;
  criado_por: string | null;
  criado_em: Criado;
  atualizado_em: Atualizado;
}

export interface TabelaContatos {
  id: Generated<string>;
  workspace_id: string;
  nome: string;
  nome_busca: string;
  telefone: string | null;
  email: string | null;
  empresa_id: string | null;
  origem: string | null;
  notas: string | null;
  campos: Json<ValoresCampos>;
  chave_externa: string | null;
  etiquetas: ColumnType<string[], string[] | undefined, string[]>;
  criado_por: string | null;
  criado_em: Criado;
  atualizado_em: Atualizado;
}

export interface TabelaFunis {
  id: Generated<string>;
  workspace_id: string;
  nome: string;
  padrao: ColumnType<boolean, boolean | undefined, boolean>;
  posicao: ColumnType<number, number | undefined, number>;
  criado_em: Criado;
}

export interface TabelaEtapas {
  id: Generated<string>;
  workspace_id: string;
  funil_id: string;
  nome: string;
  cor: ColumnType<string, string | undefined, string>;
  posicao: ColumnType<number, number | undefined, number>;
  prazo_dias: number | null;
  probabilidade: ColumnType<number, number | undefined, number>;
}

export interface TabelaNegocios {
  id: Generated<string>;
  workspace_id: string;
  titulo: string;
  valor_centavos: ColumnType<number, number | undefined, number>;
  funil_id: string;
  etapa_id: string;
  contato_id: string | null;
  empresa_id: string | null;
  responsavel_id: string | null;
  status: ColumnType<StatusNegocio, StatusNegocio | undefined, StatusNegocio>;
  motivo_perda: string | null;
  fechado_em: Date | string | null;
  previsao_fechamento: string | null;
  posicao: ColumnType<number, number | undefined, number>;
  etapa_desde: Criado;
  campos: Json<ValoresCampos>;
  chave_externa: string | null;
  criado_por: string | null;
  criado_em: Criado;
  atualizado_em: Atualizado;
}

export interface TabelaLinhaDoTempo {
  id: Generated<string>;
  workspace_id: string;
  tipo: string;
  contato_id: string | null;
  empresa_id: string | null;
  negocio_id: string | null;
  autor_id: string | null;
  texto: string | null;
  dados: Json<Record<string, unknown>>;
  criado_em: Criado;
}

export interface TabelaCamposDef {
  id: Generated<string>;
  workspace_id: string;
  entidade: Entidade;
  chave: string;
  rotulo: string;
  tipo: TipoCampo;
  opcoes: Json<{ id: string; rotulo: string }[]>;
  arquivado: ColumnType<boolean, boolean | undefined, boolean>;
  posicao: ColumnType<number, number | undefined, number>;
  criado_em: Criado;
}

export interface TabelaCamposEtapa {
  workspace_id: string;
  campo_id: string;
  etapa_id: string;
  obrigatorio: ColumnType<boolean, boolean | undefined, boolean>;
}

export interface TabelaTarefas {
  id: Generated<string>;
  workspace_id: string;
  titulo: string;
  descricao: string | null;
  vence_em: Date | string | null;
  concluida_em: Date | string | null;
  responsavel_id: string | null;
  contato_id: string | null;
  empresa_id: string | null;
  negocio_id: string | null;
  criado_por: string | null;
  criado_em: Criado;
  atualizado_em: Atualizado;
}

export interface TabelaFila {
  id: Generated<number>;
  workspace_id: string | null;
  tipo: string;
  dados: Json<Record<string, unknown>>;
  chave_unica: string | null;
  status: ColumnType<"pendente" | "ok" | "erro" | "desistido", string | undefined, string>;
  executar_em: ColumnType<Date, Date | string | undefined, Date | string>;
  reservado_ate: Date | string | null;
  tentativas: ColumnType<number, number | undefined, number>;
  max_tentativas: ColumnType<number, number | undefined, number>;
  ultimo_erro: string | null;
  criado_em: Criado;
  concluido_em: Date | string | null;
}

export type EstadoCanal = "desconectado" | "conectando" | "conectado";
export type AutorMensagem = "contato" | "sdr" | "humano" | "follow_up" | "nutricao" | "automacao";
export type TipoMensagem = "texto" | "imagem" | "audio" | "video" | "documento" | "figurinha" | "outro";
export type StatusMensagem = "recebida" | "pendente" | "enviada" | "falhou";
export type ModoTeste = "teste" | "real";
export type ProvedorIA = "anthropic" | "openai" | "groq";
export type FaseFollowUp = "cadencia" | "nutricao" | "parado";
export type PassoFollowUp = { esperaMin: number; texto: string };
export type Booleano = ColumnType<boolean, boolean | undefined, boolean>;
export type Inteiro = ColumnType<number, number | undefined, number>;

export interface TabelaCanaisWhatsapp {
  id: Generated<string>;
  workspace_id: string;
  instancia: string;
  estado: ColumnType<EstadoCanal, EstadoCanal | undefined, EstadoCanal>;
  numero: string | null;
  segredo_webhook_hash: string;
  ultimo_evento_em: Date | string | null;
  criado_em: Criado;
  atualizado_em: Atualizado;
}

export interface TabelaConversas {
  id: Generated<string>;
  workspace_id: string;
  contato_id: string;
  jid: string;
  sdr_pausado: Booleano;
  humano_desde: Date | string | null;
  saiu_em: Date | string | null;
  nao_lidas: Inteiro;
  ultima_mensagem_em: Date | string | null;
  ultima_entrada_em: Date | string | null;
  ultima_previa: string | null;
  criado_em: Criado;
}

export interface TabelaMensagens {
  id: Generated<string>;
  workspace_id: string;
  conversa_id: string;
  direcao: "entrada" | "saida";
  autor: AutorMensagem;
  autor_id: string | null;
  tipo: ColumnType<TipoMensagem, TipoMensagem | undefined, TipoMensagem>;
  texto: string | null;
  id_externo: string | null;
  status: StatusMensagem;
  erro: string | null;
  criado_em: Criado;
}

export interface TabelaSdrConfig {
  workspace_id: string;
  ligado: Booleano;
  modo: ColumnType<ModoTeste, ModoTeste | undefined, ModoTeste>;
  numeros_teste: ColumnType<string[], string[] | undefined, string[]>;
  provedor: ColumnType<ProvedorIA, ProvedorIA | undefined, ProvedorIA>;
  modelo: string;
  chave_cifrada: string | null;
  nome_atendente: string | null;
  prompt: ColumnType<string, string | undefined, string>;
  teto_tokens_dia: Inteiro;
  perguntas: ColumnType<string[], string[] | undefined, string[]>;
  atualizado_em: Atualizado;
}

export interface TabelaSdrBase {
  id: Generated<string>;
  workspace_id: string;
  tipo: "faq" | "pdf";
  titulo: string;
  conteudo: string;
  criado_em: Criado;
}

export interface TabelaSdrGasto {
  workspace_id: string;
  dia: string;
  tokens_entrada: Inteiro;
  tokens_saida: Inteiro;
  chamadas: Inteiro;
}

export interface TabelaFollowUpConfig {
  workspace_id: string;
  ligado: Booleano;
  modo: ColumnType<ModoTeste, ModoTeste | undefined, ModoTeste>;
  numero_teste: string | null;
  passos: Json<PassoFollowUp[]>;
  nutricao_ligada: Booleano;
  nutricao: Json<string[]>;
  atualizado_em: Atualizado;
}

export interface TabelaFollowUps {
  workspace_id: string;
  conversa_id: string;
  fase: ColumnType<FaseFollowUp, FaseFollowUp | undefined, FaseFollowUp>;
  passo: Inteiro;
  geracao: Inteiro;
  nutricao_indice: Inteiro;
  proximo_em: Date | string | null;
  motivo_parada: string | null;
  atualizado_em: Atualizado;
}

export interface Database {
  user: TabelaUsuario;
  workspaces: TabelaWorkspaces;
  membros: TabelaMembros;
  convites: TabelaConvites;
  instalacao: TabelaInstalacao;
  empresas: TabelaEmpresas;
  contatos: TabelaContatos;
  funis: TabelaFunis;
  etapas: TabelaEtapas;
  negocios: TabelaNegocios;
  linha_do_tempo: TabelaLinhaDoTempo;
  campos_def: TabelaCamposDef;
  campos_etapa: TabelaCamposEtapa;
  tarefas: TabelaTarefas;
  fila_tarefas: TabelaFila;
  canais_whatsapp: TabelaCanaisWhatsapp;
  conversas: TabelaConversas;
  mensagens: TabelaMensagens;
  sdr_config: TabelaSdrConfig;
  sdr_base: TabelaSdrBase;
  sdr_gasto: TabelaSdrGasto;
  follow_up_config: TabelaFollowUpConfig;
  follow_ups: TabelaFollowUps;
  eventos: TabelaEventos;
  automacoes: TabelaAutomacoes;
  automacao_execucoes: TabelaAutomacaoExecucoes;
  chaves_api: TabelaChavesApi;
  webhooks_saida: TabelaWebhooksSaida;
  webhook_entregas: TabelaWebhookEntregas;
  links_entrada: TabelaLinksEntrada;
  meta_paginas: TabelaMetaPaginas;
  meta_cadastros: TabelaMetaCadastros;
  respostas_formulario: TabelaRespostasFormulario;
}

export type Contato = Selectable<TabelaContatos>;
export type Empresa = Selectable<TabelaEmpresas>;
export type Funil = Selectable<TabelaFunis>;
export type Etapa = Selectable<TabelaEtapas>;
export type Negocio = Selectable<TabelaNegocios>;
export type Tarefa = Selectable<TabelaTarefas>;
export type CampoDef = Selectable<TabelaCamposDef>;
export type EventoLinha = Selectable<TabelaLinhaDoTempo>;
export type Conversa = Selectable<TabelaConversas>;
export type Mensagem = Selectable<TabelaMensagens>;
export type NovoNegocio = Insertable<TabelaNegocios>;
export type MudancaNegocio = Updateable<TabelaNegocios>;
export type Automacao = Selectable<TabelaAutomacoes>;
export type WebhookSaida = Selectable<TabelaWebhooksSaida>;
export type WebhookEntrega = Selectable<TabelaWebhookEntregas>;
export type LinkEntrada = Selectable<TabelaLinksEntrada>;
export type MetaPagina = Selectable<TabelaMetaPaginas>;
export type MetaCadastro = Selectable<TabelaMetaCadastros>;
