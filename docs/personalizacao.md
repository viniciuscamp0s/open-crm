# Personalização

## Sem código (na tela)

| O que | Onde | Quem |
|---|---|---|
| Nome, logo e cor da marca | Configurações → Marca | Dono da instalação (a primeira conta) |
| Funis e etapas (nome, cor, ordem, prazo em dias, probabilidade) | Configurações → Funis e etapas | Dono e admin |
| Campos personalizados e obrigatoriedade por etapa | Configurações → Campos personalizados | Dono e admin |
| Equipe, papéis e convites | Configurações → Equipe | Dono e admin |
| Outro espaço de trabalho, com dados separados | Configurações → Espaço de trabalho | Dono da instalação |

A assinatura "Criado por viniciuscamp0s_" no rodapé faz parte do projeto. A licença MIT permite mudar o que quiser,
desde que o aviso de licença (`LICENSE`) continue no código.

## Com código: a pasta `custom/`

`custom/` é sua. Atualizações do OPEN-CRM nunca escrevem nela, então o que mora ali sobrevive a um `git pull`.

- **Migrações próprias:** `custom/migrations/9000_<nome>.sql` em diante (faixa 9000 a 9999). Elas rodam junto
  com as oficiais, na ordem do número. Modelo de tabela isolada por espaço em `custom/LEIA-ME.md`.
- **O resto do código** também é seu: mudar uma tela ou uma regra é permitido. Para atualizar depois sem dor, prefira
  acrescentar arquivo novo a reescrever arquivo existente, e rode `npm run verificar` antes de commitar.

## Pedindo à IA

As skills em `.claude/skills/` (Claude Code) e `.agents/skills/` (Codex e outras) conduzem o passo a passo:
`instalar`, `personalizar` e `criar-campo-e-funil`.
