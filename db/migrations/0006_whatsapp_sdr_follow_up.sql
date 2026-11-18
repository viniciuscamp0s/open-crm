-- 0006: WhatsApp pela Evolution, caixa de entrada, agente SDR de IA e follow-up por tempo (etapa 2).
-- Regras em docs/canais.md, docs/sdr.md e docs/follow-up.md. Toda tabela passa por open_crm_proteger e
-- toda ligação usa chave composta (workspace_id, id), como no resto do banco.

-- Um canal de WhatsApp por espaço. O webhook chega pelo nome da instância (caminho de sistema) e só passa
-- com o segredo; aqui fica só o hash dele (sha256), comparado em tempo constante.
create table canais_whatsapp (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null unique references workspaces (id) on delete cascade,
  instancia text not null unique check (instancia ~ '^[a-z0-9-]{6,60}$'),
  estado text not null default 'desconectado'
    check (estado in ('desconectado', 'conectando', 'conectado')),
  numero text check (numero ~ '^[0-9]{8,15}$'),
  segredo_webhook_hash text not null check (segredo_webhook_hash ~ '^[0-9a-f]{64}$'),
  ultimo_evento_em timestamptz,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (workspace_id, id)
);
create trigger canais_whatsapp_atualizado before update on canais_whatsapp
  for each row execute function tocar_atualizado_em();
select open_crm_proteger('canais_whatsapp');

-- Uma conversa por contato. jid é o endereço de envio: número@s.whatsapp.net ou, quando o WhatsApp só
-- mostra o identificador anônimo, <lid>@lid (e aí o contato fica sem telefone: nunca um número inventado).
create table conversas (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  contato_id uuid not null,
  jid text not null check (jid ~ '^[0-9]{5,24}@(s\.whatsapp\.net|lid)$'),
  -- SDR parado só nesta conversa (botão "Pausar SDR").
  sdr_pausado boolean not null default false,
  -- Atendimento humano: SDR e follow-up ficam quietos até alguém devolver a conversa ao SDR.
  humano_desde timestamptz,
  -- O contato pediu para sair: nada automático sai mais para ele.
  saiu_em timestamptz,
  nao_lidas integer not null default 0 check (nao_lidas >= 0),
  ultima_mensagem_em timestamptz,
  ultima_entrada_em timestamptz,
  ultima_previa text check (length(ultima_previa) <= 200),
  criado_em timestamptz not null default now(),
  unique (workspace_id, id),
  unique (workspace_id, contato_id),
  unique (workspace_id, jid),
  constraint conversas_contato_fk foreign key (workspace_id, contato_id)
    references contatos (workspace_id, id) on delete cascade
);
create index conversas_recentes_idx on conversas (workspace_id, ultima_mensagem_em desc nulls last);
select open_crm_proteger('conversas');

create table mensagens (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  conversa_id uuid not null,
  direcao text not null check (direcao in ('entrada', 'saida')),
  autor text not null check (autor in ('contato', 'sdr', 'humano', 'follow_up', 'nutricao')),
  autor_id text references "user" ("id") on delete set null,
  tipo text not null default 'texto'
    check (tipo in ('texto', 'imagem', 'audio', 'video', 'documento', 'figurinha', 'outro')),
  texto text check (length(texto) <= 8000),
  -- Id da mensagem no WhatsApp: a mesma mensagem entregue duas vezes pelo webhook grava uma vez só.
  id_externo text check (length(id_externo) <= 200),
  status text not null check (status in ('recebida', 'pendente', 'enviada', 'falhou')),
  erro text check (length(erro) <= 500),
  criado_em timestamptz not null default now(),
  unique (workspace_id, id),
  constraint mensagens_conversa_fk foreign key (workspace_id, conversa_id)
    references conversas (workspace_id, id) on delete cascade
);
create unique index mensagens_id_externo_unico on mensagens (workspace_id, id_externo)
  where id_externo is not null;
create index mensagens_conversa_idx on mensagens (workspace_id, conversa_id, criado_em desc);
select open_crm_proteger('mensagens');

