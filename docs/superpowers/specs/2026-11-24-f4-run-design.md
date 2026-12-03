# F4 — A run solo

**Status:** rascunho de 24/11/2026, para a aprovação do Gabhriel.
**Base:** spec principal §8 (visão da run), §13 (progressão da F5) e §5.5 (mão de cartas); o grill de 24/11/2026 (decisões abaixo).
**Depende de:** a primeira onda de cartas de caos (spec própria, a escrever), que leva cada jogo a umas 10 cartas e define a versão melhorada de cada carta. O plano da F4 só começa depois dessa onda.

## 1. Intenção

A run é o modo solo do Curinga: uma jornada por um mapa de 3 atos, com lutas de 21, poker e xadrez contra a casa e os bots, eventos, loja, descanso e um boss no fim de cada ato. A Vida chega a zero, e a run acaba.

**Por quê (o dono, 24/11):** o que a run dá, e uma sala com bots não dá, é **a sensação de progressão e de montar uma estratégia ao longo do mapa**. Cada escolha (que caminho seguir, que carta pegar, que relíquia comprar, quando curar) deve pesar no que vem depois. A progressão entre runs continua a do spec principal: sem XP e sem desbloqueio de cartas, só a Ascensão, os títulos e (na F5) os cosméticos.

### Objetivos
- Uma run completa (3 atos, 3 bosses) jogável no celular e no desktop, retomável em outro dia.
- Estratégia de rota: o mapa mostra tudo o que importa para planejar (tipo de cada parada, jogo de cada luta, o boss do ato).
- Um "build" feito de **mão de cartas de caos** (até 3) e **relíquias**.
- Ascensão A1–A10 e Infinito.
- A run inteira verificável pela seed, como as partidas.

### Não objetivos (F4)
- Cenários de xadrez ("mate em 5" etc.): ficam para depois; a luta de xadrez da F4 é uma partida normal.
- Missões diárias, conquistas e cosméticos: são da F5. A F4 só grava os fatos que eles vão ler (§10).
- A mesa do motor do 21 no desktop (depois da F7): no desktop a luta de 21 usa a mesa DOM.
- Run com amigos, ranking, seed do dia.
- A meta de 45–60 min do spec principal: fica de lado por agora (o dono, 24/11). A run da F4 é longa (§3.6) e se retoma quando quiser.

### Antiobjetivos (o que faria a F4 falhar mesmo funcionando)
- Escolhas sem peso: uma recompensa que é sempre óbvia, uma relíquia sempre melhor que as outras, uma rota que não importa.
- Carta ou relíquia morta: uma carta de xadrez num ato sem xadrez à frente. Por isso cada ato tem pelo menos 2 lutas de cada jogo (§3.1) e a loja compra cartas (§4.3).
- Perder o progresso: uma luta que some ou é decidida por um bot porque o jogador fechou o app.

## 2. Decisões do grill (24/11/2026)

| # | Tema | Decisão |
|---|---|---|
| 1 | Para que serve a run | Progressão e estratégia ao longo do mapa. |
| 2 | Cartas nas lutas de poker e xadrez | **Só as da mão da run.** As lutas da run não distribuem cartas (nem o Gelo inicial do xadrez contra a IA, nem as do poker na 3ª mão). O Draft sai da run. |
| 3 | Como se ganham cartas | **Escolha após vencer:** 3 cartas sorteadas (de qualquer jogo, pela raridade), fica com 1 ou pula. Com a mão cheia, a nova entra e descarta-se uma (regra da 4ª carta). A elite dá essa escolha e uma relíquia. Também a loja e os eventos. |
| 4 | Relíquias | Mais ou menos metade universal, metade de um jogo só (puxam a rota para os nós daquele jogo). |
| 5 | Duração das lutas | Não precisa ser curta, pelo menos de início: o xadrez é uma partida normal contra a IA. |
| 6 | Mais cartas de caos | Pelo menos 30 por jogo, em ondas: uma onda leva cada jogo a ~10, depois a run, depois as ondas até 30. As cartas novas entram no catálogo de todos (salas também). |
| 7 | Plataforma | Celular primeiro; o desktop funciona. |
| 8 | Boss | Sorteado pela seed entre 3 por ato (um por jogo) e **mostrado desde o início do ato**. |
| 9 | O resto (mapa, Vida, Fichas, loja, descanso, eventos, relíquias, Ascensão, fim) | A proposta da §3 a §8, aceita como está ("tá bom assim"). Os números são de partida, para ajustar jogando. |

