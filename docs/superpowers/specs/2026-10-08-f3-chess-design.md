# Curinga F3: xadrez com caos, IA híbrida e terreno vivo

- **Data:** 08/10/2026
- **Status:** aguardando revisão do Gabhriel
- **Spec principal:** `docs/superpowers/specs/2026-09-29-curinga-design.md` (§7.3 resume o xadrez; esta spec traz os números finos e substitui o que diverge)
- **Design visual:** `DESIGN.md`, `docs/superpowers/specs/2026-10-01-salle-privee-design.md` e a mesa do poker em movimento (`2026-10-07-poker-table-motion-design.md`), cujas primitivas (GSAP, sons gravados) o xadrez reaproveita
- **Mockups aprovados (07–08/10/2026):** sessão de brainstorming local `.superpowers/brainstorm/1169302-1791432743/content/` (`xadrez-tabuleiro`, `xadrez-arcebispo`, `xadrez-terreno-v3`, `xadrez-recompensas-v2`, `xadrez-mesa`). A pasta é ignorada pelo git; esta spec descreve o que foi aprovado.

## 1. Objetivo

Jogar xadrez com um amigo ou contra a IA numa sala por link, com seis cartas de caos que mudam o tabuleiro (Lava, Gelo, Troca de papéis, Névoa, Mutação, Metamorfose), uma IA que entende o caos, e o visual da Salle Privée com terreno vivo e vitórias cheias de efeito. A F3 também **remove espectador e replay do projeto inteiro** (decisão 15).

## 2. Decisões tomadas nesta conversa

| # | Pergunta | Decisão |
|---|---|---|
| 1 | Forma da IA | **3 níveis** escolhidos pelo dono: Iniciante, Clube, Forte. |
| 2 | Cérebro da IA | **Híbrido:** o Stockfish (binário local, subprocesso) joga as posições limpas; a **nossa IA** (minimax) joga qualquer posição com caos. |
| 3 | Arquitetura do motor | **Um gerador só, peças por "átomos de movimento"**; a nossa IA usa o mesmo gerador. |
| 4 | Frequência do caos | **Mais lento + abertura limpa:** sem sorteio nas 5 primeiras fronteiras, depois a rampa sobe 5% por fronteira (~6 eventos em 40 lances). |
| 5 | Metamorfose | **Cada um na sua vez:** sorteada, os dois escolhem; jogada da mão, só o dono. |
| 6 | Névoa | Cada jogador **só vê as próprias peças**; todas as do adversário somem. Jogada da mão, só o adversário fica na Névoa. |
| 7 | Eventos | Os **6** da spec principal, sem novos. |
| 8 | IA por API (LLM) | **Nenhuma.** "IA" aqui é bot que pensa as jogadas. Nada de API paga de IA. |
| 9 | Ajudas | **Nenhuma dica e nenhum "melhor lance"**, nem durante nem depois da partida. |
| 10 | Ideias do HTML de referência | Entram: peças capturadas e vantagem de material; véu do último lance; relógios com destaque e décimos; lista de lances navegável; nome da abertura e livro da IA; análise no fim da partida (sem melhor lance); momentos-chave; moldura com coordenadas no desktop. Saem: dica, virar o tabuleiro, PGN, chat, ranking. |
| 11 | Voltar lance | **Só contra a IA, 1 vez por partida.** |
| 12 | Visual | Casas **ouro velho e laca** (B); peças **art déco próprias**; Arcebispo "a mitra que vira cavalo"; Chanceler "o cavalo com a coroa da torre". |
| 13 | Terreno | **Matéria de verdade** em shader: Lava, Gelo e Névoa reais, **vivos enquanto o evento está ativo** (Lava flui e borbulha, Gelo solta vapor de gelo seco, Névoa anda). |
| 14 | Recompensas | A **escada do xadrez** (§8.6), com a Dama destruída em cacos e o xeque-mate em cena de cinema. |
| 15 | Espectador e replay | **Saem do projeto inteiro** (21, poker e xadrez). Quem chega atrasado espera no lobby. A verificação da seed vai para a tela de fim. |

## 3. Regras e sala

