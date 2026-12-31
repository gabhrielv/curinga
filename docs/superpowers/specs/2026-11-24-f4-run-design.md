# F4 — A run solo

**Status:** aprovada pelo Gabhriel em 24/12/2026; em 25/12/2026, jogando o mockup, ele pediu as decisões 17 e 18. Substitui o rascunho de 24/11/2026 (Vida, relíquias e mão de 3 cartas), que fica no histórico do git.
**Base:** spec principal §8 (visão da run) e §13 (progressão da F5); o grill de 24/11/2026; a conversa de 24/12/2026 (§2).
**Depende de:** a onda 1 de cartas de caos, pronta: dez cartas por jogo, cada uma com a versão melhorada (+).

## 1. Intenção

A run é o modo solo do Curinga: um mapa de 3 atos com lutas de 21, poker e xadrez, eventos, loja, descanso e um boss no fim de cada ato. Você joga **devendo**: a dívida com quem banca a run é a sua vida.

**Por quê (o dono):** a run existe para dar **progressão e estratégia ao longo do mapa**, com um número enorme de runs diferentes. O que se ganha para a run toda e o que se ganha dentro de uma partida são **coisas diferentes, que não se substituem**:

| | Dura a run toda: **acordos** | Dura só a luta: **cartas de caos** |
|---|---|---|
| Mexe em | dívida, preço e qualidade das cartas, Fichas, mapa | a mesa: mãos, peças, dealer |
| Vale para | os três jogos | o jogo daquela luta |
| Vem de | elites, bosses, loja, eventos | chegam sozinhas durante a luta; pedir à casa traz mais |

**Regra que separa as duas:** um acordo nunca muda a regra de um jogo, e uma carta nunca sai da luta.

### Objetivos
- Uma run completa (3 atos, 3 bosses) no celular e no desktop, que se retoma outro dia, mesmo depois de fechar o navegador.
- Uma decisão constante na luta: quanto caos vale a pena dever.
- Runs muito diferentes entre si, pelos acordos e pelo tipo de run.
- Rota que importa: o mapa mostra tudo o que é preciso para planejar.
- Ascensão A1–A10 e Infinito. A run inteira verificável pela seed.

### Não objetivos (F4)
- Cenários de xadrez ("mate em 5"), missões, conquistas e cosméticos (F5; a F4 só grava os fatos, §12).
- A mesa do motor do 21 no desktop (depois da F7): lá a luta de 21 usa a mesa DOM.
- Run com amigos, ranking, seed do dia. Encurtar a run (o dono sabe que ela dura horas).

### Antiobjetivos (o que faria a F4 falhar mesmo funcionando)
- **Cópia do Balatro.** Sem pontos × multiplicador, sem espaços em ordem, sem carta que copia a vizinha.
- **Escolha óbvia:** nunca pedir carta, ou pedir sempre, ser a melhor estratégia; um acordo sempre melhor que os outros.
- **Preço que estraga o acordo:** a parte ruim de um acordo incomoda, não manda no jogo.
- **Perder o progresso**, ou uma luta decidida por um bot porque a pessoa fechou o app.

## 2. Decisões do dono

**De 24/11/2026, que continuam:** a run é progressão e estratégia ao longo do mapa; lutas não precisam ser curtas; celular primeiro; o boss é sorteado entre 3 por ato e mostrado desde o início do ato; o mapa, os eventos e a Ascensão como propostos ("tá bom assim").

**De 24/12/2026:**

| # | Decisão |
|---|---|
| 1 | Duas camadas de ganhos, de naturezas diferentes (§1). Saem as relíquias de um jogo só e o deck permanente de cartas. |
| 2 | Variedade enorme de melhorias permanentes, sem ser cópia do Balatro. |
| 3 | O coração da run é a **dívida com a casa**. |
| 4 | **A dívida é a vida.** Não há barra de Vida. |
| 5 | Dá para morrer durante a run. **Perder para um boss acaba a run.** |
| 6 | Números de cassino: dezenas de milhares. |
| 7 | O progresso de cada jogador fica guardado, mesmo fechando o navegador. |
| 8 | No começo se escolhe o **tipo de run**, que muda o número de espaços para acordos (até sem limite) e tem os seus contras. |
| 9 | A dificuldade cresce durante a run. |
| 10 | Um acordo pode passar do limite de espaços, **por decisão e também, raramente, por sorte** ao ser recebido; por sorte pode vir em outros estilos também. |
| 11 | Um acordo se **negocia**: a vantagem e depois o preço. |
| 12 | Alguns acordos não têm preço por natureza, e nenhum preço pesa muito. |
| 13 | **Toda loja** vende um item que tira o preço de um acordo. |
| 14 | Ao vencer o boss, dá para **trocar as recompensas por tirar o preço de todos os acordos**. |
| 15 | As cartas de caos dos adversários crescem a cada ato. |
| 16 | No 21, o inimigo é **outro jogador**: os dois contra o dealer. |
| 17 | As cartas de caos **chegam sozinhas** durante a luta, de graça e sorteadas. Pedir à casa continua, como carta a mais. |
| 18 | Na loja dá para **pagar menos negociando**: por inteiro, o acordo não pede nada em troca; por menos, pede. |

