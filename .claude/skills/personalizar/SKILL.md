---
name: personalizar
description: Personaliza o OPEN-CRM para um negócio (marca, funil, campos, papéis, tabela própria). Use quando a pessoa pedir para adaptar o CRM ao negócio dela.
---

# Personalizar o OPEN-CRM

Primeiro o que não precisa de código; código só quando a tela não resolve.

1. Entenda o negócio: o que vende, como é o caminho de venda, que informação a equipe precisa guardar.
2. Pela tela (Configurações), ou guiando a pessoa: marca (nome, logo, cor), funis e etapas
   (`docs/personalizacao.md`), campos personalizados e obrigatoriedade por etapa (skill `criar-campo-e-funil`), equipe.
3. Precisa de tabela própria? Crie `custom/migrations/9000_<nome>.sql` seguindo o modelo de `custom/LEIA-ME.md`
   (sempre `workspace_id`, chave composta e `open_crm_proteger`). Espelhe em `server/db/tipos.ts`.
4. Código novo segue `AGENTS.md`: regra em `lib/`, I/O em `server/` com `rodar()`, teste junto.
5. Antes de commitar: `npm run verificar`. O teste de isolamento precisa passar.
