# Observabilidade

Sem ferramenta paga e sem telemetria: tudo sai no log do processo e em duas rotas de saúde.

| Regra | Onde |
|---|---|
| Toda requisição tem `X-Request-Id` (gerado ou aceito do proxy, devolvido na resposta) | `proxy.ts` |
| Log em JSON, uma linha por evento: `ts`, `nivel`, `escopo`, `msg`, `requestId` e campos | `server/log.ts` |
| Campo com nome de segredo (senha, token, chave, cookie...) sai como `[redigido]` | `lib/redigir.ts` |
| Erro inesperado registra a pilha completa e o contexto (espaço, `requestId`); a tela recebe só o código | `server/crm/base.ts` |
| Consulta acima de 300 ms vira `consulta_lenta` com a duração e o SQL, sem os valores | `server/db/index.ts` |
| `/api/health`: o processo responde (sem tocar no banco) | `app/api/health/route.ts` |
| `/api/health/deep`: banco e fila com o tempo de cada um; 503 se o banco cai. Com `Authorization: Bearer <OPEN_CRM_SEGREDO_INTERNO>`, mostra memória, CPU e a fila | `app/api/health/deep/route.ts` |
| Fila: pendentes e atraso da mais velha no health; tarefa que falha registra o motivo | `server/fila/fila.ts` |

Nível do log: `LOG_NIVEL` (`debug`, `info`, `aviso`, `erro`). `aviso` e `erro` vão para o stderr.

**Nunca** coloque segredo, senha ou dado pessoal dentro de `msg`: a redação limpa campos pelo nome, não texto montado
à mão.

A tabela de mensagens do log com causa e solução está em `docs/erros.md`.
