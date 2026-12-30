<p align="center"><a href="https://ronda-extensao.vercel.app"><img src="docs/telas/ronda.gif" alt="O ponto do Ronda dá a volta no anel e avisa: chegou mensagem, chegou pedido, chegou pagamento" width="100%"></a></p>

# Ronda

**Chegou, tocou.** O Ronda acompanha os seus painéis de atendimento e avisa na hora quando entra mensagem de cliente, pedido novo ou pagamento. Feito para quem cuida de vários painéis ao mesmo tempo e não pode deixar ninguém esperando.

São duas formas de usar, com o mesmo coração (`lib/vigia.js`):

| | **Extensão** | **App com servidor próprio** |
|---|---|---|
| Onde avisa | No computador, com som | No celular, com notificação |
| Responde clientes | Não, só avisa | Sim, sem sair do app |
| Responde pedidos | Não, só avisa | Sim, com Face ID, digital ou PIN |
| Precisa de servidor | Não | Sim, o seu |
| Funciona com o computador desligado | Não | Sim |
| Para começar | **[Baixar a extensão](https://ronda-extensao.vercel.app/#instalar)** | **[Guia do servidor](docs/servidor.md)** |

## O app

<table>
  <tr>
    <td align="center" width="33%"><img src="docs/telas/principal.png" alt="Tela principal com 5 conversas esperando em 4 centrais"><br><sub><b>Tudo numa olhada</b><br>O anel mostra o que espera agora</sub></td>
    <td align="center" width="33%"><img src="docs/telas/fila.png" alt="Fila de espera com as conversas mais antigas primeiro"><br><sub><b>Fila de espera</b><br>Quem espera há mais tempo vem primeiro</sub></td>
    <td align="center" width="33%"><img src="docs/telas/contas.png" alt="Lista de contas dos atendentes"><br><sub><b>Contas separadas</b><br>Cada atendente com o próprio login</sub></td>
  </tr>
</table>

Um app web instalado na Tela de Início do iPhone ou do Android. Avisa com o celular bloqueado e o app fechado.

- **Aviso que se resolve sozinho.** Resolveu no painel? A notificação e o número no ícone somem em segundos.
- **Conversa sem trocar de app.** Responda o cliente, abra as imagens que ele mandou e veja quando ele leu. O Ronda lê a pergunta e sugere a resposta com os dados do painel; quem envia é você. [Como funciona](docs/servidor.md#responder-clientes).
- **Relatório seu.** Só o que você fez, em cada central e somado, por dia ou período.
- **Pedidos sem sair da fila.** Aceite ou recuse um de cada vez, sempre com o desbloqueio do aparelho. [Como funciona](docs/servidor.md#responder-pedidos).
- **Uma conta por atendente.** Centrais, logins e avisos de cada um, separados. [Como criar](docs/servidor.md#contas-cada-atendente-com-o-próprio-login-nas-casas).
- **Amigos.** Quem mais usa o mesmo Ronda, com foto, status e as centrais em comum. [O que cada um vê](docs/servidor.md#amigos).
- **Do seu jeito, em cada aparelho.** Ordem das centrais, tipos de aviso, silêncio por central, modo claro ou escuro e seis cores.
- **Tela bloqueada discreta.** O aviso mostra só a central e o tipo. Nome e mensagem, só para quem ligar.
- **Vários negócios.** Separe a loja da clínica e filtre a tela.
- **Qualquer sistema.** Loja, site ou n8n avisam com um pedido HTTP, pela [entrada universal](docs/entrada.md).

<p align="center">
  <img src="docs/telas/escuro.png" alt="Modo escuro com a cor violeta" width="30%">
  <img src="docs/telas/aparencia.png" alt="Escolha de modo e cor de fundo" width="30%">
  <img src="docs/telas/codigo.png" alt="Código do autenticador em seis quadradinhos" width="30%">
</p>

## A extensão

<p align="center">
  <img src="docs/telas/extensao-principal.png" alt="Extensão com 3 conversas em 3 centrais" width="30%">
  <img src="docs/telas/extensao-parado.png" alt="Aviso de sessão expirada" width="30%">
</p>

Para Chrome, Edge, Brave, Opera e Vivaldi. Baixe em **[ronda-extensao.vercel.app](https://ronda-extensao.vercel.app)** e siga os passos da página. Leva uns dois minutos, sem cadastro.

- **Um som para cada coisa**, com volume próprio, mesmo com o navegador minimizado.
- **Número no ícone** com o que está pendente. Cai sozinho quando você resolve.
- **Silêncio na conversa aberta**: não toca para o cliente que você já está atendendo.
- **Aviso de problema**: sessão expirada deixa o ícone vermelho e avisa, mesmo com os avisos desligados.
- **Só lê.** Usa a sessão do seu navegador, nunca vê a sua senha e não responde nada.

Navegadores, atualização e solução de problemas: **[docs/extensao.md](docs/extensao.md)**.

> As imagens usam centrais e clientes fictícios.

## Como funciona

```mermaid
flowchart LR
  P[Painéis] -- "consulta a cada 2 s" --> V
  subgraph S[O seu servidor]
    V[Vigia de cada central] --> E[Compara com o que já viu]
    E --> H[(Volume: sessões e<br>histórico cifrados)]
    A[Responder cliente ou pedido:<br>confere, registra<br>e envia uma vez]
  end
  E -- "Web Push" --> N[Apple / Google]
  N --> C[O seu celular]
  C -- "toque" --> A
  A -- "só esta conversa ou pedido" --> P
```

Não existe conta central nem servidor em comum. Na extensão, tudo fica no seu navegador. No app, quem monta usa a própria hospedagem, as próprias variáveis e o próprio volume. Este repositório não tem credenciais, e clonar o código não dá acesso ao servidor de ninguém.

## Guias

| Quero | Guia |
|---|---|
| Publicar o meu servidor e instalar no celular | [docs/servidor.md](docs/servidor.md) |
| Usar, atualizar ou modificar a extensão | [docs/extensao.md](docs/extensao.md) |
| Conectar outro sistema com um pedido HTTP | [docs/entrada.md](docs/entrada.md) |
| Fazer o Ronda consultar outro painel | [docs/adaptar.md](docs/adaptar.md) |
| Saber o que fica guardado e por quanto tempo | [docs/privacidade.md](docs/privacidade.md) |

## Desenvolvimento

Precisa de **Node.js 20.15 ou mais novo**.

```bash
git clone https://github.com/gustavosouzaz/Ronda.git
cd Ronda
npm install
```

| Comando | O que faz |
|---|---|
| `npm run local` | Sobe o app com quatro centrais fictícias em `http://localhost:3000` (senha `ronda-local`) |
| `npm test` | Mais de 100 testes do servidor, das contas e das decisões contra painéis falsos, sem rede |
| `npm run pacote` | Gera o `.zip` e o `versao.json` da extensão em `site/downloads/` |
| `npm start` | Sobe o servidor de produção (precisa de `SENHA_APP` e `SEGREDO`) |

Para testar a extensão, carregue a pasta `extensao/` na página de extensões do navegador, com o **Modo do desenvolvedor** ligado.

**Publicar:** cada mudança passa por um pull request, com os testes no Node 20 e 22. Ao entrar na `main`, o Railway publica o app e o Vercel publica a pasta `site/`.

**Mensagens de erro:** uma frase curta, com o problema e, no máximo, o que fazer. Até 60 caracteres. Um teste confere.

## Estrutura

```
lib/vigia.js         vigia de uma central: compara leituras e emite novidades (servidor e extensão)
lib/painel.js        conector do servidor: login com 2FA, consultas e a trava do que pode ser enviado ao painel
lib/cofre.js         estado do servidor em disco, com sessões cifradas e cópia de segurança
lib/entrada.js       entrada universal: outro sistema manda o que ficou pendente e o que foi resolvido
lib/pessoas.js       pessoas, senhas e aparelhos conectados
lib/amigos.js        o que uma conta mostra para as outras: nome, foto, status e centrais em comum
lib/decidir.js       responder um pedido: conferências, trava de envio único e registro
lib/conversas.js     responder, resolver e reabrir: confere a pessoa, trava de envio único e confirmação no painel
lib/imagem.js        busca a imagem que o cliente mandou, com limites, para abrir dentro do app
lib/prontas.js       mensagens prontas, com mais de um jeito de falar
lib/sugestoes.js     resposta sugerida: entende a pergunta e busca o dado no painel (só leitura, nada vai para fora)
lib/regras.js        regras de cada central, lidas do painel na hora
lib/ficha.js         dados do cliente para ver sem sair da conversa (só leitura)
lib/riscos.js        restrições, sinais e contas ligadas do cliente (só leitura)
lib/tickets.js       novo ticket no suporte da plataforma: confere a pessoa, avisa repetido e abre uma vez só
lib/apostas.js       histórico do cliente e a análise com a IA do painel, só com confirmação
lib/fala.js          quantas mensagens esperam resposta e o começo da última, só na memória
lib/digital.js       desbloqueio do aparelho (WebAuthn), conferido no servidor
lib/saques.js        detalhe de um pedido e os últimos do mesmo cliente (só leitura)
lib/feitos.js        relatório: o que a própria conta fez, pelo registro do painel (só leitura)
lib/marca.js         nome e ícone oficiais da central, lidos do site
server.js            servidor HTTP, API, push e regras dos avisos
public/              app web do servidor (HTML, CSS e JS sem framework) e service worker
extensao/            extensão para Chrome, Edge, Brave, Opera e Vivaldi (Manifest V3)
site/                página de instalação: celular e extensão
scripts/pacote.js    gera os pacotes da extensão
test/                testes, painel falso e demonstração local
docs/                guias e prints
```

## Segurança

- **Só leitura:** o Ronda só pede listas aos painéis. Nunca abre conversa sozinho (isso marcaria como lida) nem altera nada. As exceções existem só no app com servidor e só quando a pessoa toca: responder um pedido, responder ou resolver uma conversa, abrir um ticket no suporte e pedir uma análise.
- **Responder pedidos:** a conexão com o painel barra tudo o que não seja leitura, login ou a resposta a um pedido específico. Cada envio exige o desbloqueio do aparelho, conferido no servidor, é registrado antes de sair e nunca se repete. Como funciona: [docs/servidor.md](docs/servidor.md#responder-pedidos).
- **Histórico de avisos:** cifrado no servidor e apagado depois de 7 dias. Detalhes e modelo de política em [docs/privacidade.md](docs/privacidade.md).
- **Senha do painel:** a extensão nunca vê; o servidor usa só durante o login e guarda a sessão cifrada com AES-256-GCM.
- **Contas:** cada uma numa pasta, cifrada com chave própria. Remover a conta apaga a pasta.
- **App do servidor:** um login por pessoa. Aparelhos podem ser desconectados na hora, e o dono é avisado de cada acesso novo. Cookie `HttpOnly`, `Secure` e `SameSite=Strict`, e bloqueio depois de 10 tentativas erradas em 15 minutos. Tentativas de aparelhos desconhecidos não trancam quem já usa.
- **Página de instalação:** estática, com política de segurança de conteúdo rígida e sem nenhum script de fora.

Encontrou um problema de segurança? Abra uma issue sem detalhes sensíveis e peça um contato privado.

## Limitações

- **Extensão:** só avisa com o navegador aberto (pode estar minimizado). Firefox e Safari ainda não são compatíveis.
- **Servidor:** precisa de hospedagem sempre ligada; Vercel e planos que dormem não servem. No iPhone, app web só toca o som padrão de notificação e exige iOS 16.4 ou mais novo, pela Tela de Início.
- **Painéis:** o conector incluído fala com painéis Next.js com login NextAuth. Para outros sistemas, use a [entrada universal](docs/entrada.md) (só no servidor) ou [adapte o conector](docs/adaptar.md).

## Tecnologias

Node.js (módulo `http` nativo, sem framework) · [web-push](https://github.com/web-push-libs/web-push) · Web Push com VAPID · WebAuthn · Service Worker · Badging API · Extensões Manifest V3 (offscreen, Worker, Web Audio) · HTML, CSS e JavaScript puros · `node:test` · Docker · Railway · Vercel.

A fonte da interface é a [Funnel Display](https://fonts.google.com/specimen/Funnel+Display), sob a licença SIL Open Font License (texto em `public/fonte-licenca.txt`).

## Licença

[MIT](LICENSE): pode usar, modificar e distribuir, inclusive em projetos comerciais, mantendo o aviso de licença.
