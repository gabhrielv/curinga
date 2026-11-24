# Cartas de caos — onda 1

**Status:** rascunho de 24/11/2026, para a aprovação do Gabhriel.
**Base:** o grill da F4 de 24/11/2026 (spec `2026-11-24-f4-run-design.md`, decisão 6); spec principal §5 e §7; spec F2 §4 (poker); spec F3 §4 (xadrez).

## 1. Intenção

O dono quer **pelo menos 30 cartas de caos por jogo** (~90). Hoje há 11 em jogo (4 do 21, 4 do poker, 3 do xadrez) e mais 3 do xadrez prontas no motor, fora do catálogo. A ordem escolhida:

1. **Esta onda:** cada jogo chega a **10 cartas** (30 no total), para a run já nascer variada.
2. A run (F4).
3. Ondas seguintes, por jogo, até 30.

Junto, esta onda define **a versão melhorada de cada carta** (a run melhora cartas no descanso, F4 §4.4).

### Objetivos
- 16 cartas novas (6 do 21, 6 do poker, 4 do xadrez) e as 3 do xadrez que esperam (Troca de papéis, Mutação, Metamorfose) em jogo, nas salas e na run.
- Cada carta com regra no motor, efeito na mesa, decisão dos bots, textos nas duas línguas e testes.
- A versão melhorada das 30.

### Não objetivos
- As ondas até 30 por jogo: cada uma terá a sua spec curta, com a lista para aprovar.
- O Draft no poker e no xadrez (continua só no 21, como hoje).
- Mudar as regras das cartas que já existem, fora a versão melhorada.

## 2. Princípios para todas as ondas

- **Cada jogo mantém a sua forma de caos.**
  - **21:** evento da mesa toda, sorteado pelo relógio e **anunciado uma rodada antes**; jogado da mão, vale pela regra `when_played` da carta.
  - **Poker:** carta pessoal, jogada na própria vez, **vale na hora, nesta mão, só para quem jogou** (a Mão invertida é a exceção, da mesa).
  - **Xadrez:** evento anunciado um lance antes; **o caos nunca cria posição ilegal** (regra de ouro da F3 §4.3).
- **Cada carta cabe numa frase.** Se a regra pede um parágrafo, ela fica para uma onda futura ou sai.
- **Funciona na sala e na run.** Na sala, várias pessoas e bots. Na run, o 21 é você contra o dealer, o poker é você contra 1 ou 2 bots, o xadrez é você contra a IA. Uma carta "da mesa toda" no 21 da run vale para você e para as regras do dealer.
- **Informação oculta:** uma carta que mostra algo escondido mostra só para quem tem direito, e o servidor filtra a `view` (como a Espiã e a Névoa).
- **Raridade por jogo, com 10 cartas:** 5 comuns, 4 raras e 1 lendária (pesos do sorteio 60/30/10, como hoje). As ondas seguintes mantêm algo perto de metade comum, um terço rara e o resto lendária.
- **Os bots entendem cada carta** que pode aparecer na mesa (as tabelas do 21, a avaliação do poker, a IA de caos do xadrez) e jogam as suas cartas por uma heurística curta, escrita na lista.

## 3. A versão melhorada

- Toda carta do catálogo tem uma versão melhorada, validada no boot (`ChaosCardDef` ganha a melhoria: duração, parâmetros ou um efeito a mais).
- **Só existe na run.** A carta melhorada é a que o jogador melhorou no descanso ou ganhou já melhorada; jogada da mão da run, vale a versão melhorada. O sorteio do relógio, as salas e os bots nunca usam a melhorada.
- Na mão, a carta melhorada mostra um "+" e o texto da melhoria.

## 4. 21 (de 4 para 10)

### 4.1 As que existem: só a melhoria
| Carta | Raridade | Melhorada (+) |
|---|---|---|
| Limite móvel | comum | Quem joga **escolhe** 19 ou 25. |
| Carta amaldiçoada | rara | Se o **dealer** recebe a carta amaldiçoada, quem jogou ganha 1 aposta extra. |
| Dealer bêbado | comum | Quem joga **escolhe** a variante (pede até 18 ou para no 15). |
| Seguro de estouro | rara | **2 usos** em vez de 1. |

