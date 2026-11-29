const os = require('os')
const path = require('path')
const sharp = require('sharp')
const crypto = require('crypto')
const fs = require('fs').promises

const { toInput, runFfmpeg, probeMedia, formatTags } = require('./ffmpeg')

// Each frame fits in this square, four of them make a 2048 grid
const frameSize = 1024
// The most frames a grid can have, 3x3
const maxFrames = 9
// Only the start of a recording is transcribed
const sampleSeconds = 60

/*
  Where the frames of a video are taken, as parts of its length: spread
  between 10% and 85%, so 4 frames are at 0.1, 0.35, 0.6 and 0.85
*/
const getFramePositions = ({ count }) => {
  if (count <= 1) return [0.5]
  return Array.from(
    { length: count },
    (_, index) => 0.1 + (0.75 * index) / (count - 1)
  )
}

/*
  One frame at the given second as a jpeg. ffmpeg turns phone videos the
  right way up on its own, from the rotation saved in the file
*/
const readFrame = async ({ time, filePath }) => {
  const { stdout } = await runFfmpeg({
    args: [
      '-ss',
      time.toFixed(2),
      '-i',
      toInput({ filePath }),
      '-frames:v',
      '1',
      '-an',
      '-sn',
      '-dn',
      '-vf',
      `scale=${frameSize}:${frameSize}:force_original_aspect_ratio=decrease`,
      '-f',
      'image2pipe',
      '-c:v',
      'mjpeg',
      '-q:v',
      '3',
      'pipe:1'
    ]
  })
  return stdout.length ? stdout : null
}

/*
  The frames in a grid, in order from left to right and top to bottom.
  2 columns for up to 4 frames, 3 columns for more
*/
const makeGrid = async ({ frames }) => {
  if (frames.length === 1) return sharp(frames[0])

  const { width, height } = await sharp(frames[0]).metadata()
  const columns = frames.length <= 4 ? 2 : 3
  const rows = Math.ceil(frames.length / columns)

  const tiles = await Promise.all(
    frames.map(frame =>
      sharp(frame)
        .resize(width, height, { fit: 'contain', background: '#000' })
        .toBuffer()
    )
  )

  const grid = await sharp({
    create: {
      channels: 3,
      background: '#000',
      height: height * rows,
      width: width * columns
    }
  })
    .composite(
      tiles.map((input, index) => ({
        input,
        left: (index % columns) * width,
        top: Math.floor(index / columns) * height
      }))
    )
    .jpeg({ quality: 90 })
    .toBuffer()

  return sharp(grid)
}

// Frames spread over the video, one for very short or unknown lengths
const readVideoFrames = async ({ frames, duration, filePath }) => {
  const count = Math.min(Math.max(parseInt(frames, 10) || 4, 1), maxFrames)
  const times =
    duration >= 1
      ? getFramePositions({ count }).map(position => position * duration)
      : [0]

  const images = []
  for (const time of times) {
    const image = await readFrame({ time, filePath })
    if (image) images.push(image)
  }

  if (!images.length) {
    const first = await readFrame({ time: 0, filePath })
    if (!first) throw new Error('Could not read any frame of this video')
    images.push(first)
  }

  return makeGrid({ frames: images })
}

/*
  The first minute of the sound as 16 kHz mono flac, about 1.3 MB, the
  format speech to text models use. Written to a temporary file so the
  flac header is complete
*/
const readAudioSample = async ({ filePath }) => {
  const samplePath = path.join(
    os.tmpdir(),
    `ai-renamer-${crypto.randomUUID()}.flac`
  )

  try {
    await runFfmpeg({
      args: [
        '-i',
        toInput({ filePath }),
        '-vn',
        '-sn',
        '-dn',
        '-t',
        String(sampleSeconds),
        '-ac',
        '1',
        '-ar',
        '16000',
        '-sample_fmt',
        's16',
        '-c:a',
        'flac',
        '-f',
        'flac',
        '-y',
        toInput({ filePath: samplePath })
      ]
    })

    // ffmpeg writes the file even when it finds no sound to put in it
    /* node:coverage ignore next */
    const sample = await fs.readFile(samplePath).catch(() => null)
    return sample?.length ? sample : null
  } finally {
    await fs.rm(samplePath, { force: true })
  }
}

/*
  A video becomes a grid of its frames, an audio file its tags and, with
  withSample, a sample of its sound to transcribe. The file's streams
  decide, not its extension, so an mp4 with only sound is read as audio
*/
const readMedia = async ({ frames, filePath, withSample }) => {
  const { tags, duration, hasAudio, hasVideo } = await probeMedia({ filePath })
  const tagText = formatTags({ tags, duration })

  if (hasVideo) {
    const image = await readVideoFrames({ frames, duration, filePath })
    return { image, kind: 'video', tags: tagText }
  }

  if (!hasAudio) throw new Error('This file has no picture or sound')
  const sample = withSample ? await readAudioSample({ filePath }) : null
  return { sample, kind: 'audio', tags: tagText }
}

module.exports = readMedia
