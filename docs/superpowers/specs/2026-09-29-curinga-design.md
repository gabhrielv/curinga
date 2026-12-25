# Curinga — Spec de Design (guarda-chuva + F0/F1 detalhadas)

- **Data:** 2026-09-29
- **Status:** aguardando revisão do Gabhriel
- **Escopo deste documento:** todas as decisões de produto e arquitetura do projeto inteiro (fases F0–F7) e o detalhamento completo das fases **F0 (fundação)** e **F1 (núcleo de eventos + 21 multiplayer + replay)**, que formam o primeiro plano de implementação. As fases F2–F7 recebem, cada uma, uma spec curta de detalhes (números, listas de conteúdo) antes do respectivo plano.
- **Idioma:** esta spec está em PT-BR para revisão. Código, identificadores, README e mensagens de commit ficam em inglês.

---

## 1. Visão

Um web app com **21 (blackjack), Poker (Texas Hold'em) e Xadrez**, cada um com uma camada de **"cartas de caos"**: eventos com gatilho, raridade e duração que alteram as regras no meio da partida, **anunciados com 1 turno de antecedência** para que o caos seja estratégia e não só sorte. *Revisado em 20/10 (F2):* no poker não há anúncio: cada jogador tem as suas cartas e elas valem na hora, só para quem jogou (menos a Mão invertida); ver a spec F2 §3.5 e §4.

Dois modos:
- **Multiplayer:** salas privadas por link entre amigos; eventos opcionais (desligados, escolhidos a dedo, aleatórios ou draft). *Revisado em 20/10 (F2):* no poker e no xadrez, os eventos só ficam ligados ou desligados.
- **Single player:** uma **run estilo Slay the Spire**, com mapa ramificado, lutas normais (jogos clássicos), elites, eventos, loja, descanso, um boss com evento de caos no fim de cada ato e **níveis de Ascensão** infinitos.

### 1.1 Objetivo e público
- **Objetivo principal:** peça de **portfólio para entrevistas**. A prioridade é qualidade de código, decisões explicáveis (servidor autoritativo, RNG com seed e commit-reveal, event sourcing) e um produto polido e publicado.
- **Público:** o Gabhriel e os amigos dele, e recrutadores que abrem o link (por isso existe login como convidado).
- **Escala:** baixa. Um único processo de servidor com salas em memória.

### 1.2 Critérios de sucesso
1. Cada fase termina **jogável** (e publicada, quando houver VPS).
2. A mesma seed + o mesmo log de ações reproduzem **exatamente** a mesma partida (testado por propriedade).
3. Nenhum cliente recebe informação que o jogador daquela cadeira não poderia ver (testado adversarialmente).
4. Um reinício do servidor não perde partidas nem runs em andamento.
5. Funciona bem no celular em pé e no desktop.

### 1.3 Fora de escopo (decidido)
- Matchmaking, filas, ranked, Elo, placares entre jogadores e lobby público. **Só salas por link.**
- Chat, emotes e frases prontas.
- XP e nível de conta.
- Música de fundo (só efeitos sonoros).
- Modo offline (tudo roda no servidor).
- Redis, escala horizontal, múltiplas instâncias.
- Seed digitável pelo jogador.

---

## 2. Stack

| Camada | Escolha |
|---|---|
| Backend | Python 3.12, **FastAPI**, Pydantic v2, **SQLAlchemy 2** (async, asyncpg), **Alembic**, gerenciado com **uv** |
| Banco | **PostgreSQL 16** |
| Frontend | **Vite + React + TypeScript**, **Tailwind**, **Motion**, **Zustand** (estado ao vivo), **TanStack Query** (REST), **react-i18next**, tipos TS gerados do OpenAPI |
| Efeitos | camada de partículas/confete isolada (biblioteca pequena, sem motor gráfico) |
| Áudio | ~20 efeitos CC0 (Kenney.nl), sem música |
| Testes | pytest, **hypothesis**, python-chess (só como oráculo de teste), mypy `--strict` no engine, ruff, import-linter; Vitest + Testing Library; **Playwright** |
| Infra | **Docker Compose** (api, db, web = Caddy com o build do front), **Caddy** (HTTPS automático + headers), GitHub Actions (CI + deploy), VPS |

---

## 3. Arquitetura

### 3.1 Estrutura do repositório

```
curinga/
├─ backend/
│  ├─ app/
│  │  ├─ engine/          PURO: sem I/O, sem FastAPI, sem banco, sem relógio de parede
│  │  │  ├─ core/         RNG (SHA-256 em modo contador), commit-reveal, tipos base, RuleContext, Fact
│  │  │  ├─ events/       registro de cartas de caos, draft, mão de cartas
│  │  │  ├─ blackjack/    regras + modificadores do 21
│  │  │  ├─ poker/        (F2)
│  │  │  ├─ chess/        (F3)
│  │  │  └─ bots/         bots do 21 (F1), poker (F2), xadrez/minimax (F3)
│  │  ├─ services/        REGRAS DE NEGÓCIO: auth, rooms, matches, verification, runs, progression
│  │  ├─ api/             rotas REST finas (validam formato → chamam services)
│  │  ├─ ws/              handlers WebSocket finos (validam formato → chamam services)
│  │  ├─ db/              models SQLAlchemy, repositórios, migrações Alembic
│  │  └─ core/            config, envelope de erro, segurança, logging
│  └─ tests/              unit/, property/, integration/, adversarial/
├─ frontend/
│  ├─ src/                app/, pages/, games/{blackjack,poker,chess}/, components/,
│  │                      design/, i18n/, net/, stores/, audio/
│  └─ e2e/                Playwright
├─ docs/superpowers/{specs,plans}/
├─ .claude/agents/        definições dos 6 papéis do time
├─ DESIGN.md  CLAUDE.md  README.md  docker-compose.yml  Caddyfile  .github/workflows/
```

### 3.2 Regra de dependência (verificada no CI com import-linter)

```
api, ws  →  services  →  engine
                      →  db
engine   →  (nada fora de engine; só stdlib)
```
- Regras de negócio moram em `app/services`. Rotas e handlers WS só fazem parsing, autenticação e tradução de erro.
- O `engine` não conhece banco, rede nem tempo real. Timeouts entram nele como **ações de sistema** gravadas no log.

### 3.3 Modelo de processo
- **Um único processo** uvicorn mantém um `RoomRegistry` em memória.
- Cada sala tem um `asyncio.Lock`: as ações são processadas **uma por vez, em ordem**.
- Os timers (decisão, relógio do xadrez, reconexão) são tarefas asyncio do servidor. O relógio exibido no cliente é só visual.

### 3.4 Fluxo de uma jogada

1. O cliente envia a intenção pelo WS: `{"type":"intent","match_id":"…","expected_version":12,"action":{"kind":"hit"}}`.
2. `ws/` valida o formato (Pydantic) e chama `MatchService.submit(user, match_id, expected_version, action)`.
3. O serviço, sob o lock da sala:
   1. confere cadeira, vez e versão;
   2. confere se a ação está em `legal_actions`;
   3. chama `apply`;
   4. grava a ação em `match_actions` (**event sourcing**);
   5. troca o estado em memória;
   6. agenda os timers.
4. Cada conexão recebe **a sua própria** `view(state, seat)`. Não há espectadores (F3): quem está na sala sem cadeira na partida recebe só o estado do lobby.
5. Qualquer erro vira o envelope da §9.1.

---

## 4. Motor (engine)

### 4.1 Contrato de um jogo

```python
@dataclass(frozen=True)
class Transition(Generic[S]):
    state: S
    facts: tuple[Fact, ...]          # o que aconteceu, para gatilhos, missões e conquistas

class GameRules(Protocol[S, A]):
    game_id: ClassVar[str]           # "blackjack" | "poker" | "chess"
    def setup(self, config: MatchConfig, seed: bytes) -> S: ...
    def legal_actions(self, state: S, seat: SeatId) -> Sequence[A]: ...
    def apply(self, state: S, action: A) -> Transition[S]: ...
    def view(self, state: S, seat: SeatId | None) -> PlayerView: ...
    def outcome(self, state: S) -> Outcome | None: ...
```

- **Estado imutável** (dataclasses congeladas / tuplas). `apply` é **pura**: o estado carrega o estado do RNG, os modificadores ativos, a fila do agendador e as mãos de cartas. Nenhuma aleatoriedade vem de fora.
- **Ações de sistema** também são ações: `timeout`, `bot_action` (registra a decisão do bot) e `disconnect_autoplay`. Todas vão para o log, e é isso que garante a re-simulação determinística (recuperação no boot e CLI `verify`).
- **Fatos** (`Fact`) têm nome + dados. Exemplos: `card_dealt`, `player_busted{seat}`, `round_settled{seat, delta}`, `piece_captured{…}`, `hand_won{seat, inverted, rank, pair_rank}`, `event_announced{id}`, `event_activated{id}`, `match_won{seat, game, active_events_seen}`.

### 4.2 RuleContext e pontos de regra
- As regras não leem constantes diretamente; elas perguntam ao contexto: `ctx.transform("blackjack.target", 21)`.
- `RuleContext` é derivado do estado (modificadores ativos, em ordem de ativação) e aplica cada modificador inscrito naquele ponto.
- Cada jogo publica a **lista fechada** dos seus pontos de regra. Os do 21 estão na §7.1.4.

### 4.3 RNG determinístico
- **Gerador determinístico baseado em SHA-256 em modo contador** (só stdlib) + **Fisher-Yates** próprio. Nada de `random` da stdlib no engine. *Revisado em 30/09 após auditoria de segurança:* o PCG32 original é previsível a partir das próprias saídas (as cartas que os jogadores veem), o que minaria o "provably fair"; o gerador por hash mantém a reprodutibilidade pela seed e é imprevisível sem ela.
- **Seed** de 128 bits gerada com `secrets.token_bytes(16)` no servidor.
- **Seed de exatamente 16 bytes.** **Sub-fluxos por finalidade**, com separação de domínio: `key = SHA-256("curinga-stream|" ‖ seed ‖ 0xFF ‖ purpose)` (o byte `0xFF` nunca aparece em UTF-8, então nenhum `match_id` consegue fazer o commit `SHA-256(seed ‖ match_id)` coincidir com uma chave de sub-fluxo, qualquer que seja a seed; com `"|"` existia um contraexemplo com seed forjada) e `bloco_i = SHA-256(key ‖ i)` para `deck`, `events`, `secret`, `bots`, `draft`, `map`. Um sorteio a mais num fluxo não altera os outros. Valores ocultos de eventos (ex.: posição da carta amaldiçoada) vêm do fluxo `secret`, nunca do fluxo público `events`.
- **Commit-reveal:** no início da partida o servidor publica `commit = SHA-256(seed ‖ match_id)`. A seed só é revelada **depois do fim**. A tela de fim mostra "✓ Partida verificada" quando o hash confere (calculado no navegador via WebCrypto), e existe uma CLI `python -m app.scripts.verify <match_id>` que re-simula a partida a partir do banco (o motor não faz I/O). *Revisado em 08/10 (F3):* não há replay por link.

### 4.4 Bots
- Os bots recebem **somente `view(state, seat)`**, exatamente o que um humano veria naquela cadeira. Bot não trapaceia, e há teste provando isso.
- **Os bots avaliam jogadas pelo mesmo `RuleContext`**, incluindo eventos ativos **e anunciados** (*Revisado em 20/10 (F2):* no poker não há anunciados: a Mão invertida conta quando está ativa). Com *Mão invertida* anunciada, a força de mão calculada já sai invertida; com *Lava*, a avaliação do minimax pune casas de lava. Por cima disso, cada personalidade tem táticas específicas por evento.
- A decisão do bot usa o fluxo `bots` do RNG e é gravada no log como `bot_action`.
- **Poker (F2):** a visão traz estatísticas públicas por jogador (% de mãos jogadas, % de aumentos antes do flop, % de showdowns), contadas só a partir de ações públicas. Todos as veem e os bots se adaptam a elas (spec F2 §6.1).

---

## 5. Sistema de eventos (o núcleo)

### 5.1 Carta de caos = metadados + modificador
> *Revisado em 24/12/2026 (versão de regras 11):* o **agendador saiu do código**, com os gatilhos, o relógio de caos, a fila e o limite de 2 ativos. No 21 e no poker a carta vem sempre da mão e age na hora. No xadrez, as cartas do tabuleiro também são sorteadas pela mesa, com regras próprias (spec das cartas da leva 1, §12). O registro diz isso no campo `drawn` (a mesa também sorteia esta carta), no lugar de `trigger`. O que segue sobre gatilhos e a §5.3 ficam como história.

> *Revisado em 20/10 (F2):* as cartas do poker usam o gatilho `never`: no poker não há relógio de caos, nem limite de 2 ativos, nem fila (§5.3); cada carta vale na hora, só na mão em que é jogada (spec F2 §3.5).


Metadados (registro de dados, validado no boot):
```yaml
id: blackjack.moving_target
game: blackjack
rarity: common            # common | rare | legendary  (pesos 60 / 30 / 10)
trigger: { kind: random }   # random | every_n_turns | on_fact | never (só via mão/draft)
duration: 1               # em turnos de evento; 0 = instantâneo
incompatible_with: []
when_played: symmetric    # symmetric | owner_benefits  (ver §5.5)
i18n_key: events.blackjack.moving_target
params: { targets: [19, 25] }
```
O **comportamento** é uma classe Python `Modifier` inscrita em pontos de regra.

**Gatilho `random` (F2):** desde a F2, todas as cartas dos dois jogos usam o gatilho `random`. O agendador mantém um **relógio de caos**: a cada fronteira, a chance de anunciar é `min(1, 0,10 × k)`, onde *k* conta as fronteiras desde o último anúncio sorteado (ou desde o início). Um acerto sorteia 1 carta do pool pelo fluxo `events`, ponderada por raridade. Não há sorteio na fronteira que abre o último turno de uma partida com limite. Cartas jogadas da mão não zeram o relógio. Números e frequências: spec F2 §5. *Revisado em 08/10 (F3):* o relógio tem parâmetros por jogo; no xadrez não há sorteio nas 5 primeiras fronteiras, e a chance sobe 5% por fronteira (spec F3 §4.1). `every_n_turns` e `on_fact` continuam no agendador para usos futuros. *Revisado em 03/12/2026:* o 21 também sai do relógio; as cartas do 21 são individuais, jogadas na vez de quem joga, e chegam à mão durante a partida, como no poker (spec da onda 1 §11.2). O relógio fica só no xadrez.

### 5.2 Turno de evento
| Jogo | 1 turno de evento = |
|---|---|
| 21 | uma rodada (apostas → distribuição → jogadas → dealer → acerto) |
| Poker | uma mão |
| Xadrez | um lance completo (brancas + pretas) |

### 5.3 Ciclo de vida (agendador)
> *Revisado em 24/12/2026:* não existe mais (ver §5.1).

A cada fronteira de turno de evento `B_k`, dentro de `apply`:
1. **Expira** os eventos ativos cuja duração acabou.
2. **Ativa** o evento anunciado em `B_{k-1}`, se houver vaga. O máximo é **2 ativos**; sem vaga, ele fica na fila, visível como "próximo".
3. **Avalia os gatilhos** do pool da partida (`random` pelo relógio de caos da §5.1; `every_n_turns` pelo número do turno; `on_fact` pelos fatos do turno que terminou).
4. Se um ou mais dispararem, **sorteia 1** (fluxo `events`, ponderado por raridade, excluindo incompatíveis com os ativos, anunciados e na fila) e o **anuncia**. É no máximo 1 anúncio por fronteira, e o anúncio é visível para todos.

Assim, todo evento é conhecido **um turno inteiro antes** de valer.

### 5.4 Configuração de eventos na sala
- **Desligados:** partida clássica.
- **Escolhidos a dedo:** o dono marca quais cartas formam o pool.
- **Aleatório:** o pool é o catálogo inteiro daquele jogo.
- **Draft:** igual ao aleatório, mais o meta-evento Draft (§5.5).

Todo o catálogo está sempre disponível para todos (não há desbloqueio de eventos).

*Revisado em 20/10 (F2):* o poker usa só **desligados** ou **ligados** (sem escolhidos a dedo e sem Draft), como o xadrez (spec F2 §3.1).

### 5.5 Draft e mão de cartas (regra definida pelo Gabhriel)
> *Revisado em 20/10 (F2):* **o poker sai desta seção.** Lá, cada jogador recebe cartas durante a partida (na 3ª mão e a cada 4, no máximo 2, sem descarte), as mãos não passam de uma partida para a outra, e a carta é jogada na própria vez e vale na hora, só para quem jogou (menos a Mão invertida). Também pode ser jogada na última mão. Ver a spec F2 §3.5 e §4. O xadrez tem a sua própria mão (spec F3 §4.1).

- **Meta-evento Draft:** em um turno aleatório do **terço do meio** da partida (sorteado no `setup` pelo fluxo `draft`), **uma carta aleatória** do catálogo do jogo é colocada **em jogo**. Todos veem qual é. Para jogos sem duração fixa (poker sem limite de mãos, xadrez), a janela de turnos do Draft é definida na spec da fase do jogo.
- **Só o vencedor da partida** recebe a carta (em caso de empate, cada vencedor empatado recebe uma cópia). Na run, se o bot vencer, a carta some.
- **Decisões do Gabhriel (30/09):** (1) não se pode jogar carta na **última rodada/turno** da partida, porque ela nunca chegaria a valer (*revisado em 03/12/2026:* no 21 as cartas agem na hora, então valem também na última rodada; spec da onda 1 §11.2); (2) com eventos **desligados**, as cartas continuam na mão, mas **não podem ser jogadas**; (3) as mãos de cartas de caos dos outros jogadores **nunca** são reveladas: nem no fim da partida, nem no resultado salvo. Só a quantidade de cartas e as cartas jogadas são públicas.
- **Mão máxima: 3 cartas.** Ao receber uma 4ª, **ela entra obrigatoriamente** e o jogador escolhe qual das 3 antigas descartar. A escolha é uma ação `discard_card`, gravada no log.
- **Onde a mão vive:**
  - **Run:** a mão pertence à run e vale contra os próximos oponentes.
  - **Sala:** a mão pertence ao jogador **dentro da série daquela sala** (revanche após revanche) e **zera quando a sala fecha**.
- **Jogar uma carta:** ação `play_card{card_id}`. No 21, entre rodadas; no poker, **a qualquer momento da mão**, valendo na mão seguinte (F2); no xadrez, na própria vez, antes de mover.
  - A carta é **anunciada na hora** e ativa na próxima fronteira de turno de evento, pelo mesmo ciclo da §5.3: respeita o limite de 2 ativos (sem vaga, vai para a fila) e as incompatibilidades (se for incompatível com algo ativo, anunciado ou na fila, a ação é recusada com `CARD_NOT_PLAYABLE`). Cartas jogadas não contam no limite de "1 anúncio sorteado por fronteira", que vale só para o agendador.
  - Carta de outro jogo só pode ser jogada em partidas daquele jogo.
- **`when_played`:**
  - `symmetric`: afeta a mesa toda, como o evento sorteado.
  - `owner_benefits`: quem jogou é o beneficiário (*Carta espiã* jogada por você → você é o espião; *Seguro de estouro* → só você ganha o uso).
- **Bots também têm mão** (na série da sala, se vencerem um draft) e decidem quando jogar por heurísticas por carta.

---

## 6. Multiplayer (salas)

- **Criar sala:** `POST /api/rooms` com jogo + configuração. Retorna o link `/r/{token}` (**token de 128 bits** em base64url). O banco guarda só `SHA-256(token)`.
- **Configuração do dono:**
  - jogo;
  - modo de eventos (§5.4);
  - parâmetros do jogo: 21 → rodadas 10/15/20; poker → fichas, velocidade das blinds, limite de mãos; xadrez → relógio 5+3 / 10+5 / 15+10 / sem relógio;
  - completar cadeiras vazias com bots.
- **Cadeiras:** 2–6 no 21 e no poker; 2 no xadrez. Quem chega com a partida em andamento ou com a mesa cheia **espera no lobby** ("partida em andamento: você entra na próxima") e senta na próxima partida da série. *Revisado em 08/10 (F3):* não há espectador.
- **Série:** ao fim de uma partida, o dono clica em "Revanche", que cria uma nova partida com a mesma config e uma nova seed. As mãos de draft continuam. *Revisado em 20/10 (F2):* no poker (e no xadrez, desde a F3), nenhuma carta passa para a revanche; cada partida começa com as mãos vazias.
- **Fechamento:** a sala fecha quando o dono a encerra ou quando fica 10 min sem nenhum humano conectado.
- **Desconexão:** a cadeira fica reservada por **90 s** e a reconexão é automática ao reabrir o link.
  - Enquanto isso o jogo segue: no poker, passa ou desiste; no 21, para; no xadrez, o relógio corre.
  - Depois dos 90 s, **no poker e no 21 um bot assume** e o humano pode voltar quando quiser. **No xadrez 1v1 é derrota por abandono.**
- **Timers:** 30 s por decisão no poker e no 21 (fase de aposta do 21: 20 s, e o timeout aposta o mínimo). Relógio no xadrez.
- **Pausa:** quem está sentado pausa a partida, e qualquer pessoa sentada continua. Enquanto está pausada, os relógios congelam com o que faltava, os bots param e ninguém joga nem usa carta do caos (erro `GAME_PAUSED`). Quem guarda a pausa é o servidor, e ela não entra no log da partida, então o replay não muda.
  - **Contra bots** (um só humano na partida): pausa quando quiser, pelo tempo que quiser.
  - **Com amigos:** cada pessoa pausa até **3 vezes** por partida (`PAUSE_LIMIT`), e a mesa continua sozinha depois de **2 min**. Todo mundo vê quem pausou e quanto falta.
  - Uma partida nova começa sem pausa e com todas as pausas de volta.

---

## 7. Jogos

### 7.1 21 (F1, detalhado)

#### 7.1.1 Regras-base
- Sapato de **6 baralhos**, reembaralhado quando **75%** das cartas já saíram.
- Blackjack natural paga **3:2**.
- **Dealer para em 17**, inclusive soft 17.
- **Dobrar** nas 2 primeiras cartas, antes de pedir. *Revisado em 09/11:* o Seguro de estouro, que tira a última carta, não devolve o dobrar nem o dividir (spec `2026-11-09-blackjack-engine-table-design.md` §3.2).
- **Dividir 1 vez** (sem re-split), com as 2 primeiras cartas iguais (8-8 e K-K sim, K-Q não); Ás dividido recebe só 1 carta.
- **Sem surrender e sem seguro de cassino.**

#### 7.1.2 Formato multiplayer
- 2–6 jogadores (humanos + bots) contra o dealer do servidor. Todos começam com **1000 fichas**.
- **Aposta mínima 10, sem máximo** (limitada pelo stack). *Revisado em 09/11:* o máximo de 500 saiu, e os bots continuam apostando 5% do stack (spec `2026-11-09-blackjack-engine-table-design.md` §3.1).
- A partida dura **N rodadas** (10/15/20). **Vence quem tiver mais fichas** e empate divide a vitória. Quem fica com menos que a aposta mínima está **eliminado**.
- Fluxo da rodada:
  1. fronteira de evento;
  2. apostas (simultâneas, 20 s);
  3. distribuição;
  4. jogadas por ordem de cadeira (30 s cada);
  5. dealer joga;
  6. acerto.

#### 7.1.3 Eventos do 21
> *Revisado em 23/12/2026 (versão de regras 10):* o 21 **não usa mais o relógio de caos**. As dez cartas são jogadas da mão, na própria vez, e valem na hora, também na última rodada. A tabela resume; as regras completas, as melhoradas, os bots e o ritmo nas salas (1 carta na 2ª rodada e mais 1 a cada 3) estão na spec da onda 1 §11.2.

| Carta | Raridade | Para quem | Efeito |
|---|---|---|---|
| **Limite móvel** | rara | a mesa toda, nesta rodada | Quem joga escolhe **19 ou 25** como o limite. O dealer para em **limite − 4** (15 ou 21). Toda mão passa a contar por ele na hora, também as que já pararam. Nenhuma mão paga como blackjack. |
| **Carta amaldiçoada** | comum | a mesa toda, por 3 rodadas | Uma carta secreta do sapato fica marcada. Quem a recebe **paga 1 aposta extra** no acerto daquela mão, mesmo vencendo. Se o dealer a recebe, nada acontece. A identidade da carta só é revelada quando ela é distribuída. |
| **Dealer bêbado** | comum | a mesa toda, nesta rodada | Quem joga escolhe: "pede até 18" (para em 18+) ou "para no 15" (para em 15+). |
| **Seguro de estouro** | rara | quem joga | Jogada quando uma carta estoura a mão: essa última carta volta ao sapato. |
| **Rodada de gala** | comum | uma mão de quem joga | Se ela vencer, paga 2:1. |
| **Bandeira branca** | comum | quem joga | Com as 2 primeiras cartas: desiste da mão e recebe metade da aposta. |
| **Divisão livre** | comum | quem joga | Com as 2 primeiras cartas, mesmo diferentes: divide, e nesta rodada pode dividir de novo, até 4 mãos. |
| **Carta virada** | rara | quem joga | Só quem joga vê a carta escondida do dealer. |
| **Regra dos cinco** | rara | uma mão de quem joga | Se ela chega a 5 cartas sem estourar, vence na hora. |
| **Curinga** | lendária | uma mão de quem joga | A próxima carta dela é um curinga: vale de 1 a 11, o que der o melhor total. |
| **Draft** (meta) | — | — | 1× no terço do meio (§5.5). |

#### 7.1.4 Pontos de regra do 21
`blackjack.target` · `blackjack.dealer_stand_threshold` · `blackjack.dealer_policy` · `blackjack.natural_definition` · `blackjack.on_card_dealt` · `blackjack.settle_adjustments` · `blackjack.player_abilities`

#### 7.1.5 Bots do 21 (cadeiras vazias e desconectados)
- **Estratégia básica parametrizada pelo alvo e pela política do dealer** (limite normal, alvo − 4, bêbado 18 ou 15): as tabelas são geradas por cálculo de valor esperado para cada combinação e ficam em cache.
- Usam o seguro de estouro quando estouram.
- Apostam uma fração fixa do stack.
- Jogam as cartas da mão na própria vez, por heurísticas simples (spec da onda 1 §11.2, coluna Bot). Exemplo: *Limite móvel* 19 quando outra cadeira já parou com 20 ou 21.

#### 7.1.6 Informação oculta no 21
A carta fechada do dealer, a ordem do sapato e a identidade da carta amaldiçoada **nunca** aparecem em `view()` antes do momento em que se tornam públicas. A seed só é revelada no fim.

### 7.2 Poker (F2, resumo; números finos na spec da F2)
Os números finos (blinds, limites de mãos, eventos, bots e interface) estão em `docs/superpowers/specs/2026-10-02-f2-poker-design.md`.

- **Texas Hold'em No-Limit**, 2–6 jogadores. **1000 fichas**, blinds **10/20** subindo a cada 10 mãos (velocidades lenta/normal/turbo).
- A partida acaba quando alguém fica com todas as fichas ou no limite de mãos do dono (vence quem tem mais fichas). **30 s** por decisão (timeout: passa ou desiste).
- Side pots, fichas ímpares e a regra de blinds no heads-up seguem o padrão de torneio.
- Eventos (*Revisado em 20/10 (F2):* esta lista ficou para a história: no poker as quatro cartas são **Coringa** escolhido por quem joga, só para ele; **Mão invertida** para a mesa; **Carta espiã** com o alvo escolhido; e **Três cartas** no lugar de *Blinds dobram*; todas valem só na mão em que são jogadas, sem sorteio nem anúncio; ver a spec F2 §4):
  - **Coringa temporário:** uma carta comunitária, sorteada ao ser revelada, vira curinga na mão. Existe **quina** (5 iguais), acima do straight flush.
  - **Mão invertida:** avaliação normal (melhor combinação de 5); no showdown **vence a mais fraca**. Se todos desistem, quem sobrou ganha normalmente. **Incompatível com Coringa.**
  - **Carta espiã:** no início da mão, um jogador sorteado vê 1 carta fechada de um adversário sorteado. **Todos sabem quem espiou quem**, só o espião vê a carta. Jogada da mão: você é o espião.
  - **Blinds dobram:** por **3 mãos**.
- Bots com personalidade: **A Rocha** (tight-passiva), **O Maníaco** (loose-agressivo), **O Pescador** (calling station), usando `RuleContext` para reagir aos eventos.

### 7.3 Xadrez (F3, resumo; números finos na spec da F3)
Os números finos estão em `docs/superpowers/specs/2026-10-08-f3-chess-design.md`, que muda quatro pontos deste resumo: a Névoa esconde **todas** as peças adversárias; na Metamorfose sorteada os dois jogadores escolhem, cada um na sua vez (jogada da mão, só o dono); toda transformação e a volta dela acontecem no início da vez do adversário do dono (a regra de ouro: o caos nunca cria posição ilegal); e a Mutação dura 6 turnos.

*Revisado em 24/12/2026:* com a versão de regras 11, o xadrez tem dez cartas, pessoais (agem na hora) e de tabuleiro (anunciadas); a Troca de papéis, a Mutação e a Lava mudam, e a Muralha salva de um xeque-mate. As regras estão na spec da onda 1, §12; a §12.8 diz quanto custa uma carta nova.

- **Motor próprio**: gerador de lances com todas as regras (roque, en passant, promoção, xeque, mate, afogamento, repetição tripla, 50 lances). **IA minimax + alpha-beta** com avaliação ciente de terreno e eventos. O **python-chess** entra só como oráculo de **perft** nos testes do modo clássico (100% de igualdade).
- **Lava** (4 turnos):
  - Aparece em 4 casas **vazias** das fileiras 3–6. Atravessar a lava não faz nada.
  - A peça que **termina** o lance na lava começa a queimar e é removida no **início do 2º turno do dono após pousar**, se ainda estiver lá. *Ajuste técnico para revisão:* a remoção acontece no início da vez do dono, e não no fim, para nunca deixar o próprio rei em xeque durante a vez do adversário. Na prática, o dono tem o turno seguinte inteiro para tirá-la.
  - O **rei não pode terminar lance na lava.** A remoção por lava gera o fato `piece_burned` (não conta como captura).
- **Gelo** (4 turnos):
  - Aparece em 4 casas vazias das fileiras 3–6. A peça que termina no gelo **escorrega +1 casa** na mesma direção, se a casa estiver livre; se estiver ocupada ou for a borda, fica no gelo. Sem cadeia.
  - O escorregão **nunca captura**, e a legalidade (xeque) vale para a **casa final**.
  - **O cavalo escorrega 1 casa na direção da perna longa do L** (g1→f3 → f4).
  - O roque não escorrega. O peão escorrega na direção do lance (se escorregar para a última fileira, promove).
- **Troca de papéis:** uma peça aleatória (não-rei) de cada lado vira outro tipo aleatório (não-rei) por **3 turnos**, e nunca um peão na 1ª/8ª fileira. Se um peão temporário promover, a promoção é permanente.
- **Névoa de guerra (1 turno):** cada jogador, na sua vez, vê só as próprias peças e as casas que elas atacam. O **servidor filtra a `view`**. **O xeque continua valendo**: o servidor envia os lances legais, e o pequeno vazamento de informação foi aceito.
- **Mutação (promoção mutante):** com o evento ativo, o peão promovido combina **2 de {torre, bispo, cavalo}**: Chanceler (T+C), Arcebispo (B+C) ou Dama (T+B).
- **Metamorfose** (rara; **ideia do Gabhriel**):
  - O servidor sorteia **3 ofertas** de transformação e o jogador escolhe 1. Tipos de oferta:
    - **troca lateral** permanente (Bispo→Cavalo, Cavalo→Bispo);
    - **upgrade temporário** de 3 turnos (Torre→Chanceler, Peão→Bispo);
    - **enxerto** de 2 turnos (a peça ganha o movimento extra de outra).
  - O rei nunca transforma, nada vira rei, sem Dama/Amazona no pool.
  - Na run, vira carta de caos jogável.
- Relógios da sala: 5+3, 10+5, 15+10, sem relógio.

---

## 8. Single player — run estilo Slay the Spire (F4, visão; números na spec da F4)

> **Revisado em 24/12/2026** pela [spec da F4](2026-11-24-f4-run-design.md), que vale sobre esta seção: a **dívida com a casa** substitui a Vida, os **acordos** substituem as relíquias, as cartas de caos se pedem durante a luta (sem mão da run nem Draft), o 21 é contra um rival, e perder para um boss acaba a run.

- **Mapa:** 3 atos × ~8 andares, grafo ramificado gerado pela seed da run (fluxo `map`). Run de 45–60 min.
- **Nós:**
  - ⚔️ luta (21 / poker / xadrez curto);
  - 💀 elite (sempre dá relíquia);
  - ❓ evento narrativo (escolha com risco);
  - 🛒 loja (relíquias, cura, remover carta, carta aleatória que segue a regra da 4ª carta);
  - 🔥 descanso (curar **ou** melhorar uma carta);
  - 👑 boss (fim de ato; o do ato 3 é o final).
- **Recursos:** **Vida** (perder uma luta tira Vida proporcional à margem; Vida 0 = fim da run), **Fichas** (moeda da run, separada da pilha de mesa de cada luta), **mão de até 3 cartas de caos** e **relíquias** (passivas entre jogos).
- **Cartas de caos** chegam pelo **Draft** (§5.5) nas lutas e pela loja.
- **Lutas:**
  - **21:** você contra o dealer, meta de fichas de mesa em N rodadas.
  - **Poker:** heads-up contra bot com personalidade; elite 3-handed.
  - **Xadrez curto:** biblioteca de cenários com objetivo ("mate em 5", "capture a dama em 8", "sobreviva 10", "promova um peão"), contra a IA.
- **Boss:** um jogo + **evento de assinatura** + 1 evento aleatório (ex.: *A Cartomante*, Carta espiã a favor dela a cada 3 mãos).
- **Ascensão:** **A1–A10** feitas à mão e cumulativas. Exemplos: A1 elites com +1 evento; A3 loja +20%; A5 mão máxima 2; A7 boss com 2 eventos aleatórios; A10 Vida inicial −25%. Depois vem o **Infinito**, com complicadores sorteados e empilhados.
- **Recompensa:** vencer o boss de um ato pela 1ª vez em cada Ascensão libera o **cosmético daquele ato e daquela Ascensão**. Zerar a run libera o título "Vencedor A{n}" e a próxima Ascensão.
- **Técnico:** 1 run ativa por conta, persistida por event sourcing (`run_actions`) e retomável em outro dia. Seed revelada no fim.
- **Bônus de missão:** até 3 bônus acumulados de missões diárias são consumidos no início da próxima run.

---

## 9. API, protocolo e erros

### 9.1 Envelope de erro (formato escolhido pelo Gabhriel)
O **código é a chave** do objeto `error`. Vale no REST e no WS.
```json
{ "error": { "ILLEGAL_ACTION": { "message": "Você não pode dobrar depois de pedir carta." } } }
```
- Exatamente **uma** chave por resposta de erro. O objeto interno tem só `message` (PT-BR ou EN conforme o `locale` da conta), que o front usa como fallback, porque ele **traduz pelo código**.
- Formulários também validam no cliente, então o `VALIDATION_ERROR` pode ter uma mensagem-resumo.
- Handlers globais convertem 404/405/422/500 do FastAPI para o envelope. **Nunca** vai stack trace ao cliente.
- Catálogo inicial: `UNAUTHENTICATED`, `FORBIDDEN`, `VALIDATION_ERROR`, `RATE_LIMITED`, `NOT_FOUND`, `USERNAME_TAKEN`, `INVALID_CREDENTIALS`, `ROOM_NOT_FOUND`, `ROOM_FULL`, `ROOM_CLOSED`, `NOT_HOST`, `MATCH_NOT_FOUND`, `NOT_YOUR_TURN`, `ILLEGAL_ACTION`, `STALE_ACTION`, `CARD_NOT_PLAYABLE`, `INTERNAL_ERROR`. (Os códigos `REPLAY_*` saíram com o replay na F3.)

### 9.2 REST (F0/F1)
| Método | Rota | Função |
|---|---|---|
| GET | `/api/health` | liveness + checagem do banco |
| POST | `/api/auth/register` | usuário + senha |
| POST | `/api/auth/login` · `/api/auth/logout` | sessão |
| POST | `/api/auth/guest` | cria conta convidado + sessão |
| POST | `/api/auth/upgrade` | convidado → conta completa |
| GET/PATCH | `/api/me` | perfil, locale, preferências (CRT, volume, redução de movimento) |
| GET | `/api/events` | catálogo de cartas de caos (metadados) |
| POST | `/api/rooms` | cria sala → `{token, url}` |
| GET | `/api/rooms/{token}` | resumo público da sala |

### 9.3 WebSocket `/ws`
- **Handshake:** o cookie de sessão é obrigatório e o `Origin` precisa estar na allowlist; caso contrário, fecha com código 4401/4403.
- **Cliente → servidor:** `join_room{token}`, `leave_room`, `take_seat{seat}`, `update_config{…}` (só o dono), `start_match`, `intent{match_id, expected_version, action}`, `rematch`, `ping`.
- **Servidor → cliente:** `room_state`, `match_view{version, view}`, `match_over{result, seed, commit}`, `error{…envelope…}`, `pong`.
- Sempre é enviada a **view completa** daquela cadeira (os estados são pequenos, sem diffs).
- Rate limit por conexão: 20 msg/s com rajada de 40.

---

## 10. Persistência

### 10.1 Tabelas (F0/F1)
- `users` (id uuid, username citext único, password_hash nulo para convidado, is_guest, locale, settings jsonb, created_at, last_seen_at)
- `sessions` (id, user_id, **token_hash**, created_at, expires_at, last_used_at, user_agent)
- `rooms` (id, **token_hash**, host_id, game, config jsonb, status, created_at, closed_at)
- `room_hands` (room_id, user_id|bot_id, cards jsonb): projeção da mão de draft da série
- `matches` (id, room_id nulo, run_id nulo, game, config jsonb, **seed_commit**, seed bytea, status, **rules_version** (F2), seats jsonb, started_at, ended_at, result jsonb)
- `match_actions` (match_id, seq, actor, action jsonb, created_at; PK (match_id, seq))

Tabelas de fases futuras: `runs`, `run_actions` (F4); `cosmetics_owned`, `daily_missions`, `mission_bonuses`, `achievements_unlocked`, `player_stats` (F5).

### 10.2 Event sourcing e recuperação
- Toda ação aceita é gravada **antes** de o estado em memória ser trocado. A mesma transação atualiza `matches.status` quando a partida termina.
- **No boot:** o servidor carrega as salas abertas e as partidas `in_progress`, re-aplica `setup(seed)` + as ações e restaura o registry. Os timers voltam com o tempo cheio.
- **Verificação:** a CLI `verify` re-simula seed + log e confere o resultado salvo; o navegador confere a seed revelada contra o commit na tela de fim. (O replay por link saiu na F3.)
- **`rules_version` (F2):** cada partida grava a versão das regras do motor. Uma troca de regra que muda o que a mesma seed e as mesmas ações produzem sobe a versão. A CLI `verify` recusa versões diferentes da atual com **"verificação indisponível: regras antigas"**, e a recuperação no boot encerra (`aborted`) uma partida em andamento de versão antiga, em vez de re-simular outra partida.

---

## 11. Segurança

- **Senhas:** argon2id (argon2-cffi, parâmetros OWASP).
- **Sessão:** token de 256 bits guardado **com hash** no banco, cookie `curinga_session` com `httpOnly`, `Secure`, `SameSite=Lax`, 30 dias deslizantes. Logout invalida no servidor.
- **CSRF:** SameSite + checagem de `Origin` em todo REST que altera estado e no handshake WS.
- **Rate limit:** login 5/min por IP+usuário; cadastro 3/h por IP; criação de sala 10/h por usuário; mensagens WS (§9.3).
- **Convidado:** conta real com `is_guest`, que pode virar conta completa. É apagada após 30 dias inativa.
- **Informação oculta:** sai **só** via `view()`. Seeds nunca saem antes do fim. Os links de sala são guardados com hash.
- **Entradas:** toda entrada é validada com Pydantic, com limites de tamanho e enums fechados para ações.
- **Headers (Caddy):** CSP restritiva, HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`.
- **Dependências:** `pip-audit` + `npm audit` no CI.
- **Testes adversariais** (qa-tester): tentar ler carta alheia, ação fora da vez, versão velha, WS sem cookie ou com Origin estranho.

---

## 12. Frontend

- **Rotas:** `/` (hub: jogar run, criar sala, perfil) · `/entrar` · `/run` · `/r/:token` · `/perfil` · `/config`.
- **Componentes de jogo "burros":** recebem a `view` e emitem intenções. **Nenhuma regra no front.** Os lances legais vêm do servidor.
- **Rede:** um cliente WS com reconexão automática (backoff) e reenvio de `join_room`, com o estado da partida num store Zustand. O REST passa pelo TanStack Query, com tipos gerados do OpenAPI.
- **Direção visual aprovada:** "Salle Privée" (revista em 01/10; detalhes em `2026-10-01-salle-privee-design.md`):
  - sala de laca verde-escura (`#0c1612`) com moldura de filete dourado duplo e leque art déco atrás do dealer; sem redemoinho e sem CRT;
  - mesa de feltro verde-garrafa (`#14583c`) com borda em filete dourado duplo;
  - ouro (`#d4af37` / `#f3dd92`) para ação principal; fichas de marfim, bordô e verde;
  - **bosses, Ascensão e vitória em preto `#000` + dourado `#FFC000`**;
  - **menta `#3cffd0` + ultravioleta `#5200ff` exclusivamente nos eventos de caos**, numa cartela art déco de filete duplo;
  - títulos e números em **Limelight**, texto em **Josefin Sans** (auto-hospedadas);
  - camada de recompensa no estilo do Balatro: desfecho de cada rodada encenado, vitórias em três níveis (número contando e tremendo, fichas voando, confete dourado, tremor de tela) e tela de vitória da partida.
- **Acessibilidade:** `prefers-reduced-motion`, CRT desligável, contraste AA no texto, jogo inteiro navegável por teclado.
- **Áudio:** ~20 efeitos CC0, volume e mudo, nada toca antes do primeiro gesto do usuário.
- **i18n:** PT-BR e EN desde o dia 1, com os códigos de erro traduzidos.
- **Mobile-first:** mesa e tabuleiro têm layout próprio para tela em pé; alvos de toque ≥ 44 px.
- **Cosméticos:** são por jogador (cada um vê a própria skin). Os temas trocam CSS vars e assets de verso, face e feltro.
- *Revisado em 09/11:* no celular, o 21 joga na mesa do motor do kit do poker (spec `2026-11-09-blackjack-engine-table-design.md`); sem WebGL 2, cai na mesa de hoje. No desktop, a mesa de hoje fica até depois da F7.

---

## 13. Progressão (F5)
- **Sem XP e sem nível.**
- **Cosméticos:** liberados só ao vencer o boss de cada ato pela 1ª vez em cada Ascensão (§8).
- **Missões diárias:** 3 por dia (fácil / média / difícil), reset à 00:00 America/Sao_Paulo, 1 troca grátis por dia, todas cumpríveis no solo **ou** no multiplayer. Recompensa: **bônus para a próxima run** (+15 fichas, +5 Vida ou 1 carta de caos aleatória), acumulando até 3.
- **Conquistas:** ~30 medalhas no perfil, a maioria ligada a eventos, algumas secretas, sem recompensa.
- Missões e conquistas são **predicados sobre fatos** (§4.1), avaliados no servidor ao fim de cada partida ou luta.
- **Perfil:** só as estatísticas do próprio jogador (vitórias por jogo e modo clássico/caos, maior Ascensão, medalhas).

---

## 14. Qualidade e testes

- **TDD em todas as tarefas** (teste falhando → código → refatorar), seguindo a skill superpowers:test-driven-development.
- **Engine:**
  - testes unitários por regra;
  - **testes de propriedade (hypothesis):** nenhuma carta duplicada no sapato; conservação de fichas (soma das fichas + banca = constante esperada); `re-simular(seed, ações) == estado ao vivo`; `view(seat)` nunca contém carta fechada alheia; bots só recebem a `view`;
  - valores-ouro do gerador (determinismo, independência dos sub-fluxos, commit ≠ qualquer chave de sub-fluxo);
  - (F3) perft contra o python-chess.
  - mypy `--strict` e cobertura **≥ 90%**.
- **Services/API/WS:** testes de integração com Postgres real (container no CI) e cliente WS de teste.
- **Frontend:** Vitest + Testing Library nos componentes e stores.
- **E2E (Playwright):** dois navegadores jogando uma partida completa de 21 com eventos, em desktop e celular. Reconexão. A seed verificada na tela de fim.
- **Lint:** ruff, eslint, `tsc --noEmit`, import-linter (§3.2).

---

## 15. Processo e time de agentes

### 15.1 Time (Claude Code *agent teams*, experimental)
Ativação: `"env": {"CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS": "1"}` em `.claude/settings.json` do projeto, seguida de **um reinício do Claude Code**. Modo in-process (sem tmux na máquina). O líder é a sessão principal.

| Papel (`.claude/agents/`) | Dono de (escrita) | Responsabilidade |
|---|---|---|
| `engine-coder` | `backend/app/engine/**`, `backend/tests/{unit,property}/engine/**` | motores, eventos, RNG, bots/IA |
| `platform-coder` | `backend/app/{services,api,ws,db,core}/**`, migrações, `backend/tests/integration/**`, `docker-compose.yml`, `Caddyfile`, `.github/**` | auth, salas, partidas, persistência, CI/CD |
| `frontend` | `frontend/src/**`, `frontend/public/**`, `DESIGN.md` | UI, design system, animações, áudio, i18n |
| `qa-tester` | `frontend/e2e/**`, `backend/tests/adversarial/**` | E2E, testes adversariais, tentar quebrar regras |
| `code-reviewer` | — (só leitura) | revisão de cada PR: correção, aderência à spec, simplicidade |
| `security-reviewer` | — (só leitura) | auditoria de cada PR: auth, WS, `view()`, entradas, dependências |

- Cada coder trabalha na **própria git worktree** (skill superpowers:using-git-worktrees).
- Os revisores leem PRs via `gh` e usam as skills superpowers:requesting-code-review / security-review. Os coders tratam os comentários com superpowers:receiving-code-review.

### 15.2 Git e GitHub
- Repo **privado** `gabhrielv/curinga`. `main` protegida, exigindo **CI verde** (não dá para exigir aprovação, porque todos usam a mesma conta).
- Uma branch por tarefa, **um PR pequeno por tarefa**, comentado pelo code-reviewer e pelo security-reviewer. O coder corrige e o líder faz o squash-merge com CI verde.
- **Conventional Commits** (`feat(blackjack): …`). Autor configurado no repo: **Gabhriel Velasco**.
- **Proibido qualquer rastro de IA em commits e PRs:** sem `Co-Authored-By`, sem `Claude-Session`, sem "Generated with…". Regra repassada a todos os agentes.

### 15.3 CI/CD
- **CI (a cada PR):**
  - backend: `ruff`, `mypy`, `pytest` (com Postgres), `lint-imports`, `pip-audit`;
  - frontend: `eslint`, `tsc`, `vitest`, `vite build`, `npm audit`;
  - E2E: `docker compose up` + Playwright.
- **Deploy:** workflow que faz SSH na VPS, `docker compose pull && up -d`, `alembic upgrade head` e checa o health. **Fica desligado até o Gabhriel provisionar a VPS** (Hetzner ou Oracle Cloud) e cadastrar os segredos. Até lá tudo roda local.

---

## 16. Fases

| Fase | Entrega | Spec |
|---|---|---|
| **F0** | Fundação | esta (§17) |
| **F1** | Núcleo de eventos + 21 multiplayer + replay | esta (§18) |
| F2 | Poker + bots com personalidade + eventos de poker | spec curta F2 |
| F3 | Xadrez: motor, IA, eventos (terreno, troca, névoa, mutação, metamorfose) | spec curta F3 |
| F4 | Run single: mapa, nós, lutas, bosses, relíquias, Ascensão | spec curta F4 |
| F5 | Missões, conquistas, cosméticos, perfil | spec curta F5 |
| F6 | **Otimização**, uma etapa só disso, com o projeto já estruturado: o desempenho das mesas do motor (fps nos iGPUs e celulares de referência), o tamanho dos pacotes e o carregamento, a latência e as consultas do backend, a CPU dos bots, a memória | spec curta F6 |
| F7 | Polimento visual e sonoro, deploy final | spec curta F7 |

*Revisado em 03/11 (Gabhriel):* a otimização é uma etapa própria (F6), depois que o projeto estiver estruturado. Até lá, as fases entregam o que funciona e o que a spec pede, sem trabalho de desempenho; o que for de desempenho fica anotado para a F6. O polimento e o deploy final passam a ser a F7.

**Conteúdo adiado de propósito para as specs das fases** (não é pendência desta spec): números de balanceamento (dano da run, preços, gatilhos finais), lista de relíquias, bosses, eventos narrativos, cenários de xadrez, modelos de missão, lista de conquistas, lista de cosméticos, lista de sons.

---

## 17. F0 — Fundação (critérios de aceite)

1. O monorepo segue a §3.1: `CLAUDE.md` com as convenções (services, envelope, dependências, sem rastro de IA), `README.md` em inglês, `.gitignore`, `.editorconfig`.
2. `docker compose up` sobe `db`, `api` (migrado) e `web` (Caddy servindo o build do front e fazendo proxy de `/api` e `/ws` para a API). `GET /api/health` → 200. O front abre em `https://localhost`.
3. **Auth completa:** cadastro, login, logout, convidado e upgrade de convidado para conta, com as regras da §11.
4. **Envelope de erro** em todas as respostas de erro, incluindo 404/405/422/500 padrão do FastAPI, com testes.
5. `GET/PATCH /api/me` com locale e preferências.
6. Front:
   - páginas `/entrar` e `/` (hub, ainda sem jogos) e `/config`;
   - i18n PT-BR/EN;
   - `DESIGN.md` + tokens (CSS vars + Tailwind) + componentes base (botão chanfrado, painel, carta de baralho, fundo redemoinho, toggle CRT);
   - cliente REST tipado a partir do OpenAPI.
7. CI verde com todos os jobs da §15.3 (exceto deploy). import-linter configurado.
8. `.claude/agents/*.md` dos 6 papéis e `.claude/settings.json` com agent teams habilitado.
9. Repositório privado criado no GitHub e `main` protegida.

## 18. F1 — Núcleo + 21 multiplayer + replay (critérios de aceite)

1. **engine/core:** gerador SHA-256 em modo contador + Fisher-Yates com valores-ouro; sub-fluxos com separação de domínio; commit-reveal; `RuleContext`; `Fact`; `GameRules`.
2. **engine/events:** registro validado no boot; agendador (§5.3) com limite de 2 ativos, fila, incompatibilidades e anúncio antecipado; Draft (§5.5) com mão de 3 e descarte obrigatório; `play_card` com `when_played`.
3. **engine/blackjack:** regras da §7.1 com os 4 eventos e o Draft; testes de propriedade da §14.
4. **engine/bots:** bot do 21 (§7.1.5).
5. **services:** RoomService (criar, entrar, sentar, config do dono, bots, série/revanche, fechamento), MatchService (submit, timers, desconexão/90 s/bot assume, espectadores), ReplayService; event sourcing + **recuperação no boot**.
6. **ws + api:** protocolo da §9.3 e rotas da §9.2.
7. **Front:**
   - criar sala (config completa) → link copiável → lobby com cadeiras e bots;
   - **mesa de 21** (desktop e celular), aposta, ações, seguro de estouro;
   - faixa de "ativo" / "próximo turno" e animação de anúncio de caos;
   - mão de cartas de caos (jogar e descartar a 4ª);
   - tela de fim com pódio e "Revanche";
   - **visualizador de replay** com verificação do commit;
   - efeitos sonoros básicos (carta, fichas, anúncio, vitória).
8. **E2E:** 2 navegadores + 1 bot jogam 10 rodadas com eventos aleatórios e draft até o fim, com revanche mantendo a mão. Reconexão dentro de 90 s. Um bot assume após 90 s. O replay abre e verifica.
9. **Adversarial:** nenhuma `view` expõe a carta fechada do dealer, a ordem do sapato, a carta amaldiçoada ou a seed antes do fim. Ação fora de vez, versão velha e replay antecipado retornam os códigos corretos.
10. **Reinício do container da API no meio de uma partida** → a partida continua do mesmo ponto.

---

## Apêndice A — Log de decisões do grill (29/09/2026)

| # | Tema | Decisão |
|---|---|---|
| 1 | Objetivo | Portfólio para entrevistas |
| — | Stack | React · Python · Postgres (pedido do usuário) |
| 2 | Single | Tudo no servidor Python (autoritativo) |
| 3 | Framework | FastAPI + SQLAlchemy 2 (+ Alembic, uv) |
| 4 | Referência do single | Slay the Spire |
| 5 | Jogos na run | Run mista, xadrez em formato curto |
| 6 | Build da run | Mão de cartas de caos + relíquias |
| 7 | Derrota | Perde Vida, a run continua |
| 8 | Tamanho | 3 atos × ~8 andares |
| 9 | Ascensão | A1–A10 + Infinito |
| 10 | Poker | Texas Hold'em No-Limit, 2–6 |
| — | Convenções | Regras em `app/services`; erros JSON padronizados |
| 11 | Erro | Código como chave: `{"error":{"CODE":{"message":…}}}` |
| 12 | Xadrez/IA | Motor próprio + python-chess só no teste |
| 13 | Mutante | Combinar 2 de 3 (+ ideia Metamorfose do usuário) |
| 14 | Névoa | O xeque continua valendo |
| 15 | Terreno | Aprovado; **cavalo também escorrega** |
| 16 | Simultâneos | Até 2 ativos |
| 17 | Seed | Commit-reveal, com a verificação na tela de fim (o replay por link saiu na F3) |
| 18 | Social | Só salas por link; sem ranked, matchmaking, lobby ou placar |
| 19 | Login | Usuário/senha + convidado |
| 20 | 21 multi | Mesa contra o dealer, placar de fichas |
| 21 | Regras do 21 | Aprovadas |
| 22 | Regras do poker | Aprovadas |
| 23 | Desbloqueio | Só cosméticos (depois revisto: sem nível, §13) |
| 24 | Missões | 3/dia, cumpríveis no solo |
| 25 | Desconexão | 90 s, depois bot assume (xadrez: derrota) |
| 26 | Renderização | Híbrido leve (DOM/SVG + camada de partículas) |
| 27 | Idioma | PT-BR + EN com i18n |
| 28 | Deploy | Docker Compose + VPS |
| 29 | Persistência | Event sourcing (seed + log) |
| 30 | Time | 6 agentes (com QA) |
| 31 | Ordem | Fatia vertical com o 21 primeiro |
| 32 | Git | GitHub privado + PR por tarefa |
| 33 | Nome | Curinga (renomeado de "Caos & Cartas" após a revisão) |
| 34 | Mobile | Responsivo de primeira classe |
| 35 | Chat | Nenhum |
| 36 | Visual | Balatro + empréstimos (nintendo-2001, lamborghini, theverge) |
| 37 | Áudio | Efeitos, sem música |
| 38 | Motor | Reducer puro + pipeline de regras (RNG trocado de PCG32 para SHA-256 em modo contador em 30/09, após auditoria de segurança) |
| 39 | Draft | Carta aleatória em jogo no meio da partida → o vencedor leva; mão de 3; a 4ª entra e descarta-se uma; na sala, vale na série |
| 40 | Progressão | Sem nível/XP; cosméticos por ato vencido; missões dão bônus para a próxima run |
| 41 | Visual (01/10) | Direção "Salle Privée" (laca, ouro, art déco) no lugar do Balatro psicodélico |
| 42 | Caos (01/10) | O evento de caos aparece numa cartela art déco de filete duplo menta, sem ornamentos nas pontas |
| 43 | Recompensa (01/10) | Muito efeito nas vitórias de mão e de partida, no estilo do Balatro, em três níveis pelo tamanho do ganho |
