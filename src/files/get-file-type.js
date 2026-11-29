const path = require('path')

const supportedExtensions = require('./supported-extensions')

const imageExtensions = [
  '.jpg',
  '.jpeg',
  '.jpe',
  '.jfif',
  '.png',
  '.bmp',
  '.tif',
  '.tiff',
  '.webp',
  '.gif',
  '.avif',
  '.heic',
  '.heif'
]

const rawExtensions = [
  '.cr2',
  '.cr3',
  '.nef',
  '.nrw',
  '.arw',
  '.raf',
  '.orf',
  '.rw2',
  '.pef',
  '.dng',
  '.3fr',
  '.erf',
  '.x3f'
]

const documentExtensions = [
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ods',
  '.pptx',
  '.odt',
  '.odp',
  '.rtf',
  '.epub'
]

const videoExtensions = [
  '.mp4',
  '.mov',
  '.m4v',
  '.mkv',
  '.avi',
  '.webm',
  '.wmv',
  '.flv',
  '.3gp',
  '.3g2',
  '.mts',
  '.m2ts',
  '.mpg',
  '.mpeg',
  '.mxf',
  '.ogv'
]

const audioExtensions = [
  '.mp3',
  '.wav',
  '.m4a',
  '.m4b',
  '.aac',
  '.flac',
  '.ogg',
  '.oga',
  '.opus',
  '.wma',
  '.aiff',
  '.aif',
  '.amr'
]

/*
  The type decides how convert/convert-file.js reads a file. Every file is
  turned into text or an image before the AI sees it
*/
const getFileType = ({ filePath }) => {
  const ext = path.extname(filePath).toLowerCase()

  if (!supportedExtensions.includes(ext)) return null
  if (imageExtensions.includes(ext)) return 'image'
  if (rawExtensions.includes(ext)) return 'raw'
  if (ext === '.pdf') return 'pdf'
  if (ext === '.eml') return 'email'
  if (documentExtensions.includes(ext)) return 'document'
  if (videoExtensions.includes(ext)) return 'video'
  if (audioExtensions.includes(ext)) return 'audio'

  // Plain text, code and data files
  return 'text'
}

module.exports = getFileType