### 3.1 Configuração da sala
| Campo | Valores | Padrão |
|---|---|---|
| Cadeiras | 2 (fixo) | — |
| Relógio | 5+3, 10+5, 15+10, sem relógio | 10+5 |
| Eventos | desligados, escolhidos a dedo, aleatórios, draft (spec principal §5.4) | aleatórios |
| Completar com IA | sim/não | sim |
| Nível da IA | Iniciante, Clube, Forte | Clube |

### 3.2 A partida
- **Cores:** na 1ª partida da série, o motor sorteia quem joga de brancas (fluxo `deck`). Em cada revanche, quem jogou de pretas na anterior joga de brancas (o serviço passa a cor ao motor).
- **Regras clássicas completas:** roque, en passant, promoção, xeque, xeque-mate, afogamento.
- **Empates automáticos:**
  - afogamento;
  - repetição tripla, em que "posição" inclui peças (com tipo e estado temporário), vez, direitos de roque, en passant, terreno ativo e eventos ativos;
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

### 4.1 Relógio de caos, Draft e cartas da mão
- **Relógio de caos do xadrez:**
  - nenhum sorteio nas fronteiras 1 a 5;
  - a partir da 6ª, a chance é `min(1, 0,05 × k)`, onde *k* conta as fronteiras desde o último anúncio sorteado (contando a partir da 6ª).
  - O agendador ganha parâmetros por jogo (`clock_step`, `clock_grace`). O 21 e o poker continuam com 0,10 e 0, exatamente como hoje.
- **Draft:** a carta entra em jogo na fronteira de um lance completo sorteado entre o 10º e o 20º, inclusive (fluxo `draft`, no `setup`). Se a partida acabar antes, o draft não acontece.
  - O vencedor leva a carta.
  - **Num empate, cada um leva uma cópia.**
- **Jogar carta** (`play_card`): na própria vez, antes de mover, sem gastar o lance.
  - A carta é anunciada na hora e ativa na próxima fronteira, pelo ciclo normal (limite de 2 ativos, fila, incompatibilidades, `CARD_NOT_PLAYABLE`).
  - O xadrez não tem "última rodada", então não há a recusa por fim de partida.
  - Com eventos desligados, as cartas ficam na mão e não se jogam.

### 4.2 As cartas
| Evento (`id`) | Raridade | Dura | Jogada da mão | Efeito |
|---|---|---|---|---|
| **Lava** (`chess.lava`) | comum | 4 | simétrica | 4 casas vazias das fileiras 3 a 6, sorteadas **no anúncio** (fluxo `events`, públicas). A peça que termina o lance na Lava queima (§4.4). |
| **Gelo** (`chess.ice`) | comum | 4 | simétrica | 4 casas vazias das fileiras 3 a 6, sorteadas no anúncio. A peça que termina o lance no Gelo escorrega (§4.5). |
| **Troca de papéis** (`chess.role_swap`) | rara | 3 | simétrica | 1 peça (não rei) de cada lado vira outro tipo; as peças e os tipos são revelados na ativação (§4.6). |
| **Névoa** (`chess.fog`) | rara | 1 | só o adversário de quem jogou fica na Névoa | Cada jogador na Névoa só vê as próprias peças (§4.7). |
| **Mutação** (`chess.mutation`) | comum | 6 | só as promoções de quem jogou | A promoção vira Chanceler (T+C), Arcebispo (B+C) ou Dama (T+B), para sempre. |
| **Metamorfose** (`chess.metamorphosis`) | rara | 1 | só quem jogou recebe ofertas | 3 ofertas de transformação; o jogador escolhe 1 antes de mover (§4.8). |

- **Incompatíveis:** Lava × Gelo; Troca de papéis × Metamorfose.
- **Pontos de regra do xadrez:**
  - `chess.terrain` (casas de Lava e Gelo ativas);
  - `chess.promotion_options`;
  - `chess.visibility` (Névoa por cadeira).
- A Troca de papéis e a Metamorfose agem por `on_activate` e por mudanças agendadas no estado.

### 4.3 Regra de ouro: um evento nunca cria posição ilegal
- **Quando uma peça muda.** Toda mudança de tipo de peça feita pelo caos (transformar e voltar) acontece **no início da vez do adversário do dono**. Assim, ela nunca deixa em xeque quem não está jogando.
  - A exceção é a escolha da Metamorfose: ela é do próprio dono, na vez dele, e vale na hora (§4.8). Por isso as ofertas que dariam xeque ficam de fora.
  - Na fronteira (início da vez das brancas), mudam as peças pretas.
  - As mudanças das peças brancas esperam o início da vez seguinte das pretas.