**Palavras na tela:** "Você ganha" e "Em troca"; **pedido** é a carta que se pede à casa, e carta, qualquer uma. A palavra "cláusula" não aparece no jogo.

## 3. A dívida

### 3.1 O número da run
- A dívida começa em **0** e tem um **limite** (50.000 na run padrão, §4). Ela passa de luta em luta.
- **Só uma derrota mata:** se uma derrota faz a dívida **passar** do limite, a run acaba. Dever exatamente o limite ainda é estar vivo.
- Pedir carta, eventos e preços de acordos nunca passam do limite: o pedido fica apagado, e uma soma automática para nele.
- **Fichas** são o mesmo dinheiro, do lado de cá: pagam a dívida 1 por 1, em múltiplos de 1.000, **só na loja e no descanso**. A run começa com 5.000.

### 3.2 As cartas da luta
**As que chegam.** Em toda luta você recebe cartas do jogo dela, de graça, sorteadas por raridade (60/30/10), no mesmo ritmo das salas:

| Jogo | Quando chegam |
|---|---|
| **21** | 1 no começo das rodadas 2, 5 e 8 |
| **Poker** | 1 no começo da mão 3 e depois a cada 4 mãos |
| **Xadrez** | 2 no começo da partida e mais 1 a cada 5 lances |

Elas não mudam a dívida nem o preço do próximo pedido. Com a mão cheia, a carta não vem.

**As que você pede,** quando precisa de mais uma na hora certa:
- Na sua vez, no momento em que cartas podem ser jogadas (21: a mão da vez; poker: a sua vez de apostar; xadrez: antes de mover), você pode **pedir à casa**.
- A casa mostra **2 cartas** do jogo daquela luta, sorteadas por raridade (60/30/10), diferentes entre si e das que você tem na mão. Você fica com **1**. Depois de pedir, o preço está pago.
- **Pelo menos uma das duas pode ser jogada naquele momento** (estratégia, não sorte). Se nenhuma carta do jogo pode, o pedido fica apagado.
- **Não se pede depois de estourar no 21:** senão o Seguro sairia sempre que ele salva.
- Você segura até **3** cartas não jogadas, entre as que chegaram e as pedidas. As que sobram somem no fim da luta.
- **Preço:** a *n*-ésima carta da luta custa *n* × a base do ato. Um pedido que sai de graça (por um acordo) também conta na numeração; as cartas que chegam sozinhas, não.

| | Ato 1 | Ato 2 | Ato 3 |
|---|---|---|---|
| Base | 1.000 | 1.500 | 2.000 |
| 1ª · 2ª · 3ª · 4ª | 1.000 · 2.000 · 3.000 · 4.000 | 1.500 · 3.000 · 4.500 · 6.000 | 2.000 · 4.000 · 6.000 · 8.000 |
| Vencer com 4 cartas | a dívida não muda | +5.000 | +10.000 |

### 3.3 A régua
O caminho até a vitória tem **10 passos**, e cada um abate **1.000**, só na primeira vez em que é alcançado naquela luta. **Vencer completa os 10.** Os passos dados valem mesmo se você perder.

| Jogo | Um passo |
|---|---|
| **21** | cada rodada em que você termina com lucro (10 rodadas) |
| **Poker** | cada décimo das fichas dos adversários que passa para você (conta o seu maior total na luta) |
| **Xadrez** | cada 4 pontos em peças capturadas (peão 1, cavalo e bispo 3, torre 5, dama 9) |

A dívida nunca fica abaixo de zero: o que sobraria se perde.

### 3.4 O fim de uma luta

| | Luta comum e elite | Boss |
|---|---|---|
| **Vencer** | completa a régua e dá a recompensa (§6) | **a dívida volta a 0**, e a recompensa do boss |
| **Empatar** | metade da soma de uma derrota, parando no limite, sem recompensa | joga de novo, com a mesma dívida; a régua e a numeração das cartas continuam de onde pararam |
| **Perder** | soma **15.000 / 20.000 / 25.000** conforme o ato, sem recompensa, e a run segue | **a run acaba** |

**No boss você aposta a vida.** Como a vitória apaga a dívida, vale gastar até o fim; e o que você deve ao chegar decide quantas cartas cabem (ato 1, sem contar o que a régua abate): devendo 0, 9 cartas; 20.000, 7; 30.000, 5; 40.000, 4; 50.000, nenhuma.

## 4. O tipo de run: para quem você deve

