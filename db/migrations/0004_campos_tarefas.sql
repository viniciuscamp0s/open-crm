-- 0004: campos personalizados (com obrigatoriedade por etapa) e tarefas.

create table campos_def (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  entidade text not null check (entidade in ('contato', 'empresa', 'negocio')),
  -- A chave é o nome do valor dentro de "campos" (jsonb) e nunca muda; renomear muda só o rótulo.
  chave text not null check (chave ~ '^[a-z][a-z0-9_]{0,39}$'),
  rotulo text not null check (length(rotulo) between 1 and 60),
  tipo text not null check (tipo in ('texto', 'numero', 'moeda', 'data', 'selecao', 'sim_nao', 'telefone', 'email')),
  -- Para "selecao": lista de { id, rotulo }. O id da opção é o valor guardado.
  opcoes jsonb not null default '[]',
  arquivado boolean not null default false,
  posicao integer not null default 0,
  criado_em timestamptz not null default now(),
  unique (workspace_id, id),
  unique (workspace_id, entidade, chave)
);
select open_crm_proteger('campos_def');

create table campos_etapa (
  workspace_id uuid not null references workspaces (id) on delete cascade,
  campo_id uuid not null,
  etapa_id uuid not null,
  obrigatorio boolean not null default true,
  primary key (workspace_id, campo_id, etapa_id),
  constraint campos_etapa_campo_fk foreign key (workspace_id, campo_id)
    references campos_def (workspace_id, id) on delete cascade,
  constraint campos_etapa_etapa_fk foreign key (workspace_id, etapa_id)
    references etapas (workspace_id, id) on delete cascade
);
select open_crm_proteger('campos_etapa');

create table tarefas (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  titulo text not null check (length(titulo) between 1 and 200),
  descricao text check (length(descricao) <= 5000),
  vence_em timestamptz,
  concluida_em timestamptz,
  responsavel_id text,
  contato_id uuid,
  empresa_id uuid,
  negocio_id uuid,
  criado_por text references "user" ("id") on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (workspace_id, id),
  constraint tarefas_responsavel_fk foreign key (workspace_id, responsavel_id)
    references membros (workspace_id, user_id) on delete set null (responsavel_id),
  constraint tarefas_contato_fk foreign key (workspace_id, contato_id)
    references contatos (workspace_id, id) on delete cascade,
  constraint tarefas_empresa_fk foreign key (workspace_id, empresa_id)
    references empresas (workspace_id, id) on delete cascade,
  constraint tarefas_negocio_fk foreign key (workspace_id, negocio_id)
    references negocios (workspace_id, id) on delete cascade
);
create index tarefas_agenda_idx on tarefas (workspace_id, concluida_em, vence_em);
create index tarefas_responsavel_idx on tarefas (workspace_id, responsavel_id, concluida_em, vence_em);
create trigger tarefas_atualizado before update on tarefas
  for each row execute function tocar_atualizado_em();
select open_crm_proteger('tarefas');
