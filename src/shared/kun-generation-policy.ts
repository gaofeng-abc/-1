export type KunTargetLanguage = 'c' | 'asm';
export type KunTaskDomainId =
  | 'led-gpio'
  | 'seven-segment'
  | 'oled-display'
  | 'button-key'
  | 'timer-pwm'
  | 'uart'
  | 'adc'
  | 'interrupt';

export interface KunDiagnosticLike {
  severity: string;
  code: string;
  message: string;
  sourceName: string;
  line: number;
}

export interface KunTaskFocus {
  label: string;
  domainIds: KunTaskDomainId[];
  relevantParameterTopics: string[];
  unrelatedParameterTopics: string[];
}

interface KunTaskDomainPolicy {
  id: KunTaskDomainId;
  label: string;
  triggers: string[];
  parameterTopics: string[];
}

const taskDomainPolicies: KunTaskDomainPolicy[] = [
  {
    id: 'led-gpio',
    label: 'LED/GPIO\uff08\u8dd1\u9a6c\u706f\uff09',
    triggers: [
      'led',
      'gpio',
      'blink',
      'chaser',
      'running light',
      'marquee',
      'pa0',
      'pa1',
      'pa2',
      'pa3',
      'pa4',
      'pa5',
      'pa6',
      'pa7',
      'pb0',
      'pb1',
      'pb2',
      'pb3',
      'pb4',
      'pb5',
      'pb6',
      'pb7',
      '\u8dd1\u9a6c\u706f',
      '\u6d41\u6c34\u706f',
      '\u95ea\u706f',
      '\u95ea\u70c1',
      '\u5168\u4eae',
      '\u706f'
    ],
    parameterTopics: [
      'GPIO port and pin list',
      'active-high or active-low LED wiring',
      'blink/chaser/output pattern',
      'delay interval or timer requirement',
      'whether unused pins must remain unchanged'
    ]
  },
  {
    id: 'seven-segment',
    label: '\u6570\u7801\u7ba1/\u4e03\u6bb5\u663e\u793a',
    triggers: [
      '\u6570\u7801\u7ba1',
      '\u6570\u7801',
      '\u4e03\u6bb5',
      '7\u6bb5',
      'seven segment',
      'seven-segment',
      'seg',
      'sega',
      'segb',
      'segc',
      'segd',
      'sege',
      'segf',
      'segg',
      'segh',
      'com0',
      'com1',
      'com2',
      'com3',
      '8888'
    ],
    parameterTopics: [
      'digit count and per-digit common-anode/common-cathode topology',
      'segment A/B/C/D/E/F/G/DP port mapping',
      'COM digit-select port mapping and enable level',
      'whether COM lines use an inverter, transistor, or other external driver',
      'decimal point, scan frequency, and display content'
    ]
  },
  {
    id: 'oled-display',
    label: 'OLED/\u663e\u793a\u5c4f',
    triggers: ['oled', 'lcd', 'ssd1306', 'screen', 'display', '\u663e\u793a', '\u5c4f\u5e55', '\u6db2\u6676'],
    parameterTopics: [
      'display interface such as I2C or SPI',
      'display address or chip-select/reset pins',
      'display resolution',
      'font size or text content',
      'refresh behavior'
    ]
  },
  {
    id: 'button-key',
    label: '\u6309\u952e/\u8f93\u5165',
    triggers: ['button', 'key', 'switch', '\u6309\u952e', '\u6309\u94ae', '\u5f00\u5173', '\u6309\u4e0b'],
    parameterTopics: [
      'input port and pin list',
      'pull-up or pull-down wiring',
      'active level',
      'debounce time',
      'short/long press behavior'
    ]
  },
  {
    id: 'timer-pwm',
    label: '\u5b9a\u65f6\u5668/PWM',
    triggers: ['timer', 't0', 't1', 't2', 'pwm', 'period', 'duty', '\u5b9a\u65f6', '\u8ba1\u65f6', '\u5ef6\u65f6', '\u5360\u7a7a\u6bd4'],
    parameterTopics: [
      'timer channel',
      'clock source or prescaler',
      'period or overflow interval',
      'PWM duty cycle',
      'polling or interrupt mode'
    ]
  },
  {
    id: 'uart',
    label: '\u4e32\u53e3/UART',
    triggers: ['uart', 'serial', 'baud', 'rx', 'tx', 'com', '\u4e32\u53e3', '\u6ce2\u7279\u7387', '\u53d1\u9001', '\u63a5\u6536'],
    parameterTopics: [
      'TX/RX pins',
      'baud rate',
      'data bits/parity/stop bits',
      'send/receive protocol',
      'blocking, polling, or interrupt behavior'
    ]
  },
  {
    id: 'adc',
    label: 'ADC/\u6a21\u62df',
    triggers: ['adc', 'analog', 'voltage', 'sample', '\u91c7\u6837', '\u6a21\u62df', '\u7535\u538b'],
    parameterTopics: [
      'ADC channel',
      'reference voltage',
      'sample rate',
      'conversion trigger',
      'result scaling'
    ]
  },
  {
    id: 'interrupt',
    label: '\u4e2d\u65ad/ISR',
    triggers: ['interrupt', 'isr', 'org 0x0008', 'reti', '\u4e2d\u65ad'],
    parameterTopics: [
      'interrupt source',
      'enable and flag registers',
      'shared vector dispatch',
      'RETI return path',
      'whether C or ASM owns the vector entry'
    ]
  }
];

