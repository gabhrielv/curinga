# Curinga F3: xadrez com caos, IA híbrida e terreno vivo

- **Data:** 08/10/2026
- **Status:** aprovada; revista em 18/10/2026 (o caos e a mesa do mockup `xadrez-motor`, decisões 16 a 22)
- **Spec principal:** `docs/superpowers/specs/2026-09-29-curinga-design.md` (§7.3 resume o xadrez; esta spec traz os números finos e substitui o que diverge)
- **Design visual:** `DESIGN.md`, `docs/superpowers/specs/2026-10-01-salle-privee-design.md` e a mesa do poker em movimento (`2026-10-07-poker-table-motion-design.md`), cujas primitivas (GSAP, sons gravados) o xadrez reaproveita
- **Mesa do motor (16–18/10/2026):** o mockup `.superpowers/brainstorm/xadrez-motor/`, jogado pelo dono em seis rodadas, e o contrato de direção `.impeccable/surfaces/frontend-src-games-chess.md` (§8).
- **Mockups aprovados (07–08/10/2026), substituídos na mesa pelo de cima:** sessão de brainstorming local `.superpowers/brainstorm/1169302-1791432743/content/` (`xadrez-tabuleiro`, `xadrez-arcebispo`, `xadrez-terreno-v3`, `xadrez-recompensas-v2`, `xadrez-mesa`). A pasta é ignorada pelo git; esta spec descreve o que foi aprovado.

## 1. Objetivo

Jogar xadrez com um amigo ou contra a IA numa sala por link, com três cartas de caos que mudam o tabuleiro (Lava, Gelo e Névoa), uma IA que entende o caos, e uma mesa que parece motor de jogo, na Salle Privée, com terreno vivo e vitórias cheias de efeito. As outras três cartas da F3 (Troca de papéis, Mutação e Metamorfose) ficam para depois (§14). A F3 também **remove espectador e replay do projeto inteiro** (decisão 15).

## 2. Decisões tomadas nesta conversa

| # | Pergunta | Decisão |
|---|---|---|
| 1 | Forma da IA | **3 níveis** escolhidos pelo dono: Iniciante, Clube, Forte. Desde 25/12/2026 são 4: o Casual, entre os dois primeiros. |
| 2 | Cérebro da IA | **Híbrido:** o Stockfish (binário local, subprocesso) joga as posições limpas; a **nossa IA** (minimax) joga qualquer posição com caos. |
| 3 | Arquitetura do motor | **Um gerador só, peças por "átomos de movimento"**; a nossa IA usa o mesmo gerador. |
| 4 | Frequência do caos | **Mais lento + abertura limpa:** sem sorteio nas 5 primeiras fronteiras, depois a rampa sobe 5% por fronteira (~6 eventos em 40 lances). |
| 5 | Metamorfose (para depois, §14) | **Cada um na sua vez:** sorteada, os dois escolhem; jogada da mão, só o dono. |
| 6 | Névoa (substituída pela 19) | Cada jogador **só vê as próprias peças**; todas as do adversário somem. Jogada da mão, só o adversário fica na Névoa. |
| 7 | Eventos (substituída pela 16) | Os **6** da spec principal, sem novos. |
| 8 | IA por API (LLM) | **Nenhuma.** "IA" aqui é bot que pensa as jogadas. Nada de API paga de IA. |
| 9 | Ajudas | **Nenhuma dica e nenhum "melhor lance"**, nem durante nem depois da partida. |
| 10 | Ideias do HTML de referência | Entram: peças capturadas e vantagem de material; véu do último lance; relógios com destaque e décimos; lista de lances navegável; nome da abertura e livro da IA; análise no fim da partida (sem melhor lance); momentos-chave; moldura com coordenadas no desktop. Saem: dica, virar o tabuleiro, PGN, chat, ranking. |
| 11 | Voltar lance | **Só contra a IA, 1 vez por partida.** |
| 12 | Visual (substituída pela 22) | Casas **ouro velho e laca** (B); peças **art déco próprias**; Arcebispo "a mitra que vira cavalo"; Chanceler "o cavalo com a coroa da torre". |
| 13 | Terreno (revista pela 22) | **Matéria de verdade** em shader: Lava, Gelo e Névoa reais, **vivos enquanto o evento está ativo** (Lava flui e borbulha, Gelo solta vapor de gelo seco, Névoa anda). |
| 14 | Recompensas | A **escada do xadrez** (§8.6), com a Dama destruída em cacos e o xeque-mate em cena de cinema. |
| 15 | Espectador e replay | **Saem do projeto inteiro** (21, poker e xadrez). Quem chega atrasado espera no lobby. A verificação da seed vai para a tela de fim. |
| 16 | Cartas (18/10, substitui a 7) | **Só Lava, Gelo e Névoa**, como no mockup. Troca de papéis, Mutação e Metamorfose ficam para depois (§14). |
| 17 | Mão de caos (18/10) | **Como no mockup:** entre dois humanos, 1 carta no início e +1 a cada 15 lances completos, no máximo 2; contra a IA, o humano começa com 1 Gelo. **Sem Draft no xadrez.** Eventos só ligados ou desligados. |
| 18 | Gelo (18/10) | O escorregão **captura** a peça adversária da casa seguinte (nunca o rei), e o gelo que se forma sob uma peça a **prende** até derreter (nunca o rei). |
| 19 | Névoa (18/10, substitui a 6) | Cobre só **a metade do adversário**. |
| 20 | Onde o terreno cai (18/10) | **Perto da luta:** duas casas de cada lado, nunca vizinhas de um rei. |
| 21 | O caos e a IA (18/10) | O Stockfish joga o xadrez limpo; a nossa IA joga quando o caos toca a posição, e **entende mais caos quanto mais alto o nível**. |
| 22 | Visual (18/10, substitui a 12 e a 13) | A **mesa do motor** (§8): WebGL 2D, cristal contra obsidiana, moldura de laca entalhada, relógio de laca bordô, caderno de partidas, terreno como matéria. |

## 3. Regras e sala

### 3.1 Configuração da sala
| Campo | Valores | Padrão |
|---|---|---|
| Cadeiras | 2 (fixo) | — |
| Relógio | 5+3, 10+5, 15+10, sem relógio | 10+5 |
| Eventos (caos) | desligados ou ligados (aleatórios). No xadrez não há "escolhidos a dedo" nem draft (§14). | ligados |
| Completar com IA | sim/não | sim |
| Nível da IA | Iniciante, Clube, Forte | Clube |

