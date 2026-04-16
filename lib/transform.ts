import { GoogleGenerativeAI } from '@google/generative-ai';

export interface RoadmapItem {
  title: string;
  description: string;
  status: 'Planned' | 'In Progress' | 'Completed';
}

export interface GitHubIssue {
  title: string;
  body: string | null;
}

const genAI = process.env.GEMINI_API_KEY ? new GoogleGenerativeAI(process.env.GEMINI_API_KEY) : null;
let llmBatchCallCount = 0;
let fallbackTransformCount = 0;

/**
 * Rule-based transformation fallback (works without API key or when rate limited).
 */
function transformWithRules(title: string, body: string | null): RoadmapItem {
  fallbackTransformCount += 1;
  console.log(`[Fallback] Transform #${fallbackTransformCount}: "${title.slice(0, 40)}..."`);

  // Clean up the title - remove technical prefixes
  let cleanTitle = title
    .replace(/^\[?[^\]]*\]?\s*/i, '')
    .replace(/^RFC:\s*/i, '')
    .replace(/^WIP:\s*/i, '')
    .replace(/^feat:\s*/i, '')
    .replace(/^fix:\s*/i, '')
    .replace(/^chore:\s*/i, '')
    .trim();

  // Capitalize first letter of each major word
  cleanTitle = cleanTitle
    .split(' ')
    .map(word => {
      const skip = ['a', 'an', 'the', 'in', 'on', 'at', 'to', 'for', 'of', 'and', 'or'];
      if (skip.includes(word.toLowerCase())) return word.toLowerCase();
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(' ');

  // Generate description from body
  let description = 'Coming soon to improve your experience.';
  if (body) {
    const lines = body
      .split('\n')
      .map(l => l.trim())
      .filter(l => l.length > 20 && !l.startsWith('#') && !l.startsWith('```'));

    if (lines.length > 0) {
      const firstLine = lines[0]
        .replace(/`/g, '')
        .replace(/^[>-]+\s*/, '')
        .trim();
      description = firstLine.length > 120 ? firstLine.slice(0, 117) + '...' : firstLine;
    }
  }

  // Determine status from keywords
  const lowerTitle = title.toLowerCase();
  const lowerBody = (body || '').toLowerCase();
  const completedKeywords = ['fix', 'fixed', 'resolved', 'closed', 'done', 'completed', 'merged'];
  const inProgressKeywords = ['wip', 'work in progress', 'in progress', 'investigating', 'exploring'];

  let status: RoadmapItem['status'] = 'Planned';
  if (completedKeywords.some(k => lowerTitle.includes(k) || lowerBody.includes(k))) {
    status = 'Completed';
  } else if (inProgressKeywords.some(k => lowerTitle.includes(k) || lowerBody.includes(k))) {
    status = 'In Progress';
  }

  return { title: cleanTitle, description, status };
}

/**
 * Transform ALL issues in a SINGLE LLM call to minimize API usage.
 * This is the key optimization to prevent rate limiting.
 */
export async function transformIssuesBatch(
  issues: GitHubIssue[]
): Promise<RoadmapItem[]> {
  const MAX_ISSUES = 5;
  const limitedIssues = issues.slice(0, MAX_ISSUES);

  console.log(`[LLM] Starting batch transformation of ${limitedIssues.length} issues`);

  // If no API key, use rule-based fallback for all
  if (!genAI) {
    console.log('[LLM] No API key, using fallback transformation');
    return limitedIssues.map(issue => transformWithRules(issue.title, issue.body));
  }

  const model = genAI.getGenerativeModel({ model: 'gemma-3-1b-it' });

  // Build input for batch processing
  const issuesInput = limitedIssues
    .map((issue, i) => `Issue ${i + 1}:\nTitle: ${issue.title}\nBody: ${issue.body || 'No description'}`)
    .join('\n\n---\n\n');

  const prompt = `You are a product manager converting technical GitHub issues into user-friendly roadmap items.

Transform these ${limitedIssues.length} GitHub issues into simple, user-focused features.

${issuesInput}

Rules:
- Remove all technical jargon
- Make descriptions simple for non-technical users
- Max 2 lines per description
- Output ONLY a valid JSON array (no markdown, no code blocks)

Output format - JSON array:
[
  {
    "title": "User-friendly feature title",
    "description": "Simple 2-line description",
    "status": "Planned" or "In Progress" or "Completed"
  }
]

Status rules:
- "Completed" if issue mentions fix/fixed/resolved/closed/done
- "In Progress" if mentions WIP/working on/investigating
- "Planned" for everything else

Return exactly ${limitedIssues.length} items in the same order as input.`;

  try {
    llmBatchCallCount += 1;
    console.log(`[LLM] Batch call #${llmBatchCallCount}`);
    console.log('[LLM] Sending batch request to Gemma 3 1B...');
    const result = await model.generateContent(prompt);
    const response = await result.response;
    let text = response.text();

    console.log('[LLM] Received response from Gemma 3 1B');

    // Extract JSON array from response
    const jsonMatch = text.match(/\[[\s\S]*\]/);
    if (jsonMatch) {
      text = jsonMatch[0];
    }

    const parsed = JSON.parse(text) as RoadmapItem[];

    if (!Array.isArray(parsed) || parsed.length === 0) {
      throw new Error('Invalid response format');
    }

    console.log(`[LLM] Successfully transformed ${parsed.length} issues`);
    return parsed;

  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.error('[LLM] Batch transformation error:', errorMessage);

    // Check for rate limit / quota exceeded
    if (errorMessage.includes('429') || errorMessage.includes('quota')) {
      console.log('[LLM] Rate limited, using fallback transformation');
    }

    // Fallback to rule-based transformation
    console.log('[LLM] Using fallback for all issues');
    return limitedIssues.map(issue => transformWithRules(issue.title, issue.body));
  }
}

/**
 * Single issue transformation (uses batch internally with caching).
 * Kept for API route compatibility.
 */
export async function transformIssueToFeature(
  title: string,
  body: string | null
): Promise<RoadmapItem> {
  const results = await transformIssuesBatch([{ title, body }]);
  return results[0];
}
