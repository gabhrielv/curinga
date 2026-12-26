# O Curinga só no navegador

**Status:** revisada pelo Gabhriel em 25/12/2026, que tirou o save em arquivo e a escolha de nome.
**Base:** spec principal (`2026-09-29-curinga-design.md`), a run (`2026-11-24-f4-run-design.md`) e a conversa de 25/12/2026.
**Depende de:** para ir ao ar, os números da run fechados e a loja com desconto no `main` (`2026-12-25-f4-run-numbers.md`). A construção não espera por eles. Vem antes da F5.

## 1. Intenção

Os amigos do dono abrem um link e jogam, a qualquer hora, sem que ninguém pague nem deixe um computador ligado. O jogo inteiro roda no navegador de cada um, e o save fica no aparelho.

O dono pediu: acessível a qualquer hora, save local, custo zero, no GitHub Pages se der. Dá: o repositório é público, o site cabe com folga no limite de 1 GB, e o tráfego tem um limite flexível de 100 GB por mês.

### Objetivos
- **Tudo o que se joga sozinho:** a run solo, e o 21, o poker e o xadrez contra a IA.
- **As mesmas regras, robôs e números do servidor,** pelo mesmo código. Mudar uma carta muda nos dois lugares.
- **Publicar uma versão nova não estraga o jogo de ninguém** (§6).

### Não objetivos
- **Salas por link.** Jogar uns contra os outros precisa de um servidor no meio. A versão com servidor continua existindo, e pode ir ao ar outro dia.
- Conta, senha e nome: cada navegador tem um jogador só. O save não sai do aparelho, nem em arquivo.
- Impedir trapaça: tudo está no aparelho de quem joga, e só ele perde a graça.
- Jogar sem internet e instalar como aplicativo.

## 2. O que já se sabe

Medido em 25/12/2026, no computador do dono, com o motor de hoje dentro do Chrome (Pyodide 314, que é o Python compilado para o navegador):

| | Computador | iPhone do dono (Safari) |
|---|---|---|
| Abrir o Python | 4,2 s | 2,2 s |
| Carregar o motor | 1,1 s | 0,6 s |
| Lance da IA de xadrez, Iniciante | mediana 0,1 s; 9 em cada 10 abaixo de 0,3 s | 0,05 s; 0,15 s; o mais lento 0,5 s |
| Casual | 0,3 s; 0,7 s | 0,14 s; 0,2 s; 0,5 s |
| Clube | 0,6 s; 1,5 s | 0,4 s; 0,6 s; 1,6 s |
| Forte | 1,3 s; 2,5 s | 0,6 s; 1,1 s; 2,0 s |

No computador é o dobro do tempo do servidor. São uns 6,3 MB para baixar, já comprimidos, e o motor soma 0,3 MB. **No iPhone nenhum lance de 44 por nível passou de 4 s,** então a IA pensa ali o mesmo que no servidor. Se um dia passar, ela pensa menos no celular, pela linha do nível.

## 3. Caminhos considerados

1. **O mesmo código do servidor, dentro do navegador (escolhido).** O motor é Python puro. Os serviços (`app/services`) só dependem do banco na hora de guardar, em umas quinze chamadas: elas passam por uma porta, com o Postgres de um lado e o aparelho do outro.
2. **Reescrever o motor em TypeScript.** Abriria mais rápido, mas são 23 mil linhas de regras, e depois duas versões para manter iguais para sempre.
3. **Um servidor gratuito.** Teria as salas, mas os planos de hoje dormem sem uso ou podem mudar, e o dono teria uma máquina para cuidar.

## 4. Como funciona

```
página (React, a mesma)  →  net/  →  servidor (REST e WebSocket)          versão de hoje
                                  →  worker: Pyodide + app/local          versão no navegador
                                       app/services e app/engine, os mesmos
                                       guarda em IndexedDB
```

- **A escolha é na construção:** `VITE_LOCAL=1` troca o transporte. As telas não sabem em qual das duas estão, a não ser pelo que somem (§5).
- **O transporte local** cumpre as duas interfaces que `net/` já tem: o `fetch` de `api.ts` e o `SocketFactory` de `ws.ts`. Os pedidos e as mensagens são os mesmos.
- **O worker** deixa a tela solta enquanto a IA pensa. As partidas contra a IA não têm pausa por queda nem substituto.
- **`app/local`** recebe os pedidos e chama os serviços, como `app/api` e `app/ws` fazem: só traduz. Não usa FastAPI, SQLAlchemy nem pydantic. O import-linter garante isso, para o navegador não baixar nenhum deles.
- **A porta do armazenamento:** os serviços deixam de abrir sessões do SQLAlchemy e passam a pedir a um `Store` ("guarde esta jogada", "qual é a run ativa"). O do servidor continua no Postgres, com as mesmas transações. O local guarda em memória e grava em IndexedDB antes de responder: **o que a tela mostrou já está salvo.**
- **O Stockfish** continua jogando o xadrez normal, como o dono decidiu, na versão de navegador de um núcleo só, que não pede configuração do servidor. Só é baixado ao entrar no xadrez. Vai num arquivo separado, com a licença (GPL-3.0) e o link do código. Se falhar, joga a nossa busca, como já é hoje no servidor.

