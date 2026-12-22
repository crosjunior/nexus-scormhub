// Geração de treinamentos com IA (Anthropic Messages API). Sem chave configurada, usa um gerador
// de demonstração para que o fluxo (rascunho → revisão → publicação SCORM) funcione offline.

const SYSTEM = `Você é um designer instrucional sênior especialista em educação corporativa e EAD.
Crie treinamentos objetivos, práticos e aplicáveis, com linguagem clara em português do Brasil (salvo outro idioma pedido).
Use princípios de aprendizagem de adultos (andragogia), exemplos reais do contexto do cliente e verificação de aprendizagem.
Responda SOMENTE com um JSON válido, sem texto antes ou depois, no formato:
{
  "title": string, "description": string, "audience": string, "durationMinutes": number,
  "objectives": [string],
  "modules": [{
    "title": string, "summary": string,
    "sections": [{ "heading": string, "body": string (markdown simples: parágrafos, **negrito**, listas com "- "), "keyPoints": [string], "example": string }],
    "quiz": [{ "question": string, "options": [string, string, string, string], "correct": number (índice 0-3), "explanation": string }]
  }],
  "finalAssessment": [{ "question": string, "options": [string,...], "correct": number, "explanation": string }]
}`;

function buildPrompt(p) {
  return `Crie um treinamento com estas especificações:
- Tema: ${p.topic}
- Cliente/empresa: ${p.client || 'não informado'}
- Público-alvo: ${p.audience || 'profissionais em geral'}
- Nível: ${p.level || 'intermediário'}
- Número de módulos: ${p.modules || 4}
- Seções por módulo: ${p.sectionsPerModule || 3}
- Questões por módulo: ${p.quizPerModule ?? 3}
- Avaliação final: ${p.finalQuestions ?? 5} questões
- Idioma: ${p.language || 'Português (Brasil)'}
- Tom: ${p.tone || 'profissional, direto e prático'}
${p.objectives ? '- Objetivos pedidos pelo cliente: ' + p.objectives : ''}
${p.sourceText ? '\nMaterial de referência fornecido pelo cliente (use como base principal, sem inventar fatos que o contradigam):\n"""\n' + String(p.sourceText).slice(0, 60000) + '\n"""' : ''}`;
}

function extractJson(text) {
  const start = text.indexOf('{'), end = text.lastIndexOf('}');
  if (start < 0 || end < 0) throw new Error('A IA não retornou JSON');
  return JSON.parse(text.slice(start, end + 1));
}

async function callAnthropic(prompt) {
  const key = process.env.ANTHROPIC_API_KEY;
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: process.env.AI_MODEL || 'claude-sonnet-5-5', max_tokens: 16000, system: SYSTEM, messages: [{ role: 'user', content: prompt }] }),
  });
  if (!r.ok) throw new Error('Erro da API de IA: ' + r.status + ' ' + (await r.text()).slice(0, 300));
  const j = await r.json();
  return extractJson(j.content.map((c) => c.text || '').join(''));
}

async function callOpenAI(prompt) {
  const r = await fetch((process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1') + '/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + process.env.OPENAI_API_KEY },
    body: JSON.stringify({ model: process.env.AI_MODEL || 'gpt-4o', response_format: { type: 'json_object' }, messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: prompt }] }),
  });
  if (!r.ok) throw new Error('Erro da API de IA: ' + r.status + ' ' + (await r.text()).slice(0, 300));
  const j = await r.json();
  return extractJson(j.choices[0].message.content);
}

function demoOutline(p) {
  const n = Math.max(1, Math.min(10, Number(p.modules) || 3));
  const topic = p.topic || 'Tema do treinamento';
  const q = (i, t) => ({ question: `Qual é a melhor prática em "${t}"? (${i + 1})`, options: ['Aplicar o conceito com dados e contexto', 'Ignorar o contexto do time', 'Decidir sem evidências', 'Adiar indefinidamente'], correct: 0, explanation: 'Decisões contextualizadas e baseadas em evidências geram melhores resultados.' });
  return {
    title: topic, description: `Treinamento sobre ${topic}${p.client ? ' para ' + p.client : ''}. (Conteúdo de demonstração — configure ANTHROPIC_API_KEY para gerar com IA.)`,
    audience: p.audience || 'Profissionais', durationMinutes: n * 15,
    objectives: [`Compreender os fundamentos de ${topic}`, `Aplicar ${topic} no dia a dia`, 'Avaliar resultados e ajustar a prática'],
    modules: Array.from({ length: n }, (_, i) => {
      const t = ['Fundamentos', 'Aplicação prática', 'Ferramentas e métodos', 'Medição de resultados', 'Cultura e liderança'][i % 5] + ` de ${topic}`;
      return {
        title: `Módulo ${i + 1}: ${t}`, summary: `Neste módulo você verá ${t.toLowerCase()}.`,
        sections: [
          { heading: 'Contexto', body: `**${t}** é essencial para gerar resultado.\n\n- Entenda o problema\n- Defina o objetivo\n- Meça o progresso`, keyPoints: ['Clareza de objetivo', 'Foco no cliente'], example: 'Uma equipe definiu metas trimestrais e revisou semanalmente.' },
          { heading: 'Como aplicar', body: 'Siga um ciclo curto de planejar, executar, medir e ajustar.', keyPoints: ['Ciclos curtos', 'Feedback contínuo'], example: 'Reuniões de 15 minutos para remover impedimentos.' },
        ],
        quiz: Array.from({ length: Number(p.quizPerModule ?? 2) }, (_, k) => q(k, t)),
      };
    }),
    finalAssessment: Array.from({ length: Number(p.finalQuestions ?? 3) }, (_, k) => q(k, topic)),
  };
}

async function generateOutline(params) {
  const prompt = buildPrompt(params);
  if (process.env.ANTHROPIC_API_KEY) return { outline: await callAnthropic(prompt), engine: 'anthropic' };
  if (process.env.OPENAI_API_KEY) return { outline: await callOpenAI(prompt), engine: 'openai' };
  return { outline: demoOutline(params), engine: 'demo' };
}

// Reescreve/expande uma seção específica sob instrução do usuário
async function refineSection(section, instruction, context) {
  const prompt = `Contexto do curso: ${context}\nReescreva a seção abaixo seguindo a instrução: "${instruction}".\nResponda só com JSON {"heading","body","keyPoints","example"}.\n${JSON.stringify(section)}`;
  if (process.env.ANTHROPIC_API_KEY) return callAnthropic(prompt);
  if (process.env.OPENAI_API_KEY) return callOpenAI(prompt);
  return { ...section, body: section.body + `\n\n_(Ajuste de demonstração: ${instruction})_` };
}

module.exports = { generateOutline, refineSection, demoOutline };
