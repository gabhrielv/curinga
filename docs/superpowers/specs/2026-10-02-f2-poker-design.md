# Curinga F2: poker (Texas Hold'em) com caos, bots fortes e a mesa do motor

- **Data:** 02/10/2026
- **Status:** aprovada (07/10/2026); revista em 20/10/2026 (o caos pessoal e a mesa do mockup `poker-motor`, decisões 9 a 20)
- **Spec principal:** `docs/superpowers/specs/2026-09-29-curinga-design.md` (§7.2 resume o poker; esta spec traz os números finos)
- **Design visual:** `DESIGN.md` e `docs/superpowers/specs/2026-10-01-salle-privee-design.md`
- **Mesa do motor (19–20/10/2026):** o mockup `.superpowers/brainstorm/poker-motor/`, jogado pelo dono em três rodadas e aprovado em 20/10/2026, e o contrato de direção `.impeccable/surfaces/frontend-src-games-poker.md` (§7). A pasta é ignorada pelo git; esta spec descreve o que foi aprovado. A mesa oval e a mesa em movimento (`2026-10-07-poker-table-motion-design.md`) saem do poker quando a mesa do motor entrar.

## 1. Objetivo

Jogar poker com os amigos numa sala por link, com bots que dão trabalho e cartas de caos, no visual da Salle Privée. A F2 também troca o gatilho de todos os eventos (poker e 21) por um gatilho aleatório, para que o próximo evento não seja previsível.

**Revisão de 20/10/2026.** O poker deixa o caos anunciado: **cada jogador tem as suas cartas**, joga na própria vez e a carta vale **na hora, nesta mão, só para quem jogou** (menos a Mão invertida, que vale para a mesa). Nada é anunciado antes, então ninguém foge de um evento desistindo no small blind. *Blinds dobram* sai e entra **Três cartas**. A mesa vira a **mesa do motor** do mockup `poker-motor` (WebGL, uma lâmpada sobre o feltro, cartas e fichas de verdade).

## 2. Decisões tomadas nesta conversa

| # | Pergunta | Decisão |
|---|---|---|
| 1 | Duração da partida | O dono escolhe o limite de mãos (sem limite, 30 ou 50) e a velocidade das blinds (lenta, normal, turbo). |
| 2 | Eventos do poker | Os quatro da spec principal, sem novos. |
| 3 | Mesa no celular | Mesa oval clássica (opção A do mockup). |
| 4 | Abordagem (o caos, substituído pela 15) | Poker como segundo motor ao lado do 21, reaproveitando o núcleo de caos sem mudanças; avaliador de mãos por força bruta. |
| 5 | Gatilhos (no poker, substituída pela 15) | **Todos aleatórios, nos dois jogos**, com rampa de 10% + 10% por turno (opção B, ~1 evento a cada 4 turnos). |
| 6 | Bots | Mais difíceis: faixas de mãos, odds do pote, posição, push-or-fold, tamanhos e blefes balanceados, estatísticas públicas da mesa. |
| 7 | Cartas jogadas | Podem ser jogadas **a qualquer momento da mão** e valem na mão seguinte (refina o "entre mãos" da spec principal). |
| 8 | Showdown | Todas as mãos que chegam ao showdown abrem; não existe esconder a mão (muck). |
| 9 | Mesa (19/10, substitui a 3 e a mesa oval) | A **mesa do motor** (§7): WebGL com câmera 3/4 ortográfica, composição "O poço de luz" (sala escura, a mesa numa poça de luz de uma lâmpada que se inclina devagar para quem age), feltro verde, couro bordô, jacarandá. **Sem mesa plana**: sem GPU, o mesmo WebGL roda em software num modo leve. |
| 10 | Luz (19/10) | **Calma e nítida:** a lâmpada não balança, sem névoa animada, sem clarão de tela; o brilho é só um filete na borda. A força dos efeitos vem do movimento, do som e da matéria. |
| 11 | Efeitos (19/10) | **Matéria e luz:** folha de ouro em vez de confete, letras de latão fundido, holofote na vitória, lâmpada que esfria na derrota. A base serve depois ao 21. |
| 12 | Escada (19–20/10) | **A mão dá a assinatura, o pote dá o volume** (§7.6). Showdown com suspense, chafariz de fichas com o saldo subindo, impacto em cada ação, flop que bate carta a carta, sequência de vitórias que cresce. |
| 13 | Celular (19–20/10) | **A tela inteira é a mesa:** feltro de ponta a ponta, o couro como moldura, 2 cadeiras em cada lado comprido e 1 no topo. |
| 14 | Cartas (19/10, substitui a 2) | **Três cartas** entra no lugar de *Blinds dobram*: quem joga recebe uma 3ª carta e joga com as 3 até o fim. |
| 15 | Caos (20/10, substitui a 7) | **Sem anúncio e pessoal:** a mesa não sorteia evento no poker; toda carta vem da mão de alguém, vale na hora, nesta mão, e só para quem jogou (Mão invertida vale para a mesa). |
| 16 | Mão de caos (20/10) | **Como no mockup:** cada jogador recebe 1 carta na 3ª mão e mais 1 a cada 4 mãos, segura no máximo 2. **Sem Draft no poker.** Eventos só ligados ou desligados. |
| 17 | Coringa (20/10) | **Escolhível:** quem joga escolhe qual carta da mesa vira o seu curinga; antes do flop, escolhe entre as cartas do flop quando ele sai. *Revisado em 03/12/2026:* só do flop em diante, escolhendo na hora (spec da onda 1 §11.3). |
| 18 | Espiã (20/10) | **Escolhível:** quem joga escolhe quem espiar; com um adversário só na mão, vai direto nele. |
| 19 | Fichas (20/10) | **Só fichas de argila**, a de 500 amarela; sem placas de madrepérola. |
| 20 | Leitura da mão (20/10) | O nome da minha mão só aparece **no resultado**, depois do showdown; durante a mão, nada. |

