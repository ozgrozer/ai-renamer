const path = require('path')
const sharp = require('sharp')
const test = require('node:test')
const fs = require('fs').promises
const assert = require('node:assert/strict')

const { makeTempFolder } = require('./helpers/run-cli')
const makeFixtures = require('./helpers/make-fixtures')
const getFileType = require('../src/files/get-file-type')
const convertFile = require('../src/convert/convert-file')

// What each sample file becomes, text with these words or an image
const expected = {
  'notes.txt': /camping trip/,
  'readme.md': /Weather station/,
  'data.json': /Lisbon/,
  'mail.eml': /Subject: Trip to Porto[\s\S]*train tickets/,
  'letter.rtf': /Thank you for the café visit/,
  'contract.docx': /Rental agreement/,
  'deck.pptx': /Quarterly sales review\n\nSecond slide/,
  'minutes.odt': /garden project/,
  'book.epub': /Title: The Lighthouse Keeper\nAuthor: Ada Stone\nThe storm/,
  'prices.xlsx': /Coffee beans,12/,
  'prices-old.xls': /Coffee beans,12/,
  'prices.ods': /Coffee beans,12/,
  'invoice.pdf': /Title: Acme Invoice[\s\S]*INV-001/,
  'song.mp3':
    /An audio file\nTitle: Morning Song\nArtist: The Birds\nLength: 0:02/,
  'scan.pdf': 'image',
  'photo.jpg': 'image',
  'shot.png': 'image',
  'web.webp': 'image',
  'big.tiff': 'image',
  'anim.gif': 'image',
  'pic.avif': 'image',
  'old.bmp': 'image',
  'camera.nef': 'image',
  'clip.mp4': 'image'
}

test('every kind of file becomes text or a small jpeg', async () => {
  const folder = await makeTempFolder({ name: 'convert' })
  await makeFixtures({ folder })

  assert.equal(
    getFileType({ filePath: path.join(folder, 'unknown.xyz') }),
    null
  )

  for (const [name, want] of Object.entries(expected)) {
    const filePath = path.join(folder, name)
    const fileType = getFileType({ filePath })
    const converted = await convertFile({ filePath, fileType, frames: 4 })

    if (want === 'image') {
      assert.equal(converted.fileType, 'image', name)
      const { format, width, height } = await sharp(converted.image).metadata()
      assert.equal(format, 'jpeg', name)
      assert.ok(Math.max(width, height) <= 2048, name)
    } else {
      assert.equal(converted.fileType, 'text', name)
      assert.match(converted.text, want, name)
    }
  }

  await fs.rm(folder, { recursive: true })
})

test('a video is a grid of its frames and a scan a page picture', async () => {
  const folder = await makeTempFolder({ name: 'media' })
  await makeFixtures({ folder })

  const video = await convertFile({
    frames: 4,
    fileType: 'video',
    filePath: path.join(folder, 'clip.mp4')
  })
  assert.equal(video.sourceType, 'video')
  assert.match(video.tags, /Length: 0:03/)
  const grid = await sharp(video.image).metadata()
  // 4 frames of 320x240 in 2 columns and 2 rows
  assert.equal(grid.width / grid.height, 640 / 480)

  const scan = await convertFile({
    fileType: 'pdf',
    filePath: path.join(folder, 'scan.pdf')
  })
  assert.equal(scan.sourceType, 'pdf')

  await fs.rm(folder, { recursive: true })
})
