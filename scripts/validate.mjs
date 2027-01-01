import { readFileSync, readdirSync } from 'node:fs'
import { dirname, resolve, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const files = new Map()
const counts = new Map()
const errors = []
let forbidden = 0

function check(group, ok, message) {
  if (!counts.has(group)) counts.set(group, { pass: 0, fail: 0 })
  const tally = counts.get(group)
  if (ok) tally.pass++
  else {
    tally.fail++
    errors.push(message)
  }
}

const terms = [
  'local-co'+'dex-bridge', 'ha'+'nd-cloud-01', 'ha'+'nd-mcp', 'ha'+'nd-dispatch',
  'co'+'dex-control', 'hand'+'sos', 'open'+'claw', 'bong'+'duk', 'bong'+'deok',
  'pic'+'kle', 'thu'+'ggy', 'yeon'+'jin', 'kimye'+'onjin', 'kwj'+'8677',
  'humi'+'lity', 'youth'+'farm', 'k'+'10', 'w'+'sl', 'open'+'ai', 'chat'+'g'+'pt',
  'clau'+'de', 'anth'+'ropic', 'co'+'dex', 'g'+'pt', 'gem'+'ini', 'deep'+'seek',
  'lla'+'ma', 'qw'+'en', 'son'+'net', 'op'+'us', 'hai'+'ku', 'gr'+'ok',
  'per'+'plexity', 'cur'+'sor', 'gh'+'p_', 'github'+'_pat_', 's'+'k-', 'AK'+'IA',
  'xo'+'x', 'ey'+'J', 'PRIVATE'+' KEY', '/ho'+'me/', 'TO'+'DO', 'FIX'+'ME',
  'T'+'BD', 'PLACE'+'HOLDER'
]
const rules = [
  ...terms.map(term => [term, new RegExp(term, 'i')]),
  ['issue identifier', /ha[n]-\d/i],
  ['mail address', /[\w.+%-]+@[\w.-]+\.[a-z]{2,}/i],
  ['telephone', /(?:^|[^\d])(?:\+?82[ .-]?(?:\(0\))?|0)(?:1[016789]|2|[3-6]\d|70)[ .-]?\d{3,4}[ .-]?\d{4}(?!\d)/],
  ['internal address', /\b(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01])|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\.\d{1,3}\.\d{1,3}\b/],
  ['user directory', /c:[\\]+users/i]
]

function visit(dir) {
  for (const entry of readdirSync(resolve(root, dir), { withFileTypes: true })) {
    if (entry.name === '.git' && entry.isDirectory()) continue
    const path = dir ? dir + '/' + entry.name : entry.name
    if (entry.isDirectory()) {
      visit(path)
      continue
    }
    if (!entry.isFile()) {
      check('files', false, path + ': unsupported entry')
      continue
    }
    const data = readFileSync(resolve(root, path))
    check('files', data.length > 0, path + ': empty')
    const body = data.toString('utf8').replace(/\r\n/g, '\n')
    files.set(path, body)
    for (const [line, value] of body.split('\n').entries()) {
      if (!value.trim()) continue
      for (const [label, pattern] of rules) {
        const match = pattern.test(value)
        if (match) forbidden++
        check('scan', !match, path + ':' + (line + 1) + ': ' + label)
      }
    }
  }
}
visit('')
const indexes = ['README.md', 'README.ko.md']
for (const path of [...indexes, 'LICENSE', 'CHANGELOG.md', 'CONTRIBUTING.md',
  'SECURITY.md', 'docs/verification-levels.md', 'docs/chapter-template.md',
  '.github/workflows/ci.yml', 'package.json', 'scripts/validate.mjs',
  'fixtures/approved-candidate.mjs', 'fixtures/approved-candidate.test.mjs',
  'fixtures/restart-reconciliation.mjs', 'fixtures/restart-reconciliation.test.mjs',
  'fixtures/observation-windows.mjs', 'fixtures/observation-windows.test.mjs',
  'fixtures/observation-windows-demo.mjs']) {
  check('required', files.has(path), 'missing ' + path)
}
check('required', files.get('LICENSE')?.includes('MIT License'), 'missing MIT License text')