### 3.2 A partida
- **Cores:** na 1ª partida da série, o motor sorteia quem joga de brancas (fluxo `deck`). Em cada revanche, quem jogou de pretas na anterior joga de brancas (o serviço passa a cor ao motor).
- **Regras clássicas completas:** roque, en passant, promoção, xeque, xeque-mate, afogamento.
- **Empates automáticos:**
  - afogamento;
  - repetição tripla, em que "posição" inclui peças (com tipo e estado temporário), vez, direitos de roque, en passant, terreno ativo, peças presas no gelo e eventos ativos;
  - 50 lances completos sem captura nem lance de peão;
  - material insuficiente: rei contra rei, rei e bispo ou cavalo contra rei, reis com bispos da mesma cor. Chanceler e Arcebispo sempre dão mate;
  - tempo esgotado quando o adversário não tem material para dar mate (pelo critério acima).
- **Abandonar:** a qualquer momento, com confirmação em dois toques.
- **Empate por acordo:** só entre dois humanos. A oferta vale até o adversário mover (mover recusa).
- **Voltar lance:** só contra a IA e 1 vez por partida, na vez do humano, depois de ele ter feito ao menos um lance.
  - Desfaz o último lance dele e a resposta da IA.
  - O tempo gasto não volta.
  - O estado inteiro volta, inclusive o do sorteio, então o caos que já tinha saído sai igual. Ninguém usa o botão para trocar de evento.
- **Turno de evento:** 1 lance completo. A fronteira fica depois do lance das pretas.
- **Fim:** xeque-mate, abandono, tempo, abandono por desconexão ou empate.

### 3.3 Relógio
- O motor guarda o tempo restante de cada lado e o incremento; ele nunca lê relógio.
- O **serviço** mede o tempo de cada lance (do começo da vez até a chegada da intenção) e grava `elapsed_ms` na ação **antes** de aplicar. O cliente nunca manda tempo.
- O motor desconta `elapsed_ms`.
  - Se ultrapassou o restante, a partida acaba por tempo e o lance não vale.
  - Senão, soma o incremento.
- O serviço agenda a ação de sistema `flag` para o instante em que o relógio da vez zera.
- **Recuperação:** depois de um reinício, a vez recomeça do tempo restante gravado; o tempo fora do ar não é cobrado.
- O tempo que a IA pensa é descontado do relógio dela.
- **Sem relógio:** não há `flag`, e a desconexão continua valendo (§3.4).

### 3.4 Desconexão e chegada atrasada
- **Desconexão:** a cadeira fica reservada por 90 s, com o relógio correndo. Depois, a ação de sistema `forfeit` encerra a partida (derrota por abandono), com ou sem relógio.
- **Chegada atrasada:** quem abre o link com a partida em andamento (ou com as 2 cadeiras ocupadas) fica no lobby, com "partida em andamento: você entra na próxima", e senta na próxima partida da série se houver cadeira. Vale também para o 21 e o poker (§7.4).

## 4. Eventos do xadrez

> **Revisto em 18/10/2026.** O xadrez joga só as três cartas do mockup `xadrez-motor` (Lava, Gelo e Névoa), com as regras dele. Troca de papéis, Mutação e Metamorfose ficam para depois (§14): o código delas fica no motor, fora do catálogo, com os seus testes. O Draft sai do xadrez.

> **Revisto em 24/12/2026.** O xadrez passa a ter dez cartas (regras versão 11). A mão, o relógio, quando cada carta age e as três que voltam estão na spec da onda 1, `2026-11-24-chaos-cards-wave-1-design.md` §12, que vale onde as duas discordam. Esta seção descreve as regras até a versão 10.

### 4.1 Relógio de caos e a mão
- **Relógio de caos do xadrez:**
  - nenhum sorteio nas fronteiras 1 a 5;
  - a partir da 6ª, a chance é `min(1, 0,05 × k)`, onde *k* conta as fronteiras desde o último anúncio sorteado (contando a partir da 6ª).
  - O agendador ganha parâmetros por jogo (`clock_step`, `clock_grace`). O 21 e o poker continuam com 0,10 e 0, exatamente como hoje.
  - Na fronteira em que uma carta jogada ainda espera (pretas, abaixo), o relógio não sorteia.
- **A mão de caos (como no mockup).** Sem Draft no xadrez. As cartas não passam de uma partida para a revanche.
  - **Dois humanos:** cada um recebe 1 carta no início e mais 1 a cada 15 lances completos (na fronteira 15, 30, 45…). A mão segura **no máximo 2**; a carta que passaria disso se perde. As cartas são sorteadas entre Lava, Gelo e Névoa (fluxo `draft`), primeiro para quem joga de brancas.
  - **Humano contra a IA:** o humano começa com **1 carta de Gelo** e não recebe outras. A IA não tem mão.
  - **Eventos desligados:** ninguém recebe carta.
  - O adversário vê só o verso das cartas (quantas são), nunca quais.
- **Jogar carta** (`play_card`): na própria vez, antes de mover, sem gastar o lance, e só com o tabuleiro **sem Lava, sem Gelo e sem nada anunciado** (`CARD_NOT_PLAYABLE` fora disso).
  - A carta é anunciada na hora e ativa na próxima fronteira.
  - **A carta das pretas espera uma fronteira a mais.** A fronteira vem logo depois do lance das pretas; sem essa espera, as brancas nunca teriam um lance para responder ao anúncio, como as pretas têm depois da carta das brancas.
  - O xadrez não tem "última rodada", então não há a recusa por fim de partida.

### 4.2 As cartas
| Evento (`id`) | Raridade | Dura | Jogada da mão | Efeito |
|---|---|---|---|---|
| **Lava** (`chess.lava`) | comum | 4 | simétrica | 4 casas perto da luta (§4.4), sorteadas **no anúncio** (fluxo `events`, públicas). A peça que termina o lance na Lava queima. |
| **Gelo** (`chess.ice`) | comum | 4 | simétrica | 4 casas perto da luta, sorteadas no anúncio. A peça que termina o lance no Gelo escorrega e pode capturar; a peça que já está na casa quando o gelo se forma fica presa (§4.5). |
| **Névoa** (`chess.fog`) | rara | 1 | só o adversário de quem jogou fica na Névoa | Quem está na Névoa deixa de ver a metade do adversário (§4.7). |

- **Incompatíveis:** Lava × Gelo.
- **Pontos de regra do xadrez:** `chess.terrain` (casas de Lava e Gelo ativas) e `chess.visibility` (Névoa por cadeira).

### 4.3 Regra de ouro: um evento nunca cria posição ilegal
- O caos não dá xeque nem mate sozinho: depois de qualquer ação, quem não está na vez nunca está em xeque.
- **A queima** que abriria uma linha até o rei adversário espera a próxima vez do dono.
- **O gelo que prende** não prende as peças de quem vai jogar se isso o deixaria sem nenhum lance legal (o caos não afoga nem dá mate).

### 4.4 Lava
*Revisado em 24/12/2026 (onda 1, §12.3, versão de regras 11):* jogada da mão, quem joga escolhe 4 casas em qualquer lugar; e a peça queima no começo da **próxima** vez do dono, não na segunda.

