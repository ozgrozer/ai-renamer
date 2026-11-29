// Puts a template's fields together into a filename (without the extension).
// The text around the fields stays, a field without a value is left out
const moment = require('moment')

const { limitLength } = require('./format-filename')
const { aiFields, getTokens, fileFields, builtInKeys } = require('./fields')

// Characters a filename cannot have on Windows or macOS
// eslint-disable-next-line no-control-regex
const illegal = /[/\\:*?"<>|\u0000-\u001f]/g

// What goes between the words of an amount or a number in each case style
const joiners = {
  noCase: ' ',
  dotCase: '.',
  snakeCase: '_',
  capitalCase: ' ',
  sentenceCase: ' ',
  constantCase: '_',
  pascalSnakeCase: '_'
}

// The dates the AI writes and the ones read from files
const dateInputs = [
  moment.ISO_8601,
  'YYYY-MM-DD',
  'YYYY/MM/DD',
  'YYYY.MM.DD',
  'YYYY-MM',
  'YYYY'
]

// Custom fields are text
const getKind = ({ key }) =>
  [...aiFields, ...fileFields].find(field => field.key === key)?.kind || 'text'

const formatDate = ({ value, dateFormat }) => {
  const date =
    value instanceof Date
      ? moment(value)
      : moment(String(value).trim(), dateInputs, true)
  return date.isValid() ? date.format(dateFormat || 'YYYY-MM-DD') : ''
}

// The case style like format-filename.js, No case keeps the text as it is
const formatText = async ({ text, caseStyle }) => {
  if (caseStyle === 'noCase') return text.replace(/\s+/g, ' ')
  const changeCase = await import('change-case')
  return (changeCase[caseStyle] || changeCase.kebabCase)(text)
}

const formatValue = async ({ kind, value, caseStyle, dateFormat }) => {
  if (value === null || value === undefined || value === '') return ''
  if (kind === 'date') return formatDate({ value, dateFormat })

  const text = String(value).replace(illegal, '').trim()
  if (!text || kind === 'original') return text
  if (kind === 'raw') return text.split(/\s+/).join(joiners[caseStyle] ?? '-')
  return formatText({ text, caseStyle })
}

/*
  The text between the fields, like "_" in "{date}_{company}", belongs to the
  field after it. So a field without a value takes the text in front of it
  along, or the text after it when it is the first field with a value, and
  "{date}_{company}_{amount}" without a company is "date_amount"
*/
const joinParts = ({ pattern, parts }) => {
  const literals = String(pattern).split(/\{[^{}]*\}/)
  let name = ''
  let kept = 0
  parts.forEach((part, index) => {
    if (!part) return
    name += kept ? literals[index] : ''
    name += part
    kept += 1
  })
  return `${literals[0]}${name}${literals[literals.length - 1]}`
}

const countChars = ({ text }) => Array.from(text).length

// Over the limit, the title is shortened first, then custom fields and the
// other text fields. Dates, amounts, numbers and the original name are never
// cut, so a name can stay longer than the limit
const shortenParts = ({ keys, parts, limit, pattern }) => {
  const custom = keys.filter(key => !builtInKeys.includes(key))
  const order = ['title', ...custom, 'type', 'person', 'company']
  const length = () => countChars({ text: joinParts({ parts, pattern }) })

  order.forEach(key => {
    keys.forEach((tokenKey, index) => {
      if (tokenKey !== key || !parts[index] || length() <= limit) return
      const room = limit - (length() - countChars({ text: parts[index] }))
      parts[index] =
        room >= 3 ? limitLength({ maxChars: room, filename: parts[index] }) : ''
    })
  })
  return parts
}

const buildName = async ({ values, template, maxChars, caseStyle }) => {
  const { pattern, dateFormat } = template
  const keys = getTokens({ pattern })
  // {date} without a date the AI could read is the photo or created date
  const date = [values.date, values.taken, values.created].find(
    value => value && formatDate({ value, dateFormat })
  )
  const filled = { ...values, date }

  const parts = await Promise.all(
    keys.map(key =>
      formatValue({
        caseStyle,
        dateFormat,
        value: filled[key],
        kind: getKind({ key })
      })
    )
  )
  const limit = parseInt(maxChars, 10) || 255
  shortenParts({ keys, parts, limit, pattern })

  const name = joinParts({ parts, pattern })
    .trim()
    .replace(/^[\s._-]+|[\s._-]+$/g, '')
  if (name) return Array.from(name).slice(0, 250).join('')

  // None of the fields was found, the title or the original name is used
  const title = await formatValue({
    caseStyle,
    kind: 'text',
    value: values.title
  })
  return (
    limitLength({ filename: title, maxChars: limit }) ||
    values.original ||
    'untitled'
  )
}

module.exports = buildName
