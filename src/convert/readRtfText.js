// Groups that hold settings, not text. Starting with one skips its group
const skippedWords = [
  'info',
  'pict',
  'object',
  'header',
  'footer',
  'fldinst',
  'fonttbl',
  'rsidtbl',
  'colortbl',
  'datastore',
  'listtable',
  'themedata',
  'xmlnstbl',
  'generator',
  'stylesheet',
  'latentstyles',
  'listoverridetable',
  'colorschememapping'
]

const lineWords = ['par', 'row', 'line', 'sect', 'page']

// Text written as \'hh bytes is in the Windows code page \ansicpg names
const getDecoder = ({ codePage }) => {
  try {
    return new TextDecoder(`windows-${codePage}`)
  } catch {
    return new TextDecoder('windows-1252')
  }
}

/*
  The plain text of an rtf file: control words and groups like the font
  table are skipped, \par becomes a new line, \'hh and \uN become letters
*/
const readRtfText = ({ buffer }) => {
  const rtf = buffer.toString('latin1')
  const stack = []
  let text = ''
  let skip = false
  // After \uN a reader that knows unicode skips this many fallback letters
  let unicodeSkip = 1
  let pendingSkip = 0
  let index = 0
  let decoder = getDecoder({ codePage: 1252 })

  const write = ({ value }) => {
    if (skip) return
    if (pendingSkip > 0) {
      pendingSkip -= 1
      return
    }
    text += value
  }

  while (index < rtf.length) {
    const char = rtf[index]

    if (char === '{') {
      stack.push({ skip, unicodeSkip })
      index += 1
      continue
    }

    if (char === '}') {
      ;({ skip, unicodeSkip } = stack.pop() || { skip: false, unicodeSkip: 1 })
      index += 1
      continue
    }

    if (char === '\r' || char === '\n') {
      index += 1
      continue
    }

    if (char !== '\\') {
      write({ value: char })
      index += 1
      continue
    }

    const next = rtf[index + 1]

    if (next === '\\' || next === '{' || next === '}') {
      write({ value: next })
      index += 2
      continue
    }

    if (next === "'") {
      const byte = parseInt(rtf.slice(index + 2, index + 4), 16)
      if (!Number.isNaN(byte)) {
        write({ value: decoder.decode(Uint8Array.of(byte)) })
      }
      index += 4
      continue
    }

    // {\*\word ...} marks a group older readers may skip
    if (next === '*') {
      skip = true
      index += 2
      continue
    }

    const match = /^([a-z]+)(-?\d+)? ?/i.exec(rtf.slice(index + 1, index + 40))
    if (!match) {
      // Other control symbols, like \~ for a no-break space
      if (next === '~') write({ value: ' ' })
      if (next === '\r' || next === '\n') write({ value: '\n' })
      index += 2
      continue
    }

    const [all, word, param] = match
    index += 1 + all.length

    if (skippedWords.includes(word)) skip = true
    else if (word === 'uc') unicodeSkip = Number(param) || 0
    else if (word === 'ansicpg') decoder = getDecoder({ codePage: param })
    else if (word === 'u' && param) {
      const code = Number(param)
      pendingSkip = 0
      write({ value: String.fromCharCode(code < 0 ? code + 65536 : code) })
      if (!skip) pendingSkip = unicodeSkip
    } else if (lineWords.includes(word)) write({ value: '\n' })
    else if (word === 'tab' || word === 'cell') write({ value: '\t' })
  }

  return text
}

module.exports = readRtfText