- **Onde o terreno cai (Lava e Gelo).** No anúncio, entre as casas **vazias** das fileiras 3 a 6 que não têm terreno ativo nem anunciado e **não são vizinhas de nenhum rei**:
  - **duas** nas fileiras 3 e 4 e **duas** nas fileiras 5 e 6;
  - em cada metade, cada casa ganha uma nota de disputa: 300 se as duas cores a atacam, 120 se só uma, mais 60 por peça nas 8 casas em volta, mais um sorteio de 0 a 80 (fluxo `events`);
  - das 5 melhores notas, sai uma entre as 3 primeiras, depois outra entre as 3 primeiras que sobraram.
  - Todo mundo sabe onde o terreno vai abrir.
- **Pousar:** a peça que termina um lance numa casa de Lava ativa (ou que está parada numa casa no instante em que ela ativa) começa a queimar.
  - Ela é removida **no início do 2º turno do dono depois de pousar**, se ainda estiver lá. Na prática, o dono tem o turno seguinte inteiro para tirá-la.
  - Atravessar a Lava não faz nada.
- **O rei nunca termina lance na Lava**, então um roque cujo rei terminaria nela é ilegal. A casa onde está um rei no instante da ativação não vira Lava, e a Lava fica com uma casa a menos.
- **Queima não é captura:**
  - gera o fato `piece_burned`;
  - a peça conta como perdida pelo dono e aparece na bandeja do adversário com a marca menta de caos.
- Quando a Lava expira, quem ainda está nela fica salvo.

### 4.5 Gelo
- As casas caem como as da Lava (§4.4). A casa onde está um rei no instante da ativação não vira Gelo.
- **Presa no gelo:** a peça (não rei) que está numa casa no instante em que o gelo se forma fica **presa** até o gelo derreter.
  - Ela não se move, mas continua atacando e pode ser capturada (a captura leva a trava junto).
  - Exceção da regra de ouro (§4.3): o lado que vai jogar nunca fica sem lance por causa da trava.
  - A peça que pousa no gelo depois, num lance, não fica presa: ela escorrega.
- **Escorregão:** a peça que termina o lance no Gelo anda **+1 casa** na direção do lance, se a casa existir, não tiver um muro e estiver **vazia ou com uma peça adversária que não seja o rei**; senão, fica no Gelo.
  - **Captura no escorregão:** a peça adversária da casa seguinte é derrubada e conta como capturada. Um lance pode capturar duas vezes: na casa tocada e no escorregão.
  - **Torre, bispo, dama e rei:** escorregam na direção do lance.
  - **Cavalo:** escorrega 1 casa na direção da **perna longa** do L (g1→f3 escorrega para f4).
  - **Peão:** escorrega na direção do lance, inclusive na diagonal depois de uma captura, e pode capturar no escorregão.
    - Se escorregar até a última fileira, promove; a escolha da peça vai junto com o lance.
    - Um avanço de 2 casas que escorrega não cria en passant.
  - **Roque:** não escorrega.
  - **Sem cadeia:** cair noutro Gelo não escorrega de novo.
- **Legalidade:** vale a casa **final**. O lance só é legal se, depois do escorregão, o próprio rei não estiver em xeque.
- A lista de lances legais traz, para cada lance, a casa tocada e a casa onde a peça termina (`to` e `lands`).

### 4.6 (para depois) Troca de papéis
Fica para depois (§14). A regra aprovada em 08/10/2026 está no histórico deste arquivo.

### 4.7 Névoa
- **Enquanto ativa (1 turno de evento),** quem está na Névoa:
  - deixa de ver as peças do adversário que estão **na metade dele** (fileiras 5 a 8 para quem joga de brancas, 1 a 4 para quem joga de pretas);
  - continua vendo as peças do adversário na própria metade, as próprias peças, o terreno e os eventos;
  - não vê os lances do adversário que **começam ou terminam** na metade escondida: eles aparecem como "…", sem o véu do último lance;
  - recebe "você está em xeque" (anel no rei), sem dizer de onde.
- **Quem fica na Névoa:** sorteada, os dois (cada um perde a metade do outro); jogada da mão, só o adversário de quem jogou (ele perde a metade de quem jogou).
- **Lances legais:** continuam vindo do servidor, então o xeque vale.
  - Pequeno vazamento aceito: o fim do caminho de uma peça deslizante revela que algo bloqueia.
- **O servidor filtra a `view`**; peças escondidas nem chegam ao navegador. Enquanto a Névoa vale, a visão de quem está nela também esconde os direitos de roque do adversário, o en passant, a contagem dos 50 lances, a abertura, o material, as capturas dos lances escondidos e o xeque e o garfo dos meus lances.
- **Memória do bot:** a visão de um bot na Névoa traz `memory`, a última posição que aquela cadeira viu antes da Névoa. A interface não desenha essa memória.
- **Fim:** quando a Névoa expira (ou a partida acaba), os lances escondidos aparecem na lista.

### 4.8 (para depois) Metamorfose e Mutação
Ficam para depois (§14). As regras aprovadas em 08/10/2026 estão no histórico deste arquivo.

## 5. Motor

### 5.1 Representação
- `backend/app/engine/chess/`, só stdlib, como os outros motores.
- **Tabuleiro:** tupla de 64 casas (a8 = 0 … h1 = 63).
- **Peças:** cada peça tem cor, **átomos de movimento** (bits: peão, cavalo, bispo, torre, rei), rótulo de exibição e, se for temporária, o tipo de volta e o prazo.
  - Dama = bispo + torre. Chanceler = torre + cavalo. Arcebispo = bispo + cavalo.
  - O enxerto soma um átomo por um prazo.
- **Estado imutável** (dataclasses congeladas):
  - tabuleiro, vez, direitos de roque, en passant e contadores;
  - relógios, terreno com prazos, peças queimando com o turno de remoção, mudanças agendadas por cor;
  - peças presas no gelo, a carta jogada que ainda espera, oferta de empate, voltar lance (`undo`: o estado antes do último lance do humano);
  - histórico de lances com o instantâneo de cada posição;
  - agendador, mãos de caos, RNG e resultado.

### 5.2 Gerador e legalidade
- **Lances pseudo-legais** por átomo:
  - deslizantes por raio;
  - cavalo e rei por salto;
  - peão com avanço simples e duplo, capturas, en passant e promoção;
  - roque com as casas livres e não atacadas.
- **Aplicar o lance** cobre o escorregão no Gelo. O lance é **recusado se o próprio rei fica atacado**.
- **Ataque ao rei:** varredura a partir do rei por raios e saltos, conferindo os átomos da peça encontrada. Funciona com qualquer peça combinada.
- **Perft:** no modo clássico, bate 100% com o python-chess (oráculo só de teste).
- **Uso pela IA:** ela usa o mesmo gerador, com copiar-e-aplicar sobre as tuplas.