- **No sorteio da Troca e nas ofertas da Metamorfose**, ficam de fora as peças cuja forma nova daria xeque naquele momento. O caos não dá xeque nem mate sozinho.
- **A volta é previsível** (o prazo é público), então pode dar xeque em quem vai jogar.
- **Peão transformado na hora da volta:**
  - na última fileira, vira Dama para sempre;
  - na própria 1ª fileira, volta a ser peão e anda 1 casa.

### 4.4 Lava
- As casas são sorteadas no anúncio, entre as vazias das fileiras 3 a 6. Todo mundo sabe onde ela vai abrir.
- **Pousar:** a peça que termina um lance numa casa de Lava ativa (ou que está parada numa casa no instante em que ela ativa) começa a queimar.
  - Ela é removida **no início do 2º turno do dono depois de pousar**, se ainda estiver lá. Na prática, o dono tem o turno seguinte inteiro para tirá-la.
  - Atravessar a Lava não faz nada.
- **O rei nunca termina lance na Lava**, então um roque cujo rei terminaria nela é ilegal. A casa onde está um rei no instante da ativação não vira Lava, e a Lava fica com uma casa a menos.
- **Queima não é captura:**
  - gera o fato `piece_burned`;
  - a peça conta como perdida pelo dono e aparece na bandeja do adversário com a marca menta de caos.
- Quando a Lava expira, quem ainda está nela fica salvo.

### 4.5 Gelo
- As casas são sorteadas no anúncio, entre as vazias das fileiras 3 a 6. Uma casa ocupada na ativação vira Gelo normalmente; nada acontece até alguém terminar um lance nela.
- **Escorregão:** a peça que termina o lance no Gelo escorrega **+1 casa** na direção do lance, se a casa existir e estiver vazia; senão, fica no Gelo.
  - **Torre, bispo, dama e rei:** escorregam na direção do lance.
  - **Cavalo:** escorrega 1 casa na direção da **perna longa** do L (g1→f3 escorrega para f4).
  - **Peão:** escorrega na direção do lance, inclusive na diagonal depois de uma captura.
    - Se escorregar até a última fileira, promove; a escolha da peça vai junto com o lance.
    - Um avanço de 2 casas que escorrega não cria en passant.
  - **Roque:** não escorrega.
  - **Sem cadeia:** cair noutro Gelo não escorrega de novo.
  - **Nunca captura.**
- **Legalidade:** vale a casa **final**. O lance só é legal se, depois do escorregão, o próprio rei não estiver em xeque.
- A lista de lances legais traz, para cada lance, a casa tocada e a casa onde a peça termina (`to` e `lands`).

### 4.6 Troca de papéis
- **Na ativação**, para cada lado:
  - uma peça não rei e um tipo novo (peão, cavalo, bispo, torre ou dama, diferente do atual) são sorteados a partir de valores tirados no anúncio (fluxo `events`);
  - nunca sai um peão na 1ª ou 8ª fileira, nem uma forma que daria xeque (§4.3);
  - se nenhuma peça daquele lado serve, ele fica sem troca.
- **Duração:** 3 turnos de evento por peça, contados da própria mudança. A volta segue a §4.3.
- **Promoção:** um peão temporário que promove fica com a promoção para sempre, e o prazo some.
- **Roque:** só com a peça que é torre agora e nunca se moveu.

### 4.7 Névoa
- **Enquanto ativa (1 turno de evento),** quem está na Névoa:
  - vê só as próprias peças, sem nenhuma do adversário;
  - continua vendo o terreno e os eventos;
  - vê a lista de lances do adversário naquele turno como "…" e não vê o véu do último lance dele;
  - recebe "você está em xeque" (anel no rei), sem dizer de onde.
- **Lances legais:** continuam vindo do servidor, então o xeque vale.
  - Pequeno vazamento aceito: o fim do caminho de uma peça deslizante revela que algo bloqueia.
  - Alternativa descartada: lances às cegas com "ilegal, tente de novo", como no Kriegspiel.
