const sharp = require('sharp')
const exifr = require('exifr')
const fs = require('fs').promises

const readPdf = require('./read-pdf')
const readImage = require('./read-image')
const readMedia = require('./read-media')
const readEmailText = require('./read-email-text')
const readDocumentText = require('./read-document-text')

// Only the start of a text is sent, it is enough to name the file
// and small enough for any model
const maxTextChars = 8000
// Text files are read up to this size, so a big log is never loaded whole
const maxTextBytes = 64 * 1024
// Vision models shrink big images anyway, smaller ones upload faster
const maxImageSide = 2048

const readFileData = async ({ filePath, fileType }) => {
  if (fileType !== 'text' && fileType !== 'email') return fs.readFile(filePath)

  const handle = await fs.open(filePath, 'r')
  try {
    const { buffer, bytesRead } = await handle.read({
      position: 0,
      buffer: Buffer.alloc(maxTextBytes)
    })
    return buffer.subarray(0, bytesRead)
  } finally {
    await handle.close()
  }
}

// Windows tools often save text as UTF-16 with a byte order mark
const decodeText = ({ buffer }) => {
  if (buffer[0] === 0xff && buffer[1] === 0xfe) {
    return buffer.subarray(2).toString('utf16le')
  }
  return buffer.toString('utf8')
}

// Trailing spaces and runs of blank lines only cost tokens
const toTextResult = ({ text }) => ({
  fileType: 'text',
  text: text
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, maxTextChars)
})

/*
  Every image is sent as a jpeg of at most 2048 pixels a side. Every
  provider reads jpeg, and big photos and tiffs stay small enough to upload
*/
const encodeImage = async ({ image }) =>
  image
    .resize({
      fit: 'inside',
      width: maxImageSide,
      height: maxImageSide,
      withoutEnlargement: true
    })
    .flatten({ background: '#fff' })
    .jpeg({ quality: 80, force: true, chromaSubsampling: '4:2:0' })
    .toBuffer()

// The date, camera and other details of a photo
const readExif = async ({ input }) => {
  try {
    return (await exifr.parse(input)) || null
  } catch {
    return null
  }
}

/*
  A pdf is sent as its title and text, or as a picture of its first page
  when it has almost no text, like a scan. Then its title goes along as tags
*/
const convertPdf = async ({ buffer }) => {
  try {
    const { text, title, isScan } = await readPdf({
      buffer,
      maxChars: maxTextChars
    })
    const tags = title ? `Title: ${title}` : ''
    if (!isScan) return toTextResult({ text: [tags, text].join('\n\n') })

    const { pdf } = await import('pdf-to-img')
    const document = await pdf(new Uint8Array(buffer), { scale: 2 })
    try {
      const firstPage = await document.getPage(1)
      const image = await encodeImage({ image: sharp(firstPage) })
      return { tags, image, fileType: 'image', sourceType: 'pdf' }
    } finally {
      await document.destroy()
    }
  } catch (err) {
    if (err.message === 'This PDF is password protected') throw err
    throw new Error('Could not read this PDF')
  }
}

/*
  A video is sent as a grid of frames. An audio file is sent as its tags
  and, when transcribe is given, the text of its first minute. transcribe
  gets the sound sample and returns its text, or nothing when it fails
*/
const convertMedia = async ({ frames, filePath, transcribe }) => {
  const media = await readMedia({ frames, filePath, withSample: !!transcribe })

  if (media.kind === 'video') {
    const image = await encodeImage({ image: media.image })
    return { image, fileType: 'image', tags: media.tags, sourceType: 'video' }
  }

  const transcript = media.sample
    ? await transcribe({ filePath, sample: media.sample })
    : ''
  const text = [
    'An audio file',
    media.tags,
    transcript && `What is said in its first minute:\n${transcript}`
  ]
    .filter(Boolean)
    .join('\n')
  return { ...toTextResult({ text }), sourceType: 'audio' }
}

/*
  Turns a file into what the AI reads: text, or an image for photos, raw
  files, scanned pdfs and videos. Returns the fileType that is sent (text
  or image) with the text or the jpeg, the EXIF data of photos, tags as
  text and the sourceType of videos, audio files and scanned pdfs
*/
const convertFile = async ({ frames, filePath, fileType, transcribe }) => {
  if (fileType === 'video' || fileType === 'audio') {
    return convertMedia({ frames, filePath, transcribe })
  }

  const buffer = await readFileData({ filePath, fileType })

  if (fileType === 'image' || fileType === 'raw') {
    const exifData = await readExif({ input: buffer })
    const decoded = await readImage({ buffer, fileType, name: filePath })
    const image = await encodeImage({ image: decoded })
    return { image, exifData, fileType: 'image' }
  }

  if (fileType === 'pdf') return convertPdf({ buffer })

  if (fileType === 'email') {
    return toTextResult({ text: readEmailText({ buffer }) })
  }

  if (fileType === 'document') {
    const text = await readDocumentText({ buffer, name: filePath })
    return toTextResult({ text })
  }

  return toTextResult({ text: decodeText({ buffer }) })
}

module.exports = convertFile
module.exports.readExif = readExif
