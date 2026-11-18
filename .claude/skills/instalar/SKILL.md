---
name: instalar
description: Instala o OPEN-CRM do zero (Docker ou Node), gera os segredos, sobe o banco e conduz o primeiro acesso. Use quando a pessoa pedir para instalar, subir ou colocar o CRM no ar.
---

# Instalar o OPEN-CRM

Você faz; não mande a pessoa fazer o que você consegue rodar. Nunca mostre segredo no chat.

1. Confira os requisitos: Docker com Compose, ou Node 22+ e um Postgres 17; memória de 2 GB no mínimo (o build
   chega a 1,7 GB) e 4 GB recomendados (números medidos no `README.md`, seção Requisitos).
2. Copie `.env.example` para `.env`. Gere cada segredo com `openssl rand -base64 48` (valores diferentes) para
   `BETTER_AUTH_SECRET`, `OPEN_CRM_SEGREDO_INTERNO` e `OPEN_CRM_CHAVE_CIFRA`, e `POSTGRES_PASSWORD` com
   `openssl rand -hex 24`. Escreva direto no arquivo, sem imprimir os valores.
3. Pergunte só o que é decisão da pessoa: o endereço público (`APP_URL`) e, se não for usar o Postgres do Docker,
   a `DATABASE_URL` dela.
4. Suba: `docker compose up -d --build` (ou `npm ci && npm run build && npm start`).
5. Confira: `curl -s localhost:3000/api/health` responde `{"ok":true,...}`. Se o app não subir, leia
   `docker compose logs app`: a mensagem diz a variável e a solução (tabela completa em `docs/erros.md`).
6. Pegue a chave do primeiro acesso no log (`docker compose logs app | grep -A1 "Chave do primeiro acesso"`) e passe à
   pessoa junto com o link `APP_URL/primeiro-acesso`. Essa chave só serve uma vez e é o único segredo que ela precisa ver.
7. Explique o backup (seção Backup de `docs/deploy.md`) e ofereça agendar.
