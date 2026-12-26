# Adaptar o Ronda para outro painel

O Ronda separa duas coisas:

- **Conector** (`lib/painel.js`): sabe fazer login no painel e buscar listas.
- **Vigia** (`lib/vigia.js`): pede as listas a cada poucos segundos, compara com a leitura anterior e emite só o que é novo.

Push, número no ícone, alertas de queda, histórico e o app não dependem do painel. Para usar outro sistema, há dois caminhos:

1. **O seu painel pode imitar o contrato abaixo.** Aí o Ronda funciona sem mudar uma linha.
2. **Reescrever o conector** para a API que você já tem, devolvendo os mesmos formatos ao vigia.

## O contrato atual

Todas as respostas são JSON. O conector guarda os cookies da sessão e os manda em cada pedido. Nenhum pedido segue redirecionamento para outro endereço.

### Login (NextAuth com credenciais)

| Pedido | Para quê |
|---|---|
| `GET /api/auth/csrf` | Devolve `{ "csrfToken": "..." }` e o cookie do CSRF |
| `POST /api/auth/callback/credentials` | Formulário com `csrfToken`, `username`, `password`, `codigo` (2FA), `json=true`. Sucesso grava o cookie `*session-token*` |
| `GET /api/auth/session` | Renova a sessão a cada 20 minutos |
| `GET /api/admin/resumo` | Confere se a sessão vale. `401` ou `403` quando não vale |

Quando falta o código 2FA, o painel responde com `url` contendo `?error=CODIGO_2FA`. Senha errada: `?error=CredentialsSignin`. Um código de recuperação vai no mesmo campo `codigo`.

Ao adicionar uma central pelo app, o servidor só aceita o site se `GET /api/auth/csrf` devolver um `csrfToken` e `GET /api/admin/resumo` responder `401` ou `403` sem sessão.

### Listas que o vigia lê

As listas são paginadas com `pagina` (começa em 1) e trazem `total`.

**Conversas esperando resposta**: `GET /api/admin/mensagens?filtro=nao_respondidas&pagina=1`

```json
{ "total": 1, "conversas": [
  { "id": 3, "username": "ana.souza", "previa": "Meu pedido ainda não chegou",
    "ultimo_autor": "cliente", "ultima_em": "2026-12-21T21:35:00Z", "aguardando_desde": "2026-12-21T21:35:00Z" }
] }
```

`ultimo_autor` diz quem falou por último; os valores que indicam o cliente estão em `AUTORES_CLIENTE`, no começo de `lib/vigia.js`. Uma conversa conta como nova quando aparece na lista ou quando o cliente manda outra mensagem.

**Pedidos para aprovar**: `GET /api/admin/financeiro?tipo=saques&status=aguardando_aprovacao&porPagina=50&pagina=1`

```json
{ "total": 1, "itens": [
  { "id": 7, "username": "bruno.lima", "valor": "1250.00", "created_at": "2026-12-21T21:34:00Z", "vip_prioritario": false }
] }
```

**Pagamentos confirmados**: `GET /api/admin/financeiro?tipo=depositos&status=pago&pagina=1&porPagina=20`

```json
{ "itens": [
  { "id": 1, "username": "carla.dias", "valor": "320.00", "created_at": "2026-12-21T21:26:00Z", "pago_em": "2026-12-21T21:33:00Z" }
] }
```

Pagamento confirmado há mais de 30 minutos nunca vira aviso, para não avisar de coisa antiga.

**Saques decididos** (opcional, para o relatório): a mesma lista com `status=pago`, `recusado` ou `falhou`, do pedido mais novo para o mais antigo. Usa `valor`, `status`, `created_at` e `decidido_em`. Sem isso, o relatório mostra os saques que saíram da fila.

**Detalhe de um saque** (opcional): `GET /api/admin/saques/<id>`, com `saque`, `jogador`, `sinais` (`texto` e `tom`) e `outrosSaques`. Sem isso, a tela do saque mostra só o valor e o botão para abrir o painel.

**Decidir um saque** (opcional): `POST /api/admin/saques/<uuid>` com `{"acao":"aprovar"}` ou `{"acao":"recusar","motivo":"..."}`, nesta ordem e sem mais nenhum campo. O que é conferido antes está em `lib/decidir.js`; se faltar algum campo, o Ronda não envia. A conta das últimas 24 horas usa `user_id`, `valor`, `status` e `created_at` da lista de saques.

### Nome e ícone

`lib/marca.js` lê `/manifest.webmanifest` (campos `short_name` e `icons`) e, se não achar, os `<link rel="icon">` da página inicial. Só aceita ícones do próprio site.

## Reescrevendo o conector

O vigia usa só isto do conector:

| Do conector | O que precisa fazer |
|---|---|
| `temSessao` | `true` se há uma sessão guardada |
| `pedir(caminho)` | Devolve `{ ok, status, json, erro, data, antes, depois }`. `status` `401`/`403` significa sessão vencida |
| `renovar()` | Mantém a sessão viva |
| `entrar(usuario, senha, codigo)` | Devolve `{ ok: true }`, `{ precisaCodigo: true }` ou `{ erro: 'mensagem' }` |
| `incompativel()` | `''` se o site é compatível; senão, o motivo para mostrar no app |

Se a sua API tiver outro formato, o caminho mais curto é o `pedir` traduzir as respostas para os formatos acima. Se os tipos de aviso forem outros, ajuste `checar`, `mensagens`, `novosSaques` e `novosDepositos` em `lib/vigia.js`.

## Testando

`test/painel-falso.js` implementa o contrato inteiro em memória. Os testes (`npm test`) e a demonstração (`npm run local`) usam ele, então é o melhor ponto de partida para conferir um conector novo.
