-- 0002: espaços de trabalho, membros, convites, instalação e a base do isolamento.
--
-- Como o isolamento funciona (docs/banco.md):
--   1. O código de tela roda numa transação que troca o papel para open_crm_app e grava o espaço em
--      app.workspace_id (server/db/contexto.ts). open_crm_app não é dono das tabelas, então o RLS vale
--      mesmo quando a conexão é de superusuário (docker) ou do dono do banco (Supabase, Neon).
--   2. open_crm_proteger(tabela) liga o RLS, cria a política "só o espaço atual" e dá os grants.
--      Toda tabela de negócio, oficial ou de custom/migrations, passa por ela.
--   3. Toda ligação entre tabelas usa chave estrangeira composta (workspace_id, id).

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'open_crm_app') then
    create role open_crm_app nologin;
  end if;
  -- Quem conecta precisa poder assumir o papel (SET ROLE). Superusuário já pode.
  if not pg_has_role(current_user, 'open_crm_app', 'MEMBER') then
    execute format('grant open_crm_app to %I', current_user);
  end if;
end
$$;

-- O espaço da transação atual; nulo quando ninguém gravou (então nenhuma linha passa no RLS).
create function espaco_atual() returns uuid
language sql stable
as $$ select nullif(current_setting('app.workspace_id', true), '')::uuid $$;

create function open_crm_proteger(tabela regclass) returns void
language plpgsql
as $$
begin
  execute format('alter table %s enable row level security', tabela);
  execute format(
    'create policy espaco_isolado on %s for all to open_crm_app '
    'using (workspace_id = espaco_atual()) with check (workspace_id = espaco_atual())',
    tabela
  );
  execute format('grant select, insert, update, delete on %s to open_crm_app', tabela);
end
$$;
revoke all on function open_crm_proteger(regclass) from public;

create function tocar_atualizado_em() returns trigger
language plpgsql
as $$
begin
  new.atualizado_em := now();
  return new;
end
$$;

grant select ("id", "name", "email", "image") on "user" to open_crm_app;

create table workspaces (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(nome) between 1 and 120),
  criado_por text references "user" ("id") on delete set null,
  criado_em timestamptz not null default now()
);

-- O próprio espaço só se lê e se renomeia de dentro dele.
alter table workspaces enable row level security;
create policy espaco_proprio on workspaces for select to open_crm_app using (id = espaco_atual());
create policy espaco_proprio_update on workspaces for update to open_crm_app
  using (id = espaco_atual()) with check (id = espaco_atual());
grant select, update (nome) on workspaces to open_crm_app;

create table membros (
  workspace_id uuid not null references workspaces (id) on delete cascade,
  user_id text not null references "user" ("id") on delete cascade,
  papel text not null check (papel in ('dono', 'admin', 'membro')),
  criado_em timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index membros_user_idx on membros (user_id);
select open_crm_proteger('membros');

create table convites (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  -- Só o hash: quem lê o banco não consegue usar um convite pendente.
  token_hash text not null unique,
  papel text not null check (papel in ('admin', 'membro')),
  criado_por text references "user" ("id") on delete set null,
  criado_em timestamptz not null default now(),
  expira_em timestamptz not null,
  aceito_em timestamptz,
  aceito_por text references "user" ("id") on delete set null,
  cancelado_em timestamptz,
  unique (workspace_id, id)
);
select open_crm_proteger('convites');

-- Chave e valor da instalação inteira (primeiro acesso, dono da instalação, marca). Só o caminho de
-- sistema lê: open_crm_app não tem grant nenhum aqui.
create table instalacao (
  chave text primary key,
  valor jsonb not null,
  atualizado_em timestamptz not null default now()
);
alter table instalacao enable row level security;
