const path = require('path')
const { pathToFileURL } = require('url')

// Fewer letters than this and the pdf is a scan, its first page is sent
// as an image instead. A watermark like "Scanned with CamScanner" is below it
const minLetters = 40
const cjkPattern =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu

const pdfjsFolder = path.dirname(require.resolve('pdfjs-dist/package.json'))
const pdfjsUrl = pathToFileURL(
  path.join(pdfjsFolder, 'legacy', 'build', 'pdf.mjs')
).href

// pdf.js wants folders that end with a slash
const toFolder = ({ name }) => `${path.join(pdfjsFolder, name)}${path.sep}`

// Titles like "Microsoft Word - Document1" or "untitled" say nothing
const cleanTitle = ({ title }) => {
  const value = (typeof title === 'string' ? title : '')
    // pdf.js can leave a UTF-16 byte order mark and null characters in it
    .replace(/^þÿ/, '')
    .replaceAll('\u0000', '')
    .replace(/^Microsoft (Word|Excel|PowerPoint) - /i, '')
    .trim()

  if (/^(untitled|unknown|document\d*|presentation\d*)$/i.test(value)) {
    return ''
  }
  return value.slice(0, 200)
}

// A Chinese, Japanese or Korean character says as much as a word, so it
// counts as three letters
const countLetters = ({ text }) =>
  (text.match(/\p{L}/gu)?.length || 0) +
  2 * (text.match(cjkPattern)?.length || 0)

const readPageText = async ({ document, number }) => {
  const page = await document.getPage(number)
  try {
    const { items } = await page.getTextContent()
    return items
      .map(item => `${item.str ?? ''}${item.hasEOL ? '\n' : ''}`)
      .join('')
  } finally {
    page.cleanup()
  }
}

/*
  The title and the text of a pdf with pdf.js, the same library pdf-to-img
  draws scans with. Pages are read only until there is maxChars of text, so
  a long book opens as fast as a letter
*/
const readPdf = async ({ buffer, maxChars }) => {
  const pdfjs = await import(pdfjsUrl)

  const task = pdfjs.getDocument({
    verbosity: 0,
    cMapPacked: true,
    isEvalSupported: false,
    // A copy, pdf.js takes over the memory it is given
    data: new Uint8Array(buffer),
    wasmUrl: toFolder({ name: 'wasm' }),
    cMapUrl: toFolder({ name: 'cmaps' }),
    standardFontDataUrl: toFolder({ name: 'standard_fonts' })
  })

  try {
    const document = await task.promise
    // A pdf without its metadata is still read, pdf.js rarely fails here
    /* node:coverage ignore next */
    const metadata = await document.getMetadata().catch(() => null)

    let text = ''
    for (
      let number = 1;
      number <= document.numPages && text.length < maxChars;
      number++
    ) {
      text += `${await readPageText({ document, number })}\n\n`
    }

    // NFKC turns ligatures like ﬁ and radicals like ⾦ into plain letters
    const normalized = text.normalize('NFKC')
    const title = cleanTitle({ title: metadata?.info?.Title })
    const isScan = countLetters({ text: normalized }) < minLetters
    return { title, isScan, text: normalized }
  } catch (err) {
    if (err.name === 'PasswordException') {
      throw new Error('This PDF is password protected')
    }
    throw err
  } finally {
    await task.destroy()
  }
}

module.exports = readPdf
