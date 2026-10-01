# Curinga — Passagem para sessão única (superpowers)

- **Data:** 2026-10-01
- **Contexto:** a F0+F1 vinha sendo executada por um time de agentes (6 papéis em `.claude/agents/`). O time foi encerrado. Este documento reúne **tudo** o que cada agente fez, deixou pela metade ou anotou, para continuar numa **sessão única** do Claude Code usando superpowers.
- **Leia junto:** `CLAUDE.md`, a spec `docs/superpowers/specs/2026-09-29-curinga-design.md` e o plano `docs/superpowers/plans/2026-09-29-f0-f1-foundation-and-blackjack.md` (tarefas T1–T20). Este documento **não substitui** o plano: ele diz em que pé cada tarefa está e o que mudou desde que o plano foi escrito.

---

## 1. Como retomar

1. Abra uma sessão nova em `/home/gabhriel/projects/game`.
2. Leia esta passagem, o `CLAUDE.md`, a spec (§4, §5, §7.1, §9, §11, §12) e o plano.
3. Execute com **superpowers:executing-plans**, na ordem da §3 abaixo. Em cada tarefa use superpowers:test-driven-development, verification-before-completion e systematic-debugging. Antes de cada merge, revise com as skills `code-review` e `security-review` (o papel que antes era dos agentes revisores).
4. Implementação de referência **já validada** (todas as tarefas da F0+F1 com testes verdes): `/home/gabhriel/projects/curinga-prototype/`. Portar por TDD: testes primeiro → ver falhar → código → verde → melhorar. Ela tem bugs conhecidos que as tarefas já corrigiram ou ainda devem corrigir (§5).
5. Regras que continuam valendo:
   - **Nenhum rastro de IA** em commits, PRs ou comentários (sem `Co-Authored-By`, `Claude-Session`, "Generated with"). O `.claude/settings.json` já desliga a atribuição.
   - Tudo entra por PR. A `main` é protegida: exige o check `checks` e branch **atualizada** (`strict=true`). Antes de cada merge: `gh pr update-branch <n>` → esperar o CI → `gh pr merge <n> --squash --delete-branch` com assunto e corpo limpos.
   - Regras de negócio em `backend/app/services`; envelope de erro `{"error": {"CODE": {"message": ...}}}`; motor puro (só stdlib).

### Pegadinhas já descobertas
- **Apagar a branch base fecha os PRs empilhados nela.** Antes de `--delete-branch` num PR que tem filhos, reaponte os filhos: `gh pr edit <filho> --base main`.
- **O PR às vezes não sincroniza o head** depois de `update-branch` (o PR fica no commit antigo e o CI não roda). Resolve com `gh pr close <n> && gh pr reopen <n>`.
- **Os dois workflows têm o job `checks`**, porque a proteção da `main` exige esse nome. Para renomear para `backend`/`frontend`, troque primeiro os contexts exigidos na proteção, depois os jobs.
- **Playwright local:** o download do Chromium dá timeout na CDN. Rode com `PW_CHANNEL=chrome` para usar o Google Chrome instalado.
- **Porta 5432** é do Postgres local do usuário. O banco do projeto fica em **5433**.

---

## 2. Estado atual

### Na `main` (mergeado)
| PR | Tarefa | Conteúdo |
|---|---|---|
| #1 | T1 | Esqueleto do backend, envelope de erro, health, rate limiter com eviction, CI do backend endurecido |
| #2 | T13 | Base do front-end: Vite, i18n PT/EN, cliente tipado, verificação de commit, Caddy sem root, CI do front endurecido |
| #3 | T14 | `DESIGN.md` + design system: botões, painéis, cartas, swirl WebGL com fallback, CRT abaixo do conteúdo, redução de movimento (SO e conta), testes de contraste AA |
| #8, #10 | docs | Spec: RNG em SHA-256 modo contador, separador `0xFF`, decisões sobre as mãos de caos |
| #9 | — | Skill `/orchestrate` (só servia para o time; pode ser removida) |