Das regras da §5.5 do spec principal continuam valendo: mão máxima 3; a 4ª entra obrigatoriamente e o jogador descarta uma das antigas (`discard_card`); carta de outro jogo só se joga em lutas daquele jogo; não se joga carta na última rodada/turno.

## 3. A jornada

### 3.1 O mapa (por ato)
- **8 andares + o boss**, numa grade de **4 colunas**. Cada parada liga a 1 ou 2 paradas do andar de cima, sem caminhos que se cruzem. O jogador começa em qualquer parada do andar 1 e sobe um andar por vez.
- **Andares 1 e 2:** só lutas. **Andares 3 a 7:** sorteio com pesos (luta 45, ❓ 25, elite 10, loja 10, descanso 10). **Elite só do andar 4 em diante.** **Andar 8:** só descanso. Depois do 8, o boss.
- **Garantias por ato** (o gerador refaz até cumprir, com um limite e um mapa de reserva válido): pelo menos 2 lutas de cada jogo (contando elites), pelo menos 1 loja e 1 elite alcançáveis, nenhum caminho com duas elites, duas lojas ou dois descansos seguidos.
- **O jogo de cada luta** (normal ou elite) é sorteado com peso igual entre os três, respeitando as garantias.
- **Tudo à vista:** desde o começo do ato o jogador vê o mapa inteiro, o tipo de cada parada, o jogo de cada luta e o boss (nome, jogo e o evento de assinatura). O ❓ não diz qual evento é até entrar.
- Gerado pelo fluxo `map` da seed da run, ato por ato, no começo de cada ato.

### 3.2 Início da run
- O jogador escolhe a **Ascensão** (entre as liberadas, §7) e começa.
- **Bênção:** escolhe 1 de 3, sempre uma de cada tipo: uma relíquia comum sorteada, +60 Fichas, uma carta rara sorteada. (Na F5, os bônus de missão também entram aqui.)
- **Começa com:** 60 de Vida (máxima 60), 50 Fichas, mão vazia, sem relíquias além da bênção.

### 3.3 Recursos
- **Vida.** Começa em 60. Derrota tira Vida (§3.5). Vida 0 = fim da run (derrota). Cura nunca passa da máxima.
- **Fichas.** A moeda da run, separada das fichas de mesa de cada luta. Ganha: luta 15–25, elite 30–40, boss 60 (sorteio uniforme no fluxo `rewards`). Gasta na loja e em alguns eventos.
- **Mão de caos.** Até 3 cartas (a relíquia Bolso fundo leva a 4; a A5 baixa para 2), de qualquer jogo. Uma carta pode estar **melhorada** (§4.4). *Revisado em 03/12/2026:* o dono quer **um deck por jogo**, montado ao longo da run com cartas das lojas e das vitórias sobre elites e bosses (spec da onda 1 §11.2). O tamanho do deck, como uma luta tira cartas dele e o que muda na loja e nas recompensas ficam para o grill do plano da F4.
- **Relíquias.** Passivas, até o fim da run, sem limite de quantidade. Sem repetir a mesma relíquia numa run.

### 3.4 As lutas

Toda luta é uma partida normal do jogo, com `matches.run_id` apontando para a run, nas mesas que já existem. O que muda em relação à sala:

- **Sem timers de decisão, sem relógio de xadrez, sem bot assumindo, sem abandono.** Só há uma pessoa: se ela sai, a luta fica congelada e volta exatamente onde estava (mesmo outro dia, mesmo depois de o servidor reiniciar). O botão Pausar não aparece na luta da run.
- **Caos:** eventos ligados no 21 e no xadrez (o relógio de caos sorteia do catálogo inteiro do jogo, como "Aleatórias"). *Revisado em 03/12/2026:* o 21 sai do relógio (spec da onda 1 §11.2); só o xadrez sorteia. No poker não há eventos sorteados (spec F2), só cartas. **A mão da luta = as cartas da mão da run daquele jogo**; as outras ficam guardadas. As cartas jogadas saem da mão da run; nada entra durante a luta.
- **Bots sem mão de caos**, exceto quando o evento de assinatura de um boss diz o contrário (§6).