- **O servidor filtra a `view`**; peças escondidas nem chegam ao navegador.
- **Memória do bot:** a visão de um bot na Névoa traz `memory`, a última posição adversária que aquela cadeira viu antes da Névoa. É a mesma coisa que um humano tem na cabeça. A interface não desenha essa memória.
- **Fim:** quando a Névoa expira, os lances escondidos aparecem na lista.

### 4.8 Metamorfose
- **Quem escolhe:**
  - sorteada: os dois jogadores, cada um no início da própria próxima vez;
  - jogada da mão: só o dono, na próxima vez dele.
- **Ofertas:** até 3 distintas, sorteadas na ativação (fluxo `events`, públicas) entre as válidas para as peças daquele jogador:
  - **troca lateral, para sempre:** Bispo vira Cavalo, Cavalo vira Bispo;
  - **upgrade por 3 turnos:** Torre vira Chanceler, Peão vira Bispo (o peão não pode estar na 1ª ou 8ª fileira);
  - **enxerto por 2 turnos:** uma peça ganha o movimento de outra. Valem Cavalo + Bispo, Cavalo + Torre, Bispo + Cavalo e Torre + Cavalo. Nunca Dama ou Amazona (torre + bispo), nada no rei, nada com peão.
  - Ficam de fora as ofertas que dariam xeque na hora (§4.3).
  - Com menos de 3 válidas, aparecem as que houver; sem nenhuma, não há escolha.
- **A escolha:**
  - é obrigatória antes de mover (ação `metamorph {offer}`), e mover antes de escolher é ilegal;
  - vale na hora, então o jogador já move com a peça nova;
  - o relógio corre.
- **A volta** dos efeitos temporários segue a §4.3.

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
  - ofertas de Metamorfose pendentes, oferta de empate, voltar lance (`undo`: o estado antes do último lance do humano);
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
| `metamorph` | jogador na vez, com ofertas pendentes | `offer` |
| `play_card` / `discard_card` | jogador | `index` |
| `resign` | qualquer jogador, a qualquer momento | — |
| `offer_draw` / `accept_draw` | só entre humanos | — |
| `takeback` | humano contra a IA, 1 vez | — |
| `flag` / `forfeit` | sistema | `seat` |

### 5.4 Visão (`view(state, seat)`)
- **Tabuleiro** (filtrado pela Névoa), casas e prazos do terreno ativo e anunciado, selos de queima e de transformação.
- **Meus lances legais:** `{from, to, lands, capture, promotion_options?}`; as minhas ofertas de Metamorfose; as opções de promoção (com ou sem Mutação).
- **Relógios:** restante de cada lado e de quem é a vez. O serviço acrescenta, fora do motor, o instante do servidor em que a vez começou, para o cliente contar.
- **Histórico:**
  - por lance: a peça, as casas, a captura, o xeque, o mate, a promoção, o escorregão, o roque, o garfo (§8.6) e o instantâneo da posição como aquela cadeira o viu;
  - eventos como linhas próprias;
  - lances escondidos pela Névoa como "…".
- **Capturadas** de cada lado (com a marca de queima) e a vantagem de material (P 1, C 3, B 3, T 5, D 9, Arcebispo 7, Chanceler 8).
- **Abertura atual** (família e código ECO), enquanto a posição estiver no livro.
- **Xeque** (a casa do rei em xeque), o último lance (se visível), a oferta de empate, se o voltar lance está disponível e o resultado.
- **Para bots:** `memory` na Névoa (§4.7).
- **Informação oculta:** nada sai da `view`, e as mãos de caos alheias nunca saem (spec principal §5.5).

### 5.5 Notação e abertura
- **Notação figurativa:** o desenho da peça + casa (♞e4, ♗xd5+), igual nas duas línguas e já preparada para Chanceler, Arcebispo e enxertos. O motor manda a notação estruturada; o front desenha.
- **Livro de aberturas:**
  - a lista do Lichess (`lichess-org/chess-openings`, CC0, cerca de 3.400 linhas) vira um **módulo Python gerado** (`openings_data.py`) por um script de desenvolvimento, porque o motor não lê arquivo;
  - as ~60 famílias têm nome traduzido no i18n; as variantes ficam como no original.

## 6. IA