### 4.2 Novas
| Carta (en) | Raridade | Dura | Efeito | Jogada da mão | Melhorada (+) | Bot |
|---|---|---|---|---|---|---|
| **Rodada de gala** (Gala Round) | comum | 1 | Nesta rodada, toda vitória paga o dobro (2:1; natural 3:1). | a mesa | 2 rodadas | Anunciada: aposta o dobro do normal. Joga da mão quando está atrás no placar. |
| **Bandeira branca** (White Flag) | comum | 3 | Rendição: com as 2 primeiras cartas, antes de pedir, você desiste da mão e recebe metade da aposta. | a mesa | Também depois de pedir. | Rende pela tabela de rendição da estratégia básica. Joga da mão quando lidera. |
| **Divisão livre** (Free Split) | comum | 2 | Divide quaisquer 2 primeiras cartas (mesmo diferentes) e divide de novo, até 4 mãos. | a mesa | O Ás dividido joga normal (pode pedir). | Divide pela tabela gerada para a regra. Não joga da mão. |
| **Carta virada** (Face Up) | rara | 1 | A carta escondida do dealer sai virada para cima. | só quem jogou a vê | 2 rodadas | Joga pela estratégia de informação completa. Joga da mão nas 3 últimas rodadas. |
| **Regra dos cinco** (Five-Card Rule) | rara | 2 | Uma mão com 5 cartas sem estourar vence na hora, 1:1. | a mesa | Paga 2:1. | Com 4 cartas e risco moderado, pede a 5ª pela tabela. Joga da mão quando está atrás. |
| **Curinga** (Joker) | lendária | 1 | A 1ª carta de cada jogador é um curinga: vale de 1 a 11, o que der o melhor total, com qualquer alvo. O dealer não recebe. | só quem jogou | 2 rodadas | Joga da mão com o placar apertado ou atrás. |

- **Pontos de regra novos:** o pagamento por resultado (`blackjack.payout`), as ações do jogador (rendição, divisão livre; `blackjack.player_abilities`, previsto na spec principal §7.1.4), a regra de vitória por número de cartas, a visibilidade da carta escondida, e o valor de uma carta (o curinga).
- **Incompatíveis:** nenhuma.

## 5. Poker (de 4 para 10)

### 5.1 As que existem: só a melhoria
| Carta | Raridade | Melhorada (+) |
|---|---|---|
| Coringa | rara | **Dois curingas:** escolhe duas cartas da mesa. |
| Mão invertida | rara | Vale nesta mão e na seguinte. |
| Carta espiã | comum | Vê as **duas** cartas do adversário. |
| Três cartas | comum | Vê as 2 próximas cartas do baralho e fica com uma. |

### 5.2 Novas (todas pessoais, nesta mão)
| Carta (en) | Raridade | Efeito | Melhorada (+) | Bot |
|---|---|---|---|---|
| **Troca** (Swap) | comum | Troca uma das suas cartas pela próxima do baralho; a outra fica. | Troca as duas. | Troca a carta mais fraca quando a mão está abaixo da sua faixa de jogo. |
| **Queima** (Burn) | comum | A próxima carta que iria para a mesa é descartada fechada, e sai a seguinte. | Queima as 2 próximas. | Joga quando a mesa está ajudando o adversário (pela avaliação de faixas). |
| **Mordaça** (Gag) | comum | Até o fim desta rodada de apostas, ninguém (nem você) pode aumentar: só passar, pagar ou desistir. | Vale até o fim da mão. | O Maníaco joga contra quem aumenta muito; os outros, quando estão atrás de fichas. |
| **Raio-X** (X-Ray) | rara | Você vê a próxima carta que vai sair na mesa. | Vê as 2 próximas. | Joga antes do turn e do river com a mão marginal. |
| **Rede** (Safety Net) | rara | Se você perder o showdown desta mão, metade do que você pôs no pote volta para você, antes da divisão. Desistir não ativa. | Volta 3/4. | Joga antes de um all-in que paga com a mão empatada pelas odds. |
| **Degrau** (Step Up) | lendária | No showdown, a sua combinação conta uma categoria acima (par vira dois pares, sequência vira flush…). Contra uma mão de verdade dessa categoria, a de verdade vence. | Ganha também os empates na categoria nova. | Joga quando chega ao river com a mão logo abaixo da do adversário pela leitura de faixas. |

- **Combinações:** Raio-X + Queima (ver a próxima e queimá-la) é intencional. Com Mão invertida, o Degrau sobe a sua mão, o que a piora.
- **Uma de cada tipo por mão**, como hoje. Bots e A Rocha seguem a regra da F2: a Rocha nunca joga as cartas de quem está ausente.
- **Fichas se conservam:** nenhuma carta cria fichas. A Rede só tira do pote o que a pessoa pôs.

## 6. Xadrez (de 3 para 10)

### 6.1 As que existem e as que voltam: só a melhoria
| Carta | Raridade | Situação | Melhorada (+) |
|---|---|---|---|
| Lava | comum | em jogo | 6 casas em vez de 4. |
| Gelo | comum | em jogo | 6 casas em vez de 4. |
| Névoa | rara | em jogo | Dura 2 turnos. |
| **Troca de papéis** | rara | volta (no motor, fora do catálogo) | Dura 5 turnos. |
| **Mutação** | comum | volta | Dura 10 turnos. |
| **Metamorfose** | rara | volta | 4 ofertas em vez de 3. |