## 3. Regras e números

### 3.1 Configuração da sala
| Campo | Valores | Padrão |
|---|---|---|
| Cadeiras | 2 a 6 | 4 |
| Fichas iniciais | 1000 ou 2000 | 1000 |
| Limite de mãos | sem limite, 30, 50 | 30 |
| Velocidade das blinds | lenta (sobe a cada 15 mãos), normal (10), turbo (5) | normal |
| Eventos | ligados ou desligados (decisão 16) | ligados |
| Completar com bots | sim/não | sim |

### 3.2 Blinds
Níveis: 10/20 → 15/30 → 25/50 → 50/100 → 75/150 → 100/200 → 150/300 → 200/400 → 300/600 → 400/800 → 600/1200 → 800/1600 → 1000/2000, e daí em diante cada nível dobra o anterior. Sem ante. O nível sobe no começo da mão seguinte à última mão do nível. (*Blinds dobram* saiu na revisão de 20/10.)

### 3.3 A mão (padrão de torneio, com as simplificações marcadas)
- **Botão:** a primeira posição é sorteada no fluxo `deck`, antes do primeiro embaralhamento. Depois ele passa ao próximo jogador ainda na partida. **Simplificação:** não existe "botão morto"; o small blind e o big blind são sempre os dois jogadores seguintes ao botão.
- **Heads-up:** o botão paga o small blind, age primeiro antes do flop e por último depois dele.
- **Blind curto:** quem não tem fichas para o blind inteiro coloca o que tem e fica all-in.
- **No-Limit:** a aposta mínima é 1 big blind. O aumento mínimo é igual ao último aumento da rodada (no mínimo 1 big blind). Um all-in menor que um aumento completo **não reabre** a ação para quem já agiu naquela rodada; mas, como na regra de torneio (TDA), se os all-ins curtos que essa pessoa enfrenta desde que agiu **somam** pelo menos um aumento completo, ela pode aumentar de novo. Um big blind curto vai all-in com o que tem, e os outros continuam pagando o big blind cheio.
- **Rodadas:** pré-flop, flop (3 cartas), turn, river. Se todos menos um desistem, ele leva o pote sem mostrar. Se todos os que restam estão all-in (ou só um ainda tem fichas), as cartas comunitárias que faltam saem direto.
- **Potes:** potes laterais em camadas pelo valor investido de cada um. Uma aposta não paga volta para quem apostou. Em empate, o pote é dividido em partes iguais e as fichas ímpares vão ao primeiro vencedor à esquerda do botão.
- **Showdown:** as mãos de todos os que ainda estão na mão abrem ao mesmo tempo. Cada jogador usa a melhor combinação de 5 entre as suas 2 cartas (3, com Três cartas) e as 5 da mesa.
- **Eliminação:** quem termina a mão com 0 fichas está fora da partida e fica na mesa assistindo (visão pública).

### 3.4 Tempo, desconexão e fim
- **30 s por decisão.** No timeout: passa, se puder; senão, desiste (ação `timeout`, gravada no log).
- **Desconexão** (spec principal §6): enquanto a cadeira está reservada, cada decisão vence pelo timeout. Depois de 90 s, **A Rocha** (§5) assume a cadeira até o humano voltar.
- **Fim:** quando um jogador tem todas as fichas, ou ao terminar a última mão do limite. Vence quem tem mais fichas; empatados vencem juntos.

### 3.5 Caos dentro da partida

> **Revisto em 20/10/2026** (decisões 15 a 18). No poker não há relógio de caos, anúncio nem fronteira entre mãos: o caos vem da mão de cada jogador e vale na hora.

- **A mão de caos (como no mockup).** Sem Draft no poker; as cartas não passam de uma partida para a revanche.
  - Cada jogador ainda na partida (humano ou bot) recebe **1 carta na 3ª mão** e mais 1 a cada 4 mãos (7ª, 11ª, 15ª…), no começo da mão, antes das blinds. A mão segura **no máximo 2**; quem já tem 2 não recebe (e não gasta sorteio). O mockup sorteava a 1ª mão entre a 3ª e a 5ª e as cartas com o mesmo peso; a spec fixa a 3ª mão e o peso por raridade.
  - As cartas saem do fluxo `draft`, ponderadas por raridade (60/30, comum/rara), primeiro para a cadeira depois do botão **da mão que começa**.
  - A mão de caos do poker não tem limite de cartas ativas nem fila: as cartas não passam pelo agendador (gatilho `never`, pool vazio).
  - **Eventos desligados:** ninguém recebe carta.
  - Os outros veem só o verso (quantas cartas cada um tem), nunca quais.
- **Jogar carta** (`play_card`): **na própria vez**, antes de apostar, sem gastar a vez, por quem ainda está na mão (não desistiu, não está all-in). A carta vale **na hora, nesta mão**, e acaba no fim da mão.
  - Um jogador pode jogar mais de uma carta na mesma mão, mas **não duas do mesmo tipo** (dois Coringas, por exemplo). Jogar uma carta **reinicia os 30 s** da vez (como hoje).
  - **Mão invertida** vale uma vez por mão (é da mesa). **Coringa × Mão invertida** não valem juntos: com qualquer Coringa jogado na mão (escolhido, pendente ou de quem já desistiu) não se joga Mão invertida, e vice-versa.
  - Com limite de mãos, joga-se carta também na última mão (ela vale na hora).
  - Fora dessas regras: `CARD_NOT_PLAYABLE`.
