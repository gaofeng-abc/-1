export function isHkIdeProjectResult(text: string): boolean {
  const isCCode = /```(?:c|C)\b|^\s*#include\s+[<\"]|\b(?:void|int)\s+main\s*\(/m.test(text)
  const isGeneratedProjectMessage =
    /(?:\u5df2(?:\u751f\u6210|\u521b\u5efa|\u66f4\u65b0)|\u751f\u6210\u5b8c\u6210|\u5de5\u7a0b\u521b\u5efa\u6210\u529f).{0,120}(?:main\.(?:c|h)|\.hkproj|\u4ee3\u7801|\u5de5\u7a0b)|(?:\u5199\u5165|\u4fdd\u5b58\u5230).{0,120}(?:main\.(?:c|h)|\.hkproj)|(?:main\.(?:c|h)|\.hkproj).{0,120}(?:\u5df2\u751f\u6210|\u5df2\u521b\u5efa|\u5df2\u66f4\u65b0|\u5df2\u5199\u5165)/i.test(text)

  return isCCode || isGeneratedProjectMessage
}