| Credor | Espaços | Limite | O contra |
|---|---|---|---|
| **A Casa** | 5 | 50.000 | nenhum: a run padrão |
| **O Banco** | 3 | 60.000 | poucos acordos |
| **A Sociedade** | 7 | 45.000 | você morre mais cedo |
| **O Agiota** | sem limite | 50.000 | cada pedido custa 50% a mais |

Os quatro estão abertos desde o começo. Um credor novo é uma linha de dados (espaços, limite, contra).

## 5. Os acordos

### 5.1 Negociar
1. A casa mostra **3 vantagens** (raridade 60/30/10, sem repetir as que você tem). Você escolhe uma.
2. Ela mostra **2 preços**, e você escolhe um. Uma vantagem marcada "sem nada em troca" pula este passo.
3. Você **assina** ou **recusa**. Recusar não custa nada.

**Na loja** a negociação é sobre dinheiro (decisão 18): pagar por inteiro e não aceitar nada em troca, ou pagar **5.000 a menos** e escolher 1 dos 2 preços. 5.000 é o que a loja cobra para tirar um preço, então comprar por menos e limpar depois custa o mesmo que pagar por inteiro. Os acordos que não pedem nada por natureza só têm o valor inteiro.

Com os espaços cheios, assinar pede para **romper** um acordo antigo. Romper é de graça e pode ser feito a qualquer momento fora das lutas.

**Pares proibidos, por regra e não por lista:** cada vantagem e cada preço diz em que **alavanca** mexe (preço da carta, passos, vitória, derrota, limite, loja, descanso, mapa, negociação). Os dois lados de um acordo nunca usam a mesma. Um preço que você já paga não aparece de novo.

### 5.2 Vantagens (40)
Raridade: C comum, R rara, L lendária. **SP** = sem preço por natureza (10 das 40, um pouco mais fracas).

| Pedir cartas | | |
|---|---|---|
| Primeira por conta da casa | R | O 1º pedido de cada luta é de graça. |
| Conta corrida | C | O 2º pedido de cada luta custa como o 1º. |
| Cardápio maior | C | Ao pedir, a casa mostra 3 cartas em vez de 2. |
| Segunda rodada | C · SP | Uma vez por luta, troca as cartas mostradas por outras. |
| Paladar caro | R | Raras e lendárias aparecem o dobro. |
| Bolso fundo | C · SP | Você segura 1 carta a mais. |
| Cliente fiel | R | A cada 6 pedidos na run, o seguinte é de graça. |
| Couvert | R | Toda luta começa com mais 1 carta comum na mão. |
| Fim de noite | R | Depois do 5º passo da régua, os pedidos custam metade. |
| Bis | L | A 1ª carta que você joga em cada luta volta para a mão. |

| Devendo muito | | |
|---|---|---|
| Corda no pescoço | R | Devendo mais da metade do limite, os pedidos vêm melhorados (+). |
| Grande devedor | R | Cada passo abate mais 100 a cada 10.000 que você deve. |
| Crédito esticado | C · SP | O limite sobe 5.000. |
| Cara de pau | C | Devendo mais da metade do limite, o 1º pedido da luta é de graça. |
| À beira do abismo | L | Devendo mais de 80% do limite, os pedidos custam metade e vêm melhorados. |

| Devendo pouco | | |
|---|---|---|
| Nome limpo | R | Começar uma luta sem dever nada dá 2 pedidos de graça. |
| Pagador pontual | C | Vencer sem pedir carta abate mais 5.000. |
| Troco | C · SP | O que a vitória abateria além de zero vira Fichas, um quarto do valor. |
| Juros a favor | R | Vencer paga mais 500 Fichas a cada 10.000 de limite livre. |

| Régua | | |
|---|---|---|
| Passo largo | C | Cada passo abate mais 200. |
| Meio caminho | C | O 5º passo abate mais 2.000. |
| Embalo | R | Um passo dado na mesma rodada, mão ou lance em que você jogou uma carta abate o dobro. |
| Largada | C · SP | Toda luta começa com 1 passo já dado. |
| Reta final | C | Os passos 8, 9 e 10 abatem o dobro. |

| Fichas e loja | | |
|---|---|---|
| Gorjeta | C · SP | Vencer paga mais 1.000 Fichas. |
| Cupom | C · SP | A loja custa 10% menos. |
| Cofre | R | Ao entrar numa loja, você ganha 10% das Fichas guardadas (até 3.000). |
| Vitrine | C · SP | A loja mostra 1 acordo a mais. |
| Pague no caixa | R | Os pedidos podem ser pagos com Fichas, em vez de virar dívida. |

| Derrota | | |
|---|---|---|
| Casca grossa | R | A 1ª derrota de cada ato soma só metade. |
| Revanche | C | Depois de uma derrota, a próxima luta dá 2 pedidos de graça. |
| Prêmio de consolação | C · SP | Perder paga 2.000 Fichas. |
| Recomeço | L | Uma vez por run, joga de novo uma luta comum ou de elite que perdeu, como se não tivesse acontecido. |