- **Escolhas.** O Coringa e a Espiã pedem uma escolha a quem jogou (§4). A escolha vai **junto com a carta** (`play_card`), dentro dos 30 s da vez; se a vez acaba antes, vale o timeout da vez e a carta não sai da mão. A única escolha separada é a do **Coringa jogado antes do flop** (`choose_wild`, quando o flop sai), com 30 s próprios e, no timeout, o motor escolhe por ele (§4). *Revisado em 03/12/2026:* o Coringa passa a ser jogável só do flop em diante, e essa escolha separada sai (spec da onda 1 §11.3). Os bots escolhem na hora.

## 4. Eventos do poker

> **Revisto em 20/10/2026.** As quatro cartas abaixo, todas pessoais (menos a Mão invertida), todas valendo só na mão em que são jogadas. *Blinds dobram* sai do motor (a carta, o ponto de regra `poker.blinds` e `blinds.doubled` na visão).

| Evento (`id`) | Raridade | Para quem | Efeito |
|---|---|---|---|
| **Coringa** (`poker.wild_card`) | rara | só quem jogou | Quem joga **escolhe uma carta da mesa**, que vira o seu curinga: vale **qualquer carta, só para ele**. Antes do flop, a escolha fica para quando o flop sai, entre as 3 cartas dele. Dois jogadores podem escolher a mesma carta. Existe **quina** (cinco iguais), acima do straight flush. Todos veem qual carta é o curinga de quem. |
| **Mão invertida** (`poker.inverted_hand`) | rara | a mesa | Daqui até o fim da mão, cada jogador continua usando a sua melhor combinação de 5 pela avaliação normal; no showdown, **cada pote** (laterais inclusos) vai para a combinação **mais fraca** entre as elegíveis. Se todos menos um desistem, quem sobrou leva normalmente. |
| **Carta espiã** (`poker.spy_card`) | comum | só quem jogou | Quem joga **escolhe um adversário ainda na mão** (com um só, vai direto nele) e vê **uma** das cartas dele, sorteada no fluxo `secret`. Todos veem "X espiou Y"; só o espião vê a carta. |
| **Três cartas** (`poker.three_cards`) | comum | só quem jogou | Quem joga recebe **na hora uma 3ª carta fechada** (a próxima do baralho) e joga com as 3 até o fim: a melhor combinação de 5 entre as suas 3 e as da mesa. Todos veem que ele tem 3 cartas. |

- **Coringa antes do flop:** quando o flop sai (também num all-in, antes de a mesa correr), a mão para numa fase de escolha: cada dono de Coringa pendente ainda na mão escolhe uma das 3 cartas do flop, em ordem a partir do botão; só então a mão segue. Se ele desistiu antes, o Coringa se perde. **No timeout** (30 s), o motor fica com a carta que dá a **melhor mão** a ele (desempate: a primeira do flop).
- **Escolha dos bots e da Rocha** (que assume uma cadeira ausente): o Coringa vai para a carta que dá a melhor mão (desempate: a primeira da mesa, ou do flop); a Espiã, para o adversário que **pôs mais fichas** na mão (desempate: maior pilha, depois a primeira cadeira depois do espião). **A Rocha não joga as cartas de quem está ausente**: só faz a escolha de um Coringa que a própria pessoa jogou antes de sair.
- **Avaliação:** cada jogador é avaliado com o **seu** curinga (ou nenhum). Mão invertida inverte a ordem de todos.
- **Pontos de regra do poker:** `poker.showdown_order` (`high` ou `low`); `poker.blinds` e `poker.wild_board_index` saem. O curinga por cadeira, a 3ª carta e as espiãs ficam no estado da mão, não em pontos de regra.
- **`rules_version` 6:** as cartas pessoais mudam o que a mesma seed e as mesmas ações produzem.

## 5. Gatilho aleatório (poker e 21)

> **Revisto em 20/10/2026:** o poker **sai do relógio de caos** (decisão 15); nenhuma carta do poker é sorteada pela mesa. O relógio continua valendo para o 21, como abaixo.

- Novo tipo de gatilho **`random`** no agendador compartilhado. **Todas as cartas dos dois jogos passam a usar `random`**, inclusive as quatro do 21 (o *Dealer bêbado* deixa de disparar quando alguém estoura). O tipo `on_fact` continua existindo no agendador para usos futuros (bosses da run), sem nenhuma carta usando.
- **Relógio de caos:** a cada fronteira, a chance de anunciar um evento é `p = min(1, 0,10 + 0,10 × (k − 1))`, onde *k* é o número de fronteiras desde o último anúncio sorteado (ou desde o início da partida). Ou seja: 10%, 20%, 30%… até 100% na 10ª fronteira sem anúncio.
  - O sorteio usa o fluxo público `events`; a mesma seed reproduz tudo.
  - Se a rolagem acerta, sai **1 carta** do pool, ponderada por raridade (60/30/10), excluindo as ativas, anunciadas, na fila e as incompatíveis. Se nenhuma for elegível, não há anúncio e *k* continua subindo.
  - Cartas **jogadas da mão** não contam como anúncio sorteado: não zeram o relógio nem ocupam o "1 anúncio por fronteira".
- **Frequência esperada** (simulação do relógio, 20 mil partidas, sem contar as exclusões; entre parênteses, 80% das partidas):

  | Partida | Anúncios |
  |---|---|
  | 21 · 10 rodadas | 2,2 (1–3) |
  | 21 · 15 rodadas | 3,6 (2–5) |
  | 21 · 20 rodadas | 4,9 (4–6) |
  | Poker · 30 mãos (antes de 20/10) | 7,7 (6–9) |
  | Poker · 50 mãos (antes de 20/10) | 13,1 (11–15) |
  | Poker sem limite (antes de 20/10) | 2,5 a cada 10 mãos |

  Hoje o 21 anuncia ~8 eventos em 10 rodadas (medido com o motor real).
