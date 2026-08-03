export type AssistantChoiceOption = {
  label: string
  value: string
  custom: boolean
}

export type AssistantChoiceQuestion = {
  label: string
  text: string
  options: AssistantChoiceOption[]
}

export type AssistantChoicePrompt = {
  introduction: string
  questions: AssistantChoiceQuestion[]
}

const QUESTION_PATTERN = /^\s*(\d{1,2})[.\u3001\uff09)]\s*(.+?)\s*$/
const OPTION_PATTERN = /^\s*(?:[-*+]\s*)?([A-Da-d])[.\u3001\uff09):\uff1a]\s*(.+?)\s*$/
const CUSTOM_OPTION_PATTERN = /(?:\u81ea\u5b9a\u4e49|\u5176\u4ed6|\u81ea\u5df1\u8f93\u5165|other)/i

function normalizeLines(input: string): string[] {
  return input.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
}

function trimMarkdown(value: string): string {
  return value.replace(/^\*\*(.+)\*\*$/, '$1').trim()
}

function isQuestionLine(line: string): RegExpMatchArray | null {
  return line.match(QUESTION_PATTERN)
}

function parseQuestionAt(
  lines: string[],
  start: number
): { question: AssistantChoiceQuestion; end: number } | null {
  const match = isQuestionLine(lines[start])
  if (!match) return null

  const options: AssistantChoiceOption[] = []
  let index = start + 1
  while (index < lines.length && lines[index].trim() === '') index += 1

  while (index < lines.length) {
    const optionMatch = lines[index].match(OPTION_PATTERN)
    if (!optionMatch) break
    const label = optionMatch[1].toUpperCase()
    const value = trimMarkdown(optionMatch[2])
    if (!value) return null
    options.push({
      label,
      value,
      custom: CUSTOM_OPTION_PATTERN.test(value)
    })
    index += 1
    while (index < lines.length && lines[index].trim() === '') index += 1
  }

  if (options.length < 2 || options.length > 4) return null
  return {
    question: {
      label: match[1],
      text: trimMarkdown(match[2]),
      options
    },
    end: index
  }
}

/**
 * Older models sometimes render an A/B/C question as ordinary Markdown instead
 * of calling request_user_input. Recognize the small, unambiguous subset so
 * the answer remains clickable without changing normal assistant responses.
 */
export function parseAssistantChoicePrompt(input: string): AssistantChoicePrompt | null {
  const lines = normalizeLines(input)
  const questions: AssistantChoiceQuestion[] = []
  let firstQuestionStart = -1
  let lastQuestionEnd = -1
  let index = 0

  while (index < lines.length) {
    const parsed = parseQuestionAt(lines, index)
    if (!parsed) {
      index += 1
      continue
    }
    if (firstQuestionStart < 0) firstQuestionStart = index
    questions.push(parsed.question)
    lastQuestionEnd = parsed.end
    index = parsed.end
    if (questions.length === 3) break
  }

  if (questions.length === 0 || firstQuestionStart < 0 || lastQuestionEnd < 0) return null

  const introduction = [
    lines.slice(0, firstQuestionStart).join('\n').trim(),
    lines.slice(lastQuestionEnd).join('\n').trim()
  ]
    .filter(Boolean)
    .join('\n\n')

  return { introduction, questions }
}

export function buildAssistantChoiceResponse(
  prompt: AssistantChoicePrompt,
  values: readonly string[]
): string {
  return prompt.questions
    .map((question, index) => `${question.text}: ${values[index] ?? ''}`)
    .join('\n')
}
