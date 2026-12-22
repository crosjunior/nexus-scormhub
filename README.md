# ScormHub — plataforma de treinamentos SCORM com criação por IA

Plataforma própria inspirada no SCORM Cloud: hospeda e executa pacotes SCORM/xAPI/cmi5, rastreia o progresso dos alunos, distribui cursos para LMSs de clientes (dispatch) e cria treinamentos novos com IA, exportados como SCORM.

## Módulos

| Módulo | O que faz |
|---|---|
| **Início** | Seus treinamentos, cursos e alunos recentes, atividade |
| **Biblioteca** | Importação de .zip (SCORM 1.2, SCORM 2004 2ª/3ª/4ª ed., xAPI/tincan.xml, cmi5), busca, tags, versões, pré-visualização, sandbox de teste, propriedades do player, exportação, avisos do parser |
| **Pessoas** | Alunos (cadastro individual e em lote), tags, arquivamento, portal do aluno (`/my/<token>`) |
| **Estúdio IA** | Briefing do cliente (tema, público, nível, objetivos, material de referência) → roteiro com módulos, seções, exemplos e quizzes → editor com "Reescrever com IA" → publicação como SCORM 1.2 ou 2004 com as cores do cliente |
| **Dispatch** | Pacote SCORM proxy para o LMS do cliente; o conteúdo roda aqui e o status/nota volta para o LMS do cliente. Limite de matrículas, validade, ativar/desativar |
| **Convites** | Link público de auto-inscrição (com limite/validade) ou convites privados com link individual |
| **Relatórios** | Desempenho (iniciaram, conclusão, aprovação, nota média, horas), gráfico de acessos e conclusões, por curso, por aluno, análise de questões (interações SCORM), histórico de eventos, CSV |
| **Matrícula** | Estado por SCO, dados CMI brutos, histórico de lançamentos com log de depuração, reiniciar, link de acesso |
| **xAPI LRS** | Endpoint `/xapi/` (statements, state, cmi5 fetch) + conversão automática SCORM → xAPI |
| **Apps / API** | Chaves por aplicação e API REST `/api/v2` (cursos, importação, matrículas, launch links, progresso) |
| **Conta** | White label (nome, cores), usuários administradores, senha |

## Engine SCORM

- Player com árvore do curso, anterior/próximo, barra de progresso e retomada do ponto onde o aluno parou.
- API `window.API` (1.2) e `window.API_1484_11` (2004) completas: estados, códigos de erro, `_count`/`_children`, vocabulários, somente-leitura/somente-escrita, interactions e objectives.
- `adl.nav.request` (continue, previous, choice, exit), mastery score (1.2), scaled passing score e completion threshold (2004).
- Tempo total por sessão, suspend/resume, commit automático e `sendBeacon` ao fechar.
- Rollup de conclusão, aprovação e nota em cursos com vários SCOs.

## Infraestrutura

- **Vercel**: front-end (CDN) + uma Function Express (`api/index.js` → `server/index.js`).
- **Supabase (Postgres)**: esquema `scormhub` (`sql/schema.sql`), acessado por um role próprio `scormhub_app` via pooler.
- **Vercel Blob**: arquivos dos pacotes (`courses/<id>/v<versão>/...`). O HTML dos cursos passa pela função (mesma origem, exigência da API SCORM); demais arquivos vão direto do CDN do Blob. Uploads grandes vão do navegador direto ao Blob.

Variáveis de ambiente: `DATABASE_URL`, `BLOB_READ_WRITE_TOKEN`, `BASE_URL`, `SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` (só no primeiro acesso), chaves de IA opcionais por variável (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `LLAMA_API_KEY`, `XAI_API_KEY`, `DEEPSEEK_API_KEY`).

## Motor de IA

Em **Conta › Motor de IA** cadastre a chave de um ou mais provedores: Claude (Anthropic), OpenAI (ChatGPT), Google Gemini, OpenRouter, Llama (Meta, ou qualquer endpoint compatível com OpenAI como Groq, Together e Ollama), Grok (xAI) e DeepSeek. As chaves ficam criptografadas (AES-256-GCM, derivada do `SECRET`) e nunca voltam ao navegador. Cada provedor tem *Testar conexão* e *Listar modelos*; o marcado como padrão é usado no Estúdio IA, que também permite escolher provedor e modelo a cada geração. Código: `server/ai/providers.js`.

## Rodar localmente

```bash
npm install && npm run build
DATABASE_URL=postgres://usuario:senha@localhost:5432/postgres npm start   # sem BLOB_READ_WRITE_TOKEN os arquivos ficam em ./data/blob
```

## API REST (resumo)

Autenticação Basic `APP_ID:SECRET` (em Apps / API).

```
GET    /api/v2/ping
GET    /api/v2/courses
POST   /api/v2/courses/importJobs/upload   (multipart file=@curso.zip, ?courseId= para nova versão)
DELETE /api/v2/courses/:id
GET    /api/v2/registrations?courseId=
POST   /api/v2/registrations                {courseId, learner:{id,firstName,lastName}}
GET    /api/v2/registrations/:id
POST   /api/v2/registrations/:id/launchLink {redirectOnExitUrl}
DELETE /api/v2/registrations/:id
```

## Estrutura

```
server/index.js          rotas (admin, player, runtime, dispatch, convites, relatórios, LRS, API v2, IA)
server/db.js             esquema SQLite e seed
server/scorm/manifest.js parser imsmanifest / tincan.xml / cmi5.xml
server/scorm/rollup.js   normalização de status, tempo e rollup
server/player.js         HTML do player
server/ai/generator.js   geração do roteiro (Anthropic/OpenAI/demo)
server/ai/packager.js    roteiro → pacote SCORM 1.2/2004 multi-SCO
public/player/runtime.js adaptador de API SCORM e navegação
src/main.jsx             painel administrativo (React)
```

## Próximos passos sugeridos
- Envio de e-mails de convite (Resend/SMTP); hoje são gerados os links e `mailto:`.
- Sequenciamento IMS SS completo do SCORM 2004 (pré-requisitos, rollup rules); hoje: flow/choice e pedidos de navegação.
- AICC e emissão de certificados em PDF.
- Postgres/Supabase no lugar do SQLite para multi-instância.
