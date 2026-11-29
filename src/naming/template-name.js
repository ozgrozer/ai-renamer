// The steps for name templates: which fields the AI fills in, what is read
// from the file, and the name at the end
const path = require('path')
const fs = require('fs').promises

const buildName = require('./build-name')
const parseFields = require('./parse-fields')
const { readExif } = require('../convert/convert-file')
const {
  aiFields,
  getTokens,
  fileFields,
  customKeyPattern
} = require('./fields')

const fileKeys = fileFields.map(field => field.key)

// A saved template, or a pattern given as it is. --date-format wins
const toTemplate = ({ text, saved, dateFormat }) => {
  if (!saved) {
    return { fields: [], pattern: text, dateFormat: dateFormat || 'YYYY-MM-DD' }
  }
  return {
    pattern: String(saved.pattern || ''),
    fields: Array.isArray(saved.fields) ? saved.fields : [],
    dateFormat: dateFormat || saved.dateFormat || 'YYYY-MM-DD'
  }
}

/*
  The template of --template: a pattern like "{date}_{title}", or the name
  of one saved with --save-template. Returns null without one, and an
  error message when it cannot be used
*/
const readTemplate = ({ value, dateFormat, savedTemplates }) => {
  const text = String(value || '').trim()
  if (!text) return { template: null, fields: [] }

  const saved = savedTemplates?.[text.toLowerCase()]
  if (!saved && !text.includes('{')) {
    return {
      error: `"${text}" is not a template. Use a pattern like "{date}_{title}", or the name of one you saved (see them with --templates)`
    }
  }

  const template = toTemplate({ text, saved, dateFormat })

  const keys = [...new Set(getTokens({ pattern: template.pattern }))]
  if (!keys.length) return { error: `The template "${text}" has no {fields}` }

  const wrongKey = keys.find(key => !customKeyPattern.test(key))
  if (wrongKey !== undefined) {
    return {
      error: `{${wrongKey}} is not a field name. Use lowercase letters, numbers and dashes, like {invoice-total}`
    }
  }

  // A key that is not built in is a field of its own, the AI looks for
  // what its name says, like {author}
  const fields = keys
    .filter(key => !fileKeys.includes(key))
    .map(key => {
      const field =
        aiFields.find(item => item.key === key) ||
        template.fields.find(item => item.key === key)
      return {
        key,
        description: field?.description || `the ${key.replace(/-/g, ' ')}`
      }
    })

  return { fields, template }
}

// The dates from the file system, missing where a drive does not keep them
const readDate = ({ date }) => (date && date.getTime() > 0 ? date : null)

const readFileValues = async ({ filePath, fileType, exifData }) => {
  const stats = await fs.stat(filePath).catch(() => null)

  // A template of file fields only does not convert the file, so the
  // photo date is read here
  const isPhoto = fileType === 'image' || fileType === 'raw'
  const exif =
    exifData === undefined && isPhoto
      ? await readExif({ input: filePath })
      : exifData

  const taken = exif?.DateTimeOriginal || exif?.CreateDate
  return {
    today: new Date(),
    original: path.parse(filePath).name,
    modified: readDate({ date: stats?.mtime }),
    taken: taken instanceof Date ? taken : null,
    created: readDate({ date: stats?.birthtime })
  }
}

// The template's name from the model's answer and the file's own values
const nameFromAnswer = async ({
  answer,
  fields,
  maxChars,
  template,
  caseStyle,
  fileValues
}) => {
  const keys = fields.map(field => field.key)
  const values = keys.length ? parseFields({ keys, content: answer }) : {}
  return buildName({
    template,
    maxChars,
    caseStyle,
    values: { ...values, ...fileValues }
  })
}

module.exports = { readTemplate, nameFromAnswer, readFileValues }
