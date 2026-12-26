# Conectar qualquer sistema

O Ronda tem duas formas de saber o que está pendente:

- **Painel compatível:** ele consulta o painel sozinho. Veja [adaptar.md](adaptar.md).
- **Outro sistema:** o seu sistema avisa o Ronda. É o que esta página explica. Serve para loja, site, planilha com script, n8n, Zapier ou qualquer coisa que faça um pedido HTTP.

Precisa da [versão com servidor próprio](servidor.md). A extensão sozinha não recebe avisos de fora.

## Começar

1. No app: **Ajustes › Adicionar outra central › Outro sistema**. Dê um nome.
2. Copie a chave. Ela aparece uma vez só; se perder, gere outra nas opções da central.
3. Mande o primeiro aviso:

```bash
curl -X POST https://seu-ronda/api/entrada \
  -H "Authorization: Bearer SUA_CHAVE" \
  -H "Content-Type: application/json" \
  -d '{"id":"pedido-123","tipo":"Pedido novo","titulo":"Pedido 123","texto":"Ana, 2 itens","link":"https://sualoja.com/pedidos/123"}'
```

4. Quando alguém resolver, mande o mesmo `id`. A notificação some e o número do ícone cai:

```bash
curl -X POST https://seu-ronda/api/entrada \
  -H "Authorization: Bearer SUA_CHAVE" \
  -H "Content-Type: application/json" \
  -d '{"id":"pedido-123","status":"resolvido"}'
```

## Campos

| Campo | Obrigatório | Para quê |
|---|---|---|
| `id` | Sim, menos em `aviso` | Identifica o item no seu sistema. É o que liga o pendente ao resolvido |
| `status` | Não | `pendente` (padrão), `resolvido` ou `aviso` (só informa, não fica pendente) |
| `titulo` | Sim, menos em `resolvido` | Até 100 caracteres |
| `texto` | Não | Até 140 caracteres |
| `tipo` | Não | A categoria, como `Pedido novo`. Vira um botão de ligar e desligar nas opções daquela central, por aparelho |
| `link` | Não | Endereço `http(s)` que abre ao tocar no item dentro do app |

## Bom saber

- **Repetir o mesmo pedido não avisa de novo.** Pode tentar outra vez se a rede falhar. Se o título, o texto ou o tipo mudar, avisa.
- **Marcar como resolvido no app** tira o item do Ronda, mas não mexe no seu sistema.
- **Limites por sistema:** 120 pedidos por minuto, 500 pendências e 20 tipos.
- **A chave só serve para mandar avisos.** Não lê nada nem abre o app. Guarde numa variável de ambiente do servidor, nunca no JavaScript da página.
- **Ferramenta que só aceita um endereço?** Use `https://seu-ronda/api/entrada/SUA_CHAVE`. Prefira o cabeçalho quando puder, porque endereços costumam ficar em registros de acesso.

## Vários negócios

Cuida de uma loja e de uma clínica ao mesmo tempo? Em **Ajustes › Criar negócio**, crie um para cada e mova as centrais pelos três pontinhos.

- O alto da tela ganha um filtro com o número de cada negócio. Um **!** mostra qual tem problema.
- O aviso diz de onde veio: `Loja · Estoque`, com o tipo embaixo. Com **Mostrar detalhes nos avisos** ligado, traz também o título e o texto.
- Cada aparelho pode silenciar um negócio, uma central ou só um tipo de aviso de uma central. O silenciado continua na lista, mas não avisa nem conta no ícone.
- **Nunca mostrar detalhes** vale para todos os aparelhos. Use em negócios com dados sensíveis, como saúde.
- Cada central tem a própria chave, então o mesmo `id` em dois sistemas nunca se confunde.

Para cada pessoa ver só o negócio dela, crie um login em **Ajustes › Pessoas**. Quem entra com a senha do dono vê todos.

## Respostas

| Código | Significado |
|---|---|
| `200` | Recebido. `mudou` diz se fez diferença e `pendentes` diz quantos restam |
| `400` | Falta algum campo ou ele está errado. O `erro` explica qual |
| `401` | Chave inválida ou trocada |
| `409` | Chegou a 500 pendências |
| `415` | Faltou `Content-Type: application/json` |
| `429` | Passou de 120 pedidos por minuto |

## Exemplo em Node.js

```js
const avisar = corpo => fetch(`${process.env.RONDA_URL}/api/entrada`, {
  method: 'POST',
  headers: { authorization: `Bearer ${process.env.RONDA_CHAVE}`, 'content-type': 'application/json' },
  body: JSON.stringify(corpo),
}).catch(() => {}) // o Ronda fora do ar não pode derrubar a sua venda

await avisar({ id: `pedido-${pedido.id}`, tipo: 'Pedido novo', titulo: `Pedido ${pedido.id}`, texto: pedido.cliente })
await avisar({ id: `pedido-${pedido.id}`, status: 'resolvido' })
```
