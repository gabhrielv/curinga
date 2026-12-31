# Os números da run solo

Os números da [spec da run](2026-11-24-f4-run-design.md) foram acertados por simulação, até caberem nos alvos da §11 dela. Este documento diz como foram medidos, o que mudou e o que cada linha deu. Quem segura isso é `backend/tests/property/test_run_targets.py`: o equilíbrio geral roda no CI, e cada acordo, preço e Ascensão, com `uv run pytest -m numbers -n auto`, quando um número da run mudar.

## Como foi medido

- **As lutas** (`backend/scripts/run_odds.py`): cada luta que a run pode pedir foi jogada até o fim pelas regras de verdade, com um bot em cada lugar e 0, 2, 4 e 6 cartas pedidas. São 1.000 partidas por linha no 21, 200 no poker e 40 no xadrez (100 nos bosses). Uma curva por jogo junta essas medidas em chances de vencer. No xadrez, o adversário pensa como no servidor: o Stockfish nas posições sem caos, a nossa busca no resto.
- **Para acertar um número,** `run_odds.py --look gravedigger` joga só aquela luta, com 2 cartas pedidas, e não guarda nada: segundos no 21, 1 minuto no poker e uns 6 no xadrez, com margem de uns 8 pontos. Escolhido o número, `--only` mede por inteiro.
- **As runs** (`backend/scripts/simulate_run.py`): runs inteiras pelas regras de verdade, com as lutas tiradas dessas chances. Todas as linhas jogam as mesmas seeds. Depois de cada boss a run segue, valendo a chance de ter passado: a média é a mesma de sortear quem morre ali, com metade do erro.
- **Quem joga:** estratégia básica no 21, de olho na aposta do rival; a Rocha no poker, que foi o melhor dos três estilos contra todos os rivais; a IA casual no xadrez. Pede cartas com critério: só o que a vitória paga e, no boss, tudo o que o limite deixa. **Uma pessoa mais forte vence mais, e uma mais fraca, menos.**
- **As chances batem com o jogo:** em 25/12, nas mesmas 800 seeds, quem pede com critério venceu 38,6% pelas chances e 36,4% com o 21 e o poker jogados carta a carta (diferença de 2,2 pontos, com margem de 3,3).

## O que mudou

### Os bosses do 21 e do poker
Alvo da §7: 80%, 75% e 70% nos atos 1, 2 e 3, para quem chega devendo pouco (aqui, 5.000). São 400 partidas por número, com margem de uns 5 pontos. O jogador tem sempre 1.000 fichas.

| Boss | Alvo | 1ª medição (25/12) | Com as cartas de graça | Fichas agora | Passa |
|---|---|---|---|---|---|
| O Crupiê de Ferro | 80% | 500 fichas: 82% | 80% | 500 | **80%** |
| A Cartomante | 80% | 500: 78% | 73% | **450** | **77%** |
| A Dona da Casa | 75% | 800: 75% | 74% | 800 | **74%** |
| O Barão | 75% | 300: 74% | 76% | 300 | **76%** |
| O Ilusionista | 70% | 600: 71% | 74% | 600 | **74%** |
| O Magnata | 70% | 600: 70% | 60% | **400** | **68%** |

As cartas de graça chegam aos dois lados, e no poker ajudaram mais o boss. A Cartomante e o Magnata foram revistos em 30/12, com 2.400 partidas cada (margem de uns 2 pontos), somando 0, 2, 4 e 6 cartas pedidas. Com 400 e com 350 fichas a Cartomante não ficou mais fácil: 71% e 75%.

O Magnata perdeu a regra do dobro de fichas: mesmo com 1.500 para cada um, a chance era de 53%. Ficou com os blinds turbo.

### O xadrez
Alvo dos bosses: o mesmo. O jogador da simulação joga como a IA **casual**: o iniciante de antes já parecia difícil a uma pessoa, e a IA de clube media alguém bem mais forte do que o jogador para quem a run é feita. São 400 partidas por boss, somando 0, 2, 4 e 6 cartas pedidas. Um empate com um boss se joga de novo, então "passa" conta só as partidas decididas.

| Boss | Alvo | A regra | Cartas na luta | Passa |
|---|---|---|---|---|
| O Coveiro | 80% | Lava a cada **10** lances (12 dava 87%) | só as 2 do começo | **85%** ±4 |
| A Rainha de Gelo | 75% | Gelo a cada **9** lances (14 dava 88%) | só as 2 do começo | **80%** ±4 |
| O Grão-Mestre | 70% | Névoa a cada 10 lances | recebe como eu | **69%** ±5 |

Os dois primeiros ficam uns 5 pontos mais fáceis que o alvo, e ficam assim: errar para o lado fácil custa menos do que uma run perdida para um boss forte demais.

