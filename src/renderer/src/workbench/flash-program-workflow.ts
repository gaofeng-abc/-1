export interface OptionWritePayload {
  startAddress: number;
  values: number[];
}

export interface ProgramMtpRequest {
  projectPath: string;
  optionPayload?: OptionWritePayload;
}

export function createProgramMtpRequest(
  projectPath: string,
  programOptionAfterMtp: boolean,
  optionPayload: OptionWritePayload
): ProgramMtpRequest {
  if (!programOptionAfterMtp) return { projectPath };
  return {
    projectPath,
    optionPayload
  };
}
