# API v1, webhooks de saída e link de entrada

Três jeitos de ligar o OPEN-CRM a outro sistema (site, n8n, Zapier, Make, código seu). Tudo se configura em
Configurações > Integrações (só dono e admin) e vale para **um espaço de trabalho**.

| Quero | Use |
|---|---|
| Ler e criar contatos, negócios e tarefas de fora | API v1 com chave |
| Ser avisado quando algo acontece no CRM | Webhook de saída |
| Mandar o lead do formulário do meu site (ou do n8n) para o CRM | Link de entrada |

## API v1

Peças: `server/api/http.ts` (moldura de toda rota), `server/api/chaves.ts`, `server/api/recursos.ts`, rotas em
`app/api/v1/`. Testes: `tests/integracao/api-webhooks-entrada.test.ts`.

**Chave.** Formato `ocrm_<12 hex>_<43 caracteres>`, mostrada uma vez na criação; no banco fica o prefixo e o sha256
do segredo (`lib/api/chave.ts`). Mande em `Authorization: Bearer ocrm_...` (ou `X-Api-Key`). A chave age como um
**membro** do espaço: trabalha no CRM, não configura, não exporta. Revogar corta na hora. Limite: 120 pedidos por
minuto por chave (por instância).

**Formato.** JSON. Sucesso: `{ "data": ... }`. Erro: `{ "error": { "code", "message", "campos"? } }`, com o código da
lista fixa de `docs/erros.md`. Corpo até 256 KB. Toda resposta traz `X-Request-Id`.

| HTTP | Códigos |
|---|---|
| 401 | `nao_autenticado` (sem chave, chave errada ou revogada: a mesma resposta) |
| 403 | `sem_permissao` |
| 404 | `nao_encontrado` (inclusive registro de outro espaço) |
| 409 | `conflito`, `telefone_em_uso` |
| 413 | `arquivo_grande` |
| 422 | `dados_invalidos`, `telefone_invalido`, `campos_obrigatorios`, `motivo_obrigatorio`, `negocio_fechado` e os demais |
| 429 | `muitas_requisicoes` |
| 500 | `falha_interna` (procure o `X-Request-Id` no log) |

| Rota | O que faz |
|---|---|
| `GET /api/v1/eu` | Confere a chave e diz o espaço |
| `GET /api/v1/contatos?busca=&pagina=` | Lista (25 por página, `tem_mais`), busca por nome, telefone ou e-mail |
| `POST /api/v1/contatos` | Cria: `nome` (obrigatório), `telefone`, `email`, `empresaId`, `origem`, `notas`, `etiquetas` (lista ou "a, b") |
| `GET /api/v1/contatos/:id` | Lê |
| `PATCH /api/v1/contatos/:id` | Muda só os campos enviados |
| `GET /api/v1/negocios?funil_id=&etapa_id=&contato_id=&status=&pagina=` | Lista |
| `POST /api/v1/negocios` | Cria: `titulo` (obrigatório), `valor` (reais, número ou "1.500,00"), `etapaId` (sem ela, 1ª etapa do funil padrão), `contatoId`, `empresaId`, `responsavelId`, `previsaoFechamento` (AAAA-MM-DD) |
| `GET /api/v1/negocios/:id` | Lê (valor em `valor_centavos`) |
| `PATCH /api/v1/negocios/:id` | Dados, depois `etapaId`, depois `status` (`ganho`, `perdido` com `motivo`, `aberto`), nessa ordem |
| `GET /api/v1/funis` | Funis e etapas, com os ids |
| `POST /api/v1/tarefas` | Cria: `titulo`, `venceEm` (AAAA-MM-DDTHH:MM no fuso da instalação), `responsavelId`, `contatoId`, `negocioId` |

Exemplo:

```bash
curl -X POST https://crm.suaempresa.com.br/api/v1/contatos \
  -H "Authorization: Bearer $OPEN_CRM_CHAVE" -H "Content-Type: application/json" \
  -d '{"nome":"Ana Lima","telefone":"(11) 98888-7777","etiquetas":["site"]}'
```

As regras são as da tela (mesmas funções de `server/crm/`): telefone único, campos obrigatórios da etapa, motivo da
perda. Toda escrita pela API dispara automações e webhooks como a tela.

## Webhooks de saída

Peças: `server/webhooks/entrega.ts`, `server/webhooks/rede.ts` (anti-SSRF), `server/webhooks/assinatura.ts`,
`lib/webhooks/rede.ts` (regra de IP), `server/webhooks/config.ts`.

**Corpo** (POST JSON):

```json
{
  "id": "<id do evento>",
  "evento": "negocio.ganho",
  "criado_em": "2026-11-18T15:00:00.000Z",
  "espaco_id": "<id do espaço>",
  "dados": { "contato": { "id": "...", "nome": "..." }, "negocio": { "id": "...", "valor_centavos": 150000 } }
}
```

Eventos: a lista de `docs/automacoes.md`. `negocio.parado` para webhook usa o **prazo da etapa** (ou 14 dias).