### 5.3 Ações
| Ação | Quem | Campos |
|---|---|---|
| `move` | jogador na vez | `from`, `to`, `promotion?`, `elapsed_ms` (preenchido pelo serviço) |
| `play_card` | jogador na vez, antes de mover | `index` |
| `resign` | qualquer jogador, a qualquer momento | — |
| `offer_draw` / `accept_draw` | só entre humanos | — |
| `takeback` | humano contra a IA, 1 vez | — |
| `flag` / `forfeit` | sistema | `seat` |

### 5.4 Visão (`view(state, seat)`)
- **Tabuleiro** (filtrado pela Névoa), casas do terreno ativo e anunciado, as peças presas (`terrain.locked`) e os selos de queima.
- **Meus lances legais:** `{from, to, lands, capture, promotion_options?}`; as opções de promoção.
- **A mão:** a regra (`deal`, `ice` ou nenhuma), quando chega a próxima carta, as minhas cartas e quais posso jogar; do adversário, só quantas são.
- **Relógios:** restante de cada lado e de quem é a vez. O serviço acrescenta, fora do motor, o instante do servidor em que a vez começou, para o cliente contar.
- **Histórico:**
  - por lance: a peça, as casas, a captura, a peça derrubada no escorregão (`knocked`), o xeque, o mate, a promoção, o escorregão, o roque, o garfo e o instantâneo da posição como aquela cadeira o viu;
  - eventos como linhas próprias;
  - lances escondidos pela Névoa como "…".
- **Capturadas** de cada lado (com a marca de queima) e a vantagem de material (P 1, C 3, B 3, T 5, D 9, Arcebispo 7, Chanceler 8).
- **Abertura atual** (família e código ECO), enquanto a posição estiver no livro.
- **Xeque** (a casa do rei em xeque), o último lance (se visível), a oferta de empate, se o voltar lance está disponível e o resultado.
- **Para bots:** `memory` na Névoa (§4.7).
- **Informação oculta:** nada sai da `view`, e as mãos de caos alheias nunca saem (spec principal §5.5).

### 5.5 Notação e abertura
- **Notação algébrica com as letras da língua de quem lê** (revisto em 18/10/2026, como no caderno do mockup `xadrez-motor`): R D T B C em português (Cf3, Bxd5+, a8=D), K Q R B N em inglês. O motor manda o lance estruturado; o front escreve (`notation.ts`). Um lance escondido pela Névoa fica "…" até ela se dissipar. A notação figurativa (♞e4) volta a ser considerada quando entrarem Chanceler, Arcebispo e enxertos (§14).
- **Livro de aberturas:**
  - a lista do Lichess (`lichess-org/chess-openings`, CC0, cerca de 3.400 linhas) vira um **módulo Python gerado** (`openings_data.py`) por um script de desenvolvimento, porque o motor não lê arquivo;
  - as famílias têm nome traduzido no front (`openings.ts`, ao lado da notação); as variantes ficam como no original.

## 6. IA

### 6.1 Quem decide cada lance
1. **No livro:** um lance sorteado (fluxo `bots`) entre as linhas do livro que passam pela posição.
2. **Posição limpa** (nenhum evento ativo ou anunciado, só peças comuns, sem Névoa): o **Stockfish**.
   - Subprocesso UCI no container da API, 1 thread, hash de 16 MB, cerca de 300 ms por lance.
   - O nível usa o limitador de força dele, e **erra de propósito** de vez em quando (§6.3): esses lances são da nossa IA.
   - O lance volta conferido contra os lances legais.
3. **Qualquer caos:** a **nossa IA**:
   - minimax com alpha-beta e aprofundamento progressivo, limitado por um **orçamento de posições** (o motor não lê relógio);
   - busca de quiescência nas capturas;
   - ordenação por tabela de transposição, capturas valiosas primeiro e lances "assassinos";
   - avaliação por material, tabelas de posição por peça (com valores para Chanceler e Arcebispo) e termos de caos (§6.2).
4. **Falha do Stockfish** (ausente, travado, lance inválido ou tempo esgotado): a nossa IA decide. A mesa nunca congela.

### 6.2 Como a nossa IA enxerga o caos
- **Lava ativa:** uma peça que não consegue sair a tempo conta como perdida; pisar na Lava pesa contra.
- **Lava anunciada:** as casas que vão abrir pesam contra.
- **Fronteira dentro da busca:** quando cai no horizonte, a busca aplica a ativação. A IA se prepara para o evento do próximo turno.
- **Gelo:** o gerador já calcula o escorregão, a captura no escorregão e as peças presas; uma peça presa pesa contra o dono.
- **Névoa:** busca sobre a própria visão mais a `memory`, escolhendo entre os lances legais que vieram na visão.
- **Quanto cada nível entende (decisão 21):**
  - **Iniciante** não vê o escorregão nem o terreno anunciado e teme pouco a Lava;
  - **Casual e Clube** entendem a Lava e o Gelo ativos, mas não o anunciado;
  - **Forte** entende tudo: usa o escorregão para capturar, prende peças no gelo, tira as suas da Lava e se prepara para o evento anunciado.
  - O lance escolhido numa visão parcial do caos é sempre conferido contra os lances legais de verdade.

### 6.3 Níveis
**A dificuldade de cada nível é uma linha de números** em `backend/app/engine/bots/chess_levels.py`, e em nenhum outro lugar (pedido do dono em 25/12/2026, que achou o Iniciante difícil demais: o Stockfish mais fraco que existe ainda joga perto de 1.320 pontos).

| Nível | Erra de propósito | Joga fora, no máximo | Stockfish entre os erros | Nossa IA |
|---|---|---|---|---|
| Iniciante | 60 lances em 100 | 5 peões | 1.320, o mínimo dele | 600 posições por lance |
| Casual | 20 em 100 | 2 peões e meio | 1.320 | 2.000 |
| Clube | nunca | | 1.700 | 5.000 |
| Forte | nunca | | 2.100 | 16.000, uns 2 s |

- **O erro:** a sorte (fluxo `bots`) diz se o lance é um erro e quanto ele joga fora, de nada até o teto do nível; a nossa IA joga o lance mais perto disso. Vale em toda posição, com ou sem caos. Se qualquer outro lance custa mais que o teto, como não retomar uma dama, o nível joga o certo. Um erro pode deixar passar um mate. Antes de escolher, todo nível olha cada lance ao menos uma vez, por menor que seja o orçamento dele.
- **Medido em 25/12/2026:** o Casual fica uns 230 pontos abaixo do Stockfish mais fraco (perto de 1.090), e o Iniciante uns 440 abaixo do Casual (perto de 650).
- **Para mudar um nível:** edite a linha dele e rode `uv run python scripts/calibrate_chess.py <nível>` (cerca de um minuto, fora do CI). O script põe o nível, como ele joga no servidor, contra o de baixo, contra outro nível ou contra uma força do Stockfish, e diz quantos pontos os separam e quanto tempo leva um lance. Um teste cobra que cada nível seja pelo menos tão bom quanto o anterior em todos os números.
- **A run solo usa os mesmos níveis** nos rivais: depois de mudar um, meça de novo as chances do xadrez dela (`scripts/run_odds.py`).

