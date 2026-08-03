export type MonacoWorkerFactory = (moduleId: string, label: string) => Worker | unknown;

export interface MonacoEnvironmentHost {
  MonacoEnvironment?: {
    getWorker(moduleId: string, label: string): Worker | unknown;
  };
}

export function configureMonacoEnvironment(
  host: MonacoEnvironmentHost,
  createWorker: MonacoWorkerFactory
): void {
  host.MonacoEnvironment = {
    getWorker: createWorker
  };
}
