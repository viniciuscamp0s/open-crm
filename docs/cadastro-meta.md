# Cadastro de formulário da Meta

O módulo recebe o cadastro de um formulário instantâneo (Lead Ads), cria ou encontra o contato, cria o negócio na
etapa escolhida e abre a conversa no WhatsApp com até três mensagens prontas, sem IA. Quando a pessoa responde, o SDR
continua com as respostas do formulário no contexto; se ela some, o follow-up começa a partir da abertura.

```text
cadastro no anúncio → webhook assinado → contato + negócio → abertura pronta no WhatsApp → SDR → follow-up
```

## Antes de ligar

- WhatsApp conectado em Configurações > WhatsApp.
- SDR configurado primeiro em modo Teste, com o seu número na lista.
- `APP_URL` pública com HTTPS.
- `META_APP_SECRET`, `META_VERIFY_TOKEN` (16+ caracteres aleatórios) e, opcionalmente, `META_GRAPH_VERSAO` no `.env`.

O token de verificação não é o token da página. O primeiro protege a configuração do webhook; o segundo autoriza a
leitura dos cadastros da página e fica cifrado no banco.

## Passo a passo na Meta

1. Em developers.facebook.com, crie um app do tipo **Empresa** e ligue-o ao Gerenciador de Negócios que possui a página.
2. Adicione o produto **Webhooks**, escolha o objeto **Página** e assine o campo `leadgen`.
3. Informe a URL `https://seu-crm/api/meta/webhook` e use como token de verificação o valor de `META_VERIFY_TOKEN`.
4. Dê ao app as permissões `leads_retrieval`, `pages_show_list`, `pages_read_engagement`, `pages_manage_metadata`,
   `pages_manage_ads` e `business_management`. Durante o desenvolvimento, mantenha as contas de teste como papéis do app;
   para uso real, conclua a análise das permissões exigidas pela Meta.
5. No Gerenciador de Negócios, crie um usuário do sistema, atribua a página e gere para ele um token de página que não
   expira com as permissões acima. Nunca cole esse token em log, conversa ou arquivo versionado.
6. No OPEN-CRM, abra Configurações > Cadastro da Meta, informe ID, nome, token, funil e etapa. Depois clique em
   **Assinar a página no app** e ligue a página.
7. Em developers.facebook.com/tools/lead-ads-testing, use a Ferramenta de Teste de Anúncios de Cadastro da Meta.
   Confira contato, negócio, respostas do formulário, três mensagens e follow-up. Só depois mude o SDR para modo Real.

## Travas

- O cadastro precisa ter sido criado depois de a página ser ligada e há no máximo 6 horas.
- Cada espaço abre no máximo 10 conversas por hora e 60 por dia, com 20 a 60 segundos entre aberturas.
- Três falhas seguidas ativam o freio. Corrija a Evolution e use **Soltar freio**; nada sai enquanto ele estiver ativo.
- Em modo Teste do SDR, só os números de teste recebem abertura.
- Conversa que já tem mensagem, atendimento humano ou pedido de saída nunca recebe abertura.
- A tentativa é marcada antes do envio: queda no meio não envia a abertura inteira outra vez.
- Nome, telefone, e-mail e respostas ficam fora de `meta_cadastros` e nunca entram no log. As respostas pessoais ficam
  em `respostas_formulario`, presas ao contato e ao espaço.

## Estados dos últimos cadastros

| Estado | O que significa | O que fazer |
|---|---|---|
| Aguardando processamento | A tarefa está na fila ou espera o ritmo permitido | Aguardar |
| Conversa aberta | Contato, negócio e mensagens foram gravados e enviados | Acompanhar em Conversas |
| Cadastro salvo, sem abertura | A abertura está desligada ou o WhatsApp desconectado | Conferir a página e o canal |
| Número sem WhatsApp | Não havia telefone válido ou a Evolution disse que ele não existe | Atender por outro meio |
| Fora da janela de 6 horas | Cadastro antigo, anterior à ligação ou sem vaga dentro da janela | Não abrir manualmente sem revisar o consentimento |
| Fora dos números de teste | O SDR está em Teste e o telefone não está na lista | Adicionar um número de teste ou mudar para Real |
| Conversa já existia | Já havia mensagem, atendimento humano ou pedido de saída | Continuar a conversa existente |
| Abertura pausada pelo freio | Três aberturas seguidas falharam | Corrigir o canal e soltar o freio |
| Falha ao processar | Token inválido, cadastro ilegível ou envio perdido | Usar o motivo e a tabela abaixo |

## Erros

| Motivo | Ação |
|---|---|
| `token_invalido` | Gere outro token de página, use **Trocar token** e teste novamente |
| `cadastro_ilegivel` | Confira o formulário e as permissões `leads_retrieval` da página |
| `whatsapp_desconectado` | Reconecte em Configurações > WhatsApp |
| `numero_sem_whatsapp` | Confira o telefone informado; não tente enviar para grupo ou lista |
| `numero_em_outra_conversa` | O número que o WhatsApp devolveu já é a conversa de outro contato; siga por ela |
| `envio_falhou` | Confira Evolution, celular e rede; depois solte o freio, se estiver ativo |
| `envio_interrompido` | A tentativa foi marcada antes de uma queda; o CRM não reenvia para evitar mensagem em dobro |

Erros de configuração mostrados na tela e mensagens do servidor também estão em `docs/erros.md`.