### 6.4 Onde roda
- **Decisões dos bots:** num **pool de processos** (2 workers) criado no início da API, para os três jogos.
  - Cada decisão é calculada **uma vez**. Isso fecha a pendência da F2 em que a decisão do bot era calculada duas vezes.
  - Cada decisão usa o fluxo `bots:{versão}:{cadeira}` e vai para o log como hoje.
- **Stockfish:** um processo só, com uma fila. Sem o binário, o servidor sobe com um aviso e a nossa IA joga tudo.

### 6.5 Análise do fim da partida
- **Em segundo plano**, depois do fim: a posição de cada lance é avaliada uma vez.
  - Posições limpas: Stockfish, profundidade 12, as 2 melhores linhas.
  - Posições com caos: a nossa IA, com orçamento fixo, as 2 melhores linhas.
- **Escala comum:** a nota vira chance de vitória, `50 + 50 × (2 / (1 + e^(−0,00368 × cp)) − 1)`. Mate vale 100 ou 0.
- **Marcas** (do ponto de vista de quem jogou):
  - **??** quando a chance cai 30 pontos ou mais;
  - **?** quando cai 15 ou mais;
  - **!** quando o lance jogado era o melhor e o segundo melhor perdia 15 pontos ou mais.
  - **Nunca mostra qual lance era melhor.**
- **Momentos-chave:** até 4, montados por regras fixas a partir de:
  - as maiores viradas;
  - os eventos de caos que mudaram 10 pontos ou mais (queima, escorregão decisivo, troca);
  - o "havia mate em N e passou" (N ≤ 3).
  - Cada um vai com o tipo, o lance, a peça, a casa e as chances antes e depois. O front traduz as frases-modelo (PT/EN).
- **Detecção simples de padrões no motor:** garfo (a peça movida ataca 2 ou mais peças adversárias de valor maior que o dela, ou o rei e mais uma), peça largada sem defesa, queima e escorregão.
- **Entrega:** grava em `matches.analysis` e manda aos membros da sala pela mensagem WS `match_extras`. Também fica no estado da sala até a próxima partida terminar.
- **Custo:** uma análise por vez no servidor (fila). O limite é a profundidade e o orçamento; o tempo total esperado é menor que 1 min.

## 7. Plataforma

### 7.1 Sala e adaptador
- **`ChessRoomConfig`** entra na união por `game` (`seats` fixo em 2, `clock`, `ai_level`, eventos ligados ou desligados, `fill_with_bots`).
- **Adaptador do xadrez** no registro `GAMES`:
  - monta a config do motor, com a cor de brancas, as cadeiras que podem voltar lance (humano contra bot) ou oferecer empate (dois humanos) e a regra da mão (`deal` entre dois humanos, `ice` para o humano contra a IA);
  - define o nível do bot;
  - o timer é do tipo **relógio**;
  - na desconexão, `forfeit` em vez de bot;
  - codec das ações da §5.3.
- **Timers:** o `MatchService` ganha o tipo "relógio".
  - O prazo é o tempo restante da vez, lido da visão do motor.
  - O serviço carimba `elapsed_ms` nas ações de lance, inclusive nas dos bots.
- **Abandono:** `forfeit` depois dos 90 s, pelo mesmo `_grace_expired`, com uma ação de abandono do adaptador no lugar do "bot assume".

### 7.2 Bots, Stockfish e análise
- **`BotRunner`** (serviço): pool de processos, decisão única por vez, e a ordem livro → Stockfish → nossa IA no xadrez.
- **`StockfishClient`** (serviço, I/O): UCI assíncrono, fila, limite de tempo, reinício se o processo morrer.
- **`AnalysisService`:** fila, avaliação, momentos-chave, gravação, `match_extras`.
- **Pureza:** a parte pura (posição limpa, FEN, livro, busca, avaliação, padrões) fica em `app/engine/chess` e `app/engine/bots/chess`, e o I/O fica nos serviços.

### 7.3 Protocolo e dados
- **Protocolo:**
  - `match_view.view` ganha `ChessView` na união por jogo;
  - o envelope ganha `clock_started_at` (instante do servidor);
  - a mensagem nova `match_extras {match_id, analysis}`;
  - tipos regenerados (`npm run gen:api`); o catálogo público filtra por jogo.
- **Dados:**
  - `matches.game` aceita `'chess'`;
  - coluna nova `matches.analysis` (JSONB, nula);
  - as ações vão para `match_actions` como hoje.
- **`rules_version`:** não muda. O 21 e o poker geram as mesmas partidas, porque os parâmetros novos do agendador têm o valor de hoje como padrão.
- **Docker e CI:**
  - `apt-get install stockfish` na imagem da API (`/usr/games/stockfish`, configurável por `CURINGA_STOCKFISH_PATH`) e no CI, para um teste de integração;
  - o python-chess entra só como dependência de desenvolvimento (GPL, nunca vai para a imagem).

### 7.4 Remoção de espectador e replay (21, poker e xadrez)
- **Sai:**
  - a página `/replay/:id` e as rotas `GET /api/replays/{match_id}`;
  - o `build_replay`;
  - `replay_view` dos motores e do protocolo `GameRules`;
  - a visão de espectador na difusão da sala;
  - os links para replay;
  - os testes e o E2E correspondentes.
- **Fica:**
  - o event sourcing e a recuperação no boot;
  - o commit no início e a seed revelada em `match_over`;
  - a CLI `verify`, cujo `verify_match` se muda para um serviço próprio (`app/services/verification.py`).
- **A verificação no navegador** (`net/verify.ts`) passa para a **tela de fim**: "✓ Partida verificada".
- **Membros da sala sem cadeira** recebem só o estado do lobby.
- O `CLAUDE.md` e o README deixam de citar replay.

## 8. Frontend

> **Revisto em 18/10/2026: a mesa do motor.** A mesa sai do mockup `.superpowers/brainstorm/xadrez-motor/` (`index.html`, `engine.js`, `bake.js`, `scene.js`, `audio.js`), que o dono jogou no desktop e no celular em seis rodadas (16 a 18/10/2026), e do contrato de direção `.impeccable/surfaces/frontend-src-games-chess.md` ("O caderno de partidas"). O mockup é a referência de visual, movimento e som; as regras, os lances legais, os relógios e o caos vêm sempre do servidor. Esta seção substitui a versão de 08/10 (peças SVG art déco e terreno em camadas `canvas`).

