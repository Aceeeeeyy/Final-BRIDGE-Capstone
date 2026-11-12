import OpenAI from 'openai';

let client;
function getClient() {
  if (!client) {
    if (!process.env.DEEPSEEK_API_KEY) {
      throw new Error('DEEPSEEK_API_KEY is not set in .env');
    }
    // DeepSeek exposes an OpenAI-compatible REST API, so the official
    // `openai` SDK works here too — just point it at DeepSeek's base URL.
    client = new OpenAI({
      apiKey: process.env.DEEPSEEK_API_KEY,
      baseURL: 'https://api.deepseek.com',
    });
  }
  return client;
}

/**
 * Sends a single user-turn prompt to DeepSeek and returns the plain text reply.
 * @param {string} prompt
 * @returns {Promise<string>}
 */
export async function generate(prompt) {
  const model = process.env.DEEPSEEK_MODEL ?? 'deepseek-chat';

  const completion = await getClient().chat.completions.create({
    model,
    // The prompt asks for ~750-900 words of markdown (roughly 1,500 tokens);
    // 1024 cut reports off mid-section, so leave generous headroom.
    max_tokens: 3000,
    messages: [{ role: 'user', content: prompt }],
  });

  return completion.choices[0]?.message?.content ?? '';
}

export const providerName = 'DeepSeek';
export const defaultModel = process.env.DEEPSEEK_MODEL ?? 'deepseek-chat';
