import fs from 'node:fs';
import { execSync } from 'node:child_process';

const apiKey = process.env.GEMINI_API_KEY;
const githubToken = process.env.GITHUB_TOKEN;
const repo = process.env.GITHUB_REPOSITORY;
const prNumber = process.env.PR_NUMBER;
const baseRef = process.env.BASE_REF;

if (!apiKey) {
  console.log('ℹ️ GEMINI_API_KEY not configured — skipping AI PR review.');
  process.exit(0);
}

if (!githubToken || !repo || !prNumber || !baseRef) {
  console.log('ℹ️ Missing PR context — skipping AI PR review.');
  process.exit(0);
}

const agentDoc = fs.existsSync('docs/agent.md')
  ? fs.readFileSync('docs/agent.md', 'utf8').slice(0, 7000)
  : '';

const diff = execSync(`git diff origin/${baseRef}...HEAD -- frontend-web/src backend/app`, {
  encoding: 'utf8',
  maxBuffer: 10 * 1024 * 1024,
}).slice(0, 32000);

if (!diff.trim()) {
  console.log('ℹ️ No frontend/backend code diff to review.');
  process.exit(0);
}

const prompt = `You are a strict Senior Staff Engineer reviewing a Pull Request for the GridX project.
Check the diff below against the project specification and flag ONLY real, concrete issues:
1. **Cross-module / Unintended Edits:** Did the author touch files outside their module, or overwrite shared files (App.tsx, layout/, types/, services/)?
2. **Spaghetti / Duplicated Logic:** Giant monolithic components, duplicated helpers, dead stubs, or mixing incompatible patterns.
3. **Domain Rules (from agent.md):**
   - Rule 1: start_pole_id / end_pole_id (never from_pole_id / to_pole_id)
   - Rule 2: Meters link only to transformers (never directly to poles)
   - Rule 3: Traversal prunes at OPEN switches
   - Rule 4: Cycle guard in graph traversal
   - Rule 5: Dynamic ADMD 0.4 * sum(contract_demand_kva) (never static current_load_kva)
   - Rule 6: is_draft isolation flag
4. **Bugs / Security:** Broken imports, hardcoded secrets, or runtime crashes.

Keep your response concise (bullet points under 250 words). Start with "✅ Looks Clean" or "⚠️ Review Notes".

--- SPEC EXCERPT (docs/agent.md) ---
${agentDoc}

--- PR CODE DIFF ---
${diff}
`;

const geminiRes = await fetch(
  `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
  {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.2, maxOutputTokens: 700 },
    }),
  }
);

if (!geminiRes.ok) {
  console.warn(`⚠️ Gemini API returned ${geminiRes.status}: ${await geminiRes.text()}`);
  process.exit(0);
}

const geminiJson = await geminiRes.json();
const reviewText =
  geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ||
  '⚠️ Gemini review returned an empty response.';

const marker = '<!-- gridx-ai-review -->';
const body = `${marker}\n### 🤖 GridX AI Spaghetti & Doc Check\n\n${reviewText}`;

const headers = {
  Authorization: `Bearer ${githubToken}`,
  Accept: 'application/vnd.github+json',
  'Content-Type': 'application/json',
};

const commentsUrl = `https://api.github.com/repos/${repo}/issues/${prNumber}/comments`;
const existingRes = await fetch(commentsUrl, { headers });
const existingComments = existingRes.ok ? await existingRes.json() : [];
const prev = Array.isArray(existingComments)
  ? existingComments.find(c => typeof c.body === 'string' && c.body.includes(marker))
  : null;

if (prev) {
  await fetch(`https://api.github.com/repos/${repo}/issues/comments/${prev.id}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ body }),
  });
} else {
  await fetch(commentsUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify({ body }),
  });
}

console.log('✅ Posted Gemini AI PR review comment.');
