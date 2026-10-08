# Curinga F2: poker (Texas Hold'em) com caos, bots fortes e mesa oval

- **Data:** 02/10/2026
- **Status:** aprovada (07/10/2026)
- **Spec principal:** `docs/superpowers/specs/2026-09-29-curinga-design.md` (§7.2 resume o poker; esta spec traz os números finos)
- **Design visual:** `DESIGN.md` e `docs/superpowers/specs/2026-10-01-salle-privee-design.md`

## 1. Objetivo

Jogar poker com os amigos numa sala por link, com bots que dão trabalho e a mesma camada de caos do 21, no visual da Salle Privée. A F2 também troca o gatilho de todos os eventos (poker e 21) por um gatilho aleatório, para que o próximo evento não seja previsível.

## 2. Decisões tomadas nesta conversa

| # | Pergunta | Decisão |
|---|---|---|
| 1 | Duração da partida | O dono escolhe o limite de mãos (sem limite, 30 ou 50) e a velocidade das blinds (lenta, normal, turbo). |
| 2 | Eventos do poker | Os quatro da spec principal, sem novos. |
| 3 | Mesa no celular | Mesa oval clássica (opção A do mockup). |
| 4 | Abordagem | Poker como segundo motor ao lado do 21, reaproveitando o núcleo de caos sem mudanças; avaliador de mãos por força bruta. |
| 5 | Gatilhos | **Todos aleatórios, nos dois jogos**, com rampa de 10% + 10% por turno (opção B, ~1 evento a cada 4 turnos). |
| 6 | Bots | Mais difíceis: faixas de mãos, odds do pote, posição, push-or-fold, tamanhos e blefes balanceados, estatísticas públicas da mesa. |
| 7 | Cartas jogadas | Podem ser jogadas **a qualquer momento da mão** e valem na mão seguinte (refina o "entre mãos" da spec principal). |
| 8 | Showdown | Todas as mãos que chegam ao showdown abrem; não existe esconder a mão (muck). |

## 3. Regras e números

### 3.1 Configuração da sala
| Campo | Valores | Padrão |
|---|---|---|
| Cadeiras | 2 a 6 | 4 |
| Fichas iniciais | 1000 ou 2000 | 1000 |
| Limite de mãos | sem limite, 30, 50 | 30 |
| Velocidade das blinds | lenta (sobe a cada 15 mãos), normal (10), turbo (5) | normal |
| Eventos | desligados, escolhidos a dedo, aleatórios, draft (spec principal §5.4) | aleatórios |
| Completar com bots | sim/não | sim |

### 3.2 Blinds
Níveis: 10/20 → 15/30 → 25/50 → 50/100 → 75/150 → 100/200 → 150/300 → 200/400 → 300/600 → 400/800 → 600/1200 → 800/1600 → 1000/2000, e daí em diante cada nível dobra o anterior. Sem ante. O nível sobe no começo da mão seguinte à última mão do nível. O evento *Blinds dobram* multiplica o nível vigente por 2 (§4).

