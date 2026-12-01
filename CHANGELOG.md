# Changelog

## 2026-11-30

- SDR, regra fixa "Qualificação leve" (`lib/sdr/regras-fixas.ts`): a primeira mensagem pede no máximo uma coisa
  simples, nunca questionário nem dado técnico; antes de chamar a equipe, só o essencial que as instruções marcam
  como mínimo; o resto vai numa única mensagem final opcional, junto do encaminhamento, que nunca o segura. Motivo
  medido: a abertura que pedia três dados ficava sem resposta em 42 a 44% das conversas, contra 28% na média.
- `docs/sdr.md` e a skill `prompt-do-sdr` explicam a regra e como marcar o mínimo nas instruções da empresa.

## 2026-11-26

- `AGENTS.md`, regra 11: defeito só se afirma depois de reproduzido 3 de 3 vezes contra um controle que não falha,
  mudando uma condição de cada vez, e a correção vem com teste de regressão.
- `AGENTS.md`, regra 12: mudança de tela se confere na largura de celular e como usuário com pressa (clique duplo,
  duas abas, botão voltar, conexão perdida no meio).
- `ferramentas/publicar.mjs`: publicação sem IA (varredura de privacidade, testes, commit só dos arquivos do
  repositório e push pelo gancho).