- **O casual** fica entre o iniciante e o clube: olha 2.000 posições por lance, contra 600 e 5.000, e erra de propósito em 20 de cada 100 lances (o iniciante, em 60; o clube, em nenhum). Os números de cada nível estão em `app/engine/bots/chess_levels.py`.
- **O Stockfish** joga as posições sem caos, na força de cada nível. Contra a Rainha de Gelo, que não recebe cartas na luta, isso dá perto de 1 lance em 4.
- **As lutas** seguem o ato: iniciante, casual e clube. A elite joga um nível acima: casual, clube e forte. Quem joga como a IA casual vence 99% contra o iniciante, 89% contra o casual, 57% contra o clube e 31% contra o forte (160 partidas cada, com as cartas do seu ato).
- **Os três bosses** jogam no casual, e um nível acima quando o Infinito endurece as lutas. O que os faz bosses é a carta que volta sempre à mão deles; só o Grão-Mestre recebe outras durante a luta.
- **Pedir carta pesa pouco em cada luta.** Agora que as cartas chegam de graça, cada uma a mais vale uns 1,5 ponto no xadrez, 1 no 21 e meio no poker.

### A derrota
Perder uma luta soma **15.000, 20.000 e 25.000** nos atos 1, 2 e 3 (eram 10.000, 15.000 e 20.000). Antes só 13% das runs acabavam pela dívida, e os acordos que mexem nela quase não faziam diferença.

### Os credores
O Banco passou de 70.000 para **60.000** de limite, e A Sociedade, de 40.000 para **45.000**: o primeiro vencia 1,3 vez o que A Casa vence, no teto do alvo.

### Um preço
"Perder soma mais 2.000" tirava 2,4 pontos da chance de vencer, e o teto é 2: passou a somar **1.500**.

## O que deu

São 1.000 runs por linha. A margem é de uns 1,7 ponto para cada taxa, e a comparação entre linhas é nas mesmas seeds.

| Quem joga (A Casa, A0) | Runs vencidas | Alvo |
|---|---|---|
| Nunca pede | **39,1%** | pelo menos 28%: dá para vencer sem pedir nada |
| Pede com critério | **38,9%** | 28% a 40% |
| Pede só nos bosses | **47,8%** | mais do que quem nunca pede: deu 8,7 pontos a mais |
| Pede sempre que pode | 2,8% | o de critério vence 1,5 vez mais: deu 14 |

**Pedir é um extra, e a hora de pedir é o boss.** Lá a dívida não importa, porque perder já acaba a run. Nas lutas comuns, gastar tudo o que a vitória paga empata com não pedir nada: de cada 100 runs, 20 acabam pela dívida, contra 6 de quem nunca pede. O alvo antigo (vencer 1,5 vez mais que quem nunca pede) valia quando pedir era a única fonte de cartas, e foi trocado em 30/12, a pedido do dono: a run precisa poder ser vencida sem pedir.

| Credor | Runs vencidas | Contra A Casa (alvo: 0,7 a 1,3) |
|---|---|---|
| A Casa | 38,9% | 1 |
| O Banco | 46,1% | 1,19 |
| A Sociedade | 35,8% | 0,92 |
| O Agiota | 40,8% | 1,05 |

| Ascensão | A0 | A1 | A2 | A3 | A4 | A5 | A6 | A7 | A8 | A9 | A10 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Runs vencidas | 39% | 39% | 34% | 34% | 28% | 28% | 29% | 25% | 25% | 23% | 17% |

A mão menor (A5) não aparece aqui: a simulação joga cada carta assim que chega, então não sente a mão cheia. Uma pessoa sente.

### Cada acordo e cada preço, sozinho
Os valores abaixo são de 25/12, antes das cartas de graça. Em 30/12 os tetos foram conferidos com as chances novas (`-m numbers`), e todos passaram, com a folga de 3 pontos que o teste dá à sorte.

O acordo é assinado no começo da run, sem preço, e comparado com a mesma run sem ele. O preço vem num acordo que não ajuda em nada. A margem é de uns 1,3 ponto para os acordos e 1 para os preços.

- **Nenhum acordo passa de +6.** Os que mais ajudam: Casca grossa +3,6 · Bis e Crédito esticado +2,5 · Couvert +2,1 · Revanche +1,6. Os outros ficam entre −1,1 e +1,5.
- **Os cinco que mexem nas próprias cartas** foram medidos com o 21 e o poker jogados carta a carta (800 runs, margem de 3 pontos): Paladar caro +5,3 · Corda no pescoço +2,3 · Embalo +2,1 · Bis +1,8 · À beira do abismo +0,3.
- **Nenhum preço passa do teto de 2:** ficam entre −0,5 e −1,6. O mais pesado é "Perder soma mais 1.500", com −2,0 (2.000 runs, margem de 0,7).
- **O que pesa é a coleção.** Quem recusa todos os acordos vence 28% das runs; quem vai assinando os que aparecem, 38%. Cinco bem escolhidos desde o começo somam de 7 a 16 pontos (250 runs por linha, margem de 3, com parte do xadrez ainda estimada).
- **Pague no caixa** é o que menos ajuda (−1,1): o jogador simulado só paga com Fichas quando a dívida já é perigosa, e aí elas quase sempre fariam mais falta na loja.