- **`rules_version`:** a troca de gatilho muda quais eventos saem para a mesma seed e as mesmas ações, então um replay gravado antes dela re-simularia outra partida. Não existe dado de produção ainda, mas daqui em diante cada partida grava `rules_version` (2 a partir desta fase). O replay e a CLI `verify` recusam uma versão diferente da atual com a mensagem **"replay indisponível: regras antigas"**, em vez de mostrar uma partida errada.

## 6. Bots

Regras da spec principal §4.4: o bot só recebe `view(seat)`, decide pelo `RuleContext` (os eventos ativos da mão), usa o fluxo `bots` e cada decisão vai para o log como `bot_action`.

### 6.1 Base comum (o que os deixa fortes)
- **Pré-flop:** pontuação por tabela (pares, mesmo naipe, conectores, cartas altas), ajustada pela **posição** (mais mãos no botão, menos nas primeiras posições).
- **Pós-flop: equidade por simulação** contra as **faixas** prováveis de cada adversário: ~300 finais sorteados, aceitando só mãos coerentes com as ações públicas (quem aumentou antes do flop recebe uma faixa forte; quem só pagou, uma média). Usa o mesmo avaliador do motor, então respeita Mão invertida, o **seu** curinga e a **sua** 3ª carta.
- **Odds do pote:** paga quando a equidade supera o preço; ataca potes em que todos passaram.
- **Stack curto (< ~12 big blinds):** push-or-fold por tabela.
- **Tamanhos e blefes:** blefe e aposta de valor usam os mesmos tamanhos; no river, cerca de 1 blefe para 2 apostas de valor; check-raise e semi-blefe com projetos. A variação vem do fluxo `bots`.
- **Estatísticas públicas da mesa:** o motor conta, por jogador e por partida, % de mãos jogadas (VPIP), % de aumentos antes do flop (PFR) e % de showdowns, **só a partir de ações públicas**, e as coloca na visão de todos. Os bots se adaptam: pagam mais contra quem aumenta demais, desistem mais diante do aumento de quem é apertado.
- **Orçamento:** cada decisão em menos de 100 ms.

### 6.2 Personalidades
| | Estilo | Por que é difícil |
|---|---|---|
| **A Rocha** | apertada, ~18% das mãos, por posição | Quando joga, tem jogo; é difícil blefá-la com história fraca; não queima fichas. |
| **O Maníaco** | solto-agressivo, ~45% | Pressão constante com blefe balanceado; ataca quem desiste demais (lê as estatísticas). |
| **O Pescador** | grudento, ~55%, raramente desiste | Blefe não funciona; valoriza pares e paga o preço certo por projetos. |

As cadeiras de bot recebem as personalidades em rodízio (Rocha, Maníaco, Pescador…). Os nomes aparecem traduzidos na interface.

### 6.3 Eventos e cartas na mão

> **Revisto em 20/10/2026.**

- **Mão invertida ativa:** a equidade sai invertida e eles jogam mãos fracas; o Maníaco aproveita mais.
- **Carta espiã:** o bot espião trata a carta vista como conhecida na simulação.
- **O Coringa e a 3ª carta** de um bot entram na equidade dele; os de outro jogador entram na simulação dele (aquela carta da mesa vale qualquer carta para aquele jogador; quem jogou Três cartas recebe 3 cartas sorteadas).
- *Revisado em 03/12/2026:* os bots jogam cada carta pela leitura da própria mão, sem o sorteio de 40% (spec da onda 1 §11.3).
- **Quando jogam uma carta**, na própria vez, antes de agir, **no máximo uma por vez**: Espiã e Três cartas **no pré-flop ou no flop**; Coringa e Mão invertida **quando estão atrás em fichas** (pilha abaixo de 60% da maior). Cumprida a condição, jogam com 40% de chance por vez (fluxo `bots`).
- **Escolhas:** o Coringa vai para a carta que dá a melhor mão ao bot; a Espiã, para o adversário que pôs mais fichas na mão (§4).

## 7. Frontend

> **Revisto em 20/10/2026** (decisões 9 a 13, 19 e 20). A mesa do poker passa a ser a **mesa do motor** do mockup `poker-motor`. Substitui a mesa oval desta seção e a mesa em movimento de `2026-10-07-poker-table-motion-design.md`; dela o poker guarda só os sons gravados e o GSAP.

### 7.1 O motor de render
- **WebGL 2**, câmera **ortográfica 3/4** (45° no desktop, 62° no celular), um canvas para a mesa inteira; o HUD é DOM por cima.
- **Luz:** uma lâmpada de abajur sobre a mesa, com sombra (shadow map com PCF), poça de luz suave e uma inclinação lenta para quem age (meio segundo); o resto da mesa fica bem iluminado. Sem névoa animada e sem clarão de tela; o bloom é um filete curto na borda.
- **Passes:** sombra, opacos com MSAA, vidro (refração do que está atrás), partículas (folha de ouro, fagulhas, poeira, fumaça), pós filmic com uma **nitidez adaptativa** leve (sem halo) e mipmaps das texturas de carta e ficha um pouco mais nítidos.
- **Sem mesa plana:** sem GPU, o mesmo WebGL roda em software num **modo leve** (sem MSAA, bloom, fumaça e poeira; menos partículas), **na resolução da tela**. A CI testa esse mesmo modo.
- **Desempenho:** 60 fps a 1440 × 900 no iGPU de referência (Ice Lake).

