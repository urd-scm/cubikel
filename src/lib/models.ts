/** How an agent's model, `provider,family,version`, is said and which sign it has. */

/** Words that people do not write with only their first letter as a capital. */
const WRITTEN: Record<string, string> = {
	ai21: 'AI21',
	bytedance: 'ByteDance',
	chatglm: 'ChatGLM',
	chatgpt: 'ChatGPT',
	deepseek: 'DeepSeek',
	glm: 'GLM',
	gpt: 'GPT',
	ibm: 'IBM',
	minimax: 'MiniMax',
	nvidia: 'NVIDIA',
	openai: 'OpenAI',
	xai: 'xAI',
	zai: 'Z.ai'
};

/** The signs in `assets/models.svg`, each with the words that name it. */
const SIGNS: Record<string, string[]> = {
	ai21: ['ai21', 'jamba'],
	baidu: ['baidu'],
	bytedance: ['bytedance'],
	chatglm: ['chatglm'],
	claude: ['claude', 'anthropic'],
	cohere: ['cohere', 'command'],
	cursor: ['cursor'],
	deepseek: ['deepseek'],
	doubao: ['doubao', 'seed'],
	gemini: ['gemini'],
	gemma: ['gemma'],
	google: ['google'],
	grok: ['grok'],
	hunyuan: ['hunyuan', 'tencent'],
	ibm: ['ibm', 'granite'],
	inception: ['inception'],
	inflection: ['inflection'],
	kimi: ['kimi'],
	liquid: ['liquid'],
	meta: ['meta', 'llama'],
	microsoft: ['microsoft', 'phi'],
	minimax: ['minimax'],
	mistral: ['mistral', 'mistralai', 'codestral', 'devstral', 'magistral'],
	moonshot: ['moonshot', 'moonshotai'],
	nova: ['nova', 'amazon'],
	nvidia: ['nvidia', 'nemotron'],
	openai: ['openai', 'gpt', 'chatgpt', 'codex'],
	perplexity: ['perplexity', 'sonar'],
	qwen: ['qwen', 'alibaba'],
	stepfun: ['stepfun'],
	upstage: ['upstage', 'solar'],
	wenxin: ['wenxin', 'ernie'],
	xai: ['xai'],
	xiaomimimo: ['xiaomi', 'mimo', 'xiaomimimo'],
	yi: ['yi', '01'],
	zai: ['zai', 'glm'],
	zhipu: ['zhipu', 'zhipuai']
};
const SIGN_OF = new Map(
	Object.entries(SIGNS).flatMap(([sign, words]) => words.map((word) => [word, sign] as const))
);

const wordsOf = (part = '') => part.toLowerCase().split(/[^a-z0-9]+/);

/** A model as people say it: `Claude Opus 5.6`. */
export function modelName(model: string): string {
	return model
		.split(',')
		.map((part) => part.trim())
		.map((part) => WRITTEN[part.toLowerCase()] ?? part.charAt(0).toUpperCase() + part.slice(1))
		.join(' ');
}

/** The sign of a model, of its family before its provider; null if it has none here. */
export function modelSign(model: string): string | null {
	const [provider, family] = model.split(',');
	for (const word of [...wordsOf(family), ...wordsOf(provider)]) {
		const sign = SIGN_OF.get(word);
		if (sign) return sign;
	}
	return null;
}