-- Configuração do agente SDR, uma linha por espaço. A chave do provedor fica cifrada (server/cifra.ts).
create table sdr_config (
  workspace_id uuid primary key references workspaces (id) on delete cascade,
  ligado boolean not null default false,
  -- teste: responde só aos números de teste; real: responde a todos.
  modo text not null default 'teste' check (modo in ('teste', 'real')),
  numeros_teste text[] not null default '{}',
  provedor text not null default 'anthropic' check (provedor in ('anthropic', 'openai')),
  modelo text not null check (modelo ~ '^[A-Za-z0-9._:-]{2,80}$'),
  chave_cifrada text,
  nome_atendente text check (length(nome_atendente) <= 80),
  prompt text not null default '' check (length(prompt) <= 20000),
  teto_tokens_dia integer not null default 200000 check (teto_tokens_dia between 1000 and 100000000),
  atualizado_em timestamptz not null default now()
);
create trigger sdr_config_atualizado before update on sdr_config
  for each row execute function tocar_atualizado_em();
select open_crm_proteger('sdr_config');

-- Base de conhecimento: perguntas frequentes e texto extraído de PDF. É a única fonte de preço e link
-- que a conferência aceita numa resposta do SDR.
create table sdr_base (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  tipo text not null check (tipo in ('faq', 'pdf')),
  titulo text not null check (length(titulo) between 1 and 300),
  conteudo text not null check (length(conteudo) between 1 and 200000),
  criado_em timestamptz not null default now(),
  unique (workspace_id, id)
);
create index sdr_base_idx on sdr_base (workspace_id, criado_em);
select open_crm_proteger('sdr_base');

-- Gasto de tokens por dia (no fuso da instalação): o teto diário confere aqui antes de cada resposta.
create table sdr_gasto (
  workspace_id uuid not null references workspaces (id) on delete cascade,
  dia date not null,
  tokens_entrada bigint not null default 0 check (tokens_entrada >= 0),
  tokens_saida bigint not null default 0 check (tokens_saida >= 0),
  chamadas integer not null default 0 check (chamadas >= 0),
  primary key (workspace_id, dia)
);
select open_crm_proteger('sdr_gasto');

-- Follow-up por tempo com mensagens prontas (sem IA) e nutrição semanal, uma linha por espaço.
-- passos: [{ "esperaMin": 60, "texto": "Oi, {nome}..." }]; nutricao: ["texto", ...].
create table follow_up_config (
  workspace_id uuid primary key references workspaces (id) on delete cascade,
  ligado boolean not null default false,
  modo text not null default 'teste' check (modo in ('teste', 'real')),
  numero_teste text check (numero_teste ~ '^[0-9]{8,15}$'),
  passos jsonb not null default '[]' check (jsonb_typeof(passos) = 'array'),
  nutricao_ligada boolean not null default true,
  nutricao jsonb not null default '[]' check (jsonb_typeof(nutricao) = 'array'),
  atualizado_em timestamptz not null default now()
);
create trigger follow_up_config_atualizado before update on follow_up_config
  for each row execute function tocar_atualizado_em();
select open_crm_proteger('follow_up_config');

-- Onde cada conversa está no follow-up. geracao sobe a cada reinício ou parada: tarefa velha da fila
-- (de uma geração anterior) chega, confere e não faz nada.
create table follow_ups (
  workspace_id uuid not null references workspaces (id) on delete cascade,
  conversa_id uuid not null,
  fase text not null default 'parado' check (fase in ('cadencia', 'nutricao', 'parado')),
  passo integer not null default 0 check (passo >= 0),
  geracao integer not null default 0 check (geracao >= 0),
  nutricao_indice integer not null default 0 check (nutricao_indice >= 0),
  proximo_em timestamptz,
  motivo_parada text check (length(motivo_parada) <= 40),
  atualizado_em timestamptz not null default now(),
  primary key (workspace_id, conversa_id),
  constraint follow_ups_conversa_fk foreign key (workspace_id, conversa_id)
    references conversas (workspace_id, id) on delete cascade
);
create trigger follow_ups_atualizado before update on follow_ups
  for each row execute function tocar_atualizado_em();
select open_crm_proteger('follow_ups');

-- A fila passa a aceitar tarefa nova de dentro de comEspaco (mesma transação do dado que a criou: se a
-- transação desfaz, a tarefa some junto). Só inserir, e só no espaço da transação: ler e processar continua
-- só pelo caminho de sistema.
-- O "on conflict (chave_unica) do nothing" pede leitura da coluna da chave: só ela, nada do conteúdo.
grant insert on fila_tarefas to open_crm_app;
grant select (chave_unica) on fila_tarefas to open_crm_app;
create policy fila_insere_do_espaco on fila_tarefas for insert to open_crm_app
  with check (workspace_id = espaco_atual());
-- Insert que pede leitura (on conflict) também passa pela política de leitura: a mesma regra do espaço.
create policy fila_le_chave_do_espaco on fila_tarefas for select to open_crm_app
  using (workspace_id = espaco_atual());
