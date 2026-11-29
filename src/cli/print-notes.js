const formatCount = require('./format-count')
const { hasFfmpeg } = require('../convert/ffmpeg')

const mediaTypes = ['video', 'audio']
const imageTypes = ['image', 'raw', 'video']
const ffmpegLink = 'Install it from https://ffmpeg.org/download.html'

const countType = ({ files, types }) =>
  files.filter(file => types.includes(file.fileType)).length

const printSkipped = ({ missing, unsupported }) => {
  missing.forEach(item => console.log(`🔴 Not found: ${item}`))
  if (!unsupported.length) return

  const extensions = [
    ...new Set(
      unsupported.map(file => file.match(/\.[^./\\]+$/)?.[0] || 'no extension')
    )
  ]
  const count = formatCount({ count: unsupported.length, word: 'file' })
  const list = extensions.slice(0, 10).join(', ')
  console.log(`🟡 Skipped ${count} ai-renamer can't read (${list})`)
}

/*
  Without ffmpeg, videos and audio files are left out with a note. In
  watch mode there is no list yet, the note says they will fail
*/
const removeMedia = async ({ files, watch }) => {
  const count = countType({ files, types: mediaTypes })
  if ((!watch && !count) || (await hasFfmpeg())) return files

  if (watch) {
    console.log(
      `🟡 ffmpeg is not installed, so videos and audio files can't be renamed. ${ffmpegLink}`
    )
    return files
  }

  const media = formatCount({ count, word: 'video or audio file' })
  console.log(
    `🟡 ffmpeg is not installed, so ${media} will be skipped. ${ffmpegLink}`
  )
  return files.filter(file => !mediaTypes.includes(file.fileType))
}

// What will not work as well as it could, said before the run starts
const printWarnings = ({ files, settings, canReadImages }) => {
  const imageCount = countType({ files, types: imageTypes })
  if (canReadImages === false && imageCount) {
    const images = formatCount({
      count: imageCount,
      word: 'image or video file'
    })
    console.log(
      `🟡 ${settings.model} can't read images, so ${images} will be skipped. Pick a vision model with --model, like gemma3 or llava`
    )
  }

  const audioCount = countType({ files, types: ['audio'] })
  if (!settings.transcribeModel && audioCount) {
    const audio = formatCount({ count: audioCount, word: 'audio file' })
    console.log(
      `🟡 ${audio} will be named by their tags only. To name them by what is said, set a speech to text model with --transcribe-model`
    )
  }
}

module.exports = { removeMedia, printSkipped, printWarnings }