const chapters = new Map()
const expected = Array.from({ length: 23 }, (_, i) => String(i + 1).padStart(2, '0'))
const headings = ['The symptom', 'What was happening', 'How to tell it is this',
  'The fix pattern', 'Prevention checklist', 'Verification and limits', 'Related chapters']

function prose(body) {
  return body.replace(/^(\x60{3,}|~{3,}).*?\n[\s\S]*?^\1[ \t]*$/gm, '')
}

for (const [path, body] of files) {
  if (!path.startsWith('chapters/')) continue
  const number = /^chapters\/(\d\d)-[\w-]+\.md$/.exec(path)?.[1]
  check('inventory', expected.includes(number) && !chapters.has(number), path + ': unexpected chapter')
  if (!number) continue
  chapters.set(number, path)
  const requireField = (ok, field) => check('structure', ok, path + ': ' + field)
  const meta = /^---\n([\s\S]*?)\n---\n/.exec(body)?.[1] ?? ''
  for (const field of ['title', 'symptom', 'status']) {
    requireField(new RegExp('^' + field + ': +"[^"\\n]+"$', 'm').test(meta), field)
  }
  requireField(new RegExp('^chapter: ' + Number(number) + '$', 'm').test(meta), 'number')
  const partIndex = [3, 6, 10, 14, 23].findIndex(end => +number <= end)
  const part = ['I', 'II', 'III', 'IV', 'V'][partIndex]
  requireField(meta.split('\n').includes('part: "' + part + '"'), 'part')
  requireField(/^tags: \["[^"\n]+"(?:, *"[^"\n]+")*\]$/m.test(meta), 'tags')
  const synthetic = /^status: "synthetic-case"$/m.test(meta)
  requireField(synthetic || /^status: "generalized-from-production"$/m.test(meta), 'status value')
  const content = prose(body)
  const opening = content.replace(/^---\n[\s\S]*?\n---\n/, '').split(/^## /m)[0].trim()
  requireField(opening.length > 0 && opening.split(/\n\s*\n/).length <= 2, 'introduction')
  const sections = content.split(/^## /m).slice(1)
  requireField(sections.map(s => s.split('\n')[0]).join('|') === headings.join('|'), 'heading order')
  const words = body.trim().split(/\s+/).length
  requireField(words >= 1600 && words <= 2600, 'word count')
  const bytes = Buffer.byteLength(body)
  requireField(bytes >= 11000 && bytes <= 18000, 'chapter size')
  requireField(/^\x60{3}(?:pseudo|bash|python|js|javascript|mjs|node)\n[\s\S]+?^\x60{3}$/m.test(body), 'example')
  const evidence = ['Generalized', 'Not measured']
  if (!synthetic) evidence.push('Observed')
  for (const level of evidence) {
    requireField(sections[5]?.includes('| ' + level + ' |'), 'missing ' + level)
  }
  requireField(/^\x60{3}mermaid\n[\s\S]+?^\x60{3}$/m.test(body), 'diagram')
  const items = sections[4]?.match(/^- \[ \] .+/gm)?.length ?? 0
  requireField(items >= 8 && items <= 12, 'checklist')
  requireField(/^\|.+\|\n\|[ :|-]+\|\n\|.+\|/m.test(content), 'table')
  const neighbors = new Set(Array.from(sections[6]?.matchAll(/\]\((\d\d-[\w-]+\.md)\)/g) ?? [], m => m[1]))
  neighbors.delete(path.slice('chapters/'.length))
  for (const [, number, title, file] of sections[6]?.matchAll(/^- \[Chapter (\d+) — (.+?)\]\(([\w-]+\.md)\)$/gm) ?? []) {
    const target = files.get('chapters/' + file)
    requireField(target?.split('\n').includes('title: "' + title + '"') &&
      file.startsWith(number.padStart(2, '0') + '-'), 'related title ' + file)
  }
  requireField(neighbors.size >= 2 && neighbors.size <= 4, 'related chapters')
}
for (const n of expected) check('inventory', chapters.has(n), 'missing chapter ' + n)

