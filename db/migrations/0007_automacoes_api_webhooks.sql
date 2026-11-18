-- 0007: etiquetas, eventos, automações por evento, API v1, webhooks de saída e links de entrada (etapa 3).
-- Regras em docs/automacoes.md e docs/api.md. Toda tabela de negócio passa por open_crm_proteger e toda
-- ligação usa chave composta (workspace_id, id).

-- Etiquetas do contato: gatilho e ação das automações. Minúsculas, sem repetição (lib/automacoes/etiquetas.ts).
alter table contatos add column etiquetas text[] not null default '{}'
  check (cardinality(etiquetas) <= 30);
create index contatos_etiquetas_idx on contatos using gin (etiquetas);

-- Mensagem enviada por uma automação aparece na conversa com o autor próprio.
alter table mensagens drop constraint mensagens_autor_check;
alter table mensagens add constraint mensagens_autor_check
  check (autor in ('contato', 'sdr', 'humano', 'follow_up', 'nutricao', 'automacao'));

-- Eventos de negócio (caixa de saída). Só se grava quando alguma automação ou webhook ligado quer o tipo.
-- cadeia: ids das automações que levaram a este evento (trava contra laço). chave: evita repetir o mesmo
-- evento de varredura (negócio parado).
create table eventos (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  tipo text not null check (tipo ~ '^[a-z]+\.[a-z_]+$'),
  contato_id uuid,
  negocio_id uuid,
  dados jsonb not null default '{}',
  cadeia uuid[] not null default '{}',
  chave text check (length(chave) <= 200),
  criado_em timestamptz not null default now(),
  unique (workspace_id, id)
);
create unique index eventos_chave_unica on eventos (workspace_id, chave) where chave is not null;
create index eventos_criado_idx on eventos (criado_em);
select open_crm_proteger('eventos');

-- Automação: quando <gatilho> e <condições>, faça <ações>. Nasce desligada.
create table automacoes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  nome text not null check (length(nome) between 1 and 120),
  ativo boolean not null default false,
  gatilho text not null check (gatilho ~ '^[a-z]+\.[a-z_]+$'),
  dias_parado integer check (dias_parado between 1 and 365),
  condicoes jsonb not null default '[]' check (jsonb_typeof(condicoes) = 'array'),
  acoes jsonb not null default '[]' check (jsonb_typeof(acoes) = 'array'),
  execucoes integer not null default 0 check (execucoes >= 0),
  ultima_execucao_em timestamptz,
  criado_por text references "user" ("id") on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (workspace_id, id),
  constraint automacoes_parado_tem_dias check ((gatilho = 'negocio.parado') = (dias_parado is not null))
);
create index automacoes_gatilho_idx on automacoes (workspace_id, gatilho) where ativo;
create trigger automacoes_atualizado before update on automacoes
  for each row execute function tocar_atualizado_em();
select open_crm_proteger('automacoes');

-- Cada vez que uma automação rodou (ou foi barrada), com o motivo. Um evento roda uma automação uma vez só.
create table automacao_execucoes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  automacao_id uuid not null,
  evento_id uuid not null,
  alvo_id uuid,
  status text not null check (status in ('rodando', 'ok', 'parcial', 'ignorada', 'bloqueada', 'falhou')),
  detalhe text check (length(detalhe) <= 1000),
  criado_em timestamptz not null default now(),
  unique (workspace_id, automacao_id, evento_id),
  constraint automacao_execucoes_automacao_fk foreign key (workspace_id, automacao_id)
    references automacoes (workspace_id, id) on delete cascade
);
create index automacao_execucoes_alvo_idx on automacao_execucoes (workspace_id, automacao_id, alvo_id, criado_em);
select open_crm_proteger('automacao_execucoes');

-- Chave da API v1. O segredo aparece uma vez na tela; aqui fica o prefixo (para achar) e o hash (sha256).
create table chaves_api (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  nome text not null check (length(nome) between 1 and 80),
  prefixo text not null unique check (prefixo ~ '^[0-9a-f]{12}$'),
  segredo_hash text not null check (segredo_hash ~ '^[0-9a-f]{64}$'),
  criado_por text references "user" ("id") on delete set null,
  criado_em timestamptz not null default now(),
  ultimo_uso_em timestamptz,
  revogada_em timestamptz,
  unique (workspace_id, id)
);
select open_crm_proteger('chaves_api');

-- Webhook de saída: o CRM avisa um endereço de fora quando algo acontece. O segredo de assinatura fica
-- cifrado (server/cifra.ts) porque é preciso para assinar cada entrega.
create table webhooks_saida (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  nome text not null check (length(nome) between 1 and 80),
  url text not null check (length(url) between 10 and 2000),
  eventos text[] not null default '{}',
  segredo_cifrado text not null,
  ativo boolean not null default true,
  falhas_seguidas integer not null default 0 check (falhas_seguidas >= 0),
  desativado_motivo text check (length(desativado_motivo) <= 200),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (workspace_id, id)
);
create trigger webhooks_saida_atualizado before update on webhooks_saida
  for each row execute function tocar_atualizado_em();
select open_crm_proteger('webhooks_saida');

-- Cada entrega de um evento a um webhook. O corpo fica guardado: a reentrega manda exatamente o mesmo.
create table webhook_entregas (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  webhook_id uuid not null,
  evento_id uuid not null,
  evento_tipo text not null,
  corpo jsonb not null,
  status text not null default 'pendente' check (status in ('pendente', 'entregue', 'falhou')),
  tentativas integer not null default 0 check (tentativas >= 0),
  ultimo_http integer,
  ultimo_erro text check (length(ultimo_erro) <= 500),
  criado_em timestamptz not null default now(),
  entregue_em timestamptz,
  unique (workspace_id, id),
  unique (workspace_id, webhook_id, evento_id),
  constraint webhook_entregas_webhook_fk foreign key (workspace_id, webhook_id)
    references webhooks_saida (workspace_id, id) on delete cascade
);
create index webhook_entregas_recentes_idx on webhook_entregas (workspace_id, webhook_id, criado_em desc);
select open_crm_proteger('webhook_entregas');

-- Link de entrada de lead: formulário de site, n8n, Zapier. O token é o endereço (público por natureza,
-- como o action de um formulário): quem tem o link só consegue criar lead, nada mais.
create table links_entrada (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  nome text not null check (length(nome) between 1 and 80),
  token text not null unique check (token ~ '^[A-Za-z0-9_-]{32}$'),
  origem text check (length(origem) <= 100),
  funil_id uuid,
  etapa_id uuid,
  url_obrigado text check (length(url_obrigado) <= 2000),
  ativo boolean not null default true,
  recebidos integer not null default 0 check (recebidos >= 0),
  ultimo_em timestamptz,
  criado_em timestamptz not null default now(),
  unique (workspace_id, id),
  constraint links_entrada_etapa_fk foreign key (workspace_id, funil_id, etapa_id)
    references etapas (workspace_id, funil_id, id) on delete set null (funil_id, etapa_id)
);
select open_crm_proteger('links_entrada');