As três que voltam usam as regras de 08/10/2026 (F3 §4.6 e §4.8, no histórico, já no motor com testes). Falta a parte da mesa: o Chanceler e o Arcebispo, a folha da Metamorfose, os selos de transformação e de enxerto, e as opções da Mutação na folha de promoção (F3 §14). O plano confere se a IA de caos já as entende e completa o que faltar.

### 6.2 Novas
| Carta (en) | Raridade | Dura | Efeito | Jogada da mão | Melhorada (+) |
|---|---|---|---|---|---|
| **Muralha** (Wall) | comum | 3 | 2 casas vazias perto da luta viram muralha: nenhuma peça entra nem atravessa; o cavalo salta por cima. | simétrica | 3 casas. |
| **Escudo** (Shield) | comum | 2 | A próxima peça que você mover fica blindada: não pode ser capturada. | sorteada, a próxima de cada um; jogada, só a do dono | Dura 3 turnos. |
| **Coroação** (Coronation) | rara | 3 | O peão promove ao terminar o lance na 6ª fileira (3ª para as pretas). | simétrica | 5ª fileira (4ª). |
| **Pressa** (Haste) | lendária | 1 | Dois lances seguidos na sua vez; o 2º não captura nem dá xeque. Se o 1º dá xeque, não há 2º. | sorteada, os dois; jogada, só o dono | O 2º lance pode capturar. |

- **Regra de ouro:** a Muralha cai como a Lava e o Gelo (perto da luta, F3 §4.4) e nunca numa casa que deixaria quem joga sem lance legal. O Escudo não impede um xeque de ser resolvido de outra forma (fugir ou bloquear); capturar a peça blindada é que não vale.
- **Incompatíveis:** Lava × Gelo (hoje), Muralha × Lava, Muralha × Gelo (um terreno por vez); Troca de papéis × Metamorfose (hoje).
- **A IA de caos** entende as quatro (a Muralha no gerador de lances, o Escudo nas capturas, a Coroação na promoção, a Pressa na busca de dois lances). A IA não tem mão contra um humano (F3), então as novas chegam a ela só pelo sorteio.

## 7. Como se constrói

- **Motor:** cada carta no `events.py` do seu jogo, com os pontos de regra novos; a melhoria no `ChaosCardDef`; o catálogo cresce (`app/engine/catalog.py`). Muda o que a mesma seed produz, então **`RULES_VERSION` sobe para 8**.
- **Bots:** a heurística da lista para jogar cada carta; o 21 gera as tabelas das regras novas (rendição, divisão livre, regra dos cinco, carta virada, curinga); a avaliação do poker entende Degrau e Rede; a IA do xadrez entende as quatro novas.
- **Mesas:** cada carta ganha o seu efeito na mesa do motor (celular e desktop; no desktop o 21 é a mesa DOM). **Mockups com cara de motor antes do código**, pelo procedimento de UI do dono, carta a carta ou em grupos por jogo.
- **Salas:** as cartas novas entram no catálogo de todos. No 21, a lista de "Escolhidas a dedo" ganha as 6 novas (10 caixas ainda cabem na tela; acima disso, as ondas futuras redesenham a escolha).
- **F4:** a relíquia **Ás na manga** passa a ser "cada luta de poker começa com uma Troca extra na mão, que vale só nela" (rara), para não repetir a Troca.
- **i18n:** nome, regra, regra melhorada e textos de anúncio nas duas línguas.
- **Ordem sugerida para o plano:** um jogo por vez, motor e bots primeiro, mesa depois; o xadrez começa pelas três que voltam (só mesa).

## 8. Testes
- Cada carta: a regra (incluindo as bordas da lista: rendição só antes de pedir, Pressa sem 2º lance depois de xeque, Rede sem ativar ao desistir), a melhoria, a incompatibilidade e a visão (nada escondido vaza: Carta virada só para quem jogou, Raio-X só para quem jogou).
- Cada carta entra em `test_every_room_setting.py` (sorteada e jogada da mão, partidas inteiras com bots).
- Propriedade do xadrez: nenhuma posição ilegal com as cartas novas, sobre muitas seeds.
- Poker: as fichas se conservam em toda mão, com qualquer combinação de cartas.
- E2E: uma carta nova de cada jogo jogada da mão na mesa do celular.

## 9. Critérios de aceite
1. 10 cartas por jogo no catálogo, sorteáveis e jogáveis da mão nas salas.
2. Cada carta com o seu efeito na mesa aprovado pelo dono nos mockups.
3. Bots e IA jogando partidas inteiras com todas as cartas sem travar a mesa.
4. A versão melhorada de cada uma pronta para a run (testada no motor; a run a usa na F4).
5. Todos os checks do CLAUDE.md verdes.

## 10. Chamadas minhas (o dono pode trocar)
- As 16 cartas novas, os nomes, as raridades e as melhorias.
- 5 comuns, 4 raras e 1 lendária por jogo.
- A melhoria só na run.
- A mudança do Ás na manga.
