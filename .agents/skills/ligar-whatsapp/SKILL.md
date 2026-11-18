---
name: ligar-whatsapp
description: Liga o WhatsApp do OPEN-CRM pela Evolution API (Docker), conecta o número por QR ou código de pareamento e confere a ida e volta de uma mensagem. Use quando a pessoa pedir para conectar o WhatsApp, ligar a caixa de entrada ou o SDR.
---

# Ligar o WhatsApp

Você faz; não mande a pessoa fazer o que você consegue rodar. Nunca mostre a chave no chat. Referência: `docs/canais.md`.

1. Confira que o CRM já sobe (skill `instalar`).
2. No `.env`: gere `EVOLUTION_API_KEY` com `openssl rand -hex 32`, defina `EVOLUTION_URL=http://evolution:8080` e
   `OPEN_CRM_WEBHOOK_URL=http://app:3000`. Fora do Docker, use os endereços reais (a Evolution precisa alcançar o CRM).
3. Suba: `docker compose --profile whatsapp up -d --build`. Confira `docker compose ps` (evolution "running") e
   `docker compose logs evolution --tail 30` sem erro de banco.
4. Peça à pessoa para abrir Configurações > WhatsApp e escolher:
   - **QR code**: no celular, WhatsApp > Aparelhos conectados > Conectar um aparelho;
   - **Código de pareamento** (quem só tem o celular): digitar o número, depois no celular WhatsApp > Aparelhos
     conectados > Conectar com número de telefone, e digitar o código da tela.
5. Quando a tela mostrar "Conectado", peça uma mensagem de outro celular para o número conectado e confira que ela
   aparece em Conversas. Responda pela tela e confira que chegou.
6. Se não chegar, leia `docker compose logs app --tail 50` e procure `webhook_recusado` ou `evolution_falhou`; a tabela
   de erros comuns está em `docs/canais.md`.

Não ligue o SDR nem o follow-up aqui: isso é da skill `prompt-do-sdr` e da tela de Follow-up, sempre em modo teste
primeiro.