## 5. O que muda na tela

- **Abertura:** a tela inicial aparece logo, e o Python carrega por trás. Quem apertar Jogar antes da hora vê o carregamento da mesa, com o que falta.
- **Sem conta nem nome:** o jogo abre direto na tela inicial. Na mesa, quem joga é "Você".
- **Somem:** entrar, salvar conta, convite por link, Editor, cadeiras de outras pessoas, e a prova da seed (só serve contra um servidor).
- **Criar partida** já começa contra a IA, com as mesmas opções de sala.
- **O save:** uma linha em Configurações diz: "O jogo fica salvo neste navegador. Limpar os dados do site apaga tudo." No iPhone e no iPad ela diz também: "O iPhone pode apagar o jogo salvo depois de uma semana sem jogar." O Safari faz isso com qualquer site, e o pedido abaixo pode não bastar.
- **Só o celular importa:** os amigos jogam no celular. No computador o jogo abre como hoje, sem aviso nem desenho próprio.
- O jogo pede ao navegador para não apagar o save sozinho (`navigator.storage.persist`).

## 6. Publicar enquanto alguém joga

- **Quem está com a página aberta continua na versão que abriu.** A nova entra quando a página é recarregada.
- **A run salva abre na versão nova,** pelo caminho que já existe para o servidor (spec da run, §10.4). Se as regras de um jogo mudaram, só a luta em andamento recomeça, com a dívida de antes.
- **Uma partida solta** de regras antigas não continua: a pessoa volta à tela inicial, com um aviso.
- **A página antiga pode pedir um arquivo que já saiu do ar,** porque as mesas são carregadas só ao entrar. Quando isso acontece, o jogo recarrega sozinho e volta para onde estava. Se falhar de novo, diz que não conseguiu e oferece um botão, para não recarregar sem fim.
- **Um save de versão mais nova que a página** não é tocado: a página pede para recarregar.
- **Duas abas:** só uma joga por vez, com `navigator.locks`. A outra diz "O jogo está aberto em outra aba" e oferece continuar nela.

## 7. Onde fica

- **GitHub Pages, em `https://gabhrielv.github.io/curinga/`.** Uma ação do GitHub constrói, testa e publica o `main` **quando mandado, à mão**: cada atualização vai para o site depois que tudo passa no `main` (decisão do dono em 26/12, que também dispensou esperar a loja e os números para a primeira publicação). O dono liga o Pages no repositório uma vez.
- O site mora numa subpasta: os endereços de imagens, sons, cartas e rotas passam a respeitar a base da construção. Um link direto como `/curinga/run` funciona por uma cópia da página em `404.html`.
- O Pages não deixa configurar cabeçalhos: a política de segurança de conteúdo vai na própria página, com permissão só para WebAssembly.
- Pyodide e Stockfish são servidos do próprio site, e não de terceiros.
- **Cloudflare Pages** fica de reserva: é a mesma pasta de arquivos.

## 8. Testes

- **Uma prova de igualdade:** a mesma run e as mesmas partidas, com a mesma seed e as mesmas jogadas, pelo servidor e por `app/local`: as mensagens têm de ser iguais.
- **O `Store`** tem um contrato só, rodado contra as duas implementações.
- **O motor passa no Python do Pyodide** (hoje 3.14; o servidor usa 3.12).
- **No navegador, sobre os arquivos construídos e na subpasta:** começar uma run, lutar em cada jogo, fechar no meio de uma luta e voltar, segunda aba, arquivo que saiu do ar, save de versão antiga e de versão mais nova.
- **Falhas:** sem espaço no aparelho ou sem IndexedDB (aba anônima de alguns navegadores), o jogo avisa que não vai salvar e deixa jogar.

## 9. Ordem

1. Medir num celular de verdade, com uma página de teste. As etapas 2 e 3 não dependem do resultado; a 4 só fecha com ele.
2. A porta do armazenamento nos serviços, sem mudar nada no servidor.
3. `app/local` e a prova de igualdade.
4. O worker, o save e o transporte na página.
5. As telas: o que some, segunda aba, atualização.
6. Stockfish.
7. A publicação.
