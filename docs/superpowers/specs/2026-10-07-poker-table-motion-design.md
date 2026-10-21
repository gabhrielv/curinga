# Mesa de poker: espaço, movimento e vitórias na mesa nova

- **Data:** 07/10/2026
- **Status:** aprovada (08/10/2026)
- **Substituída em 20/10/2026** pela mesa do motor (spec F2 §7, revisão de 20/10): quando ela entrar, esta mesa sai; do que está aqui o poker guarda os sons gravados e o GSAP.
- **Base:** spec da F2 (`docs/superpowers/specs/2026-10-02-f2-poker-design.md`, §7) e `DESIGN.md` (§5, §6, §7, §9, §10)
- **Mockups aprovados em 07/10/2026** (locais, fora do git): `.superpowers/brainstorm/875615-1791411375/content/` com `mesa-movimento.html` (layout), `efeitos-mesa.html` (efeitos da mesa) e `vitorias-mesa.html` (a escada na mesa nova)

## 1. Objetivo

Depois de jogar uma partida, o dono do projeto apontou cinco problemas: muito espaço vazio no desktop; uma mesa monótona; nenhuma ficha indo para o monte quando alguém aumenta; nenhuma carta jogada na mesa quando alguém desiste; poucas animações, e as que existem são simples demais. Esta spec resolve os cinco:

- no desktop, a mesa ocupa a tela;
- cada ação da mesa ganha uma animação física com som gravado;
- um ambiente sutil se mexe em repouso;
- a escada de vitórias aprovada na F2 passa a tocar na mesa nova.

## 2. Decisões tomadas nesta conversa

| # | Pergunta | Decisão |
|---|---|---|
| 1 | Layout no desktop | **A, "Palco"**: a mesa ocupa a tela, minhas cartas ficam grandes no feltro e as ações viram uma barra única embaixo. Sem coluna lateral. O layout do celular não muda. |
| 2 | Movimento em repouso | **Ambiente sutil liberado** (§5). Muda a regra "nada se mexe em repouso" do `DESIGN.md`. |
| 3 | Intensidade | A versão **ousada** do mockup, **sem rastros** (o dono achou os rastros feios). |
| 4 | Biblioteca | **GSAP** (núcleo, MotionPath e Physics2D, gratuitos desde 2025) na camada imperativa da mesa e das recompensas. O Motion continua nos componentes. O Manim foi descartado: ele gera vídeo offline e não acompanha posições e valores ao vivo. |
| 5 | Sons | Cartas e fichas com samples gravados do pacote **Casino Audio da Kenney (CC0)**. Os sintetizados continuam para batida, tique, acorde, fanfarra e baque. |
| 6 | Vitórias | **A escada da F2, sem mudar os degraus**, agora tocando sobre a mesa nova (§6). |
| 7 | Verso das cartas | A face visível é escolhida pelo **ângulo do giro**, não por `backface-visibility`. Alguns navegadores achatam o 3D, e aí mostravam a frente espelhada no lugar do verso. |
| 8 | Escopo | Só o poker. As peças ficam reutilizáveis para o 21 depois. |

## 3. Layout no desktop (a partir de `lg`)

Referência: tela de 1440 × 900. Os números escalam com a área disponível.

- **Página.** No desktop, a sala de poker sai do limite de 1024 px do `AppShell` e usa até 1440 px, com margens de 48 px. O cabeçalho acompanha a largura.
- **Mesa.** Fica com a maior proporção ~2:1 (1100 × 560 na referência) que couber em altura e largura:
  - a altura vem da tela menos o cabeçalho, a linha de informações, a barra de ações e os espaços entre eles;
  - a largura deixa espaço para as plaquinhas das laterais;
  - em 1440 × 900 tudo cabe **sem rolagem**.
