# Curinga: repaginação visual "Salle Privée" e camada de recompensa

- **Data:** 2026-10-01
- **Status:** aguardando revisão do Gabhriel
- **Relação com a spec principal** (`2026-09-29-curinga-design.md`): substitui a direção visual da §12 e acrescenta a camada de recompensa. O resto da spec continua valendo. A F7 (polimento geral; era a F6 até 03/11, quando a otimização ganhou a sua própria fase) continua existindo; esta entrega antecipa só a direção de arte e os momentos de recompensa, antes da F2.
- **Mockups aprovados:** `docs/superpowers/mockups/2026-10-01-salle-privee-vitoria.html` (abrir no navegador; usa fontes e confete de CDN, só para referência).

---

## 1. Objetivo

O jogador abre `https://localhost`, joga uma rodada e sente um cassino de verdade. Ganhar tem que ser um momento: o número sobe contando e tremendo, as fichas voam, o salão brilha. A intensidade cresce com o tamanho do ganho, como no Balatro.

**Critérios de sucesso**
1. Todas as telas usam a Salle Privée: não sobra redemoinho, CRT, Pixelify Sans nem Rubik.
2. O jogador vê o desfecho de cada rodada: a carta fechada vira, o dealer compra carta por carta, cada mão mostra o resultado.
3. Cada vitória toca a sequência do seu nível (§5.3), e a vitória da partida toca a tela de vitória (§5.4).
4. Com "reduzir animações" (conta ou sistema), nada treme, nada voa, e o resultado aparece na hora.
5. Contraste AA no texto, alvos de toque de 44 px e nenhuma rolagem lateral em 360 px continuam valendo.
6. Os testes de unidade, adversariais e E2E continuam verdes.

## 2. Decisões tomadas nesta conversa

| # | Decisão |
|---|---|
| 1 | Direção de arte **B, "Salle Privée"**: laca verde-escura, folha de ouro, leque art déco, fichas de marfim e bordô (entre três direções mostradas: Fremont Street 1962, Salle Privée, salão de caça-níquel). |
| 2 | O aviso de caos é a **cartela art déco** com filete duplo em menta, **sem os leques nas pontas**. |
| 3 | Os momentos de recompensa da lista da §5.1 foram aprovados, com **muito efeito nas vitórias de mão e de partida**, inspirado no Balatro. |
| 4 | A sequência de vitória do mockup (§5.3 e §5.4) foi aprovada como está. |
| 5 | Abordagem **A**: troca de tokens e componentes mais uma camada de recompensa separada. Sem canvas/WebGL para a mesa. |

## 3. Sistema visual

### 3.1 Sala
- **Fundo:** laca `#0c1612` com grão sutil (ruído SVG fixo, `pointer-events: none`, opacidade ~0,14 em `overlay`).
- **Moldura:** filete dourado duplo contornando a tela: `rgba(212,175,55,.45)` por fora e `.25` por dentro, com 5 px entre eles.
- **Leque art déco:** raios dourados (`rgba(212,175,55,.38)`) num semicírculo atrás do dealer. Fica parado; só recebe a varredura de brilho na vitória (§5.3).
- **Saem:** `SwirlBackground` (WebGL e fallback), `CrtOverlay` e o toggle de CRT. O campo `settings.crt` continua aceito pela API, sem efeito.

### 3.2 Paleta (tokens em `index.css`, cada cor com uma função)

| Token | Hex | Função |
|---|---|---|
| `--color-room` | `#0c1612` | fundo da sala, texto sobre ouro |
| `--color-room-raised` | `#12201a` | campos, superfícies internas |
| `--color-felt` | `#14583c` | centro do feltro |
| `--color-felt-edge` | `#0a3524` | borda do feltro |
| `--color-gold` | `#d4af37` | filetes, bordas, botões secundários |
| `--color-gold-light` | `#f3dd92` | texto dourado, saldo, botão principal (topo) |
| `--color-gold-deep` | `#c9a23c` | botão principal (base) |
| `--color-ivory` | `#f6efdc` | texto de leitura sobre feltro e laca |
| `--color-ivory-dim` | `#c8bfa6` | texto secundário |
| `--color-bordeaux` | `#6b1020` | fichas, ação destrutiva |
| `--color-danger` | `#ff8a7a` | erro e "estourou" |
| `--color-chaos-mint` / `--color-chaos-uv` | `#3cffd0` / `#5200ff` | **só caos** (cartela, carta curinga) |
| `--color-chaos-ink` | `#12063a` | fundo da cartela |
| `--color-boss` / `--color-ceremony` | `#000000` / `#ffc000` | **só** vitória, boss, Ascensão |