### 7.2 A mesa e os objetos
- **Mesa:** feltro verde com fibra, almofada de couro bordô com costura e filete de latão, borda de jacarandá envernizado. No desktop, oval 5,5 × 3,1; no celular, um retângulo arredondado (superelipse) que ocupa a tela.
- **Cartas físicas:** espessura, leve curva, brilho da lâmpada; as faces de hoje com **figuras art déco** nos J, Q, K; verso em laca com treliça de ouro.
- **Fichas de argila** de 1, 5, 25, 100 e **500 (amarela)**, empilhadas em **montes de colunas** (grade hexagonal, nunca uma dentro da outra); um monte tem **no máximo 7 colunas** (9 no pote) e passa disso crescendo para cima.
- **Cada cadeira:** um **medalhão de latão** com o retrato (monograma até os retratos chegarem) sobre uma **placa de latão** com nome e fichas. A placa também grava, por um instante, a ação de um bot ("Aumenta 180") e, no showdown, o nome da mão dele até a mão seguinte; e mostra o verso das cartas de caos que ele tem.
- **Kit do dealer:** caixa do baralho em laca preta com cantoneiras, faixas e base de latão, no feltro; montinho das queimadas (só encenação, com o verso: o motor não queima cartas); botão do dealer de marfim; fichas SB/BB de laca bordô; **ampulheta de latão** para a vez.
- **Só no desktop:** mesinhas laterais com um copo de uísque lapidado (facetas de verdade, gelo) e um cinzeiro de ônix com um cigarro numa piteira déco de ébano e latão (fumaça na luz).

### 7.3 Encaixe: nada encosta em nada
- **Regra:** nenhum objeto encosta em outro **na tela**: cartas, colunas de fichas (com a altura que escondem atrás de si), caixa, discos, ampulheta, placas e medalhões (como aparecem na tela) e palavras de latão (na altura em que flutuam).
- As posições de cada cadeira (cartas, monte, aposta, ampulheta, botão, blind), do pote, da caixa, das queimadas e das cartas de caos ativas saem de uma **busca de encaixe** sobre o feltro, para 6 cadeiras no desktop (o lado direito espelha o esquerdo) e para o celular. Palavras de latão procuram feltro livre; sem espaço, encolhem antes de mudar de lugar.
- **Minhas fichas** são o saldo do HUD nos dois formatos (nenhum monte desenhado); o pote ganho voa até a minha mão.
- **Desktop:** a ampulheta fica no couro, ao lado da placa de quem age. **Celular:** a ampulheta só aparece na minha vez; a vez de um bot aparece pela placa acesa e pela lâmpada. As fichas SB/BB vão em cima da aposta do blind.
- As cartas de caos ativas ficam em leque de até 3 posições ao lado do pote; a partir da 4ª, empilham na 3ª.
- Um **teste de encaixe** (§9) passa a mesa cheia (todas as cadeiras com fichas, aposta e cartas, mesa, pote, discos, a ampulheta em cada cadeira, as mãos abertas, o leque cheio de cartas de caos ativas) nos tamanhos de referência e falha em qualquer toque.

### 7.4 Jogar
- **Barra de ação:** Desistir, Passar ou Pagar X, ½ pote, Pote, All-in, slider e Aumentar; quando estou all-in, a barra diz "All-in" e some com o tamanho e o Aumentar.
- **Gestos:** arrastar das fichas para aumentar, jogar as cartas para o meio para desistir, toque duplo no feltro para passar.
- **Minhas cartas** abrem sozinhas; segurar levanta e inclina a carta para a luz.
- **Desistir:** as cartas são jogadas um pouco para a frente e somem.
- **Cartas de caos:** as minhas ficam no feltro ao lado da minha mão (no celular, em pé entre o saldo e as minhas cartas). Tocar abre "Jogar a carta" ou "Guardar". O **Coringa** e a **Espiã** abrem o **painel menta** de escolha (as cartas da mesa, ou os adversários na mão) e a mesa aceita o toque direto na carta ou na placa/cartas do jogador; as opções pulsam em menta. Jogar a carta reinicia os 30 s da minha vez (§3.5).

### 7.5 O caos como objeto
- Quando uma carta é jogada, ela **voa da mão ou da placa** de quem jogou para o **centro da mesa**, ao lado do pote, bate com estrondo, solta luz menta e fagulhas; mais de uma ficam em leque. A **cartela de caos** do HUD acende com o nome e de quem é ("Coringa (você, A Rocha)"). No celular o nome também cai em latão na faixa livre do meio.
- **Coringa:** o meu curinga queima em menta e vira o desenho do curinga; o de outro jogador dá um lampejo menta na carta e o seu nome com a carta aparece na placa dele ("Curinga 7♦").
- **Mão invertida:** as cartas da mesa giram de ponta-cabeça e a luz vem de baixo.
- **Carta espiã:** uma lupa de latão vai até a carta do alvo, que desliza para o lado da parceira e abre só para o espião.
- **Três cartas:** a 3ª carta sai do baralho enquanto as outras duas abrem espaço.
- **No fim da mão**, as cartas de caos ativas saem como na desistência.

### 7.6 A escada da minha vitória
**A mão dá a assinatura, o pote dá o volume.** As cartas da mão vencedora **acendem onde estão** (sobem um pouco, douram uma a uma, as outras escurecem); nenhuma carta passa por cima de outra.

| Mão | Assinatura |
|---|---|
| sem showdown | o pote voa para mim |
| carta alta | a carta pega a luz |
| par / dois pares | um arco de ouro liga as cartas iguais por cima do feltro (dois arcos nos dois pares) |
| trinca | três golpes, cada carta pega a luz |
| sequência | a luz corre pelas cinco, em ordem, como lâmpadas de letreiro |
| flush | as cinco acendem e o naipe queima no feltro (só a borda em brasa) |
| full house / quadra | as cartas pegam a luz uma a uma, golpes, folha de ouro |
| straight flush, royal, quina | a sala escurece, um holofote nas cartas da mão, a luz corre duas vezes, chuva de folha de ouro |