### 3.3 A mão (padrão de torneio, com as simplificações marcadas)
- **Botão:** a primeira posição é sorteada no fluxo `deck`, antes do primeiro embaralhamento. Depois ele passa ao próximo jogador ainda na partida. **Simplificação:** não existe "botão morto"; o small blind e o big blind são sempre os dois jogadores seguintes ao botão.
- **Heads-up:** o botão paga o small blind, age primeiro antes do flop e por último depois dele.
- **Blind curto:** quem não tem fichas para o blind inteiro coloca o que tem e fica all-in.
- **No-Limit:** a aposta mínima é 1 big blind. O aumento mínimo é igual ao último aumento da rodada (no mínimo 1 big blind). Um all-in menor que um aumento completo **não reabre** a ação para quem já agiu naquela rodada; mas, como na regra de torneio (TDA), se os all-ins curtos que essa pessoa enfrenta desde que agiu **somam** pelo menos um aumento completo, ela pode aumentar de novo. Um big blind curto vai all-in com o que tem, e os outros continuam pagando o big blind cheio.
- **Rodadas:** pré-flop, flop (3 cartas), turn, river. Se todos menos um desistem, ele leva o pote sem mostrar. Se todos os que restam estão all-in (ou só um ainda tem fichas), as cartas comunitárias que faltam saem direto.
- **Potes:** potes laterais em camadas pelo valor investido de cada um. Uma aposta não paga volta para quem apostou. Em empate, o pote é dividido em partes iguais e as fichas ímpares vão ao primeiro vencedor à esquerda do botão.
- **Showdown:** as mãos de todos os que ainda estão na mão abrem ao mesmo tempo. Cada jogador usa a melhor combinação de 5 entre as suas 2 cartas e as 5 da mesa.
- **Eliminação:** quem termina a mão com 0 fichas está fora da partida e fica na mesa assistindo (visão pública).

### 3.4 Tempo, desconexão e fim
- **30 s por decisão.** No timeout: passa, se puder; senão, desiste (ação `timeout`, gravada no log).
- **Desconexão** (spec principal §6): enquanto a cadeira está reservada, cada decisão vence pelo timeout. Depois de 90 s, **A Rocha** (§5) assume a cadeira até o humano voltar.
- **Fim:** quando um jogador tem todas as fichas, ou ao terminar a última mão do limite. Vence quem tem mais fichas; empatados vencem juntos.

### 3.5 Caos dentro da partida
- **1 turno de evento = 1 mão.** A fronteira fica no fim de cada mão, depois das eliminações.
- **Jogar carta da mão** (`play_card`): permitido a qualquer momento durante a mão, para quem tem cartas e ainda está na partida. A jogada não gasta a vez de ninguém. A carta é anunciada na hora e ativa na próxima fronteira, pelo ciclo normal (limite de 2 ativos, fila, incompatibilidades).
  - Com limite de mãos, **não se joga carta na última mão** (ela nunca chegaria a valer).
  - Com eventos desligados, as cartas ficam na mão e não podem ser jogadas (spec principal §5.5).
- **Draft:** com limite *L*, a carta entra em jogo numa mão sorteada (fluxo `draft`, no `setup`) entre as mãos ⌈L/3⌉+1 e ⌊2L/3⌋; sem limite, entre as mãos 10 e 20. Se a partida acabar antes, o draft não acontece.
- **Descarte:** quem ganha uma 4ª carta escolhe qual das 3 antigas sai (fase de descarte no fim da partida, como no 21).

## 4. Eventos do poker

| Evento | Raridade | Gatilho | Duração | Jogada da mão | Efeito |
|---|---|---|---|---|---|
| **Coringa temporário** (`poker.wild_card`) | rara | aleatório | 1 mão | simétrica | No início da mão, o fluxo `secret` sorteia qual posição da mesa (1ª a 5ª carta comunitária) será curinga. Ninguém sabe até aquela carta ser revelada; aí ela é marcada e vale **qualquer carta** para todos. Existe **quina** (cinco iguais), acima do straight flush. Se a mão acabar antes de a carta sair, não há curinga. |
| **Mão invertida** (`poker.inverted_hand`) | rara | aleatório | 1 mão | simétrica | Cada jogador continua usando a sua melhor combinação de 5 pela avaliação normal; no showdown, **cada pote** (laterais inclusos) vai para a combinação **mais fraca** entre as elegíveis. Se todos menos um desistem, quem sobrou leva normalmente. |
| **Carta espiã** (`poker.spy_card`) | comum | aleatório | 1 mão | quem jogou é o espião | No início da mão, um espião e um alvo são sorteados (fluxo `events`, público) entre os jogadores da mão; jogada da mão, o espião é quem jogou e só o alvo é sorteado. Todos veem "X espiou Y". Qual das duas cartas do alvo foi vista sai do fluxo `secret`, e **só o espião** a vê. |
| **Blinds dobram** (`poker.double_blinds`) | comum | aleatório | 3 mãos | simétrica | Small e big blind valem o dobro do nível vigente. |
| **Draft** (meta) | — | §3.5 | — | — | spec principal §5.5 |

