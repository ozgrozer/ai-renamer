const sharp = require('sharp')
const exifr = require('exifr')

const soi = Buffer.from([0xff, 0xd8, 0xff])
// Epson saves its preview with 0xee in place of the first 0xff
const epsonSoi = Buffer.from([0xee, 0xd8, 0xff])
// Frames sharp can decode: baseline, extended and progressive
const readableFrames = [0xc0, 0xc1, 0xc2]
// Lossless (SOF3) and arithmetic frames. Canon, Nikon and DNG files keep
// their sensor data as lossless jpeg, which sharp cannot decode
const otherFrames = [0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]
// EXIF orientation to clockwise degrees
const angles = { 3: 180, 6: 90, 8: 270 }

const isRestart = ({ marker }) => marker >= 0xd0 && marker <= 0xd7

/*
  Walks the segments of the jpeg that starts at start and returns where it
  ends, or null when it is broken or a kind sharp cannot decode
*/
const readJpegEnd = ({ start, buffer }) => {
  let offset = start + 2
  let readable = false

  while (offset + 1 < buffer.length) {
    if (buffer[offset] !== 0xff) return null
    const marker = buffer[offset + 1]

    // A fill byte before a marker
    if (marker === 0xff) {
      offset += 1
      continue
    }
    if (marker === 0xd9) return readable ? offset + 2 : null
    if (marker === 0x01 || isRestart({ marker })) {
      offset += 2
      continue
    }
    if (marker === 0xd8 || otherFrames.includes(marker)) return null
    if (readableFrames.includes(marker)) readable = true

    if (offset + 3 >= buffer.length) return null
    const length = buffer.readUInt16BE(offset + 2)
    if (length < 2) return null
    offset += 2 + length

    if (marker !== 0xda) continue

    // A scan header is followed by the compressed data. It runs until a
    // marker that is not a stuffed 0xff00 byte or a restart marker
    while (offset + 1 < buffer.length) {
      offset = buffer.indexOf(0xff, offset)
      if (offset === -1) return null
      const next = buffer[offset + 1]
      if (next !== 0x00 && !isRestart({ marker: next })) break
      offset += 2
    }
  }

  return null
}

// Every jpeg in the file, the largest first
const findJpegs = ({ buffer }) => {
  const jpegs = []

  for (const marker of [soi, epsonSoi]) {
    let start = buffer.indexOf(marker)

    while (start !== -1) {
      const end = readJpegEnd({ start, buffer })
      if (end) jpegs.push({ start, end })
      // The small EXIF thumbnail inside a preview is skipped with it
      start = buffer.indexOf(marker, end || start + 3)
    }
  }

  return jpegs.sort((a, b) => b.end - b.start - (a.end - a.start))
}

// A copy of the jpeg with a real start marker
const readPreview = ({ start, end, buffer }) => {
  const preview = Buffer.from(buffer.subarray(start, end))
  preview[0] = 0xff
  return preview
}

/*
  Some raw files, like old Hasselblad ones, have no jpeg, only a small
  uncompressed thumbnail as the first image of the tiff they are built on
*/
const readTiffThumbnail = async ({ buffer }) => {
  try {
    const { format, channels } = await sharp(buffer).metadata()
    if (format === 'tiff' && channels >= 3) return sharp(buffer).rotate()
  } catch {
    // No tiff thumbnail in this raw file
  }
  return null
}

// exifr only throws for an empty buffer, a raw file with a preview is never
// one, so the catch is kept for safety and left out of the coverage
const readOrientation = async ({ buffer }) => {
  try {
    return await exifr.orientation(buffer)
    /* node:coverage ignore next 3 */
  } catch {
    return null
  }
}

/*
  Cameras save a full size or large jpeg preview inside nearly every raw
  file. That preview is used instead of developing the raw data
*/
const readRawPreview = async ({ buffer }) => {
  for (const { start, end } of findJpegs({ buffer })) {
    const preview = readPreview({ start, end, buffer })

    try {
      const { orientation } = await sharp(preview).metadata()
      if (orientation) return sharp(preview).rotate()

      // Most previews have no EXIF of their own, the raw file has it
      const rawOrientation = await readOrientation({ buffer })
      return sharp(preview).rotate(angles[rawOrientation] || 0)
    } catch {
      // A preview sharp cannot read, the next one is tried
    }
  }

  const thumbnail = await readTiffThumbnail({ buffer })
  if (thumbnail) return thumbnail

  throw new Error('No preview image found in this raw file')
}

module.exports = readRawPreview
