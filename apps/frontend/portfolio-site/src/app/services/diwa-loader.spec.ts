// Angular packages are loaded uncompiled here (no Angular build), so they need the JIT compiler.
import '@angular/compiler';
import { DOCUMENT } from '@angular/common';
import { Injector, runInInjectionContext } from '@angular/core';
import { environment } from '../../environments/environment';
import type { DiwaLoaderOptions } from './diwa-globals';
import { DiwaLoader } from './diwa-loader';

/** Stand-in for the chat + voice widget global (`window.Diwa`), which lives in another app. */
function fakeLoaderApi() {
  let inFlight = 0;
  const api = {
    maxConcurrentInit: 0,
    init: vi.fn(async (_options: DiwaLoaderOptions) => {
      inFlight++;
      api.maxConcurrentInit = Math.max(api.maxConcurrentInit, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 0));
      inFlight--;
    }),
    open: vi.fn(),
    close: vi.fn(),
    destroy: vi.fn(),
  };
  return api;
}

/** A document whose <script> tags "load" on the next microtask, or fail for URLs in `failing`. */
function fakeDocument(widget: ReturnType<typeof fakeLoaderApi>, orb: ReturnType<typeof fakeLoaderApi>) {
  const appended: string[] = [];
  const failing = new Set<string>();
  const doc = {
    defaultView: { Diwa: widget, DiwaOrb: orb },
    createElement: () => ({ src: '', async: false, onload: null as null | (() => void), onerror: null as null | (() => void), remove: () => undefined }),
    head: {
      appendChild(el: { src: string; onload: null | (() => void); onerror: null | (() => void) }) {
        appended.push(el.src);
        queueMicrotask(() => (failing.has(el.src) ? el.onerror?.() : el.onload?.()));
      },
    },
  };
  return { doc, appended, failing };
}

function setup() {
  const widget = fakeLoaderApi();
  const orb = fakeLoaderApi();
  const { doc, appended, failing } = fakeDocument(widget, orb);
  const injector = Injector.create({ providers: [{ provide: DOCUMENT, useValue: doc }] });
  const loader = runInInjectionContext(injector, () => new DiwaLoader());
  return { loader, widget, orb, appended, failing };
}

const base = { apiUrl: environment.apiUrl, deployment: 'portfolio' };

describe('DiwaLoader', () => {
  it('shows one launcher, closed, in the corner the agent chose', async () => {
    const { loader, widget } = setup();
    await loader.showLauncher('a1');
    expect(widget.init).toHaveBeenCalledWith({ agentId: 'a1', ...base, autoOpen: false });
  });

  it('never loads the separate voice orb: voice lives in the same widget', async () => {
    const { loader, orb, appended } = setup();
    await loader.showLauncher('a1');
    await loader.open('a2');
    expect(orb.init).not.toHaveBeenCalled();
    expect(appended).toEqual([environment.embedLoaderUrl]);
  });

  it('resolves quietly when the loader fails, and opens after a retry', async () => {
    const { loader, widget, failing } = setup();
    failing.add(environment.embedLoaderUrl);
    await expect(loader.showLauncher('a1')).resolves.toBeUndefined();
    expect(widget.init).not.toHaveBeenCalled();
    failing.clear();
    await loader.open('a1');
    expect(widget.init).toHaveBeenCalledWith({ agentId: 'a1', ...base, autoOpen: true });
  });

  it('rejects open() with a readable message when the loader fails', async () => {
    const { loader, failing } = setup();
    failing.add(environment.embedLoaderUrl);
    await expect(loader.open('a1')).rejects.toThrow('The assistant could not be loaded. Please try again later.');
  });

  it("opens the launcher's own agent without re-initialising", async () => {
    const { loader, widget } = setup();
    await loader.showLauncher('a1');
    await loader.open('a1');
    expect(widget.init).toHaveBeenCalledTimes(1);
    expect(widget.open).toHaveBeenCalledTimes(1);
  });

  it('switches the widget to another agent', async () => {
    const { loader, widget } = setup();
    await loader.showLauncher('a1');
    await loader.open('a2');
    expect(widget.destroy).toHaveBeenCalled();
    expect(widget.init).toHaveBeenLastCalledWith({ agentId: 'a2', ...base, autoOpen: true });
  });

  it('serializes page-load start and a card click', async () => {
    const { loader, widget } = setup();
    await Promise.all([loader.showLauncher('a1'), loader.open('a2')]);
    expect(widget.maxConcurrentInit).toBe(1);
    expect(widget.init).toHaveBeenLastCalledWith({ agentId: 'a2', ...base, autoOpen: true });
  });

  it('does not replace an agent the visitor already opened', async () => {
    const { loader, widget } = setup();
    await loader.open('a2');
    await loader.showLauncher('a1');
    expect(widget.init).toHaveBeenCalledTimes(1);
    expect(widget.init).toHaveBeenCalledWith({ agentId: 'a2', ...base, autoOpen: true });
  });
});