O `contrast.test.ts` passa a verificar a paleta nova. Pares que precisam de AA 4,5:1: marfim sobre feltro e sobre laca; ouro claro sobre laca; laca sobre ouro (botão principal); menta e `#eafff7` sobre a tinta da cartela; preto sobre `#ffc000`.

### 3.3 Tipografia
- **Limelight** (art déco): títulos, o nome "Curinga", nomes de evento de caos, saldo, "+150", "Blackjack", "Vitória".
- **Josefin Sans** (600/700): texto, rótulos, botões.
- Ambas auto-hospedadas via `@fontsource/limelight` e `@fontsource/josefin-sans`, porque a CSP do Caddy só permite `font-src 'self'`.
- Números de dinheiro com `font-variant-numeric: tabular-nums`.
- Saem `@fontsource/pixelify-sans` e `@fontsource-variable/rubik`.

### 3.4 Componentes
- **Botão principal:** pílula com degradê `--color-gold-light` → `--color-gold-deep`, texto laca. Um por tela.
- **Botão secundário:** pílula laca com borda de 1 px dourada e texto ouro claro.
- **Botão destrutivo:** pílula laca com borda e texto bordô claro, só para perder algo (sair da cadeira, encerrar sala).
- **Toque:** o botão afunda 1–2 px no `:active`.
- **Painel:** fundo laca a ~85% e filete duplo dourado.
- **Mesa:** feltro radial `--color-felt` → `--color-felt-edge`, com a borda superior em filete dourado duplo (como no mockup).
- **Carta:** marfim `#fdfbf6`, borda dourada de 1 px, índice de canto e naipe central. O verso usa um padrão diagonal laca e ouro. O nome acessível da carta virada continua "carta virada para baixo".
- **Ficha:** argila com bordas listradas (marfim, bordô, verde).
- **Placa de saldo:** pilha de fichas mais o número em Limelight; é o alvo das fichas voando (§5.2).
- **Cartela de caos:** hexágono alongado (`clip-path` com pontas de 16 px), filete duplo menta, fundo `--color-chaos-ink`, nome em Limelight menta e explicação em Josefin `#eafff7`. O próximo turno aparece numa pílula menta abaixo, com "Próximo turno: <nome>". **Sem ornamentos nas pontas.**
- **Pódio e vitória:** preto e `#ffc000` (§5.4).

### 3.5 Movimento e acessibilidade
- **Toda animação responde a um evento do jogo** (aposta, carta, resultado, caos, vitória). Nada fica em loop em repouso.
- **Reduzir animações** (preferência da conta ou `prefers-reduced-motion`): sem tremor, sem voo, sem confete, sem contagem. O texto do resultado aparece direto e o saldo já mostra o valor final.
- Foco visível em todo controle, alvos de 44 px, nada de rolagem lateral em 360 px.

## 4. Desfecho da rodada no motor

**Problema.** Quando a última mão para, `apply` acerta a rodada e abre a próxima na mesma transição: as mãos são limpas e o `last_round` só traz `deltas`, `dealer_total` e `dealer_busted`. O cliente nunca vê o dealer virar a carta nem comprar, e não sabe qual mão foi blackjack.

**Mudança.** `RoundResult` guarda o desfecho público, e a view o expõe em `last_round`:

