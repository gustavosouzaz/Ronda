# Ronda com servidor próprio

Esta é a versão do Ronda que manda **notificação push para o celular**, mesmo com o computador desligado. Ela precisa de um servidor sempre ligado, e esse servidor é **seu**: você cria, você paga (ou usa um plano gratuito que não durma) e só você tem acesso.

> Quer só o aviso com som no computador? A extensão não precisa de nada disto. Veja [extensao.md](extensao.md).

## O servidor é seu

Quem monta o Ronda com servidor próprio:

- cria **a própria conta** na hospedagem (Railway, Render, Fly.io, uma VPS ou um computador em casa);
- define **as próprias variáveis** `SENHA_APP` e `SEGREDO`, que nunca devem ser compartilhadas;
- entra nas centrais com **o próprio login**;
- guarda tudo **no próprio volume**;
- pode criar [contas](#contas-cada-atendente-com-o-próprio-login-nas-casas) para a equipe usar o mesmo servidor, cada uma com os dados separados.

Não existe cadastro central nem chave embutida no código. As chaves de notificação (VAPID) são geradas na primeira vez que o servidor sobe e ficam só no seu volume. Clonar este repositório não dá acesso ao servidor de ninguém, e o servidor de ninguém dá acesso ao seu.

## O que você precisa

| Item | Para quê |
|---|---|
| **Node.js 20.15 ou mais novo** | Rodar no seu computador para testar. Em produção o Docker já traz o Node |
| **Uma hospedagem sempre ligada** que rode Docker | O servidor consulta as centrais a cada 2 segundos, sem parar |
| **Um disco persistente (volume)** | Guarda sessões, histórico e inscrições entre atualizações |
| **HTTPS** | Notificação push só funciona em endereço `https://` |

**Banco de dados:** não precisa. Os dados do dono ficam em `estado.json`, na pasta de dados, com uma cópia de segurança ao lado (`estado.json.copia`). Cada conta tem os mesmos dois arquivos em `contas/<conta>/`, cifrados com uma chave só dela. Sessões das centrais, histórico, pendências e aprovações vão cifrados com AES-256-GCM. Para trocar por um banco, todo o acesso ao disco está em `lib/cofre.js`.

**Não serve:** hospedagem que dorme sem visitas ou que só roda por requisição (Vercel, Netlify Functions e planos gratuitos que suspendem o serviço). O Vercel serve para a **página de download da extensão**, não para este servidor.

## 1. Testar no seu computador

```bash
git clone https://github.com/gustavosouzaz/Ronda.git
cd Ronda
npm install
npm run local
```

Abra `http://localhost:3000` e use a senha `ronda-local`. A demonstração sobe quatro centrais fictícias que geram mensagens, pedidos e pagamentos de mentira. Na quarta central, teste o login com usuário `ana`, senha `senha-certa` e código `123456`.

```bash
npm test
```

Os testes rodam contra painéis falsos, sem rede.

## 2. Gerar as suas credenciais

Você precisa de duas:

```bash
# SEGREDO: 64 caracteres aleatórios. Cifra as sessões guardadas.
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

`SENHA_APP` é a senha do **dono**: quem entra com ela vê e muda tudo. O endereço do app pode ser descoberto por qualquer um (num repositório público, o GitHub mostra o link do Railway), então use 16 caracteres ou mais. Para a equipe, não compartilhe essa senha: crie um login para cada pessoa no app.

Guarde as duas num gerenciador de senhas. **Não coloque no código, num arquivo do repositório nem num print.** Se o `SEGREDO` mudar, é preciso entrar de novo nas centrais e com a senha do dono, e o histórico e as pendências guardadas se perdem.

## 3. Publicar

### Railway

O repositório já vem pronto (`Dockerfile` e `railway.json`).

1. Faça um fork deste repositório na sua conta do GitHub (ou envie o código para um repositório seu).
2. No Railway, crie um projeto **na sua conta** com **Deploy from GitHub repo** e escolha o seu repositório.
3. Mantenha **uma instância só** (o `railway.json` já define isso). O volume não permite duas.
4. Clique com o botão direito no serviço › **Attach volume**, com o caminho de montagem **`/dados`**. Sem o volume, cada atualização apaga logins e inscrições.
5. Em **Variables**, crie `SENHA_APP` e `SEGREDO` com os valores do passo 2.
6. Em **Settings › Networking**, clique em **Generate Domain**.
7. Abra `https://seu-endereço/saude`. Deve aparecer `ok`.

O Railway preenche `PORT` e o endereço público sozinhos.

### Qualquer outro lugar com Docker

```bash
docker build -t ronda .
docker run -d --name ronda --restart always \
  -p 3000:3000 \
  -v ronda-dados:/dados \
  -e SENHA_APP='a-sua-senha' \
  -e SEGREDO='o-seu-segredo' \
  -e CONTATO='https://ronda.seu-dominio.com' \
  ronda
```

Coloque um proxy com HTTPS na frente (Caddy, Nginx com Let's Encrypt, Cloudflare Tunnel) e aponte para a porta 3000.

### Sem Docker

```bash
npm ci --omit=dev
SENHA_APP='...' SEGREDO='...' PASTA_DADOS=/caminho/para/dados node server.js
```

Use um gerenciador de processos (systemd, pm2) para religar o servidor se ele cair.

## Variáveis

| Variável | Também aceita | Obrigatória | Para quê |
|---|---|---|---|
| `SENHA_APP` | `Password` | Sim | Senha do dono. Mínimo 8 caracteres, recomendado 16 ou mais. Trocar desconecta quem entrou com ela |
| `SEGREDO` | `Secret-Key` | Sim | 24 caracteres aleatórios ou mais. Cifra as sessões |
| `CONTATO` | | Recomendada fora do Railway | Endereço `https://` do app ou `mailto:`, exigido pelos serviços de push |
| `SITE` | | Não | Site que faz o link único de acesso das contas. Padrão: a página do Ronda. Vazio, a mensagem leva o endereço do seu servidor |
| `PASTA_DADOS` | | Não | Onde fica o `estado.json`. No Docker já é `/dados` |
| `PORT` | | Não | Porta HTTP. Padrão `3000` |
| `INTERVALO_MS` | | Não | Intervalo entre consultas, em milissegundos. Padrão `2000`, mínimo `1000` |

Os nomes não diferenciam maiúscula, hífen ou sublinhado: `Secret-Key`, `SECRET_KEY` e `secretkey` são a mesma variável.

## 4. Instalar no celular

- **iPhone (iOS 16.4 ou mais novo):** abra o seu endereço no Safari e siga o tutorial da tela para adicionar à Tela de Início. Abra pelo ícone, digite a sua `SENHA_APP`, entre nas centrais e toque em **Ligar notificações**.
- **Android:** no Chrome, toque em **Instalar agora** ou em ⋮ › Adicionar à tela inicial.

<p align="center">
  <img src="telas/instalar-iphone.png" alt="Passo a passo de instalação no iPhone" width="30%">
  <img src="telas/instalar-android.png" alt="Passo a passo de instalação no Android" width="30%">
</p>

## Contas: cada atendente com o próprio login nas casas

Use quando cada pessoa tem o próprio usuário no painel. Cada conta é um Ronda separado, no mesmo servidor.

1. **Ajustes › Contas › Criar conta**. Escolha o usuário e uma senha provisória de 8 letras ou mais, ou deixe vazio e o Ronda cria uma. Mande para a pessoa o texto que aparece.
2. Ela abre o mesmo endereço, instala no celular, entra e cria a própria senha. A provisória deixa de valer.
3. As suas casas já estão na lista dela, sem login. Ela entra em cada uma com o usuário dela.

- **Nada se mistura:** casas, sessões, avisos, histórico, relatório e aprovações são de cada conta, em pastas diferentes e com chaves diferentes.
- **O que o dono vê:** nome, usuário, último uso e se a conta está pronta: quantas centrais conectou, se os avisos estão ligados e se já cadastrou um aparelho para decidir. Nunca clientes, mensagens, valores ou o nome das centrais.
- **O que a conta do colega pode:** responder e decidir só nas centrais em que ele entrou com o próprio login, com o desbloqueio do aparelho dele e o mesmo valor máximo. Não cria contas nem alcança a do dono.
- **Link único (opcional):** se você publica a pasta `site/` no Vercel, crie lá a variável `RONDA_URL` com o endereço do seu servidor. A mensagem de acesso passa a levar um link do site: no celular ele abre o Ronda, no computador mostra a extensão. O endereço não aparece na página nem no código.
- **Conta mestre:** é a do dono, que entra com a `SENHA_APP`. Só ela cria contas, muda nome e usuário, dá outra senha provisória e remove.
- **Dar outra senha provisória** tira a pessoa de todos os aparelhos e de todas as casas. Assim, quem gera a senha não consegue agir no painel no nome dela.
- **Remover conta** apaga tudo o que é dela.
- Limite de 10 contas. Cada uma consulta as casas por conta própria, então o movimento nos painéis cresce junto.
- Quem hospeda guarda as sessões, cifradas, de todas as contas, e tem a chave do servidor. Combine isso com a equipe.

## Responder pedidos

Na fila de espera, cada pedido de pagamento tem os botões **✕** (recusar) e **Aprovar**. Vale nas centrais com esse tipo de aviso ligado. Na primeira decisão de cada aparelho, o Ronda pede a senha e cadastra o desbloqueio dele. Depois, só o desbloqueio, toda vez.

**Funciona com** o que a pessoa já usa para desbloquear: Face ID, Touch ID ou código no iPhone; digital, rosto, PIN, desenho ou senha no Android; Windows Hello (PIN, digital ou rosto); Touch ID ou senha no Mac. Aparelho sem bloqueio de tela não decide. O Ronda recebe só a confirmação, nunca o PIN ou a senha do aparelho.

**O que aparece na hora de decidir**

- Os alertas do painel.
- **Últimas 24 horas, com este:** quantos pedidos e quanto somam. Conta os pagos, em processamento e aguardando; recusado e com falha não contam, como no painel. Se não der para ler tudo, o Ronda diz que não contou, em vez de mostrar um número errado.
- Os números do jogador com os nomes do painel. **Jogado** e **Lucro do jogador** são só do cassino, como lá; o esporte está no **GGR do esporte**, e o **GGR total** soma os dois. Vermelho é o que pesa contra a casa.
- Os últimos pedidos do cliente.

O limite de cada central fica nos três pontinhos, em **Limite em 24 horas**. É só um aviso: quem decide é a pessoa.

**Recusar** exige motivo, de 3 a 300 letras, a mesma regra do painel. Há textos prontos, que dá para editar, e os que combinam com o pedido vêm primeiro. **O cliente vê o motivo no site**, e o valor volta para a carteira dele. O Ronda confere se o motivo chegou ao painel.

**O que o Ronda faz a cada decisão**

1. Lê o pedido no painel e mostra tudo acima.
2. Pede o desbloqueio. A assinatura vale para aquele pedido e aquela decisão, uma vez, por 2 minutos, e é conferida no servidor. A de recusar não aprova, nem o contrário. Com a tela aberta, o Ronda confere o pedido de novo a cada 40 segundos e renova o prazo, até meia hora. Se algo mudou, mostra; se alguém já decidiu, avisa. Celular bloqueado por mais de 1 minuto fecha a tela.
3. Lê o pedido de novo. Se o valor, o destino ou os alertas mudaram, para.
4. Grava em disco que vai enviar. Só então envia, **uma vez**.
5. Pergunta ao painel como ficou. Sem resposta clara, mostra **Sem confirmação** e nunca envia de novo.

Um pedido tem uma resposta só, mesmo com duas contas ao mesmo tempo ou depois de o servidor reiniciar.

**Só se aprova pelo painel** (mas dá para recusar por aqui): valor acima do máximo, destino em nome de outra pessoa, pagamento feito por outra pessoa e conta do cliente inativa.

**Só pelo painel, para tudo:** envio incerto, pedido já decidido ou painel com formato diferente do esperado.

**Falhou ou foi recusado:** o motivo do painel aparece na própria linha, em **Últimos resolvidos**. Quando é a resposta crua do gateway, como "failed", o Ronda diz antes o que ela quer dizer. A falha aparece segundos depois de aprovar, vem na frente dos outros por 30 minutos e vale também para o que não passou pela fila e para o que o banco devolveu depois de pago.

**Depois de decidido:** toque nele em **Últimos resolvidos**, ou no aviso, para ver como terminou, quando, quem decidiu e os números do cliente. Quem entra por **Pessoas** só abre os que aparecem na própria tela.

**Quem decide:** só o dono da conta, com o próprio login no painel. Quem entra por **Pessoas** divide o acesso de outro e não decide.

**Desligar:** três pontinhos da central, no tipo de aviso, em cada aparelho. **Celular perdido:** desconecte em Ajustes › Aparelhos conectados. Para todos os aparelhos pedirem a senha de novo: Ajustes › **Pedir a senha de novo**. O valor máximo para aprovar fica em `MAXIMO`, em `lib/decidir.js`.

## Responder clientes

Toque numa mensagem da fila de espera, ou no aviso que chegou, e a conversa abre no Ronda. O botão **Conversas**, embaixo da fila, mostra as mais recentes e procura por cliente.

- **Abrir mostra "visto" para o cliente**, igual ao painel. A fila e a lista de conversas não mostram.
- **Mensagem nova aparece em uns 2 segundos** com a conversa aberta. Fora da tela, o Ronda para de ler.
- **Dois riscos apagados:** enviada. **Dois riscos verdes:** o cliente viu, com o horário.
- **Dados**, ao lado das mensagens prontas, abre os números do cliente, o destino do último pedido, os pedidos e os lançamentos, sem sair da conversa. O que estava escrito continua lá.
- **Restrições e abusos** é a segunda aba dos dados, do detalhe do pedido e da tela de decidir. Mostra o que o painel tem sobre o cliente: bloqueio e motivo, pontos de risco e sinais, restrições em vigor e antigas, contas ligadas e anotações da equipe. O número no nome da aba conta bloqueio, pausa, restrições e sinais fortes ou médios; sinal fraco, como IP repetido, só aparece dentro. É só consulta: aplicar ou tirar uma restrição é pelo painel.
- **Histórico do cliente** é a terceira aba, nas mesmas telas. Só busca quando você toca nela: o resumo, os filtros e cada registro com os detalhes, como no painel. Em cada um dá para ver a **análise com a IA do painel**, se já existir. Pedir uma nova tem custo para a central, então são dois toques, com o valor médio e o uso da hora na tela. O Ronda nunca pede sozinho nem repete.
- **Tocar na notificação** abre direto na conversa, ou nos detalhes do pedido. O iPhone nem sempre diz ao app qual aviso foi tocado; nesse caso o Ronda abre o único que sumiu da tela de notificações, na última hora para pedidos e nos últimos 15 minutos para mensagens. Se sumiram vários de uma vez, não abre nenhum.
- **Segundo aviso:** quem espera há mais de 10 minutos toca de novo, uma vez, com outro texto. Vale para mensagens e pedidos, e segue os mesmos ajustes de cada tipo. Se vários passam do tempo juntos, chega um aviso só.
- **O que você escreveu e não enviou** fica por 20 minutos, mesmo que o celular feche o app.
- **Imagens** abrem ali mesmo. Toque para aproximar. Nenhuma fica guardada.
- **Mensagens prontas** só escrevem no campo: quem envia é você. Toque de novo na mesma para trocar o jeito de falar, ou em outra para continuar a frase. Na barra ficam até 6, as que você escolher; os três pontinhos abrem todas, com busca e por assunto. Lá você cria, muda e remove as suas, até 60, vendo como o cliente vai ler. **Guardar o que você escreveu** transforma o texto do campo em mensagem pronta, trocando o nome do cliente por `{nome}`.
- **Valores da casa** nas prontas saem do painel na hora: `{regra_saques}`, `{saque_minimo}`, `{saque_maximo}`, `{deposito_minimo}` e `{deposito_maximo}`. Se o painel não informar, a mensagem não é escrita.

**Na fila**, as mensagens vêm primeiro, com quem é, o começo do que disse, há quanto tempo espera e quantas mandou (acima de 4, aparece `4+`). A conta só zera quando a equipe responde ou resolve, não quando alguém abre.

### Resposta sugerida

Quando o cliente falou por último, o Ronda lê a pergunta, busca no painel o que responde aquilo e prepara uma resposta. Ela fica no botão **Sugestão**, ao lado de **Dados**: um toque mostra o texto, outro no texto escreve no campo. Começou a escrever, ela some. Depois de usar, tocar em **Sugestão** muda o jeito de falar. **Nada é enviado sozinho.**

- **Os números são do painel, lidos na hora:** regras da central, limite próprio do cliente, o que está segurando um pedido, os pedidos das últimas 24 horas e o último pagamento dele. A linha de cima diz de onde veio.
- **Sem o dado, não inventa:** a sugestão vira "vou verificar".
- **Quantos pedidos por dia:** vale o menor entre o painel e o **Limite em 24 horas** que você ajustou na central. Confira esse ajuste: é ele que o cliente vai ler.
- **Não promete pagamento.** O que já saiu aparece como "consta como pago", com a orientação de conferir o extrato.
- **Assuntos sensíveis:** quem pede para pausar a conta recebe o caminho da pausa, e quem fala em se machucar recebe o CVV (188), em destaque e já aberto.
- O reconhecimento é por palavras, dentro do seu servidor (`lib/sugestoes.js`). Nenhuma conversa vai para outro serviço.

O login precisa ter acesso às configurações do painel para as regras aparecerem.

### Enviar

O que o Ronda confere antes de enviar:

1. Relê a conversa no painel e confere se é a mesma pessoa que está na sua tela.
2. Se alguém da equipe respondeu enquanto você escrevia, para e mostra a resposta. O seu texto continua no campo.
3. Registra que vai enviar e envia uma vez só, mesmo com toque duplo ou internet ruim.
4. Procura a mensagem na conversa. Se não achar, avisa que ficou sem confirmação e não tenta de novo sozinho.

**Histórico:** a conversa vem inteira do painel. É só rolar para cima, até o começo. Vale também para as já respondidas.

**Mensagem nova para um cliente antigo:** procure por ele em **Conversas** e escreva, mesmo que a conversa esteja resolvida.

**Resolver** aparece quando a última fala é do cliente. Um toque resolve, e **Reabrir**, no mesmo lugar, desfaz. Se o cliente mandou algo que ainda não está na sua tela, o Ronda para e mostra antes de resolver.

Envio em massa não existe no Ronda: fica bloqueado no código (`lib/painel.js`), junto com qualquer outra ação do painel. Começar conversa com quem nunca escreveu e enviar imagem são só pelo painel.

Quem responde é a conta com login próprio na central, porque o painel mostra o nome dela para a equipe.

### Novo ticket no suporte

O botão de ticket, no alto da conversa, abre um pedido no suporte da plataforma, em seu nome.

1. Escolha o assunto. O texto já vem com usuário, nome, telefone do cadastro e, na troca de número, com o que o suporte pede para conferir. O que o painel não mostrou fica em branco, e em branco não deixa seguir.
2. Marque até 3 imagens que o cliente mandou na conversa.
3. Confira numa segunda tela exatamente o que vai sair, e só então abra.

Antes de abrir, o Ronda relê a conversa, confere a pessoa e avisa se ela já tem ticket aberto. Se uma imagem não for, nada é aberto. Cada confirmação abre um ticket só; se o painel não confirmar, ele avisa e não repete. Responder ou encerrar um ticket continua pelo painel.

## Relatório

Mostra **só o que a própria conta fez**, em cada central e somado: pedidos aprovados e recusados com o valor, clientes respondidos e conversas resolvidas. Hoje, ontem, os dois dias anteriores ou um período de até 3 meses.

A conta vem do registro de auditoria de cada painel, filtrado pelo login da pessoa. Entra o que ela fez pelo Ronda e pelo painel. O que o resto da equipe fez não entra.

- Os números ficam prontos no servidor e se atualizam a cada 15 segundos com o app aberto. O que você faz pelo Ronda entra na hora. Logo depois de o servidor reiniciar, a primeira leitura leva alguns segundos.
- Central que não responde fica com a última leitura, e o relatório avisa.
- Login sem acesso à auditoria: vale só o que foi feito pelo Ronda, e o relatório avisa.

## Amigos

Aparece na borda da lista de centrais quando o servidor tem o dono e pelo menos uma conta. O selo em cada foto mostra a situação da pessoa.

- **O seu cartão:** toque na foto para trocar, no lápis para mudar o nome, e escolha Disponível, Ocupado ou Ausente. O nome de usuário para entrar não muda.
- **O status é só um recado.** Ocupado e Ausente continuam recebendo os avisos. Quem está sem nenhum aparelho com avisos ligados aparece como **Avisos desligados**, seja qual for o status.
- **Centrais em comum:** as que você e a outra pessoa usam, comparadas pelo endereço. Só conta quem entrou nela. A central que só um usa não aparece para os outros.
- **Falta entrar:** a pessoa ainda não criou a senha. O dono pode dar outra ali mesmo.

Uma conta nunca vê da outra mensagens, valores, clientes, avisos ou decisões. Quem entra por **Pessoas** usa o acesso do dono e não participa.

## Equipe que divide o mesmo acesso

1. Em **Ajustes › Criar negócio**, separe as centrais (loja, clínica...).
2. Em **Ajustes › Pessoas › Adicionar pessoa**, crie o login e escolha o que ela pode ver. A senha aparece uma vez: mande para ela.
3. A pessoa abre o mesmo endereço, instala no celular e entra com o usuário dela. Ela só vê e só recebe avisos do que você liberou.

- **Celular perdido:** Ajustes › **Aparelhos conectados** › Desconectar. O acesso e os avisos param na hora.
- **Saiu da equipe:** abra a pessoa e toque em **Remover pessoa**.
- **Todos usavam a mesma senha?** Crie os logins, troque a `SENHA_APP` na hospedagem e avise a equipe. Quem tinha entrado com a senha antiga sai e entra com o próprio usuário.
- Aparelho sem abrir o Ronda por 90 dias sai sozinho.

## Atualizar

Puxe as mudanças deste repositório para o seu (no GitHub, **Sync fork**). O Railway publica sozinho. A atualização derruba o serviço por alguns segundos; o que chegar nesse intervalo é avisado na volta.

## Cópia de segurança e mudança de servidor

Tudo o que o servidor sabe está na pasta de dados: `estado.json`, do dono, e a pasta `contas/`, dos atendentes. Para mudar de hospedagem, copie **a pasta inteira** e use o **mesmo** `SEGREDO`. Com outro segredo, a lista de centrais e as senhas das contas continuam, mas todos precisam entrar de novo nas casas, e o histórico, as aprovações registradas e os aparelhos cadastrados se perdem.

## Problemas comuns

| Sintoma | Causa provável |
|---|---|
| O servidor não sobe e o log fala em `Password` ou `Secret-Key` | Falta `SENHA_APP` ou `SEGREDO`, ou são curtos demais |
| Depois de cada atualização preciso entrar de novo | O volume não está montado em `/dados` |
| O botão **Ligar notificações** não aparece no iPhone | O app foi aberto pelo Safari, não pelo ícone da Tela de Início |
| Notificações não chegam | O endereço não é `https://`, ou `CONTATO` está vazio fora do Railway |
| O número do ícone não atualiza | Toque em **Enviar aviso de teste** nos ajustes. Ele testa o aviso e o número, e diz o motivo se um deles for recusado |
| Entrar numa central diz que o site não é compatível | O painel não segue o formato esperado. Veja [adaptar.md](adaptar.md) |