- Depois da assinatura, **o pote corre primeiro**: estoura num **chafariz de fichas** que voa até a minha mão, e o **saldo conta subindo** com o tique das moedas. Só então o nome da mão cai em latão onde o pote estava. O "+N" vai para o feltro livre à direita da mesa (desktop) ou ao lado do saldo (celular).
- **O volume** (quantidade de fichas, folha de ouro, tremor) cresce com o pote em big blinds.
- **Camadas:** dobrar o meu stack ("Dobrou!"), eliminar alguém ("Eliminou X") e **vitórias seguidas**: a pílula "N seguidas" no HUD e, a partir da 2ª, um arpejo que sobe, mais folha de ouro e a câmera se aproximando um pouco.
- **Folha de ouro** se espalha pela mesa toda e some ao sair do feltro (na tela) ou ao passar na frente de uma placa; nunca descansa sobre uma carta.

### 7.7 Ritmo e impacto
- **Showdown com suspense:** a câmera se aproxima um pouco (5% no desktop, 1,5% no celular), um som que sobe, as mãos abrem uma de cada vez, carta a carta, batendo; se a minha mão está viva, dois batimentos antes da última; uma pausa; então o resultado. A ampulheta sai da mesa.
- **Flop** chega virado e vira no lugar, carta a carta, batendo no feltro; turn e river viram com peso; o river com mão minha viva pode ter batimento e espiada.
- **Apostas** pousam com baque, um anel no feltro e poeira, mais forte quanto maior; o **all-in** tem a câmera se aproximando, um grave que cresce, "All-in" em latão e uma pausa de impacto.
- **Movimento reduzido:** sem tremor, zoom, chafariz ou folha de ouro; os números e nomes aparecem direto.

### 7.8 Cerimônias de fim de partida
- **Vitória:** a sala escurece, holofote nas minhas cartas, "Vitória" em letras de latão uma a uma, chuva de folha de ouro, gongo; o botão, as blinds e a ampulheta saem da mesa.
- **Derrota:** a lâmpada esfria, a cor esvazia, "Fora em Nº" cai em latão, sem festa.

### 7.9 Som
Amostras gravadas (Kenney, CC0) de cartas e fichas e sons sintetizados (batida de carta, moeda, subida, arpejo da sequência, batimento, gongo, chama, lente, ampulheta).

### 7.10 Celular
A tela inteira é a mesa: feltro de ponta a ponta, o couro como moldura nas bordas. A cartela de caos no topo, sobre o feltro; os adversários em 2 + 1 + 2; a mesa e o pote no meio; minhas cartas grandes em pé embaixo, com o saldo à esquerda e a barra de ação no pé. Testado em 390 × 844 e 412 × 915.

### 7.11 HUD
- **Cartela de caos:** com eventos ligados e nada ativo, "Cada jogador tem suas cartas de caos e pode jogá-las na sua vez"; com cartas ativas, os nomes e de quem são, e pulsa quando uma carta entra; com eventos desligados, "Caos desligado · Poker clássico".
- **Saldo** (conta subindo quando ganho), **nome da minha mão só no resultado** (o nome vem de `last_hand` / `recent_hands`, `shown[].rank`, porque na mesma transição a mão seguinte já começou; a mesa do motor não mostra `you.hand_rank`), a pílula "N seguidas", pote e blinds; "Sua vez" com os segundos.

### 7.12 Hub e sala
- **Hub:** escolha de jogo (21, Poker ou Xadrez), com o formulário de sala de cada um. No poker: cadeiras, fichas, limite de mãos, velocidade das blinds e **eventos ligados ou desligados**.
- **Lobby, pódio e configurações:** sem mudanças além dos textos do poker.

### 7.13 Mudanças no `DESIGN.md`
- **§10 (poker):** reescrita para a mesa do motor (§7.1 a §7.11).
- **Linguagem dos efeitos:** "matéria e luz" (folha de ouro, latão, holofote, lâmpada que esfria), a base que o 21 reaproveita.
- **§11 (xadrez):** o fim da partida refeito no mesmo kit (estilhaço em onda no mate, letras de latão, folha de ouro).

## 8. Plataforma

- **`RoomConfig`** vira uma união por `game`: `BlackjackRoomConfig` (como hoje) e `PokerRoomConfig` (§3.1). A validação é por jogo. **Revisão de 20/10:** no poker, `events` é só ligado ou desligado.
- **Adaptador do poker** no registro `GAMES`:
  - monta a config do motor e atribui as personalidades dos bots;
  - um tipo de timer (30 s) para a vez e para a escolha do Coringa pendente; timeout como ação do motor;
  - codec de ações: `fold`, `check`, `call`, `raise {amount}` (valor = total da aposta na rodada), `all_in`, `play_card {index, card?, target?}` (`card`: o código da carta da mesa do Coringa, texto; `target`: a cadeira da Espiã, inteiro) e **`choose_wild {card}`** (o Coringa jogado antes do flop, escolhido quando o flop sai). `discard_card` sai do poker com o Draft. Uma escolha que falta ou não vale (carta fora da mesa, alvo fora da mão) é `ILLEGAL_ACTION`; uma carta que não pode ser jogada agora (inclusive fora da vez) é `CARD_NOT_PLAYABLE`; uma aposta ou um `choose_wild` fora da vez é `NOT_YOUR_TURN`.