- **Borda de laca.** Uma borda de 24 px em laca bordô (`#5a0f1c` → `#1d0409`) com filete dourado envolve o feltro. O feltro ganha textura de ruído fixa e sombra interna. A borda vale no celular também, com 10 px.
- **Linha de cima.** À esquerda, "Mão X de Y" e as blinds; à direita, a cartela de caos.
- **Cadeiras dos outros.** Ficam na borda, em sentido horário. O ângulo é 90° + 360°·k/n, como o `rimSpot` de hoje (k = 0 sou eu, embaixo). A plaquinha tem 124 px, com as duas cartas viradas espiando atrás. SB e BB continuam no canto da plaquinha.
- **Botão do dealer.** Vira um disco de marfim **no feltro**, na frente da cadeira do botão, e desliza para a cadeira seguinte a cada mão. No celular continua o selo D no canto da plaquinha.
- **Minha cadeira.** Não tem plaquinha. Minhas duas cartas (84 × 118) ficam no feltro, embaixo, sobre a borda:
  - à esquerda delas, o nome da minha mão (Limelight 26 px, "(invertida)" em menta quando for o caso);
  - à direita, as minhas cartas de caos, cada uma com "Jogar";
  - a minha aposta fica no feltro, acima das cartas.
- **Apostas no feltro.** Cada aposta é uma pilha de fichas de lado (28 × 10, colunas de 7) com a pílula do valor ao lado. Fica entre a cadeira e o centro, a 64% do raio. No celular, a aposta continua na pílula embaixo da plaquinha (`DESIGN.md` §10).
- **Centro da mesa.**
  - As cinco posições das cartas comunitárias (72 × 100).
  - O **baralho** (um maço virado) à esquerda delas, com as cartas queimadas embaixo.
  - O **pote como uma pilha de fichas** sob as cartas: 5 colunas, até 40 fichas, crescendo com o valor. À direita da pilha, "Pote X" em Limelight; embaixo, os potes laterais em `ivory-dim`.
- **Barra de ações**, embaixo da mesa: até 1248 px de largura, 78 px de altura, em três grupos.
  - **Esquerda:** saldo com a pilha de fichas, "Sua vez" e o cronômetro.
  - **Centro:** Desistir, Pagar X e Aumentar para X. No desktop o aumento é de um toque, como hoje.
  - **Direita:** ½ pote, Pote, All-in, o slider e o valor.
- **Avisos de ação.** Uma pílula aparece sobre a cadeira de quem agiu (§4.2). Vale no desktop e no celular.
- **Celular e tablet** (abaixo de `lg`): o layout de hoje (F2 §7.1), com a borda de laca, os avisos e todo o movimento da §4.

## 4. Movimento da mesa

### 4.1 Cada ação

Tempos em segundos. Os sons são da Kenney (§7), salvo quando dito.

