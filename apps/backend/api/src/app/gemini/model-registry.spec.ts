import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { sanitizeVoice } from '../agents/agent-settings';
import { fakeConfig } from '../testing/fixtures';
import { GeminiService } from './gemini.service';
import { buildModelRegistry, DEFAULT_LIVE_MODELS, DEFAULT_TEXT_MODELS, PREBUILT_VOICES } from './model-registry';

describe('buildModelRegistry', () => {
  it('uses the built-in lists and their first entries as defaults', () => {
    const registry = buildModelRegistry({ textOverride: [], liveOverride: [] });
    expect(registry.text).toBe(DEFAULT_TEXT_MODELS);
    expect(registry.live).toBe(DEFAULT_LIVE_MODELS);
    expect(registry.defaultTextModel).toBe(DEFAULT_TEXT_MODELS[0].id);
  });

  it('applies env overrides, keeping known metadata and describing unknown ids generically', () => {
    const known = DEFAULT_TEXT_MODELS[1].id;
    const registry = buildModelRegistry({ textOverride: [known, 'gemini-future-x'], liveOverride: [], defaultText: 'gemini-future-x' });
    expect(registry.text.map((m) => m.id)).toEqual([known, 'gemini-future-x']);
    expect(registry.text[0]).toBe(DEFAULT_TEXT_MODELS[1]);
    expect(registry.defaultTextModel).toBe('gemini-future-x');
  });

  it('ignores a default that is not in the list', () => {
    const registry = buildModelRegistry({ textOverride: [], liveOverride: [], defaultText: 'not-allowed' });
    expect(registry.defaultTextModel).toBe(DEFAULT_TEXT_MODELS[0].id);
  });
});

describe('GeminiService model validation', () => {
  const gemini = new GeminiService(fakeConfig());

  it('accepts allowed models and rejects arbitrary ids', () => {
    expect(gemini.assertTextModel(DEFAULT_TEXT_MODELS[0].id).id).toBe(DEFAULT_TEXT_MODELS[0].id);
    expect(() => gemini.assertTextModel('gpt-4o')).toThrow(BadRequestException);
    expect(() => gemini.assertTextModel('models/../../secret')).toThrow(BadRequestException);
  });

  it('falls back to the default model at runtime when a stored model was retired', () => {
    expect(gemini.resolveTextModel('retired-model').id).toBe(gemini.registry.defaultTextModel);
  });

  it('only sends sampling and thinking options the model supports', () => {
    const model = { ...DEFAULT_TEXT_MODELS[0], supportsSampling: false, thinkingLevels: ['LOW' as const] };
    const config = gemini.buildTextConfig(
      { model: model.id, systemInstruction: 'x', contents: [], temperature: 0.9, thinkingLevel: 'HIGH', maxOutputTokens: 256 },
      model,
    );
    expect(config.temperature).toBeUndefined();
    expect(config.thinkingConfig).toBeUndefined();
    expect(config.maxOutputTokens).toBe(256);

    const sampling = { ...model, supportsSampling: true };
    const withSampling = gemini.buildTextConfig(
      { model: model.id, systemInstruction: 'x', contents: [], temperature: 0.4, thinkingLevel: 'LOW' },
      sampling,
    );
    expect(withSampling.temperature).toBe(0.4);
    expect(withSampling.thinkingConfig).toEqual({ thinkingLevel: 'LOW' });
  });
});

describe('sanitizeVoice', () => {
  const registry = buildModelRegistry({ textOverride: [], liveOverride: [] });

  it('replaces unknown voices and models with safe defaults', () => {
    const voice = sanitizeVoice(
      { enabled: true, voiceName: 'NotAVoice', liveModel: 'arbitrary-model', maxSessionMinutes: 999 },
      registry,
    );
    expect(voice.enabled).toBe(true);
    expect(voice.voiceName).toBe('Zephyr');
    expect(voice.liveModel).toBe(registry.defaultLiveModel);
    expect(voice.maxSessionMinutes).toBe(15);
  });

  it('keeps emotion awareness off unless it is explicitly turned on', () => {
    expect(sanitizeVoice({}, registry).emotionAware).toBe(false);
    expect(sanitizeVoice({ emotionAware: 'yes' }, registry).emotionAware).toBe(false);
    expect(sanitizeVoice({ emotionAware: true }, registry).emotionAware).toBe(true);
  });
});

describe('prebuilt voices', () => {
  it('lists the 30 voices, each with a gender and a style', () => {
    expect(PREBUILT_VOICES).toHaveLength(30);
    for (const voice of PREBUILT_VOICES) {
      expect(['Female', 'Male']).toContain(voice.gender);
      expect(voice.style).toBeTruthy();
    }
    expect(PREBUILT_VOICES.find((v) => v.name === 'Zephyr')?.gender).toBe('Female');
    expect(PREBUILT_VOICES.find((v) => v.name === 'Puck')?.gender).toBe('Male');
  });
});

describe('live model capabilities', () => {
  it('starts new agents on the voice model with cached input, and keeps the one existing agents use', () => {
    const { live, defaultLiveModel } = buildModelRegistry({ textOverride: [], liveOverride: [] });
    expect(defaultLiveModel).toBe('gemini-live-1');
    expect(live.map((m) => m.id)).toContain('gemini-4-live');
    expect(live.filter((m) => m.exactTokenCounts).map((m) => m.id)).toEqual(['gemini-live-1']);
  });

  it('marks only Gemini 2.5 Flash Live as supporting native emotion-aware dialog', () => {
    const supporting = DEFAULT_LIVE_MODELS.filter((m) => m.supportsAffectiveDialog).map((m) => m.id);
    expect(supporting).toEqual(['gemini-2.5-flash-native-audio-preview-12-2025']);
  });
});
