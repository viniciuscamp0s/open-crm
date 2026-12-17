# Erros: mensagem → causa → solução

Dois tipos de erro: os **códigos** que a tela e a API mostram (lista fechada em `lib/erros.ts`) e as **mensagens do
log** do servidor (uma linha JSON com `nivel`, `escopo`, `msg` e o `requestId`). Para achar o log de uma tela que deu
erro, procure pelo `X-Request-Id` da resposta.

## Códigos da tela e da API

| Código | O que a pessoa vê | Causa | Solução |
|---|---|---|---|
| `nao_autenticado` | Sua sessão terminou | Cookie de sessão vencido ou apagado | Entrar de novo |
| `login_invalido` | E-mail ou senha incorretos | Credencial errada | Conferir; o dono pode gerar novo convite |
| `muitas_tentativas` | Muitas tentativas | Mais de 10 tentativas de login em 15 min no mesmo e-mail, ou 30 do mesmo IP (contadas no banco, `server/auth/limite-login.ts`) | Esperar; atrás de proxy, configure `OPEN_CRM_PROXIES` |
| `sem_permissao` | Seu papel não permite | Papel do espaço não tem a ação (`lib/papeis.ts`) | Dono ou admin muda o papel em Configurações |
| `sem_espaco` | Você não participa de espaço | Conta sem vínculo | Pedir convite |
| `dados_invalidos` | Campos inválidos | Entrada reprovada pelo esquema Zod; `campos` diz quais | Corrigir os campos marcados |
| `nao_encontrado` | Registro não encontrado | Apagado, ou de outro espaço (o isolamento esconde) | Voltar à lista |
| `conflito` | Já existe registro igual | Violação de unicidade no banco | Usar o registro existente |
| `telefone_em_uso` | Já existe contato com esse telefone | Telefone é único por espaço | Abrir o contato existente |
| `telefone_invalido` | Telefone inválido | Não passou em `lib/telefone.ts` | Digitar DDD e número; outro país com `+` |
| `campos_obrigatorios` | Preencha os obrigatórios da etapa | A etapa de destino exige campos vazios; `campos` traz os nomes | Preencher no negócio e mover de novo |
| `motivo_obrigatorio` | Diga o motivo da perda | Perder sem motivo | Escrever o motivo |
| `negocio_fechado` | Negócio já está fechado | Mover negócio ganho ou perdido | Reabrir antes |
| `etapa_com_negocios` | Etapa ainda tem negócios | Excluir etapa sem dizer para onde vão | Escolher a etapa de destino |
| `ultima_etapa` | Funil precisa de uma etapa | Excluir a única etapa | Criar outra antes |
| `funil_padrao` | Funil padrão não pode ser excluído | É o funil padrão | Marcar outro como padrão |
| `funil_com_negocios` | Funil ainda tem negócios | Excluir funil com negócios | Mover os negócios antes |
| `campo_chave_em_uso` | Já existe campo com essa chave | Rótulo gera a mesma chave de outro campo | Usar outro nome |
| `convite_invalido` | Convite não vale mais | Usado, vencido (7 dias) ou cancelado | Gerar novo link |
| `email_em_uso` | Já existe conta com esse e-mail | A pessoa já tem conta | Entrar e abrir o link do convite de novo |
| `primeiro_acesso_fechado` | Primeiro acesso já foi feito | Já existe conta na instalação | Entrar com a conta criada |
| `chave_primeiro_acesso_invalida` | Chave incorreta | Chave diferente da impressa no log | Copiar do log (`docker compose logs app`) |
| `dono_unico` | O espaço precisa de um dono | Rebaixar ou remover o único dono | Passar o papel de dono antes |
| `importacao_vazia` | Planilha sem linhas | CSV só com cabeçalho | Conferir o arquivo |
| `importacao_grande` | Passa do limite de linhas | Mais de 5.000 linhas | Dividir o arquivo |
| `arquivo_grande` | Arquivo grande demais | CSV acima de 2 MB | Dividir o arquivo |
| `logo_invalida` | Logo inválida | Não é PNG, JPG ou WEBP, ou passa de 256 KB | Exportar a logo em PNG menor |
| `whatsapp_nao_configurado` | WhatsApp não configurado | `EVOLUTION_URL` ou `EVOLUTION_API_KEY` vazias | Configurar a Evolution (`docs/canais.md`) |
| `whatsapp_desconectado` | WhatsApp não conectado | O espaço ainda não conectou, ou o celular desconectou | Conectar de novo em Configurações > WhatsApp |
| `whatsapp_indisponivel` | WhatsApp não respondeu | A Evolution recusou ou não respondeu (log `evolution_falhou`) | Conferir o contêiner da Evolution e a chave |
| `destino_invalido` | Endereço não recebe mensagens | Destino é grupo, lista de transmissão, status ou canal | O CRM só conversa um a um |
| `conversa_encerrada` | Contato pediu para sair | O contato pediu para não receber mais mensagens | Só ele pode retomar, escrevendo de novo |
| `mensagem_vazia` | Escreva a mensagem | Envio sem texto | Escrever o texto |
| `pdf_invalido` | Não conseguimos ler o PDF | PDF sem texto (digitalizado), protegido ou acima de 5 MB | Exportar o PDF com texto, ou colar o conteúdo como pergunta frequente |
| `passos_invalidos` | Confira os passos | Espera fora de 5 min a 30 dias, texto acima de 1.000 caracteres ou mais de 12 passos | Corrigir a linha indicada |
| `automacao_invalida` | A automação aponta para algo que não existe | Etapa, pessoa ou webhook de outro espaço, apagado ou nunca escolhido | Abrir a automação, escolher de novo e salvar |
| `muitas_requisicoes` (HTTP 429) | Muitas requisições | Mais de 120 pedidos por minuto na mesma chave da API, ou mais de 20 leads por minuto do mesmo visitante no link de entrada | Esperar um minuto; na integração, espaçar os pedidos |
| `url_webhook_invalida` | Use um endereço https público | Endereço http, local (localhost, 10.x, 192.168.x, 169.254.x), com usuário e senha, ou inválido | Usar https público; para n8n na mesma rede, `OPEN_CRM_WEBHOOK_REDE_INTERNA=1` |
| `lead_sem_contato` | Mande telefone ou e-mail | O link de entrada recebeu lead sem telefone nem e-mail válido | Conferir os nomes dos campos do formulário (`docs/api.md`) |
| `meta_token_invalido` | O token da página da Meta não é válido | Token vencido, de outra página ou sem permissão | Gerar outro token de página e trocar em Configurações > Cadastro da Meta |
| `meta_pagina_em_uso` | Esta página da Meta já pertence a outro espaço | O mesmo `page_id` foi cadastrado em outro espaço | Excluir de lá antes de adicionar aqui |
| `meta_frases_invalidas` | Use de uma a três frases válidas | Frase vazia, acima de 600 caracteres ou marcador inválido/repetido | Corrigir as mensagens da abertura |
| `meta_nao_configurada` | O cadastro da Meta não está configurado | `META_APP_SECRET` ausente; o webhook recusa tudo | Preencher o ambiente e reiniciar |
| `falha_interna` | Algo deu errado do nosso lado | Erro inesperado | Procurar o `requestId` no log; a pilha completa está lá |

