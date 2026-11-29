const bmp = require('bmp-js')
const sharp = require('sharp')
const path = require('node:path')

const readRawPreview = require('./read-raw-preview')

const heifExtensions = ['.heic', '.heif']

/*
  bmp-js reads every kind of bmp (top-down rows, RLE, bit masks) but gives
  ABGR pixels, with a zero alpha when the file has none. sharp wants RGB, or
  RGBA when there is an alpha channel
*/
const readBmp = ({ buffer }) => {
  const { data, width, height, is_with_alpha: hasAlpha } = bmp.decode(buffer)
  const channels = hasAlpha ? 4 : 3
  const pixels = Buffer.alloc(width * height * channels)

  for (let from = 0, to = 0; from < data.length; from += 4, to += channels) {
    pixels[to] = data[from + 3]
    pixels[to + 1] = data[from + 2]
    pixels[to + 2] = data[from + 1]
    if (hasAlpha) pixels[to + 3] = data[from]
  }

  return sharp(pixels, { raw: { width, height, channels } })
}

const readHeic = async ({ buffer }) => {
  // Loaded on first use, its WebAssembly is large. libheif applies the
  // rotation saved in the file
  const decodeHeic = require('heic-decode')
  const { data, width, height } = await decodeHeic({ buffer })
  const pixels = Buffer.from(data.buffer, data.byteOffset, data.byteLength)
  return sharp(pixels, { raw: { width, height, channels: 4 } })
}

/*
  Any supported image as a sharp image, turned the right way up. sharp
  cannot read bmp or heic (its prebuilt libvips has no HEVC decoder), so
  those are decoded to pixels first
*/
const readImage = async ({ name, buffer, fileType }) => {
  const ext = path.extname(name).toLowerCase()

  if (fileType === 'raw') return readRawPreview({ buffer })
  if (ext === '.bmp') return readBmp({ buffer })
  if (heifExtensions.includes(ext)) return readHeic({ buffer })

  // Applies the EXIF orientation of photos
  return sharp(buffer).rotate()
}

module.exports = readImage