| Mapa | | |
|---|---|---|
| Lupa | C · SP | O ❓ mostra o nome do evento antes de você entrar. |
| Atalho | R | Uma vez por ato, sobe para uma parada sem ligação com a sua. |
| Cama boa | C | O descanso abate mais 5.000. |

| Acordos | | |
|---|---|---|
| Boa conversa | R | Ao negociar, você vê 4 vantagens em vez de 3. |
| Colecionador | R | Cada acordo seu abate mais 300 em cada vitória. |
| Contabilidade criativa | L | Cada acordo por fora abate mais 1.500 em cada vitória. (Não aparece com O Agiota.) |
| Rasgar contrato | C | Romper um acordo abate 6.000. |

### 5.3 Preços (25)
Um preço vale perto de **um quarto** da vantagem, custa em média no máximo uns 2.000 por luta e nunca muda a regra de um jogo.

| Alavanca | Em troca |
|---|---|
| Cartas | O 1º pedido de cada luta custa mais 500 · O 3º custa mais 1.000 · Do 5º em diante custam mais 1.000 · Raras aparecem um quarto menos · A 1ª oferta de cada luta só tem comuns · Cada carta que sobra na mão no fim da luta soma 500 |
| Régua | O 1º passo não abate nada · O último passo não abate nada · Os passos 4, 5 e 6 abatem 300 a menos |
| Derrota | Perder soma mais 1.500 · Perder para uma elite soma mais 4.000 · Depois de uma derrota, a loja seguinte cobra 20% a mais |
| Dívida | O limite cai 1.500 · Toda luta começa com mais 500 de dívida · Cada ato começa com 2.000 de dívida · Chegar ao boss soma 2.000 · Cada ❓ soma 500 |
| Fichas | Vencer paga 1.000 a menos · Elites pagam 2.000 a menos · Vencer sem pedir carta paga 1.500 a menos · A loja cobra 10% a mais · A loja mostra 1 acordo a menos |
| Mapa e acordos | O descanso abate 2.000 a menos · Os estilos custam 2.000 a mais · Romper este acordo custa 3.000 Fichas |

**Tirar um preço:** a loja tira o de um acordo por 5.000 Fichas, uma vez por visita (decisão 13); o boss, os de todos (decisão 14).

### 5.4 Estilos
Cada acordo tem no máximo um. Ao **assinar**, há uma chance de ele vir com um; os outros 80% vêm comuns.

| Estilo | O que faz | Por sorte | No descanso, em Fichas |
|---|---|---|---|
| **À vista** | cada vitória abate mais 2.000 | 8% | 8.000 |
| **Sem nada em troca** | vem sem o preço | 5% | (é o item da loja) |
| **Com fiador** | salva você uma vez da derrota que acabaria a run, e o acordo se perde | 4% | 10.000 |
| **Por fora** | não ocupa espaço | 3% | 10.000, depois 20.000, depois 30.000 |

- **Por fora comprado** soma 3.000 a cada derrota, como um preço a mais (que a loja e o boss também tiram). **O que vem por sorte não tem esse contra**; e, se você ia romper um acordo para assinar, ele fica.
- **Com fiador:** numa derrota comum, a dívida para no limite; no boss, ele é jogado de novo, com a mesma dívida.
- Com O Agiota não há "por fora" (não há limite para passar): a chance vai para À vista.
- Se a sorte dá "sem nada em troca" a um acordo que já não tinha preço, sorteia-se outro estilo.

### 5.5 Quantas runs diferentes
São 760 acordos possíveis (30 vantagens × 25 preços, mais as 10 sem preço), menos os pares proibidos, e **centenas de bilhões** de conjuntos de 5 antes dos estilos. As vantagens novas entram em ondas, como as cartas.

## 6. A jornada

### 6.1 O mapa (por ato) — como aprovado em 24/11
- **8 andares + o boss**, numa grade de **4 colunas**. Cada parada liga a 1 ou 2 do andar de cima, sem cruzar caminhos. Começa em qualquer parada do andar 1 e sobe um andar por vez.
- **Andares 1 e 2:** só lutas. **3 a 7:** sorteio com pesos (luta 45, ❓ 25, elite 10, loja 10, descanso 10). **Elite só do andar 4 em diante.** **Andar 8:** só descanso. Depois, o boss.
- **Garantias por ato:** pelo menos 2 lutas de cada jogo (contando elites), pelo menos 1 loja e 1 elite alcançáveis, nenhum caminho com duas elites, duas lojas ou dois descansos seguidos. O gerador refaz até cumprir, com um limite e um mapa de reserva válido.
- **Tudo à vista:** o tipo de cada parada, o jogo de cada luta e o boss (nome, jogo e regra). O ❓ não diz qual evento é.

