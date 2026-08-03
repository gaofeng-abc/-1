import { describe, expect, it } from 'vitest';
import { createProgramMtpRequest } from './flash-program-workflow';

describe('flash program workflow', () => {
  it('includes the current OPTION payload when MTP-after-OPTION is enabled', () => {
    expect(createProgramMtpRequest(
      'D:/Projects/Blink/Blink.hkproj',
      true,
      { startAddress: 2, values: [0xaa, 0x55] }
    )).toEqual({
      projectPath: 'D:/Projects/Blink/Blink.hkproj',
      optionPayload: {
        startAddress: 2,
        values: [0xaa, 0x55]
      }
    });
  });

  it('omits OPTION bytes when MTP-after-OPTION is disabled', () => {
    expect(createProgramMtpRequest(
      'D:/Projects/Blink/Blink.hkproj',
      false,
      { startAddress: 2, values: [0xaa, 0x55] }
    )).toEqual({
      projectPath: 'D:/Projects/Blink/Blink.hkproj'
    });
  });
});