- **Recuperação:** o serviço atual; depois de 90 s a cadeira passa para a decisão da Rocha, que também faz a escolha do Coringa pendente e não joga as cartas da pessoa ausente.
- **Config gravada:** eventos ligados ficam gravados como `"random"` (o mesmo valor do xadrez). Uma sala de poker gravada com `chosen` ou `draft` abre como `"random"` e perde `chosen_events`.
- **Mãos de caos da série:** a partida de poker começa sempre com as mãos vazias (como o xadrez); mãos de caos guardadas na série da sala são ignoradas no poker (uma delas ainda pode ter *Blinds dobram*).
- **Protocolo:** `match_view.view` é uma união por `game` (`PokerView` ao lado das outras); tipos do OpenAPI regenerados (`npm run gen:api`). **Revisão de 20/10** na `PokerView`:
  - saem `events.pending` (nada é anunciado), `draft`, `blinds.doubled`, `wild_index` (também em `last_hand` e `recent_hands`), `spy` (vira `spies`), a fase `discarding`, `pending_discard`, `discard_card` em `legal` e `draft_awards`;
  - `events.active` traz cada carta jogada com o dono (`{ id, owner }`), como hoje;
  - `phase` ganha `choosing` (a escolha do Coringa jogado antes do flop);
  - por cadeira: `cards` (2, ou 3 com Três cartas) e `chaos_hand_size` (quantas cartas de caos tem), como hoje; e os novos `wild` (a carta da mesa que é o curinga daquela cadeira, pública), `choosing` (essa cadeira escolhe agora) e `invested` (o que pôs na mão, público);
  - `spies` (lista pública de `{ spy, target }`); em `you`, as cartas vistas (só para o espião), as minhas cartas de caos com o que cada uma pede para ser jogada (`needs`: `card` com as cartas da mesa, `target` com as cadeiras), `wild_choices` (as cartas do flop quando é a minha escolha) e `hand_rank` calculado com o meu curinga;
  - `last_hand` e `recent_hands` passam a dizer o curinga de cada mão aberta (`wild`) e a 3ª carta (as `cards` de quem a tinha).
- **Dados:** logs, commit-reveal e a verificação na tela de fim funcionam iguais; `rules_version` 6.

## 9. Testes

> A lista abaixo é a da F2 original; o que fala de anúncio, Draft, curinga sorteado, carta recusada na última mão e Blinds dobram vale só para o 21 ou ficou para a história. A revisão de 20/10 vem no fim da seção.

- **Avaliador:** todas as categorias, desempates, quina com curinga, ordem invertida. Propriedades: a melhor de 7 nunca é pior que qualquer combinação de 5; a comparação é uma ordem total.
- **Motor:**
  - propriedades: determinismo por seed, fichas totais conservadas em todo pote e pote lateral, aumento mínimo respeitado, a ação sempre volta para quem precisa agir, a partida sempre termina;
  - unitários: heads-up, blind curto, all-in que não reabre, divisão com fichas ímpares, run-out.
- **Eventos:** cada carta e cada ponto de regra, a espiã jogada da mão, o curinga que nunca sai, o draft dentro da janela, carta recusada na última mão.
- **Agendador:** a rampa de 10% + 10% (distribuição dos anúncios por simulação, dentro das faixas da §5), cartas jogadas não zeram o relógio, as cartas do 21 em `random`, replay recusado com `rules_version` antigo.
- **Adversariais:** nenhuma visão vaza carta de outro jogador (desistida ou não), a posição do curinga antes da revelação, a carta espiada para quem não é o espião, ou mãos de caos; o bot só recebe a visão.
- **Bots:** em milhares de mãos simuladas, cada personalidade **vence um bot ingênuo** (que joga só pela força bruta da mão) com significância estatística; o Maníaco ganha mais contra estatísticas de Rocha do que contra estatísticas aleatórias; decisão em menos de 100 ms.
- **Integração:** sala com bots joga até o fim; reinício da API no meio da partida.
- **Frontend:** mesa, barra (aumento mínimo, presets), espiã, nome da mão, `detect` do poker e níveis com relógio falso, reduzir animações.
- **E2E:** uma partida de poker no desktop e no celular até o pódio, e o replay verificado.

**Revisão de 20/10/2026:**
- **Caos pessoal no motor:** a mão de caos (3ª mão e a cada 4, máximo 2, nada com eventos desligados); `play_card` só na própria vez, na mão, sem gastar a vez; não duas do mesmo tipo; Mão invertida uma vez por mão; Coringa × Mão invertida; cada escolha (o Coringa com a carta, a Espiã com o alvo), o timeout da escolha do Coringa pendente (a melhor mão), as escolhas dos bots e da Rocha (melhor mão; quem pôs mais fichas) e o Coringa antes do flop (escolha depois do flop; perdido se o dono desistiu; antes de a mesa correr num all-in); a avaliação com o curinga **de cada um** e com a 3ª carta; tudo acaba no fim da mão.
- **Propriedades:** determinismo por seed com cartas jogadas e escolhas no log; fichas conservadas; o baralho nunca dá a mesma carta duas vezes com Três cartas; a partida sempre termina com bots jogando cartas.
- **Adversariais:** nenhuma visão mostra as cartas de caos de outro (só a contagem), a carta vista para quem não é o espião, ou a 3ª carta de outro; o curinga de cada cadeira é público.
- **Salas:** `test_every_room_setting.py` ganha eventos ligados/desligados no poker, com bots que jogam cartas e escolhem.
- **Mesa do motor:** o teste de encaixe (§7.3) nos tamanhos de referência (desktop 1280, 1440 e 1920; celular 390 × 844 e 412 × 915, pilhas normais e grandes) e durante cada cena; um teste por bug de reaproveitamento de objetos (uma carta jogada fora e dada de novo na mão seguinte não some nem anda); a escada sem nenhuma carta da mão visível não quebra.
- **E2E:** uma partida de poker com caos ligado no desktop e no celular até o pódio, jogando um Coringa (escolhendo a carta) e uma Espiã (escolhendo o alvo), com a GPU da máquina (`PW_GPU=1`) e em software.

## 10. Entregas (um PR por etapa, nesta ordem)

**Revisão de 20/10/2026** (o plano detalhado fica em `docs/superpowers/plans/`):

