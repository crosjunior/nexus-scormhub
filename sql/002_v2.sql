-- ScormHub v2 — Curso → Módulos (opcional) → Aulas; pacotes; tentativas; convites; avaliações; certificados; webhooks.
-- Idempotente. Rodar como dono do esquema (postgres). Esquema: scormhub, tabelas com prefixo scorm_.
SET search_path = scormhub;

-- Cursos: metadados do catálogo e regras
ALTER TABLE scorm_courses ADD COLUMN IF NOT EXISTS code text DEFAULT '';
ALTER TABLE scorm_courses ADD COLUMN IF NOT EXISTS category text DEFAULT '';
ALTER TABLE scorm_courses ADD COLUMN IF NOT EXISTS workload_hours double precision DEFAULT 0;
ALTER TABLE scorm_courses ADD COLUMN IF NOT EXISTS passing_score int DEFAULT 80;
ALTER TABLE scorm_courses ADD COLUMN IF NOT EXISTS visibility text DEFAULT 'private';
ALTER TABLE scorm_courses ADD COLUMN IF NOT EXISTS certificate int DEFAULT 0;
ALTER TABLE scorm_courses ADD COLUMN IF NOT EXISTS cert_validity_months int DEFAULT 0;
ALTER TABLE scorm_courses ADD COLUMN IF NOT EXISTS use_modules int DEFAULT 1;
ALTER TABLE scorm_courses ADD COLUMN IF NOT EXISTS status text DEFAULT 'draft';
ALTER TABLE scorm_courses ADD COLUMN IF NOT EXISTS completion_source text DEFAULT 'content';
ALTER TABLE scorm_courses ADD COLUMN IF NOT EXISTS launch_mode text DEFAULT 'iframe';
ALTER TABLE scorm_courses ADD COLUMN IF NOT EXISTS max_attempts int DEFAULT 0;
ALTER TABLE scorm_courses ALTER COLUMN structure SET DEFAULT '{}';

-- Pacotes SCORM / cmi5 / xAPI (arquivos no Blob em <prefix>/v<versão>/)
CREATE TABLE IF NOT EXISTS scorm_packages (
  id text PRIMARY KEY, title text NOT NULL, standard text NOT NULL, version int NOT NULL DEFAULT 0,
  prefix text NOT NULL, structure text NOT NULL DEFAULT '{}', warnings text DEFAULT '[]', manifest_hash text,
  move_regs text DEFAULT 'always', created_at text DEFAULT scormhub.nowiso(), updated_at text DEFAULT scormhub.nowiso()
);
CREATE TABLE IF NOT EXISTS scorm_package_versions (
  package_id text NOT NULL REFERENCES scorm_packages(id) ON DELETE CASCADE, version int NOT NULL,
  structure text NOT NULL, created_at text DEFAULT scormhub.nowiso(), PRIMARY KEY (package_id, version)
);

-- Módulos e aulas
CREATE TABLE IF NOT EXISTS scorm_modules (
  id text PRIMARY KEY, course_id text NOT NULL REFERENCES scorm_courses(id) ON DELETE CASCADE,
  title text NOT NULL, position int NOT NULL DEFAULT 0, created_at text DEFAULT scormhub.nowiso()
);
CREATE TABLE IF NOT EXISTS scorm_lessons (
  id text PRIMARY KEY, course_id text NOT NULL REFERENCES scorm_courses(id) ON DELETE CASCADE,
  module_id text REFERENCES scorm_modules(id) ON DELETE SET NULL,
  title text NOT NULL, type text NOT NULL, position int NOT NULL DEFAULT 0,
  duration_min int DEFAULT 0, required int DEFAULT 1,
  package_id text REFERENCES scorm_packages(id) ON DELETE SET NULL, sco_id text,
  url text, content text DEFAULT '{}', max_attempts int DEFAULT 0,
  created_at text DEFAULT scormhub.nowiso()
);
CREATE INDEX IF NOT EXISTS idx_lessons_course ON scorm_lessons(course_id);
CREATE INDEX IF NOT EXISTS idx_modules_course ON scorm_modules(course_id);

-- Matrículas: tentativa atual, UUID de registro, prazo
ALTER TABLE scorm_registrations ADD COLUMN IF NOT EXISTS attempt_number int DEFAULT 1;
ALTER TABLE scorm_registrations ADD COLUMN IF NOT EXISTS registration_uuid text;
ALTER TABLE scorm_registrations ADD COLUMN IF NOT EXISTS due_at text;
ALTER TABLE scorm_registrations ADD COLUMN IF NOT EXISTS invite_id text;