### 8.1 O motor de render
- **WebGL 2D com cara de motor de jogo:** os modelos (peças, moldura, relógio, caderno) são assados uma vez em sprites a partir de SDF, com normal, profundidade e material, e iluminados a cada quadro; pós-processo e partículas por cima.
- **Câmera ortográfica 3/4:** 46° no desktop e 56° no celular. No celular, a altura que sobra aprofunda o plano do tabuleiro em até 15% (casas mais fundas, mesmas peças); a largura vem primeiro.
- **Nitidez:** o render usa sempre a densidade da própria tela (celular até 4x, desktop até 2x), nunca menos. As peças são assadas a cerca de 2x o tamanho na tela. Os aros dourados misturam por cobertura e o especular tem anti-serrilhado (Toksvig), para não piscar.
- **Aparelho lento:** liga o modo leve (menos partículas e efeitos); a resolução não cai. Nada desenha com a aba escondida.
- **Sem WebGL** (ou com o WebGL desenhado no processador, sem placa de vídeo): um tabuleiro 2D plano equivalente, jogável, com os mesmos dados: as placas, os relógios correndo, o último lance, o xeque e o caderno de partidas em texto ao lado (no celular, em "Jogadas"). O caderno em texto também fica na mesa 3D para leitores de tela.
- **Código:** `frontend/src/games/chess/` em TypeScript; GSAP para as linhas do tempo (como na mesa do poker); sem biblioteca de 3D.

### 8.2 A mesa e os objetos
Tudo em volta do tabuleiro tem o mesmo realismo e a mesma resolução dele.
- **Mesa:** jacarandá escuro sob verniz, com o ambiente da mesa do poker (a lâmpada que anda e a poeira na luz). A luz pende uma fileira para quem joga.
- **Tabuleiro:** casas de ouro velho escovado e de laca verde espelhada, numa **moldura de laca preta entalhada** com filete de latão, cantoneiras de latão e as coordenadas gravadas em plaquinhas de latão (um glifo de alta resolução por letra). No celular, as coordenadas ficam no canto das casas da borda.
- **Peças:** **cristal** (brancas, leitoso o bastante para destacar no ouro, com contorno de tela) contra **obsidiana** (pretas, espelhando a lâmpada). Só um brilho curto na base de cada peça, dentro da própria casa. Os lados se chamam "Branco" e "Preto".
- **Relógio:** caixa de laca bordô com latão e mostradores de vidro preto. O tempo fica sempre dentro da janela. A cada lance, o relógio dá um tranco e o botão bate. Abaixo de 20 s aparecem os décimos; abaixo de 10 s, `danger`.
- **Caderno de partidas:** um livro de couro aberto, modelado, com a tinta curvada nas páginas. Os lances à esquerda; o registro do caos e o nome da abertura à direita. O resultado é escrito a tinta no fim.
- **Capturadas:** deitadas diante do relógio, uma por tipo, com um selo redondo "×N" preso no canto da própria peça. A vantagem de material aparece como "+N".
- **Placas:** a do adversário acima do tabuleiro (nome, nível da IA, cartas na mão como versos); a minha abaixo, com as ações.
- **Cartela de caos:** o evento ativo com os turnos que restam e a pílula "Próximo turno: …".

### 8.3 Composição
- **Desktop (1440 × 900):** o tabuleiro no centro (cerca de 640 px), com a moldura inteira à vista; o caderno à esquerda (cerca de 340 × 370); o relógio à direita, girado 20°, com as capturadas à frente; a cartela de caos no alto; as placas acima e abaixo do tabuleiro.
- **Celular (360 × 740 em diante):** cada coisa na sua faixa e **nada por cima do tabuleiro**: a cartela e o botão "Jogadas"; a placa do adversário; as capturadas dele; o tabuleiro; as minhas capturadas; a minha placa com o relógio; as ações. A moldura inteira cabe com 4 px de margem lateral, e o tabuleiro ocupa a altura que sobra (a barra do navegador do Android encurta a tela).
- **"Jogadas" no celular:** um botão pequeno no canto de cima abre o caderno em tela cheia, com os dois relógios nos cantos. Não se joga com ele aberto.
- Nada rola na horizontal a 360 px.

### 8.4 Jogar
- **Tocar:** a casa tocada decide (a imagem de uma peça só conta sobre casas vazias). Tocar na peça mostra os destinos; um segundo toque na peça selecionada a solta. Os pontos dos lances legais são desenhados **acima das peças e da Névoa**. Arrastar funciona com o dedo e o mouse.
- **Teclado:** setas e Enter, com nomes acessíveis ("e4, peão branco") e uma região viva que narra cada lance, cada efeito do caos e o fim.
- **O lance:** a peça sobe, viaja e pousa com peso; o relógio leva o golpe; o lance aparece a tinta no caderno; o véu do último lance fica nas duas casas.
- **Promoção:** uma folha com Dama, Torre, Bispo e Cavalo, desenhadas com as próprias peças de cristal ou obsidiana. Ela não existe no mockup e passa por um mockup antes do código.
- **A mão de caos:** as minhas cartas com "Jogar" (apagadas quando não dá, com o motivo); as do adversário como versos na placa dele; "Nova carta na mão: …" quando chega uma.
- **Ações:** Abandonar (dois toques), Voltar lance (contra a IA, 1 vez) ou Propor empate (entre humanos), e Revanche no fim.
- **Navegar no histórico:** tocar num lance do caderno mostra aquela posição, com a pílula "lance 12 · voltar ao vivo". Não se move nesse modo.

### 8.5 Terreno vivo
O terreno é matéria (laranja, azul e fumaça), uma exceção documentada à regra "menta e ultravioleta só no caos".
- **Anunciado:** as casas aparecem marcadas no tabuleiro um turno antes.
- **Lava:** uma **cratera** que rompe o tabuleiro, com borda carbonizada, crosta e veios incandescentes, bolhas, o ar tremendo de calor e luz laranja nas peças vizinhas. Ao abrir: faíscas, fumaça, um tremor e um ronco.
  - **Pousar:** faíscas, fumaça e o selo "2º turno: queima".
  - **Queimar:** a peça carboniza de baixo para cima, com chamas, fumaça e brasas, e deita na bandeja do adversário com a marca menta.
- **Gelo:** uma **placa grossa** com névoa fria escorrendo, sem faixa de luz que passa. Ao formar: o gelo cresce e solta vapor.
  - **Escorregar:** a peça desliza a casa a mais, com balanço e um sopro de geada; com vítima à frente, desliza rápido e a derruba.
  - **Presa:** a geada sobe na peça presa; tocar nela diz "presa no gelo até ele derreter"; quando derrete, ela solta.
- **Névoa:** cobre só a metade do adversário e é desenhada sob as peças. As peças dele ali somem. Em volta das minhas peças dentro dela, a névoa fica de pé como uma parede iluminada que se enrola devagar, e cada peça minha mantém a casa inteira limpa, de bordas retas. A minha carta de Névoa sopra frio sobre a minha metade (é a outra tela que perde a vista).
- **Movimento reduzido:** nada anima; o terreno aparece pronto; a peça queimada some e o selo explica.