| Jogo | Luta normal | Elite | Vitória |
|---|---|---|---|
| **21** | Você sozinho contra o dealer, 10 rodadas, 1000 fichas de mesa, aposta mínima 10. | Meta mais alta (+300) e 1 evento aleatório anunciado na abertura, valendo desde a 1ª rodada. | Terminar as 10 rodadas com fichas ≥ a meta do ato: **1300 / 1500 / 1800**. Ficar sem fichas encerra a luta em derrota. |
| **Poker** | Heads-up contra 1 bot (personalidade sorteada: Rocha, Maníaco ou Pescador), 1000 fichas cada, blinds na velocidade normal, sem limite de mãos. | 3 na mesa: você contra 2 bots. | Ficar com todas as fichas. |
| **Xadrez** | Partida normal contra a IA, sem relógio, cores sorteadas. IA por ato: **iniciante / clube / forte**. | IA um nível acima. No ato 3 a IA já é forte: a elite tem, em vez disso, 1 evento aleatório garantido na 6ª fronteira. | Vencer. **Empate não é vitória** (sem recompensa, meia perda de Vida). Desfazer lance: 1 por luta, como na sala. |

### 3.5 Derrota
- **Perda base por ato:** 10 / 15 / 20 de Vida. **Elite e boss:** × 1,5 (arredondado para cima).
- **21:** a perda depende de quanto faltou para a meta: `fração = min(1, falta / (meta / 2))`, `perda = ⌈base × (0,5 + 0,5 × fração)⌉`. Exemplo, ato 1: terminar com 1200 para uma meta de 1300 tira 6; ficar sem fichas tira 10.
- **Poker:** perda base. **Xadrez:** perda base; empate, metade.
- Uma derrota numa luta normal ou elite não dá recompensa, e a run segue para o andar de cima.
- **Perder para o boss tira Vida e o boss é jogado de novo** (nova partida, nova seed derivada), até vencer ou a Vida acabar. O boss é uma barreira.

### 3.6 Duração esperada
Uns 18 a 20 lutas por run. Com lutas normais (21: ~5 min; poker heads-up até o fim: ~15–25 min; xadrez sem relógio: ~15–30 min), a run da F4 leva **algumas horas**, jogadas em várias sessões. É consciente (decisão 5); encurtar fica para depois de jogar (cenários de xadrez, limite de mãos no poker).

## 4. Recompensas, loja, descanso

### 4.1 Depois de vencer
- **Luta:** Fichas (15–25) e a **escolha de cartas:** 3 cartas sorteadas do catálogo inteiro (os três jogos, pesos 60/30/10 por raridade, sem repetir dentro da oferta). Fica com 1 ou pula. Com a mão cheia, a nova entra e o jogador descarta uma das antigas (regra da 4ª carta); quem não quer a carta pula.
- **Elite:** o mesmo, mais Fichas de elite (30–40) e **1 relíquia** sorteada (comum 60 / rara 30 / lendária 10, entre as que ele ainda não tem).
- **Boss:** 60 Fichas, a escolha de cartas e **a escolha de 1 relíquia entre 3** (só raras e lendárias). Vencer o boss cura **metade da Vida que falta**. O boss do ato 3 encerra a run em vitória, sem recompensa.
- **Sem relíquia para dar** (todas já são do jogador): a relíquia vira 50 Fichas.

### 4.2 A loja
| Item | Preço (Fichas) |
|---|---|
| 3 cartas (sorteadas como a escolha de cartas) | comum 40 · rara 55 · lendária 70 |
| 2 relíquias | comum 120 · rara 160 · lendária 200 |
| Cura de 15 Vida (1 por visita) | 40 |
| Carta aleatória (a carta só aparece depois de comprar; regra da 4ª carta) | 25 |

O estoque é sorteado ao entrar (fluxo `shop`, por parada) e não se renova na mesma visita.

