# Invicta — Equipe Bia (servidor + extensão fina)

Sistema para o corretor registrar uma vez no Invicta e a extensão lançar na FAC do CVCRM usando a sessão já logada no navegador dele. **Sem Muse no computador do corretor, sem API oficial e sem guardar senha do CV.**

## Arquitetura: extensão fina + servidor

A extensão **v1.2.0** é estável e mínima: pareamento, transporte e primitivas DOM locais validadas (localizar texto na caixa Situação, clicar, preencher tarefa, confirmar relendo o CV).

Comandos e regras vivem no servidor como **dado versionado** (`lib/rules.js`, versão nas respostas da API):

- `GET /api/extension/rules` — regras declarativas (rótulos, seletores, códigos de etapa).
- `POST /api/extension/commands/pull` — busca comandos do corretor (lease + regras atuais).
- `POST /api/extension/commands/result` — devolve confirmação/falha com etapa, tarefa e vencimento relidos.
- `POST /api/extension/commands/test-luiz` — cria (idempotente) o comando de teste: Luiz gastronomia #27592, Em Atendimento + tarefa hoje às 20h.
- `POST /api/commands` (web, sessão) — gerente/corretor cria comando `stage_task` ou o template `luiz-test`.

Segurança MV3: **nenhum código remoto executável** — sem `eval`, sem `Function`, sem script baixado. O servidor manda dado; a extensão só aceita tipos/campos da lista fechada local (`stage_task`, etapas Tentativa/Em Atendimento, horário HH:MM) e recusa o resto antes de tocar no CV. Auth da extensão é o código de pareamento individual do corretor (hash scrypt no servidor), com isolamento por corretor em fila e comandos.

Corrigir rótulo/seletor = editar `lib/rules.js`, subir `RULES_VERSION`, deploy. Todos os corretores pegam na próxima sincronização (1 min), **sem reinstalar ZIP**. ZIP novo só se surgir primitiva DOM nova ou mudança de permissão.

Também seguem: site pt-BR com dash da Bia, heartbeat/status honesto (“conectado” só com heartbeat < 3 min), snapshot paginado Aguardando/Tentativa/Em Atendimento/Cancelamento, fila WhatsApp/ligação/anotação/organização. Registrar **não segura** o lead; só confirmação após reler a FAC marca confirmado. Nunca cria cliente fictício no CV.

## Rodar local (teste)

```bash
npm test
npm run seed -- "Beatriz Alves" Davi Jonnatha Patricia Simão Osiris Tramontina "Maria Eduarda" André
npm start
```

Sem `DATABASE_URL`, usa `data/local.json` — **somente teste local**. O seed imprime códigos uma única vez; entregue individualmente, nunca em chat/grupo.

## Deploy GitHub → Vercel (quando Davi autorizar; nada foi publicado ainda)

1. Suba esta pasta para um repositório **privado** no GitHub (sem `data/`, sem `.env`, sem códigos).
2. Na Vercel: **Add New → Project → Import** do repositório (framework: Other; sem build command). Cada push na branch principal vira deploy — é assim que regra nova chega sem ZIP.
3. Crie um Postgres (Vercel Postgres/Neon/Supabase) e copie a connection string.
4. Settings → Environment Variables: `DATABASE_URL`, `SESSION_SECRET` (segredo longo aleatório), `NODE_ENV=production`.
5. Deploy e anote a URL pública `https://...vercel.app`.
6. Uma vez, com as mesmas variáveis no ambiente local, rode o seed para criar gerente/corretores. Não compartilhe variáveis nem códigos em chat.
7. Entregue a cada corretor: URL do Invicta, código da equipe, código de pareamento e o ZIP v1.2.0 (uma vez só).

## Migração uma vez (quem já tem v1.1.x)

1. Em `brave://extensions` (ou `chrome://extensions`), remova a extensão antiga **ou** substitua a pasta descompactada pela v1.2.0 e clique em **Recarregar**.
2. Abra as opções da extensão, cole URL pública do Invicta + código de pareamento, salve.
3. Abra o CV logado e clique em **Conectar e sincronizar**; confira “Regras 2026-12-17.1” na mensagem.
4. Teste: **Executar comando Luiz #27592** no popup. O comando nasce no servidor; a extensão abre/usa a ficha, executa e confirma etapa/tarefa/vencimento.
5. Daí em diante, correção de regra é deploy no servidor — corretor não instala nada de novo.

## Limites honestos

- Sem deploy + pareamento, o botão de comando não roda: ele depende do servidor (é o preço de não reinstalar a cada correção). Para teste local, aponte o endpoint para `http://localhost:3000` com seed local.
- Se o navegador/computador fechar ou a sessão do CV cair, a extensão para; o Invicta mostra “sem sincronizar desde…” e mantém a urgência.
- Se o CV mudar a tela além do que as regras cobrem, a extensão devolve falha exata em vez de fingir sucesso; a correção vai em `lib/rules.js`.
- Postgres guarda estado em JSONB transacional (`invicta_state`), ok para a equipe atual; escalar = normalizar tabelas depois.