| Evento | Coreografia | Tempo |
|---|---|---|
| **Nova mão** | As cartas da mão anterior voltam ao baralho. O disco do dealer desliza girando até o próximo lugar. O maço se divide e embaralha duas vezes (`card-shuffle`). | ~1,9 |
| **Blinds** | As fichas saltam da plaquinha para o feltro, como em "Pagar". | 0,5 |
| **Distribuir** | Cada carta sai do baralho girando meia volta e desliza até o lugar, uma por vez (92 ms entre elas, `card-slide`). Assenta com um leve balanço. As minhas sobem, viram em 3D e um brilho dourado corre pela face (`card-place`). | ~1,9 |
| **Vez de alguém** | Uma luz acende no feltro na frente de quem joga e um anel dourado esvazia em volta da plaquinha ao longo de 30 s. Nos últimos 5 s o anel fica vermelho (`danger`) e a plaquinha treme a cada segundo, com um tique. | 30 |
| **Tempo esgotado** | As cartas vão para o meio como num "Desistir", com o aviso vermelho "Tempo esgotado". Se a pessoa podia passar, o aviso é "Passou (tempo)". | 0,9 |
| **Passar** | Duas batidas na mesa: a plaquinha afunda 3 px duas vezes e o feltro faz duas ondas (batida sintetizada). Aviso "Passou". | 0,35 |
| **Pagar** | De 2 a 4 fichas saltam em arco, girando, da plaquinha (ou do meu saldo) até a pilha. A pilha amassa e volta a cada ficha que cai. Um clarão leve acende o feltro (`chips-collide`, `chip-lay`). Aviso "Pagou X". | 0,5–0,7 |
| **Apostar / Aumentar** | De 4 a 12 fichas, num arco mais alto. O valor bate na mesa em letras grandes (Limelight 54 px) e encolhe para dentro da pílula. Onda de choque dourada, clarão, faíscas e a borda da plaquinha acende (`chips-stack` e um baque leve). Aviso dourado "Aumentou para X" ou "Apostou X". | 0,9 |
| **Aposta do tamanho do pote ou mais** (o que entra ≥ o pote do meio, com pote > 0) | Tudo do aumento, mais um tranco de câmera (escala 1,04 e volta), tremor de 7 px, bordas escuras, baque grave, mais faíscas e o valor em 76 px. | 1,0 |
| **All-in** | O efeito aprovado na F2 (`DESIGN.md` §10), sem mudanças. As fichas agora pousam na pilha do feltro. | — |
| **Desistir** | As cartas sobem, são jogadas girando para o meio da mesa (com borrão de movimento só no voo), levantam uma poeirinha no feltro, deslizam e somem. A plaquinha apaga. Quando sou eu, minhas cartas viram para baixo antes (`card-shove`). Aviso "Desistiu". | 0,9 |
| **Fim da rodada** | As apostas giram em redemoinho até o pote, 70 ms uma depois da outra. A pilha cresce ficha por ficha, o valor conta, as colunas ondulam e brilham. | ~0,9 |
| **Flop** | Uma carta é queimada para baixo do baralho. Três cartas chegam juntas e viradas, levantando poeira, abrem em leque (`card-fan`) e viram uma por uma, com brilho. | ~1,9 |
| **Turn** | Queima, distribui e vira com brilho. | ~1,1 |
| **River** | Como o turn, com suspense: a câmera aproxima (1,07) da posição do river, as bordas escurecem, o coração bate duas vezes, a carta levanta a ponta e vira com clarão, faíscas e onda. Depois a câmera volta. **No run-out de all-in** fica a encenação aprovada da F2 (balanço e batimento), sem um segundo suspense por cima. | ~2,6 |
| **Showdown** | As cartas sobem da plaquinha e viram com brilho, com o nome da mão na pílula. As de quem perdeu ficam cinza; as do vencedor crescem, com borda dourada. | ~1,0 por cadeira |
| **Pote para outro vencedor** | O pote pula, se desfaz em fichas que voam em arco até a plaquinha, e a plaquinha acende em dourado. Duas ondas, clarão, faíscas, "+X" batendo sobre a plaquinha, o aviso "Ganhou X", um acorde e um tremor de 4 px. | ~2,2 |
| **Minha vitória** | A escada (§6). | 2,6–8 |

### 4.2 Avisos de ação
- Pílula sobre a plaquinha, acima das cartas. Quando sou eu, ela fica embaixo das minhas cartas.
- Entra com um tranco e sai subindo. Fica 1,4 s; "Desistiu", 1 s; "Ganhou", 2,6 s.
- Estilos:
  - neutro (`room` com filete dourado): Passou, Pagou;
  - dourado cheio: Aumentou, Apostou, Ganhou;
  - apagado (`ivory-dim`): Desistiu;
  - vermelho (`danger`): Tempo esgotado;
  - pequeno: as blinds.

### 4.3 Ritmo e fila
- Os bots agem a cada 0,7 s (`bot_delay_seconds`), e cada ação chega numa view própria. Cada coreografia de ação **começa assim que a view chega** e pode se sobrepor à anterior.
- A troca de rodada **espera as fichas em voo pousarem** (até 600 ms), junta as apostas no pote e só então distribui as cartas comunitárias.
- A nova mão toca quando a mesa volta para a mão ao vivo, depois da encenação do fim da mão (F2 §7.2). A barra de ações nunca trava: ela já serve a mão nova enquanto a animação corre.
- Se a mesa ficar mais de 1 s atrasada em relação às views, os eventos pendentes pulam para o estado final.

### 4.4 No celular
O mesmo vocabulário, com metade das partículas, sem a poeira (§5) e sem cartas reagindo ao toque. Tudo é desenhado dentro da camada recortada da mesa (`fxLayer()`), então nenhum efeito alarga a página a 360 px.

## 5. Ambiente sutil

Os cinco laços aprovados. São os únicos movimentos em repouso:

