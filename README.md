<p align="center"><img src="docs/telas/extensao-capa.png" alt="Ronda: nenhum cliente esperando sem você saber" width="100%"></p>

# Ronda

**Aviso na hora para quem atende em painéis de atendimento.** O Ronda acompanha as suas centrais e avisa, com som e notificação, quando chega mensagem de cliente, saque para aprovar ou depósito confirmado. Feito para quem cuida de vários painéis ao mesmo tempo e não pode deixar ninguém esperando.

O Ronda existe em duas formas, com o mesmo coração (`lib/vigia.js`):

| | **Extensão** | **App com servidor próprio** |
|---|---|---|
| Onde avisa | No computador, com som | No celular, com notificação push |
| Precisa de servidor | Não | Sim, o seu |
| Login nas centrais | O que você já fez no navegador | Feito pelo app, guardado cifrado no seu servidor |
| Funciona com o computador desligado | Não | Sim |
| Para começar | [Baixar na página](https://ronda-extensao.vercel.app) | [Guia do servidor próprio](docs/servidor.md) |

## Escolha o seu caminho

### Só quero usar

Acesse **[ronda-extensao.vercel.app](https://ronda-extensao.vercel.app)**, escolha o seu navegador (Chrome, Edge, Brave ou Opera; no Vivaldi, siga os passos do Chrome), baixe o `.zip` e siga os quatro passos que a página mostra. Leva uns dois minutos, em qualquer sistema.

Não tem cadastro. O Ronda roda inteiro no seu navegador, com o seu login. Detalhes, navegadores e solução de problemas em **[docs/extensao.md](docs/extensao.md)**.

### Quero a minha própria versão

Clone o repositório e monte do seu jeito:

- **[docs/servidor.md](docs/servidor.md)**: instalar as dependências, gerar as suas credenciais e publicar o servidor no Railway, em Docker ou numa máquina sua, para receber push no celular.
- **[docs/extensao.md](docs/extensao.md#para-quem-desenvolve)**: como a extensão funciona por dentro, gerar os pacotes e publicar a sua própria página de download no Vercel.
- **[docs/entrada.md](docs/entrada.md)**: conectar qualquer sistema (loja, site, n8n) com um pedido HTTP, sem mexer no código do Ronda.
- **[docs/adaptar.md](docs/adaptar.md)**: fazer o Ronda consultar sozinho outro painel de atendimento.

## Cada pessoa com os seus dados

O Ronda não tem conta central, banco de dados compartilhado nem servidor em comum.

- **Na extensão**, o histórico fica só no perfil do seu navegador. A lista de centrais e os ajustes também ganham uma cópia no armazenamento sincronizado do navegador, que dá para desligar. Nenhuma senha passa pelo Ronda, e a página de download só entrega os arquivos.
- **Na versão com servidor**, cada pessoa cria a própria hospedagem, define as próprias variáveis (`SENHA_APP` e `SEGREDO`) e guarda tudo no próprio volume. As chaves de notificação são geradas no primeiro uso, só para aquele servidor.
- **Este repositório não contém credenciais.** Clonar o código não dá acesso ao servidor de ninguém, e nenhuma versão depende do ambiente de outra pessoa.

## A extensão

<p align="center">
  <img src="docs/telas/extensao-principal.png" alt="Ronda com 3 pendências" width="30%">
  <img src="docs/telas/extensao-ajustes.png" alt="Ajustes de som por tipo de aviso" width="30%">
  <img src="docs/telas/extensao-parado.png" alt="Aviso de sessão expirada" width="30%">
</p>

- **Som na hora**, mesmo com o navegador minimizado. Um som diferente para cada tipo de aviso, com volume próprio.
- **Número no ícone** com o que está pendente. Zera sozinho quando você resolve pelo site.
- **Silêncio na conversa aberta**: não toca som da conversa que você já está vendo.
- **Aviso de problema**: se uma sessão expira, o ícone fica com **!** vermelho e o Ronda avisa, mesmo com os avisos desligados.
- **Centrais protegidas**: removeu a extensão sem querer? A lista volta pela conta do navegador ou por um arquivo.
- **Modo claro, escuro ou igual ao do aparelho**, com um botão no alto. No app também.
- **Várias centrais**, cada uma com o nome e o ícone do próprio site.
- **Um botão por tipo de aviso**: mensagem, saque, depósito e problema de conexão, cada um com o seu som.

## O app com servidor próprio

<table>
  <tr>
    <td align="center" width="33%"><img src="docs/telas/principal.png" alt="Tela principal com 3 pendências"><br><sub><b>Tudo numa olhada</b><br>Pendências, centrais e o liga/desliga</sub></td>
    <td align="center" width="33%"><img src="docs/telas/centrais.png" alt="Lista de centrais e histórico de avisos"><br><sub><b>Centrais e histórico</b><br>Tocar abre o painel</sub></td>
    <td align="center" width="33%"><img src="docs/telas/codigo.png" alt="Código do autenticador em seis quadradinhos"><br><sub><b>Login com 2FA</b><br>Seis quadradinhos e botão de colar</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/telas/instalar-iphone.png" alt="Tutorial de instalação no iPhone"><br><sub><b>Instalação no iPhone</b><br>Passo a passo ilustrado</sub></td>
    <td align="center"><img src="docs/telas/instalar-android.png" alt="Tutorial de instalação no Android"><br><sub><b>Instalação no Android</b><br>Ou um toque em Instalar agora</sub></td>
    <td align="center"><img src="docs/telas/ajustes.png" alt="Ajustes de avisos"><br><sub><b>Ajustes</b><br>Escolha o que avisa em cada aparelho</sub></td>
  </tr>
</table>

Um servidor Node.js consulta as centrais a cada 2 segundos e manda Web Push para o celular. É um app web instalado na Tela de Início: funciona com o celular bloqueado e o app fechado, sem app nativo.

- **Push no iPhone e no Android**, com o número de pendências no ícone do app. Resolveu no painel, o aviso e o número somem sozinhos em poucos segundos.
- **Qualquer sistema**, não só painéis compatíveis: ele avisa o que ficou pendente e o que foi resolvido, com os tipos de aviso que você inventar.
- **Contas separadas**: cada atendente entra nas casas com o próprio login. Nada passa de uma conta para a outra.
- **Aprovar saque na própria fila**: até R$ 700 por saque, um de cada vez, sempre com o desbloqueio do aparelho: rosto, digital, PIN, desenho ou senha.
- **Equipe**: cada pessoa com o próprio login, vendo e recebendo só o que é dela.
- **Vários negócios no mesmo app**: separe a loja da clínica, filtre a tela e silencie cada um, por aparelho.
- **Privacidade na tela bloqueada**: o aviso mostra só a casa e o tipo. Nome, valor e mensagem, só para quem ligar.
- **Fila e relatório**: passe a parte colorida para o lado e veja quem espera há mais tempo, com valor e filtro por saque ou mensagem, e o relatório de hoje, de ontem ou de um período, com saques pagos, recusados e com falha lidos do painel. Tocar num saque mostra os sinais de risco que o painel aponta.
- **A lista na sua ordem**: arraste as centrais para a posição que quiser.
- **Seis cores de fundo**, além dos modos claro e escuro.
- **Liga e desliga por aparelho**, sem desconectar as centrais.
- **Login com 2FA** pelo app. A senha do painel nunca é gravada; só a sessão, cifrada.
- **Leve**: um processo, uma dependência, cerca de 65 MB de memória.

```mermaid
flowchart LR
  subgraph S[O seu servidor · Node.js]
    V[Vigia de cada central] --> E[Compara com o que já viu]
    E --> H[(O seu volume:<br>sessões cifradas,<br>histórico, inscrições)]
  end
  P[Painéis] -- "consulta a cada 2 s" --> V
  E -- "Web Push (VAPID)" --> N[Serviço de push<br>Apple / Google]
  N --> C[O seu celular]
```

Como publicar o seu: **[docs/servidor.md](docs/servidor.md)**.

> Os prints usam centrais e clientes fictícios da demonstração local.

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
| `npm test` | Testes do servidor e do vigia contra painéis falsos, sem rede |
| `npm run pacote` | Gera o `.zip` e o `versao.json` da extensão em `site/downloads/` |
| `npm start` | Sobe o servidor de produção (precisa de `SENHA_APP` e `SEGREDO`) |

Para testar a extensão, carregue a pasta `extensao/` na página de extensões do navegador, com o **Modo do desenvolvedor** ligado.

**Mensagens de erro:** uma frase curta, com o problema e, no máximo, o que fazer. Até 60 caracteres. Um teste confere.

## Estrutura

```
lib/vigia.js         vigia de uma central: compara leituras e emite novidades (servidor e extensão)
lib/painel.js        conector do servidor: login com 2FA e consultas ao painel
lib/cofre.js         estado do servidor em disco, com sessões cifradas e cópia de segurança
lib/entrada.js       entrada universal: outro sistema manda o que ficou pendente e o que foi resolvido
lib/pessoas.js       pessoas, senhas e aparelhos conectados
lib/aprovar.js       aprovar um saque: conferências, trava de envio único e registro
lib/digital.js       Face ID e digital (WebAuthn), conferidos no servidor
lib/saques.js        detalhe de um saque e contas de pagos, recusados e falhas (só leitura)
lib/marca.js         nome e ícone oficiais da central, lidos do site
server.js            servidor HTTP, API, push e regras dos avisos
public/              app web do servidor (HTML, CSS e JS sem framework) e service worker
extensao/            extensão para Chrome, Edge, Brave, Opera e Vivaldi (Manifest V3)
site/                página de download publicada no Vercel
scripts/pacote.js    gera os pacotes da extensão
test/                testes, painel falso e demonstração local
docs/                guias e prints
```

## Segurança

- **Só leitura:** o Ronda só pede listas aos painéis. Nunca abre conversa (isso marcaria como lida) nem altera nada. A única exceção é aprovar saque, no app com servidor, quando a pessoa toca em Aprovar e confirma.
- **Aprovar saque:** a conexão com o painel recusa qualquer pedido que não seja leitura, login ou a aprovação de um saque específico. Cada envio exige Face ID conferido no servidor, é registrado antes de sair e nunca se repete. Como funciona: [docs/servidor.md](docs/servidor.md#aprovar-saque).
- **Histórico de avisos:** cifrado no servidor e apagado depois de 7 dias. Detalhes e modelo de política em [docs/privacidade.md](docs/privacidade.md).
- **Senha do painel:** a extensão nunca vê; o servidor usa só durante o login e guarda a sessão cifrada com AES-256-GCM.
- **App do servidor:** um login por pessoa, que só vê os negócios liberados para ela. Aparelhos podem ser desconectados na hora, e o dono é avisado de cada acesso novo. Cookie `HttpOnly`, `Secure` e `SameSite=Strict`, e bloqueio depois de 10 tentativas erradas em 15 minutos. Tentativas de aparelhos desconhecidos não trancam quem já usa.
- **Página de download:** estática, com política de segurança de conteúdo rígida e sem nenhum script de fora.

Encontrou um problema de segurança? Abra uma issue sem detalhes sensíveis e peça um contato privado.

## Limitações

- **Extensão:** só avisa com o navegador aberto (pode estar minimizado). Firefox e Safari ainda não são compatíveis.
- **Servidor:** precisa de hospedagem sempre ligada; Vercel e planos que dormem não servem. No iPhone, app web só toca o som padrão de notificação e exige iOS 16.4 ou mais novo, pela Tela de Início.
- **Painéis:** o conector incluído fala com painéis Next.js com login NextAuth. Para outros sistemas, use a [entrada universal](docs/entrada.md) (só no servidor) ou [adapte o conector](docs/adaptar.md).

## Tecnologias

Node.js (módulo `http` nativo, sem framework) · [web-push](https://github.com/web-push-libs/web-push) · Web Push com VAPID · Service Worker · Badging API · Extensões Manifest V3 (offscreen, Worker, Web Audio) · HTML, CSS e JavaScript puros · `node:test` · Docker · Vercel.

A fonte da interface é a [Funnel Display](https://fonts.google.com/specimen/Funnel+Display), sob a licença SIL Open Font License (texto em `public/fonte-licenca.txt`).

## Licença

[MIT](LICENSE): pode usar, modificar e distribuir, inclusive em projetos comerciais, mantendo o aviso de licença.
