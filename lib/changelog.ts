import { GoogleGenerativeAI } from '@google/generative-ai';

export type ChangelogIssue = {
  title: string;
  body: string | null;
  state: 'open' | 'closed';
  state_reason?: 'completed' | 'not_planned' | 'reopened' | null;
  number: number;
  labels?: Array<{ name: string }>;
};

export type EnhancedIssueDisplay = {
  number: number;
  title: string;
  description: string;
};

export type ChangelogEntry = {
  issue: string;
  title: string;
  description: string;
  category: 'Integrations' | 'Beta Feature' | 'New Feature' | 'Bug Fixes' | 'Improvements';
};

export type ChangelogResult = {
  changelog: ChangelogEntry[];
};

export type ChangelogTone = 'creative' | 'casual' | 'professional';
export type ChangelogType = 'announcement' | 'bulletin';
export type ChangelogLanguage = 'English' | 'Tamil';

const genAI = process.env.GEMINI_API_KEY ? new GoogleGenerativeAI(process.env.GEMINI_API_KEY) : null;

const BANNED_RELEASE_PHRASES = [
  'need to',
  'working on',
  'fix this issue',
];

const CATEGORY_OPTIONS = new Set([
  'Integrations',
  'Beta Feature',
  'New Feature',
  'Bug Fixes',
  'Improvements',
]);

const LLM_REQUEST_TIMEOUT_MS = 25_000;

function trimIssueBody(body: string | null): string {
  if (!body) {
    return '';
  }

  const text = body
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/#{1,6}\s+/g, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\*(.+?)\*/g, '$1')
    .replace(/`(.+?)`/g, '$1')
    .replace(/```[\s\S]*?```/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('http'))
    .join(' ')
    .trim();

  return text.substring(0, 180).trim();
}

function hasBannedPhrase(text: string): boolean {
  const normalized = text.toLowerCase();
  return BANNED_RELEASE_PHRASES.some((phrase) => normalized.includes(phrase));
}

function sanitizeEntries(values: unknown): ChangelogEntry[] {
  if (!Array.isArray(values)) {
    return [];
  }

  const sanitized: ChangelogEntry[] = [];

  for (const value of values) {
    if (
      typeof value === 'object' &&
      value !== null &&
      'issue' in value &&
      'title' in value &&
      'description' in value &&
      'category' in value
    ) {
      const entry = value as ChangelogEntry;
      if (
        typeof entry.issue === 'string' &&
        typeof entry.title === 'string' &&
        typeof entry.description === 'string' &&
        typeof entry.category === 'string' &&
        CATEGORY_OPTIONS.has(entry.category)
      ) {
        sanitized.push(entry);
      }
    }
  }

  return sanitized;
}

function countItems(result: ChangelogResult): number {
  return result.changelog.length;
}

function parseIssueNumber(issueRef: string): number | null {
  const match = issueRef.match(/(\d+)/);
  if (!match) {
    return null;
  }

  const parsed = Number.parseInt(match[1], 10);
  return Number.isNaN(parsed) ? null : parsed;
}