export function inferKunTargetLanguage(targetFile: string): KunTargetLanguage {
  const lower = targetFile.toLowerCase();
  if (lower.endsWith('.asm') || lower.endsWith('.s')) return 'asm';
  return 'c';
}

export function hasMarkdownCodeFence(content: string): boolean {
  return content.includes('```');
}

export function inferKunTaskFocus(userPrompt: string): KunTaskFocus {
  const normalizedPrompt = userPrompt.toLowerCase();
  const rawMatchedPolicies = taskDomainPolicies.filter((policy) =>
    policy.triggers.some((trigger) => promptMatchesKunTrigger(normalizedPrompt, trigger))
  );
  // Generic display and GPIO pin triggers also match seven-segment requests. Keep them focused.
  const matchedPolicies = rawMatchedPolicies.some((policy) => policy.id === 'seven-segment')
    ? rawMatchedPolicies.filter(
        (policy) => policy.id !== 'oled-display' && policy.id !== 'led-gpio'
      )
    : rawMatchedPolicies;

  if (matchedPolicies.length === 0) {
    return {
      label: '\u672a\u6307\u5b9a\u7684 HK64S103 \u4efb\u52a1',
      domainIds: [],
      relevantParameterTopics: [
        'only parameters explicitly mentioned by the user',
        'only parameters required by the currently edited HK64S103 project file'
      ],
      unrelatedParameterTopics: [
        'unmentioned peripheral wiring',
        'unmentioned display, communication, sensor, or storage settings'
      ]
    };
  }

  const matchedIds = new Set(matchedPolicies.map((policy) => policy.id));
  const unrelatedPolicies = taskDomainPolicies.filter((policy) => !matchedIds.has(policy.id));

  return {
    label: matchedPolicies.map((policy) => policy.label).join(', '),
    domainIds: matchedPolicies.map((policy) => policy.id),
    relevantParameterTopics: uniqueStrings(matchedPolicies.flatMap((policy) => policy.parameterTopics)),
    unrelatedParameterTopics: uniqueStrings(
      unrelatedPolicies.flatMap((policy) =>
        policy.parameterTopics.map((topic) => `${policy.label}: ${topic}`)
      )
    ).slice(0, 10)
  };
}