**Cabeçalhos:** `X-OpenCRM-Evento`, `X-OpenCRM-Entrega` (id da entrega: igual em toda reentrega, use para ignorar
repetição) e `X-OpenCRM-Assinatura: t=<unix>,v1=<hex>`, o HMAC-SHA256 de `"<t>.<corpo cru>"` com o segredo do webhook
(`whsec_...`, mostrado uma vez na criação, guardado cifrado). Para conferir, quem recebe recalcula sobre o corpo cru
e recusa se não bater ou se `t` tiver mais de 5 minutos:

```js
import { createHmac, timingSafeEqual } from "node:crypto";
function confere(segredo, corpoCru, cabecalho) {
  const t = /t=(\d+)/.exec(cabecalho)?.[1];
  const v1 = /v1=([0-9a-f]{64})/.exec(cabecalho)?.[1];
  if (!t || !v1 || Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const esperado = createHmac("sha256", segredo).update(`${t}.${corpoCru}`).digest();
  return timingSafeEqual(esperado, Buffer.from(v1, "hex"));
}
```

**Reentrega.** Resposta fora de 2xx, erro de rede ou mais de 10 s: tenta de novo em 1, 5, 15, 30, 60 min e depois de
2 em 2 h, até 8 tentativas, sempre com o mesmo corpo e a mesma identificação. Redirecionamento não é seguido. 20
entregas perdidas seguidas desligam o webhook (aparece o motivo; "Ligar" zera a conta). "Reenviar" na tela manda de
novo uma entrega que falhou.

**Anti-SSRF.** O CRM nunca chama a própria rede só porque alguém cadastrou esse endereço. Só `https`, sem usuário e
senha na URL, sem nome local (`localhost`, `.local`, `.internal`...) e **o IP é conferido na hora de conectar** (a
função `lookup` do socket), contra 127/8, 10/8, 172.16/12, 192.168/16, 169.254/16 (metadados da nuvem), 100.64/10,
0/8, multicast, `::1`, fc00::/7, fe80::/10, IPv4 dentro de IPv6 e NAT64. Por isso um nome que resolve para IP
público na hora de salvar e para IP interno na hora de enviar (DNS rebinding) também é barrado. Quem roda o n8n no
mesmo servidor ou na mesma rede liga `OPEN_CRM_WEBHOOK_REDE_INTERNA=1`, que libera `http` e endereço interno.

## Link de entrada de lead

Peças: `lib/entrada.ts` (leitura dos campos), `server/entrada/receber.ts`, `server/entrada/links.ts`, rota
`app/api/entrada/[token]/route.ts`.

`POST /api/entrada/<token>` com JSON, formulário (application/x-www-form-urlencoded) ou multipart/form-data.
Aberto a qualquer origem (CORS), porque o formulário mora no seu site. O token é o endereço: quem tem o link só
consegue criar lead, nada mais. Desligar ou excluir o link corta na hora.

| Campo | Nomes aceitos |
|---|---|
| Nome | `nome`, `name`, `full_name`, `first_name` (+ `sobrenome`, `last_name`) |
| Telefone | `telefone`, `phone`, `whatsapp`, `celular`, `tel` |
| E-mail | `email`, `e-mail`, `mail` |
| Empresa, mensagem | `empresa`, `company`; `mensagem`, `message` |
| Origem | `origem`, `source`, `utm_source` (sem nenhum: a origem do link) |
| UTMs | `utm_source`, `utm_medium`, `utm_campaign`, `utm_term`, `utm_content` (vão para a linha do tempo) |

Precisa de telefone **ou** e-mail (`lead_sem_contato`). O contato é achado pelo telefone, depois pelo e-mail; se não
existe, é criado. Se o link tem etapa, cria o negócio nela, a não ser que o contato já tenha negócio aberto naquele
funil ou que a etapa exija campo obrigatório. Campo escondido `_site` preenchido (robô) recebe resposta de sucesso e
nada é gravado. Limite: 20 leads por minuto por visitante e 300 por link. O IP do visitante é lido da direita do x-forwarded-for,
pulando os proxies confiáveis (`OPEN_CRM_PROXIES`); sem proxy seu na frente, vale o teto por link.

Resposta: JSON → `201 { "ok": true }`, igual para contato novo, já existente ou robô (o link público não revela quem
já está no CRM; quem precisa dos ids usa a API v1). Formulário → redireciona (303) para a
página de obrigado do link ou mostra uma página simples de "recebemos". A tela de Integrações mostra o formulário HTML
pronto para colar no site.

## Webhook de cadastro da Meta

`GET /api/meta/webhook` faz a verificação da Meta com `META_VERIFY_TOKEN`. `POST /api/meta/webhook` aceita até 1 MB,
exige `X-Hub-Signature-256` (HMAC-SHA256 do corpo cru com `META_APP_SECRET`) e recusa tudo se o segredo não estiver
configurado. A resposta válida apenas enfileira o cadastro; a leitura da Graph e a abertura no WhatsApp acontecem pela
fila. Configuração, estados e travas estão em `docs/cadastro-meta.md`.