### 4.3 Vender carta (substitui o "remover carta" do spec principal)
Com mão de 3, remover seria igual a descartar. Na loja, o jogador **vende** uma carta da mão: comum 15, rara 25, lendária 40 Fichas.

### 4.4 Descanso e carta melhorada
- O descanso dá **uma** das duas: **cura 30% da Vida máxima**, ou **melhora 1 carta** da mão.
- **Carta melhorada:** cada carta do catálogo tem uma versão melhorada (mais duração, parâmetro mais forte, ou um efeito a mais), definida carta a carta **na spec das cartas** (onda 1, que cobre também as 11 cartas de hoje e as 3 do xadrez). Na mão, a carta melhorada mostra um "+". Uma carta melhora uma vez só.
- Fora da run (salas), cartas melhoradas não existem.

## 5. Relíquias (24 na F4)

Proposta de partida; o efeito exato e os números se fecham no plano. Raridade: C comum, R rara, L lendária.

### 5.1 Universais (12)
| Relíquia | | Efeito |
|---|---|---|
| Bolso fundo | R | Mão de até 4 cartas. |
| Ficha da sorte | C | +10 Fichas por vitória. |
| Curativo | C | Cura 6 Vida ao vencer uma elite. |
| Casca grossa | R | A 1ª derrota de cada ato tira só metade da perda. |
| Lupa | C | O ❓ mostra o nome do evento antes de você entrar. |
| Cupom | C | A loja custa 20% menos. |
| Quarta opção | R | A escolha de cartas mostra 4. |
| Coração extra | C | +10 de Vida máxima (e cura 10). |
| Fogueira | C | O descanso cura 40% em vez de 30%. |
| Cofrinho | R | Ao entrar numa loja, ganha 1 Ficha a cada 10 que tiver (até 20). |
| Amuleto | L | A 1ª carta jogada em cada luta volta para a mão, se você vencer a luta. |
| Mapa do contrabandista | R | Uma vez por ato, pode subir para uma parada do andar de cima sem ligação com a sua. |

### 5.2 Do 21 (4)
| Relíquia | | Efeito |
|---|---|---|
| Sapato do crupiê | R | Na 1ª rodada de cada luta de 21, você vê a carta escondida do dealer. |
| Fichas marcadas | C | As lutas de 21 começam com +200 fichas de mesa. |
| Mão firme | R | O 1º estouro de cada luta de 21 vira empate (a aposta volta). |
| Meta baixa | C | A meta das lutas de 21 cai 100. |

### 5.3 Do poker (4)
| Relíquia | | Efeito |
|---|---|---|
| Lente | C | Cada luta de poker começa com uma Espiã extra na mão, que vale só nessa luta. |
| Pilha alta | C | As lutas de poker começam com +25% de fichas. |
| Blinds lentas | C | As blinds das lutas de poker sobem na velocidade lenta. |
| Ás na manga | R | Cada luta de poker começa com uma Troca extra na mão, que vale só nela (spec das cartas, onda 1, §7). |

### 5.4 Do xadrez (4)
| Relíquia | | Efeito |
|---|---|---|
| Volta atrás | C | +1 desfazer lance por luta de xadrez. |
| Peão a menos | R | A IA começa sem o peão da coluna f. |
| Gelo eterno | C | O Gelo que você joga dura 1 turno a mais. |
| Coroa | R | Empate numa luta de xadrez conta como vitória. |

(O "Relógio de areia" do mockup do grill dependia dos cenários, que saíram da F4.)

**Como as relíquias agem:** as universais agem na própria run (Vida, Fichas, mão, mapa, loja). As de um jogo entram na luta pela configuração da partida (`run_mods` do motor daquele jogo, §9.3): cada uma é um parâmetro ou um ponto de regra novo, testado no motor do jogo.

## 6. Bosses (9, três por ato)

Cada boss: um jogo, um **evento de assinatura** (uma regra só dele, fora do pool sorteável) e **1 evento aleatório** do catálogo do jogo, anunciado na 1ª fronteira (no poker, que não tem eventos sorteados, o "evento aleatório" é 1 carta de poker sorteada na mão do boss). *Revisado em 03/12/2026:* o 21 também deixa de ter eventos sorteados (spec da onda 1 §11.2); o "evento aleatório" do boss de 21 e a meta da elite de 21 ("1 evento aleatório anunciado na abertura") são revistos no grill do plano da F4. O boss do ato é sorteado entre os três do ato pelo fluxo `map` e aparece no mapa desde o início do ato.

