import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { modelName, modelSign } from './models';

describe('modelName', () => {
	it('says a model as people do', () => {
		expect(modelName('claude,opus,5.6')).toBe('Claude Opus 5.6');
		expect(modelName('openai,gpt,5')).toBe('OpenAI GPT 5');
		expect(modelName('large')).toBe('Large');
	});
});

describe('modelSign', () => {
	it('is of the family, or else of the provider', () => {
		expect(modelSign('claude,opus,5.6')).toBe('claude');
		expect(modelSign('Anthropic,Claude-Opus,5.6')).toBe('claude');
		expect(modelSign('google,gemini,3')).toBe('gemini');
		expect(modelSign('google,other,1')).toBe('google');
		expect(modelSign('gpt-5')).toBe('openai');
	});
	it('is none for a model it does not know, whatever its words', () => {
		expect(modelSign('acme,large,2.1')).toBeNull();
		expect(modelSign('constructor,__proto__,1')).toBeNull();
		expect(modelSign('')).toBeNull();
	});
	it('is one of the drawings, and each drawing is of a model', () => {
		const drawn = readFileSync('src/lib/assets/models.svg', 'utf8').matchAll(/<symbol id="(.*?)"/g);
		for (const [, id] of drawn) expect(modelSign(`${id},x,1`)).toBe(id);
	});
});
