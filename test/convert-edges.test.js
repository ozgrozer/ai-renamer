const path = require('path')
const sharp = require('sharp')
const test = require('node:test')
const fs = require('fs').promises
const assert = require('node:assert/strict')
const { execFileSync } = require('child_process')

const readPdf = require('../src/convert/read-pdf')
const readMedia = require('../src/convert/read-media')
const { makeTempFolder } = require('./helpers/run-cli')
const convertFile = require('../src/convert/convert-file')
const readRtfText = require('../src/convert/read-rtf-text')
const readEmailText = require('../src/convert/read-email-text')
const readRawPreview = require('../src/convert/read-raw-preview')
const { hasFfmpeg, formatTags } = require('../src/convert/ffmpeg')
const { zip, stream, makePdf } = require('./helpers/make-fixtures')
const readDocumentText = require('../src/convert/read-document-text')

const runFfmpeg = ({ args }) =>
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args])

const tempFolder = async ({ t, name }) => {
  const folder = await makeTempFolder({ name })
  t.after(() => fs.rm(folder, { recursive: true, force: true }))
  return folder
}

test('text saved as UTF-16 by Windows tools is read', async t => {
  const folder = await tempFolder({ t, name: 'utf16' })
  const filePath = path.join(folder, 'list.txt')
  await fs.writeFile(
    filePath,
    Buffer.concat([
      Buffer.from([0xff, 0xfe]),
      Buffer.from('Grocery list', 'utf16le')
    ])
  )
  const { text } = await convertFile({ filePath, fileType: 'text' })
  assert.equal(text, 'Grocery list')
})

test('broken, locked and untitled PDFs', async t => {
  const folder = await tempFolder({ t, name: 'pdfs' })

  const broken = path.join(folder, 'broken.pdf')
  await fs.writeFile(broken, '%PDF-1.4 this is not a pdf')
  await assert.rejects(
    convertFile({ filePath: broken, fileType: 'pdf' }),
    /Could not read this PDF/
  )

  // An /Encrypt entry whose password check fails, like a locked file
  const locked = path.join(folder, 'locked.pdf')
  const lockedPdf = makePdf({
    objects: [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>',
      `<< /Filter /Standard /V 1 /R 2 /O <${'ab'.repeat(32)}> /U <${'cd'.repeat(
        32
      )}> /P -4 >>`
    ]
  })
  const trailer = `/Encrypt 4 0 R /ID [<${'01'.repeat(16)}><${'01'.repeat(
    16
  )}>] >>`
  await fs.writeFile(
    locked,
    lockedPdf
      .toString('latin1')
      .replace(/>>\nstartxref/, `${trailer}\nstartxref`),
    'latin1'
  )
  await assert.rejects(
    convertFile({ filePath: locked, fileType: 'pdf' }),
    /This PDF is password protected/
  )

  // A title like "Microsoft Word - Document1" says nothing
  const untitled = makePdf({
    infoId: 6,
    objects: [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
      stream({
        data: Buffer.from(
          'BT /F1 12 Tf 72 720 Td (A letter about the garden fence and the neighbors.) Tj ET'
        )
      }),
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      '<< /Title (Microsoft Word - Document1) >>'
    ]
  })
  const { title, text } = await readPdf({ buffer: untitled, maxChars: 1000 })
  assert.equal(title, '')
  assert.match(text, /garden fence/)
})

test('HEIC photos from iPhones are read', async () => {
  const { image } = await convertFile({
    fileType: 'image',
    filePath: path.join(__dirname, 'fixtures', 'tiny.heic')
  })
  const { format, width } = await sharp(image).metadata()
  assert.equal(format, 'jpeg')
  assert.equal(width, 16)
})

