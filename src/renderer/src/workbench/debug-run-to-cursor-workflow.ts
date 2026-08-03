export type TemporaryBreakpointCommand = 'setBreakpoint' | 'run' | 'pollBreakpointStop' | 'clearBreakpoint';

export async function runTemporaryBreakpointToCursor(
  address: number,
  runCommand: (command: TemporaryBreakpointCommand, address?: number) => Promise<boolean>
): Promise<boolean> {
  const breakpointSet = await runCommand('setBreakpoint', address);
  if (!breakpointSet) return false;

  try {
    const running = await runCommand('run');
    if (!running) return false;
    return runCommand('pollBreakpointStop');
  } finally {
    await runCommand('clearBreakpoint');
  }
}