- **Incompatível:** Coringa temporário × Mão invertida (spec principal).
- **Pontos de regra do poker:** `poker.blinds` (multiplicador do nível), `poker.wild_board_index` (posição curinga ou nenhuma), `poker.showdown_order` (`high` ou `low`). A Carta espiã age no `on_activate` (sorteio e marca no estado), não num ponto de regra.

## 5. Gatilho aleatório (poker e 21)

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
  | Poker · 30 mãos | 7,7 (6–9) |
  | Poker · 50 mãos | 13,1 (11–15) |
  | Poker sem limite | 2,5 a cada 10 mãos |

  Hoje o 21 anuncia ~8 eventos em 10 rodadas (medido com o motor real).
- **`rules_version`:** a troca de gatilho muda quais eventos saem para a mesma seed e as mesmas ações, então um replay gravado antes dela re-simularia outra partida. Não existe dado de produção ainda, mas daqui em diante cada partida grava `rules_version` (2 a partir desta fase). O replay e a CLI `verify` recusam uma versão diferente da atual com a mensagem **"replay indisponível: regras antigas"**, em vez de mostrar uma partida errada.

## 6. Bots

Regras da spec principal §4.4: o bot só recebe `view(seat)`, decide pelo `RuleContext` (eventos ativos e anunciados), usa o fluxo `bots` e cada decisão vai para o log como `bot_action`.

### 6.1 Base comum (o que os deixa fortes)
- **Pré-flop:** pontuação por tabela (pares, mesmo naipe, conectores, cartas altas), ajustada pela **posição** (mais mãos no botão, menos nas primeiras posições).
- **Pós-flop: equidade por simulação** contra as **faixas** prováveis de cada adversário: ~300 finais sorteados, aceitando só mãos coerentes com as ações públicas (quem aumentou antes do flop recebe uma faixa forte; quem só pagou, uma média). Usa o mesmo avaliador do motor, então respeita Mão invertida e o curinga já revelado.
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
- **Mão invertida** anunciada ou ativa: a equidade sai invertida e eles jogam mãos fracas; o Maníaco aproveita mais.
- **Carta espiã:** o bot espião trata a carta vista como conhecida na simulação.
- **Blinds dobram:** a Rocha aperta; o Maníaco rouba mais blinds.
- **Coringa temporário:** ignorado até a carta aparecer (a posição é secreta).
- **Cartas na mão** (após um draft): espiã na mão seguinte; Coringa ou Mão invertida quando está atrás em fichas; Blinds dobram quando é o maior stack. No descarte, fica a carta que a personalidade usa melhor.

## 7. Frontend

### 7.1 Mesa oval (Salle Privée)
> **Atualizado em 08/10/2026:** no desktop vale o layout A da spec `2026-10-07-poker-table-motion-design.md` §3 (a mesa ocupa a tela, minhas cartas no feltro, uma barra de ações embaixo).

- Você sempre embaixo; os demais em sentido horário pela borda da mesa oval. No desktop a mesa cresce e as plaquinhas ficam maiores.
- **Cada cadeira:**
  - nome, fichas e status (Desistiu, All-in ou o cronômetro na vez);
  - cartas viradas, que abrem no showdown;
  - fichas da aposta no feltro à frente, mais as marcas D, SB e BB;
  - tocar na plaquinha abre as estatísticas públicas do jogador (VPIP, PFR, showdowns).
