import {
  createKunLocalServiceLaunch,
  type KunLocalServiceLaunchOptions
} from '../shared/kun-runtime';
import {
  runKunApplyPreview,
  runKunGeneratePreview,
  type KunApplyPreviewRequest,
  type KunGeneratePreviewRequest
} from './kun-ai-service';
import { KunLocalServiceManager, type KunLocalServiceStatus } from './kun-local-service';
import {
  decideKunWorkflowApproval,
  runKunWorkflow,
  type KunWorkflowAutomation,
  type KunWorkflowApprovalDecisionRequest,
  type KunWorkflowMode,
  type KunWorkflowRequest,
  type KunWorkflowResult
} from './kun-workflow-service';

type IpcHandler = (_event: unknown, payload: unknown) => Promise<unknown>;

export interface IpcMainLike {
  handle(channel: string, handler: IpcHandler): void;
}

type IpcResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: { code: string; message: string } };

type KunApplyPreviewIpcRequest = KunApplyPreviewRequest & {
  approved?: boolean;
};

type KunRunWorkflowIpcRequest = {
  projectPath: string;
  projectName: string;
  mode: KunWorkflowMode;
  prompt: string;
  automation: KunWorkflowAutomation;
} & Partial<KunLocalServiceLaunchOptions>;

type KunDecideWorkflowApprovalIpcRequest = Pick<
  KunWorkflowApprovalDecisionRequest,
  'projectPath' | 'threadId' | 'turnId' | 'approvalId' | 'decision' | 'reason'
> & Partial<KunLocalServiceLaunchOptions>;

interface KunLocalServiceManagerLike {
  start(launch: ReturnType<typeof createKunLocalServiceLaunch>): Promise<KunLocalServiceStatus>;
  getStatus(): KunLocalServiceStatus;
  stop(): KunLocalServiceStatus;
}

export interface KunAiIpcHandlerOptions {
  localServiceManager?: KunLocalServiceManagerLike;
  runWorkflow?: (request: KunWorkflowRequest) => Promise<KunWorkflowResult>;
  decideWorkflowApproval?: (request: KunWorkflowApprovalDecisionRequest) => Promise<KunWorkflowResult>;
}

export function registerKunAiIpcHandlers(ipcMain: IpcMainLike, options: KunAiIpcHandlerOptions = {}): void {
  const localServiceManager = options.localServiceManager ?? new KunLocalServiceManager();
  const runWorkflowOperation = options.runWorkflow ?? runKunWorkflow;
  const decideWorkflowApprovalOperation = options.decideWorkflowApproval ?? decideKunWorkflowApproval;

  ipcMain.handle('kun:getLocalServiceLaunch', async (_event, payload) =>
    toKunIpcResult(() => Promise.resolve(createKunLocalServiceLaunch(resolveKunLocalServiceLaunchOptions(payload))))
  );
  ipcMain.handle('kun:startLocalService', async (_event, payload) =>
    toKunIpcResult(() =>
      localServiceManager.start(createKunLocalServiceLaunch(resolveKunLocalServiceLaunchOptions(payload)))
    )
  );
  ipcMain.handle('kun:getLocalServiceStatus', async () =>
    toKunIpcResult(() => Promise.resolve(localServiceManager.getStatus()))
  );
  ipcMain.handle('kun:stopLocalService', async () =>
    toKunIpcResult(() => Promise.resolve(localServiceManager.stop()))
  );
  ipcMain.handle('kun:runWorkflow', async (_event, payload) =>
    toKunIpcResult(async () => {
      const request = payload as KunRunWorkflowIpcRequest;
      const launchOptions = resolveKunLocalServiceLaunchOptions(payload);
      const launch = createKunLocalServiceLaunch(launchOptions);
      const status = await localServiceManager.start(launch);

      return runWorkflowOperation({
        baseUrl: status.baseUrl ?? launch.baseUrl,
        runtimeToken: launchOptions.runtimeToken,
        projectPath: request.projectPath,
        projectName: request.projectName,
        mode: request.mode,
        prompt: request.prompt,
        automation: request.automation
      });
    })
  );
  ipcMain.handle('kun:decideWorkflowApproval', async (_event, payload) =>
    toKunIpcResult(async () => {
      const request = payload as KunDecideWorkflowApprovalIpcRequest;
      const launchOptions = resolveKunLocalServiceLaunchOptions(payload);
      const launch = createKunLocalServiceLaunch(launchOptions);
      const status = localServiceManager.getStatus();

      return decideWorkflowApprovalOperation({
        baseUrl: status.baseUrl ?? launch.baseUrl,
        runtimeToken: launchOptions.runtimeToken,
        projectPath: request.projectPath,
        threadId: request.threadId,
        turnId: request.turnId,
        approvalId: request.approvalId,
        decision: request.decision,
        ...(request.reason ? { reason: request.reason } : {})
      });
    })
  );
  ipcMain.handle('kun:generatePreview', async (_event, payload) =>
    toKunIpcResult(() => runKunGeneratePreview(payload as KunGeneratePreviewRequest))
  );
  ipcMain.handle('kun:applyPreview', async (_event, payload) => {
    const request = payload as KunApplyPreviewIpcRequest;
    const { approved: _approved, ...serviceRequest } = request;

    return toKunIpcResult(() =>
      runKunApplyPreview(serviceRequest, {
        approveToolCall: async () =>
          request.approved
            ? { allow: true }
            : { allow: false, reason: 'approval required' }
      })
    );
  });
}

function resolveKunLocalServiceLaunchOptions(payload: unknown): KunLocalServiceLaunchOptions {
  const overrides = (payload ?? {}) as Partial<KunLocalServiceLaunchOptions>;
  const appData = process.env.APPDATA || `${process.env.USERPROFILE ?? process.cwd()}/AppData/Roaming`;

  return {
    projectRoot: overrides.projectRoot ?? process.cwd(),
    dataDir: overrides.dataDir ?? `${appData}/HK64S8x/kun`,
    port: overrides.port ?? 18899,
    runtimeToken: overrides.runtimeToken ?? 'hk64s8x-kun-local',
    nodeExecutable: overrides.nodeExecutable ?? 'node'
  };
}

async function toKunIpcResult<T>(operation: () => Promise<T>): Promise<IpcResult<T>> {
  try {
    return { ok: true, value: await operation() };
  } catch (error) {
    return {
      ok: false,
      error: {
        code: 'KUN_OPERATION_FAILED',
        message: error instanceof Error ? error.message : 'Unknown Kun AI operation error.'
      }
    };
  }
}
