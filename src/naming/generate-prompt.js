const path = require('path')
const moment = require('moment')

const notes = {
  pdf: 'The image is the first page of a scanned PDF.',
  video:
    'The image shows frames from one video, in order from left to right and top to bottom. Name the video by what happens in it.'
}

const caseDescriptions = {
  noCase: 'No case (example text)',
  dotCase: 'Dot case (example.text)',
  camelCase: 'Camel case (exampleText)',
  kebabCase: 'Kebab case (example-text)',
  snakeCase: 'Snake case (example_text)',
  trainCase: 'Train case (Example-Text)',
  pascalCase: 'Pascal case (ExampleText)',
  capitalCase: 'Capital case (Example Text)',
  constantCase: 'Constant case (EXAMPLE_TEXT)',
  sentenceCase: 'Sentence case (Example text)',
  pascalSnakeCase: 'Pascal snake case (Example_Text)'
}

/*
  The EXIF details that help name a photo, as short lines. The place a
  camera saved is left out, it is private
*/
const formatExif = ({ exifData }) => {
  if (!exifData) return ''

  const taken = exifData.DateTimeOriginal || exifData.CreateDate
  const camera = [exifData.Make, exifData.Model].filter(Boolean).join(' ')
  const lines = [
    taken instanceof Date &&
      `Taken: ${moment(taken).format('YYYY-MM-DD HH:mm')}`,
    camera && `Camera: ${camera}`,
    exifData.LensModel && `Lens: ${exifData.LensModel}`,
    exifData.Artist && `Artist: ${exifData.Artist}`,
    exifData.ImageDescription && `Description: ${exifData.ImageDescription}`
  ]
  return lines
    .filter(Boolean)
    .map(line => String(line).slice(0, 200))
    .join('\n')
}

/*
  With a name template the AI only fills in the template's fields as JSON,
  naming/build-name.js puts them together. fields has the keys and what to
  look for, like { key: 'company', description: 'the company that sent it' }
*/
const getFieldRules = ({ fields, language, maxChars, filenameOnly }) => {
  const keys = fields.map(field => field.key)
  const example = JSON.stringify(
    Object.fromEntries(keys.map(key => [key, '...']))
  )

  return [
    'Read the file and fill in these fields:',
    ...fields.map(({ key, description }) => `- ${key}: ${description}`),
    '',
    ...(filenameOnly
      ? ['Read the fields only from the original filename']
      : []),
    `Write the text in ${language}`,
    ...(keys.includes('title')
      ? [`Keep the title short, under ${maxChars} characters`]
      : []),
    'Write dates as YYYY-MM-DD',
    'Use null for a field the file does not show, do not guess',
    '',
    `Respond with a JSON object only, no extra text, like: ${example}`
  ]
}

const getNameRules = ({ language, maxChars, caseStyle, filenameOnly }) => [
  'Generate a descriptive filename:',
  '',
  ...(caseStyle !== 'noCase'
    ? [`Use ${caseDescriptions[caseStyle] || caseStyle}`]
    : []),
  `Maximum length: ${maxChars} characters`,
  `${language} only`,
  'Do not include file extension or special characters',
  filenameOnly
    ? 'Base the new name only on the original filename: clean it up and make it readable, keeping meaningful details like names, dates and IDs'
    : 'Focus on key elements or actions in the content',
  'Prefer a noun verb or adjective noun format',
  '',
  'Respond with the filename only, no extra text'
]

/*
  The prompt for one file. source is both (the content and the original
  filename), content (no filename) or filename (no content).
  previousNames are names already taken, the model is asked for another
*/
const generatePrompt = ({
  text,
  tags,
  source,
  language,
  maxChars,
  exifData,
  filePath,
  caseStyle,
  sourceType,
  fields = [],
  customPrompt,
  fileMetadata,
  previousNames = []
}) => {
  const filenameOnly = source === 'filename'
  const includeFilename = source !== 'content'
  const rules = fields.length
    ? getFieldRules({ fields, language, maxChars, filenameOnly })
    : getNameRules({ language, maxChars, caseStyle, filenameOnly })

  const lines = [
    `System: Today's date is ${moment().format(
      'YYYY-MM-DD'
    )}. Do not guess the date. If you need to include today's date, use this exact value.`,
    '',
    ...rules
  ]

  if (includeFilename) {
    const { name, ext } = path.parse(filePath)
    lines.push(
      '',
      filenameOnly
        ? 'Original filename:'
        : 'Original filename (use as extra context, keep meaningful details like names, dates or IDs, ignore auto-generated parts like IMG_1234):',
      `"${name}"${ext ? ` (${ext} file)` : ''}`
    )
  }

  if (!filenameOnly) {
    if (notes[sourceType]) lines.push('', notes[sourceType])
    if (text) lines.push('', 'Content:', text)
    // Tags of videos and audio files, the title of a scanned pdf
    if (tags) lines.push('', 'Details from the file:', tags)

    const exif = formatExif({ exifData })
    if (exif) lines.push('', 'Photo details (EXIF):', exif)

    if (fileMetadata) {
      lines.push('', 'File dates:', JSON.stringify(fileMetadata))
    }
  }

  // Placed after the content so it isn't buried under long text files
  if (customPrompt) {
    lines.push(
      '',
      'Custom instructions (these take priority over the rules above):',
      customPrompt
    )
  }

  if (previousNames.length) {
    const names = previousNames.map(name => `"${name}"`).join(', ')
    lines.push(
      '',
      fields.length
        ? `These names are taken, I want a different title than in: ${names}`
        : `These names are taken, I want a different name than: ${names}`
    )
  }

  return lines.join('\n')
}

module.exports = generatePrompt