| Ato | Jogo | Boss | Evento de assinatura |
|---|---|---|---|
| 1 | 21 | O Crupiê de Ferro | A aposta mínima dobra a cada 3 rodadas. |
| 1 | Poker | A Cartomante | A cada 3 mãos, ela espia uma das suas cartas (Carta espiã a favor dela). |
| 1 | Xadrez | O Coveiro | A cada 6 lances, uma casa vazia vizinha do seu rei vira Lava (anunciada um lance antes). |
| 2 | 21 | A Dona da Casa | O dealer para no 18 em vez do 17; meta +200. |
| 2 | Poker | O Barão | Recebe 1 carta de caos de poker sorteada a cada 4 mãos (mão de até 2). |
| 2 | Xadrez | A Rainha de Gelo | A cada 8 lances, um Gelo é anunciado a favor dela, nas casas que mais a ajudam. |
| 3 | 21 | O Ilusionista | O caos não para: um evento é anunciado a cada 2 rodadas (sorteio garantido). |
| 3 | Poker | O Magnata | Começa com o dobro de fichas; blinds turbo. |
| 3 | Xadrez | O Grão-Mestre | IA forte; você não pode desfazer lances; a cada 10 lances, a Névoa cobre o seu lado. |

Os eventos de assinatura usam o agendador (`every_n_turns`, previsto para os bosses na spec F2) ou a configuração da partida. Todos são anunciados antes de valer, como todo o caos do Curinga.

## 7. Ascensão e Infinito

- Vencer a run em A*n* libera A*n+1* e o título **"Vencedor A*n*"**. A primeira run é A0 (sem complicação); vencer A0 libera A1. Depois de A10 vem o **Infinito 1, 2, 3…**
- **A1–A10, cumulativas:**

| | Complicação |
|---|---|
| A1 | Elites com +1 evento aleatório. |
| A2 | Lutas mais duras: meta do 21 +100; bots de poker com +25% de fichas; IA do xadrez um nível acima no ato 1. |
| A3 | Loja 20% mais cara. |
| A4 | Perder para o boss tira o dobro de Vida. |
| A5 | Mão máxima 2. |
| A6 | Menos descanso: peso do descanso no sorteio dos andares 3–7 cai de 10 para 4. |
| A7 | Boss com 2 eventos aleatórios. |
| A8 | A loja tem só 1 relíquia. |
| A9 | A escolha de cartas mostra 2 (a Quarta opção leva a 3). |
| A10 | Vida inicial −25% (45). |

- **Infinito *n*:** A10 mais *n* complicadores sorteados pela seed da run de uma lista de 10. Até *n* = 10 sem repetir; daí em diante repetem e somam.
  1. Lutas normais com 1 evento aleatório ativo desde o início.
  2. Vida máxima −10.
  3. Fichas ganhas −25%.
  4. Preços +15%.
  5. Elites desde o andar 2.
  6. Bosses com +1 evento aleatório.
  7. O descanso não melhora cartas.
  8. A cada ato, uma relíquia sua fica desligada (sorteada, mostrada no mapa).
  9. Lutas mais duras de novo (como a A2).
  10. Sem bênção.

## 8. Eventos ❓ (15 na F4)

Cada evento é uma cena curta (texto nas duas línguas, no tom da Salle Privée) com 2 ou 3 escolhas, sempre com uma saída sem custo. Os sorteios do evento usam o fluxo `events` da run, por parada. Proposta:

