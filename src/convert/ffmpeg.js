const { spawn } = require('child_process')

// A broken file can keep ffmpeg busy, each run is stopped after this
const timeout = 60 * 1000
// Only the start of what ffmpeg prints is read, it holds the file info
const maxStderr = 256 * 1024

const missingMessage =
  'ffmpeg is not installed. Install it from https://ffmpeg.org/download.html to rename videos and audio files'

// Tags that help name a file, in the order they are sent
const tagLabels = [
  ['title', 'Title'],
  ['artist', 'Artist'],
  ['album_artist', 'Album artist'],
  ['album', 'Album'],
  ['show', 'Show'],
  ['genre', 'Genre'],
  ['date', 'Date'],
  ['creation_time', 'Recorded'],
  ['com.apple.quicktime.creationdate', 'Recorded']
]

// The ffmpeg on the PATH, or the one FFMPEG_PATH points to
const getFfmpegPath = () => process.env.FFMPEG_PATH || 'ffmpeg'

// A path given as file:, so a name like pipe:1.mp4 is never read as a protocol
const toInput = ({ filePath }) => `file:${filePath}`

/*
  Runs ffmpeg and resolves with its exit code, output and messages. The
  timer is our own: spawn's timeout option keeps node running for the
  whole timeout when ffmpeg is not installed
*/
const runFfmpeg = ({ args }) =>
  new Promise((resolve, reject) => {
    const child = spawn(
      getFfmpegPath(),
      ['-hide_banner', '-nostdin', ...args],
      {
        windowsHide: true
      }
    )

    const output = []
    let stderr = ''
    let timedOut = false
    /* node:coverage ignore next 4 */
    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGKILL')
    }, timeout)

    child.stdout.on('data', chunk => output.push(chunk))
    child.stderr.on('data', chunk => {
      if (stderr.length < maxStderr) stderr += chunk
    })

    child.on('error', err => {
      clearTimeout(timer)
      reject(err.code === 'ENOENT' ? new Error(missingMessage) : err)
    })

    child.on('close', code => {
      clearTimeout(timer)
      /* node:coverage ignore next 4 */
      if (timedOut) {
        reject(new Error('Reading this file took too long'))
        return
      }
      resolve({ code, stderr, stdout: Buffer.concat(output) })
    })
  })

// Whether ffmpeg can be started, checked once before videos are read
const hasFfmpeg = async () => {
  try {
    await runFfmpeg({ args: ['-version'] })
    return true
  } catch {
    return false
  }
}

const toSeconds = ({ hours, minutes, seconds }) =>
  Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds)

/*
  A Metadata block of what ffmpeg prints: the lines under "Metadata:" that
  are indented deeper. A long value goes on in lines with an empty key
*/
const readMetadataBlock = ({ lines, start }) => {
  const tags = {}
  const header = lines[start]
  if (header?.trim() !== 'Metadata:') return tags

  const indent = header.search(/\S/) + 2
  let lastKey = null

  for (const line of lines.slice(start + 1)) {
    if (line.search(/\S/) < indent) break
    const separator = line.indexOf(':')
    const key = line.slice(0, separator).trim().toLowerCase()
    const value = line.slice(separator + 1).trim()

    if (!key && lastKey) tags[lastKey] += ` ${value}`
    else if (key) {
      tags[key] = value
      lastKey = key
    }
  }

  return tags
}

/*
  The tags of the file. Ogg and Opus files keep theirs on the stream, so
  the streams are read too and the file's own tags win
*/
const readTags = ({ lines }) => {
  let tags = {}

  lines.forEach((line, index) => {
    if (/^\s+Stream #0:/.test(line)) {
      tags = { ...readMetadataBlock({ lines, start: index + 1 }), ...tags }
    }
  })

  const input = lines.findIndex(line => line.startsWith('Input #0'))
  return { ...tags, ...readMetadataBlock({ lines, start: input + 1 }) }
}

/*
  What is in a video or audio file: its length, whether it has a picture
  or sound and its tags. ffmpeg prints this when it opens a file, it is
  run without an output so nothing is decoded
*/
const probeMedia = async ({ filePath }) => {
  const { stderr } = await runFfmpeg({ args: ['-i', toInput({ filePath })] })
  const lines = stderr.split(/\r?\n/)

  if (!lines.some(line => line.startsWith('Input #0'))) {
    throw new Error('Could not read this video or audio file')
  }

  const [, hours, minutes, seconds] =
    stderr.match(/Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/) || []
  const streams = lines.filter(line => /^\s+Stream #0:/.test(line))

  return {
    tags: readTags({ lines }),
    hasAudio: streams.some(line => line.includes(': Audio:')),
    duration: hours ? toSeconds({ hours, minutes, seconds }) : 0,
    // Cover art in music files shows up as a video stream
    hasVideo: streams.some(
      line => line.includes(': Video:') && !line.includes('(attached pic)')
    )
  }
}

const formatDuration = ({ seconds }) => {
  const whole = Math.round(seconds)
  const hours = Math.floor(whole / 3600)
  const minutes = Math.floor((whole % 3600) / 60)
  const rest = String(whole % 60).padStart(2, '0')
  return hours
    ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}`
    : `${minutes}:${rest}`
}

/*
  The tags worth sending to the AI as lines like "Title: Beach day", plus
  the length. Encoder names and the like are left out, and so is the place
  a phone saved, which is private
*/
const formatTags = ({ tags, duration }) => {
  const lines = []
  const used = new Set()

  for (const [key, label] of tagLabels) {
    const value = tags[key]?.slice(0, 200)
    if (!value || used.has(label)) continue

    if (label === 'Recorded') {
      // An empty date in the file reads as the start of 1970 or 1904
      if (/^(1970|1904)-01-01/.test(value)) continue
      lines.push(`Recorded: ${value.slice(0, 10)}`)
    } else {
      lines.push(`${label}: ${value}`)
    }
    used.add(label)
  }

  if (duration) lines.push(`Length: ${formatDuration({ seconds: duration })}`)
  return lines.join('\n')
}

module.exports = { toInput, runFfmpeg, hasFfmpeg, probeMedia, formatTags }