1. **Caos pessoal no motor:** a mão de caos, `play_card` na vez com escolha, `choose_wild`, as quatro cartas pessoais, Três cartas no lugar de Blinds dobram, o poker fora do relógio, a avaliação por cadeira, `rules_version` 6, e os bots jogando e escolhendo.
2. **Plataforma do caos pessoal:** config com eventos ligados/desligados, codec, timer das escolhas, Rocha nas escolhas pendentes, `PokerView`, salas.
3. **A mesa de hoje entende o caos pessoal:** a barra e a mesa oval mostram as cartas, os donos, o curinga de cada um, a 3ª carta e as escolhas, até a mesa do motor entrar.
4. **Motor de render da mesa:** WebGL, materiais, objetos, luz, partículas, pós, modo leve.
5. **Cena e controlador:** a mesa a partir das visões do servidor (fixtures geradas do motor), encaixe, ações, caos, escada, cerimônias, som.
6. **A mesa no jogo:** `PokerTable` com a mesa do motor, HUD, barra, gestos, escolhas, celular; sai a mesa oval.
7. **E2E** do poker com caos (desktop e celular, GPU e software) e as rodadas reais finais com o dono.

**Entregas originais (F2, todas feitas):**

1. **Agendador aleatório:** gatilho `random` com a rampa, as cartas do 21 em `random`, `rules_version` e a recusa no replay e no `verify`.
2. **Avaliador de mãos:** melhor 5 de 7, curinga, quina, ordem invertida.
3. **Motor do poker:** mão, blinds por nível, rodadas, aumento mínimo, potes laterais, showdown, eliminação, fim, `view`/`replay_view`, `last_hand`, estatísticas públicas.
4. **Eventos do poker:** as 4 cartas, a janela do draft, jogar carta durante a mão.
5. **Bots:** equidade com faixas, as 3 personalidades, push-or-fold, adaptação às estatísticas.
6. **Plataforma:** config por jogo, adaptador, Rocha nos desconectados, protocolo, `verify`, catálogo por jogo.
7. **Hub e sala:** escolha de jogo e formulário do poker; depois, o **mockup detalhado da mesa** para aprovação.
8. **Mesa oval:** cadeiras, mesa comunitária, potes, barra, espiã, nome da mão, estatísticas.
9. **Recompensas do poker:** encenação do fim da mão, os três níveis com o nome da mão, sons instantâneos, replay com a faixa de desfecho.
10. **E2E do poker** (desktop e celular) e rodadas reais finais.

## 11. Critérios de aceite da F2

> Os critérios 1 e 3 são da F2 original (os "quatro modos" e o "curinga antes da revelação" valiam para o caos anunciado); com a revisão de 20/10 valem os 7 e 8.

1. Uma sala com amigos e bots joga poker até o fim, no desktop e no celular, nos quatro modos de eventos.
2. A mesma seed e o mesmo log reproduzem a mesma partida (propriedade), e o replay mostra "verificado".
3. Nenhuma visão vaza carta de outro jogador, o curinga antes da revelação, a carta espiada ou mãos de caos (adversariais).
4. Um reinício da API não perde a partida.
5. Os bots vencem o bot ingênuo com significância estatística e decidem em menos de 100 ms.
6. O 21 continua funcionando, agora com eventos aleatórios; partidas antigas recusam o replay com a mensagem clara.
7. **(20/10)** Com eventos ligados, cada jogador recebe e joga as suas cartas; elas valem na hora, só para quem jogou (menos a Mão invertida), com as escolhas do Coringa e da Espiã; nada é anunciado antes.
8. **(20/10)** A mesa do motor joga a partida inteira no desktop e no celular, a 60 fps no iGPU de referência, e o teste de encaixe passa nos tamanhos de referência. *Revisado em 03/11:* os 60 fps são medidos e buscados na etapa de otimização (F6 da spec principal, §16); a F2 entrega a mesa jogando a partida inteira e o teste de encaixe. **Cumprido em 04/11** (a parte da F2): os E2E jogam a partida inteira na mesa do motor no desktop e no celular, com o caos e as escolhas do Coringa e da Espiã (`poker.spec.ts`, `poker-choices.spec.ts`, `PW_GPU=1`), e o teste de encaixe passa nos tamanhos de referência (`scene/fit.test.ts`).

## 12. Fora de escopo

Outras variantes (Limit, Pot-Limit, Omaha), torneio com várias mesas, rebuy, ante, time bank, esconder a mão no showdown, botão morto, bots no nível de "solver", novos eventos de poker além dos quatro. **Revisão de 20/10:** o Draft no poker, cartas de caos que passam de uma partida para a outra, a mesa plana sem GPU e o tapete da sala.

## 13. Mudanças na spec principal

- **§5.1:** novo tipo de gatilho `random` com o relógio de caos da §5 desta spec; as cartas dos dois jogos passam a usá-lo.
- **§5.5:** no poker, a carta pode ser jogada a qualquer momento da mão e ativa na mão seguinte (substituído em 20/10, abaixo).
- **§7.1.3:** a coluna "Gatilho" dos quatro eventos do 21 passa a ser "aleatório".
- **§7.2:** os números finos do poker ficam nesta spec (blinds, limites, eventos, bots).
- **§9 / §10:** `rules_version` gravado em cada partida; replay e `verify` recusam versões diferentes.
- **§4.4:** estatísticas públicas por jogador na visão do poker, usadas pelos bots e visíveis para todos.
- **(20/10) §5.1 e §5.5:** no poker não há sorteio nem anúncio; cada jogador tem as suas cartas (mão de caos do poker, §3.5 desta spec), joga na própria vez e a carta vale na hora, só para quem jogou (menos a Mão invertida). O 21 continua anunciando.
- **(20/10) §5.4:** os modos de eventos do poker ficam só ligados/desligados; o Draft sai do poker.
- **(20/10) §7.2:** *Blinds dobram* sai e entra *Três cartas*; Coringa e Espiã viram escolhas de quem joga.