1. **Luz da luminária:** um foco quente (radial, `mix-blend-mode: screen`) se desloca devagar sobre o feltro, em senoides de 9 s, 6,5 s e 4,2 s.
2. **Poeira na luz:** até 48 partículas finas flutuam dentro do foco, desenhadas num `canvas`. Só no desktop.
3. **Brilho nas fichas:** a cada 1,1 a 2,5 s uma estrela pisca nas fichas do pote ou de uma aposta, no disco do dealer ou num ponto da borda dourada.
4. **Borda viva:** uma luz corre pela borda dourada do feltro (gradiente cônico com máscara, uma volta a cada 15 s).
5. **Minhas cartas reagem ao mouse:** inclinam até 18° em 3D, com um reflexo que acompanha o ponteiro. Só com `pointer: fine`.

Com movimento reduzido, nada disso existe. Com a aba escondida, os laços param.

## 6. Minhas vitórias na mesa nova (a escada)

Os degraus, os tempos e as regras de "Dobrou!" e "Eliminou X" são os do `DESIGN.md` §6, sem mudanças. Muda onde as coisas acontecem:

| Peça | Onde fica |
|---|---|
| **Cartas heroínas** | As **cartas de verdade** voam (as da mesa comunitária e as minhas, sem clones) para a fileira acima da mesa comunitária, em y ≈ 230 de 900. A trinca e os dois pares usam 82 px entre cartas; a cascata, 70 px; o leque usa um pivô 150 px abaixo da fileira, ±30°, com a carta do meio na frente. |
| **Nome da mão** | Acima da mesa comunitária (y ≈ 330): carimbo, letra por letra ou faixa de folha de ouro, conforme o degrau. |
| **Valor ganho** | No lugar onde estava o pote (y ≈ 548). A faixa "Dobrou!" ou "Eliminou X" fica logo abaixo. |
| **Pote para o saldo** | A pilha do pote voa ficha por ficha até o saldo da barra. O saldo pula a cada ficha e depois conta subindo. O fogo (degrau 5+) acende atrás do saldo. |
| **Degrau 6** | A sala escurece numa camada abaixo das cartas heroínas, e os raios giram atrás do leque. |

Ordem: o adversário mostra as cartas (as dele ficam cinza), toca o meu degrau e depois a cauda (pote, valor, contagem, confete). Sem showdown, o último adversário joga as cartas e a cauda toca. Tocar na mesa continua pulando a encenação.

## 7. Sons

- **Kenney, Casino Audio 1.1 (CC0):**

  | Sample | Quando toca |
  |---|---|
  | `card-shuffle` | nova mão |
  | `card-slide-1..8` | distribuir, queimar, recolher |
  | `card-place-1..4` | virar, pousar |
  | `card-shove-1..4` | desistir |
  | `card-fan-1..2` | flop abrindo |
  | `chip-lay-1..3` | uma ficha |
  | `chips-collide-1..4` | pagar |
  | `chips-stack-1..6` | apostar ou aumentar |
  | `chips-handle-1..6` | pegar fichas, juntar o pote, pote para o vencedor |

- Os samples são convertidos para **MP3**, porque o Safari não toca todo `.ogg`. Ficam em `frontend/public/sfx/` com a licença da Kenney ao lado e um crédito no README.
- São carregados depois do primeiro gesto e decodificados em `AudioBuffer`. Cada toque sorteia um sample da família e varia a velocidade em ±6%; o mesmo tipo toca no máximo a cada 38 ms.
- `audio/sfx.ts` ganha esses tipos. Volume e mudo continuam no perfil.

## 8. Arquitetura (frontend)