## Mensagens do log

| Mensagem no log | Causa | Solução |
|---|---|---|
| `ambiente_invalido` (escopo `boot`) | Variável obrigatória vazia, curta ou repetida; o campo `solucao` diz qual | Corrigir o `.env` e subir de novo. O servidor não sobe quebrado |
| `banco_sem_url` | `DATABASE_URL` vazia em produção | Definir a string de conexão do Postgres |
| `segredo_auth_curto` | `BETTER_AUTH_SECRET` ausente ou com menos de 32 caracteres | `openssl rand -base64 48` |
| `chave_cifra_ausente` | `OPEN_CRM_CHAVE_CIFRA` ausente na hora de cifrar um segredo | Definir a variável (32+ caracteres) |
| `segredo_interno_ausente` (resposta 503 do `/api/interno/tick`) | `OPEN_CRM_SEGREDO_INTERNO` vazio | Definir a variável; o cron usa `Authorization: Bearer <valor>` |
| `migracao_falhou: <arquivo>: <motivo>` | O SQL da migração deu erro | Ler o motivo; corrigir num arquivo novo |
| `migracao_editada_depois_de_aplicada: <arquivo>` | Alguém editou uma migração já aplicada | Desfazer a edição (git) e escrever migração nova |
| `migracao_sumiu: <arquivo>` | Migração registrada no banco não existe mais nos arquivos | Restaurar o arquivo |
| `migracao_custom_fora_da_faixa: <arquivo>` | Migração em `custom/migrations` fora de 9000 a 9999 | Renomear para 9000+ |
| `migracao_oficial_na_faixa_custom: <arquivo>` | Migração oficial com número 9000+ | Usar número abaixo de 9000 |
| `migracao_numero_repetido` | Dois arquivos com o mesmo número | Renumerar o mais novo |
| `laco_bloqueado` (escopo `automacoes`) | A trava contra laço barrou uma automação: ela já estava na cadeia do evento, a cadeia passou de 3 automações, ou rodou 5 vezes no mesmo negócio em 1 h | Rever as automações que se disparam umas às outras; o motivo aparece em Configurações > Automações |
| `automacao_invalida` (escopo `automacoes`) | Condição ou ação gravada em formato que não vale mais | Abrir a automação e salvar de novo |
| `acao_falhou` (escopo `automacoes`) | Erro inesperado numa ação; a pilha vem junto | Ler a pilha; as outras ações da mesma automação seguem |
| `tarefa_reagendada` com `webhook_falhou: http_500` | O endereço do webhook respondeu erro ou ficou fora | O CRM tenta de novo sozinho (1, 5, 15, 30, 60 min, depois de 2 em 2 h, 8 vezes) |
| `webhook_falhou: endereco_bloqueado` | O nome do webhook resolveu para um IP interno na hora de conectar (anti-SSRF) | Usar endereço público, ou `OPEN_CRM_WEBHOOK_REDE_INTERNA=1` se o destino é seu, na mesma rede |
| `webhook_desligado` (escopo `webhooks`) | 20 entregas seguidas perdidas | Consertar o destino e ligar de novo em Integrações; "Reenviar" manda as que falharam |
| `whatsapp_automacao_sem_destino` | Automação mandou WhatsApp a contato sem telefone ou que pediu para sair | Nada a fazer: o CRM não escreve para quem saiu |
| `lead_falhou` (escopo `entrada`) | Erro inesperado ao gravar lead do link de entrada | Ler a pilha no log com o `requestId` |
| `migracao_nome_invalido` | Nome fora do padrão `NNNN_descricao.sql` | Renomear |
| `consulta_lenta` | Consulta passou de 300 ms (campo `duracaoMs` e `sql`) | Índice que falta ou volume grande; o SQL vem sem os valores |
| `consulta_falhou` | Erro do banco numa consulta | Ver `erro.codigo` (código do Postgres) e `erro.pilha` |
| `falha_inesperada` | Erro não previsto numa função de CRM | Ver `erro.pilha` e o `requestId` |
| `tarefa_reagendada` / `tarefa_desistida` (escopo `fila`) | Tarefa agendada falhou; `motivo` diz por quê | Reagendada tenta de novo sozinha; desistida precisa de correção |
| `saude_degradada` | `/api/health/deep` viu o banco ou a fila falhar | Conferir o Postgres |
| `webhook_recusado` (escopo `whatsapp`) | Chegou aviso no webhook sem o segredo certo, ou de instância desconhecida | Se for a sua Evolution, conecte de novo o WhatsApp (o webhook é registrado de novo com segredo novo) |
| `evento_ignorado` (escopo `whatsapp`) | Mensagem de grupo, lista, status, canal ou de controle; o campo `motivo` diz qual | Nada: é recusa prevista |
| `evolution_falhou` (escopo `whatsapp`) | Chamada à Evolution deu erro; `status` e `caminho` dizem qual | Conferir `EVOLUTION_URL`, `EVOLUTION_API_KEY` e o contêiner da Evolution |
| `envio_falhou` (escopo `whatsapp`) | Uma mensagem não saiu; ela fica marcada como "falhou" na conversa | Conferir a conexão do WhatsApp; reenviar pela conversa |
| `sdr_teto_atingido` (escopo `sdr`) | O espaço passou do teto diário de tokens; o SDR fica quieto até o dia virar | Subir o teto em Configurações > Agente SDR, se fizer sentido |
| `sdr_sem_chave` (escopo `sdr`) | SDR ligado sem chave do provedor de IA | Colar a chave em Configurações > Agente SDR |
| `sdr_provedor_falhou` (escopo `sdr`) | O provedor de IA recusou ou não respondeu; `status` diz o motivo | 401: chave errada; 429: limite do provedor; 5xx: tentar depois (a fila tenta de novo) |
| `sdr_conferencia_barrou` (escopo `sdr`) | A resposta citava preço ou link fora da base; a conversa passou para atendimento humano | Acrescentar a informação à base de conhecimento, se ela estiver certa |
| `meta_webhook_falhou` (escopo `meta`) | A notificação válida não pôde ser gravada | Conferir banco e fila; a Meta tenta entregar de novo |
| `meta_freio_ativado` (escopo `meta`) | Três aberturas seguidas falharam | Conferir a Evolution e soltar o freio na tela depois de corrigir |
| `marca_indisponivel` | A tela não leu a marca (banco fora) | A tela usa a marca padrão até o banco voltar |
