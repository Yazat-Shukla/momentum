import type {
  LeetCodeProblemMetadata,
  ProblemCategory,
} from '../types';

const API_BASE = (import.meta.env.VITE_LEETCODE_API_URL || 'http://127.0.0.1:8000').replace(/\/$/, '');

export async function fetchProblemMetadata(value: string): Promise<LeetCodeProblemMetadata> {
  const endpoint = new URL(`${API_BASE}/api/problems/meta`);

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 25_000);
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: value.trim() }),
      signal: controller.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error('Problem details lookup timed out. Try again later.');
    }
    throw new Error('Cannot reach Momentum’s local API. Start it with: npm run leetcode-api');
  } finally {
    window.clearTimeout(timeout);
  }

  const body = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    const detail = body.detail && typeof body.detail === 'object'
      ? body.detail as Record<string, unknown>
      : {};
    const code = typeof detail.code === 'string' ? detail.code : '';
    const message = typeof detail.message === 'string' ? detail.message : '';

    if (response.status === 404 || code === 'problem_not_found') {
      throw new Error('No LeetCode problem was found for that URL or slug.');
    }
    if (response.status === 400 || code === 'bad_slug') {
      throw new Error(message || 'Enter a valid LeetCode problem URL or slug.');
    }
    throw new Error(message || `LeetCode metadata lookup failed (HTTP ${response.status}).`);
  }

  const metadata = body as Partial<LeetCodeProblemMetadata>;
  if (
    typeof metadata.title !== 'string'
    || typeof metadata.titleSlug !== 'string'
    || !['Easy', 'Medium', 'Hard'].includes(metadata.difficulty ?? '')
    || !Array.isArray(metadata.topicTags)
  ) {
    throw new Error('LeetCode returned incomplete problem metadata.');
  }

  return {
    questionFrontendId: String(metadata.questionFrontendId ?? ''),
    title: metadata.title,
    titleSlug: metadata.titleSlug,
    difficulty: metadata.difficulty as LeetCodeProblemMetadata['difficulty'],
    topicTags: metadata.topicTags.filter(
      (tag): tag is { name: string; slug: string } =>
        !!tag
        && typeof tag === 'object'
        && typeof (tag as { name?: unknown }).name === 'string'
        && typeof (tag as { slug?: unknown }).slug === 'string',
    ),
    isPaidOnly: Boolean(metadata.isPaidOnly),
  };
}

/** Database and Shell tags take precedence; other tagged problems are DSA. */
export function suggestProblemCategory(
  tags: LeetCodeProblemMetadata['topicTags'],
): ProblemCategory {
  const slugs = tags.map((tag) => tag.slug.toLowerCase());
  if (slugs.includes('database')) return 'Database / SQL';
  if (slugs.includes('shell')) return 'Shell';
  return tags.length > 0 ? 'DSA' : 'Other';
}