### 6.1 Quem decide cada lance
1. **No livro:** um lance sorteado (fluxo `bots`) entre as linhas do livro que passam pela posição.
2. **Posição limpa** (nenhum evento ativo ou anunciado, só peças comuns, sem Névoa): o **Stockfish**.
   - Subprocesso UCI no container da API, 1 thread, hash de 16 MB, cerca de 300 ms por lance.
   - O nível usa o limitador de força dele.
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
- **Gelo:** o gerador já calcula o escorregão.
- **Troca de papéis e enxertos:** a peça temporária vale pelo tipo atual, pesado pelos turnos que restam.
- **Névoa:** busca sobre a própria visão mais a `memory`, escolhendo entre os lances legais que vieram na visão.
- **Mutação e Metamorfose:** a busca escolhe a promoção e a oferta.

### 6.3 Níveis
| Nível | Stockfish | Nossa IA |
|---|---|---|
| Iniciante | `Skill Level` entre 0 e 3 (a calibração escolhe) | orçamento pequeno; às vezes escolhe entre os 4 melhores lances que estão a até 150 centipeões do melhor |
| Clube | `UCI_LimitStrength`, `UCI_Elo` ≈ 1700 | orçamento médio |
| Forte | `UCI_LimitStrength`, `UCI_Elo` ≈ 2100 | o maior orçamento que cabe em ~2 s no servidor |

- Os números finais saem do **script de calibração** (`backend/scripts/calibrate_chess.py`, fora do CI).
  - Ele joga a nossa IA contra o Stockfish em posições clássicas e ajusta o orçamento até cada nível empatar com o seu par.
  - Ele mede o tempo na máquina de produção.
  - A diferença que sobrar no Forte fica registrada.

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
- **`ChessRoomConfig`** entra na união por `game` (`seats` fixo em 2, `clock`, `ai_level`, eventos, `fill_with_bots`). Os eventos escolhidos precisam ser do xadrez.
- **Adaptador do xadrez** no registro `GAMES`:
  - monta a config do motor, com a cor de brancas e as cadeiras que podem voltar lance (humano contra bot) ou oferecer empate (dois humanos);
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

### 8.1 Mesa (`frontend/src/games/chess/`)
- **Celular (360 × 740), de cima para baixo:**
  - a cartela de caos e a pílula do próximo turno;
  - a placa do adversário (nome, nível da IA, bandeja de capturadas, relógio);
  - o tabuleiro **de borda a borda** (casas de 45 px), com as coordenadas pequenas no canto das casas da borda;
  - a faixa de lances, que rola de lado com setas, e o nome da abertura;
  - embaixo, a **minha barra, presa ao alcance do polegar**: nome e cor, "sua vez", bandeja, "+N", relógio aceso, a mão de caos com "Jogar", e Abandonar mais Voltar lance (contra a IA) ou Empate (contra um amigo).
- **Desktop (`lg`):**
  - colunas `[1fr 20rem]`;
  - à esquerda, a cartela acima do tabuleiro, em casas de 68 px, numa **moldura de laca** com o filete duplo e as coordenadas em Limelight dourado;
  - à direita, a placa do adversário, a **lista de lances navegável** (eventos em linhas menta, "|◂ ◂ ao vivo ▸ ▸|"), a minha placa com o relógio grande, a mão de caos e as ações.
- **Navegar no histórico:** tocar num lance antigo mostra o instantâneo daquela posição (vindo do servidor) com a pílula "lance 12 · voltar ao vivo". Não dá para mover nesse modo.
- **Jogar:**
  - tocar na peça mostra os destinos (pontos nos vazios, anel nas capturas), e tocar no destino move;
  - arrastar funciona com o dedo e o mouse;
  - pelo teclado: setas e Enter, com nomes acessíveis ("e4, peão branco") e uma região viva que narra cada lance.
- **Folhas de escolha:**
  - a **Metamorfose** é uma folha de caos (menta e ultravioleta) com as ofertas ("antes → depois", nome, prazo) e "Transformar…";
  - a **promoção** usa a mesma folha em dourado: Dama, Torre, Bispo e Cavalo, ou, com a Mutação, Chanceler, Arcebispo e Dama.
- **Marcas:**
  - o véu dourado do último lance (só o véu, sem arco);
  - o anel de xeque em `danger`;
  - o selo de queima (laranja, com a contagem);
  - o selo de transformação (menta, com os turnos que restam);
  - o tracejado claro no terreno anunciado.
