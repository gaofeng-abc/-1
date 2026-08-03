import { describe, expect, it } from 'vitest';
import { configureMonacoEnvironment, type MonacoWorkerFactory } from './monaco-worker-service';

describe('Monaco worker service', () => {
  it('installs MonacoEnvironment.getWorker with the provided worker factory', () => {
    const globalScope: { MonacoEnvironment?: { getWorker: (moduleId: string, label: string) => unknown } } = {};
    const calls: Array<{ moduleId: string; label: string }> = [];
    const factory: MonacoWorkerFactory = (moduleId, label) => {
      calls.push({ moduleId, label });
      return { moduleId, label };
    };

    configureMonacoEnvironment(globalScope, factory);

    expect(globalScope.MonacoEnvironment?.getWorker('vs/editor/editorWorkerService', 'typescript')).toEqual({
      moduleId: 'vs/editor/editorWorkerService',
      label: 'typescript'
    });
    expect(calls).toEqual([{ moduleId: 'vs/editor/editorWorkerService', label: 'typescript' }]);
  });
});
