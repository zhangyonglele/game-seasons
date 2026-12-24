import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_AUDIO_IDLE_SUSPEND_MS,
  __resetSharedAudioContextForTest,
  getSharedAudioContext,
} from '../sharedAudioContext';

class MockAudioContext {
  public state: AudioContextState = 'running';
  public resume = vi.fn(async () => {
    this.state = 'running';
  });
  public suspend = vi.fn(async () => {
    this.state = 'suspended';
  });
}

describe('sharedAudioContext', () => {
  const createdContexts: MockAudioContext[] = [];
  const origWindow = globalThis.window;

  beforeEach(() => {
    vi.useFakeTimers();
    createdContexts.length = 0;
    __resetSharedAudioContextForTest();

    const MockCtor = function MockAudioCtor() {
      const inst = new MockAudioContext();
      createdContexts.push(inst);
      return inst;
    } as unknown as typeof AudioContext;

    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        AudioContext: MockCtor,
      },
    });
  });

  afterEach(() => {
    __resetSharedAudioContextForTest();
    vi.useRealTimers();
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: origWindow,
    });
  });

  it('reuses a single AudioContext across callers and auto-suspends after idle timeout', () => {
    const ctx1 = getSharedAudioContext();
    const ctx2 = getSharedAudioContext();

    expect(ctx1).toBe(ctx2);
    expect(createdContexts).toHaveLength(1);
    const mock = createdContexts[0]!;
    expect(mock.suspend).not.toHaveBeenCalled();

    vi.advanceTimersByTime(DEFAULT_AUDIO_IDLE_SUSPEND_MS - 1);
    expect(mock.suspend).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(mock.suspend).toHaveBeenCalledTimes(1);
    expect(mock.state).toBe('suspended');

    // Resumes cleanly on the next sound request
    const ctx3 = getSharedAudioContext();
    expect(ctx3).toBe(ctx1);
    expect(mock.resume).toHaveBeenCalledTimes(1);
  });

  it('extends idle suspend deadline when consecutive sounds play', () => {
    getSharedAudioContext(2000);
    const mock = createdContexts[0]!;

    vi.advanceTimersByTime(1500);
    expect(mock.suspend).not.toHaveBeenCalled();

    // Another sound resets the idle timer
    getSharedAudioContext(2000);
    vi.advanceTimersByTime(1500);
    expect(mock.suspend).not.toHaveBeenCalled();

    vi.advanceTimersByTime(500);
    expect(mock.suspend).toHaveBeenCalledTimes(1);
  });
});