```json
{
  "round": 4,
  "deltas": [150, -10, 0],
  "dealer_total": 26,
  "dealer_busted": true,
  "dealer": { "cards": ["KC", "7D", "9S"], "total": 26, "busted": true, "natural": false },
  "seats": [
    { "seat": 0, "bet": 100, "delta": 150, "hands": [
      { "cards": ["AS", "KH"], "bet": 100, "total": 21, "outcome": "blackjack", "cursed": false, "delta": 150 } ] },
    { "seat": 1, "bet": 10, "delta": -10, "hands": [
      { "cards": ["TC", "6D", "9H"], "bet": 10, "total": 25, "outcome": "bust", "cursed": false, "delta": -10 } ] },
    { "seat": 2, "bet": null, "delta": 0, "hands": [] }
  ]
}
```

- `outcome`:
  - `blackjack`: natural que ganhou;
  - `win`: ganhou sem natural;
  - `push`: empate, incluindo natural contra natural;
  - `lose`: perdeu sem estourar;
  - `bust`: passou do alvo.
- `bet` da cadeira = a aposta inicial, feita na fase de aposta (sem dobra nem split). `bet` da mão = o que estava em jogo naquela mão (com dobra).
- `delta` da mão = resultado do acerto menos a penalidade da carta amaldiçoada. `delta` da cadeira = soma das mãos, limitada a `-fichas` (como hoje).
- Cadeira eliminada: `hands: []`, `delta: 0` e `bet: null`.
- `deltas`, `dealer_total` e `dealer_busted` continuam, para não quebrar clientes. O `replay_view` mostra o mesmo bloco.
- **Informação oculta:** tudo isso é público no acerto (a carta fechada já foi revelada). Mãos de caos **não** entram (decisão 3 da spec principal). O teste adversarial confere que `last_round` nunca traz mão de caos nem cartas de uma rodada em andamento.

## 5. Camada de recompensa (`frontend/src/rewards/`)

### 5.1 Eventos (`detect.ts`, função pura)
`detect(prev: BlackjackView | null, next: BlackjackView, seat: number | null): RewardEvent[]` compara duas views da mesma partida:

| Evento | Quando | Encenação |
|---|---|---|
| `bet` | a aposta da minha cadeira apareceu | ficha desliza até o círculo de aposta, clique de argila |
| `deal` | aumentou o número de cartas na mesa | carta voa do sapato e vira, estalo (o som já existe) |
| `round` | `last_round.round` mudou | §5.2 (desfecho) e, para a minha cadeira, a vitória do nível dela (§5.3) |
| `bust` | minha mão estourou | a mão treme de leve e escurece |
| `chaos` | entrou um id novo em `events.pending` | a cartela entra com o brilho menta passando e as cartas da mesa tremem por 200 ms |
| `card_won` | minha `chaos_hand` cresceu no fim da partida | a carta curinga holográfica gira e entra na mão |
| `match_won` | `match_over` me põe entre os vencedores | §5.4 |

### 5.2 Desfecho da rodada (2 a 4,5 s)
1. A carta fechada do dealer vira (300 ms).
2. O dealer compra carta por carta, a partir de `last_round.dealer.cards` (350 ms cada).
3. As mãos das outras cadeiras mostram o resultado rapidamente: fichas deslizando e "+X" ou "−X" pequeno.
4. A minha mão toca a sequência do seu nível (§5.3).

Enquanto isso o servidor já está na fase de aposta: a barra de ação fica disponível por baixo e o cronômetro corre normalmente. **Tocar a encenação pula para o fim.**

### 5.3 Vitória de mão: três níveis
Nível pela razão `delta / bet` da minha cadeira na rodada, sobre a **aposta inicial** (assim, dobrar e ganhar, ou ganhar as duas mãos de um split, chega a 2): **3** se ≥ 2; **2** se blackjack ou ≥ 1,5; **1** nos demais ganhos.

| | Nível 1 | Nível 2 | Nível 3 |
|---|---|---|---|
| Cartas da mão | pulam | pulam | pulam |
| Texto | "+20" (34 px) | "Blackjack" (se for) + "+150" (44 px) | "+400" (54 px) |
| Varredura dourada no leque | não | 1,1 s | 1,1 s |
| Fichas voando até a placa | 2 | 7 | 12 |
| Contagem do saldo | 520 ms | 1.000 ms | 1.400 ms |
| Tremor dos dígitos | leve | médio | forte, com aura de fogo |
| Tremor de tela | não | não | 7 px, 520 ms, com clarão |
| Som | tiques subindo de tom | tiques e acorde | tiques e acorde |
| Confete dourado | não | rajada pequena | rajada grande |

