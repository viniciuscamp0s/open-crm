-- 0009: busca única da caixa e do Kanban, índices para volume e funções seguras sob RLS.

set local lock_timeout = '3s';

do $$
begin
  create extension if not exists pg_trgm;
exception when others then
  raise notice 'pg_trgm indisponível; busca segue sem índices trigramas: %', sqlerrm;
end
$$;

create or replace function open_crm_normalizar_busca(texto text) returns text
language sql immutable parallel safe
as $$
  select lower(trim(regexp_replace(
    translate(
      coalesce(texto, ''),
      'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
      'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'
    ),
    '[[:space:]]+', ' ', 'g'
  )))
$$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_trgm') then
    execute 'create index contatos_nome_trgm_idx on contatos using gin (nome_busca gin_trgm_ops)';
    execute 'create index contatos_telefone_trgm_idx on contatos using gin (telefone gin_trgm_ops)';
    execute 'create index contatos_email_trgm_idx on contatos using gin (email gin_trgm_ops)';
    execute 'create index conversas_jid_trgm_idx on conversas using gin (jid gin_trgm_ops)';
    execute 'create index mensagens_texto_trgm_idx on mensagens using gin (open_crm_normalizar_busca(texto) gin_trgm_ops)';
    execute 'create index negocios_titulo_trgm_idx on negocios using gin (open_crm_normalizar_busca(titulo) gin_trgm_ops)';
  end if;
exception when undefined_object then
  raise notice 'pg_trgm fora do search_path; busca segue sem índices trigramas: %', sqlerrm;
end
$$;

-- Desempate por id: a paginação por cursor lê direto do índice, sem reordenar a coluna ou a lista inteira.
create index negocios_quadro_cursor_idx on negocios (workspace_id, funil_id, status, etapa_id, posicao, id);
drop index if exists negocios_quadro_idx;
create index conversas_cursor_idx on conversas (workspace_id, ultima_mensagem_em desc nulls last, id desc);
drop index if exists conversas_recentes_idx;
create index mensagens_cursor_idx on mensagens (workspace_id, conversa_id, criado_em desc, id desc);
drop index if exists mensagens_conversa_idx;
create index negocios_atualizado_idx on negocios (workspace_id, atualizado_em desc);
create index contatos_atualizado_idx on contatos (workspace_id, atualizado_em desc);
create index linha_etapa_idx on linha_do_tempo (workspace_id, negocio_id) where tipo = 'etapa_mudou';

-- Busca da caixa de entrada e do Kanban (server/crm/busca.ts monta os padrões).
--
-- Por que funções "security definer": com o RLS ligado, o Postgres só usa um índice no operador LIKE depois
-- de aplicar a política, então o índice trigrama nunca entra e cada busca lê todas as mensagens. Estas
-- funções rodam como dono das tabelas e por isso filtram o espaço elas mesmas, sempre pelo espaço da
-- transação (nunca por parâmetro), e devolvem só ids. Sem espaço na transação, devolvem vazio.
-- Um UNION por origem, em vez de OR: cada ramo usa o próprio índice.
-- force_custom_plan: o padrão é conhecido na hora de planejar, e termo curto não força o índice à toa.

create function open_crm_buscar_contatos(p_nome text, p_frase text, p_telefones text[], p_com_negocios boolean)
returns setof uuid
language plpgsql stable security definer
set search_path = pg_catalog, public
set plan_cache_mode = force_custom_plan
as $$
declare
  ws uuid := nullif(current_setting('app.workspace_id', true), '')::uuid;
begin
  if ws is null then
    return;
  end if;
  return query
    select c.id from contatos c where c.workspace_id = ws and c.nome_busca like p_nome
    union
    select c.id from contatos c where c.workspace_id = ws and c.email like p_frase
    union
    select c.id from contatos c where c.workspace_id = ws and c.telefone like any (p_telefones)
    union
    -- O número pode existir só no endereço da conversa. @lid é um identificador anônimo, nunca telefone.
    select v.contato_id from conversas v
      where v.workspace_id = ws and v.jid like any (p_telefones) and v.jid like '%@s.whatsapp.net'
    union
    select c.id from contatos c join empresas e on e.workspace_id = ws and e.id = c.empresa_id
      where c.workspace_id = ws and e.nome_busca like p_nome;
  if length(p_frase) >= 5 then
    return query
      select distinct v.contato_id from mensagens m
        join conversas v on v.workspace_id = ws and v.id = m.conversa_id
        where m.workspace_id = ws and open_crm_normalizar_busca(m.texto) like p_frase;
  end if;
  if p_com_negocios then
    return query
      select n.contato_id from negocios n
        where n.workspace_id = ws and n.contato_id is not null and open_crm_normalizar_busca(n.titulo) like p_nome
      union
      select n.contato_id from negocios n join empresas e on e.workspace_id = ws and e.id = n.empresa_id
        where n.workspace_id = ws and n.contato_id is not null and e.nome_busca like p_nome;
  end if;
end
$$;

create function open_crm_buscar_negocios(p_nome text, p_frase text, p_telefones text[])
returns setof uuid
language plpgsql stable security definer
set search_path = pg_catalog, public
set plan_cache_mode = force_custom_plan
as $$
declare
  ws uuid := nullif(current_setting('app.workspace_id', true), '')::uuid;
begin
  if ws is null then
    return;
  end if;
  return query
    select n.id from negocios n
      where n.workspace_id = ws and n.contato_id in (
        select * from open_crm_buscar_contatos(p_nome, p_frase, p_telefones, false)
      )
    union
    select n.id from negocios n
      where n.workspace_id = ws and open_crm_normalizar_busca(n.titulo) like p_nome
    union
    select n.id from negocios n join empresas e on e.workspace_id = ws and e.id = n.empresa_id
      where n.workspace_id = ws and e.nome_busca like p_nome;
end
$$;

revoke all on function open_crm_buscar_contatos(text, text, text[], boolean) from public;
revoke all on function open_crm_buscar_negocios(text, text, text[]) from public;
grant execute on function open_crm_buscar_contatos(text, text, text[], boolean) to open_crm_app;
grant execute on function open_crm_buscar_negocios(text, text, text[]) to open_crm_app;