test('documents with entities, odd links and broken files', async () => {
  const odt = zip({
    files: {
      'content.xml':
        '<office:text><text:p>Tom &amp; Jerry &#233;t&#xE9; &nbsp;x &bogus; &#xFFFFFFF;end</text:p></office:text>'
    }
  })
  assert.equal(
    await readDocumentText({ name: 'a.odt', buffer: odt }),
    'Tom & Jerry été x &bogus; end'
  )

  // A chapter link that cannot be decoded is used as it is
  const epub = zip({
    files: {
      'ch%E0%A4%A.xhtml': '<p>Odd chapter</p>',
      'META-INF/container.xml': '<rootfile full-path="book.opf"/>',
      'book.opf':
        '<package><manifest><item id="c1" href="ch%E0%A4%A.xhtml"/></manifest><spine><itemref idref="c1"/></spine></package>'
    }
  })
  assert.match(
    await readDocumentText({ name: 'a.epub', buffer: epub }),
    /Odd chapter/
  )

  await assert.rejects(
    readDocumentText({ name: 'a.docx', buffer: Buffer.from('not a zip file') }),
    /Could not read the text of this document/
  )
})

test('emails in parts, encoded and with odd charsets', () => {
  const read = ({ lines }) =>
    readEmailText({ buffer: Buffer.from(lines.join('\r\n')) })

  const alternative = read({
    lines: [
      'Subject: =?x-unknown?B?SGk=?=',
      'Content-Type: multipart/alternative; boundary="b1"',
      '',
      '--b1',
      'Content-Type: text/html',
      '',
      '<p>The html</p>',
      '--b1',
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: quoted-printable',
      '',
      'Caf=C3=A9 is =',
      'open',
      '--b1--'
    ]
  })
  assert.match(alternative, /Subject: =\?x-unknown\?B\?SGk=\?=/)
  assert.match(alternative, /Café is open/)

  const nested = read({
    lines: [
      'Subject: Nested',
      'Content-Type: multipart/mixed; boundary=outer',
      '',
      '--outer',
      'Content-Type: multipart/alternative; boundary=inner',
      '',
      '--inner',
      'Content-Type: text/html',
      'Content-Transfer-Encoding: base64',
      '',
      Buffer.from('<style>p{}</style><p>Only <b>html</b> here</p>').toString(
        'base64'
      ),
      '--inner--',
      '--outer--'
    ]
  })
  assert.match(nested, /Only\s+html\s+here/)
  assert.doesNotMatch(nested, /<b>|p\{\}/)

  const simple = read({
    lines: [
      'Subject: Simple',
      'Content-Transfer-Encoding: base64',
      '',
      Buffer.from('A plain body').toString('base64')
    ]
  })
  assert.match(simple, /A plain body/)
})

test('rtf escapes, unicode and groups', () => {
  const rtf = [
    '{\\rtf1\\ansi\\ansicpg99999\\uc1{\\*\\generator Word;}',
    'Euro \\u8364? sign, \\{braces\\} and \\\\slash\\~space\\tab tab\\cell cell\r\n',
    "\\par next\\'e9 \\u-4064? end\\\r\n}"
  ].join('')
  const text = readRtfText({ buffer: Buffer.from(rtf, 'latin1') })
  assert.match(text, /Euro € sign, \{braces\} and \\slash space\ttab\tcell/)
  assert.match(text, /\nnexté  end\n/)
  assert.doesNotMatch(text, /Word|\?/)
})

