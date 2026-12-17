---
name: ligar-cadastro-meta
description: Liga o cadastro de formulários instantâneos da Meta no OPEN-CRM, configura webhook e página, assina leadgen e confere contato, abertura, SDR e follow-up com a ferramenta de teste.
---

# Ligar o cadastro da Meta

Você cuida do CRM e dos segredos; a pessoa faz apenas o que exige acesso ao painel da Meta. Nunca mostre
`META_APP_SECRET`, `META_VERIFY_TOKEN` nem o token da página no chat. Referência: `docs/cadastro-meta.md`.

1. Confira que o WhatsApp está conectado e que o SDR está em modo Teste com o número da pessoa.
2. Gere `META_VERIFY_TOKEN` com valor aleatório de pelo menos 32 caracteres e grave diretamente no `.env`, sem
   imprimir nem mostrar. Peça à pessoa somente o App Secret do app da Meta e grave-o como `META_APP_SECRET`; se ela
   precisar colar, oriente a usar um canal seguro e não repita o valor.
3. Reinicie o app e confira que Configurações > Cadastro da Meta não mostra aviso de ambiente ausente.
4. Peça à pessoa, no painel da Meta, para criar ou abrir um app do tipo Empresa, adicionar Webhooks, escolher o objeto
   Página e o campo `leadgen`. Dê a URL exibida na tela do CRM. Para o token de verificação, peça que copie o valor
   diretamente do `.env`; não o transcreva no chat.
5. Oriente as permissões `leads_retrieval`, `pages_show_list`, `pages_read_engagement`,
   `pages_manage_metadata`, `pages_manage_ads` e `business_management`. A pessoa cria um usuário do sistema no
   Gerenciador de Negócios, atribui a página e gera um token de página que não expira.
6. A pessoa cola ID, nome e token em Configurações > Cadastro da Meta e escolhe funil e etapa. Confira a página salva,
   clique **Assinar a página no app** e depois **Ligar**.
7. Peça à pessoa para criar um lead em developers.facebook.com/tools/lead-ads-testing. Confira no CRM: contato,
   negócio na etapa, respostas do formulário, três mensagens na ordem, follow-up agendado e estado Conversa aberta.
8. Peça que responda pelo WhatsApp. Confira que o SDR recebeu o bloco do cadastro sem se apresentar de novo. Só depois
   ofereça mudar o SDR para modo Real.

Se falhar, use o estado e o motivo dos últimos cadastros. Token inválido pede troca do token; três falhas de envio
pedem corrigir a Evolution antes de **Soltar freio**. Nunca desligue assinatura, janela de 6 horas, ritmo ou modo Teste
para “fazer passar”.