### PRs abertos
| PR | Tarefa | Head | CI | Revisão de código | Segurança | O que falta |
|---|---|---|---|---|---|---|
| **#7** | T2 usuários/sessões | `ff06cb8` | verde | **LGTM** (em `7c38540`) | **SECURE** (em `7c38540`) | **Pronto para merge.** O head `ff06cb8` é só merge da `main` |
| **#5** | T4 núcleo do motor (RNG SHA-256) | `19b3b04` | verde | **LGTM** (em `7ee8cc1`) | **SECURE** (em `7ee8cc1`) | **Pronto para merge** depois de atualizar a branch (a `main` mudou) |
| **#6** | T5 agendador, draft, mão | `d449d32` | verde | **LGTM** | **SECURE** | Merge **depois do #5**, com rebase: `git rebase --onto origin/main 7ee8cc1 feat/t5-event-scheduler` |
| **#4** | T16 cliente WS + store | `d10ba0d` | verde | CHANGES REQUESTED em `6dbed3e` | ISSUES FOUND em `6dbed3e` | As duas pendências **já foram corrigidas** em `939f652` + `d10ba0d`; falta re-revisar (§3.4) |
| **#11** | T6 motor do 21 | `df9c35b` (base `feat/t5-event-scheduler`) | verde | **sem revisão** | **sem revisão** | Revisar; depois do #6, rebase: `git rebase --onto origin/main d449d32 feat/t6-blackjack-engine` |
| **#12** | T3 contas | `6dec7b3` (base `feat/t2-users-sessions`) | verde | **sem revisão** | **sem revisão** | Depois do #7, rebase na `main`; aplicar o WIP de 1 linha (§2.1); revisar |

