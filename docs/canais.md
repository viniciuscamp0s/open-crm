# WhatsApp (canal de conversa)

O OPEN-CRM conversa pelo WhatsApp através da **Evolution API** (WhatsApp não oficial, código aberto), que roda ao
lado do CRM. Cada espaço de trabalho conecta o seu número. O WhatsApp oficial da Meta fica para depois: o envio e a
leitura passam por um ponto só (`server/whatsapp/evolution.ts`), então um canal novo entra sem mexer no resto.

## Ligar na instalação

1. No `.env`: `EVOLUTION_API_KEY` com um valor aleatório (`openssl rand -hex 32`), `EVOLUTION_URL=http://evolution:8080`
   e `OPEN_CRM_WEBHOOK_URL=http://app:3000` (o endereço que a Evolution usa para avisar o CRM, dentro do Docker).
2. Suba com o perfil do WhatsApp: `docker compose --profile whatsapp up -d --build`.
3. No CRM: Configurações > WhatsApp > **Gerar QR code** (ler com o celular) ou **Código de pareamento** (para quem só
   tem o celular: digita o código em WhatsApp > Aparelhos conectados > Conectar com número de telefone).

Sem Docker, rode a Evolution onde quiser e aponte `EVOLUTION_URL` para ela. `OPEN_CRM_WEBHOOK_URL` tem de ser um
endereço que a Evolution alcança; vazio, vale o `APP_URL`.

## Como uma mensagem entra

1. A Evolution chama `POST /api/whatsapp/webhook/<instância>` com o cabeçalho `x-open-crm-webhook: <segredo>`.
2. A rota (`app/api/whatsapp/webhook/[instancia]/route.ts`) acha o espaço pela instância e compara o segredo em
   tempo constante com o hash guardado. Instância desconhecida e segredo errado recebem a mesma resposta (401).
   Corpo acima de 1 MB recebe 413.
3. `lib/whatsapp/evento.ts` lê o evento (regra pura, testada) e recusa o que não é conversa um a um.
4. `server/whatsapp/entrada.ts` grava tudo numa transação só: contato e conversa (cria na primeira vez), a mensagem,
   a parada do follow-up, o pedido de saída e a tarefa do SDR.

O segredo do webhook é gerado a cada conexão, vai só para a Evolution e o banco guarda o sha256 dele. Conectar de novo
troca o segredo: o anterior deixa de valer.

## Regras que nunca mudam

| Regra | Onde |
|---|---|
| Grupo (`@g.us`), lista de transmissão (`@broadcast`), status e canal (`@newsletter`) são ignorados, na entrada e no envio | `lib/whatsapp/evento.ts` |
| A mesma mensagem entregue duas vezes grava uma vez só (índice único do id do WhatsApp por espaço) e gera uma resposta só | `server/whatsapp/entrada.ts` |
| Contato `@lid` (identificador anônimo) só ganha telefone quando o próprio evento traz o número real; senão fica sem telefone. O número do lid nunca vira telefone | `lib/whatsapp/evento.ts` |
| Mensagem que sai do próprio celular: se é eco de um envio do CRM, só confirma o envio; se é alguém da equipe e o SDR está ligado, a conversa passa para atendimento humano | `server/whatsapp/entrada.ts` |
| Quem escreve "sair", "parar", "me tira da lista" e parecidos, ou recusa de forma explícita ("não tenho interesse", "quem te deu meu número"), não recebe mais nada automático; escrever de novo (sem ser outro pedido de saída) retoma | `lib/follow-up/textos.ts` e `lib/sdr/recusa.ts` |
| Envio grava a mensagem como "pendente" antes de sair e marca "enviada" ou "falhou" depois: nada some sem rastro, e repetição de tarefa não envia duas vezes | `server/whatsapp/envio.ts` |

## Caixa de entrada

Tela Conversas: lista de 40 em 40 com não lidas, etapa do negócio e etiquetas; busca por nome, telefone ou texto da
mensagem; filtros por situação, etapa e etiqueta. A conversa aberta mostra o autor de cada mensagem (contato, SDR,
equipe, follow-up, nutrição, automação) e o estado do envio. A mesma conversa abre ao lado do Kanban
(`app/_componentes/Conversa.tsx`). **Esperando a equipe** é quem falou por último, não pediu para sair e não está com o
SDR. Botões: **Assumir atendimento** (o SDR e o follow-up ficam
quietos), **Devolver ao SDR** e **Pausar SDR**. Com o SDR ligado, quem envia pela tela assume a
conversa.

## Atualizar a Evolution

A imagem fica fixada no `docker-compose.yml`. Para trocar: mude a versão, suba em teste, conecte um número e mande uma
mensagem de ida e volta antes de usar com clientes.

## Erros comuns

| Sinal | Causa | Solução |
|---|---|---|
| Tela diz "WhatsApp não configurado" | `EVOLUTION_URL` ou `EVOLUTION_API_KEY` vazias | Preencher e reiniciar o app |
| QR não aparece, log `evolution_falhou` com `status: 401` | `EVOLUTION_API_KEY` diferente da `AUTHENTICATION_API_KEY` da Evolution | Usar o mesmo valor nos dois |
| Conectou mas as mensagens não chegam; log `webhook_recusado` | A Evolution não alcança `OPEN_CRM_WEBHOOK_URL`, ou o segredo é de uma conexão antiga | Conferir o endereço e conectar de novo |
| Mensagem "não saiu" na conversa | Celular desconectado ou Evolution fora | Ver Configurações > WhatsApp e reenviar |
