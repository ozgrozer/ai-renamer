// Small real files of every kind ai-renamer reads, made for the tests
const path = require('path')
const XLSX = require('xlsx')
const bmp = require('bmp-js')
const sharp = require('sharp')
const fs = require('fs').promises
const { zipSync, strToU8 } = require('fflate')
const { execFileSync } = require('child_process')

// A pdf from its objects, the offsets of the xref table are counted here
const makePdf = ({ objects, infoId }) => {
  const parts = [Buffer.from('%PDF-1.4\n')]
  const offsets = []
  let length = parts[0].length

  objects.forEach((object, index) => {
    offsets.push(length)
    const body = Buffer.isBuffer(object) ? object : Buffer.from(object)
    const part = Buffer.concat([
      Buffer.from(`${index + 1} 0 obj\n`),
      body,
      Buffer.from('\nendobj\n')
    ])
    parts.push(part)
    length += part.length
  })

  const xref = [
    'xref',
    `0 ${objects.length + 1}`,
    '0000000000 65535 f ',
    ...offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n `),
    'trailer',
    `<< /Size ${objects.length + 1} /Root 1 0 R${
      infoId ? ` /Info ${infoId} 0 R` : ''
    } >>`,
    'startxref',
    String(length),
    '%%EOF'
  ].join('\n')

  return Buffer.concat([...parts, Buffer.from(xref)])
}

const stream = ({ data, dict = '' }) =>
  Buffer.concat([
    Buffer.from(`<< ${dict} /Length ${data.length} >>\nstream\n`),
    data,
    Buffer.from('\nendstream')
  ])

const makeTextPdf = () => {
  const text =
    '(Invoice from Acme Corporation. Total 1250.00 EUR. Invoice number INV-001. Date 2024-07-16.) Tj'
  return makePdf({
    infoId: 6,
    objects: [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
      stream({ data: Buffer.from(`BT /F1 12 Tf 72 720 Td ${text} ET`) }),
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      '<< /Title (Acme Invoice) >>'
    ]
  })
}

// A pdf with only a picture on its page, like a scan
const makeScanPdf = async () => {
  const jpeg = await sharp({
    create: { width: 300, height: 400, channels: 3, background: '#3366cc' }
  })
    .jpeg()
    .toBuffer()

  return makePdf({
    objects: [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Contents 4 0 R /Resources << /XObject << /Im1 5 0 R >> >> >>',
      stream({ data: Buffer.from('q 300 0 0 400 0 0 cm /Im1 Do Q') }),
      stream({
        data: jpeg,
        dict: '/Type /XObject /Subtype /Image /Width 300 /Height 400 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode'
      })
    ]
  })
}

const zip = ({ files }) =>
  Buffer.from(
    zipSync(
      Object.fromEntries(
        Object.entries(files).map(([name, text]) => [name, strToU8(text)])
      )
    )
  )

const makeDocx = () =>
  zip({
    files: {
      '_rels/.rels':
        '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
      'word/document.xml':
        '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Rental agreement between Jane Doe and Oak Homes</w:t></w:r></w:p></w:body></w:document>',
      '[Content_Types].xml':
        '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
    }
  })

const makePptx = () =>
  zip({
    files: {
      'ppt/slides/slide1.xml':
        '<p:sld xmlns:p="p" xmlns:a="a"><a:p><a:r><a:t>Quarterly sales review</a:t></a:r></a:p></p:sld>',
      'ppt/slides/slide2.xml':
        '<p:sld xmlns:p="p" xmlns:a="a"><a:p><a:r><a:t>Second slide notes</a:t></a:r></a:p></p:sld>'
    }
  })

const makeOdt = () =>
  zip({
    files: {
      'content.xml':
        '<office:document-content xmlns:office="o" xmlns:text="t"><office:body><office:text><text:p>Meeting notes about the garden project</text:p></office:text></office:body></office:document-content>'
    }
  })

const makeEpub = () =>
  zip({
    files: {
      'OEBPS/content.opf':
        '<package><metadata><dc:title>The Lighthouse Keeper</dc:title><dc:creator>Ada Stone</dc:creator></metadata><manifest><item id="c1" href="chapter%201.xhtml"/></manifest><spine><itemref idref="c1"/></spine></package>',
      'OEBPS/chapter 1.xhtml':
        '<html><body><p>The storm came at night.</p></body></html>',
      'META-INF/container.xml':
        '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>'
    }
  })

const makeSheet = ({ bookType }) => {
  const workbook = XLSX.utils.book_new()
  const sheet = XLSX.utils.aoa_to_sheet([
    ['Item', 'Price'],
    ['Coffee beans', 12]
  ])
  XLSX.utils.book_append_sheet(workbook, sheet, 'Groceries')
  return XLSX.write(workbook, { bookType, type: 'buffer' })
}

const makeBmp = () => {
  const width = 4
  const height = 4
  // ABGR pixels
  const data = Buffer.alloc(width * height * 4)
  for (let index = 0; index < data.length; index += 4) {
    data[index] = 0
    data[index + 1] = 0
    data[index + 2] = 255
    data[index + 3] = 0
  }
  return bmp.encode({ data, width, height }).data
}

// A raw file is mostly sensor data with a jpeg preview inside
const makeRaw = async () => {
  const preview = await sharp({
    create: { width: 64, height: 48, channels: 3, background: '#00aa00' }
  })
    .jpeg()
    .toBuffer()
  return Buffer.concat([
    Buffer.from('II*\0'),
    Buffer.alloc(512, 7),
    preview,
    Buffer.alloc(256, 3)
  ])
}

const makeImage = ({ format, color = '#cc0000' }) =>
  sharp({
    create: { width: 3000, height: 2000, channels: 3, background: color }
  })
    .toFormat(format)
    .toBuffer()

const runFfmpeg = ({ args }) =>
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args])

/*
  Writes the files into folder and returns their names. Videos and audio
  are made with ffmpeg, which the tests need
*/
const makeFixtures = async ({ folder }) => {
  await fs.mkdir(folder, { recursive: true })

  const files = {
    'notes.txt': 'Shopping list for the camping trip: tent, stove, lantern',
    'readme.md': '# Weather station\n\nA small project that logs temperature.',
    'data.json': JSON.stringify({ city: 'Lisbon', population: 545000 }),
    'mail.eml': [
      'Received: from mail.example.com',
      'Subject: =?UTF-8?B?VHJpcCB0byBQb3J0bw==?=',
      'From: Ana <ana@example.com>',
      'Date: Tue, 16 Jul 2024 10:00:00 +0000',
      'Content-Type: text/plain; charset=utf-8',
      '',
      'Here are the train tickets for our trip.'
    ].join('\r\n'),
    'letter.rtf':
      "{\\rtf1\\ansi\\ansicpg1252{\\fonttbl{\\f0 Arial;}}\\f0 Dear Sir,\\par Thank you for the caf\\'e9 visit.}",
    'contract.docx': makeDocx(),
    'deck.pptx': makePptx(),
    'minutes.odt': makeOdt(),
    'book.epub': makeEpub(),
    'prices.xlsx': makeSheet({ bookType: 'xlsx' }),
    'prices-old.xls': makeSheet({ bookType: 'biff8' }),
    'prices.ods': makeSheet({ bookType: 'ods' }),
    'invoice.pdf': makeTextPdf(),
    'scan.pdf': await makeScanPdf(),
    'photo.jpg': await makeImage({ format: 'jpeg' }),
    'shot.png': await makeImage({ format: 'png', color: '#0000cc' }),
    'web.webp': await makeImage({ format: 'webp' }),
    'big.tiff': await makeImage({ format: 'tiff' }),
    'anim.gif': await makeImage({ format: 'gif' }),
    'pic.avif': await makeImage({ format: 'avif' }),
    'old.bmp': makeBmp(),
    'camera.nef': await makeRaw(),
    'unknown.xyz': 'not a supported file'
  }

  for (const [name, content] of Object.entries(files)) {
    await fs.writeFile(path.join(folder, name), content)
  }

  runFfmpeg({
    args: [
      '-f',
      'lavfi',
      '-i',
      'testsrc=duration=3:size=320x240:rate=10',
      '-pix_fmt',
      'yuv420p',
      path.join(folder, 'clip.mp4')
    ]
  })
  runFfmpeg({
    args: [
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=2',
      '-metadata',
      'title=Morning Song',
      '-metadata',
      'artist=The Birds',
      path.join(folder, 'song.mp3')
    ]
  })

  return [...Object.keys(files), 'clip.mp4', 'song.mp3']
}

module.exports = makeFixtures
module.exports.zip = zip
module.exports.stream = stream
module.exports.makePdf = makePdf
