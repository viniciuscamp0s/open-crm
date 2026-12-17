-- 0008: cadastro de formulário da Meta, abertura pelo WhatsApp e Groq como provedor padrão do SDR.
-- Regras em docs/cadastro-meta.md e docs/sdr.md.

set local lock_timeout = '3s';

alter table sdr_config drop constraint sdr_config_provedor_check;
alter table sdr_config add constraint sdr_config_provedor_check
  check (provedor in ('anthropic', 'openai', 'groq'));
alter table sdr_config alter column provedor set default 'groq';

create table meta_paginas (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  page_id text not null unique check (page_id ~ '^[0-9]{5,30}$'),
  nome text check (length(nome) <= 120),
  token_cifrado text not null,
  funil_id uuid,
  etapa_id uuid,
  origem text not null default 'Meta (formulário)',
  ligado boolean not null default false,
  ligado_desde timestamptz,
  abertura text[] not null check (
    cardinality(abertura) between 1 and 3
    and length(abertura[1]) between 1 and 600
    and (abertura[2] is null or length(abertura[2]) between 1 and 600)
    and (abertura[3] is null or length(abertura[3]) between 1 and 600)
  ),
  abrir boolean not null default true,
  freio_em timestamptz,
  falhas_seguidas integer not null default 0 check (falhas_seguidas >= 0),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (workspace_id, id),
  constraint meta_paginas_etapa_fk foreign key (workspace_id, funil_id, etapa_id)
    references etapas (workspace_id, funil_id, id) on delete set null (funil_id, etapa_id)
);
create trigger meta_paginas_atualizado before update on meta_paginas
  for each row execute function tocar_atualizado_em();
select open_crm_proteger('meta_paginas');

create table meta_cadastros (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  pagina_id uuid not null,
  leadgen_id text not null check (leadgen_id ~ '^[0-9]{5,30}$'),
  form_id text,
  criado_na_meta timestamptz,
  estado text not null default 'pendente'
    check (estado in ('pendente', 'aberto', 'sem_abertura', 'sem_whatsapp', 'atrasado',
      'fora_do_teste', 'ja_em_conversa', 'freio', 'erro')),
  motivo text check (length(motivo) <= 80),
  contato_id uuid,
  tentativa_em timestamptz,
  aberto_em timestamptz,
  criado_em timestamptz not null default now(),
  unique (workspace_id, id),
  unique (workspace_id, leadgen_id),
  constraint meta_cadastros_pagina_fk foreign key (workspace_id, pagina_id)
    references meta_paginas (workspace_id, id) on delete cascade,
  constraint meta_cadastros_contato_fk foreign key (workspace_id, contato_id)
    references contatos (workspace_id, id) on delete set null (contato_id)
);
create index meta_cadastros_tentativa_idx on meta_cadastros (workspace_id, tentativa_em);
select open_crm_proteger('meta_cadastros');

create table respostas_formulario (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  contato_id uuid not null,
  pares jsonb not null check (jsonb_typeof(pares) = 'array' and jsonb_array_length(pares) <= 12),
  origem text,
  recebido_em timestamptz not null default now(),
  unique (workspace_id, id),
  constraint respostas_formulario_contato_fk foreign key (workspace_id, contato_id)
    references contatos (workspace_id, id) on delete cascade
);
create index respostas_formulario_contato_idx
  on respostas_formulario (workspace_id, contato_id, recebido_em desc);
select open_crm_proteger('respostas_formulario');