- **Centro:** a mesa (5 posições), a carta curinga marcada em menta quando revelada, e a placa do pote com os potes laterais.
- **Acima da mesa oval:** a cartela de caos e a pílula do próximo turno (componentes da F1).
- **Você:**
  - cartas grandes e a placa de saldo;
  - abaixo das cartas, o **nome da sua mão agora** ("Dois pares", "Flush"), com "(invertida)" quando Mão invertida está ativa.
- **Carta espiã:** quem espiou vê a carta aberta na cadeira do alvo, com anel menta e "você espiou". Os demais veem "X espiou Y" na cadeira do alvo.
- **Barra de ação:**
  - Desistir (`danger`), Passar ou Pagar X (`secondary`), Aumentar (`primary`);
  - presets ½ pote, Pote e All-in, um slider e o valor; o aumento mínimo é imposto pela barra;
  - as cartas de caos ficam na barra com "Jogar", como no 21.
- **Antes de implementar a mesa:** mockup detalhado (desktop e 360 px) da plaquinha, do showdown e do pop do nome da mão, para aprovação.

### 7.2 Recompensas (camada da F1, `frontend/src/rewards/`)
- **`last_hand`** (público, equivalente a `last_round`):

  ```json
  { "hand": 12, "board": ["KS", "7D", "QH", "2C", "9S"], "wild_index": 1, "inverted": false,
    "shown": [{ "seat": 0, "cards": ["AS", "KH"], "rank": "two_pair", "best": ["KS", "KH", "QH", "AS", "7D"] },
              { "seat": 2, "cards": ["QC", "JD"], "rank": "pair", "best": ["QC", "QH", "KS", "JD", "9S"] }],
    "pots": [{ "amount": 820, "winners": [0], "eligible": [0, 2] }],
    "deltas": [410, 0, -410, 0], "eliminated": [2] }
  ```

  Mãos desistidas nunca aparecem.
- **Encenação do fim da mão, nas cadeiras** (opção A do mockup aprovado em 07/10/2026): a mesa continua à vista e mostra a mão que terminou. A mesa sai até o fim, as cartas do showdown viram em cada plaquinha com o nome da mão embaixo, a vencedora acende e as fichas deslizam do pote para quem ganhou. A barra de ação continua valendo para a mão seguinte. Tocar pula.
- **A escada da minha vitória** (substitui os três níveis): o degrau vem da mão, e cada degrau soma um momento próprio aos de baixo.

  | Degrau | Mão | Momento próprio |
  |---|---|---|
  | 1 | todos desistiram (sem showdown) | o pote estoura em fichas que voam para o saldo; o valor salta com faíscas; o saldo conta subindo |
  | 2 | carta alta ou par | as cinco cartas da mão pontuam uma por uma; o nome carimba com um tranco |
  | 3 | dois pares ou trinca | as cartas iguais saltam para o centro em golpes (pá, pá, PÁ) e o último solta um chafariz de fichas |
  | 4 | sequência ou flush | as cinco cartas correm para o centro em cascata, o naipe gigante acende (no flush), o leque varre e o nome entra letra por letra |
  | 5 | full house ou quadra | as cartas abrem em leque, o nome desenrola numa faixa de folha de ouro, fogos, chuva de fichas, flash e fogo no saldo |
  | 6 | straight flush ou quina | tudo do 5, mais a sala escurecendo, raios girando e cada letra caindo com um tranco |

  **Dobrar o meu stack ou eliminar alguém sobe um degrau** (até o 6) e carimba a faixa "Dobrou!" ou "Eliminou X" no fim. Com movimento reduzido, só o nome e o valor aparecem, e o saldo mostra o valor final.