-- Histórico de tentativas (cada nova tentativa arquiva a anterior)
CREATE TABLE IF NOT EXISTS scorm_attempts (
  id text PRIMARY KEY, registration_id text NOT NULL REFERENCES scorm_registrations(id) ON DELETE CASCADE,
  attempt_number int NOT NULL, registration_uuid text NOT NULL, entry_mode text DEFAULT 'ab_initio',
  completion text, success text, score double precision, total_seconds double precision DEFAULT 0,
  runtime text NOT NULL DEFAULT '{}', started_at text, finished_at text DEFAULT scormhub.nowiso(),
  UNIQUE (registration_id, attempt_number)
);

-- Convites: participante (curso), teste (avaliação com código e tentativas) e link público
ALTER TABLE scorm_invitations ADD COLUMN IF NOT EXISTS type text DEFAULT 'public';
ALTER TABLE scorm_invitations ADD COLUMN IF NOT EXISTS recipient_name text;
ALTER TABLE scorm_invitations ADD COLUMN IF NOT EXISTS email text;
ALTER TABLE scorm_invitations ADD COLUMN IF NOT EXISTS learner_id text;
ALTER TABLE scorm_invitations ADD COLUMN IF NOT EXISTS lesson_id text;
ALTER TABLE scorm_invitations ADD COLUMN IF NOT EXISTS due_at text;
ALTER TABLE scorm_invitations ADD COLUMN IF NOT EXISTS max_attempts int DEFAULT 0;
ALTER TABLE scorm_invitations ADD COLUMN IF NOT EXISTS access_code text;
ALTER TABLE scorm_invitations ADD COLUMN IF NOT EXISTS status text DEFAULT 'pending';
ALTER TABLE scorm_invitations ADD COLUMN IF NOT EXISTS sent_count int DEFAULT 0;
ALTER TABLE scorm_invitations ADD COLUMN IF NOT EXISTS last_sent_at text;
ALTER TABLE scorm_invitations ADD COLUMN IF NOT EXISTS accepted_at text;
ALTER TABLE scorm_invitations ADD COLUMN IF NOT EXISTS registration_id text;

-- Avaliação das atividades (correção manual, revisão de tentativas, notas lançadas)
CREATE TABLE IF NOT EXISTS scorm_assessments (
  id text PRIMARY KEY, registration_id text NOT NULL REFERENCES scorm_registrations(id) ON DELETE CASCADE,
  course_id text NOT NULL, lesson_id text, learner_id text NOT NULL, kind text NOT NULL DEFAULT 'quiz',
  attempt int DEFAULT 1, submission text DEFAULT '{}', score double precision, feedback text DEFAULT '',
  status text NOT NULL DEFAULT 'pending', graded_by text, graded_at text, history text DEFAULT '[]',
  created_at text DEFAULT scormhub.nowiso()
);
CREATE INDEX IF NOT EXISTS idx_assess_status ON scorm_assessments(status);

-- Certificados com validade (recertificação)
CREATE TABLE IF NOT EXISTS scorm_certificates (
  id text PRIMARY KEY, code text UNIQUE NOT NULL, registration_id text REFERENCES scorm_registrations(id) ON DELETE CASCADE,
  course_id text NOT NULL, learner_id text NOT NULL, score double precision,
  issued_at text DEFAULT scormhub.nowiso(), expires_at text
);

-- Webhooks e log de entregas
CREATE TABLE IF NOT EXISTS scorm_webhooks (
  id text PRIMARY KEY, url text NOT NULL, events text NOT NULL DEFAULT '["*"]', secret text NOT NULL,
  enabled int DEFAULT 1, created_at text DEFAULT scormhub.nowiso()
);
CREATE TABLE IF NOT EXISTS scorm_webhook_deliveries (
  id serial PRIMARY KEY, webhook_id text REFERENCES scorm_webhooks(id) ON DELETE CASCADE, event text NOT NULL,
  status_code int, ok int DEFAULT 0, response text, payload text, created_at text DEFAULT scormhub.nowiso()
);

-- Usuários: papéis (RBAC) e preferências de acessibilidade
ALTER TABLE scorm_users ADD COLUMN IF NOT EXISTS prefs text DEFAULT '{}';
ALTER TABLE scorm_learners ADD COLUMN IF NOT EXISTS department text DEFAULT '';
ALTER TABLE scorm_learners ADD COLUMN IF NOT EXISTS job_title text DEFAULT '';
ALTER TABLE scorm_learners ADD COLUMN IF NOT EXISTS prefs text DEFAULT '{}';
ALTER TABLE scorm_events ADD COLUMN IF NOT EXISTS ip text;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA scormhub TO scormhub_app;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA scormhub TO scormhub_app;
