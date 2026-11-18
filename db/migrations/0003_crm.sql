-- 0003: núcleo do CRM (empresas-clientes, contatos, funis, etapas, negócios, linha do tempo).
-- Toda ligação usa chave composta (workspace_id, id): o banco recusa apontar para outro espaço.
-- "on delete set null (coluna)" zera só a coluna da ligação, nunca o workspace_id.

create table empresas (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  nome text not null check (length(nome) between 1 and 200),
  -- Nome sem acento e em minúsculas, mantido pelo código (lib/texto.ts), para a busca.
  nome_busca text not null,
  site text,
  telefone text,
  email text,
  notas text,
  campos jsonb not null default '{}',
  criado_por text references "user" ("id") on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (workspace_id, id)
);
create index empresas_busca_idx on empresas (workspace_id, nome_busca);
create trigger empresas_atualizado before update on empresas
  for each row execute function tocar_atualizado_em();
select open_crm_proteger('empresas');

create table contatos (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  nome text not null check (length(nome) between 1 and 200),
  nome_busca text not null,
  -- Só dígitos, com o código do país (lib/telefone.ts).
  telefone text check (telefone ~ '^[0-9]{8,15}$'),
  email text check (email = lower(email)),
  empresa_id uuid,
  origem text,
  notas text,
  campos jsonb not null default '{}',
  chave_externa text,
  criado_por text references "user" ("id") on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (workspace_id, id),
  constraint contatos_empresa_fk foreign key (workspace_id, empresa_id)
    references empresas (workspace_id, id) on delete set null (empresa_id)
);
-- Um telefone, um contato por espaço: a conversa de WhatsApp (etapa 2) nunca se divide em duas.
create unique index contatos_telefone_unico on contatos (workspace_id, telefone) where telefone is not null;
create unique index contatos_chave_externa_unica on contatos (workspace_id, chave_externa)
  where chave_externa is not null;
create index contatos_busca_idx on contatos (workspace_id, nome_busca);
create index contatos_email_idx on contatos (workspace_id, email);
create index contatos_empresa_idx on contatos (workspace_id, empresa_id);
create trigger contatos_atualizado before update on contatos
  for each row execute function tocar_atualizado_em();
select open_crm_proteger('contatos');

create table funis (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  nome text not null check (length(nome) between 1 and 80),
  padrao boolean not null default false,
  posicao integer not null default 0,
  criado_em timestamptz not null default now(),
  unique (workspace_id, id)
);
create unique index funis_um_padrao on funis (workspace_id) where padrao;
select open_crm_proteger('funis');

create table etapas (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  funil_id uuid not null,
  nome text not null check (length(nome) between 1 and 60),
  cor text not null default '#64748b' check (cor ~ '^#[0-9a-f]{6}$'),
  posicao integer not null default 0,
  prazo_dias integer check (prazo_dias between 1 and 365),
  probabilidade integer not null default 0 check (probabilidade between 0 and 100),
  unique (workspace_id, id),
  unique (workspace_id, funil_id, id),
  constraint etapas_funil_fk foreign key (workspace_id, funil_id)
    references funis (workspace_id, id) on delete cascade
);
create index etapas_funil_idx on etapas (workspace_id, funil_id, posicao);
select open_crm_proteger('etapas');

create table negocios (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  titulo text not null check (length(titulo) between 1 and 200),
  -- Dinheiro em centavos inteiros: soma sem erro de arredondamento.
  valor_centavos bigint not null default 0 check (valor_centavos between 0 and 99999999999999),
  funil_id uuid not null,
  etapa_id uuid not null,
  contato_id uuid,
  empresa_id uuid,
  responsavel_id text,
  status text not null default 'aberto' check (status in ('aberto', 'ganho', 'perdido')),
  motivo_perda text,
  fechado_em timestamptz,
  previsao_fechamento date,
  -- Ordem dentro da coluna do kanban (lib/kanban.ts).
  posicao double precision not null default 0,
  etapa_desde timestamptz not null default now(),
  campos jsonb not null default '{}',
  chave_externa text,
  criado_por text references "user" ("id") on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (workspace_id, id),
  constraint negocios_perda_tem_motivo check (status <> 'perdido' or length(coalesce(motivo_perda, '')) > 0),
  constraint negocios_fechado_tem_data check ((status = 'aberto') = (fechado_em is null)),
  -- A etapa tem de ser do mesmo funil do negócio.
  constraint negocios_etapa_fk foreign key (workspace_id, funil_id, etapa_id)
    references etapas (workspace_id, funil_id, id),
  constraint negocios_contato_fk foreign key (workspace_id, contato_id)
    references contatos (workspace_id, id) on delete set null (contato_id),
  constraint negocios_empresa_fk foreign key (workspace_id, empresa_id)
    references empresas (workspace_id, id) on delete set null (empresa_id),
  -- Responsável é sempre membro do mesmo espaço; saiu do espaço, o negócio fica sem responsável.
  constraint negocios_responsavel_fk foreign key (workspace_id, responsavel_id)
    references membros (workspace_id, user_id) on delete set null (responsavel_id)
);
create unique index negocios_chave_externa_unica on negocios (workspace_id, chave_externa)
  where chave_externa is not null;
create index negocios_quadro_idx on negocios (workspace_id, funil_id, status, etapa_id, posicao);
create index negocios_contato_idx on negocios (workspace_id, contato_id);
create index negocios_empresa_idx on negocios (workspace_id, empresa_id);

-- etapa_desde muda em todo caminho que troca a etapa (tela, importação, API, automação).
create function negocios_antes_de_atualizar() returns trigger
language plpgsql
as $$
begin
  new.atualizado_em := now();
  if new.etapa_id is distinct from old.etapa_id then
    new.etapa_desde := now();
  end if;
  return new;
end
$$;
create trigger negocios_atualizado before update on negocios
  for each row execute function negocios_antes_de_atualizar();
select open_crm_proteger('negocios');

create table linha_do_tempo (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  tipo text not null check (tipo ~ '^[a-z_]{2,40}$'),
  contato_id uuid,
  empresa_id uuid,
  negocio_id uuid,
  autor_id text references "user" ("id") on delete set null,
  texto text check (length(texto) <= 5000),
  dados jsonb not null default '{}',
  criado_em timestamptz not null default now(),
  unique (workspace_id, id),
  constraint linha_contato_fk foreign key (workspace_id, contato_id)
    references contatos (workspace_id, id) on delete set null (contato_id),
  constraint linha_empresa_fk foreign key (workspace_id, empresa_id)
    references empresas (workspace_id, id) on delete set null (empresa_id),
  constraint linha_negocio_fk foreign key (workspace_id, negocio_id)
    references negocios (workspace_id, id) on delete set null (negocio_id)
);
create index linha_contato_idx on linha_do_tempo (workspace_id, contato_id, criado_em desc);
create index linha_empresa_idx on linha_do_tempo (workspace_id, empresa_id, criado_em desc);
create index linha_negocio_idx on linha_do_tempo (workspace_id, negocio_id, criado_em desc);
select open_crm_proteger('linha_do_tempo');