### 6.2 Início
Escolhe a **Ascensão** (§8), o **credor** (§4) e a **bênção**, 1 de 3: um acordo comum sem nada em troca (escolhido entre 3 vantagens) · mais 10.000 Fichas · limite 5.000 maior nesta run.

### 6.3 As lutas
Toda luta é uma partida normal do jogo, nas mesas que já existem, com estas diferenças:
- **Sem relógio, sem bot assumindo, sem abandono por ausência, sem Pausar.** Se a pessoa sai, a luta congela e volta igual.
- **As suas cartas de caos chegam sozinhas, no ritmo das salas, e você pode pedir mais** (§3.2). A luta não tem Draft, e a mesa do xadrez não sorteia eventos.
- **O caos do adversário cresce.** Ele recebe cartas sorteadas por raridade no começo da luta, e só um boss recebe mais durante ela (o Coveiro e a Rainha de Gelo não: a carta que sempre volta à mão deles já basta). Você vê só o verso:

| | Ato 1 | Ato 2 | Ato 3 |
|---|---|---|---|
| Luta comum | nenhuma | 1 | 2 |
| Elite | 1 | 2 | 3 |
| Boss | 2 no começo e mais no ritmo das salas | igual | igual |

| Jogo | Luta comum | Elite | Vitória |
|---|---|---|---|
| **21** | Você e **1 rival** contra o dealer, 10 rodadas, 1.000 fichas de mesa cada. | 2 rivais. | Terminar com **mais fichas** que os rivais. Ficar sem a aposta mínima é derrota. |
| **Poker** | Heads-up contra 1 bot (Rocha, Maníaco ou Pescador), 1.000 fichas cada, blinds normais, sem limite de mãos. | 2 bots. | Ficar com todas as fichas. Quebrar é derrota na hora. |
| **Xadrez** | Partida normal contra a IA, cores sorteadas. IA por ato: iniciante / casual / clube. | IA um nível acima: casual / clube / forte. | Vencer. 1 desfazer por luta: devolve a carta jogada, não o pedido. |

**O rival do 21 aposta primeiro**, e você vê a aposta. A dificuldade está em **como ele aposta**, e não em começar com mais fichas. Medido com o motor de hoje (1.000 a 1.500 duelos por número; você joga a estratégia básica e reage à aposta dele, e o rival ainda não joga cartas):

| Rival | Sem pedir carta | Pedindo até 4 | Usado no |
|---|---|---|---|
| **Cauteloso:** aposta 5% do que tem | 66% | 78% | ato 1 |
| **Atento:** cauteloso, mas na última rodada aposta para virar | 54% | 66% | ato 2 |
| **Esperto:** administra quando está na frente, e cobre a diferença quando está atrás | 51% | 57% | ato 3 |

Dar 1.200 ou 1.500 fichas ao rival esperto, como cheguei a propor, derruba a chance para 53% e 47% mesmo com 4 cartas, então todos começam com 1.000. Um rival esperto com **800** dá 68%: é por isso que os bosses começam com menos fichas (§7).

### 6.4 Recompensas
| | Fichas | Mais |
|---|---|---|
| Luta comum | 4.000–6.000 | |
| Elite | 8.000–10.000 | negocia 1 acordo |
| Boss (atos 1 e 2) | **escolha:** 15.000 e negociar 1 acordo entre vantagens raras e lendárias | **ou** tirar o preço de todos os seus acordos |
| Boss do ato 3 | | a run está vencida |

A dívida volta a 0 nas duas escolhas do boss.

### 6.5 Loja
| Item | Fichas |
|---|---|
| 3 acordos, sem nada em troca | comum 8.000 · raro 12.000 · lendário 16.000 |
| Os mesmos, com 1 de 2 preços em troca (§5.1) | comum 3.000 · raro 7.000 · lendário 11.000 |
| Tirar o preço de um acordo (1 por visita, em **toda** loja) | 5.000 |
| Pagar a dívida | 1 por 1 |

O estoque é sorteado ao entrar e não se renova na visita. A loja não vende cartas de caos.

### 6.6 Descanso
Escolhe **uma**: **abater 10.000** da dívida, ou **dar um estilo** a um acordo (§5.4). Nos dois casos dá para pagar a dívida com Fichas.

### 6.7 Duração
Uns 17 a 20 lutas, **algumas horas**, em várias sessões. Por isso o progresso guardado é requisito, e não conforto (§10.4).

## 7. Bosses (9, três por ato)
Cada boss tem um jogo, **uma regra só dele**, mostrada no mapa e na abertura da luta, e joga cartas a luta toda (§6.3).