- **Dependência nova:** `gsap` (^3.13, com MotionPathPlugin e Physics2DPlugin), carregado só no chunk da sala.
- **Módulo novo `frontend/src/table/`:**
  - `geometry.ts`: a elipse da mesa a partir da caixa do palco (cadeiras, pontos de aposta, fileira das heroínas, nome, valor, baralho e pote). É usado pelo React e pelas coreografias, para os dois concordarem.
  - `diff.ts`: `tableDiff(prev, next, seat) → TableEvent[]`, puro, a partir do `history`, das cadeiras e da rodada. Gera os eventos de nova mão, blind, passar, pagar, apostar ou aumentar (com `heavy`), all-in, desistir (com `timedOut`), troca de rodada (juntar e as cartas novas), showdown e pote para o vencedor. Testado como o `detectPoker`.
  - `player.ts`: as coreografias em GSAP, uma por evento. Ações tocam na hora; rodada e mão nova entram numa fila curta (§4.3). Com movimento reduzido não cria animação: o React já mostra o estado final.
  - `ghosts.ts`: um cache das posições (coordenadas da mesa) dos nós acompanhados, como cartas e pilhas, atualizado depois de cada commit. Assim, um nó que o React já tirou (cartas desistidas, pilhas juntadas) ainda pode voar como "fantasma" na camada de efeitos.
  - `faces.ts`: um tick do GSAP marca `.down` nas cartas pelo ângulo do giro, para que a face visível nunca dependa de `backface-visibility` (decisão 7).
  - `ambient.ts`: os laços da §5.
- **React desenha o estado de destino.** Os ganchos `data-seat`, `data-card`, `data-bet` e `data-pot` marcam os nós. O player anima a partir do estado anterior: `gsap.from` nos nós novos e fantasmas nos removidos.
- **`PokerRewardLayer`** continua dono da encenação do fim da mão e da escada:
  - as funções de `rewards/ladder.ts` e `rewards/effects.ts` trocam WAAPI pelo GSAP;
  - elas recebem as posições de `geometry.ts`;
  - a `Timeline` caseira vira uma timeline do GSAP.
- **Replays** continuam sem a camada de movimento.

## 9. Backend (pequeno)

- **`PublicAction.timed_out`** (motor, puro): verdadeiro quando o fold ou o check veio da ação `timeout`. O `history` da view expõe o campo, e é ele que liga o aviso "Tempo esgotado".
- **Mãos encerradas numa mesma atualização** (pendência da F2: duas mãos seguidas sem decisão chegam juntas e só a última é encenada):
  - a view ganha **`recent_hands`**, as 3 últimas mãos encerradas, da mais antiga para a mais nova, no formato de `last_hand`;
  - o cliente encena **cada mão** que ainda não encenou, pelo número;
  - assim, todos os humanos da mesa veem as mesmas mãos (pensando no PvP);
  - `last_hand` continua, igual ao último item, até o cliente migrar.
- Nenhuma regra muda: o `RULES_VERSION` continua 4. A recuperação reconstrói a partida pelo log, então partidas em andamento ganham os campos novos.

## 10. Acessibilidade e movimento reduzido

- **Com movimento reduzido:**
  - nada voa, treme ou aproxima, e não há partículas nem ambiente;
  - as cartas aparecem no lugar e os valores mudam no lugar;
  - os avisos de ação aparecem sem animação;
  - a escada mostra só o nome e o valor, como hoje.
- **Leitor de tela:** cada ação é anunciada uma vez numa região viva educada ("O Maníaco aumentou para 80", "Tempo esgotado para A Rocha").
- **Contraste:** os avisos usam os tokens verificados do `DESIGN.md` §2. O vermelho `danger` sobre `room` entra no `contrast.test.ts`.
- **Interação:** a inclinação das cartas só existe com mouse, nunca no toque. Todos os alvos continuam com pelo menos 44 px.

## 11. Desempenho

- Anima só `transform`, `opacity` e `filter`. O borrão (`filter: blur`) aparece só nas até 2 cartas de um fold, durante o voo.
- No máximo 60 partículas ao mesmo tempo no desktop e 30 no celular. Fantasmas e partículas se removem ao terminar.
- O `canvas` da poeira só existe no desktop e para com a aba escondida.
- Meta: 60 fps num notebook médio, sem tarefa longa (> 50 ms) durante um aumento. Medido com o trace do Playwright.

## 12. Testes

- **Unidade:**
  - `tableDiff`: cada tipo de ação, a regra do pote, tempo esgotado, troca de rodada, nova mão e potes laterais;
  - `geometry`: de 2 a 6 cadeiras sem sobreposição com a mesa comunitária, o pote e a barra, em 1280 × 720, 1440 × 900 e 1920 × 1080;
  - `faces`: o ângulo escolhe a face;
  - o player com movimento reduzido não cria tweens;
  - as posições da escada;
  - `recent_hands`: duas mãos chegando juntas são encenadas na ordem.
