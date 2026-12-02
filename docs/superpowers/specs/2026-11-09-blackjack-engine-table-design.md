# Curinga: o 21 na mesa do motor, no celular

- **Data:** 09/11/2026
- **Status:** entregue em 18/11/2026 (spec #113, DESIGN.md #114, plano #115, etapas #116 a #127). O que saiu diferente do mockup está em `DESIGN.md` §12.
- **Spec principal:** `docs/superpowers/specs/2026-09-29-curinga-design.md`. As regras do 21 estão na §7.1, os eventos na §5 e o frontend na §12.
- **Design visual:** `DESIGN.md` §12 ("Mesa de 21 (celular)"), escrito junto com esta spec; o contrato de direção é `.impeccable/surfaces/frontend-src-games-blackjack.md`.
- **Mockup aprovado:** `.superpowers/brainstorm/21-motor/`. O dono o jogou em oito rodadas de composição e ajustes (04 a 09/11/2026) e o aprovou em 09/11/2026 ("gostei", "gostei, ta bom"). A versão publicada está em https://claude.ai/artifact/CdebbqcsGWPgc125iG2zuS.
  - A pasta é ignorada pelo git e só existe no checkout principal; esta spec descreve o que foi aprovado.
  - O mockup é uma cópia do kit do poker (`poker-motor`) com as mudanças do 21.

## 1. Objetivo

O 21 é a última mesa ainda no visual antigo de DOM, e o celular é onde o jogo mais se joga. Esta etapa leva o 21 do celular para a **mesa do motor**:
- WebGL, a lâmpada sobre o feltro, cartas e fichas de verdade;
- o caos como objeto com luz menta;
- a escada de vitórias na língua do poker.

A partida continua a mesma no servidor. Mudam duas regras: a aposta perde o teto de 500 (§3.1) e o Seguro deixa de devolver o dobrar e o dividir (§3.2). Também se corrige um erro: a divisão perdia a carta amaldiçoada (§3.3). Além disso, a visão ganha os campos que a encenação precisa (§4).

**Só o celular.** No desktop o 21 continua na mesa de hoje (`BlackjackTable.tsx`) até depois da F7 (decisão 1).

## 2. Decisões

| # | Pergunta | Decisão |
|---|---|---|
| 1 | Escopo (04/11) | **Só o celular** ("faz só para a parte do celular. faça a parte do pc só depois da F7"). A mesa do desktop fica como está, e as duas mesas funcionam na mesma sala. |
| 2 | Mundo (04/11) | A casa do poker: feltro verde, couro bordô, latão e a lâmpada. A mesa é de blackjack de verdade, com o lado reto do crupiê e o sapato, os círculos de aposta e a regra impressa no feltro. |
| 3 | Crupiê (04/11) | A casa, sem pessoa. Uma placa de latão no lado reto mostra o medalhão da casa (o C) e o total. As cartas saem do sapato sozinhas. A caixa e a placa dizem "Crupiê" (nunca "Banca"); as regras e os eventos dizem "dealer". |
| 4 | Composição (04/11, rodadas 1 a 7) | **"Os círculos impressos"**. A impressão dourada do feltro é o layout: a caixa CRUPIÊ no alto e dois arcos com as regras. A mesa é **plana**, com a câmera **reta de cima (90°)**, para que toda carta se leia igual. A altura aparece como tamanho. |
| 5 | Os outros (04/11, rodadas 4 a 7) | Ficam **quase escondidos nas bordas**, cada um no seu lado, de frente para o meio. As cartas viram 90° para o dono, com metade de cada uma sob o couro da borda e o canto jumbo à mostra. Uma fileira reta (medalhão e plaqueta com nome e situação) fica em cima da coluna de cartas. Na vez de cada um, a placa e o medalhão acendem, e cada carta que ele pega aparece grande num palco no meio antes de ir para a coluna dele (rodada 5). Quem divide joga as duas mãos lado a lado no palco. |
| 6 | Minha mão (04/11) | Grande, embaixo, sempre inteira. O saldo fica à esquerda e o meu círculo à direita. |
| 7 | Ações (04/11) | A **barra de placas de latão** sempre visível (Pedir, Parar, Dobrar, Dividir), mais os sinais do cassino como atalho: toque duplo no feltro = Pedir; deslizar de lado sobre a mão = Parar; arrastar as fichas do círculo = Dobrar, ou Dividir se soltar sobre o meu par. |
| 8 | Aposta (04/11 e 09/11) | Uma fileira de fichas (5, 25, 100, 500); cada toque joga uma ficha no meu círculo. Arrastar a pilha para fora desfaz a aposta. **Repetir** refaz a última aposta, **Limpar** devolve tudo e **Apostar N** confirma. **Sem teto de 500**: 500 + 100 = 600; o limite é o saldo (§3.1). |
| 9 | Caos (04/11) | Cada evento é um objeto com luz menta e não muda a regra do evento. A cartela no alto diz o que está ativo. Quando a regra muda, a linha impressa no feltro **queima e reimprime em menta**. |
| 10 | Vitórias (04/11) | Uma escada nova na língua do poker: a vitória comum já é rica, o blackjack é a maior camada comum e as sequências de vitórias somam por cima (§5.8). |
| 11 | Ideias marcadas pelo dono (04/11) | A espiada do crupiê sob um Ás ou um 10 (ou sob qualquer carta que forme o natural do alvo da rodada, §4), **sem batimento**, e a carta fechada que vira devagar na vez do crupiê. O dobro dado de lado. O par dividido que se separa. Fichas com física. O resultado gravado na placa dos outros. O sapato que solta fumaça enquanto vale a carta amaldiçoada. O mostrador de latão do Limite móvel. As cartas tortas do dealer bêbado, com um copo de uísque. A carta do Seguro que volta ao sapato. |
| 12 | Fora (04/11) | O dono deixou de fora: a cena de corte e de embaralhar, a bandeja de descarte que enche, a bandeja de fichas da banca, um contador de cartas, a vibração e um botão "2×". |
| 13 | A luz da vez (09/11) | **Sem luz no feltro para marcar a vez** ("essa luz que indica a vez tá muito feia"). A vez aparece na placa e no medalhão acesos e na pílula de vez. |
| 14 | Minhas cartas de caos (09/11) | Ficam num **leque na minha faixa**. Enquanto as apostas estão abertas, as minhas cartas de caos se abrem em leque (verso menta) onde as minhas cartas vão cair. Um toque leva uma delas ao palco, de face, com o painel (nome, efeito, Guardar e Jogar). Durante a rodada, ficam num montinho ao lado do saldo (§5.10). |
| 15 | Dois efeitos ao mesmo tempo (09/11) | **Fica como está na regra**: até 2 ativos, e o resto espera na fila. A cartela junta os dois ("Bêbado 18 + Alvo 19") com uma linha do que muda. A pílula "Na próxima" diz quem jogou e quantos esperam. |

## 3. Regras que mudam (`rules_version` 7)

### 3.1 A aposta sem teto
- A aposta vai da **mínima (10) até o meu saldo**. Sai o máximo de 500 da §7.1.2 da spec principal.
- `BlackjackConfig.max_bet` sai do motor, e a visão deixa de mandar `max_bet`. `you.bet_limits.max` passa a ser o meu saldo.
- Os bots continuam apostando 5% do saldo (`BET_FRACTION` em `bots/blackjack.py`; "uma fração fixa do stack" na §7.1.5 da spec principal). Com o teto fora, nada mais limita a aposta deles.

### 3.2 Dobrar e dividir só antes de pedir
- Hoje, quando o **Seguro de estouro** tira a última carta de uma mão de 3, ela volta a ter 2 cartas, e o motor oferece de novo Dobrar e Dividir. Isso é um erro: dobrar e dividir valem **só com as 2 primeiras cartas, antes de pedir**.
- A mão ganha uma marca `drew`: ela já pediu uma carta. Com a marca, `legal_actions` não oferece `double` nem `split`, e o motor recusa essas ações com `ILLEGAL_ACTION`. O Seguro não apaga a marca.
- O teste vem antes da correção, como pede a regra de todo bug.

### 3.3 A carta amaldiçoada sobrevive à divisão
- Hoje `_split` monta as duas mãos do zero e perde `cursed_at`. Um 8 marcado que se divide deixa de cobrar a aposta extra, contra a §7.1.3 da spec principal ("quem a recebe paga 1 aposta extra no acerto daquela mão").
- A marca passa a seguir a carta para a mão em que ela fica, com o teste antes da correção.

### 3.4 O que não muda
- **Dividir** continua só com **duas cartas iguais** (8-8 e K-K sim, K-Q não), como o motor faz hoje. O mockup dividia por valor; a mesa segue `you.legal`.
- **Eventos:** os quatro eventos do 21, o relógio de caos, o limite de 2 ativos com fila, o Draft e a mão de até 3 cartas ficam como estão.
- **Fluxo e tempos:** os tempos (20 s para apostar, 30 s por decisão), o pagamento de 3:2 e o crupiê que para no 17 também não mudam.
- **Versão:** `RULES_VERSION` passa de 6 para 7. Partidas antigas recusam o replay e o `verify`, como em toda troca de versão.

## 4. A visão: o que a mesa precisa a mais

A mesa não decide regra nenhuma; tudo o que ela encena vem da visão. Faltam quatro coisas:

- **`hands[].cursed_at`:** a posição da carta amaldiçoada na mão (nas cadeiras e em `last_round`). Hoje só existe `cursed: bool`, e a mesa de hoje queima sempre a última carta. A posição é pública a partir do momento em que a carta é dada.
- **`last_round.seats[].hands[].doubled`:** a mão que dobrou. Sem isso, a mesa teria de deduzir o dobro comparando as apostas.
- **`last_round.seats[].hands[].toll`:** a aposta extra que a carta amaldiçoada cobrou da mão (0, ou a aposta da mão). Hoje ela vem somada no `delta`, e o `delta` da cadeira ainda é limitado ao saldo. É o N de "Carta marcada: −N para a casa".
- **`dealer.peeked`:** a carta aberta do crupiê pode formar um natural com o alvo da rodada, e o motor espiou. O campo vem em `dealer` e em `last_round.dealer`.
  - Com alvo 21, isso é um Ás ou um 10. Com alvo 19, um 8, um 9, um 10 ou um Ás. Com alvo 25, nunca.
  - A mesa encena a espiada só quando o campo diz, sem calcular nada.
  - Com natural, a rodada se acerta na hora. Nesse caso, `last_round.dealer.natural` é verdadeiro e a mesa encena a espiada, a carta fechada que vira e o acerto.
  - O campo não diz se a carta fechada forma o natural: ele depende só da carta aberta e do alvo, que são públicos.

Também vem desta etapa um **conjunto de visões reais do motor** (fixtures geradas por script, como no poker), uma para cada caminho que a mesa encena (§7). Os testes de cena rodam sobre elas.

## 5. Frontend: a mesa do motor no celular

### 5.1 Qual mesa, quando
- Um aparelho que responde à consulta de celular do poker, `(max-width: 699px), (max-aspect-ratio: 3/4)`, joga na mesa do motor. Os outros continuam na mesa de hoje.
- As duas mesas leem a mesma visão e mandam as mesmas intenções. Virar o aparelho no meio da partida troca de mesa sem perder nada: a mesa nova entra já no estado da visão, sem encenar o passado. Fichas no círculo ainda não confirmadas voltam ao saldo, e a aposta recomeça na mesa nova.
- **Sem WebGL 2, o 21 do celular cai na mesa de hoje.** Ao contrário do poker, que não tem mesa plana, o 21 ainda tem a mesa de DOM.
  - É o caso da CI, que roda com `--disable-3d-apis`. Assim, o projeto `phone` dos E2E (360 × 740) continua jogando o 21 na mesa de hoje.
  - Um contexto WebGL perdido no meio da partida volta, como no poker, e não troca de mesa.

### 5.2 O motor
- **O kit do poker é um só.** O renderizador, a arte, as malhas, as partículas, os carimbos de latão, a folha de ouro e o som do poker passam a servir às duas mesas.
- As mudanças do 21 entram como opções, e com elas desligadas **o poker fica idêntico**:
  - a câmera reta de cima, que reduz o brilho da lâmpada nas faces planas (cartas, latão, vidro) para nada estourar em branco;
  - a impressão do feltro, que queima a linha velha e reimprime a nova;
  - a borda queimada da carta amaldiçoada;
  - a face de cassino com índice jumbo;
  - o tom de ouro na carta vencedora;
  - o escurecer mais forte das cartas que perdem;
  - a fumaça com luz menta;
  - a ficha de latão do Seguro;
  - as faces das quatro cartas de caos do 21.
- **Câmera ortográfica a 90°.** A mesa é um retângulo arredondado que ocupa a tela, com o couro nas bordas.
- O layout é medido em pixels de um celular de 390 de largura e foi feito primeiro para **390 × 633**, o navegador dentro de app do dono. Uma tela mais alta só ganha folga, entre 633 e 844.
- **Tamanhos de referência:** 390 × 633, 390 × 844 e 412 × 915. O E2E também passa em 360 × 740, sem rolagem lateral.
- **Sem GPU, mas com WebGL 2 em software,** vale o mesmo modo leve do poker. Como no poker, não há teste nesse modo (decisão do dono de 27/10).

### 5.3 A mesa e os objetos
- **O feltro impresso:**
  - no alto, a caixa CRUPIÊ;
  - embaixo dela, a placa de latão do crupiê, com o medalhão (o C) e o total;
  - em seguida, dois arcos com as regras da rodada: o primeiro com o natural ("BLACKJACK PAGA 3 PARA 2"), o segundo com o crupiê ("O DEALER PARA EM 17").
- **A impressão vem da visão.** O primeiro arco sai de `target`, o segundo de `dealer_threshold`, e as duas frases do Dealer bêbado saem do evento ativo.
  - O que um evento mudou sai em menta, e o resto em ouro.
  - Com alvo 25, o primeiro arco diz "ALVO 25 · SEM BLACKJACK"; com alvo 19, diz "19 EM DUAS PAGA 3 PARA 2".
  - Com o Dealer bêbado, o segundo arco diz "O DEALER PEDE ATÉ 18" ou "O DEALER PARA NO 15".
- **Objetos do crupiê:**
  - o sapato ao lado da caixa;
  - o copo de uísque, só com o Dealer bêbado;
  - a banca, o ponto de onde saem e para onde vão as fichas.
  - O medalhão do crupiê é o mostrador do Limite móvel.
- **As cadeiras dos outros** ficam nas bordas, viradas para o meio (decisão 5): até 3 à esquerda e 2 à direita.
  - **Ordem:** seguem a ordem do jogo em volta do U. Depois de mim vem a coluna da esquerda, de baixo para cima; depois a da direita, de cima para baixo, até a cadeira antes de mim.
  - **Menos de 6 cadeiras:** com 4 outros, ficam 2 + 2; com 3, 2 + 1; com 2, 1 + 1; com 1, só à esquerda. A altura de cada lugar é a da mesa cheia, a partir do alto.
  - **Tela baixa:** quando não cabem 3 à esquerda, o primeiro da esquerda senta ao lado da caixa do crupiê, e a caixa anda para a direita. Com 6 cadeiras isso acontece em todos os tamanhos de referência; 3 só cabem embaixo dos arcos a partir de 390 × 921 (com o espaço do 3º arco).
  - Com 2 ou menos à esquerda, todos sentam embaixo dos arcos (cabem em 390 × 633), e a caixa fica no lugar.
  - **A placa** grava a ação ("Pede · 21"), o resultado ("+50 · 1.050") e as cartas de caos que o jogador tem, como versos pequenos.
- **Eu:** as minhas cartas grandes ficam embaixo, sempre inteiras; o meu círculo fica à direita delas; o saldo e a fileira de fichas ficam no trilho, à esquerda da barra.
  - Com a mão dividida, uma pilha é a segunda mão, e com o dobro, uma segunda pilha fica ao lado da aposta.
- **Fichas** são as de argila do kit, com física: pulam e batem no círculo.

### 5.4 Encaixe
- Nada encosta em nada **na tela**, em nenhum dos tamanhos de referência e com a mesa cheia:
  - 6 cadeiras com mãos de 5 cartas e uma mão dividida;
  - as placas com nomes longos;
  - um saldo de 7 dígitos;
  - dois eventos ativos e um na fila;
  - o leque com 3 cartas e a carta do Draft na caixa.
- Um teste de encaixe passa essa mesa cheia nos tamanhos de referência e falha em qualquer toque, como o do poker.

### 5.5 Apostar
- Com as apostas abertas, a barra mostra:
  - **Repetir**, quando o círculo está vazio (fica apagado sem uma aposta anterior);
  - **Limpar**, em bordô, quando há fichas no círculo;
  - **Apostar N**, que só acende a partir da mínima.
- Um toque numa ficha da fileira joga uma ficha no círculo. Uma ficha que passaria do saldo não sai.
- Arrastar a pilha do círculo para fora desfaz a aposta: as fichas voltam ao saldo.
- **Repetir:** refaz a minha última aposta (a de `last_round`), limitada ao saldo.
- **Tempo:** a pílula conta os 20 s das apostas.
  - Se o tempo acabar com fichas no círculo, a mesa manda essa aposta 1,5 s antes do fim, desde que ela valha a mínima. Senão vale o timeout do servidor, que aposta a mínima como hoje.
  - O prazo vem do servidor em segundos que faltam, e o celular o conta no próprio relógio a partir da chegada, então a diferença de relógio não atrapalha.
  - Com a sala pausada, nada é mandado.
- **Aposta confirmada:** a pilha assenta no círculo com um baque, e as cartas de caos fecham o leque.

### 5.6 Jogar
- **A barra:** Pedir, Parar, Dobrar e Dividir. Com um uso de Seguro e uma mão de 3 cartas ou mais, aparece também **Seguro**. Com uma mão estourada à espera da decisão (`bust_pending`), a barra é **Usar seguro** e **Deixar**, com os 30 s de uma decisão do servidor. No fim do tempo, o servidor deixa o estouro valer; a mesa nunca manda `accept_bust` sozinha.
- **O que vale vem de `you.legal`.** Dividir e Seguro só aparecem quando estão em `legal`. Dobrar só aparece com 2 cartas na mão, e apaga quando não está em `legal`.
- **Gestos (decisão 7):**
  - dois toques rápidos no feltro = Pedir;
  - deslizar de lado sobre a minha mão = Parar;
  - arrastar a pilha do círculo = Dobrar, ou Dividir se soltar sobre o meu par.
  - O rótulo do arraste diz o que vai acontecer ("Dobrar", "Dividir", "Tirar a aposta"). Os gestos só valem na minha vez, e só para o que está em `legal`.
- **A pílula de vez** fica sobre as minhas cartas: "Sua vez" com os segundos do servidor.
- **O meu total:** a linha do saldo mostra a aposta e o total ("Você tem 18/8" numa mão macia). Com a mão dividida, mostra "Mão 1 · Mão 2".

### 5.7 A rodada em cena
- **Distribuição:** as cartas saem do sapato sozinhas, uma por vez, na ordem do jogo. A carta fechada do crupiê chega de costas.
- **A espiada (`dealer.peeked`):** a pílula diz "Crupiê espia", e o crupiê levanta a ponta da carta fechada e volta, sem batimento. Com natural, a carta vira depressa, a placa do crupiê diz "Blackjack" com um baque, e a rodada se acerta.
- **A vez de um outro:**
  - a placa e o medalhão dele acendem;
  - cada carta que ele pega aparece grande no palco do meio, fica um instante (0,62 s; 0,8 s num estouro) e vai para a coluna dele;
  - a placa diz a ação ("Pede · 21", "Dobra · 19", "Estourou · 24").
  - Quem para não leva nada ao palco.
  - Um jogador que divide joga as duas mãos lado a lado no palco, e a placa diz "Mãos 20 e 18". Depois elas voltam à coluna.
- **A minha vez:**
  - **Pedir:** a carta chega do sapato e bate.
  - **Dobrar:** a carta vem **de lado**, e a segunda pilha se junta à aposta.
  - **Dividir:** o par se separa, com uma segunda pilha e uma placa por mão; joga-se uma mão de cada vez.
  - **Estourar:** "Estourou" cai em latão bordô, as cartas apagam e as fichas vão para a banca.
- **O Seguro:** a última carta voa de volta ao sapato, e a ficha de latão do Seguro some.
- **A rodada que acaba na distribuição:** quando todas as mãos param já na distribuição (naturais, ou dois 10 com alvo 19), o motor joga o crupiê e acerta tudo na mesma ação. A mesa encena a distribuição, a espiada se houver, o crupiê e o acerto a partir de `last_round`.
- **O crupiê:** a carta fechada vira devagar. As cartas seguintes chegam uma a uma, e o total da placa conta junto. Quando o crupiê estoura, "Estourou" cai sobre as cartas dele.
- **Acerto:**
  - para os outros, em ordem: o resultado gravado na placa, as fichas da banca para quem ganhou, e as cartas apagadas de quem perdeu;
  - para mim, a escada (§5.8);
  - a carta amaldiçoada cobra a aposta extra: uma ficha flutua até a banca, e a cartela diz "Carta marcada: −N para a casa".
- **Fim da rodada:** as cartas deslizam de volta para o crupiê e somem.

### 5.8 A escada da minha vitória
A vitória comum já é rica; as mais raras somam camadas maiores e diferentes. Todas pagam no meu círculo (as fichas saem da banca) e depois correm para o saldo, que conta subindo com o tique das moedas.

| Resultado | Encenação |
|---|---|
| perdi | as cartas apagam, um baque, as fichas vão para a banca |
| empate | "Empate" em latão pequeno, as fichas voltam |
| vitória comum | cada carta pega a luz, uma por vez, com um tique; "+N" em latão; as fichas batem no círculo |
| o crupiê estourou | a vitória comum, mais fagulhas nas cartas dele e o "+N" com onda |
| dobrei e ganhei | a carta de lado sobe e acende, anéis sobem dela em três notas, "Dobrou!" em latão, folha de ouro e uma chuva maior de fichas |
| 21 com 3 ou mais cartas | anéis sobem de cada carta, numa nota que sobe; o número do alvo em latão; acorde e folha de ouro |
| blackjack | a maior camada comum: a sala escurece, as duas cartas sobem e acendem, um arco de ouro as liga, "Blackjack" em latão com uma parada de impacto e um tremor, fanfarra, folha de ouro e a maior chuva de fichas |
| as duas mãos | depois de ganhar as duas mãos de uma divisão, "As duas!" em latão e folha de ouro |
| 3 seguidas ou mais | "N seguidas" em latão, um arpejo que sobe, mais folha de ouro e a câmera que se aproxima um pouco |
| 5 seguidas ou mais | a sala escurece, um holofote nas minhas cartas, gongo e chuva de folha de ouro |

- **Sequência:** conta rodadas seguidas com saldo positivo. Um empate não zera e não soma.
- O "+N" ou o "−N" aparece por um instante ao lado do saldo.
- **A luz é calma:** sem clarão de tela, e o bloom é só um filete.

### 5.9 O caos como objeto
- **Anúncio:** um evento sorteado ou jogado entra na pílula "Na próxima" sob a cartela, que diz o nome, quem jogou ("· sua", "· Maníaco"; nada quando é sorteado) e quantos esperam na fila ("· +1").
- **Ativação:** na fronteira, a cartela acende com o nome e uma linha curta do que muda, e o objeto do evento entra com luz menta. Quando a regra impressa muda, a linha velha **queima** e a nova **reimprime em menta**.
  - **Limite móvel:** o medalhão do crupiê gira com estalos, um número por vez, de 21 até 19 ou 25. O feltro reimprime os dois arcos.
  - **Dealer bêbado:** um copo de uísque com gelo aparece ao lado do sapato. As cartas do crupiê caem tortas, e o segundo arco reimprime.
  - **Carta amaldiçoada:** o sapato solta fumaça fina enquanto o evento vale. Quando a carta marcada sai para uma cadeira, a face dela queima com borda menta, na mão de quem a recebeu. Se o crupiê recebe a carta marcada, nada aparece: o motor guarda isso, porque pode ser a carta fechada (§7.1.3 da spec principal).
  - **Seguro de estouro** (instantâneo): a ficha de latão "SEGURO" voa do sapato para cada cadeira que ganhou um uso (a minha fica ao lado das minhas cartas).
- **Dois ativos:** a cartela junta os nomes curtos ("Bêbado 18 + Alvo 19") e uma linha só ("O dealer pede até 18 · alvo 19").
- **Fim:** quando um evento expira, o objeto sai, e a linha volta a ser impressa em ouro, também queimando.
- Sem nada ativo, a cartela diz "Sem evento · A mesa joga as regras da casa". Com eventos desligados, diz "Caos desligado · 21 clássico".

### 5.10 Minhas cartas de caos
- **Enquanto as apostas estão abertas:**
  - as minhas cartas de caos (até 3) se abrem em leque, com o verso menta, onde as minhas cartas vão cair;
  - um toque leva uma carta ao palco, de face e grande, com o painel menta: nome, o que faz, **Guardar** e **Jogar**;
  - uma carta fora de `you.playable_cards` mostra o painel sem **Jogar**, com o motivo:
    - na última rodada, "Na última rodada uma carta não chega a valer";
    - com eventos desligados, "Caos desligado: as cartas ficam na mão";
    - nos outros casos, "Não pode ser jogada agora".
- **Jogar** (`play_card {index}`): a carta voa para a cartela e entra em "Na próxima: X · sua".
- **Durante a rodada:** as cartas ficam num montinho ao lado do saldo.
- **Os outros:** quando um bot ou um amigo joga uma carta, ela aparece no palco com a placa do jogador ("Joga Limite móvel") e voa para a cartela.
- **Draft:** quando a carta do Draft é revelada (`draft.stake`), ela fica de face, com luz menta, no canto esquerdo da caixa do crupiê. No fim da partida, voa para quem venceu (`draft_awards`).
- **A 4ª carta** (fase `discarding`, no fim da partida): o leque se abre de face, com a nova carta acesa. Um toque numa das antigas abre **Descartar** (`discard_card {index}`), e a descartada queima e some. A nova não pode ser descartada.

### 5.11 Fim da partida
- **Venci:** fanfarra, chuva de folha de ouro sobre a mesa, e a carta do Draft vem para mim, se houver.
- **Perdi:** o som que esfria, e a sala escurece até 0,35 em 1,2 s, sem festa.
- Depois, o pódio da sala, como hoje. A mesa espera a cerimônia acabar antes do pódio, como o poker (`setBusy`).

### 5.12 HUD
- **Topo:** a cartela de caos, a pílula "Na próxima" e as mensagens curtas, que tomam a segunda linha da cartela e nunca cobrem as cadeiras.
- **Canto:** "Rodada N de M" e a pausa da sala.
- **Pé:** a barra de latão (§5.5 e §5.6), o saldo e a linha da aposta e do total.
- **Região viva:** diz cada resultado e cada evento. **Alvos de teclado:** botões transparentes sobre o que se toca no canvas (fileira de fichas, círculo, minhas cartas, cartas de caos), como os do poker. Todos os alvos de toque têm 44 px ou mais.
- Toda palavra vem do i18n (`blackjack.table.*`, pt-BR e en).

### 5.13 Som
Os sons são os do kit do poker:
- as amostras gravadas de cartas e fichas (Kenney, CC0);
- os sons sintetizados que o mockup toca, todos já no kit. A lista está no DESIGN.md §12.

### 5.14 Movimento reduzido
Com `prefers-reduced-motion` ou a opção da app:
- sem tremor, zoom, chuva de fichas e folha de ouro;
- números e nomes aparecem direto;
- a queima da impressão vira uma troca;
- toda encenação termina com a mesa igual à visão.

## 6. Plataforma
- Nada muda no protocolo além da §3 e da §4. Os tipos da visão são escritos à mão em `frontend/src/net/protocol.ts` e mudam junto; `npm run gen:api` cobre só as configurações de sala.
- A sala escolhe a mesa pela consulta de celular (§5.1). A pausa, o pódio e a reconexão ficam como estão.
- A sala passa para a mesa o que a visão não traz, como faz com o poker: o modo de eventos (para "Caos desligado"), a pausa e o véu da pausa.
- Quando a mesa do motor jogou a partida, o pódio da sala (`VictoryScreen`) roda no modo do kit, sem a chuva de confete e a aura, como no poker.
- `test_every_room_setting.py` continua passando com o 21 nos quatro modos de eventos, agora com apostas acima de 500.

## 7. Testes
- **Motor (TDD):**
  - a aposta vai de 10 ao saldo (600 vale com 1000; 1001 não), e acima do saldo é `ILLEGAL_ACTION`;
  - depois do Seguro, uma mão de 2 cartas não pode dobrar nem dividir (teste primeiro, falhando sem a correção);
  - `cursed_at` aponta a carta marcada, nas cadeiras e em `last_round`;
  - `doubled` e `toll` em `last_round`;
  - a carta amaldiçoada que se divide continua marcada na mão em que fica e cobra no acerto (teste primeiro, falhando sem a correção);
  - `dealer.peeked` para cada alvo (21, 19, 25) e cada carta aberta;
  - `rules_version` 7 com a recusa das partidas antigas.
- **Propriedades:** o determinismo por seed e as fichas conservadas continuam valendo com apostas grandes.
- **Adversariais:** `cursed_at` só aparece depois que a carta é dada, e nenhuma visão mostra a posição da carta marcada no sapato. `dealer.peeked` não diz se há natural antes do acerto.
- **Fixtures:** uma visão real para cada caminho encenado:
  - pedir, parar, dobrar, dividir, estourar;
  - o Seguro;
  - a espiada sem natural e o natural do crupiê;
  - o crupiê que estoura;
  - cada degrau da escada;
  - cada evento, dois ativos com um na fila, e uma carta jogada por mim e por um bot;
  - o Draft, a 4ª carta, e a vitória e a derrota da partida.
- **Cena:**
  - o teste de encaixe (§5.4);
  - a mesa que fica igual à visão depois de cada encenação;
  - o acúmulo de visões, que pula direto para a mais nova;
  - a minha vez, que chega em até 1,5 s mesmo atrás de uma encenação longa (menos a distribuição e a espiada, que tocam inteiras);
  - a impressão do feltro para cada combinação de alvo e linha do crupiê.
- **E2E**, com a GPU da máquina (`PW_GPU=1`), no celular:
  - uma partida de 21 com caos ligado (modo Draft) até o pódio, apostando acima de 500, usando Limpar e usando um gesto;
  - a mão de caos (o leque, jogar uma carta, descartar a 4ª) num WebSocket roteado com as visões das fixtures. Numa primeira partida ninguém tem carta na mão: elas só vêm de um Draft ganho antes na série da sala;
  - a troca de mesa ao virar o aparelho;
  - a mesa que volta a desenhar depois de perder o contexto WebGL;
  - 360 × 740 sem rolagem lateral.
  - Sem `PW_GPU`, os E2E do 21 de hoje continuam passando nos dois projetos, porque o celular sem WebGL cai na mesa de hoje (§5.1).

## 8. Entregas (um PR por etapa, nesta ordem)
O plano detalhado fica em `docs/superpowers/plans/`.
1. **Motor:** a aposta sem teto, a marca `drew`, a carta amaldiçoada na divisão, `cursed_at`, `doubled`, `toll`, `dealer.peeked`, `rules_version` 7 e as fixtures do 21.
2. **O kit compartilhado:** o motor de render, os efeitos e o som do poker passam a servir às duas mesas, com as opções do 21 (§5.2). O poker fica idêntico (os testes do poker e as capturas comparadas).
3. **O mundo do 21:** layout, impressão do feltro, objetos, cadeiras, encaixe e a mesa que fica igual a uma visão.
4. **A rodada em cena:** distribuição, espiada, vezes, dobro, divisão, Seguro, crupiê, acerto, o caos como objeto, som e o controlador.
5. **A escada e o fim da partida.**
6. **A mesa na sala, no celular:** HUD, barra, aposta com fichas, cartas de caos, Draft e descarte, a troca de mesa; o desktop fica como está.
7. **Gestos.**
8. **E2E**, as rodadas reais com o dono e a documentação.

## 9. Critérios de aceite
Todos atendidos em 18/11/2026; o dono jogou a mesa no celular e a aprovou ("gostei"). A prova de cada um vem em seguida.
1. No celular, uma sala com amigos e bots joga o 21 inteiro na mesa do motor, nos quatro modos de eventos, até o pódio.
   - **Atendido:** `frontend/e2e/blackjack-table.spec.ts`, com `PW_GPU=1` no projeto `phone`.
   - Draft, Aleatórias e Desligadas jogam com dois bots até o pódio. O Draft segue na revanche, e quem venceu tem a carta do Draft no leque.
   - Escolhidas a dedo, com os quatro eventos marcados, joga com dois celulares e um bot.
2. Aposta acima de 500 e Limpar funcionam. O Seguro não devolve o dobrar nem o dividir.
   - **Atendido:** cada partida do E2E aposta 600 depois de um Limpar.
   - No motor, `test_insurance_does_not_give_back_double_or_split` e a versão voluntária do mesmo teste.
3. Cada evento aparece como objeto com luz menta, com a impressão do feltro trocada. Dois ativos se leem na cartela.
   - **Atendido:** os testes da cena com as fixtures de cada evento e de dois ativos com um na fila.
   - As capturas da revisão final, lado a lado com o mockup: o dial, o copo, o sapato que fuma, as fichas SEGURO e a carta do Draft.
4. A escada, a espiada, o dobro de lado, a divisão e a carta amaldiçoada encenam a partir das visões do servidor, sem regra no cliente.
   - **Atendido:** `sync.test.ts` e `ladder.test.ts` rodam sobre as visões reais das fixtures, e a mesa termina igual à visão.
5. O teste de encaixe passa em 390 × 633, 390 × 844 e 412 × 915.
   - **Atendido:** `fit.test.ts`.
   - O E2E confere ainda 360 × 740 sem rolagem lateral, a cada aposta e a cada vez.
6. No desktop, o 21 continua igual e passa nos testes de hoje.
   - **Atendido:** os E2E do 21 de hoje passam no projeto `desktop`, com e sem GPU.
   - Sem `PW_GPU`, também passam no `phone`, que cai na mesa de hoje.

## 10. Fora de escopo
- **A mesa do motor do 21 no desktop:** depois da F7 (decisão 1).
- **O que o dono deixou de fora:** tudo da decisão 12.
- **Desempenho:** os 60 fps e o resto do desempenho ficam para a F6, como no poker.
- **Novos eventos do 21.**

## 11. Mudanças na spec principal
- **§7.1.1:** "Dobrar em quaisquer 2 cartas" passa a ser "Dobrar nas 2 primeiras cartas, antes de pedir (o Seguro não devolve isso)". Dividir também só antes de pedir.
- **§7.1.2:** "Aposta mínima 10, máxima 500" passa a ser "Aposta mínima 10, sem máximo (limitada pelo stack)".
- **§12:** no celular, o 21 joga na mesa do motor (esta spec). No desktop, a mesa de hoje fica até depois da F7.
