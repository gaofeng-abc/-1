import { describe, expect, it } from 'vitest';
import {
  formatKunGenerationPolicy,
  formatKunMandatoryPreflightPolicy,
  inferKunTaskFocus
} from './kun-generation-policy';

describe('Kun generation policy', () => {
  it('focuses LED requests on LED/GPIO parameters and marks display parameters unrelated', () => {
    const focus = inferKunTaskFocus('\u751f\u6210 PA0-PA5 LED \u8dd1\u9a6c\u706f\u4ee3\u7801\uff0c200ms \u95f4\u9694\u3002');
    const policy = formatKunGenerationPolicy('\u751f\u6210 PA0-PA5 LED \u8dd1\u9a6c\u706f\u4ee3\u7801\uff0c200ms \u95f4\u9694\u3002');

    expect(focus.domainIds).toEqual(['led-gpio']);
    expect(focus.relevantParameterTopics).toContain('GPIO port and pin list');
    expect(focus.unrelatedParameterTopics).toContain('OLED/\u663e\u793a\u5c4f: display resolution');
    expect(policy).toContain('\u4efb\u52a1\u53c2\u6570\u8be2\u95ee\u89c4\u5219\uff1a');
    expect(policy).toContain('\u672c\u6b21\u8bf7\u6c42\u8bc6\u522b\u4e3a\uff1aLED/GPIO');
    expect(policy).toContain('4 \u4e2a\u53ef\u70b9\u51fb\u9009\u9879');
    expect(policy).toContain('\u4e0d\u8981\u8be2\u95ee\u65e0\u5173\u6a21\u5757');
    expect(policy).toContain('request_user_input');
    expect(policy).toContain('\u6bcf\u4e2a\u65b0\u7684 MCU \u4ee3\u7801\u751f\u6210\u4efb\u52a1');
    expect(policy).toContain('4 \u4e2a\u53ef\u70b9\u51fb\u9009\u9879');
    expect(policy).toContain('HK64S103');
    expect(policy).toContain('A. HK64S103\uff08\u63a8\u8350\uff09');
    expect(policy).toContain('B. HK64S102');
    expect(policy).toContain('C. HK64S104');
    expect(policy).toContain('D. \u81ea\u5b9a\u4e49\u8f93\u5165');
    expect(policy).toContain('\u4e0d\u652f\u6301\u5176\u4ed6\u82af\u7247\u4ee3\u7801\u3002');
    expect(policy).not.toContain('HK64S8101');
    expect(policy).not.toContain('HK64S8102');
    expect(policy).toContain('\u7cfb\u7edf\u5951\u7ea6');
    expect(policy).not.toContain('STM32F103_TARGET_REQUIRED');
    expect(policy).toContain('\u7981\u6b62\u8c03\u7528\u672a\u58f0\u660e\u7684 helper \u6216\u5b8f\uff0c\u4f8b\u5982 DELAY()\u3002');
    expect(policy).toContain('T0_OVR = 0xFF');
    expect(policy).toContain('T0_PS = 0x1F');
    expect(policy).toContain('IW1F = IW1F & 0xFE');
    expect(policy).toContain('Tick');
    expect(policy).toContain('Index = Index % 6');
    expect(policy).toContain('PA_PIO = 0x01 << Index');
    expect(policy).toContain('\u7981\u6b62\u4f7f\u7528\u53cc\u5c42 for \u7a7a\u8f6c\u5ef6\u65f6');
    expect(policy).toContain('\u6240\u6709\u4ee3\u7801\u751f\u6210\u53c2\u6570\u95ee\u9898');
    expect(policy).toContain('\u81ea\u5b9a\u4e49\u8f93\u5165');
    expect(policy).toContain('PA2-PA6');
    expect(policy).toContain('[FINAL OVERRIDE - HARD PARAMETER PREFLIGHT]');
    expect(policy).toContain('This is a universal rule for every MCU code-generation request');
    expect(policy).toContain('Never auto-select a default, recommended option, schematic profile, port, pin');
    expect(policy).toContain('A parameter written in the user prompt is only a candidate for confirmation');
    expect(policy).toContain('A. PA0-PA5; B. PB0-PB5; C. custom input');
    expect(policy).toContain('A request that only says LED, blink, running light, or LED code is incomplete');
  });

  it('focuses OLED requests on display parameters instead of LED animation details', () => {
    const focus = inferKunTaskFocus('\u5199\u4e00\u4e2a SSD1306 OLED \u663e\u793a\u5b57\u7b26\u4e32\u7684\u4f8b\u7a0b\u3002');

    expect(focus.domainIds).toEqual(['oled-display']);
    expect(focus.relevantParameterTopics).toContain('display resolution');
    expect(focus.unrelatedParameterTopics).toContain('LED/GPIO\uff08\u8dd1\u9a6c\u706f\uff09: blink/chaser/output pattern');
  });

  it('treats the four-digit seven-segment schematic as a mixed-polarity device with custom wiring', () => {
    const prompt =
      '\u751f\u6210\u4e00\u4efd\u56db\u4f4d\u6570\u7801\u7ba1\u663e\u793a 8888 \u7684\u4ee3\u7801\uff0c\u4f4d\u9009\u4f7f\u7528 PA2\u3001PA3\u3001PA5\u3001PA6\u3002';
    const focus = inferKunTaskFocus(prompt);
    const policy = formatKunGenerationPolicy(prompt);

    expect(focus.domainIds).toEqual(['seven-segment']);
    expect(focus.relevantParameterTopics).toContain(
      'digit count and per-digit common-anode/common-cathode topology'
    );
    expect(focus.unrelatedParameterTopics).toContain('OLED/\u663e\u793a\u5c4f: display resolution');
    expect(policy).toContain('\u6570\u7801\u7ba1/\u4e03\u6bb5\u663e\u793a');
    expect(policy).toContain('\u6df7\u5408\u6781\u6027');
    expect(policy).toContain('PB7..PB0');
    expect(policy).toContain('PA2,PA3,PA5,PA6');
    expect(policy).toContain('COM0/COM1');
    expect(policy).toContain('COM2/COM3');
    expect(policy).toContain('For seven-segment requests, first ask a clickable wiring question');
    expect(policy).toContain('A. confirm the IDE standard four-digit wiring profile');
    expect(policy).toContain('A request for 8888 does not answer the circuit, polarity, or scan questions');
    expect(policy).toContain('the exact MCU port/bit for each segment A,B,C,D,E,F,G,DP');
    expect(policy).toContain('the exact MCU port/bit for each digit-select line');
    expect(policy).toContain('Do not infer COM0..COM3 or any PA/PB pin from a screenshot');
    expect(policy).toContain('\u81ea\u5b9a\u4e49\u8f93\u5165');
  });

  it('exposes mandatory preflight rules after generation guidance', () => {
    const policy = formatKunGenerationPolicy();
    const mandatory = formatKunMandatoryPreflightPolicy('LED');

    expect(mandatory).toContain('Before writing or returning MCU source code');
    expect(mandatory).toContain('The current C compiler does not implement the program-memory code qualifier');
    expect(policy.indexOf('[FINAL OVERRIDE - HARD PARAMETER PREFLIGHT]')).toBeLessThan(
      policy.indexOf('Before writing or returning MCU source code')
    );
  });
});