- **Motor:**
  - `timed_out` só aparece em timeouts;
  - `recent_hands` tem limite e é público;
  - as propriedades da F2 continuam valendo.
- **Adversariais:** `recent_hands` nunca traz mão desistida nem carta que ninguém mostrou.
- **E2E:**
  - em 1440 × 900 e 1920 × 1080, a mesa e a barra cabem sem rolagem, e o oval tem pelo menos 55% da altura da tela;
  - continua sem rolagem lateral a 360 px;
  - a partida de poker vai até o pódio no desktop e no celular;
  - o replay continua verificado.
- **Aceite visual:** o dono joga uma partida no app real antes do último PR.

## 13. Entregas (um PR por etapa, nesta ordem)

1. **Esta spec.**
2. **Motor e protocolo:** `timed_out`, `recent_hands`, tipos do protocolo e adversariais.
3. **Base de movimento e som:**
   - o `gsap` e os samples da Kenney em MP3 no `sfx.ts`;
   - `faces.ts` e `geometry.ts`;
   - a camada de efeitos usando GSAP.
4. **Layout A no desktop, parado:**
   - página larga, borda de laca e geometria;
   - minha cadeira no feltro, pilhas de aposta, pote em pilha, baralho, disco do dealer;
   - barra de ações e avisos de ação sem animação.
5. **Núcleo do movimento:** `tableDiff`, player, fantasmas, fila (§4.3), movimento reduzido e a região viva.
6. **Ações:** blinds, passar, pagar, apostar ou aumentar (e a do tamanho do pote), desistir, a vez (luz e anel) e o tempo esgotado.
7. **Rodadas e mãos:**
   - juntar no pote, flop, turn e river com suspense;
   - nova mão (recolher, dealer, embaralhar, distribuir);
   - showdown e pote para o vencedor;
   - a encenação de `recent_hands`.
8. **A escada na mesa nova:** a migração para o GSAP e as posições da §6.
9. **Ambiente** (§5).
10. **Passada no celular, E2E e `DESIGN.md`** (§14), seguida das rodadas reais com o dono.

## 14. Mudanças no `DESIGN.md` e na spec da F2

- **§6 Motion:**
  - "Nothing loops at rest" passa a ser "Em repouso, só os cinco laços de ambiente da mesa de poker se mexem (luminária, poeira, brilho, borda viva, inclinação das cartas), e eles param com movimento reduzido";
  - o motor passa a ser "GSAP na mesa e nas recompensas; Motion nas molas dos componentes";
  - entram a tabela da §4.1 e os avisos de ação.
- **§7 Sound:** samples gravados CC0 (Kenney) para cartas e fichas; o resto continua sintetizado.
- **§9 Anti-patterns:**
  - "anything that loops at rest" ganha a exceção da §5;
  - a lista de gradientes permitidos ganha a laca da borda (um material).
- **§10 Mesa de poker:** o layout A no desktop, as apostas no feltro a partir de `lg`, o disco do dealer, a borda de laca, os avisos de ação, a escada na mesa nova e o verso decidido pelo ângulo.
- **Spec da F2:**
  - na §7.1, o desktop passa a ser o layout A;
  - na §7.2, os instantâneos passam a ser a §4 desta spec, e a pendência das mãos juntas se resolve com `recent_hands`.

## 15. Critérios de aceite

1. Do desktop de 1280 a 1920 px: a mesa e a barra enchem a altura da tela, sem rolagem a 1440 × 900 e sem área grande vazia.
2. Toda ação da mesa tem a sua coreografia, no desktop e no celular. Numa partida inteira contra bots, a mesa nunca fica mais de 1 s atrás das views.
3. As minhas vitórias tocam a escada aprovada sobre a mesa nova.
4. Com movimento reduzido, nada disso se mexe e tudo continua legível.
5. Sem regressões: a partida E2E vai até o pódio, o replay é verificado e não há rolagem lateral a 360 px.
6. O 21 não muda.

## 16. Fora de escopo

A mesa do 21 (vai reaproveitar estas peças depois), música, mudar o efeito de all-in ou os degraus da escada, time bank e vídeos feitos no Manim (talvez um vídeo de portfólio sobre o commit-reveal, em outra hora).
