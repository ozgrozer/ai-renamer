const path = require('node:path')
const WordExtractor = require('word-extractor')
const { unzipSync, strFromU8 } = require('fflate')

const readRtfText = require('./read-rtf-text')

// The first rows of each sheet are enough to name a spreadsheet
const maxSheetRows = 50

const entities = { lt: '<', gt: '>', amp: '&', apos: "'", nbsp: ' ', quot: '"' }

const decodeEntity = ({ code }) => {
  if (code[0] !== '#') return entities[code.toLowerCase()] ?? `&${code};`

  const isHex = code[1].toLowerCase() === 'x'
  const value = isHex ? parseInt(code.slice(2), 16) : Number(code.slice(1))
  try {
    return String.fromCodePoint(value)
  } catch {
    return ''
  }
}

/*
  The plain text of an xml or html file. Paragraph ends become new lines,
  OpenDocument spaces and tabs are kept and every other tag goes
*/
const readXmlText = ({ xml }) =>
  xml
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<text:s\b[^>]*\/>/g, ' ')
    .replace(/<text:tab\b[^>]*\/>/g, '\t')
    .replace(/<br\b[^>]*\/?>|<text:line-break\b[^>]*\/>/gi, '\n')
    .replace(/<\/(a:p|text:p|text:h|p|h[1-6]|li|div|tr|title)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, code) =>
      decodeEntity({ code })
    )
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim()

const readZip = ({ buffer, filter }) =>
  unzipSync(buffer, { filter: file => filter({ name: file.name }) })

// .doc and .docx, with word-extractor
const readWordText = async ({ buffer }) => {
  const document = await new WordExtractor().extract(buffer)
  return document.getBody()
}

// .xls, .xlsx and .ods as the csv of each sheet, with SheetJS
const readSheetText = ({ buffer }) => {
  // Loaded on first use, it is a large library
  const XLSX = require('xlsx')
  const workbook = XLSX.read(buffer, {
    type: 'buffer',
    sheetRows: maxSheetRows
  })

  return workbook.SheetNames.map(name => {
    const csv = XLSX.utils.sheet_to_csv(workbook.Sheets[name], {
      blankrows: false
    })
    return `Sheet: ${name}\n${csv}`
  }).join('\n\n')
}

// .pptx keeps each slide in ppt/slides/slideN.xml
const readSlidesText = ({ buffer }) => {
  const slidePattern = /^ppt\/slides\/slide(\d+)\.xml$/
  const files = readZip({
    buffer,
    filter: ({ name }) => slidePattern.test(name)
  })
  const slideNumber = ({ name }) => Number(name.match(slidePattern)[1])

  return Object.keys(files)
    .sort((a, b) => slideNumber({ name: a }) - slideNumber({ name: b }))
    .map(name => readXmlText({ xml: strFromU8(files[name]) }))
    .join('\n\n')
}

// .odt and .odp keep their text in content.xml
const readOpenDocumentText = ({ buffer }) => {
  const files = readZip({
    buffer,
    filter: ({ name }) => name === 'content.xml'
  })
  if (!files['content.xml']) return ''
  return readXmlText({ xml: strFromU8(files['content.xml']) })
}

const readTag = ({ xml, tag }) => {
  const match = xml.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`))
  return match ? readXmlText({ xml: match[1] }) : ''
}

const readAttribute = ({ tag, name }) =>
  tag.match(new RegExp(`\\b${name}="([^"]+)"`))?.[1]

// A chapter link without its #part, with %20 and the like decoded
const readHref = ({ href }) => {
  const link = href.split('#')[0]
  try {
    return decodeURI(link)
  } catch {
    return link
  }
}

/*
  .epub: META-INF/container.xml points to the package file, which has the
  title and author and lists the chapters in reading order
*/
const readEpubText = ({ buffer }) => {
  const files = readZip({
    buffer,
    filter: ({ name }) => /\.(xml|opf|html?|xhtml)$/i.test(name)
  })
  const readFile = ({ name }) => (files[name] ? strFromU8(files[name]) : '')

  const container = readFile({ name: 'META-INF/container.xml' })
  const packagePath = container.match(/full-path="([^"]+)"/)?.[1] || ''
  const opf = readFile({ name: packagePath })
  const folder = path.posix.dirname(packagePath)

  const hrefs = {}
  for (const [tag] of opf.matchAll(/<item\b[^>]*>/g)) {
    const id = readAttribute({ tag, name: 'id' })
    const href = readAttribute({ tag, name: 'href' })
    if (id && href) hrefs[id] = path.posix.join(folder, readHref({ href }))
  }

  const chapters = [...opf.matchAll(/<itemref\b[^>]*>/g)]
    .map(([tag]) => hrefs[readAttribute({ tag, name: 'idref' })])
    .filter(Boolean)
    .map(name => readXmlText({ xml: readFile({ name }) }))

  const title = readTag({ xml: opf, tag: 'dc:title' })
  const author = readTag({ xml: opf, tag: 'dc:creator' })

  return [
    title && `Title: ${title}`,
    author && `Author: ${author}`,
    ...chapters
  ]
    .filter(Boolean)
    .join('\n')
}

const readers = {
  '.rtf': readRtfText,
  '.doc': readWordText,
  '.ods': readSheetText,
  '.xls': readSheetText,
  '.docx': readWordText,
  '.epub': readEpubText,
  '.xlsx': readSheetText,
  '.pptx': readSlidesText,
  '.odp': readOpenDocumentText,
  '.odt': readOpenDocumentText
}

// The text of an office document or an ebook
const readDocumentText = async ({ name, buffer }) => {
  // Word can save an rtf file with a .doc name
  const isRtf = buffer.subarray(0, 5).toString('latin1') === '{\\rtf'
  const read = isRtf ? readRtfText : readers[path.extname(name).toLowerCase()]

  try {
    return await read({ buffer })
  } catch {
    throw new Error('Could not read the text of this document')
  }
}

module.exports = readDocumentText