- **Relógios:**
  - Limelight tabular, com a vez em dourado e o outro em `ivory-dim`;
  - abaixo de 20 s, os décimos; abaixo de 10 s, `danger`;
  - o rótulo do ritmo ("5+3"); sem tique-taque.
- **Bandeja e material:** peças pequenas agrupadas e "+N" em `gold-light`; as queimadas levam a marca menta.

### 8.2 Peças e casas
- **Casas:** ouro velho `#c9b27a` e laca `#163428`.
- **Jogo próprio em SVG art déco** (base em degraus, silhuetas geométricas):
  - as brancas em marfim com filete de ouro escuro, as pretas em laca com filete dourado;
  - as 6 clássicas, mais o **Chanceler** (o cavalo com a coroa de ameias da torre e a faixa da torre no pescoço) e o **Arcebispo** (a mitra do bispo que desce como focinho de cavalo, com a fenda virando crina);
  - os enxertos e peças temporárias usam o desenho do tipo atual mais o selo.

### 8.3 Terreno vivo (WebGL)
- **Camadas:** uma camada `canvas` **sob as peças** (Lava e Gelo) e uma **sobre as peças** (vapor do Gelo, Névoa), por shader de ruído procedural, sem imagem e sem biblioteca.
- **Lava:**
  - crosta de basalto com rachaduras incandescentes e poças derretidas, **fluindo**;
  - **bolhas** que incham, brilham e estouram com respingos;
  - o calor vaza para as casas vizinhas, e saltam faíscas de vez em quando.
- **Gelo:** placas trincadas, mais azuis onde o gelo é grosso, com geada, bolhas presas e um brilho que passa; ele solta **vapor rasteiro de gelo seco**, que escorre por cima da base das peças nas casas vizinhas.
- **Névoa:** fumaça contínua sobre tudo que não é peça minha, sempre à deriva, com bordas orgânicas.
- **Chegadas:** acender (a Lava acende do centro, com faíscas), congelar (o gelo cresce das bordas) e trazer a Névoa (ela rola do lado do adversário).
- **Momentos:**
  - **queimar:** a peça carboniza de baixo para cima atrás de uma borda em brasa; as chamas nascem na frente do fogo e sobem com ela, a fumaça sobe em coluna, e saltam brasas e cinzas;
  - **escorregar:** a peça pousa, desliza a casa extra com um balanço e um sopro de geada.
- **Desempenho:**
  - só o tabuleiro visível anima, e nada desenha com a aba escondida;
  - a densidade de pixels é limitada a 2 (1,5 na queima);
  - sem WebGL, texturas estáticas equivalentes.
  - A medição segue o método da mesa do poker: build de produção e Chrome com GPU.
- **Movimento reduzido:** nada anima, o terreno aparece pronto e a peça queimada some, com o selo explicando.

### 8.4 Tela de fim
- **Primeiro, a tela de vitória** que já existe (preto e `#ffc000`) e o mate em cena (§8.6).
- **Depois, no lugar, enquanto a revanche não começa:**
  - o resultado ("Xeque-mate", "Abandono", "Tempo", "Empate por repetição"…), o número de lances, a abertura e os eventos;
  - a barra de equilíbrio vertical ao lado da posição final;
  - o **gráfico da chance de vitória**, com linha dourada, a régua de 50%, os eventos em menta e as marcas ?? ? !;
  - os **momentos-chave**;
  - a lista com as marcas;
  - "✓ Partida verificada" (seed contra o commit, no navegador);
  - os botões Revanche e Voltar ao lobby.
- A análise mostra "analisando…" até chegar o `match_extras`.

### 8.5 Hub e sala
- O cartão do **Xadrez** na escolha de jogo.
- O formulário da sala: relógio, eventos e nível da IA.
- O lobby com 2 cadeiras.

### 8.6 A escada do xadrez (recompensas)
Cada degrau soma um momento próprio aos de baixo. Os comuns já são cheios.

