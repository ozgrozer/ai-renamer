const path = require('path')

const supportedExtensions = require('../files/supported-extensions')

// Turns the model's answer into a filename. Models often ignore the
// "Maximum length" line in the prompt, so the length is enforced here too
const separators = /[\s._/-]/
const trailingSeparators = /[\s._/-]+$/
const upperLetter = /\p{Lu}/u
const lowerOrDigit = /[\p{Ll}\p{N}]/u
// Characters a filename cannot have on Windows or macOS
// eslint-disable-next-line no-control-regex
const illegal = /[/\\:*?"<>|\u0000-\u001f]/g
// Small models copy the case style of the prompt into the name, like
// "christmas-rings-snake-case"
const caseNames =
  /[\s_-]*\b(no|dot|path|camel|kebab|snake|train|pascal|capital|constant|sentence|pascal[\s_-]?snake)[\s_-]?case\b/gi

// Reasoning models put their thinking first
const removeThinking = ({ text }) =>
  text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim()

// The file extension a model added, like the .jpg in "beach-sunset.jpg"
const removeExtension = ({ name }) => {
  const ext = path.extname(name).toLowerCase()
  return supportedExtensions.includes(ext) ? name.slice(0, -ext.length) : name
}

/*
  The name in a chatty answer like "Here is a filename:\n\n**beach-sunset**"
  or "Filename: beach-sunset". Lines that only lead to the name (ending with
  a colon) are dropped, and the first line that is not a sentence is used
*/
const cleanReply = ({ reply }) => {
  const lines = removeThinking({ text: String(reply || '') })
    .replace(/```[a-z]*/gi, '\n')
    .split('\n')
    .map(line => line.trim())
    .filter(line => line && !line.endsWith(':'))

  const line =
    lines.find(
      item => !/[.!?]$/.test(item) && item.split(/\s+/).length <= 12
    ) ||
    lines[0] ||
    ''

  const name = line
    // A list item like "1. beach-sunset" or "- beach-sunset"
    .replace(/^(\d+[.)]|[-*•])\s+/, '')
    .replace(/^(new\s+)?(file\s*name|filename|name)\s*[:=]\s*/i, '')
    .replace(/^[\s"'`*_[\](){}<>]+|[\s"'`*_[\](){}<>,;:!?]+$/g, '')

  return removeExtension({ name })
    .replace(caseNames, '')
    .replace(illegal, '')
    .trim()
}

const transformCase = async ({ filename, caseStyle }) => {
  const changeCase = await import('change-case')
  try {
    return changeCase[caseStyle](filename)
  } catch (err) {
    return changeCase.kebabCase(filename)
  }
}

// Cuts at a word break (a separator, or a capital in camelCase) in the last
// half of the limit, so a word is not cut in half. Without one, cuts at the limit
const limitLength = ({ filename, maxChars }) => {
  const limit = parseInt(maxChars, 10)
  const chars = Array.from(filename)
  if (!(limit > 0) || chars.length <= limit) return filename

  const isBreak = ({ index }) =>
    separators.test(chars[index]) ||
    (upperLetter.test(chars[index]) && lowerOrDigit.test(chars[index - 1]))

  let end = limit
  while (end > Math.ceil(limit / 2) && !isBreak({ index: end })) end -= 1
  if (!isBreak({ index: end })) end = limit

  const limited = chars.slice(0, end).join('').replace(trailingSeparators, '')
  return limited || chars.slice(0, limit).join('')
}

const formatFilename = async ({ content, caseStyle, maxChars }) => {
  const text = cleanReply({ reply: content })
  // No case keeps the model's text, only line breaks and extra spaces go
  const filename =
    caseStyle === 'noCase'
      ? text.replace(/\s+/g, ' ')
      : await transformCase({ caseStyle, filename: text })

  // Windows does not allow a name that ends with a dot or a space
  return limitLength({ filename, maxChars }).replace(/[. ]+$/, '')
}

module.exports = formatFilename
module.exports.cleanReply = cleanReply
// naming/build-name.js cuts the parts of a template's name with it
module.exports.limitLength = limitLength
