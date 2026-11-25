# Follow-up e nutrição semanal

Mensagens **prontas, sem IA**, para quem parou de responder. Configuração na tela Configurações > Follow-up: textos e
esperas editáveis, variável `{nome}` (primeiro nome do contato; sem nome, a frase se ajeita sozinha).

## O caminho de uma conversa

```
nossa mensagem (SDR ou equipe) ──► cadência: passo 1, 2, 3... (cada um espera o seu tempo)
último passo enviado ──► nutrição: uma mensagem por semana, em rodízio, sem fim
o contato responde ──► para (e recomeça quando a nossa próxima mensagem sair)
pediu para sair ou recusou ("não tenho interesse") · atendimento humano · negócio ganho ou perdido ──► para
```

A regra pura mora em `lib/follow-up/cadencia.ts`; o motor, em `server/follow-up/motor.ts`; o liga e desliga, em
`server/follow-up/estado.ts`.

## Horário permitido

Segunda a sexta das 08h às 18h e sábado das 09h às 12h, no fuso `OPEN_CRM_FUSO` (padrão Brasília). **Nunca domingo.**
Passo que cairia fora disso espera o começo da próxima faixa (`lib/follow-up/janela.ts`). Se a fila atrasar e a tarefa
rodar fora do horário, ela não envia: reagenda para a próxima faixa. A resposta do SDR a quem escreveu não passa por
essa janela (quem escreveu às 21h recebe resposta às 21h).

## Quando para

| Motivo gravado | Quando |
|---|---|
| `respondeu` | O contato escreveu |
| `pediu_sair` | O contato pediu para sair |
| `humano` | Atendimento humano assumiu a conversa |
| `negocio_fechado` | Todos os negócios do contato estão ganhos ou perdidos |
| `desligado` / `modo_teste` | O follow-up foi desligado, ou o modo teste não inclui este número |
| `fim` | Acabaram os passos e a nutrição está desligada |

## Segurança contra repetição

Cada conversa tem uma `geracao` em `follow_ups`. Recomeçar ou parar sobe a geração, e a tarefa da fila leva a geração
de quando nasceu: tarefa velha chega, confere e não faz nada. No envio, a mensagem é gravada e o estado avança na mesma
transação, antes de sair para o WhatsApp; uma repetição depois de queda encontra o estado já adiante. Cada envio
aparece na conversa, com o autor "Follow-up" ou "Nutrição".

## Testar com o próprio número

Ligue em modo **Teste** com o seu número: só a sua conversa recebe a cadência. Para ver um passo sem esperar, use uma
espera curta (5 minutos) no primeiro passo, dentro do horário permitido. Depois mude para **Real**.