| Degrau | Momento | Assinatura |
|---|---|---|
| 1 | comer um peão | a peça salta e voa girando para a minha bandeja, com faíscas douradas; "+1" pula com tique; a vantagem conta |
| 2 | comer cavalo ou bispo | a peça comida **se estilhaça em cacos**; a minha pousa com um golpe e uma onda de choque; "+3" maior com acorde |
| 3 | xeque, ou comer a torre | "Xeque" carimba sobre o rei com onda de choque, o rei treme no anel de perigo e a tela dá um tranco |
| 4 | comer a Dama | a Dama **trinca em linhas de luz** enquanto a minha peça chega e **explode em cacos** com poeira de ouro; a coroa voa girando; o ouro varre o tabuleiro; "Dama!" com fanfarra e confete |
| 4 | promoção | um pilar de luz na última fileira; o peão vira a peça nova com um salto, ao som de sinos subindo. Na **Mutação**, o pilar e o nome vêm em menta ("Chanceler!") |
| 5 | garfo | linhas douradas ligam a peça aos alvos; cada alvo acende em sequência (pá, PÁ); "Garfo!" |
| 6 | xeque-mate | cena de ~5 s, descrita abaixo; depois, a tela de vitória |

- **A cena do xeque-mate:**
  1. o golpe cai e a sala apaga;
  2. um holofote dourado prende o rei, ao som de dois batimentos;
  3. o rei **racha**, com luz vazando pelas fendas e um rangido;
  4. ele **explode em câmera lenta**, com cacos girando, poeira de ouro e duas ondas de choque;
  5. a onda **derruba o exército adversário peça por peça** (as mais próximas primeiro), e elas ficam cinzentas;
  6. "Xeque-mate" bate letra a letra, com dois canhões de confete e chuva dourada.
  - Tocar pula a cena.
- **Golpes contra mim:**
  - a minha peça comida perde a cor e desliza para a bandeja do adversário, com baque surdo e sem faísca;
  - o xeque contra mim acende o anel no meu rei, com um tranco grave, e a minha placa treme.
- **Caos:** uma peça adversária queimada na Lava toca a queima e entra na minha bandeja com "+N" e a marca menta.
- **Motor das animações:**
  - GSAP pelas primitivas da mesa (`frontend/src/table/`) e confete pelo `canvas-confetti`, as duas já no projeto;
  - a queima é um shader próprio;
  - os cacos são recortes da peça ao longo das mesmas linhas das rachaduras.
- **Sons:**
  - amostras CC0 (Kenney) para peça, captura e xeque;
  - sintetizados para o crepitar do fogo, o rangido, o batimento, a explosão, os sinos e a fanfarra.
- **Movimento reduzido:** só o texto e o valor; o tabuleiro mostra o estado final.

### 8.7 Mudanças no `DESIGN.md`
- **§6, exceção para o terreno:** enquanto ativo, o terreno do xadrez também se move em repouso (Lava, vapor do Gelo, Névoa), além dos cinco loops da mesa do poker. Nada disso aparece com movimento reduzido.
- **§2 e §9, cores do terreno:** Lava, Gelo e Névoa são **matéria** (laranja, azul e fumaça), uma exceção documentada à regra "menta e ultravioleta só no caos". A cartela, as pílulas, os selos de transformação e a folha da Metamorfose continuam em menta.
- **Seção nova "Tabuleiro de xadrez":** casas, peças, moldura, placas, relógios, folhas, terreno, escada e a cena do mate.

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
  - **Gelo:** o escorregão de cada peça, a perna longa do cavalo, o peão que promove escorregando, o avanço duplo sem en passant, o que nunca captura, o que nunca encadeia, a legalidade na casa final;
  - **Troca de papéis e Metamorfose:** o sorteio sem xeque, a volta no início da vez do adversário, o peão na última fileira e na 1ª;
  - **Névoa:** a visão sem nenhuma peça adversária, a jogada da mão cegando só o adversário, a `memory` do bot;
  - **Mutação:** as opções de promoção;
  - **Draft** na janela; as incompatibilidades.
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
  - as folhas de promoção e de Metamorfose;
  - o formato do relógio;
  - a navegação no histórico;
  - a Névoa sem peças adversárias;
  - a tela de fim com a análise;
  - o `detect` da escada e cada degrau com e sem movimento reduzido;
  - o fallback sem WebGL.
- **E2E:**
  - uma partida contra a IA no desktop e no celular (`isMobile`, sem rolagem lateral a 360 px) até o fim, com eventos e a tela de fim verificada;
  - dois navegadores com empate por acordo;
  - o lobby para quem chega atrasado.

## 10. Entregas (um PR por etapa, nesta ordem)

