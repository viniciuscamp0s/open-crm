# Levar estas melhorias a outro CRM

Para quem já tem um CRM próprio e quer o comportamento da v0.3.0 nele, sem trocar de sistema. Vale também como guia para a
IA que vai fazer o trabalho.

**A regra:** porte o comportamento, item a item, no padrão do código que já existe. Não copie arquivo por cima: banco,
nomes de tabela, login e permissões são outros. Antes de mexer, faça backup, ensaie numa cópia e não altere nem apague
dado; aqui, a migração inteira é só índice e função.

## Onde mora cada comportamento

| Comportamento | Servidor | Tela | Teste que prova |
|---|---|---|---|
| Kanban paginado, total e soma no banco | `server/crm/quadro.ts` | `app/(app)/negocios/Quadro.tsx` | `tests/integracao/volume.test.ts` |
| Busca única | `server/crm/busca.ts`, `db/migrations/0009_busca_e_desempenho.sql` | `app/_componentes/useBuscaNaUrl.ts` | `tests/integracao/quadro-e-busca.test.ts` |
| Soltar em coluna curta, ordem ao mover | `server/crm/posicao.ts` | `app/kanban.css`, `lib/quadro/colunas.ts` | `tests/unidade/colunas-do-quadro.test.ts` |
| Cartão com prévia, etiquetas e atalhos | `server/crm/quadro.ts` | `app/(app)/negocios/CartaoDoQuadro.tsx` | `tests/integracao/quadro-e-busca.test.ts` |
| Conversa ao lado do quadro | `server/whatsapp/caixa.ts` | `app/(app)/negocios/ChatLateral.tsx`, `app/_componentes/Conversa.tsx` | `tests/integracao/quadro-e-busca.test.ts` |
| Saúde do funil | `server/crm/saude.ts` | `app/(app)/negocios/Saude.tsx` | `tests/unidade/saude-desenho.test.ts` |
| Filtros somados | `server/crm/filtro-do-quadro.ts` | `app/(app)/negocios/Filtros.tsx` | `tests/unidade/filtros-do-quadro.test.ts` |
| Atualizar só quando mudou | `server/versao.ts` | `app/_componentes/Atualizador.tsx` | `tests/integracao/quadro-e-busca.test.ts` |
| Lista de conversas completa | `server/whatsapp/caixa.ts` | `app/(app)/conversas/ListaDeConversas.tsx` | `tests/integracao/volume.test.ts` |

## Defeitos reais que motivaram cada decisão

| Sinal | Causa | O que fazer |
|---|---|---|
| Kanban para de abrir depois de uns mil negócios | A tela manda todos os ids numa chamada só (`.in()` do PostgREST): o endereço passa do limite e volta erro 400 | Ler por coluna, com limite e cursor; se precisar da lista de ids, em lotes |
| Cartões somem sem aviso | A API corta em 1.000 linhas e ninguém percebe | Paginar sempre e contar no banco |
| A busca não acha o lead antigo | Filtra só o que já está na tela | Buscar no banco, na base inteira |
| Acha na caixa e não acha no Kanban | Uma regra de busca em cada tela | Uma função só; olhar também o número que só existe na conversa |
| Busca lenta mesmo com índice | Com RLS, o `like` não usa o índice trigrama | Função `security definer` que filtra o espaço, com `search_path` fixo e fechada para o público |
| Lista faz dezenas de consultas | Uma consulta por conversa para achar a prévia | Prévia na própria conversa ou numa consulta só |
| Lentidão com várias abas e cota estourada | Cada aba recarrega tudo a cada poucos segundos; link assinado novo faz baixar a mesma imagem de novo | Perguntar "mudou?" numa consulta pequena, aba escondida parada, link estável |
| Não dá para soltar no fim da coluna curta | A coluna termina no último cartão, e quem rola é a página | O quadro rola nos dois sentidos; o trilho estica as colunas |
| Quadro cortado à direita | Item de grid ou flex sem `min-width: 0` | `min-width: 0` em todos os pais do quadro |
| Lead novo não aparece no Kanban paginado | Entra no fim da coluna, atrás do "Carregar mais" | Entrar no topo |
| Editar um negócio solta o contato | A lista do formulário traz só os primeiros contatos | Seletor que busca no servidor e já vem com o atual |
| A página pisca, perde o foco e o que foi carregado | `history.replaceState` no `?` seguido de `router.refresh()` | `router.replace`; o que o servidor não lê vai depois do `#` |
| Marcar dois filtros rápido guarda um | O segundo clique parte do endereço antigo | Somar a partir do último endereço pedido |

## Como conferir

1. Conte contatos, negócios, conversas e mensagens antes e depois: nada pode diminuir.
2. Numa cópia, crie 5.000 negócios com 4.000 numa etapa só. O total da coluna tem de bater com o banco, e "Carregar mais"
   tem de chegar ao fim sem repetir.
3. Busque pelos 4 últimos dígitos, pelo nome sem acento e por uma palavra que só está na mensagem, nas duas telas.
4. Role até o fundo da coluna comprida e solte o último cartão na coluna curta ao lado.
5. Entre com outro espaço e repita as buscas: nada do primeiro pode aparecer.