### 8.6 A escada do xadrez (recompensas)
Cada degrau soma um momento próprio aos de baixo. Os comuns já são cheios.

| Degrau | Momento | Assinatura |
|---|---|---|
| 1 | comer um peão | a peça voa para a minha bandeja com poeira e um baque; "+1" pula |
| 2 | comer cavalo, bispo ou torre | **hit-stop** e tranco; a peça comida **estilhaça como vidro** (cacos recortados da própria imagem), com poeira, onda de choque, faíscas douradas e brilhos; a lâmpada pulsa; "+N" com acorde |
| 3 | xeque | "Xeque" carimba sobre o rei com onda de choque, o rei treme e a tela dá um tranco |
| 4 | comer a Dama | hit-stop longo e clarão; a Dama explode em cacos com a coroa, duas ondas de choque, uma chuva de ouro, o ouro varre o tabuleiro; "Dama!" com fanfarra, confete e "+9" |
| 4 | promoção | brilho e anel de luz; o peão vira a peça nova com um salto, ao som de sinos |
| 5 | xeque-mate | cena de cerca de 5 s, abaixo; depois, o resultado escrito no caderno |

- **A cena do xeque-mate:**
  1. a sala apaga, um holofote prende o rei vencido e a câmera chega perto, ao som de dois batimentos;
  2. o rei **racha em fissuras ramificadas**, com luz vazando e um rangido;
  3. ele **estilhaça em câmera lenta** (cacos de Voronoi), com duas ondas de choque;
  4. o exército vencido **vira areia**, das peças mais perto do rei para as mais longe: cada uma desmorona de cima para baixo e a areia amontoa na própria casa;
  5. "Xeque-mate" bate letra a letra; quando eu venço, confete, chuva de ouro e fanfarra; quando perco, um baque surdo.
  - Tocar pula a cena.
- **Golpes contra mim:** a minha peça comida também quebra como vidro, sem festa, com um baque surdo; a minha Dama cai pesada; o xeque contra mim acende o anel em `danger`.
- **Caos:** a peça adversária queimada entra na minha bandeja com "+N" e a marca menta.
- **Sons:** os do mockup (`audio.js`, sintetizados) mais as amostras CC0 já no projeto.
- **Movimento reduzido:** só o texto e o valor; o tabuleiro mostra o estado final.

### 8.7 Tela de fim
- O resultado é escrito a tinta no caderno ("1-0 · xeque-mate no 24º lance"), e a linha de ações oferece Revanche e Voltar ao lobby.
- **Análise** (§6.5): o gráfico da chance de vitória, as marcas ?? ? ! nos lances do caderno e os momentos-chave, com "analisando…" até chegar o `match_extras`.
- "✓ Partida verificada" (seed contra o commit, no navegador).
- A análise e a verificação não existem no mockup: passam por um mockup no visual do motor antes do código.

### 8.8 Hub e sala
- O cartão do **Xadrez** na escolha de jogo.
- O formulário da sala: relógio (5+3, 10+5, 15+10, sem relógio), caos ligado ou desligado, nível da IA (Iniciante, Clube, Forte).
- O lobby com 2 cadeiras.

### 8.9 Mudanças no `DESIGN.md`
- **§6, exceção para o terreno:** enquanto ativo, o terreno do xadrez também se move em repouso (Lava, Gelo e Névoa), além dos loops da mesa do poker. Nada disso aparece com movimento reduzido.
- **§2 e §9, cores do terreno:** a exceção de matéria da §8.5.
- **Seção nova "Mesa de xadrez":** o motor de render, os materiais, a mesa e os objetos, a composição, o terreno, a escada e a cena do mate.

## 9. Testes

- **Gerador de lances:**
  - perft contra o python-chess nas posições de referência (a inicial, a Kiwipete e as posições 3 a 6 do chessprogramming), com 100% de igualdade;
  - uma propriedade (hypothesis): em partidas aleatórias, os lances legais são iguais aos do python-chess.
- **Regras:**
  - roque, en passant e promoção;
  - os empates: repetição com terreno, 50 lances, material insuficiente com peças combinadas, tempo contra material insuficiente;
  - o relógio, com incremento, `flag` e recuperação;
  - abandono e empate por acordo;
  - voltar lance (1 vez, só contra a IA, com o caos igual depois).
- **Caos:**
  - **Lava:** o prazo da queima, a casa sob o rei, o rei que não pousa, o roque bloqueado;
  - **Onde o terreno cai:** duas casas por metade, vazias, nunca vizinhas de um rei, nem sobre terreno;
  - **Gelo:** o escorregão de cada peça, a perna longa do cavalo, o peão que promove escorregando, o avanço duplo sem en passant, a captura no escorregão (nunca o rei, inclusive a dupla), o que nunca encadeia, a legalidade na casa final; a peça presa (não move, ataca, é capturada, solta ao derreter, nunca o rei, nunca deixa quem joga sem lance);
  - **Névoa:** a visão sem as peças adversárias da metade dele, com as da minha metade à vista, os lances escondidos só quando começam ou terminam na metade escondida, a jogada da mão cegando só o adversário, a `memory` do bot;
  - **A mão:** as cartas no início e a cada 15 lances, o limite de 2, o Gelo contra a IA, o tabuleiro limpo para jogar, a espera da carta das pretas; as incompatibilidades.
- **Propriedades do motor:**
  - a **regra de ouro**: depois de qualquer ação, quem não está na vez nunca está em xeque;
  - determinismo pela seed e pelo log;
  - a partida sempre termina.
- **Adversariais:**
  - a Névoa não vaza peça escondida;
  - nenhuma visão vaza mão de caos alheia;
  - o cliente não consegue mandar `elapsed_ms`;
  - ações fora de vez são recusadas;
  - não há rota de replay.
- **IA:**
  - a nossa IA vence um bot de lances aleatórios em 100 partidas;
  - ela resolve uma bateria de mates em 1 e em 2, inclusive com Chanceler e Arcebispo;
  - ela foge da Lava anunciada e respeita o orçamento;
  - o cliente do Stockfish é testado contra um motor UCI falso, com um teste de integração no CI usando o binário real;
  - a falha do Stockfish passa a decisão para a nossa IA.
- **Análise:** sequências fixas de avaliação geram as marcas e os momentos-chave esperados; a análise de uma partida curta termina no limite.
- **Integração:**
  - uma sala contra a IA joga até o fim;
  - o tempo esgota;
  - a desconexão de 90 s dá derrota;
  - um reinício no meio retoma o relógio;
  - quem chega atrasado espera no lobby;
  - o `match_extras` chega;
  - o 21 e o poker continuam passando sem espectador nem replay.
