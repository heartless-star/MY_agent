import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  LEADER_SKILL_MAX_BYTES,
  LeaderSkillError,
  loadLeaderSkillFile,
  parseLeaderSkill,
  publicLeaderSkill,
} from '../lib/bridge/leader-skill.js'

function withTempFile(text, run) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'leader-skill-'))
  const file = path.join(directory, 'SKILL.md')
  fs.writeFileSync(file, text)
  try {
    return run(file, directory)
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
}

test('parses BOM, CRLF, and quoted frontmatter without changing the body', () => {
  const text = '\uFEFF---\r\nname: "leader"\r\ndescription: "Leader playbook"\r\nwhenToUse: "When leading"\r\n---\r\n\r\n# Leader\r\n\r\n正文\r\n'
  const parsed = parseLeaderSkill(text)
  assert.deepEqual(parsed, {
    name: 'leader',
    description: 'Leader playbook',
    whenToUse: 'When leading',
    content: '# Leader\n\n正文',
  })
})

test('rejects malformed Leader Skill frontmatter and empty bodies', () => {
  assert.throws(() => parseLeaderSkill('# no frontmatter'), /缺少 YAML frontmatter/)
  assert.throws(() => parseLeaderSkill('---\nname: "leader"\n'), /缺少结束分隔线/)
  assert.throws(() => parseLeaderSkill('---\nname: "Leader Bad"\ndescription: "x"\n---\nbody'), /kebab-case/)
  assert.throws(() => parseLeaderSkill('---\nname: "leader"\n---\nbody'), /缺少 description/)
  assert.throws(() => parseLeaderSkill('---\nname: "leader"\ndescription: "x"\n---\n  \n'), /正文为空/)
})

test('loads a workspace Leader Skill file and exposes only public metadata', () => {
  const text = '---\nname: "leader"\ndescription: "Leader playbook"\n---\n\n# Leader\n\nBody\n'
  withTempFile(text, (file, directory) => {
    const loaded = loadLeaderSkillFile(file)
    assert.equal(loaded.name, 'leader')
    assert.equal(loaded.description, 'Leader playbook')
    assert.equal(loaded.whenToUse, '')
    assert.equal(loaded.content, '# Leader\n\nBody')
    assert.equal(loaded.file, file)
    assert.equal(loaded.dir, directory)
    assert.equal(loaded.size, Buffer.byteLength(text, 'utf8'))
    assert.equal(typeof loaded.modifiedAt, 'number')
    const publicMeta = publicLeaderSkill(loaded)
    assert.equal('content' in publicMeta, false)
    assert.equal(publicMeta.file, file)
    assert.equal(publicMeta.dir, directory)
  })
})

test('reports missing, non-file, oversized, and unreadable Leader Skill paths clearly', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'leader-skill-errors-'))
  try {
    assert.throws(
      () => loadLeaderSkillFile(path.join(directory, 'missing.md')),
      (error) => error instanceof LeaderSkillError && /未找到 Leader Skill 文件/.test(error.message),
    )
    assert.throws(
      () => loadLeaderSkillFile(directory),
      (error) => error instanceof LeaderSkillError && /不是文件/.test(error.message),
    )
    const oversized = path.join(directory, 'oversized.md')
    fs.writeFileSync(oversized, 'x'.repeat(LEADER_SKILL_MAX_BYTES + 1))
    assert.throws(
      () => loadLeaderSkillFile(oversized),
      (error) => error instanceof LeaderSkillError && /文件过大/.test(error.message),
    )
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})