- **Instantâneos** (desde 08/10/2026, cada ação da mesa tem a coreografia da spec `2026-10-07-poker-table-motion-design.md` §4, e mãos que terminam juntas chegam em `recent_hands` e são todas encenadas): clique de fichas ao apostar, som suave ao desistir. **All-in** (mockup aprovado em 07/10/2026), sem travar a mesa:
  - **o meu:** o saldo zera e as fichas deslizam para o feltro na minha frente; "All-in" carimba no meio da mesa com onda de choque, a borda dourada acende e a tela dá um tranco grave; a barra mostra "All-in" no lugar do saldo;
  - **o de outro:** a plaquinha vira "All-in" em dourado e solta um carimbo menor com faíscas; se a decisão é minha, o botão Pagar pulsa com o valor novo;
  - **all-in pago, a mesa corre:** na encenação, as cartas de quem está all-in viram **antes** da mesa correr; cada carta que falta desce virada, balança e só então vira (o river demora mais), num batimento grave que acelera; os nomes das mãos só aparecem com a mesa completa.
- **Vitória da partida:** a tela da F1 (#32), sem mudanças.

### 7.3 Outras telas
- **Hub:** escolha de jogo (21 ou Poker), com o formulário de sala de cada um (fichas, limite de mãos, velocidade das blinds).
- **Replay:** como a partida acabou, mostra todas as cartas e uma faixa de texto com o desfecho de cada mão.
- **Lobby, podium e configurações:** sem mudanças além dos textos do poker.

## 8. Plataforma

- **`RoomConfig`** vira uma união por `game`: `BlackjackRoomConfig` (como hoje) e `PokerRoomConfig` (§3.1). A validação é por jogo; eventos escolhidos precisam ser do jogo da sala.
- **Adaptador do poker** no registro `GAMES`:
  - monta a config do motor e atribui as personalidades dos bots;
  - um tipo de timer (30 s); timeout como ação do motor;
  - codec de ações: `fold`, `check`, `call`, `raise {amount}` (valor = total da aposta na rodada), `all_in`, `play_card {index}`, `discard_card {index}`.
- **Recuperação:** o serviço atual; depois de 90 s a cadeira passa para a decisão da Rocha.
- **Protocolo:** `match_view.view` vira uma união por `game` (`PokerView` ao lado de `BlackjackView`); tipos do OpenAPI regenerados (`npm run gen:api`). O catálogo público filtra por jogo.
- **Dados:** a coluna `matches.game` já aceita `'poker'`; logs, commit-reveal e mãos de caos por série funcionam iguais. A CLI `verify` e o replay escolhem o motor por `game` e checam `rules_version` (§5).

## 9. Testes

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

## 10. Entregas (um PR por etapa, nesta ordem)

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

1. Uma sala com amigos e bots joga poker até o fim, no desktop e no celular, nos quatro modos de eventos.
2. A mesma seed e o mesmo log reproduzem a mesma partida (propriedade), e o replay mostra "verificado".
3. Nenhuma visão vaza carta de outro jogador, o curinga antes da revelação, a carta espiada ou mãos de caos (adversariais).
4. Um reinício da API não perde a partida.
5. Os bots vencem o bot ingênuo com significância estatística e decidem em menos de 100 ms.
6. O 21 continua funcionando, agora com eventos aleatórios; partidas antigas recusam o replay com a mensagem clara.

## 12. Fora de escopo

Outras variantes (Limit, Pot-Limit, Omaha), torneio com várias mesas, rebuy, ante, time bank, esconder a mão no showdown, botão morto, bots no nível de "solver", novos eventos de poker além dos quatro.

## 13. Mudanças na spec principal

- **§5.1:** novo tipo de gatilho `random` com o relógio de caos da §5 desta spec; as cartas dos dois jogos passam a usá-lo.
- **§5.5:** no poker, a carta pode ser jogada a qualquer momento da mão e ativa na mão seguinte.
- **§7.1.3:** a coluna "Gatilho" dos quatro eventos do 21 passa a ser "aleatório".
- **§7.2:** os números finos do poker ficam nesta spec (blinds, limites, eventos, bots).
- **§9 / §10:** `rules_version` gravado em cada partida; replay e `verify` recusam versões diferentes.
- **§4.4:** estatísticas públicas por jogador na visão do poker, usadas pelos bots e visíveis para todos.