| Ato | Jogo | Boss | A regra dele |
|---|---|---|---|
| 1 | 21 | O Crupiê de Ferro | A aposta mínima dobra a cada 3 rodadas. |
| 1 | Poker | A Cartomante | A cada 3 mãos, ela vê uma das suas cartas. |
| 1 | Xadrez | O Coveiro | A cada 10 lances, uma casa vazia vizinha do seu rei vira Lava, anunciada um lance antes. |
| 2 | 21 | A Dona da Casa | O dealer para no 18 em vez do 17. |
| 2 | Poker | O Barão | Cada carta que você pede à casa dá uma a ele. |
| 2 | Xadrez | A Rainha de Gelo | A cada 9 lances, um Gelo é anunciado nas casas que mais a ajudam. |
| 3 | 21 | O Ilusionista | A cada 2 rodadas, o limite da mesa vira 19 ou 25, anunciado uma rodada antes. |
| 3 | Poker | O Magnata | Blinds turbo: sobem a cada 5 mãos em vez de 10. |
| 3 | Xadrez | O Grão-Mestre | Sem desfazer; a cada 10 lances, a Névoa cobre o seu lado. |

**No 21 e no poker, o boss traz menos fichas que as suas 1.000,** porque começa com cartas, recebe mais a luta toda e ainda tem a regra dele: Crupiê de Ferro 500 · Cartomante 450 · Dona da Casa 800 · Barão 300 · Ilusionista 600 · Magnata 400. Medido em [2026-12-25-f4-run-numbers.md](2026-12-25-f4-run-numbers.md).

**Um boss precisa ser vencível por quem chega bem**, porque perder acaba a run. Alvo com um jogador cuidadoso que chega devendo pouco: 80% / 75% / 70%. Três bosses a 70% deixariam passar só 34% das runs.

## 8. Ascensão e Infinito
Vencer em A*n* libera A*n+1* e o título "Vencedor A*n*". A primeira é A0; depois de A10 vem o Infinito 1, 2, 3… A escada é uma só, com qualquer credor.

| | Complicação (cumulativas) |
|---|---|
| A1 | Elites com 1 carta a mais. |
| A2 | Lutas mais duras: rival do 21 um nível acima no ato 1; bots de poker com +25% de fichas; IA do xadrez um nível acima no ato 1. |
| A3 | Loja 20% mais cara. |
| A4 | Perder soma mais 3.000. |
| A5 | Você segura no máximo 2 cartas. |
| A6 | Menos descanso: o peso cai de 10 para 4. |
| A7 | Bosses começam com 3 cartas, uma delas melhorada. |
| A8 | A loja tem 1 acordo a menos. |
| A9 | A negociação mostra 2 vantagens. |
| A10 | Limite da dívida 20% menor. |

**Infinito *n*:** A10 mais *n* complicadores sorteados de 10 (até 10 sem repetir; depois somam): adversários comuns com 1 carta a mais · limite −3.000 · Fichas ganhas −25% · preços da loja +15% · elites desde o andar 2 · bosses com 1 carta a mais · o descanso não vende estilos · a cada ato, um acordo seu fica desligado (mostrado no mapa) · lutas mais duras de novo (como a A2) · sem bênção.

## 9. Eventos ❓ (15)
Cena curta nas duas línguas, 2 ou 3 escolhas, sempre com uma saída sem custo. Uma escolha que passaria do limite da dívida, ou que custa Fichas que você não tem, aparece apagada.

| Evento | Escolhas |
|---|---|
| O crupiê cansado | +8.000 Fichas, e o próximo adversário tem 1 carta a mais · sair |
| A mesa de dados | aposta 5.000 Fichas: metade das vezes dobra · sair |
| O empréstimo | +15.000 Fichas e +20.000 de dívida · recusar |
| O contador | 6.000 Fichas: abate 10.000 · sair |
| A gaveta esquecida | negocia um acordo comum · negocia um raro e +6.000 de dívida · sair |
| O colecionador | troca um acordo seu por um de raridade acima · sair |
| O espelho | passa o estilo de um acordo seu para outro · sair |
| O cofre | +12.000 Fichas e +8.000 de dívida · sair |
| O fiscal | perde um acordo sorteado · paga 6.000 Fichas para ele ir embora |
| A aposta do cego | vencer a próxima luta rende um acordo; perder soma o dobro · recusar |
| O altar | +12.000 de dívida: um acordo raro sem nada em troca · sair |
| A fonte | abate 5.000 · tira o preço de um acordo e +3.000 de dívida · sair |
| O vendedor ambulante | um acordo sorteado pela metade do preço · sair |
| O mapa rasgado | vê o nome de todos os ❓ do ato · +5.000 Fichas |
| A cartomante errante | troca o boss do próximo ato por outro (não aparece no ato 3) · sair |

## 10. Como se constrói

### 10.1 Abordagens consideradas
**A run:** (a) **motor próprio e puro, e cada luta uma partida normal — escolhida em 24/11**: reaproveita mesas, bots, log e reconexão, e tudo se verifica pela seed; (b) uma partida gigante com as lutas dentro: refaz o ciclo de vida das partidas; (c) a run só no serviço: o mapa e as recompensas não seriam verificáveis.

