# Extensão do Ronda

A extensão toca um som e mostra um aviso no computador quando chega mensagem, saque ou depósito nas suas centrais de atendimento. Ela roda **inteira no seu navegador**: não tem servidor, não tem cadastro e usa o login que você já fez no painel.

**Baixar:** [ronda-extensao.vercel.app](https://ronda-extensao.vercel.app)

<p align="center">
  <img src="telas/extensao-principal.png" alt="Ronda com 3 pendências" width="30%">
  <img src="telas/extensao-ajustes.png" alt="Ajustes de som por tipo de aviso" width="30%">
  <img src="telas/extensao-parado.png" alt="Aviso de sessão expirada" width="30%">
</p>

## Navegadores

| Navegador | Situação |
|---|---|
| Google Chrome 116 ou mais novo | Compatível |
| Microsoft Edge | Compatível |
| Brave | Compatível |
| Opera | Compatível |
| Vivaldi | Compatível |
| Firefox | Ainda não. O Firefox só aceita extensões assinadas pela Mozilla e não tem o recurso que mantém o Ronda rodando com o navegador minimizado |
| Safari | Não |

Funciona no Windows, no macOS e no Linux. Não funciona em celular, porque os navegadores de celular não aceitam essas extensões. Para avisos no celular, veja a [versão com servidor próprio](servidor.md).

## Instalar

São quatro passos, iguais no Windows, no macOS e no Linux. A [página do Ronda](https://ronda-extensao.vercel.app) mostra esses passos para o navegador que você escolher, com um botão para copiar o endereço, e mais um para adicionar a primeira central.

1. Baixe **ronda-extensao.zip** na página.
2. Extraia numa pasta que você **não** vá apagar, por exemplo em Documentos. Não deixe em Downloads: o navegador usa essa pasta o tempo todo.
3. Abra a página de extensões do seu navegador:

   | Navegador | Endereço | Onde fica o botão |
   |---|---|---|
   | Chrome | `chrome://extensions` | **Carregar sem compactação**, no alto à esquerda |
   | Edge | `edge://extensions` | **Carregar sem pacote**, no alto à direita |
   | Brave | `brave://extensions` | **Carregar sem compactação**, no alto à esquerda |
   | Opera | `opera://extensions` | Botão de carregar sem compactação, no alto |
   | Vivaldi | `vivaldi://extensions` | Botão de carregar sem compactação, no alto |

4. Ligue o **Modo do desenvolvedor** (no Edge, fica na barra da esquerda, embaixo).
5. Clique no botão da tabela e escolha a pasta **Ronda** que você extraiu.
6. Fixe o ícone do Ronda na barra: clique no ícone de quebra-cabeça e no alfinete ao lado do Ronda.

> **Por que "Modo do desenvolvedor"?** As lojas de extensões cobram e revisam cada versão. Carregar da pasta é o jeito de usar o Ronda sem loja. Alguns navegadores mostram, ao abrir, um aviso sobre extensões no modo do desenvolvedor. Pode fechar o aviso; só não desative o Ronda.

## Primeiro uso

1. Entre no seu painel normalmente, no mesmo navegador.
2. Com o painel aberto, clique no ícone do Ronda › **Adicionar central**. O link da aba atual já vem preenchido.
3. Clique em **Adicionar** e permita o acesso ao site quando o navegador perguntar. O Ronda só lê os sites que você adicionar.
4. Pronto. Pode minimizar o navegador: o Ronda continua vigiando.

O número no ícone é o total pendente. Um **!** vermelho quer dizer que alguma central parou (por exemplo, a sessão expirou); clique no ícone para ver qual e entrar de novo.

## Ajustes

No botão de ajustes, no alto do Ronda:

- **Por tipo de aviso** (mensagem de cliente, saque para aprovar, depósito confirmado e problema de conexão): cada um tem o seu botão de ligar e desligar, o seu som e o seu volume. O botão ▶ toca o som.
- **Aviso no canto da tela:** mostra a notificação do sistema. O som toca de qualquer jeito.
- **Mostrar detalhes no aviso:** nome, valor e mensagem na notificação. Vem desligado: aparece só a casa e o tipo.
- **Cópia das centrais:** guardar na conta do navegador, salvar em arquivo ou restaurar.
- **Testar som e aviso:** toca e mostra um aviso de exemplo.

O botão **Receber avisos** cala tudo sem desconectar. Problemas de conexão avisam mesmo assim, para você não ficar sem saber que parou; para calar também esses, desligue o botão de **Problema de conexão**.

Quando você responde ou aprova algo no painel, neste navegador, o número e o aviso saem na hora. Se foi resolvido em outro aparelho, saem na próxima consulta, em até 2 segundos.

O Ronda não toca som da conversa que você está vendo agora no painel.

## Atualizar

Baixe a versão nova e extraia **por cima da mesma pasta**. Em até 30 segundos o Ronda percebe a versão nova e se recarrega sozinho, sem perder as centrais nem os ajustes. Se preferir, clique em recarregar (↻) na página de extensões.

**Não precisa remover a extensão para atualizar.** Se extraiu em outra pasta, use **Carregar sem compactação** nela: a versão nova entra no lugar da antiga e nada se perde.

### Removi e instalei de novo

- **Com a sincronização do navegador ligada**, o Ronda mostra "Encontrei as suas centrais". Clique em **Restaurar** e permita os sites. Pode levar alguns instantes para a cópia chegar.
- **Sem sincronização**, use um arquivo: antes de remover, ajustes › **Salvar em um arquivo**. Depois, **Restaurar de um arquivo**.
- **Os logins continuam valendo**, porque são do navegador, não do Ronda. O histórico de avisos não volta.

## Remover

Na página de extensões, clique em **Remover** no Ronda e apague a pasta.

## Privacidade

- **Os avisos ficam no seu navegador.** O histórico, com nomes e mensagens, fica só no armazenamento da extensão, no seu perfil. Não há conta do Ronda, servidor nem estatística de uso.
- **Cópia das centrais.** Para não perder a lista se a extensão for removida, os nomes, os endereços e os ajustes também ficam no armazenamento sincronizado. Se a sincronização do navegador estiver ligada, ele guarda isso na sua conta (Google, Microsoft...). Nunca vão mensagens, nomes de clientes, histórico nem senhas. Para desligar e apagar: ajustes › **Guardar na conta do navegador**.
- **Nenhuma senha passa pelo Ronda.** Ele usa a sessão que já existe no navegador, do mesmo jeito que o painel aberto numa aba.
- **Só os sites que você adicionar.** O acesso a cada site é pedido na hora e devolvido quando você remove a central.
- **Histórico com prazo.** Os avisos somem depois de 7 dias, ou na hora em ajustes › **Apagar o histórico de avisos**.
- **Só leitura.** A extensão pede as listas de pendências. Nunca abre uma conversa (isso a marcaria como lida), aprova ou muda nada.
- **A página de download não recebe nada.** Ela só entrega os arquivos; a extensão nunca fala com ela.

Duas pessoas no mesmo computador, com perfis diferentes do navegador, têm cada uma o seu Ronda, sem ver as centrais da outra.

## Permissões

| Permissão | Para quê |
|---|---|
| `storage` | Guardar centrais, ajustes e histórico no seu perfil, e a cópia da lista de centrais |
| `alarms` | Conferir a cada 30 segundos se o Ronda está rodando |
| `notifications` | Mostrar o aviso no canto da tela |
| `offscreen` | Manter a vigia e o som rodando com o navegador minimizado |
| `scripting` | Saber qual conversa está aberta, para não tocar som dela |
| `activeTab` | Preencher o link da aba atual ao adicionar uma central |
| Acesso a sites (opcional) | Pedido para cada central que você adiciona, e só para ela |

## Problemas comuns

| Sintoma | O que fazer |
|---|---|
| "Este site não é compatível" | O painel não segue o formato que o Ronda entende. Veja [adaptar.md](adaptar.md) |
| A central mostra "Entrar" | A sessão do painel expirou. Clique em **Entrar**, faça login no site e o Ronda volta sozinho |
| Sem som | Confira o volume do sistema, o **Receber avisos** e o tipo de aviso nos ajustes. Use **Testar som e aviso** |
| A extensão sumiu depois de reiniciar | A pasta foi apagada ou movida. Instale de novo numa pasta fixa |
| Não avisa com o navegador fechado | É esperado: a extensão só funciona com o navegador aberto (pode estar minimizado) |

---

## Para quem desenvolve

### Como funciona por dentro

```mermaid
flowchart LR
  F[fundo.js<br>service worker] -- mantém vivo --> M[motor.html<br>documento oculto]
  M --> T[trabalho.js<br>Worker]
  T -- "a cada 2 s, com o login do navegador" --> P[Painéis]
  T -- novidades --> M
  M -- som --> S((🔊))
  M -- aviso --> F
  F --> N[Notificação, número no ícone, histórico]
  A[aba.js + pagina.js<br>nas páginas das centrais] -- conversa aberta --> F
```

- **`fundo.js`** (service worker) cria o motor, registra os scripts em cada central, desenha o número no ícone, mostra as notificações e guarda o histórico.
- **`motor.html` / `motor.js`** é um documento oculto (`chrome.offscreen`) que segura o Worker e toca os sons. O navegador não reduz o ritmo dele com a janela minimizada.
- **`trabalho.js`** consulta cada central com `fetch` e `credentials: 'include'`, usando a mesma classe `Vigia` do servidor.
- **`vigia.js`** é cópia de `lib/vigia.js`. Um teste garante que as duas são iguais, e `npm run pacote` copia de novo.
- **`aba.js` e `pagina.js`** rodam nas páginas das centrais para saber qual conversa está aberta e abrir o item clicado no histórico.
- O alarme de 30 segundos recria o motor se ele cair e recarrega a extensão quando a versão no disco muda.

### Carregar direto do código

Na página de extensões, carregue a pasta `extensao/` deste repositório. Depois de mudar um arquivo, clique em recarregar (↻).

### Gerar os pacotes

```bash
npm run pacote
```

Gera em `site/downloads/`:

- `ronda-extensao.zip` com a pasta `Ronda/` e um `LEIA-ME.txt`;
- `versao.json`, que a página lê para mostrar a versão e o tamanho.

Para lançar uma versão nova, mude `version` em `extensao/manifest.json` e rode o comando.

### Distribuir a sua própria versão

Se você modificar a extensão e for distribuir para outras pessoas:

1. **Troque o identificador.** O campo `key` do `manifest.json` fixa o ID da extensão. Apague esse campo (o navegador gera um ID pela pasta) ou gere uma chave sua, para que a sua versão e a original não se confundam no mesmo navegador.
2. **Troque o nome**, se quiser deixar claro que é outra versão.
3. Gere os pacotes e publique a sua página (abaixo).

### Publicar a sua página no Vercel

A pasta `site/` é uma página estática: HTML, CSS e JavaScript, sem compilação. O `site/vercel.json` já define os cabeçalhos de segurança e de download.

1. Crie uma conta no [Vercel](https://vercel.com) (a sua; o plano gratuito serve).
2. Em `site/index.html`, troque os links do GitHub e o `og:url`/`og:image` pelo seu endereço.
3. Rode `RONDA_PAGINA=https://seu-endereco npm run pacote` para o LEIA-ME apontar para a sua página.
4. No painel do Vercel, importe o seu repositório e defina **Root Directory** como `site`. A partir daí, cada mudança na `main` publica a página sozinha.

   Sem ligar o repositório, dá para publicar à mão:

   ```bash
   npx vercel login
   npx vercel deploy site --prod
   ```

Use **o seu** login do Vercel. Nunca coloque um token de acesso no repositório; em automação, passe pela variável de ambiente `VERCEL_TOKEN`.
