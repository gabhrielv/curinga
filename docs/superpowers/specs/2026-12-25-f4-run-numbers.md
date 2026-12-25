# Os números da run solo

Os números da [spec da run](2026-11-24-f4-run-design.md) foram acertados por simulação, até caberem nos alvos da §11 dela. Este documento diz como foram medidos, o que mudou e o que cada linha deu.

## Como foi medido

- **As lutas** (`backend/scripts/run_odds.py`): cada luta que a run pode pedir foi jogada até o fim pelas regras de verdade, com um bot em cada lugar e 0, 2, 4 e 6 cartas pedidas. São 1.000 partidas por linha no 21, 200 no poker e 40 no xadrez (100 nos bosses). Uma curva por jogo junta essas medidas em chances de vencer. No xadrez, o adversário pensa como no servidor: o Stockfish nas posições sem caos, a nossa busca no resto.
- **Quem joga:** estratégia básica no 21, de olho na aposta do rival; a Rocha no poker, que foi o melhor dos três estilos contra todos os rivais; a IA de clube no xadrez. Pede cartas com critério: só o que a vitória paga e, no boss, tudo o que o limite deixa. **Uma pessoa mais forte vence mais, e uma mais fraca, menos.**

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
