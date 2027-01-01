import '@angular/compiler';
import { AgentSetup, setupTasks, type SetupApis } from './agent-setup';

describe('AgentSetup', () => {
  it('does everything in order and reports each step', async () => {
    const seen: string[] = [];
    const setup = new AgentSetup([
      { label: 'Knowledge', run: async () => seen.push('knowledge') },
      { label: 'cv.pdf', run: async () => seen.push('cv') },
    ]);
    expect(await setup.run()).toBe(true);
    expect(seen).toEqual(['knowledge', 'cv']);
    expect(setup.items().map((i) => i.status)).toEqual(['done', 'done']);
  });

  it('carries on after a failure, and a second try repeats only what failed', async () => {
    const seen: string[] = [];
    let broken = true;
    const setup = new AgentSetup([
      {
        label: 'cv.pdf',
        run: async () => {
          seen.push('cv');
          if (broken) throw new Error('Too slow');
        },
      },
      { label: 'Slack', run: async () => seen.push('slack') },
    ]);
    expect(await setup.run()).toBe(false);
    expect(setup.items()).toEqual([
      { label: 'cv.pdf', status: 'failed', error: 'Too slow' },
      { label: 'Slack', status: 'done', error: null },
    ]);
    expect(setup.failed()).toBe(1);
    broken = false;
    expect(await setup.run()).toBe(true);
    expect(seen).toEqual(['cv', 'slack', 'cv']);
  });
});

describe('setupTasks', () => {
  const calls: unknown[][] = [];
  const note = (name: string) => async (...args: unknown[]) => calls.push([name, ...args]);
  const apis: SetupApis = { addText: note('text'), uploadFile: note('file'), addIntegration: note('integration') };
  const cv = { name: 'cv.pdf', size: 5 } as File;

  beforeEach(() => (calls.length = 0));

  it('saves the knowledge, the documents and the integrations to the new agent', async () => {
    const tasks = setupTasks('a1', {
      knowledge: ' We open at 9. ',
      documents: [
        { id: '1', name: 'cv.pdf', file: cv },
        { id: '2', name: 'Prices', content: 'Logo: 5000' },
      ],
      integrations: [{ provider: 'slack', name: 'Slack', whenToUse: 'Always', enabled: true, settings: { webhookUrl: 'https://x' } }],
    }, apis);
    expect(tasks.map((t) => t.label)).toEqual(['Knowledge', 'cv.pdf', 'Prices', 'Slack']);
    for (const task of tasks) await task.run();
    expect(calls).toEqual([
      ['text', 'a1', 'Knowledge', 'We open at 9.'],
      ['file', 'a1', cv],
      ['text', 'a1', 'Prices', 'Logo: 5000'],
      ['integration', 'a1', { provider: 'slack', name: 'Slack', whenToUse: 'Always', enabled: true, settings: { webhookUrl: 'https://x' } }],
    ]);
  });

  it('has nothing to do for an agent without extras', () => {
    expect(setupTasks('a1', { knowledge: '  ', documents: [], integrations: [] }, apis)).toEqual([]);
  });
});
