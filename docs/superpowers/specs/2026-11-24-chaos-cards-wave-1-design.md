# Cartas de caos — onda 1

**Status:** aprovada em 24/11/2026. **Revisada em 03/12/2026** (§11: cartas coerentes e individuais), no grill da mesa do poker.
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

> *Revisado em 03/12/2026 (§11.1):* duas regras novas valem para todas as ondas e passam na frente do primeiro item acima. **Coerência:** uma carta é jogada na decisão que ela afeta, depois de quem joga ver as próprias cartas. **Individual:** no poker e no 21, toda carta é de quem a joga e age por ele; as exceções coletivas são poucas e estão na lista. O 21 deixa de ter eventos da mesa sorteados pelo relógio e anunciados uma rodada antes.

## 3. A versão melhorada

- Toda carta do catálogo tem uma versão melhorada, validada no boot (`ChaosCardDef` ganha a melhoria: duração, parâmetros ou um efeito a mais).
- **Só existe na run.** A carta melhorada é a que o jogador melhorou no descanso ou ganhou já melhorada; jogada da mão da run, vale a versão melhorada. O sorteio do relógio, as salas e os bots nunca usam a melhorada.
- Na mão, a carta melhorada mostra um "+" e o texto da melhoria.

## 4. 21 (de 4 para 10)

> *Revisado em 03/12 e 23/12/2026:* as regras, as raridades, as melhorias e os bots desta seção são substituídos pela §11.2 a partir da versão de regras 10. Fica daqui só a lista das cartas; as tabelas valem até a versão 9.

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

> *Revisado em 03/12/2026:* a Mordaça, o momento do Coringa e as heurísticas dos bots mudaram (§11.3). O resto desta seção vale como está.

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