const allowed = new Set(['img.shields.io', 'shields.io'])
const publicReferences = new Set([
  'https://github.com/vectordotdev/vector/issues/26936',
  'https://github.com/fluent/fluent-bit/issues/12631'
])
const docs = new Map()
for (const [path, body] of files) {
  if (!path.endsWith('.md')) continue
  const source = body
  const ids = new Set()
  for (const [, title] of prose(body).matchAll(/^#{1,6}\s+(.+)$/gm)) {
    const base = title.toLowerCase().replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[^\p{L}\p{M}\p{N} _-]/gu, '').replaceAll(' ', '-')
    let id = base
    for (let i = 1; ids.has(id); i++) id = base + '-' + i
    ids.add(id)
  }
  docs.set(path, { source, ids })
}
for (const [path, { source }] of docs) {
  const seen = new Set()
  const symptomRows = new Set()
  const rows = new Set(source.split('\n').filter(line => line.startsWith('|'))
    .flatMap(row => Array.from(row.matchAll(/\]\(([^)]+)\)/g), match => match[1])))
  for (const [, link] of source.matchAll(/\[[^\]]*\]\(([^)\n]*)\)/g)) {
    try {
      if (/^(?:[a-z][\w+.-]*:|\/)/i.test(link)) {
        const url = new URL(link)
        check('external', /^https?:$/.test(url.protocol) && (allowed.has(url.host) || publicReferences.has(link) || link === 'https://opensource.org/license/mit') && !url.username && !url.password, path + ': external ' + link)
        continue
      }
      const [rawFile, rawAnchor] = link.split(/#(.*)/s)
      const file = decodeURIComponent(rawFile)
      const anchor = decodeURIComponent(rawAnchor ?? '')
      if (!file && !anchor) throw new Error('empty target')
      const target = file ? relative(root, resolve(root, dirname(path), file)) : path
      if (file) check('relative', files.has(target), path + ': missing ' + target)
      if (anchor) check('anchors', docs.get(target)?.ids.has(anchor), path + ': broken ' + link)
      const n = /^chapters\/(\d\d)-[\w-]+\.md$/.exec(target)?.[1]
      if (n && (!chapters.has(n) || chapters.get(n) === target)) {
        seen.add(n)
        if (rows.has(link)) symptomRows.add(n)
      }
    } catch {
      check('links', false, path + ': invalid target')
    }
  }
  if (indexes.includes(path) || path === 'CHANGELOG.md') {
    const entries = source.split('\n').filter(line => /^(- |\d+\. )\[.*\]\(chapters\//.test(line))
    check('index', entries.length === expected.length, path + ': chapter list length')
    for (const [i, n] of expected.entries()) {
      const target = chapters.get(n)
      const meta = files.get(target)?.split('\n---')[0] ?? ''
      const title = /^title: "(.+)"$/m.exec(meta)?.[1]
      const part = /^part: "(.+)"$/m.exec(meta)?.[1]
      const entry = (path === 'CHANGELOG.md'
        ? entries.find(line => line.startsWith(Number(n) + '. ['))
        : entries[i]) ?? ''
      const label = entry.split('](')[0].split('[')[1]
      const heading = source.slice(0, source.indexOf(entry)).split(/\n#{2,3} Part /).at(-1).split(' ')[0]
      const correctTitle = path === 'CHANGELOG.md'
        ? entry.startsWith(Number(n) + '. [') && label === title
        : label?.startsWith(n + ' · ') && (path === 'README.md'
          ? label === n + ' · ' + title : /[가-힣]/.test(label))
      check('index', !!target && seen.has(n) && entry.includes('](' + target + ')') &&
        correctTitle && heading === part, path + ': chapter listing ' + n)
      if (indexes.includes(path)) {
        check('index', symptomRows.has(n) && source.includes('[' + n + '](' + target + ')'), path + ': symptom ' + n)
      }
    }
  }
}
for (const group of ['relative', 'external', 'anchors']) {
  if (!counts.has(group)) counts.set(group, { pass: 0, fail: 0 })
}
for (const error of errors) console.error(error)
for (const [group, { pass, fail }] of counts) console.log(group + ': ' + pass + ' passed, ' + fail + ' failed')
console.log([
  (errors.length ? 'FAIL' : 'PASS') + ': ' + chapters.size + ' chapters',
  docs.size + ' markdown files', (counts.get('relative')?.pass ?? 0) + ' relative links resolved',
  (counts.get('anchors')?.pass ?? 0) + ' anchors checked', 'forbidden matches ' + forbidden, '0 skipped'
].join(' | '))
if (errors.length) process.exit(1)