| Evento | Escolhas |
|---|---|
| O crupiê cansado | +40 Fichas, e a próxima luta de 21 começa com −200 fichas de mesa · sair |
| A mesa de dados | aposta 20 Fichas: 50% dobra, 50% perde · sair |
| O agiota | +80 Fichas e −10 de Vida máxima · recusar |
| O médico do porão | 30 Fichas: cura 20 · sair |
| O baralho esquecido | 1 carta comum sorteada · 1 carta rara sorteada e −8 Vida · sair |
| O colecionador | troca 1 carta da mão por 1 relíquia comum sorteada · sair |
| O espelho | copia 1 carta da mão (regra da 4ª carta) e −6 Vida · sair |
| O cofre | abre: +60 Fichas e −10 Vida · sair |
| O ladrão de cartas | perde 1 carta sorteada da mão · paga 30 Fichas para ele ir embora |
| A aposta do cego | vencer a próxima luta dá 1 relíquia; perder tira o dobro de Vida · recusar |
| O altar | −15 Vida: 1 relíquia rara sorteada · sair |
| A fonte | cura 10 · melhora 1 carta e −5 Vida · sair |
| O vendedor ambulante | 1 carta sorteada pela metade do preço · sair |
| O mapa rasgado | vê o nome de todos os ❓ do ato · +25 Fichas |
| A cartomante errante | troca o boss do próximo ato por outro sorteado (no ato 3, não aparece) · sair |

Escolhas que custam algo que o jogador não tem (Fichas, carta) aparecem desligadas.

## 9. Como se constrói

### 9.1 Abordagens consideradas
1. **A run como motor próprio e puro; cada luta, uma partida normal (escolhida).** Um módulo `app/engine/run/` com o estado da jornada; cada luta é um `Match` com `run_id`, jogado pelo ciclo de vida de partidas que já existe; o resultado volta para a run como ação. Reaproveita mesas, bots, reconexão e o log; a run inteira se verifica pela seed.
2. **Uma partida gigante com as lutas dentro.** Log único, mas obriga a refazer o ciclo de vida das partidas (timers, bots, reconexão) dentro de outra coisa.
3. **A run só no serviço, sem motor.** Mais rápida, mas o mapa e as recompensas não seriam verificáveis pela seed e o acaso sairia do `Rng` do motor (quebra as regras 4 e 5 do CLAUDE.md).

### 9.2 O motor da run (`app/engine/run/`)
- Puro como os outros (só stdlib e o próprio motor; import-linter). Interface no molde de `GameRules`: `setup(config, seed)`, `parse_action`, `legal_actions`, `apply` → `Transition`, `view`, `outcome`.
- **Estado:** Ascensão e complicadores, ato e andar, mapa do ato, posição, Vida (atual e máxima), Fichas, mão (ids + marca de melhorada), relíquias, a decisão pendente (bênção, escolha de cartas, descarte, loja, descanso, evento, relíquia do boss), estatísticas, os `RngState` dos fluxos.
- **Fluxos do `Rng`** (sub-streams da seed da run): `map`, `rewards`, `shop`, `events`, `fights` (de onde sai a seed de cada luta, ver abaixo), `infinite`.
- **Ações do jogador:** `choose_blessing`, `move` (para uma parada ligada), `pick_card` / `skip_cards`, `discard_card`, `buy`, `sell_card`, `leave_shop`, `rest` (curar | melhorar índice), `event_choice`, `pick_relic`, `abandon`. **Ação do sistema:** `fight_over`, com o resumo da luta (jogo, venceu/empatou/perdeu, fichas finais no 21, cartas que sobraram, cartas jogadas).
- **A luta é uma função pura do estado:** `fight_spec(state, node)` → jogo, configuração do motor daquele jogo (incluindo `run_mods` das relíquias, Ascensão e boss), bots e meta. O serviço só a executa.
- **Seed de cada luta:** derivada da seed da run (`SHA-256(seed_run ‖ "fight" ‖ ato ‖ andar ‖ tentativa)`, 16 bytes), com o seu próprio commit publicado ao começar. A seed da luta é revelada no fim da luta (como hoje); a da run, só no fim da run. A derivação é de mão única: revelar uma luta não revela a run.
- **Visão:** tudo o que é público (mapa, boss, mão, relíquias, Vida, Fichas, decisão pendente com as opções). Nunca: o conteúdo dos ❓ não visitados (sem Lupa/Mapa rasgado), o estoque de lojas não visitadas, as próximas recompensas.

