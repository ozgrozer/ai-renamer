const path = require('path')

const special = /[.+^$()|\\]/

// A glob like "Screenshot*", "*.{png,jpg}" or "photos/**/*.jp?g" as a
// regular expression. * is any text but a slash, ** is any folders, ? is
// one letter, [abc] is one of them and {a,b} is either word. Letter case
// is ignored, so *.png matches IMG.PNG too
const globToRegExp = ({ pattern }) => {
  let source = ''
  let inBraces = false

  for (let index = 0; index < pattern.length; index++) {
    const char = pattern[index]

    if (char === '*' && pattern[index + 1] === '*') {
      // **/ matches no folder too, so photos/**/*.jpg finds photos/a.jpg
      const slash = pattern[index + 2] === '/'
      source += slash ? '(?:.*/)?' : '.*'
      index += slash ? 2 : 1
    } else if (char === '*') {
      source += '[^/]*'
    } else if (char === '?') {
      source += '[^/]'
    } else if (char === '[') {
      const end = pattern.indexOf(']', index + 1)
      if (end === -1) {
        source += '\\['
        continue
      }
      const set = pattern.slice(index + 1, end).replace(/^!/, '^')
      source += `[${set.replace(/\\/g, '\\\\')}]`
      index = end
    } else if (char === '{' && !inBraces) {
      inBraces = true
      source += '(?:'
    } else if (char === '}' && inBraces) {
      inBraces = false
      source += ')'
    } else if (char === ',' && inBraces) {
      source += '|'
    } else {
      source +=
        special.test(char) || char === '{' || char === '}' ? `\\${char}` : char
    }
  }

  return new RegExp(`^${source}$`, 'i')
}

/*
  Whether a file is picked by --pattern. A pattern with a slash is matched
  against the path inside the folder, one without against the filename
*/
const matchPattern = ({ patterns, relativePath }) => {
  if (!patterns?.length) return true

  const posixPath = relativePath.split(path.sep).join('/')
  const name = path.posix.basename(posixPath)

  return patterns.some(pattern => {
    const glob = pattern.replace(/^\.\//, '')
    const target = glob.includes('/') ? posixPath : name
    return globToRegExp({ pattern: glob }).test(target)
  })
}

module.exports = matchPattern