test('raw files with odd previews, only a tiff, or nothing', async () => {
  const jpeg = await sharp({
    create: {
      width: 32,
      height: 24,
      channels: 3,
      noise: { type: 'gaussian', mean: 128, sigma: 60 }
    }
  })
    .jpeg({ quality: 95 })
    .toBuffer()

  // A fill byte before a marker is allowed in a jpeg
  const filled = Buffer.concat([
    jpeg.subarray(0, 2),
    Buffer.from([0xff]),
    jpeg.subarray(2)
  ])
  const preview = await readRawPreview({
    buffer: Buffer.concat([Buffer.from('II*\0'), Buffer.alloc(64), filled])
  })
  assert.equal((await preview.metadata()).width, 32)

  // A preview with a restart marker out of place and a height of 0 can't
  // be read, a jpeg without its end is not one, so the tiff the file is
  // built on is used
  const restart = Buffer.concat([
    jpeg.subarray(0, 2),
    Buffer.from([0xff, 0xd0]),
    jpeg.subarray(2)
  ])
  const frame = restart.indexOf(Buffer.from([0xff, 0xc0]))
  restart.writeUInt16BE(0, frame + 5)
  const tiff = await sharp({
    create: { width: 20, height: 10, channels: 3, background: '#00f' }
  })
    .tiff({ compression: 'lzw' })
    .toBuffer()
  const unreadable = Buffer.concat([
    tiff,
    restart,
    jpeg.subarray(0, jpeg.length - 2)
  ])
  const fromTiff = await readRawPreview({ buffer: unreadable })
  assert.equal((await fromTiff.metadata()).width, 20)

  // The largest of two previews is used, a cut off one is not a preview
  const small = await sharp({
    create: { width: 8, height: 6, channels: 3, background: '#f00' }
  })
    .jpeg()
    .toBuffer()
  const twoPreviews = await readRawPreview({
    buffer: Buffer.concat([
      Buffer.from('II*\0'),
      small,
      Buffer.alloc(16),
      jpeg,
      jpeg.subarray(0, 20)
    ])
  })
  assert.equal((await twoPreviews.metadata()).width, 32)

  await assert.rejects(
    readRawPreview({ buffer: Buffer.from('no picture in here at all') }),
    /No preview image found/
  )
})

test('ffmpeg missing, broken media, tags and frame fallbacks', async t => {
  const folder = await tempFolder({ t, name: 'media-edges' })

  const broken = path.join(folder, 'broken.mp4')
  await fs.writeFile(broken, 'not a video')
  await assert.rejects(
    readMedia({ frames: 4, filePath: broken }),
    /Could not read this video or audio file/
  )

  // One frame of picture and 3 seconds of sound: the frames along the
  // length are empty, the first frame is used
  const oneFrame = path.join(folder, 'one-frame.mp4')
  runFfmpeg({
    args: [
      '-f',
      'lavfi',
      '-i',
      'testsrc=duration=0.04:size=64x48:rate=25',
      '-f',
      'lavfi',
      '-i',
      'sine=duration=3',
      '-c:v',
      'mpeg4',
      '-c:a',
      'aac',
      oneFrame
    ]
  })
  const single = await readMedia({ frames: 4, filePath: oneFrame })
  assert.equal((await single.image.metadata()).width / 1024, 1)

  // A video without its frame data
  const full = path.join(folder, 'full.mp4')
  runFfmpeg({
    args: [
      '-f',
      'lavfi',
      '-i',
      'testsrc=duration=3:size=64x48:rate=10',
      '-movflags',
      '+faststart',
      '-c:v',
      'mpeg4',
      full
    ]
  })
  const bytes = await fs.readFile(full)
  const cut = path.join(folder, 'cut.mp4')
  await fs.writeFile(cut, bytes.subarray(0, bytes.indexOf('mdat') - 4))
  await assert.rejects(
    readMedia({ frames: 4, filePath: cut }),
    /Could not read any frame/
  )

  assert.equal(
    formatTags({
      duration: 3725,
      tags: {
        creation_time: '1970-01-01T00:00:00Z',
        'com.apple.quicktime.creationdate': '2024-07-16T10:00:00+0200'
      }
    }),
    'Recorded: 2024-07-16\nLength: 1:02:05'
  )

  const before = process.env.FFMPEG_PATH
  process.env.FFMPEG_PATH = path.join(folder, 'no-ffmpeg-here')
  try {
    assert.equal(await hasFfmpeg(), false)
    await assert.rejects(
      readMedia({ frames: 4, filePath: oneFrame }),
      /ffmpeg is not installed/
    )
  } finally {
    if (before === undefined) delete process.env.FFMPEG_PATH
    else process.env.FFMPEG_PATH = before
  }
})
