// Reads a template's fields from the model's answer. The prompt asks for JSON,
// small models sometimes answer with "key: value" lines instead, and without
// either the answer's first line is used as the title
const emptyValue = /^(null|none|n\/a|na|unknown|not found|not available|-)?$/i

// Reasoning models put their thinking first, it can hold braces too
const removeThinking = ({ text }) =>
  text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim()

const cleanValue = ({ value }) => {
  if (value === null || value === undefined || typeof value === 'object') {
    return null
  }
  const text = String(value)
    .trim()
    .replace(/^["'`]+|["'`,]+$/g, '')
    .trim()
  return emptyValue.test(text) ? null : text
}

const readJson = ({ text }) => {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start === -1 || end <= start) return null

  try {
    const object = JSON.parse(text.slice(start, end + 1))
    return object && typeof object === 'object' && !Array.isArray(object)
      ? object
      : null
  } catch {
    return null
  }
}

// "key": "value" pairs of a JSON answer that was cut off or is broken
const readPairs = ({ text, keys }) => {
  const object = {}
  const pairs =
    /"([a-z][a-z0-9-]*)"\s*:\s*("(?:[^"\\]|\\.)*"|null|-?\d[\d.,]*)/gi
  for (const [, key, value] of text.matchAll(pairs)) {
    if (keys.includes(key.toLowerCase())) object[key.toLowerCase()] = value
  }
  return Object.keys(object).length ? object : null
}

const readLines = ({ text, keys }) => {
  const object = {}
  text.split('\n').forEach(line => {
    const match =
      /^\s*[-*]?\s*["']?([a-z][a-z0-9-]*)["']?\s*[:=]\s*(.*)$/i.exec(line)
    const key = match?.[1].toLowerCase()
    if (key && keys.includes(key)) object[key] = match[2]
  })
  return Object.keys(object).length ? object : null
}

// Keys are matched without case, a model may answer with "Title"
const pickFields = ({ object, keys }) => {
  const values = Object.fromEntries(
    Object.entries(object).map(([key, value]) => [
      key.trim().toLowerCase(),
      value
    ])
  )
  return Object.fromEntries(
    keys.map(key => [key, cleanValue({ value: values[key] })])
  )
}

const parseFields = ({ content, keys }) => {
  const text = removeThinking({ text: String(content || '') })
  const object =
    readJson({ text }) || readPairs({ text, keys }) || readLines({ text, keys })
  if (object) return pickFields({ keys, object })

  const title = cleanValue({ value: text.split('\n')[0] })
  return { ...pickFields({ keys, object: {} }), title }
}

module.exports = parseFields