function titleWordCount(title: string): number {
  return title
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

function isEntryValid(issue: ChangelogIssue, entry: ChangelogEntry): boolean {
  const source = `${issue.title} ${issue.body || ''}`.trim();

  if (!entry.issue || !entry.title || !entry.description) {
    return false;
  }

  if (parseIssueNumber(entry.issue) !== issue.number) {
    return false;
  }

  if (titleWordCount(entry.title) < 2 || titleWordCount(entry.title) > 12) {
    return false;
  }

  if (entry.description.trim().length < 24 || entry.description.trim().length > 900) {
    return false;
  }

  if (!CATEGORY_OPTIONS.has(entry.category)) {
    return false;
  }

  if (isTextTooSimilar(issue.title, entry.title)) {
    return false;
  }

  if (isTextTooSimilar(source, entry.description)) {
    return false;
  }

  if (hasBannedPhrase(entry.description)) {
    return false;
  }

  return true;
}

function hasRepetitiveOutput(entries: ChangelogEntry[]): boolean {
  if (entries.length < 2) {
    return false;
  }

  const openings = entries.map((entry) =>
    entry.description
      .toLowerCase()
      .split(/\s+/)
      .slice(0, 2)
      .join(' ')
  );

  return new Set(openings).size < Math.ceil(entries.length / 2);
}

function parseJsonObject(text: string): unknown {
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  const payload = jsonMatch ? jsonMatch[0] : text;
  return JSON.parse(payload);
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timeoutId = setTimeout(() => {
      reject(new Error(`${label} timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    promise
      .then((value) => {
        clearTimeout(timeoutId);
        resolve(value);
      })
      .catch((error) => {
        clearTimeout(timeoutId);
        reject(error);
      });
  });
}

function buildSingleIssuePrompt(
  issue: ChangelogIssue,
  tone: ChangelogTone,
  type: ChangelogType,
  language: ChangelogLanguage
): string {
  const labelNames = (issue.labels || []).map((label) => label.name).join(', ') || 'none';
  const stateReason = issue.state_reason || 'null';

  return `You are a product release writer.

Create exactly one clean changelog entry from this GitHub issue.

Style settings:
- Tone: ${tone}
- Type: ${type}
- Language: ${language}

Issue data:
- number: ${issue.number}
- title: ${issue.title}
- body: ${issue.body || 'No description'}
- state: ${issue.state}
- state_reason: ${stateReason}
- labels: ${labelNames}

Rules:
- Rewrite title and description in user-facing product language
- Do not copy issue text directly
- Keep category to one of: Integrations, Beta Feature, New Feature, Bug Fixes, Improvements
- Match the output to the selected tone, type, and language

Return valid JSON only:
{
  "issue": "#${issue.number}",
  "title": "...",
  "description": "...",
  "category": "Improvements"
}`;
}

async function generateChangelogPerIssue(
  model: ReturnType<GoogleGenerativeAI['getGenerativeModel']>,
  issues: ChangelogIssue[],
  tone: ChangelogTone,
  type: ChangelogType,
  language: ChangelogLanguage
): Promise<ChangelogResult> {
  const settledEntries = await Promise.allSettled(
    issues.map(async (issue) => {
      const singlePrompt = buildSingleIssuePrompt(issue, tone, type, language);
      const llmResult = await withTimeout(
        model.generateContent(singlePrompt),
        LLM_REQUEST_TIMEOUT_MS,
        `Changelog entry #${issue.number}`
      );
      const response = await llmResult.response;
      const parsed = parseJsonObject(response.text()) as Partial<ChangelogEntry>;

      const normalized = sanitizeEntries([
        {
          issue: parsed.issue,
          title: parsed.title,
          description: parsed.description,
          category: parsed.category,
        },
      ]);

      if (normalized.length !== 1 || !isEntryValid(issue, normalized[0])) {
        throw new Error(`Single-issue generation validation failed for #${issue.number}`);
      }

      return normalized[0];
    })
  );

  const changelog = settledEntries.flatMap((settled, index) => {
    if (settled.status === 'fulfilled') {
      return [settled.value];
    }

    const reason = settled.reason instanceof Error ? settled.reason.message : String(settled.reason);
    throw new Error(`Single-issue generation failed for #${issues[index].number}: ${reason}`);
  });

  return { changelog };
}

function buildChangelogPrompt(
  issuesInput: string,
  issueCount: number,
  retry: boolean,
  tone: ChangelogTone,
  type: ChangelogType,
  language: ChangelogLanguage
): string {
  const basePrompt = `You are a product release writer.

Convert GitHub issues into clean, user-facing release notes.

STYLE SETTINGS:

- Tone: ${tone}
- Type: ${type}
- Language: ${language}

---

STRICT RULE:

- DO NOT copy issue text
- DO NOT use templates
- DO NOT repeat patterns like "Improved X..."
- Each output must be uniquely written based on the issue meaning

---

INPUT:

Each issue contains:
- number
- title
- body
- state
- state_reason

---

OUTPUT REQUIREMENTS:

For each issue generate:

1. A rewritten TITLE
2. A rewritten DESCRIPTION

STYLE RULES:

- Write the title and description in ${language}
- Match the tone to ${tone}
- Present the output as ${type} style release notes
- Keep the wording natural for the selected style
- If language is Tamil, write the full title and description in Tamil
- If language is English, write the full title and description in English

---

TITLE RULES:

- Must NOT match issue title
- Must be 2–12 words
- Must describe WHAT changed
- Must be natural (not templated)
- Should read like a changelog headline users would actually read

---

DESCRIPTION RULES:

- Must NOT copy issue body
- Must be 2–4 sentences
- Must explain user benefit
- Must feel like real product release notes
- Must NOT follow fixed patterns
- Use clear narrative paragraphs (not bullet points)
- Keep tone confident, friendly, and product-facing

- Keep the language strictly ${language}

---

CLASSIFICATION RULES:

- Each changelog item must include exactly one category from:
  - Integrations
  - Beta Feature
  - New Feature
  - Bug Fixes
  - Improvements
- Choose the best matching category based on issue meaning

---

CATEGORY RULES:

- Assign exactly one category per item from this list only:
  - Integrations
  - Beta Feature
  - New Feature
  - Bug Fixes
  - Improvements

---

STATE HANDLING (INTERNAL ONLY):

- open → upcoming improvement tone
- closed + completed → finished update tone
- closed + not_planned → decision explanation tone

⚠️ DO NOT expose state in output

---

OUTPUT FORMAT:

{
  "changelog": [
    {
      "issue": "#1",
      "title": "Target updates for the right audience",
      "description": "Release updates now reach the users who actually need them. Teams can target announcements by customer segment for clearer communication.",
      "category": "Improvements"
    },
    {
      "issue": "#3",
      "title": "Smoother sign-in experience across devices",
      "description": "The sign-in flow has been refined to reduce friction from the first interaction. Users now experience clearer steps and faster transitions.",
      "category": "Improvements"
    }
  ]
}

---

VALIDATION:

- Every output must be unique
- No repeated sentence structures
- No template-based writing
- If output looks repetitive → regenerate
- Output MUST include category for every item`;

  const retryInstruction = retry
    ? `\n\nRETRY INSTRUCTION:\nPrevious output was repetitive or too similar to input. Rewrite every entry with new structure and wording.`
    : '';

  return `${basePrompt}\n\nISSUES TO TRANSFORM:\n${issuesInput}${retryInstruction}\n\nReturn exactly ${issueCount} changelog items.`;
}

export async function generateChangelog(
  issues: ChangelogIssue[],
  tone: ChangelogTone,
  type: ChangelogType,
  language: ChangelogLanguage
): Promise<ChangelogResult> {
  const limitedIssues = issues.slice(0, 10);

  if (limitedIssues.length === 0) {
    return { changelog: [] };
  }

  if (!genAI) {
    throw new Error('Missing GEMINI_API_KEY for changelog generation');
  }

  const model = genAI.getGenerativeModel({ model: 'gemma-3-1b-it' });
  const issuesInput = limitedIssues
    .map((issue) => {
      const labelNames = (issue.labels || []).map((label) => label.name).join(', ') || 'none';
      const stateReason = issue.state_reason || 'null';
      return `Issue #${issue.number}:\nTitle: ${issue.title}\nBody: ${issue.body || 'No description'}\nState: ${issue.state}\nState Reason: ${stateReason}\nLabels: ${labelNames}`;
    })
    .join('\n\n---\n\n');

  let bestEffortResult: ChangelogResult | null = null;

  try {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        const prompt = buildChangelogPrompt(issuesInput, limitedIssues.length, attempt > 0, tone, type, language);
        const llmResult = await withTimeout(
          model.generateContent(prompt),
          LLM_REQUEST_TIMEOUT_MS,
          'Batch changelog generation'
        );
        const response = await llmResult.response;
        const text = response.text();

        const parsed = parseJsonObject(text) as Partial<ChangelogResult>;
        const result: ChangelogResult = {
          changelog: sanitizeEntries(parsed.changelog),
        };

        const outputCount = countItems(result);
        if (outputCount === 0) {
          continue;
        }

        const entriesByIssueNumber = new Map<number, ChangelogEntry>();
        for (const entry of result.changelog) {
          const issueNumber = parseIssueNumber(entry.issue);
          if (issueNumber !== null && !entriesByIssueNumber.has(issueNumber)) {
            entriesByIssueNumber.set(issueNumber, entry);
          }
        }

        const orderedEntries = limitedIssues
          .map((issue) => entriesByIssueNumber.get(issue.number))
          .filter((entry): entry is ChangelogEntry => Boolean(entry));

        if (orderedEntries.length > 0) {
          bestEffortResult = { changelog: orderedEntries };
        }

        const hasInvalidEntries = limitedIssues.some((issue) => {
          const entry = entriesByIssueNumber.get(issue.number);
          return !entry || !isEntryValid(issue, entry);
        });

        if (outputCount !== limitedIssues.length || hasInvalidEntries || hasRepetitiveOutput(result.changelog)) {
          continue;
        }

        return {
          changelog: limitedIssues.map((issue) => entriesByIssueNumber.get(issue.number) as ChangelogEntry),
        };
      } catch (attemptError) {
        const attemptMessage = attemptError instanceof Error ? attemptError.message : String(attemptError);
        console.warn(`[Changelog] Attempt ${attempt + 1} failed: ${attemptMessage}`);
        continue;
      }
    }

    if (bestEffortResult && bestEffortResult.changelog.length > 0) {
      const entriesByIssueNumber = new Map<number, ChangelogEntry>();
      for (const entry of bestEffortResult.changelog) {
        const issueNumber = parseIssueNumber(entry.issue);
        if (issueNumber !== null) {
          entriesByIssueNumber.set(issueNumber, entry);
        }
      }

      const missingIssues = limitedIssues.filter((issue) => !entriesByIssueNumber.has(issue.number));
      if (missingIssues.length === 0) {
        return bestEffortResult;
      }

      const repaired = await generateChangelogPerIssue(model, missingIssues, tone, type, language);
      for (const entry of repaired.changelog) {
        const issueNumber = parseIssueNumber(entry.issue);
        if (issueNumber !== null) {
          entriesByIssueNumber.set(issueNumber, entry);
        }
      }

      const merged = limitedIssues
        .map((issue) => entriesByIssueNumber.get(issue.number))
        .filter((entry): entry is ChangelogEntry => Boolean(entry));

      if (merged.length === limitedIssues.length) {
        return { changelog: merged };
      }
    }

    // Reliability fallback: generate each entry individually via LLM.
    return await generateChangelogPerIssue(model, limitedIssues, tone, type, language);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Changelog generation failed: ${message}`);
  }
}

function fallbackEnhanceDisplay(issues: ChangelogIssue[]): EnhancedIssueDisplay[] {
  return issues.map((issue) => ({
    number: issue.number,
    title: issue.title.trim() || `Issue #${issue.number}`,
    description: trimIssueBody(issue.body),
  }));
}