1. **Remover espectador e replay** do 21 e do poker (a §7.4, inclusive mover o `verify_match` para fora de `replays`).
2. **Agendador:** parâmetros do relógio de caos por jogo.
3. **Núcleo do xadrez:** tabuleiro, átomos, gerador, legalidade, roque, en passant, promoção, empates e o perft contra o python-chess.
4. **Motor do xadrez:**
   - `GameRules`, relógio no estado;
   - as ações da §5.3;
   - histórico e notação, capturadas e material, `view`;
   - a abertura, com o script e o módulo gerado.
5. **Eventos do xadrez:** as 6 cartas, a regra de ouro, o Draft, as cartas da mão, a Névoa na visão e a `memory`.
6. **A nossa IA:** busca, avaliação, caos, livro e níveis.
7. **Stockfish e o cérebro híbrido:** o pool de processos com a decisão calculada uma vez (os três jogos) e o script de calibração.
8. **Plataforma:**
   - `ChessRoomConfig`, o adaptador, o timer de relógio e o `forfeit`;
   - o protocolo e o OpenAPI;
   - Docker e CI com o Stockfish.
9. **Análise e momentos-chave:** `AnalysisService`, `matches.analysis` e `match_extras`.
10. **Hub e sala:** o cartão do xadrez e o formulário.
11. **Mesa de xadrez:** tabuleiro, peças SVG, placas, relógios, histórico, folhas, teclado, celular e desktop.
12. **Terreno vivo:** os shaders de Lava, Gelo e vapor, Névoa e queima, mais o fallback.
13. **Recompensas e tela de fim:** a escada, a cena do mate, os sons e o painel de análise. Inclui o `DESIGN.md` da §8.7.
14. **E2E e partidas reais:** o dono joga uma partida antes do último PR, como na mesa do poker.

## 11. Critérios de aceite da F3

1. Uma sala joga xadrez até o fim, com um amigo ou com a IA nos 3 níveis, no desktop e no celular, nos 4 modos de eventos e nos 4 relógios.
2. O perft bate 100% com o python-chess, e a mesma seed com o mesmo log reproduz a partida (propriedade).
3. A Névoa só vaza o que os lances legais vazam, e nenhuma visão vaza informação oculta (adversariais).
4. Um reinício da API não perde a partida, e o relógio retoma.
5. A IA decide em até 2 s (p95) na máquina de produção, e a mesa nunca congela, nem sem o Stockfish.
6. O 21 e o poker funcionam sem espectador e sem replay, e `/replay/...` cai na página de "não encontrado".
7. O terreno vivo e a escada rodam lisos na build de produção do celular de referência (medido como na mesa do poker); com movimento reduzido, nada anima.

## 12. Fora de escopo

Os cenários de xadrez curto da run (F4), PGN, dicas e qualquer "melhor lance", LLM ou API paga de IA, motores online, espectador, replay, pré-lance, xadrez 960, empate oferecido à IA, voltar lance entre humanos, eventos novos, virar o tabuleiro e chat.

## 13. Mudanças na spec principal

- **§1 e §4.3:** a verificação "✓" sai do replay e vai para a tela de fim. Não há replay por link.
- **§4.1:** `replay_view` sai do contrato `GameRules`.
- **§5.1:** o relógio de caos ganha parâmetros por jogo; no xadrez, sem sorteio nas 5 primeiras fronteiras e com 5% por fronteira.
- **§6:** não há espectador. Quem chega com a partida em andamento ou com a mesa cheia espera no lobby e senta na próxima. No xadrez, o abandono por desconexão é o `forfeit`.
- **§7.3:** os números finos ficam nesta spec, com quatro mudanças:
  - a Névoa esconde todas as peças adversárias;
  - quem escolhe na Metamorfose segue a §4.8;
  - as transformações e as voltas acontecem no início da vez do adversário do dono;
  - a Mutação dura 6 turnos.
- **§4.4:** a IA do xadrez é híbrida (Stockfish nas posições limpas, minimax nas com caos).
- **§9 e §10:** saem as rotas de replay; entram `matches.analysis` e a mensagem `match_extras`.
- **§14 e §18:** saem os testes e o E2E de replay.
- **Apêndice A, decisão 17:** fica "commit-reveal, com a verificação na tela de fim", sem replay por link.