### 2.1 Trabalho NÃO commitado (não apague estas worktrees!)
| Worktree | Branch | O que tem |
|---|---|---|
| `.worktrees/feat/t3-accounts` | `feat/t3-accounts` | `backend/tests/integration/test_models.py`: `pytest.raises(IntegrityError, match="is_guest")` (nit do revisor do #7). Commitar no #12 |
| `.worktrees/feat/t7-blackjack-bots` | `feat/t7-blackjack-bots` (sobre `df9c35b`, o #11) | `backend/app/engine/bots/{__init__,blackjack,blackjack_strategy}.py` e `backend/tests/unit/engine/test_bot.py` copiados da referência. **Ainda faltam** as correções da T7 (§5) |
| `.worktrees/feat/t15-app-shell` | `feat/t15-app-shell` (sobre a `main` `35ef8d8`) | T15 em andamento: `app/{AppShell,RequireAuth,router,session}`, `pages/{Hub,Login,Settings,NotFound}` com testes, `RoomConfigForm`, `config.ts`, `design/fields.ts`, `test/{api,renderApp}`, `main.tsx` alterado, `DesignPreview.tsx` apagado, i18n alterado. **Não rodou o gate completo** |

Para proteger esse WIP antes de qualquer limpeza, faça um commit `wip` em cada branch (ou `git stash`). Não remova essas três worktrees.

### 2.2 Ainda não começadas
T8, T9, T10, T11, T12 (plataforma) · T17, T18 (front) · T19, T20 (QA) · o PR de reforço de testes de #5/#6 (§5.1).

---

## 3. Ordem sugerida de execução

1. **Merge #7** (T2). Está pronto.
2. **T3 (#12):**
   1. rebase na `main` (`git rebase --onto origin/main 7c38540 feat/t3-accounts`; confirme o tip antigo com `git log`);
   2. commitar o WIP de 1 linha;
   3. a import-linter já pode deixar `app.services` obrigatório (o PR fez isso);
   4. revisar (code-review + security-review); merge.
3. **Merge #5** (T4): `gh pr update-branch 5` → CI → merge. **Antes**, reaponte o #6 (já aponta para a `main`; confira).
4. **#6** (T5): rebase (`--onto origin/main 7ee8cc1`) → CI → merge.
5. **#11** (T6): rebase (`--onto origin/main d449d32`) → revisar → merge.
6. **#4** (T16): re-revisar `d10ba0d` (§3.4) → update-branch → merge.
7. **PR de reforço dos testes de #5/#6** (§5.1).
8. **T7** a partir do WIP (§2.1, §5).
9. **T15** a partir do WIP (§2.1, §5).
10. **T8 → T9 → T10 → T11 → T12**, com as notas da §5.
11. **T17 → T18**, com as notas da §5.
12. **T19 e T20**; verificação final da F0+F1 (spec §17/§18): `docker compose up --build` + E2E no desktop e no celular.
13. Depois: spec curta da F2 (poker) pelo superpowers:brainstorming.

### 3.4 O que revisar no #4 (`d10ba0d`)
- Depois de cada tentativa que **nunca abriu**, o socket consulta `GET /api/me`:
  - 401 → para como um 4401 real;
  - qualquer outra coisa → continua tentando com jitter no teto de 8 s;
  - `unreachable` é só uma dica visual.
- Reconexão imediata em `online` ou quando a aba fica visível, sem duplicar timers.
- Testes cobrem: queda que se recupera; sessão perdida para; servidor fora continua tentando; `online`/`visible`.

---

## 4. Decisões já tomadas (não reabrir)

**Do Gabhriel (grill + depois):**
- Todas as 40 decisões do Apêndice A da spec.
- Draft: carta aleatória em jogo no meio da partida; só o vencedor leva; mão máxima de 3, e a 4ª entra obrigatoriamente com descarte de uma antiga. Na sala, a mão vale para a série.
- Sem XP e sem nível. Cosméticos só por ato vencido. Missões dão bônus para a próxima run.
- Nome: **Curinga**.
- 30/09:
  1. não se joga carta na **última rodada**;
  2. com eventos **desligados**, as cartas ficam na mão mas não são jogáveis;
  3. **mãos de caos alheias nunca são reveladas** (nem `match_over`, nem resultado salvo, nem replay).

**Do líder (técnicas, já refletidas na spec/código):**
- RNG trocado de PCG32 para **SHA-256 em modo contador**. Seeds de 16 bytes. Chaves com separação de domínio: `SHA-256("curinga-stream|" ‖ seed ‖ 0xFF ‖ purpose)`. Sub-fluxo `secret` para valores ocultos.
- Cartas instantâneas (`duration 0`) nunca esperam na fila atrás de uma carta bloqueada.
- Dois jogadores **podem** jogar cada um a própria cópia de uma carta `owner_benefits` instantânea (ex.: seguro de estouro) na mesma janela. Recusados: o mesmo dono duas vezes, uma cópia própria enquanto há uma de mesa pendente, e qualquer outra duplicata.
- Fonte do corpo: **Rubik** (o `DESIGN.md` proíbe Inter). Texto escuro nos botões vermelho e azul (AA). Anel de foco claro (o dourado é só para cerimônia).

---

## 5. Notas acumuladas por tarefa (aplicar ao fazer cada uma)

### 5.1 PR de reforço de testes (#5/#6), depois do merge do #6
- `verify_commit` não pode lançar exceção com surrogate solto: `commit.isascii()` e capturar o erro de encode.
- `test_commit_never_equals_a_stream_key` precisa falhar se o separador voltar a ser `"|"` (checagem estrutural).
- Teste de pureza: acusar também chamadas a `hash()`, `id()` e `globals()` (só chamadas, para `card.id` continuar valendo).
- Um teste com seed e limite que force exatamente uma rejeição em `randbelow`.
- Propriedade do agendador: ativar todas as cartas de slot que cabem por fronteira, e expirar.
- Teste do turno do draft compara o conjunto alcançável (`{4,5,6}` para 10 rodadas).
- Testes dos guards de índice negativo nos helpers da mão.
- Segurança: `RngState` com `field(repr=False)` na chave e no buffer; validar snapshot com buffer malformado.
- Uma nota de uso: restaurar o mesmo snapshot duas vezes numa transição repete valores. Use um gerador vivo por fluxo e salve uma vez.

### T3 (#12)
Já resolvido no PR, conforme o corpo dele:
- argon2 fora do event loop (semáforo de 2);
- bucket de login por cliente e por usuário;
- convidado com limite próprio (10/h), todos os limites configuráveis em `Settings`;
- `/upgrade` com limite;
- IPv6 agrupado por /64;
- corrida de nome → 409;
- rotação de sessão no upgrade;
- prefixo `guest_` reservado;
- cookie deslizante reenviado;
- teste de logout que era vazio, corrigido.

Falta: o WIP de 1 linha e a revisão.

### T6 (#11)
Revisar com a spec §7.1 e §5.5. Nota de segurança: quando várias cartas instantâneas `owner_benefits` ativam juntas, **cada uma só beneficia o próprio dono**.

### T7 (WIP)
- A estratégia do bot deve contar **vários ases** como 11, como o motor faz (alvo 25 → A+A = 22).
- `test_bot` com **seeds fixas** (nada de `os.urandom`).
- Usar a API `Rng` e os nomes do #11.

### T8
- **Nunca** colocar constraint UNIQUE em `matches.seed`: a linha de log da violação inclui o valor.
- Apertar o contrato do import-linter do motor para exatamente `["app.engine"]` (hoje é `*.engine`).
- Seeds via `secrets.token_bytes(16)` (`seed_commit` lança erro com outro tamanho).

### T9
- `deadlines` (segundos restantes por cadeira) em todo `match_view`. Agendar timers **antes** do broadcast.
- Testes RF-1…RF-4 do plano (verdes na referência).
- **Remover `outcome.data["hands"]`** antes de mandar `match_over`, salvar `matches.result` ou montar o replay (decisão 3). As mãos ficam só no servidor (`room_hands`).
- Nunca expor `EngineError.detail`; validar ids de carta vindos do cliente com `CATALOG.has()` (senão `CatalogError` vira 500).
- Revanche depois de uma desconexão reseta a cadeira para humano sem tarefa de graça, então não há bot assumindo. Corrigir.
- Broadcast sob lock sem timeout: usar `asyncio.wait_for(send, 2)` ou uma fila por conexão; limite de sockets por usuário e de membros por sala.
- Não gravar `amount`/`index` inúteis de hit/stand em `match_actions`.

### T10
- Manutenção também apaga **sessões expiradas**, com índice em `sessions.expires_at`; limpeza de convidados de 30 dias.
- Replay nunca mostra mãos de caos alheias.

### T11
- O endpoint WS deve dar **`accept()` e depois `close(4401/4403)`**. Fechar antes do accept chega como 1006 no navegador. Teste com o código de fechamento real.
- Frame binário e JSON profundamente aninhado → `VALIDATION_ERROR`, não 1011.
- uvicorn com `--ws-max-size 8192`.
- Logout fecha os WebSockets abertos do usuário.

### T12 (infra)
- Postgres com `-c log_error_verbosity=terse`: um CHECK que falha registra a linha inteira, incluindo `password_hash`.
- `POSTGRES_PASSWORD` obrigatório no compose (`${POSTGRES_PASSWORD:?}`); `/docs` e `/openapi.json` desligados em produção.
- Caddy:
  - `request_body max_size 64KB` em `/api/*`;
  - CSP com `style-src 'self'` **sem** `'unsafe-inline'` (verificado limpo), mais `object-src 'none'` e COOP;
  - não logar o token da sala (`/api/rooms/{token}`) no access log.
- Containers:
  - API com `no-new-privileges` e `cap_drop`;
  - **re-verificar** que o Caddy (uid 10001) ainda abre 80/443 com `no-new-privileges`, porque ele depende da file capability;
  - usuário de banco da aplicação **não** superusuário.
- uvicorn com `--proxy-headers --forwarded-allow-ips=<ip do Caddy>`; a porta 8000 nunca publicada.
- `.dockerignore`: o build do web usa a raiz como contexto. Existe `frontend/Dockerfile.dockerignore`, que exige BuildKit/buildx; sem buildx localmente, adicionar um `.dockerignore` na raiz.
- README em inglês: arquitetura, como rodar e testar, e o replay "provably fair".

### T15 (WIP)
- Terminar o que está na worktree e rodar o gate (`npm run lint && npm run typecheck && npm test && npm run build`).
- Entrada com Rubik (sem Inter); `DesignPreview.tsx` apagado (já está no WIP).
- Ligar a preferência de redução de movimento da conta (`setUserReducedMotion` → `html[data-reduced-motion]`) e o `<html lang>`.
- Swirl e CRT **fora** de qualquer wrapper animado (`position: fixed` quebra dentro de transform).

### T17
- Tela para o status `unreachable` ("não foi possível conectar / entrar de novo", com retry).
- Heartbeat do socket.
- Validar o formato do token da sala vindo da URL (ex.: `..`) e o `replay_url` antes de navegar.
- O banner de caos da referência usa `animate-pulse-neon`, removido no #3: usar o utilitário de brilho novo.
- Nome acessível da carta virada é **"carta virada para baixo"** (traduzido).
- Contador de jogada a partir de `deadlines`.
- Seguir `playable_cards` do servidor (respeita as decisões 1–2).
- Nunca mostrar mãos alheias.

### T18
Validar o formato do `match_id` da URL. O hash literal do teste já está no plano.

### T19
Começar pelos testes da referência (`tests/adversarial/test_hidden_information.py`, `test_abuse.py`) e estender com a lista do plano. Padrão de cookie explícito (`me_with_token`), herdado do #12.

### T20
- Partir da referência (`playwright.config.ts`, `e2e/smoke.spec.ts`, `.github/workflows/e2e.yml`).
- Fazer a partida completa de 21 com draft e revanche, reconexão com `CURINGA_RECONNECT_GRACE_SECONDS=5` no CI, e replay.
- RF-5: sem rolagem horizontal em 360 px.

### Depois da F0+F1
Renomear os jobs de CI para `backend`/`frontend` (e `e2e`) atualizando a proteção da `main`.

---

## 6. Ambiente e limpeza

**Containers:**
- `curinga-db-1` em `127.0.0.1:5433` (projeto compose `curinga`; DBs `curinga`, `curinga_test`, `curinga_migrations`) — **manter**.
- `curinga-ref-db-qa` (5436) e `curinga-lead-db` (5437) eram de agentes ou testes — podem ser removidos.

**Referências:**
- `/home/gabhriel/projects/curinga-prototype/` (unificada e atualizada) é a que vale.
- `.proto/` dentro do repo (gitignored) é cópia antiga e pode ser apagada.
- `curinga-prototype/HANDOVER.md` é a passagem anterior; seu conteúdo está incorporado aqui.

**Worktrees sem trabalho pendente (podem ser removidas):** `feat/t1-backend-skeleton`, `feat/t13-frontend-scaffold`, `feat/t14-design-system`, `chore/orchestrate-skill`, `test/t19-adversarial`, `test/t20-e2e` (vazias), `/tmp/review-t16d`, `/tmp/review2-t6`, `/tmp/sec-pr11`. Depois: `git worktree prune`.

**Resíduos do time (opcional):**
- `.claude/lead.json` e `.claude/scheduled_tasks.lock`: podem ser apagados.
- `.claude/skills/orchestrate/`: só servia para o time.
- `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS` em `.claude/settings.json`: pode ser desligado.
- A regra 7 do `CLAUDE.md` (dono de arquivos por papel) não se aplica numa sessão única.

**Proteção da `main`:** `strict=true` deixa os merges sequenciais (cada PR precisa de update-branch e de CI de novo). Numa sessão única dá para manter. Se ficar lento, desligar o `strict` é decisão do Gabhriel.