function isTextTooSimilar(original: string, rewritten: string): boolean {
  const normalize = (text: string) =>
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, '')
      .split(/\s+/)
      .filter((w) => w.length > 3)
      .join(' ');

  const origWords = new Set(normalize(original).split(' '));
  const rewriteWords = normalize(rewritten).split(' ');

  if (origWords.size === 0 || rewriteWords.length === 0) return false;

  const matchCount = rewriteWords.filter((w) => origWords.has(w)).length;
  const similarity = matchCount / Math.max(origWords.size, rewriteWords.length);

  return similarity > 0.85;
}

function sanitizeEnhancedDisplay(
  values: unknown,
  originalIssues: ChangelogIssue[]
): EnhancedIssueDisplay[] {
  if (!Array.isArray(values)) {
    return [];
  }

  const sanitized: EnhancedIssueDisplay[] = [];

  for (const value of values) {
    if (
      typeof value === 'object' &&
      value !== null &&
      'number' in value &&
      'title' in value &&
      'description' in value
    ) {
      const display = value as EnhancedIssueDisplay;
      if (
        typeof display.number === 'number' &&
        typeof display.title === 'string' &&
        typeof display.description === 'string' &&
        display.title.trim().length > 0 &&
        display.description.trim().length > 0
      ) {
        // Find the original issue to check for copying
        const originalIssue = originalIssues.find((i) => i.number === display.number);
        if (originalIssue) {
          // Check if title is too similar to original
          if (isTextTooSimilar(originalIssue.title, display.title)) {
            console.warn(
              `[IssueDisplay] Title too similar for #${display.number}, using fallback title`
            );
            display.title = originalIssue.title.trim() || `Issue #${display.number}`;
          }
        }
        sanitized.push(display);
      }
    }
  }

  return sanitized;
}