### 9.3 Nos motores dos jogos
- **Mão vinda da run, sem distribuição:** o 21 já aceita `initial_hands`; o poker ganha mão inicial e uma regra "sem distribuição"; o xadrez ganha uma `HandRule` da run (sem o Gelo inicial, sem distribuição). As cartas que sobram saem no `Outcome`, como no 21.
- **1 cadeira no 21:** o motor já aceita (1..6); a luta acaba nas 10 rodadas ou com as fichas no zero.
- **`run_mods`:** parâmetros novos na configuração de cada jogo para as relíquias, os bosses, as elites e a Ascensão (meta, fichas iniciais, velocidade das blinds, carta escondida visível na 1ª rodada, 1º estouro vira empate, posição inicial do xadrez, duração do Gelo, eventos de assinatura no agendador). Fora da run, todos ficam no padrão, e as salas jogam exatamente como hoje.
- **Carta melhorada:** o `ChaosCardDef` ganha a versão melhorada (validada no boot: toda carta tem uma). A mão leva a marca, e a carta jogada melhorada usa os parâmetros dela.

### 9.4 Persistência
- **`runs`:** id, user_id, status (`active` | `won` | `lost` | `abandoned`), ascensão (com o nível do Infinito), seed (secreta até o fim), seed_commit, rules_version, criada/terminada, resultado (JSONB: atos vencidos, bosses, Vida final, a rota). **Índice único parcial: uma run `active` por conta.**
- **`run_actions`:** o log da run (run_id, seq, actor, action), como `match_actions`.
- **`matches.run_id`** vira chave estrangeira para `runs`.
- **`run_progress`:** por conta, a maior Ascensão liberada, o maior Infinito, os títulos, e os bosses vencidos por ato e Ascensão (o que a F5 vai ler para os cosméticos).
- Migração Alembic nova; `alembic check` limpo.

### 9.5 Serviço e protocolo
- **`app/services/runs.py`:** começar (com a Ascensão escolhida), aplicar ações (motor → log → estado), abrir a luta de uma parada (cria o `Match` com `run_id` e a seed derivada), receber o fim da luta (`fight_over`), terminar a run (revela a seed, grava `run_progress`), abandonar, recuperar depois de um restart (lendo `runs` + `run_actions` e a luta em curso pelo seu log).
- **O ciclo de vida das partidas sem sala:** hoje o `MatchService` e o `RoomRuntime` andam juntos. A luta da run precisa do mesmo ciclo (aplicar, log, bots, broadcast, fim) dentro de um "anfitrião" da run, sem lobby, sem revanche, sem timers, sem bot assumindo. O plano decide o corte (por exemplo, um protocolo de anfitrião que a sala e a run implementam), com as salas sem nenhuma mudança de comportamento.
- **REST:** `GET /api/runs/current` (resumo para o hub: existe? ato, andar, Vida), `POST /api/runs` (nova run; recusa se já há uma ativa), `POST /api/runs/current/abandon`. `GET /api/runs/progress` (Ascensões liberadas, títulos).
- **WebSocket:** `join_run` (recebe a visão da run e, se houver luta em curso, a da partida, como numa sala), `run_action {expected_version, action}`, e as jogadas da luta pelo `intent` de sempre (com o `match_id` da luta). Erros com o envelope e códigos novos em `messages.py` (por exemplo `RUN_NOT_FOUND`, `RUN_ALREADY_ACTIVE`, `ILLEGAL_RUN_ACTION`, `NOT_ENOUGH_CHIPS`).
- **Várias abas:** todas veem a mesma run e a mesma luta, como numa sala.
- **Abandonar** no meio de uma luta aborta a partida (`aborted`) e encerra a run como `abandoned`, que conta como derrota.
- **Convidados:** podem jogar a run; o progresso some com a conta de convidado (o hub avisa, como já avisa sobre a conta).
- **Verificação:** `python -m app.scripts.verify` ganha a run: re-simula o log da run e cada luta com a seed derivada e confere os commits.