**A dívida durante a luta** (chamada minha):
1. **A conta vive dentro da luta (escolhida).** A partida começa com os termos (dívida, limite, base, efeitos dos acordos), e pedir carta é uma ação dela, como apostar. No fim, devolve a dívida nova à run. Um log só, verificável sozinho.
2. **A conta vive na run, e a partida pergunta a ela.** A dívida fica num lugar só, mas cada pedido passa por dois logs que precisam concordar, inclusive depois de o servidor cair no meio.

### 10.2 No motor
- **`app/engine/house/`** (puro, usado pelos três jogos): a conta da luta. Recebe `HouseTerms` (dados) e guarda dívida, cartas pedidas, passos dados, a oferta aberta e o seu próprio `Rng`. Não conhece nenhum jogo: cada jogo diz a ela quais cartas podem ser jogadas agora e quantos passos foram dados.
- **`app/engine/run/`** (puro): a jornada. Estado, `apply`, `legal_actions`, `view`, no molde dos outros motores. Fluxos do `Rng`: `map`, `rewards`, `shop`, `events`, `deals`, `fights`, `infinite`. A luta de uma parada é uma função pura do estado: `fight_spec(state, node)`.
- **Um acordo novo se descreve num lugar só**, como as cartas do xadrez: vantagem ou preço = id, raridade, alavanca, números e o que faz (muda um termo da luta, ou reage a um momento da run). Nada mais conhece acordos pelo nome, e um teste de contrato passa por todos.
- **Seed de cada luta:** `SHA-256(seed_run ‖ "fight" ‖ ato ‖ andar ‖ tentativa)`, 16 bytes, com o seu commit ao começar. Revelar a de uma luta não revela a da run.
- **Nos jogos:** ações `ask_card` e `take_card`; mão inicial do adversário; "sem distribuição" e, no xadrez, "sem sorteio da mesa"; no 21, jeitos de apostar para o bot e o rival aposta primeiro; as regras dos bosses. Fora da run tudo fica no padrão, e as salas jogam como hoje.
- **A visão nunca mostra:** ❓ não visitados (sem Lupa ou Mapa rasgado), estoque de lojas à frente, próximas ofertas, as cartas do adversário.

### 10.3 Persistência e serviço
- **`runs`** (conta, situação, credor, Ascensão, seed secreta até o fim, commit, versão das regras, resultado) com **uma run ativa por conta**; **`run_actions`** (o log); `matches.run_id` vira chave estrangeira; **`run_progress`** (Ascensão liberada, títulos, bosses vencidos).
- **`app/services/runs.py`:** começar, aplicar ações, abrir a luta, receber o fim dela uma vez só, terminar, abandonar (encerra a run como derrota), recuperar depois de reiniciar. O ciclo de vida das partidas passa a servir a dois anfitriões, a sala e a run, sem mudar nada nas salas.
- **REST:** `GET /api/runs/current`, `POST /api/runs`, `POST /api/runs/current/abandon`, `GET /api/runs/progress`. **WebSocket:** `join_run`, `run_action {expected_version, action}`, e as jogadas da luta pelo `intent` de sempre. Erros no envelope, com códigos novos em `messages.py`.
- **Verificação:** `python -m app.scripts.verify` ganha a run e as suas lutas.

### 10.4 O progresso guardado
- **Cada jogada é gravada no servidor antes de a tela responder.** Nada da run vive só no navegador. Fechar a aba, trocar de aparelho ou reiniciar o servidor leva de volta à mesma jogada, com a mesma mesa, a mesma oferta aberta e a mesma dívida. Fechar não desfaz uma jogada ruim.
- **Com conta:** continua em qualquer aparelho onde a pessoa entrar.
- **Convidado:** continua no mesmo navegador. A conta de convidado some depois de 30 dias sem uso, ou se os cookies forem apagados; por isso, ao começar uma run, o jogo **oferece criar a conta**, sem perder nada.
- **Uma run ativa atravessa atualizações do jogo.** Se uma regra muda no meio, a luta em curso termina com as regras com que começou, ou recomeça do início dela sem custo; a run nunca se perde. O plano escolhe o meio.

### 10.5 Frontend (celular primeiro)
- **Rota `/run`** e o cartão do hub: "Continuar a run" (ato, andar, dívida) ou "Nova run".
- **Telas:** início (credor, Ascensão, bênção), mapa, negociação, loja, descanso, evento, recompensa, os meus acordos, fim da run.
- **Na luta:** a dívida e o limite sempre à vista, a régua, pedir à casa com o preço do próximo pedido, e a escolha entre as cartas mostradas. A mesa em modo run não tem barra de sala, revanche nem Pausar.
- **Procedimento do dono:** mockup com cara de motor antes de qualquer código, no celular; esta spec não fixa o visual. Textos em pt-BR e en.

## 11. Testes e números