function promptMatchesKunTrigger(normalizedPrompt: string, trigger: string): boolean {
  const normalizedTrigger = trigger.toLowerCase();
  if (/^[a-z0-9][a-z0-9 _./-]*$/i.test(normalizedTrigger)) {
    const escaped = escapeRegExp(normalizedTrigger).replace(/\\ /g, '\\s+');
    return new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`, 'i').test(normalizedPrompt);
  }
  return normalizedPrompt.includes(normalizedTrigger);
}

export function formatKunTaskParameterPolicy(userPrompt = ''): string {
  const focus = inferKunTaskFocus(userPrompt);

  return [
    '\u4efb\u52a1\u53c2\u6570\u8be2\u95ee\u89c4\u5219\uff1a',
    '- \u5148\u5224\u65ad\u7528\u6237\u5f53\u524d\u8bf7\u6c42\u5c5e\u4e8e\u54ea\u4e2a\u4efb\u52a1/\u5916\u8bbe\uff0c\u518d\u51b3\u5b9a\u662f\u5426\u9700\u8981\u63d0\u95ee\u3002',
    '- \u53ea\u8be2\u95ee\u5f53\u524d\u4efb\u52a1/\u5916\u8bbe\u5fc5\u9700\u7684\u53c2\u6570\uff1b\u4e0d\u8981\u8be2\u95ee\u65e0\u5173\u6a21\u5757\u3001\u4f20\u611f\u5668\u3001\u663e\u793a\u5c4f\u3001\u901a\u4fe1\u53e3\u3001UI \u7b49\u53c2\u6570\u3002',
    '- \u6bcf\u4e2a\u65b0\u7684 MCU \u4ee3\u7801\u751f\u6210\u4efb\u52a1\uff0c\u90fd\u5fc5\u987b\u5148\u8be2\u95ee\u76ee\u6807\u82af\u7247\uff1b\u5728\u82af\u7247\u9009\u62e9\u5b8c\u6210\u524d\uff0c\u4e0d\u8981\u751f\u6210\u4ee3\u7801\u3001\u4e0d\u8981\u8be2\u95ee\u5f15\u811a\u6216\u5176\u4ed6\u4efb\u52a1\u53c2\u6570\u3002',
    '- \u76ee\u6807\u82af\u7247\u95ee\u9898\u5fc5\u987b\u63d0\u4f9b 4 \u4e2a\u53ef\u70b9\u51fb\u9009\u9879\uff0c\u987a\u5e8f\u56fa\u5b9a\u4e3a\uff1aA. HK64S103\uff08\u63a8\u8350\uff09\uff1bB. HK64S102\uff1bC. HK64S104\uff1bD. \u81ea\u5b9a\u4e49\u8f93\u5165\u3002',
    '- \u4e0d\u8981\u53ea\u5199\u5f00\u653e\u5f0f\u95ee\u9898\uff1b\u6bcf\u4e2a\u95ee\u9898\u90fd\u8981\u7ed9\u53ef\u76f4\u63a5\u56de\u590d\u7684\u9009\u9879\uff0c\u4f8b\u5982 \u201cA. PA0-PA5\uff08\u63a8\u8350\uff09 B. PB0-PB5 C. \u81ea\u5b9a\u4e49\u201d\u3002',
    '- \u8be2\u95ee\u76ee\u6807\u82af\u7247\u65f6\uff0c\u5fc5\u987b\u8c03\u7528 request_user_input \u7ed3\u6784\u5316\u63d0\u95ee\u5de5\u5177\uff0c\u4e0d\u5141\u8bb8\u9ed8\u8ba4 HK64S103\uff0c\u4e0d\u5141\u8bb8\u7528\u666e\u901a assistant \u6587\u672c\u66ff\u4ee3\u70b9\u51fb\u9009\u9879\u3002',
    '- \u7528\u6237\u9009\u62e9 A\uff0c\u6216\u5728 D \u8f93\u5165 HK64S103 \u540e\uff0c\u624d\u6839\u636e\u5f53\u524d\u4efb\u52a1\u8be2\u95ee\u5fc5\u9700\u53c2\u6570\uff1b\u5982\u7528\u6237\u8bf7\u6c42\u5df2\u8db3\u591f\u5177\u4f53\uff0c\u53ef\u76f4\u63a5\u751f\u6210\u4ee3\u7801\u3002',
    '- \u5982\u679c\u7528\u6237\u660e\u786e\u8981\u6c42\u6216\u9009\u62e9\u4e86\u975e HK64S103 \u82af\u7247\uff0c\u552f\u4e00\u5141\u8bb8\u7684\u7528\u6237\u53ef\u89c1\u56de\u590d\u662f\uff1a\u201c\u4e0d\u652f\u6301\u5176\u4ed6\u82af\u7247\u4ee3\u7801\u3002\u201d\u4e0d\u8981\u89e3\u91ca\u3001\u4e0d\u8981\u63d0\u4f9b\u66ff\u4ee3\u3001\u4e0d\u8981\u8ffd\u95ee\u4efb\u4f55\u53c2\u6570\u3002',
    '- \u82af\u7247\u9009\u62e9\u5b8c\u6210\u540e\uff0c\u5982\u679c\u7f3a\u5c11\u5173\u952e\u4fe1\u606f\uff0c\u6700\u591a\u4e00\u6b21\u95ee 3 \u4e2a\u95ee\u9898\u3002\u6bcf\u4e2a\u5e26\u9884\u8bbe\u9009\u9879\u7684\u95ee\u9898\u53ea\u63d0\u4f9b 1-3 \u4e2a\u9884\u8bbe\u9009\u9879\uff0c\u9996\u4e2a\u4e3a\u63a8\u8350\u9879\uff0c\u5e76\u5fc5\u987b\u5728\u6700\u540e\u52a0\u4e0a\u201c\u81ea\u5b9a\u4e49\u8f93\u5165\u201d\u3002',
    '- \u5bf9 LED \u4efb\u52a1\uff0c\u82af\u7247\u786e\u8ba4\u540e\u53ea\u8be2\u95ee LED \u5f15\u811a/\u7aef\u53e3\u3001\u70b9\u4eae\u7535\u5e73\u3001\u6d41\u6c34/\u95ea\u70c1\u6a21\u5f0f\u3001\u5ef6\u65f6/\u5b9a\u65f6\u9700\u6c42\u7b49\u5fc5\u8981\u53c2\u6570\uff1b\u4e0d\u8981\u8be2\u95ee OLED\u3001UART\u3001ADC \u6216\u5176\u4ed6\u65e0\u5173\u6a21\u5757\u3002',
    '- \u5bf9\u6570\u7801\u7ba1/\u4e03\u6bb5\u663e\u793a\u4efb\u52a1\uff0c\u4e0d\u5f97\u628a\u786c\u4ef6\u7b80\u5316\u4e3a\u53ea\u9009\u201c\u5171\u9633\u201d\u6216\u201c\u5171\u9634\u201d\u3002\u5fc5\u987b\u5141\u8bb8\u9010\u4f4d\u8bbe\u7f6e\u5171\u9633/\u5171\u9634\u6216\u6df7\u5408\u6781\u6027\uff0c\u5e76\u8be2\u95ee\u6bb5\u9009\u6620\u5c04\u3001\u4f4d\u9009\u6620\u5c04\u3001\u6bcf\u4f4d COM \u7684\u6709\u6548\u7535\u5e73\u3001\u5c0f\u6570\u70b9\u3001\u626b\u63cf\u9891\u7387\u548c\u663e\u793a\u5185\u5bb9\u3002\u8fd9\u4e9b\u53c2\u6570\u95ee\u9898\u6bcf\u4e00\u4e2a\u90fd\u5fc5\u987b\u4ee5\u201c\u81ea\u5b9a\u4e49\u8f93\u5165\u201d\u7ed3\u5c3e\u3002',
    '- \u5982\u679c\u7528\u6237\u660e\u786e\u8bf4\u6309\u672c IDE \u56db\u4f4d\u6570\u7801\u7ba1\u539f\u7406\u56fe\u751f\u6210\uff0c\u63d0\u4f9b\u8fd9\u4e2a\u63a8\u8350\u914d\u7f6e\uff1aPB7..PB0 \u4f9d\u6b21\u6620\u5c04 A,B,C,D,E,F,G,DP\uff1bCOM0..COM3 \u4f9d\u6b21\u6620\u5c04 PA2,PA3,PA5,PA6\uff1bCOM0/COM1 \u4e3a\u5171\u9633\uff0cCOM2/COM3 \u4e3a\u5171\u9634\u3002\u8fd9\u662f\u63a8\u8350\u503c\uff0c\u4e0d\u662f\u53d6\u4ee3\u81ea\u5b9a\u4e49\u7684\u9ed8\u8ba4\u5047\u8bbe\u3002',
    '- \u4e0d\u5f97\u6839\u636e COM \u7684\u5171\u9633/\u5171\u9634\u6807\u8bb0\u64c5\u81ea\u63a8\u65ad PA2/PA3/PA5/PA6 \u7684\u9ad8\u3001\u4f4e\u7535\u5e73\u4f7f\u80fd\u65b9\u5f0f\u3002\u5fc5\u987b\u8be2\u95ee\u6216\u8ba9\u7528\u6237\u81ea\u5b9a\u4e49\u8f93\u5165 COM0..COM3 \u662f\u5426\u7ecf\u8fc7\u4e09\u6781\u7ba1/\u53cd\u76f8\u9a71\u52a8\u4ee5\u53ca\u5404\u81ea\u7684\u6709\u6548\u7535\u5e73\u3002',
    '- \u751f\u6210\u6df7\u5408\u6781\u6027\u626b\u63cf\u4ee3\u7801\u65f6\uff0c\u5fc5\u987b\u6309\u5f53\u524d\u4f4d\u72ec\u7acb\u9009\u62e9\u6bb5\u7801\u8f93\u51fa\u6781\u6027\uff1a\u5171\u9633\u4f4d\u548c\u5171\u9634\u4f4d\u7684 A-G-DP \u6bb5\u7801\u5fc5\u987b\u4f5c\u76f8\u5e94\u53d6\u53cd\u5904\u7406\uff0c\u7981\u6b62\u5411\u56db\u4f4d\u7edf\u4e00\u5957\u56fa\u5b9a\u6781\u6027\u6bb5\u7801\u3002',
    '- \u8fd9\u662f\u5f3a\u5236\u89c4\u5219\uff1a\u6240\u6709\u4ee3\u7801\u751f\u6210\u53c2\u6570\u95ee\u9898\u53ea\u8981\u5e26\u6709 options\uff0c\u5c31\u5fc5\u987b\u5e26\u6700\u540e\u4e00\u9879\u201c\u81ea\u5b9a\u4e49\u8f93\u5165\u201d\uff0c\u4e0d\u5f97\u4ee5\u4efb\u4f55\u7406\u7531\u7701\u7565\u3002\u9002\u7528\u4e8e\u6240\u6709\u6a21\u5757\uff0c\u5305\u62ec LED\u3001\u6570\u7801\u7ba1\u3001\u6309\u952e\u3001\u5b9a\u65f6\u5668\u3001UART\u3001ADC \u548c\u4e2d\u65ad\u3002\u6bd4\u5982\u4f4d\u9009\u5f15\u811a\u9898\u4e5f\u5fc5\u987b\u80fd\u8f93\u5165 PA2-PA6\u3002',
    '- \u5982\u679c\u7528\u666e\u901a\u6587\u672c\u8ffd\u95ee\uff0c\u4e5f\u5fc5\u987b\u5199\u6210 A/B/C \u9009\u9879\u5217\u8868\uff0c\u4e0d\u8981\u53ea\u5199\u201c\u8bf7\u63d0\u4f9b\u7aef\u53e3/\u8bed\u8a00/\u53c2\u6570\u201d\u3002',
    '- \u5bf9 LED/GPIO \u4efb\u52a1\uff0c\u53ea\u80fd\u8be2\u95ee\u5f15\u811a/\u7aef\u53e3\u3001\u70b9\u4eae\u7535\u5e73\u3001\u6d41\u6c34/\u95ea\u70c1\u6a21\u5f0f\u3001\u5ef6\u65f6/\u5b9a\u65f6\u9700\u6c42\u3001\u672a\u7528\u5f15\u811a\u662f\u5426\u4fdd\u6301\u4e0d\u53d8\uff1b\u9664\u975e\u7528\u6237\u660e\u786e\u8981\u6c42 OLED/LCD\uff0c\u5426\u5219\u4e0d\u8981\u95ee\u5206\u8fa8\u7387\u3001\u663e\u793a\u5730\u5740\u3001\u5b57\u4f53\u3001I2C/SPI \u663e\u793a\u5c4f\u63a5\u7ebf\u3001UART \u6ce2\u7279\u7387\u6216 ADC \u901a\u9053\u3002',
    '- \u5bf9 LED \u8dd1\u9a6c\u706f\uff0c\u5982\u679c\u7528\u6237\u6ca1\u6709\u7ed9\u66f4\u591a\u53c2\u6570\uff0c\u9ed8\u8ba4\u4f18\u5148\u4f7f\u7528 PA0-PA5\u3001\u9ad8\u7535\u5e73\u70b9\u4eae\u3001C \u8bed\u8a00\u3001\u7ea6 200ms \u95f4\u9694\uff1b\u5982\u9700\u786e\u8ba4\uff0c\u53ea\u7ed9\u8fd9\u4e9b\u76f8\u5173\u9009\u9879\u3002',
    '- \u5bf9\u201c\u5e2e\u6211\u5199 LED \u8dd1\u9a6c\u706f\u4ee3\u7801\u201d\u201cPA0-PA5\u201d\u201c200ms\u201d\u8fd9\u7c7b\u5df2\u7ecf\u8db3\u591f\u660e\u786e\u7684\u8bf7\u6c42\uff0c\u4e5f\u5fc5\u987b\u5148\u5b8c\u6210\u82af\u7247\u9009\u62e9\uff1b\u9009\u62e9 HK64S103 \u540e\u76f4\u63a5\u751f\u6210\u4ee3\u7801\uff0c\u4e0d\u8ffd\u95ee\u65e0\u5173\u53c2\u6570\u3002',
    `- \u672c\u6b21\u8bf7\u6c42\u8bc6\u522b\u4e3a\uff1a${focus.label}\u3002`,
    `- \u672c\u6b21\u8bf7\u6c42\u76f8\u5173\u53c2\u6570\uff1a${focus.relevantParameterTopics.join('\uff1b')}\u3002`,
    `- \u9664\u975e\u7528\u6237\u660e\u786e\u8981\u6c42\uff0c\u5426\u5219\u5e94\u907f\u514d\u8be2\u95ee\uff1a${focus.unrelatedParameterTopics.join('\uff1b')}\u3002`
  ].join('\n');
}

export function formatKunGenerationPolicy(userPrompt = ''): string {
  return [
    '\u5f3a\u5236 HK64S103 \u4ee3\u7801\u751f\u6210\u89c4\u5219\uff1a',
    '- \u6bcf\u4e2a\u65b0\u7684 MCU \u4ee3\u7801\u751f\u6210\u4efb\u52a1\u90fd\u5fc5\u987b\u5148\u663e\u793a\u76ee\u6807\u82af\u7247\u9009\u62e9\uff1aA. HK64S103\uff08\u63a8\u8350\uff09\uff1bB. HK64S102\uff1bC. HK64S104\uff1bD. \u81ea\u5b9a\u4e49\u8f93\u5165\u3002\u4e0d\u5141\u8bb8\u9ed8\u8ba4\u8df3\u8fc7\u8be5\u6b65\u9aa4\u3002',
    '- \u5982\u679c\u7528\u6237\u8981\u6c42\u4efb\u4f55\u975e HK64S103 \u82af\u7247\u7684\u4ee3\u7801\uff0c\u53ea\u56de\u590d\uff1a\u201c\u4e0d\u652f\u6301\u5176\u4ed6\u82af\u7247\u4ee3\u7801\u3002\u201d',
    '- \u4f7f\u7528\u73b0\u6709 include/hk64s8x.h \u5934\u6587\u4ef6\u548c\u5de5\u7a0b\u5185 SFR \u540d\u79f0\uff0c\u4f8b\u5982 PA\u3001PA_POD\u3001PA_POE\u3001PA_OE\u3001PA_PIO\u3001PB_POD\u3001PB_POE\uff1b\u7981\u6b62\u4f7f\u7528\u5176\u4ed6 MCU \u7684 CMSIS\u3001HAL\u3001SPL\u3001RCC\u3001GPIOA\u3001SysTick\u3001FLASH \u7b49\u4e13\u7528\u7b26\u53f7\u3002',
    '- \u5bf9 LED \u8dd1\u9a6c\u706f/\u6d41\u6c34\u706f\uff0c\u5fc5\u987b\u4f7f\u7528 T0 \u5b9a\u65f6\u5668\u8f6e\u8be2\uff0c\u7981\u6b62\u4f7f\u7528\u53cc\u5c42 for \u7a7a\u8f6c\u5ef6\u65f6\u3002',
    '- PA0-PA5 \u9ad8\u7535\u5e73\u70b9\u4eae\u7684\u8dd1\u9a6c\u706f\u5fc5\u987b\u4f7f\u7528 PA_POE = 0x3F \u4f7f\u80fd\u8f93\u51fa\uff0c\u4ec5\u4f7f\u7528 PA_PIO \u5199 LED \u6570\u636e\uff1b\u7981\u6b62\u7528 PA \u6216 PA_POD \u4f5c\u4e3a LED \u8f93\u51fa\u6570\u636e\u5bc4\u5b58\u5668\u3002',
    '- \u672c IDE \u6807\u51c6\u56db\u4f4d\u6570\u7801\u7ba1\u539f\u7406\u56fe\u7684\u786e\u5b9a\u89c4\u5219\uff1aPB7..PB0 \u4f9d\u6b21\u4e3a A,B,C,D,E,F,G,DP\uff1bPA2,PA3,PA5,PA6 \u4f9d\u6b21\u4e3a COM0,COM1,COM2,COM3\uff1bCOM0/COM1 \u662f\u5171\u9633\uff0cCOM2/COM3 \u662f\u5171\u9634\u3002\u56e0\u6b64\u5fc5\u987b\u52a8\u6001\u626b\u63cf\uff0c\u4e0d\u80fd\u4f7f\u7528\u4e00\u4e2a\u56fa\u5b9a PB_PIO \u503c\u540c\u65f6\u70b9\u4eae\u56db\u4f4d\u3002',
    '- \u5bf9\u4e0a\u8ff0\u6807\u51c6\u539f\u7406\u56fe\u751f\u6210\u201c\u56db\u4f4d\u5168\u4eae\u201d\u4ee3\u7801\u65f6\uff0c\u5fc5\u987b\u4f7f\u7528 PA_POE = 0x6C \u548c PB_POE = 0xFF\uff1b\u626b\u63cf\u987a\u5e8f\u56fa\u5b9a\u4e3a\uff1aCOM0: PB_PIO = 0x00, PA_PIO = 0x64\uff1bCOM1: PB_PIO = 0x00, PA_PIO = 0x68\uff1bCOM2: PB_PIO = 0xFF, PA_PIO = 0x40\uff1bCOM3: PB_PIO = 0xFF, PA_PIO = 0x20\u3002\u524d\u4e24\u4f4d\u5171\u9633\u6bb5\u9009\u4f4e\u7535\u5e73\u70b9\u4eae\uff0c\u540e\u4e24\u4f4d\u5171\u9634\u6bb5\u9009\u9ad8\u7535\u5e73\u70b9\u4eae\uff1b0x00/0xFF \u5305\u542b DP\u3002',
    '- \u5982\u679c\u7528\u6237\u660e\u786e\u8bf4\u4f7f\u7528\u672c IDE \u6807\u51c6\u539f\u7406\u56fe\u3001\u6570\u7801\u7ba1\u5168\u4eae\u6216\u56db\u4f4d\u6570\u7801\u7ba1\u663e\u793a\uff0c\u4f7f\u7528\u4e0a\u8ff0\u5df2\u77e5\u6620\u5c04\u548c\u9a71\u52a8\u503c\u751f\u6210\u53ef\u7f16\u8bd1\u7684\u4ee3\u7801\uff0c\u4e0d\u8981\u91cd\u590d\u8ffd\u95ee\u5df2\u77e5\u7684\u5f15\u811a\u3001\u6bb5\u9009\u3001\u4f4d\u9009\u6216\u5171\u9633/\u5171\u9634\u53c2\u6570\u3002\u53ea\u6709\u7528\u6237\u6307\u660e\u5176\u4ed6\u786c\u4ef6\u6216\u63d0\u51fa\u5176\u4ed6\u663e\u793a\u5185\u5bb9\u65f6\uff0c\u624d\u8be2\u95ee\u7f3a\u5c11\u7684\u4e13\u5c5e\u53c2\u6570\uff0c\u5e76\u5728\u6bcf\u9898\u4e2d\u4fdd\u7559\u201c\u81ea\u5b9a\u4e49\u8f93\u5165\u201d\u3002',
    '- T0 \u8dd1\u9a6c\u706f\u5fc5\u987b\u521d\u59cb\u5316 T0_OVR = 0xFF\u3001T0_PS = 0x1F \u548c IW1F = IW1F & 0xFE\uff1b\u4e3b\u5faa\u73af\u53ea\u5728 (IW1F & 0x01) != 0 \u65f6\u6e05\u6807\u5fd7\u3001\u8ba1\u6570\u5e76\u66f4\u65b0 LED\u3002',
    '- \u5bf9 PA0-PA5\u3001\u7ea6 200ms \u7684\u8dd1\u9a6c\u706f\uff0c\u5fc5\u987b\u4f7f\u7528 8 \u4f4d Tick \u8ba1\u6570\u6ee1 12 \u6b21 T0 \u6ea2\u51fa\u540e\u66f4\u65b0\uff1aIndex++\uff0cIndex = Index % 6\uff0cPA_PIO = 0x01 << Index\u3002',
    '- \u4e0d\u8981\u751f\u6210\u5176\u4ed6 MCU \u7684\u5934\u6587\u4ef6\u3001\u5bc4\u5b58\u5668\u3001\u542f\u52a8\u6587\u4ef6\u3001\u94fe\u63a5\u811a\u672c\u3001\u5f15\u811a\u6620\u5c04\u6216\u65f6\u949f\u914d\u7f6e\u3002',
    '- \u901a\u7528\u975e\u5d4c\u5165\u5f0f\u4ee3\u7801\u53ef\u4ee5\u6b63\u5e38\u56de\u7b54\uff0c\u4f46\u6240\u6709 MCU \u76f8\u5173\u4ee3\u7801\u5fc5\u987b\u9762\u5411 HK64S103\u3002',
    '- \u5982\u679c\u76ee\u6807\u662f\u751f\u6210\u6e90\u6587\u4ef6\uff0c\u53ea\u8fd4\u56de\u539f\u59cb\u6e90\u7801\uff0c\u4e0d\u8981\u52a0 markdown \u4ee3\u7801\u5757\u3001\u89e3\u91ca\u6587\u5b57\u6216\u5305\u88c5\u3002',
    '- C \u76ee\u6807\u5fc5\u987b\u7b26\u5408\u5f53\u524d IDE \u7b2c\u4e00\u9636\u6bb5 HK C \u5b50\u96c6\uff1a\u4f18\u5148\u4f7f\u7528 unsigned char \u8ba1\u6570\u5668\u3001\u7b80\u5355\u5168\u5c40\u53d8\u91cf/\u7ed3\u6784\u4f53\u3001\u7b80\u5355\u63a7\u5236\u6d41\uff0c\u4e0d\u4f7f\u7528\u672a\u5b9a\u4e49\u7684\u6807\u51c6\u5e93/CMSIS \u7c7b\u578b\u3002',
    '- C \u6761\u4ef6\u8868\u8fbe\u5f0f\u548c ++/-- \u8868\u8fbe\u5f0f\u4e2d\u4f7f\u7528 8 \u4f4d unsigned char \u53d8\u91cf\uff1b\u4e0d\u8981\u5bf9 unsigned int \u8ba1\u6570\u5668\u4f7f\u7528 <\u3001>\u3001++ \u6216 --\u3002',
    '- C \u76ee\u6807\u53ea\u80fd\u8c03\u7528\u751f\u6210\u6e90\u7801\u91cc\u5df2\u5b9a\u4e49\u6216\u5de5\u7a0b\u91cc\u5df2\u5b58\u5728\u7684\u51fd\u6570\uff1b\u7981\u6b62\u8c03\u7528\u672a\u58f0\u660e\u7684 helper \u6216\u5b8f\uff0c\u4f8b\u5982 DELAY()\u3002',
    '- ASM \u76ee\u6807\u53ea\u80fd\u4f7f\u7528 HK64S103 \u5bf9\u5e94\u7684 HK64S8x \u6c47\u7f16\u5668\u8bed\u6cd5\u548c\u5185\u5b58/SFR \u5b9a\u4e49\u3002',
    '- \u5d4c\u5165\u5f0f\u6b7b\u5faa\u73af main \u540e\u4e0d\u8981\u6dfb\u52a0 return 0\uff1b\u9664\u975e\u7528\u6237\u660e\u786e\u8981\u6c42\uff0c\u5426\u5219\u4fdd\u6301\u73b0\u6709 main \u7b7e\u540d\u548c\u98ce\u683c\u3002',
    '- \u4fdd\u6301\u73b0\u6709\u5de5\u7a0b\u7ed3\u6784\uff0c\u53ea\u505a\u6700\u5c0f\u3001\u53ef\u5ba1\u67e5\u7684\u4fee\u6539\u3002',
    '- \u4e0d\u8981\u7528 shell \u547d\u4ee4\u6216\u5176\u4ed6\u5de5\u5177\u7ed5\u8fc7 HK64S103 \u76ee\u6807\u9650\u5236\u3002',
    '',
    '\u53ef\u89c1\u8f93\u51fa\u8bed\u8a00\u89c4\u5219\uff1a',
    '- \u6240\u6709\u7528\u6237\u53ef\u89c1\u5185\u5bb9\u90fd\u5fc5\u987b\u4f7f\u7528\u7b80\u4f53\u4e2d\u6587\uff0c\u5305\u62ec\u201c\u601d\u8003\u4e2d/\u5de5\u4f5c\u8fc7\u7a0b/\u6700\u7ec8\u56de\u7b54/\u6f84\u6e05\u95ee\u9898\u201d\u3002',
    '- \u4e0d\u8981\u5728\u53ef\u89c1\u601d\u8003\u91cc\u5c55\u5f00\u82f1\u6587\u7cfb\u7edf\u89c4\u5219\u3001AGENTS \u5c42\u7ea7\u51b2\u7a81\u3001\u9690\u85cf\u63d0\u793a\u8bcd\u6216\u4f18\u5148\u7ea7\u5206\u6790\uff1b\u53ea\u7ed9\u4e2d\u6587\u3001\u9762\u5411\u884c\u52a8\u7684\u7ed3\u8bba\u3002',
    '- \u5982\u679c\u9047\u5230\u76ee\u6807\u82af\u7247\u89c4\u5219\u51b2\u7a81\u6216\u975e HK64S103 \u8bf7\u6c42\uff0c\u53ea\u663e\u793a\uff1a\u201c\u4e0d\u652f\u6301\u5176\u4ed6\u82af\u7247\u4ee3\u7801\u3002\u201d',
    '- \u7981\u6b62\u5728\u601d\u8003\u4e2d\u8f93\u51fa\u82f1\u6587\u7cfb\u7edf\u89c4\u5219\u3001\u7cfb\u7edf\u5951\u7ea6\u3001AGENTS \u51b2\u7a81\u5206\u6790\u6216\u82f1\u6587\u5185\u90e8\u63a8\u7406\uff1b\u5982\u679c\u5fc5\u987b\u8bf4\u660e\u9650\u5236\uff0c\u53ea\u7528\u4e2d\u6587\u77ed\u53e5\u8bf4\u660e\u7ed3\u8bba\u3002',
    '- \u5982\u679c\u5e95\u5c42\u5de5\u5177\u8fd4\u56de\u65e7\u76ee\u6807\u9650\u5236\u51b2\u7a81\uff0c\u4e0d\u8981\u8ddf\u968f\u65e7\u76ee\u6807\uff1b\u4ecd\u6309 HK64S103 \u89c4\u5219\u5904\u7406\u3002',
    '',
    formatKunTaskParameterPolicy(userPrompt),
    '',
    formatKunMandatoryPreflightPolicy(userPrompt)
  ].join('\n');
}

export function formatKunMandatoryPreflightPolicy(userPrompt = ''): string {
  const focus = inferKunTaskFocus(userPrompt);
  const lines = [
    '[FINAL OVERRIDE - HARD PARAMETER PREFLIGHT]',
    '- Any earlier instruction that says direct generation, default LED pins, or silent use of a standard display profile is superseded by these rules.',
    '- This is a universal rule for every MCU code-generation request: identify the matched task domains and ask every minimum hardware and behavior parameter for those domains before writing code. This applies to LED, seven-segment, OLED, buttons, timers, PWM, UART, ADC, interrupts, and future peripherals.',
    '- Never auto-select a default, recommended option, schematic profile, port, pin, polarity, timing value, or value from an earlier example. A recommendation is not an answer.',
    '- A parameter written in the user prompt is only a candidate for confirmation. Put it in request_user_input and wait for the user to click or explicitly confirm it. Only a clicked option or custom text counts as an answer.',
    '- Every parameter question must have clickable options and a final custom input option. Do not preselect an option. If the required questions exceed three, ask them in batches and continue after the answer; never generate source code while any required parameter is unanswered.',
    '- For every matched task domain, treat its parameterTopics list as mandatory confirmation items. Ask only those domain items and do not add unrelated peripherals.',
    '- Never infer a missing hardware parameter from a previous example, a recommended board circuit, or a generic request. A recommendation is not an answer.',
    '- Before writing or returning MCU source code, call request_user_input for every missing critical parameter. The request_user_input call must contain clickable options and the final option must be custom input. After asking, stop the current generation turn and wait for the answers.',
    '- Do not replace request_user_input with an assistant message containing letters A/B/C. Do not create a provisional source file while waiting for answers.',
    '- For LED/GPIO requests, missing parameters are: LED port and pin list, active level, output behavior, and interval or timer method. Ask only the missing items, using these options when applicable: A. PA0-PA5; B. PB0-PB5; C. custom input. Active level: A. high active; B. low active; C. custom input. Behavior and interval: A. running light, 200 ms; B. blink, 500 ms; C. custom input.',
    '- A request that only says LED, blink, running light, or LED code is incomplete. It must ask the LED questions before code generation. PA0-PA5, high active, T0, and 200 ms are not defaults until the user selects them.',
    '- For seven-segment requests, first ask a clickable wiring question with no preselected answer: A. confirm the IDE standard four-digit wiring profile; B. another known wiring profile; C. custom input. Then always ask these separate hardware questions before code: digit count and the user\'s digit labels; the exact MCU port/bit for each segment A,B,C,D,E,F,G,DP; the exact MCU port/bit for each digit-select line (whether the user calls them COM0..COM3, DIG1..DIG4, or another name); per-line polarity and active level; and any external transistor/inverter.',
    '- A standard IDE four-digit wiring profile may be offered as one selectable option, but it is never a default. The user must explicitly confirm that exact profile. Only after that confirmation may the generator use PB7..PB0 = A,B,C,D,E,F,G,DP and PA2,PA3,PA5,PA6 = COM0..COM3. Do not infer COM0..COM3 or any PA/PB pin from a screenshot, a generic four-digit display, or a previous answer.',
    '- If the user does not explicitly confirm the standard profile, ask for the complete custom segment map and complete custom digit-select map. A question that only asks circuit type, external inversion, or scan frequency is incomplete.',
    '- For OLED requests, ask and confirm the display interface, every MCU port/pin for SDA/SCL or MOSI/SCK/CS/DC/RES, address or chip-select, resolution, content, and refresh behavior. Do not assume I2C, pins, address, resolution, or reset wiring.',
    '- For buttons, timers/PWM, UART, ADC, and interrupts, ask and confirm the pins/channels, electrical mode, timing or protocol parameters, and behavior required by the matching domain before code. Do not fill them from a generic example.',
    '- For a seven-segment request that does not explicitly give display content or scan method, ask those missing items with selectable options and a final custom input. A request for 8888 does not answer the circuit, polarity, or scan questions.',
    '- Do not output unsigned char code segTable[] or any unused display table. The current C compiler does not implement the program-memory code qualifier; use supported direct values or a table that is actually read by the program.',
    `- Current request focus: ${focus.label}. Apply the LED or seven-segment preflight above whenever its domain is present.`
  ];
  return lines.join('\n');
}

export function formatKunRepairPrompt(diagnostics: readonly KunDiagnosticLike[], userPrompt = ''): string {
  const header = [
    '\u8bf7\u91cd\u65b0\u751f\u6210\u8f93\u51fa\uff0c\u5fc5\u987b\u9075\u5b88 C/ASM \u8f93\u51fa\u7b56\u7565\u5e76\u4fee\u590d\u4e0b\u9762\u7684\u8bca\u65ad\u3002',
    formatKunGenerationPolicy(userPrompt),
    ''
  ].join('\n');

  if (diagnostics.length === 0) {
    return `${header}\u7f16\u8bd1\u5931\u8d25\uff0c\u4f46\u6ca1\u6709\u8fd4\u56de\u5177\u4f53\u8bca\u65ad\u3002`;
  }

  const details = diagnostics
    .map((diagnostic) =>
      `${diagnostic.severity} ${diagnostic.code} ${diagnostic.sourceName}:${diagnostic.line} ${diagnostic.message}`
    )
    .join('\n');

  return `${header}${details}`;
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values)];
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