- **Motor:** cada carta no `events.py` do seu jogo, com os pontos de regra novos; a melhoria no `ChaosCardDef`; o catálogo cresce (`app/engine/catalog.py`). Muda o que a mesma seed produz, então **`RULES_VERSION` sobe para 8**. *Revisado em 03/12:* cada jogo entra no catálogo das salas com a sua versão: o 21 entrou com a 8 (#162), o poker entra com a 9 (já com a §11.3), as regras novas do 21 (§11.2) sobem para a 10.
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

## 11. Revisão de 03/12/2026: cartas coerentes e individuais

No grill da mesa do poker, o dono pediu que as cartas ajudem a **estratégia** de quem joga, pessoa ou bot, e não a sorte: *"não é só jogar quando ajuda, mas sim ser coerente"*. Ficam decididos:

### 11.1 Princípios (todas as ondas)
- **Coerência:** uma carta é jogada **na decisão que ela afeta**, depois de quem joga ver as próprias cartas. Exemplo do dono: a Mordaça é escolhida junto com a aposta, e não antes dela.
- **Individual:** no poker e no 21, **toda carta é de quem a joga e age por ele**, nesta mão. As exceções coletivas são as da lista: Mão invertida (poker), Dealer bêbado, Carta amaldiçoada e, desde 23/12/2026, Limite móvel (21). O xadrez tem as suas, pela natureza do jogo (terrenos e regras simétricas).
- **Sem sorteio dentro da carta:** quando uma carta tem variantes, quem joga escolhe (Limite móvel, Dealer bêbado). Sortear a variante seria sorte.
- **Os bots seguem a mesma regra:** jogam pela própria mão e pela mesa que veem, nunca por acaso. A heurística de cada carta diz qual leitura da mão a dispara.
- **Xadrez:** já é coerente (a carta é jogada na sua vez, antes do lance, com o tabuleiro à vista, e anunciada um lance antes para o adversário poder responder). Nada muda.

### 11.2 21: as dez cartas na sua vez
**Quando:** toda carta do 21 é jogada **na sua vez** (fase de jogo, a mão que está agindo), depois de ver as suas cartas e a carta aberta do dealer. Nenhuma é jogada entre as rodadas, nenhuma é anunciada, e todas podem ser jogadas na última rodada (agem na hora). Um natural não tem vez.

| Carta | Raridade | Efeito, jogada na sua vez | Melhorada (+) | Bot |
|---|---|---|---|---|
| **Limite móvel** | rara | **Coletiva:** você escolhe 19 ou 25 como o limite da mesa toda nesta rodada, dealer incluído (ele para em limite − 4: 15 ou 21). Toda mão da mesa passa a contar por ele na hora, também as que já pararam: com 19, um 20 parado sem Ás estoura, e numa mão com Ás ele passa a valer 1 (Ás + 9 vira 10, e um blackjack feito vira 11). | Escolhe qualquer limite de 19 a 25. | 19 com até 19 na mão, quando outra cadeira já parou com 20 ou 21 ou o dealer mostra carta de valor 10; 25 com 12 a 16 contra carta alta do dealer. |
| **Carta amaldiçoada** | comum | **Coletiva:** uma carta secreta do sapato fica marcada por 3 rodadas; quem a recebe paga 1 aposta extra no acerto daquela mão. Se o dealer a recebe, nada acontece. | Se o dealer a recebe, quem jogou ganha 1 aposta extra. | Joga quando lidera o placar (a marca pesa mais para quem aposta alto). |
| **Dealer bêbado** | comum | **Coletiva:** você escolhe a regra do dealer nesta rodada, para a mesa toda: "pede até 18" ou "para no 15". | Vale nesta rodada e na seguinte. | "Para no 15" com mão fraca contra carta alta do dealer; "pede até 18" parado em 18 a 20. |
| **Seguro de estouro** | rara | A carta é o próprio uso: quando uma carta estoura a sua mão, a barra oferece o Seguro, e jogá-lo descarta essa última carta. | Vale duas vezes nesta mão. | Usa sempre que estoura. |
| **Rodada de gala** | comum | Se esta sua mão vence, paga 2:1. | Paga 3:1. | Joga com 19 ou 20, ou com 11 antes de dobrar, contra carta fraca do dealer. |
| **Bandeira branca** | comum | Com as 2 primeiras cartas, antes de pedir: você desiste desta mão e recebe metade da aposta. | Também depois de pedir. | Rende pela tabela de rendição da estratégia básica. |
| **Divisão livre** | comum | Com as 2 primeiras cartas, mesmo diferentes: você as divide em duas mãos, cada uma com a aposta; nesta mão, as novas podem se dividir de novo livremente, até 4 mãos. | O Ás dividido joga normal (pode pedir). | Divide pela tabela gerada para a regra. |
| **Carta virada** | rara | A carta escondida do dealer aparece só para você, até o dealer virá-la. | Mostra também a próxima carta do sapato, só para você. | Joga quando a decisão da tabela é apertada (12 a 16 contra 7 a Ás) e segue a estratégia de informação completa. |
| **Regra dos cinco** | rara | A qualquer momento da sua vez: se esta mão chega a 5 cartas sem estourar, vence na hora, 1:1. | Paga 2:1. | Joga com 4 cartas e risco moderado, e pede a 5ª pela tabela. |
| **Curinga** | lendária | A próxima carta que você receber nesta mão é um curinga: vale de 1 a 11, o que der o melhor total. | As duas próximas. | Joga antes de pedir com total de 10 ou mais. |

**Regras fechadas no grill de 23/12/2026** (valem sobre a tabela):
- **Várias cartas por vez:** na sua vez você joga quantas quiser, sem gastar a vez, mas nunca duas do mesmo tipo na mesma rodada.
- **Mão dividida:** Rodada de gala, Regra dos cinco e Curinga perguntam para qual mão valem.
  - Gala: qualquer mão sua viva (que não estourou nem rendeu), mesmo uma que já parou.
  - Cinco e Curinga: só as mãos que ainda recebem cartas (a da vez e as que esperam).
  - A Carta virada vale para todas as suas mãos, e o Seguro, para a que estourou. Se só uma mão pode receber a carta, não há pergunta.
- **Limite móvel:** um por rodada na mesa. O 19 só é oferecido se a mão em jogo de quem joga tem até 19, e a carta não é jogável depois de um estouro. Uma mão que já estourou continua fora com o 25, uma mão parada não reabre, e o Seguro não salva uma mão parada que o limite derrubou. O limite não cria blackjack novo: ele se decide na distribuição, com 21. Com o limite trocado nenhuma mão paga como blackjack: no 25, um blackjack feito conta 21 e paga 1:1.
- **Dealer bêbado:** um por rodada na mesa; depois dele, os outros ficam apagados até a próxima. Com o Limite móvel na mesma rodada, vale a parada do Dealer bêbado.
- **Carta amaldiçoada:** a marca cai numa das próximas 15 cartas do sapato, a partir da próxima carta dada, e esta rodada conta como a 1ª das 3. Só uma maldição por vez na mesa.
- **Bandeira branca e Divisão livre:** jogar a carta já é a ação. Depois da Divisão livre, na mesma rodada, Dividir separa quaisquer duas cartas, até 4 mãos, sem outra carta.
- **Rodada de gala:** dobra o que a mão escolhida ganhar, também a vitória da Regra dos cinco.
- **Seguro de estouro:** só no estouro; sai o uso com três ou mais cartas sem estourar.
- **Raridades do 21:** 5 comuns (Dealer bêbado, Rodada de gala, Bandeira branca, Divisão livre, Carta amaldiçoada), 4 raras (Limite móvel, Seguro de estouro, Carta virada, Regra dos cinco) e 1 lendária (Curinga). A Carta amaldiçoada passa a comum para sair mais: de 7,5% (30 de 400) para 14% (60 de 430) de cada carta entregue a uma mão vazia.

**De onde vêm as cartas (salas):** o relógio de caos sai do 21, como saiu do poker em 20/10. Cada jogador, bots inclusive, recebe cartas na mão durante a partida (1 no começo da 2ª rodada e mais 1 a cada 3 rodadas, enquanto a mão tiver menos de 2), sorteadas por raridade entre as cartas da sala: o catálogo inteiro em "Aleatórias" e "Draft", as marcadas em "Escolhidas a dedo", nenhuma em "Desligadas". O Draft continua: o vencedor leva a carta posta em jogo no terço do meio. A mão continua vivendo na série da sala, com no máximo 3 cartas e o descarte da 4ª (spec principal §5.5).

**Na run:** cada jogador terá **um deck por jogo**, montado ao longo da run com cartas das lojas e das vitórias sobre elites (minibosses) e bosses. Isso revisa a F4 (a mão única de até 3 cartas de qualquer jogo). O tamanho do deck e como uma luta tira cartas dele ficam para o grill do plano da F4.

**A mesa do 21** muda junto (celular primeiro; o desktop segue com a mesa DOM, só na função). Fechado no mesmo grill, a mostrar no mockup:
- **Minha mão de caos:** as cartas ficam **viradas para cima no feltro**, ao lado do saldo, uma sob a outra com as figuras à vista (cerca de 45 px de largura no celular), e acendem em menta na minha vez. Um toque as abre **a qualquer momento da partida**, também na vez dos outros: ficam lado a lado (cerca de 100 px cada), sem cobrir a minha mão. Um toque numa carta a põe à esquerda, do mesmo tamanho, e, ao lado, a regra inteira em texto de leitura (17 px no celular), com Guardar / Jogar na minha vez ou só Voltar, e o motivo quando ela não pode ser jogada.
- **Fichas da aposta:** enquanto as apostas estão abertas, as fichas da bandeja ficam claras, com os números nítidos: têm luz própria (estão no couro, fora do cone da luz) e a vinheta da imagem some da faixa de baixo da tela. Sem aro nem borda em volta delas.
- **Ler as cartas em jogo:** um toque no cartucho lê a regra coletiva ativa; na etiqueta de um jogador com marca, a carta que ele jogou; na carta do Draft, o prêmio.
- **Escolha da mão:** as mãos que podem receber a carta acendem e as outras escurecem; o painel pergunta "Para qual mão?" com uma placa por mão, e vale tocar na mão ou na placa.
- **Onde o efeito aparece:** carta individual marca só a mão e o círculo de quem jogou. O feltro reimpresso, o mostrador do limite e os objetos junto ao sapato ficam para as coletivas.
- **Carta de outro jogador:** sobe ao palco por cerca de 1 s com quem a joga e voa até a mão dele; enquanto o efeito dura, a etiqueta leva uma figura pequena em menta. A Carta virada mostra que foi jogada, nunca a carta vista.
- **Cartucho:** a regra coletiva ativa e quem a jogou; uma carta individual aparece nele por cerca de 3 s; sai o "Na próxima".
- **Carta nova (rodadas 2, 5, 8):** antes das apostas o sapato solta uma para cada um; a minha vira no palco por cerca de 1 s e vai para a pilha.
- **Bandeira branca:** sai a placa Render; o sinal do cassino (a linha atrás da aposta) fica como atalho de quem tem a carta.

### 11.3 Poker
- **Mordaça:** deixa de ser jogada sozinha e vai **junto com a sua aposta, aumento ou pagamento** ("Apostar 120 e travar", "Pagar 40 e travar"). O valor da mesa depois da sua ação vira o teto até o fim desta rodada de apostas: ninguém aumenta acima dele; os outros pagam ou desistem. **Melhorada:** o teto vale até o fim da mão, e nas rodadas seguintes ninguém aposta nem aumenta acima dele. **Bot:** trava quando aposta ou paga com uma mão boa, mas não a melhor pela leitura de faixas (quer o showdown sem enfrentar um novo aumento).
- **Coringa:** só pode ser jogado **do flop em diante**, escolhendo a carta da mesa na hora. Sai a escolha adiada do Coringa jogado antes do flop (`choose_wild` e a fase `choosing`, spec F2 §3.5 e §4). **Bot:** joga quando o melhor curinga sobe a sua mão pelo menos uma categoria.
- **Mão invertida:** continua coletiva, como hoje (já é coerente: quem joga já viu a mão). **Bot:** joga quando a sua mão está abaixo de um par na leitura de faixas.
- **Carta espiã e Três cartas:** as regras ficam. **Bots:** a Espiã diante de um aumento, com mão marginal; Três cartas no pré-flop com mão fora da sua faixa de jogo. Sai o sorteio de 40% por vez da spec F2: o bot joga quando a leitura da mão manda.
- **Troca, Queima, Raio-X, Rede, Degrau:** como na §5.2.

### 11.4 Testes a mais
- **Coerência no motor:** nenhuma carta do 21 é jogável fora da vez de quem joga, nem na fase de apostas; o Coringa nunca é jogável antes do flop; a Mordaça só sai junto com uma aposta, um aumento ou um pagamento.
- **Individual:** uma carta individual nunca muda o resultado de outra cadeira; as coletivas mudam o da mesa toda, como a lista diz. Com o Limite móvel em 19, toda mão parada acima dele estoura, inclusive outra mão de quem jogou, e um blackjack feito conta 11.
- **Bots:** com cada carta na mão, o bot a joga quando a sua leitura manda e nunca fora dela, sobre muitas seeds.

### 11.5 Chamadas minhas nesta revisão (o dono pode trocar)
- A melhorada nova da Rodada de gala (3:1), da Carta virada (a próxima carta do sapato), do Seguro (duas vezes na mão), do Limite móvel (qualquer limite de 19 a 25) e do Dealer bêbado (duas rodadas), e as heurísticas dos bots.
- O ritmo das cartas nas salas do 21 (1 na 2ª rodada e mais 1 a cada 3, enquanto a mão tiver menos de 2), como no poker.
- As versões: o poker com a 9, o 21 novo com a 10.