export async function enhanceIssuesForDisplay(issues: ChangelogIssue[]): Promise<EnhancedIssueDisplay[]> {
  const limitedIssues = issues.slice(0, 10);

  if (limitedIssues.length === 0) {
    return [];
  }

  if (!genAI) {
    console.log('[IssueDisplay] No API key, using fallback');
    return fallbackEnhanceDisplay(limitedIssues);
  }

  const model = genAI.getGenerativeModel({ model: 'gemma-3-1b-it' });
  const issuesInput = limitedIssues
    .map((issue) => {
      const labelNames = (issue.labels || []).map((label) => label.name).join(', ') || 'none';
      const stateReason = issue.state_reason || 'null';
      return `Issue #${issue.number}:\nOriginal Title: ${issue.title}\nBody: ${issue.body || 'No description'}\nState: ${issue.state}\nState Reason: ${stateReason}\nLabels: ${labelNames}`;
    })
    .join('\n\n---\n\n');

  const prompt = `You are a product UX writer. Your job is to rewrite GitHub issues into clean, user-friendly display content.

CRITICAL RULES:
1. DO NOT copy original text - ALWAYS rewrite
2. ALWAYS rewrite title to sound like a feature or improvement
3. Make it clearer and more professional
4. Make it concise and readable
5. Description must explain intent, not repeat text
6. Output count MUST equal input count (${limitedIssues.length} issues = ${limitedIssues.length} entries)

TRANSFORMATION EXAMPLES:
Bad: "Login looks boring"
Good: "Improve login UI for better user experience"

DESCRIPTION RULES:
- Max 2 lines (100 characters)
- Explain purpose clearly
- No raw GitHub phrasing
- If no body: use "Tracked in GitHub issue"

PROVIDED ISSUES:
${issuesInput}

RETURN EXACTLY this JSON (valid JSON only, no markdown, no code blocks):
{
  "issues": [
    {
      "number": 12,
      "title": "Improved, user-friendly title",
      "description": "Clear 1-2 sentence explanation of what this improves"
    }
  ]
}

CRITICAL: Output MUST be rewritten. No sentence should match input directly. If output is too similar, rewrite again.`;

  try {
    const llmResult = await model.generateContent(prompt);
    const response = await llmResult.response;
    let text = response.text();

    // Extract JSON from response
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      text = jsonMatch[0];
    }

    const parsed = JSON.parse(text) as { issues?: unknown };
    const enhancedList = sanitizeEnhancedDisplay(parsed.issues, limitedIssues);

    // Validate output count matches input count
    if (enhancedList.length !== limitedIssues.length) {
      console.error(
        `[IssueDisplay] Count mismatch: expected ${limitedIssues.length}, got ${enhancedList.length}. Using fallback.`
      );
      return fallbackEnhanceDisplay(limitedIssues);
    }

    return enhancedList;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[IssueDisplay] LLM error:', message, '. Using fallback.');
    return fallbackEnhanceDisplay(limitedIssues);
  }
}