### 9.6 Frontend (celular primeiro, desktop funciona)
- **Rota `/run`** e o cartão do hub: "Continuar a run" (ato, andar, Vida) ou "Nova run" (escolha da Ascensão).
- **Telas:** início (Ascensão, bênção), **mapa** (com o boss do ato e a rota), luta (a mesa do jogo; no celular a mesa do motor do 21, no desktop a mesa DOM; poker e xadrez nas mesas do motor), escolha de cartas, loja, descanso, evento, relíquia do boss, fim da run (rota, cartas, relíquias, seed revelada, título).
- **HUD da run** sempre à vista fora das lutas e resumido dentro delas: Vida, Fichas, mão (3 vagas, com o jogo de cada carta), relíquias.
- **As mesas em modo run:** sem barra de sala, sem revanche, sem Pausar; o fim da partida leva à recompensa (ou à perda de Vida). A escada de vitórias (DESIGN.md) vale nas lutas como nas salas.
- **Procedimento de UI do dono:** grill das telas, mockups com cara de motor antes de qualquer código, screenshots, autorrevisão, artifact. O mapa e as telas da run são desenho novo: esta spec não fixa o visual.
- i18n completo (pt-BR e en): nomes e textos das relíquias, eventos, bosses e Ascensões.

### 9.7 Testes
- **Motor da run:** propriedades sobre muitas seeds (todo mapa cumpre as garantias da §3.1; toda run termina; Vida e Fichas nunca negativas; nenhuma decisão pendente sem saída; a visão nunca mostra ❓ não visitado nem estoque futuro); determinismo (mesma seed + mesmas ações = mesmo estado).
- **Cada relíquia, cada boss, cada Ascensão, cada complicador e cada evento** com pelo menos um teste do seu efeito (a regra "testar toda opção" do projeto; a run ganha o seu equivalente de `test_every_room_setting.py`: cada boss jogado até o fim por bots, cada relíquia de jogo numa luta).
- **Serviço:** uma run ativa por conta; luta congelada ao sair e retomada depois de reiniciar o servidor; o fim da luta volta para a run uma vez só; a seed só sai no fim; verificação da run.
- **E2E (Playwright, celular):** começar uma run, jogar uma luta de cada jogo, pegar uma carta, comprar na loja, descansar, um evento, sair e voltar no meio de uma luta, perder Vida, a tela de fim.

## 10. Para a F5
A F4 grava, sem usar: bosses vencidos por ato e Ascensão (`run_progress`), os fatos das lutas (como já existem) e o ponto da bênção onde os bônus de missão vão entrar.

## 11. Critérios de aceite da F4
1. Uma run de A0 jogada do começo ao fim no celular (e no desktop) com os três jogos, os 6 tipos de parada e os 3 bosses.
2. Sair no meio de uma luta (fechar o app, reiniciar o servidor) e voltar outro dia na mesma jogada.
3. Mão da run e relíquias agindo nas lutas como na §2, §4 e §5; nada distribui cartas na luta.
4. Ascensão A1–A10 e Infinito liberando em ordem, com as complicações da §7.
5. A run e cada luta verificáveis pela seed depois do fim.
6. Todos os checks do CLAUDE.md verdes, mais os testes da §9.7.

## 12. Deixado para o construtor (o plano)
- O algoritmo do mapa (respeitando a §3.1) e o desenho do mapa de reserva.
- O corte do `MatchService` para servir à sala e à run.
- A forma exata de `run_mods` em cada motor e dos eventos de assinatura no agendador.
- Os textos dos eventos e das relíquias (o tom; os efeitos são os da §5 e §8).
- O ajuste fino dos números depois de jogar (perdas, preços, metas): os da spec são de partida.
- **Uma run ativa atravessa deploys.** Uma run dura dias, e uma mudança de regras no meio não pode quebrar a retomada: o plano decide como (por exemplo, guardar um retrato do estado a cada ação além do log, e a verificação re-simular com a `rules_version` em que cada parte foi jogada).

### Chamadas minhas (não discutidas no grill; o dono pode trocar)
- A0 como primeira run; vencer o boss cura metade da Vida que falta.
- Empate no xadrez não é vitória (meia perda).
- Bots da run sem mão de caos (fora os bosses que dizem o contrário).
- Lutas da run sem timers, sem relógio e sem bot assumindo; o Pausar some.
- Convidados podem jogar a run.
- Estoque da loja e conteúdo do ❓ sorteados ao entrar, por parada.
- Seed de cada luta derivada da seed da run.
- Os nomes e efeitos das 24 relíquias, 9 bosses, 15 eventos, A1–A10 e 10 complicadores.