O texto pula com overshoot (0 → 1,45 → 0,92 → 1,05 → 1) e sobe sumindo.

### 5.4 Vitória da partida
1. Tela preto e `#ffc000` sobre a mesa.
2. A coroa cai (700 ms) e "Vitória" quica letra por letra (520 ms cada, 90 ms entre elas).
3. Chuva de confete por 2,6 s.
4. O total final conta de 0 até o saldo (2,2 s, começando em 1 s), com aura de fogo e tiques.
5. Explosão de confete, tremor de 6 px, pódio entrando cadeira por cadeira (160 ms) e "Revanche" pulsando.

Quem não venceu vê o pódio sem coroa e sem fogo. A animação de derrota continua a de hoje.

### 5.5 Arquitetura
- **`detect.ts`:** puro, sem React.
- **`useRewards(match)`:** guarda a view anterior e enfileira os eventos.
- **`RewardLayer`:** toca a fila em ordem, um evento por vez, e se limpa ao trocar de partida.
- **`effects/`:** `pop`, `flyChips`, `countUp`, `shake`, `sweep`, `burst`, `victory`. Usam a Web Animations API ou o Motion, mais o `canvas-confetti`.
- **Placa de saldo:** mostra o saldo "exibido", que só alcança o real ao fim da contagem.
- **`sfx.ts`:** ganha `tick(step, total)` com tom subindo, `chord` e `clink`. Nada toca antes do primeiro gesto (regra atual).
- **Reduzir animações:** a fila resolve cada evento na hora, mostrando só texto e o valor final.

## 6. Telas
Entrada, hub, configurações (sem o toggle de CRT), lobby da sala, mesa de 21, pódio e replay: todas na Salle Privée. O replay também mostra o desfecho de cada rodada a partir de `last_round`, mas sem a camada de recompensa (é para estudar, não para comemorar).

## 7. Testes
- **Motor:** `last_round` traz o desfecho certo para blackjack, ganho, empate, perda, estouro, carta amaldiçoada, split e dealer com natural. Propriedade: a soma dos `delta` das mãos (com o limite da cadeira) é igual ao `deltas` de sempre.
- **Adversarial:** `last_round` nunca traz mão de caos.
- **`detect.ts`:** cada evento e cada nível, incluindo "nenhum evento" quando a view não muda.
- **`RewardLayer`:** com relógio falso, "Blackjack", "+150" e "Vitória" aparecem e somem, o saldo exibido termina igual ao real, tocar pula para o fim, e com "reduzir animações" nada anima.
- **Design:** contraste da paleta nova e alvos de 44 px.
- **E2E:** os specs atuais continuam verdes, com os textos novos. Rodada real no Chrome em desktop e 360 px, com capturas no PR.

## 8. Entregas (um PR por etapa, nesta ordem)
1. **Motor:** desfecho da rodada em `last_round` (§4).
2. **Fundação visual:** `DESIGN.md` reescrito, tokens, fontes, botão, painel, carta, ficha, placa de saldo, sala com moldura e leque; saem o redemoinho e o CRT.
3. **Mesa e lobby** no novo visual, com a cartela de caos.
4. **Camada de recompensa:** `detect`, `RewardLayer`, desfecho da rodada (§5.2), três níveis (§5.3), estouro, caos, carta ganha, sons.
5. **Vitória da partida** (§5.4).
6. **Demais telas:** entrada, hub, configurações e replay.

## 9. Fora de escopo
Música, temas cosméticos (F5), poker e xadrez (F2/F3), mudanças de regra do 21.

## 10. Mudanças na spec principal
- **§12:** a direção visual passa a ser a Salle Privée (este documento). A camada de partículas deixa de ser limitada a ~5 momentos: vale a lista da §5.1 daqui.
- **Apêndice A:** novas linhas 41 (direção Salle Privée), 42 (cartela art déco para o caos) e 43 (recompensas no estilo Balatro, com mais efeito nas vitórias).