- **Frontend:**
  - tocar, arrastar e jogar pelo teclado;
  - a folha de promoção e a mão de caos;
  - o formato do relógio;
  - a navegação no histórico;
  - a Névoa só na metade do adversário;
  - a tela de fim com a análise;
  - o `detect` da escada e cada degrau com e sem movimento reduzido;
  - o fallback sem WebGL.
- **E2E:**
  - uma partida contra a IA no desktop e no celular (`isMobile`, sem rolagem lateral a 360 px) até o fim, com eventos e a tela de fim verificada;
  - dois navegadores com empate por acordo;
  - o lobby para quem chega atrasado.

## 10. Entregas (um PR por etapa, nesta ordem)

**Parte 1, o servidor (feita, PRs #74 a #84):**
1. **Remover espectador e replay** do 21 e do poker (a §7.4, inclusive mover o `verify_match` para fora de `replays`).
2. **Agendador:** parâmetros do relógio de caos por jogo.
3. **Núcleo do xadrez:** tabuleiro, átomos, gerador, legalidade, roque, en passant, promoção, empates e o perft contra o python-chess.
4. **Motor do xadrez:** `GameRules`, relógio no estado, as ações, histórico e notação, capturadas e material, `view`, a abertura.
5. **Eventos do xadrez:** as 6 cartas de 08/10, a regra de ouro, o Draft, as cartas da mão, a Névoa na visão e a `memory`.
6. **A nossa IA:** busca, avaliação, caos, livro e níveis.
7. **Stockfish e o cérebro híbrido:** o pool de processos e o script de calibração.
8. **Plataforma:** `ChessRoomConfig`, o adaptador, o timer de relógio, o `forfeit`, o protocolo, Docker e CI com o Stockfish.
9. **Análise e momentos-chave:** `AnalysisService`, `matches.analysis` e `match_extras`.

**Parte 2, as regras do mockup e a mesa (revista em 18/10/2026):**

10. **O terreno do mockup:** as casas perto da luta, o Gelo que captura e que prende, a Névoa na metade do adversário (§4.4, §4.5, §4.7), com o `RULES_VERSION` 5.
11. **Só Lava, Gelo e Névoa:** o catálogo com as três cartas (as outras três ficam no código, fora dele), a mão do mockup, a espera da carta das pretas, o xadrez sem Draft e com eventos só ligados ou desligados (§3.1, §4.1, §4.2).
12. **A IA e o caos por nível** (§6.3).
13. **A mesa, parte 1, o motor:** o render WebGL, o assado das peças e dos objetos, a mesa, a moldura, o relógio, o caderno, as capturadas e as placas, no desktop e no celular, desenhando a `view` do servidor; o fallback sem WebGL.
14. **A mesa, parte 2, jogar:** tocar, arrastar e teclado, a folha de promoção, a mão de caos, as ações, o histórico, a ligação com o protocolo, o hub e a sala (o `GAMES` ganha o xadrez só aqui, com a mesa pronta).
15. **Terreno vivo:** Lava, Gelo, presa, escorregão e Névoa na mesa, com o movimento reduzido.
16. **Recompensas e tela de fim:** a escada, a cena do mate, os sons, a análise e a verificação. Inclui o `DESIGN.md` da §8.9.
17. **E2E e partidas reais:** o dono joga uma partida antes do último PR, como na mesa do poker.

## 11. Critérios de aceite da F3

1. Uma sala joga xadrez até o fim, com um amigo ou com a IA nos 4 níveis, no desktop e no celular, com o caos ligado e desligado e nos 4 relógios.
2. O perft bate 100% com o python-chess, e a mesma seed com o mesmo log reproduz a partida (propriedade).
3. A Névoa só vaza o que os lances legais vazam, e nenhuma visão vaza informação oculta (adversariais).
4. Um reinício da API não perde a partida, e o relógio retoma.
5. A IA decide em até 2 s (p95) na máquina de produção, e a mesa nunca congela, nem sem o Stockfish.
6. O 21 e o poker funcionam sem espectador e sem replay, e `/replay/...` cai na página de "não encontrado".
7. O terreno vivo e a escada rodam lisos na build de produção do celular de referência (medido como na mesa do poker); com movimento reduzido, nada anima.

## 12. Fora de escopo

O que a §14 deixa para depois, os cenários de xadrez curto da run (F4), PGN, dicas e qualquer "melhor lance", LLM ou API paga de IA, motores online, espectador, replay, pré-lance, xadrez 960, empate oferecido à IA, voltar lance entre humanos, eventos novos, virar o tabuleiro e chat.

## 13. Mudanças na spec principal

- **§1 e §4.3:** a verificação "✓" sai do replay e vai para a tela de fim. Não há replay por link.
- **§4.1:** `replay_view` sai do contrato `GameRules`.
- **§5.1:** o relógio de caos ganha parâmetros por jogo; no xadrez, sem sorteio nas 5 primeiras fronteiras e com 5% por fronteira.
- **§6:** não há espectador. Quem chega com a partida em andamento ou com a mesa cheia espera no lobby e senta na próxima. No xadrez, o abandono por desconexão é o `forfeit`.
- **§7.3:** os números finos ficam nesta spec, com estas mudanças (revistas em 18/10/2026):
  - o xadrez joga só Lava, Gelo e Névoa; Troca de papéis, Mutação e Metamorfose ficam para depois (§14);
  - a Névoa esconde a metade do adversário;
  - o Gelo captura no escorregão e prende a peça sobre a qual se forma;
  - a mão do xadrez segue a §4.1, sem Draft.
- **§4.4:** a IA do xadrez é híbrida (Stockfish nas posições limpas, minimax nas com caos).
- **§9 e §10:** saem as rotas de replay; entram `matches.analysis` e a mensagem `match_extras`.
- **§14 e §18:** saem os testes e o E2E de replay.
- **Apêndice A, decisão 17:** fica "commit-reveal, com a verificação na tela de fim", sem replay por link.

## 14. Para depois

Decidido em 18/10/2026: o xadrez sai só com o que o mockup tem. O resto fica anotado aqui para uma entrega futura.

- **Troca de papéis, Mutação e Metamorfose:** as regras de 08/10/2026 (no histórico deste arquivo, §4.6 e §4.8, e na tabela da §4.2) já estão no motor, com testes, mas fora do catálogo (`LATER_CHESS_CARDS`). Para voltar:
  - entrar no catálogo e na mão (o sorteio da §4.1);
  - na mesa: Chanceler e Arcebispo no assado das peças, a folha da Metamorfose, os selos de transformação e de enxerto, as opções da Mutação na folha de promoção;
  - na IA: a carta jogada por bot e a escolha da oferta.
- **O Draft no xadrez** (uma carta em jogo no meio da partida, que o vencedor leva para a revanche). O código do Draft no motor do xadrez saiu na entrega 11; ele continua no 21 e no poker.
- **Eventos escolhidos a dedo** no xadrez.
- **O garfo na escada** (o "Garfo!" com as linhas douradas): a detecção continua no motor, para a análise.
