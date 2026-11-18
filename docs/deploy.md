# Instalação e deploy

## Docker (recomendado)

1. Copie `.env.example` para `.env` e preencha `BETTER_AUTH_SECRET`, `OPEN_CRM_SEGREDO_INTERNO`,
   `OPEN_CRM_CHAVE_CIFRA` (cada um com `openssl rand -base64 48`, valores diferentes), `APP_URL` e `POSTGRES_PASSWORD`.
2. `docker compose up -d --build`
3. `docker compose logs app` mostra a **chave do primeiro acesso**. Abra `APP_URL/primeiro-acesso`, cole a chave e
   crie a conta de quem administra. A porta fecha depois disso.

O `docker-compose.yml` sobe o app e um Postgres 17 com volume próprio. O app migra o banco sozinho ao subir e recusa
subir com o ambiente errado (a mensagem diz a variável e a solução).

## Postgres de fora (Supabase, Neon, outro)

Aponte `DATABASE_URL` para ele (formato `postgres://usuario:senha@host:5432/banco`). O usuário precisa poder criar
tabelas e o papel `open_crm_app` (a primeira migração cria e se dá acesso a ele). O app usa só configuração de
transação, então funciona atrás de pooler em modo transação; a migração, porém, usa trava de sessão: rode-a pela
conexão direta ou em modo sessão (ou deixe `OPEN_CRM_MIGRAR_NO_BOOT=0` e rode `npm run db:migrar` com a URL direta).

## Sem Docker

```bash
npm ci
npm run build
npm start
```

`npm start` sobe na porta 3000. Variáveis no ambiente ou num `.env` carregado pelo seu gerenciador de processo.

## Domínio e https

O `docker-compose.yml` abre a porta 3000 só para a própria máquina (`127.0.0.1`). Para usar pela internet, ponha
um proxy reverso com https na frente (Caddy é o mais simples: `crm.suaempresa.com.br { reverse_proxy localhost:3000 }`
emite o certificado sozinho), use `APP_URL` com `https://` e ponha o IP do proxy em `OPEN_CRM_PROXIES` se ele não
estiver na mesma máquina. Sem https, senha e sessão trafegam abertas.

## Variáveis

A lista completa, com o que cada uma faz, está em `.env.example` (e, no código, em `lib/ambiente.ts`).

## WhatsApp (opcional)

Preencha `EVOLUTION_API_KEY`, `EVOLUTION_URL=http://evolution:8080` e `OPEN_CRM_WEBHOOK_URL=http://app:3000` e suba com
`docker compose --profile whatsapp up -d --build`. Sem essas variáveis, o CRM funciona normalmente, sem WhatsApp. Passo a
passo e erros comuns em `docs/canais.md`.

## Webhooks para a rede interna

Por segurança, o webhook de saída só chama endereço `https` público. Se o destino é seu e roda na mesma máquina ou
rede (n8n no mesmo docker-compose, por exemplo), ligue `OPEN_CRM_WEBHOOK_REDE_INTERNA=1`. Detalhes em `docs/api.md`.

## Tarefas agendadas

Por padrão, o relógio interno roda a fila a cada 30 segundos. Com várias instâncias, todas podem rodar: a reserva no
banco garante que cada tarefa roda uma vez. Se preferir um cron externo, desligue o relógio (`OPEN_CRM_RELOGIO=0`) e
chame a cada minuto:

```bash
curl -X POST -H "Authorization: Bearer $OPEN_CRM_SEGREDO_INTERNO" https://seu-crm/api/interno/tick
```

## Saúde

- `GET /api/health`: o processo está de pé (use no healthcheck do Docker, já configurado).
- `GET /api/health/deep`: banco e fila; responde 503 se o banco cai. Detalhes com o segredo interno
  (`docs/observabilidade.md`).

## Backup

O dado mora no Postgres. No Docker, um backup diário simples:

```bash
docker compose exec -T db pg_dump -U opencrm opencrm | gzip > backup-$(date +%F).sql.gz
```

Guarde fora do servidor. Restaurar: `gunzip -c backup.sql.gz | docker compose exec -T db psql -U opencrm opencrm`.
