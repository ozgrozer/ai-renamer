const test = require('node:test')
const assert = require('node:assert/strict')

const parseFields = require('../src/naming/parse-fields')
const generatePrompt = require('../src/naming/generate-prompt')
const formatFilename = require('../src/naming/format-filename')
const { cleanReply, limitLength } = require('../src/naming/format-filename')
const { readTemplate, nameFromAnswer } = require('../src/naming/template-name')

test('cleanReply finds the name in chatty answers', () => {
  const cases = [
    ['beach-sunset', 'beach-sunset'],
    ['Here is a filename:\n\n**beach-sunset.jpg**', 'beach-sunset'],
    ['Filename: "beach sunset"', 'beach sunset'],
    ['Sure! Here is a suggested name.\nbeach-sunset', 'beach-sunset'],
    ['beach-sunset\n\nThis name describes the photo.', 'beach-sunset'],
    ['```\nbeach_sunset\n```', 'beach_sunset'],
    ['1. beach-sunset', 'beach-sunset'],
    ['<think>The image shows a beach</think>beach-sunset', 'beach-sunset'],
    ['christmas rings snake case', 'christmas rings'],
    ['report: v1.2 final', 'report v1.2 final'],
    ['a/b\\c:d', 'abcd']
  ]
  for (const [reply, expected] of cases) {
    assert.equal(cleanReply({ reply }), expected, reply)
  }
})

test('formatFilename keeps the start of the answer and cuts at a word', async () => {
  // Issue #28: the old code kept the end of the answer, "an waves"
  assert.equal(
    await formatFilename({
      maxChars: 8,
      caseStyle: 'kebabCase',
      content: 'midnight ocean waves'
    }),
    'midnight'
  )
  // Issue #23 and #8: "lor-gradient-applied-to-image" came from the end
  assert.equal(
    await formatFilename({
      maxChars: 30,
      caseStyle: 'kebabCase',
      content: 'Here is the filename:\ncolor gradient applied to image'
    }),
    'color-gradient-applied-to'
  )
  assert.equal(
    await formatFilename({
      maxChars: 20,
      caseStyle: 'snakeCase',
      content: 'Christmas Rings'
    }),
    'christmas_rings'
  )
  assert.equal(
    await formatFilename({
      maxChars: 40,
      caseStyle: 'noCase',
      content: 'Trip to Porto.'
    }),
    'Trip to Porto'
  )
  assert.equal(limitLength({ maxChars: 5, filename: 'abcdefgh' }), 'abcde')
})

test('readTemplate reads patterns and saved templates', () => {
  const invoices = readTemplate({ value: '{date}_{company}_{amount}_{number}' })
  assert.equal(invoices.template.dateFormat, 'YYYY-MM-DD')
  assert.deepEqual(
    invoices.fields.map(field => field.key),
    ['date', 'company', 'amount', 'number']
  )

  const papers = readTemplate({
    value: 'Papers',
    savedTemplates: {
      papers: {
        dateFormat: 'YYYY',
        pattern: '{author}{year}_{title}',
        fields: [
          { key: 'author', description: 'the last name of the first author' }
        ]
      }
    }
  })
  assert.equal(papers.template.pattern, '{author}{year}_{title}')
  assert.equal(papers.template.dateFormat, 'YYYY')
  assert.equal(
    papers.fields[0].description,
    'the last name of the first author'
  )
  assert.equal(papers.fields[1].description, 'the year')

  const photos = readTemplate({ value: '{taken}_{original}' })
  assert.equal(photos.fields.length, 0)

  const custom = readTemplate({
    dateFormat: 'YYYYMMDD',
    value: '{policy-number}_{title}'
  })
  assert.equal(custom.fields[0].description, 'the policy number')
  assert.equal(custom.template.dateFormat, 'YYYYMMDD')

  assert.match(readTemplate({ value: 'invoicez' }).error, /is not a template/)
  assert.match(
    readTemplate({ value: '{Bad Key}' }).error,
    /is not a field name/
  )
  assert.equal(readTemplate({ value: '' }).template, null)
})

test('nameFromAnswer fills a template from JSON', async () => {
  const { template, fields } = readTemplate({
    value: '{date}_{company}_{amount}_{number}'
  })
  const name = await nameFromAnswer({
    fields,
    template,
    maxChars: 100,
    caseStyle: 'kebabCase',
    fileValues: { original: 'scan001' },
    answer:
      'Sure: {"date": "2024-07-16", "company": "Acme Corp", "amount": "1250.00 EUR", "number": null}'
  })
  assert.equal(name, '2024-07-16_acme-corp_1250.00-EUR')
})

test('parseFields reads JSON, key lines and plain answers', () => {
  const keys = ['title', 'date']
  assert.deepEqual(
    parseFields({ keys, content: '{"Title": "Lunch", "date": "none"}' }),
    { title: 'Lunch', date: null }
  )
  assert.deepEqual(
    parseFields({ keys, content: 'title: Lunch\ndate: 2024-01-02' }),
    { title: 'Lunch', date: '2024-01-02' }
  )
  assert.deepEqual(parseFields({ keys, content: 'Lunch with friends' }), {
    date: null,
    title: 'Lunch with friends'
  })
})

test('generatePrompt describes the case style and lists taken names', () => {
  const prompt = generatePrompt({
    maxChars: 20,
    source: 'both',
    text: 'Some text',
    language: 'English',
    caseStyle: 'snakeCase',
    filePath: '/files/IMG_1234.jpg',
    previousNames: ['beach_sunset'],
    exifData: { Make: 'Canon', Model: 'EOS R5', latitude: 41.1 }
  })
  assert.match(prompt, /Use Snake case \(example_text\)/)
  assert.doesNotMatch(prompt, /Use snakeCase/)
  assert.match(prompt, /"IMG_1234" \(\.jpg file\)/)
  assert.match(prompt, /Camera: Canon EOS R5/)
  assert.doesNotMatch(prompt, /41\.1/)
  assert.match(prompt, /different name than: "beach_sunset"/)

  const filenameOnly = generatePrompt({
    maxChars: 20,
    text: 'Secret',
    source: 'filename',
    language: 'English',
    caseStyle: 'kebabCase',
    filePath: '/files/report.txt'
  })
  assert.doesNotMatch(filenameOnly, /Secret/)

  const contentOnly = generatePrompt({
    maxChars: 20,
    source: 'content',
    language: 'English',
    caseStyle: 'kebabCase',
    filePath: '/files/report.txt'
  })
  assert.doesNotMatch(contentOnly, /report/)
})
