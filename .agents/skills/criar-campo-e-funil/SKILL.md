---
name: criar-campo-e-funil
description: Monta funis, etapas e campos personalizados do OPEN-CRM a partir do processo de venda da pessoa. Use quando pedirem um funil novo, etapas, ou campos como origem do lead, orçamento ou data de visita.
---

# Criar campo e funil

1. Desenhe com a pessoa as etapas do processo (verbo de quem vende: "Proposta enviada", não "Proposta"), com:
   cor, prazo em dias (passou disso, o negócio aparece como parado) e probabilidade de fechar (vale para o valor
   ponderado do painel).
2. Para cada informação que a equipe precisa guardar, escolha o tipo: texto, número, moeda, data, seleção (com as
   opções), sim/não, telefone ou e-mail. O nome do campo gera uma chave que nunca muda; renomear depois só troca o rótulo.
3. Decida em qual etapa cada campo de negócio passa a ser obrigatório (o negócio não entra nela sem o campo).
4. Crie em Configurações → Funis e etapas e Configurações → Campos personalizados (só dono e admin). Em lote, use as
   funções `salvarFunil`, `salvarEtapa`, `criarCampo` e `definirObrigatorioNaEtapa` de `server/crm/` num script com
   um `Ctx` de admin.
5. Campo errado não se apaga: arquive (os valores antigos continuam guardados).