- **Propriedades da run,** sobre muitas seeds: todo mapa cumpre a §6.1; toda run termina; a dívida nunca fica abaixo de 0, e só uma derrota a faz passar do limite; nenhuma decisão fica sem saída; mesma seed e mesmas ações, mesmo estado.
- **Contrato dos acordos:** cada vantagem e cada preço tem efeito, texto nas duas línguas e uma alavanca; nenhum par usa a mesma dos dois lados.
- **Toda opção testada:** cada credor, boss, Ascensão, complicador, evento e estilo; cada boss jogado até o fim por bots.
- **Serviço:** luta congelada e retomada depois de reiniciar; o fim da luta chega à run uma vez só; a seed só sai no fim; ninguém vê nem joga a run de outra conta.
- **E2E no celular:** uma luta de cada jogo, pedir carta, negociar, loja, descanso, evento, fechar e voltar no meio de uma luta, morrer pela dívida, morrer no boss.

**Os números são de partida e se acertam por simulação** (`scripts/`, runs inteiras com bots), antes da mesa. O que já medi, num modelo simples da dívida com A Casa, cada carta valendo 2,5 pontos de chance de vencer (o medido no 21):

| Jogador | Runs vencidas |
|---|---|
| Nunca pede | 23% |
| Pede com critério: só o que a vitória paga | **47%** |
| Pede demais: aceita carregar até 20.000 de uma luta para outra | 27% |

**Alvos para a simulação de verdade:**
- Dá para vencer a run sem pedir nenhuma carta: quem nunca pede vence pelo menos 28% (30/12/2026: o alvo era o contrário, quem pede com critério vencer 1,5 vez mais que ele; as cartas agora também chegam de graça, e pedir é um extra).
- Pedir só nos bosses vence mais do que nunca pedir, e pedir com critério vence pelo menos 1,5 vez mais do que pedir sempre.
- Cada credor fica entre 0,7 e 1,3 vez a taxa da Casa.
- Nenhuma vantagem sozinha soma mais de 6 pontos à chance de vencer a run, e nenhum preço tira mais de 2.
- Um jogador cuidadoso, na primeira vez e em A0, vence perto de 1 em cada 3.

## 12. Para a F5
A F4 grava, sem usar: bosses vencidos por ato, credor e Ascensão, os fatos das lutas, e o ponto da bênção onde os bônus de missão vão entrar.

## 13. Critérios de aceite
1. Uma run de A0 do começo ao fim no celular e no desktop, com os três jogos, os 6 tipos de parada e 3 bosses, com cada um dos 4 credores.
2. Fechar o navegador no meio de uma luta, reiniciar o servidor e voltar outro dia na mesma jogada; com conta, em outro aparelho.
3. A dívida, a régua, as cartas que chegam, os pedidos e as mortes como na §3; perder para um boss acaba a run.
4. As 40 vantagens, os 25 preços e os 4 estilos agindo; toda loja tira um preço; o boss oferece a troca.
5. No 21, você e os rivais contra o dealer, e vence quem tem mais fichas.
6. A run e cada luta verificáveis pela seed depois do fim; os alvos da §11 medidos e escritos.
7. Todos os checks do CLAUDE.md verdes.

## 14. Deixado para o construtor (o plano)
- O algoritmo do mapa e o mapa de reserva; o corte do ciclo de vida das partidas entre sala e run.
- Como uma run ativa atravessa uma atualização (§10.4) e a forma exata de `HouseTerms`.
- Os números finais e os textos.

### Chamadas minhas (o dono pode trocar)
- Os nomes e números dos credores, das 40 vantagens, dos 25 preços e dos estilos; todos os credores abertos desde o começo.
- Pelo menos uma das 2 cartas mostradas pode ser jogada na hora, e não se pede depois de estourar no 21.
- O ritmo das cartas que chegam é o das salas; os rivais comuns não recebem mais durante a luta.
- O desconto da loja (5.000) e só ela negociar dinheiro: o que se ganha de uma elite, de um boss ou de um evento segue com a vantagem e o preço.
- No xadrez, desfazer devolve as cartas daquele turno e deixa as que você pagou depois: só aí a mão pode passar do limite.
- Os passos da régua em cada jogo; os da derrota também abatem.
- O empate: metade da soma; no boss, joga de novo.
- A elite soma o mesmo que uma luta comum ao perder.
- No 21, a dificuldade está em como o rival aposta, não em mais fichas; a elite tem 2 rivais.
- A mesa do xadrez não sorteia eventos na run.
- Os estilos se compram no descanso, no lugar da antiga "melhorar carta". O "por fora" que vem por sorte não tem o contra.
- Pagar a dívida com Fichas só na loja e no descanso.
- Lutas comuns dão só Fichas; acordos vêm de elites, bosses, lojas e eventos.
- As regras novas do Barão, da Dona da Casa e do Ilusionista; a Ascensão e os eventos refeitos para a dívida.
