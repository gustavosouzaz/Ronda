# Privacidade

Este documento tem duas partes: o que o Ronda guarda e um modelo de política para quem oferece o Ronda a outras pessoas.

> O modelo é um ponto de partida, não é orientação jurídica. Peça para um advogado revisar antes de usar com clientes.

## O que o Ronda guarda

| Dado | Extensão | App com servidor próprio |
|---|---|---|
| Senha das centrais | Nunca vê | Usa só no login, não guarda |
| Sessão das centrais | É a do navegador | Cifrada (AES-256-GCM) |
| Avisos (nome do cliente, trecho da mensagem, valor) | No navegador, por 7 dias | Cifrados, por 7 dias |
| Pendências mandadas por outros sistemas | Não se aplica | Cifradas, até serem resolvidas |
| Fila de espera e últimos resolvidos | Não se aplica | Usuário, valor, horário e o motivo da falha ou da recusa, cifrados. Os resolvidos somem em 7 dias, ou com o botão de apagar o histórico |
| Detalhe do pedido (alertas, números do cliente, últimos lançamentos, pedidos anteriores) | Não se aplica | Lido do painel na hora e não guardado. O destino do pagamento aparece com o nome e o meio da chave escondido, só para quem entrou com o próprio login. CPF, telefone e chave inteiros nem chegam ao celular |
| Cartão dos Amigos | Não se aplica | Nome, status e foto, cifrados, até você mudar ou a conta ser removida. A foto é reduzida no aparelho a 224 x 224, sem local nem data. As outras contas do servidor veem o cartão, se os seus avisos estão ligados e as centrais em comum |
| Conversas abertas no app | Não se aplica | Lidas do painel na hora e não guardadas, nem o texto nem as imagens |
| Respostas enviadas pelo Ronda | Não se aplica | Central, número da conversa, aparelho, horário e resultado, cifrados, por 92 dias. O texto não fica |
| Resposta sugerida | Não se aplica | A pergunta e os dados do cliente são lidos no servidor na hora e não guardados. As regras da casa ficam 5 minutos na memória. Nada vai para outro serviço |
| Começo da mensagem e contagem na fila | Não se aplica | Só na memória, enquanto a conversa espera resposta |
| Aviso tocado | Não se aplica | Qual aviso foi mandado para cada aparelho e qual foi tocado, só na memória, por até 1 hora, para abrir a conversa ou o pedido certo |
| Texto escrito e não enviado | Não se aplica | Só no seu aparelho, por até 20 minutos. Some ao enviar, ao apagar ou ao sair da conta |
| Dados do cliente, abertos na conversa | Não se aplica | Lidos do painel na hora e não guardados. A chave de pagamento aparece com o meio escondido |
| Restrições e abusos do cliente | Não se aplica | Lidos do painel na hora e não guardados. Das contas ligadas vai o usuário e o que têm em comum (aparelho, CPF, IP), nunca o número ou o código. Só para quem entrou com o próprio login |
| Histórico do cliente e análise com a IA do painel | Não se aplica | Lidos do painel na hora e não guardados. A análise roda no painel; o Ronda não manda dado de cliente para nenhum outro serviço de IA. Só para quem entrou com o próprio login |
| Tickets abertos pelo Ronda | Não se aplica | Número do ticket e da conversa, aparelho, horário e resultado, cifrados, por 92 dias. O texto e as imagens passam direto para o suporte da plataforma e não ficam no servidor. O que está sendo escrito fica só no aparelho, por até 20 minutos |
| Mensagens prontas | Não se aplica | O texto que você criou, cifrado, até você remover |
| Pedidos decididos pelo Ronda | Não se aplica | Casa, usuário, valor, motivo da recusa, aparelho, horário e resultado, cifrados, por 92 dias. Não saem com o histórico: são o registro de quem decidiu |
| Face ID ou digital | Não se aplica | O rosto e a digital nunca saem do aparelho. Fica só uma chave pública, cifrada |
| Contas dos atendentes | Não se aplica | Cada uma numa pasta, cifrada com chave própria. Remover a conta apaga a pasta |
| Relatório | Não se aplica | Só o que a própria conta fez, lido do painel e mantido na memória do servidor, sem ir para o disco. No servidor ficam contagens por dia, sem nome, por 92 dias |
| Lista de centrais | No navegador, com cópia opcional na conta do navegador | No servidor |
| Pessoas e senhas do app | Não se aplica | Senha só como resumo (scrypt) |
| Aparelhos conectados | Não se aplica | Tipo do aparelho e último uso, sem endereço IP |

**Link de acesso:** ao criar uma conta, o servidor pergunta ao site do Ronda se existe um link para ele. Vai só um código, que não mostra o endereço. Para desligar, deixe `SITE` vazia.

**Quem recebe:** as notificações passam pela Apple ou pelo Google, cifradas de ponta a ponta. A hospedagem escolhida (Railway, por exemplo) guarda o arquivo de dados. O Ronda não tem estatística de uso nem manda nada para quem o desenvolveu.

**Como apagar:** Ajustes › **Apagar o histórico de avisos**. Remover uma central, uma pessoa ou um aparelho apaga os dados dele. Para apagar tudo, exclua o volume do servidor.

**Tela bloqueada:** o aviso mostra só a casa e o tipo, como "Loja" e "💬 Mensagem nova". Nome, valor e mensagem só aparecem para quem ligar **Mostrar detalhes nos avisos** nos ajustes. Num negócio com dados sensíveis, ligue **Nunca mostrar detalhes**: vale para todos.

## Antes de oferecer para outras empresas

- [ ] Autorização por escrito do dono de cada painel para o Ronda ler as listas.
- [ ] Contrato dizendo que a empresa é a controladora dos dados e você é o operador (LGPD, art. 5º).
- [ ] Um login por pessoa, só com os negócios de que ela cuida. Nada de senha compartilhada.
- [ ] Clínicas e outros serviços de saúde: dados de saúde são sensíveis (LGPD, art. 11). Ligue "Nunca mostrar detalhes" e mande o mínimo, como "Consulta das 15h", sem nome nem motivo.
- [ ] Um contato para pedidos de titulares e um plano para avisar em caso de vazamento.

## Modelo de política de privacidade

**Política de privacidade do Ronda**
Atualizada em [DATA]. Responsável: [NOME OU EMPRESA], [CNPJ OU CPF]. Contato: [E-MAIL].

**Para que serve.** O Ronda avisa a sua equipe quando há algo pendente nos sistemas que a sua empresa conectou.

**Dados que tratamos.** Da equipe: nome, usuário, tipo do aparelho e último uso. Dos clientes da sua empresa: o que aparece no aviso, como nome de usuário, trecho da mensagem e valor. Não pedimos senha de clientes nem dados de pagamento.

**Por que tratamos.** Para prestar o serviço contratado pela sua empresa, que decide quais sistemas conectar e quem tem acesso.

**Por quanto tempo.** Avisos: 7 dias. Pendências: até serem resolvidas. Acessos sem uso: 90 dias. Demais dados: enquanto durar o contrato.

**Com quem compartilhamos.** Com a hospedagem ([NOME]) e com os serviços de notificação da Apple e do Google, que recebem o conteúdo cifrado. Não vendemos dados nem usamos para publicidade.

**Segurança.** Conexão cifrada, dados cifrados no servidor, senha individual e aparelhos que podem ser desconectados a qualquer momento.

**Seus direitos.** Você pode pedir acesso, correção ou exclusão dos seus dados pelo contato acima. Se for cliente de uma empresa que usa o Ronda, fale primeiro com ela.
