# Os números da run solo

Os números da [spec da run](2026-11-24-f4-run-design.md) foram acertados por simulação, até caberem nos alvos da §11 dela. Este documento diz como foram medidos, o que mudou e o que cada linha deu. Quem segura isso é `backend/tests/property/test_run_targets.py`: o equilíbrio geral roda no CI, e cada acordo, preço e Ascensão, com `uv run pytest -m numbers -n auto`, quando um número da run mudar.

## Como foi medido

- **As lutas** (`backend/scripts/run_odds.py`): cada luta que a run pode pedir foi jogada até o fim pelas regras de verdade, com um bot em cada lugar e 0, 2, 4 e 6 cartas pedidas. São 1.000 partidas por linha no 21, 200 no poker e 40 no xadrez (100 nos bosses). Uma curva por jogo junta essas medidas em chances de vencer. No xadrez, o adversário pensa como no servidor: o Stockfish nas posições sem caos, a nossa busca no resto.
- **As runs** (`backend/scripts/simulate_run.py`): runs inteiras pelas regras de verdade, com as lutas tiradas dessas chances. Todas as linhas jogam as mesmas seeds. Depois de cada boss a run segue, valendo a chance de ter passado: a média é a mesma de sortear quem morre ali, com metade do erro.
- **Quem joga:** estratégia básica no 21, de olho na aposta do rival; a Rocha no poker, que foi o melhor dos três estilos contra todos os rivais; a IA de clube no xadrez. Pede cartas com critério: só o que a vitória paga e, no boss, tudo o que o limite deixa. **Uma pessoa mais forte vence mais, e uma mais fraca, menos.**
- **As chances batem com o jogo:** nas mesmas 800 seeds, quem pede com critério venceu 38,6% pelas chances e 36,4% com o 21 e o poker jogados carta a carta (diferença de 2,2 pontos, com margem de 3,3).

## O que mudou

### Os bosses do 21 e do poker
Alvo da §7: 80%, 75% e 70% nos atos 1, 2 e 3, para quem chega devendo pouco (aqui, 5.000). São 400 partidas por número, com margem de uns 5 pontos. O jogador tem sempre 1.000 fichas.

| Boss | Alvo | Antes | Depois |
|---|---|---|---|
| O Crupiê de Ferro | 80% | 1.000 fichas: 67% | **500: 82%** |
| A Cartomante | 80% | 1.000: 60% | **500: 78%** |
| A Dona da Casa | 75% | 1.000: 66% | **800: 75%** |
| O Barão | 75% | 1.000: 45% | **300: 74%** |
| O Ilusionista | 70% | 800: 59% | **600: 71%** |
| O Magnata | 70% | 2.000: 39% | **600: 70%** |

O Magnata perdeu a regra do dobro de fichas: mesmo com 1.500 para cada um, a chance era de 53%. Ficou com os blinds turbo.

### O xadrez
Alvo dos bosses: o mesmo. São 63 partidas por número, com margem de uns 10 pontos, para um jogador que joga como a IA de clube e pede tudo o que cabe (de 6 a 8 cartas).

| Boss | Alvo | IA de antes | Com a IA casual |
|---|---|---|---|
| O Coveiro | 80% | iniciante: 95% | **87%** |
| A Rainha de Gelo | 75% | clube: 46% | **81%** |
| O Grão-Mestre | 70% | clube: 19% (o plano era forte, mais difícil ainda) | **67%** |

- **Um nível novo, o casual**, fica entre o iniciante e o clube: olha 2.000 posições por lance, contra 600 e 5.000, e às vezes joga um dos melhores lances em vez do melhor. Só existe na run; a sala continua com três níveis.
- **O Stockfish mais fraco que existe** (`Skill Level` 0) joga as posições sem caos do iniciante e do casual, e ainda joga melhor que a nossa busca nesses níveis. Por isso uma luta comum pende mais para o adversário do que o nome diz: sem pedir cartas, quem joga como a IA de clube vence uns 70% contra o iniciante, e não quase todas. Nos bosses quase sempre há caos na mesa, e ele joga só 3% dos lances.
- **As lutas** seguem o ato: iniciante, casual e clube. A elite joga um nível acima: casual, clube e forte.
- **Os três bosses** jogam no casual, e um nível acima quando o Infinito endurece as lutas. O que os faz bosses é a carta que volta sempre à mão deles, além das que eles recebem.
- **Pedir carta pesa mais no xadrez** que o nível da IA. Contra o clube no ato 3, vencer vai de 52% sem cartas a 87% com 6; contra o forte da elite, de 10% a 62%.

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
| Pede com critério | **39,3%** | 28% a 40% |
| Nunca pede | 23,1% | o de critério vence 1,5 vez mais: deu 1,7 |
| Pede sempre que pode | 2,6% | o de critério vence 1,5 vez mais: deu 15 |

De cada 100 runs do jogador com critério, 19 acabam pela dívida e 42 num boss (16, 13 e 13 nos atos 1, 2 e 3).

| Credor | Runs vencidas | Contra A Casa (alvo: 0,7 a 1,3) |
|---|---|---|
| A Casa | 39,3% | 1 |
| O Banco | 46,2% | 1,18 |
| A Sociedade | 34,8% | 0,89 |
| O Agiota | 37,2% | 0,95 |

| Ascensão | A0 | A1 | A2 | A3 | A4 | A5 | A6 | A7 | A8 | A9 | A10 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Runs vencidas | 39% | 39% | 35% | 35% | 29% | 29% | 27% | 25% | 25% | 24% | 18% |

A mão menor (A5) não aparece aqui: a simulação joga cada carta assim que chega, então não sente a mão cheia. Uma pessoa sente.

### Cada acordo e cada preço, sozinho
O acordo é assinado no começo da run, sem preço, e comparado com a mesma run sem ele. O preço vem num acordo que não ajuda em nada. A margem é de uns 1,3 ponto para os acordos e 1 para os preços.

- **Nenhum acordo passa de +6.** Os que mais ajudam: Casca grossa +3,6 · Bis e Crédito esticado +2,5 · Couvert +2,1 · Revanche +1,6. Os outros ficam entre −1,1 e +1,5.
- **Os cinco que mexem nas próprias cartas** foram medidos com o 21 e o poker jogados carta a carta (800 runs, margem de 3 pontos): Paladar caro +5,3 · Corda no pescoço +2,3 · Embalo +2,1 · Bis +1,8 · À beira do abismo +0,3.
- **Nenhum preço passa do teto de 2:** ficam entre −0,5 e −1,6. O mais pesado é "Perder soma mais 1.500", com −2,0 (2.000 runs, margem de 0,7).
- **O que pesa é a coleção.** Quem recusa todos os acordos vence 28% das runs; quem vai assinando os que aparecem, 38%. Cinco bem escolhidos desde o começo somam de 7 a 16 pontos (250 runs por linha, margem de 3, com parte do xadrez ainda estimada).
- **Pague no caixa** é o que menos ajuda (−1,1): o jogador simulado só paga com Fichas quando a dívida já é perigosa, e aí elas quase sempre fariam mais falta na loja.
