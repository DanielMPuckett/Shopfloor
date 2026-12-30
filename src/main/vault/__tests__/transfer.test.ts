import { strToU8, zipSync } from 'fflate'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ImportPreview } from '../../../shared/vault'
import { readExport } from '../read-export'
import { addImported, deleteImported, exportTo, forgetImport, openImport, readImport } from '../transfer'
import { Vault } from '../vault'

const { pickPath, pickSavePath } = vi.hoisted(() => ({ pickPath: vi.fn(), pickSavePath: vi.fn() }))
vi.mock('../../open-dialog', () => ({ pickPath, pickSavePath }))
vi.mock('../crypto', async (load) => {
  const real = await load<typeof import('../crypto')>()
  return { ...real, newPasswordWork: async () => ({ ...(await real.newPasswordWork()), passes: 1, memoryBytes: 8 * 1024 * 1024 }) }
})

const read = (file: string | object): ReturnType<typeof readExport> => readExport(strToU8(typeof file === 'string' ? file : JSON.stringify(file)))
const AT = '2024-05-06T07:08:09Z'
const TRICKY = ' a,"b"\\<&>é\'; '

describe('exports of other password managers', () => {
  it('reads 1Password (.1pux)', () => {
    const item = (categoryUuid: string, title: string, details: object, overview: object = {}): object => ({
      uuid: 'x', favIndex: 0, createdAt: 1, updatedAt: Date.parse(AT) / 1000, state: 'active', categoryUuid, overview: { subtitle: '', title, url: '', ...overview }, details: { loginFields: [], notesPlain: '', sections: [], passwordHistory: [], ...details }
    })
    const items = [
      item('001', 'Dropbox', {
        loginFields: [
          { value: 'wendy', id: '', name: 'email', fieldType: 'E', designation: 'username' },
          { value: TRICKY, id: '', name: 'password', fieldType: 'P', designation: 'password' }
        ],
        notesPlain: 'Blue folder',
        sections: [{ title: 'Security', name: 's', fields: [{ title: 'PIN', id: 'p', value: { concealed: '4892' } }, { title: 'code', id: 't', value: { totp: 'otpauth://totp/x' } }, { title: 'empty', id: 'e', value: { string: '' } }] }]
      }, { url: 'https://dropbox.com/', urls: [{ label: 'website', url: 'https://dropbox.com/' }, { label: '', url: 'https://db.tt' }] }),
      item('005', 'Router', { password: 'only-this' }),
      item('112', 'Payments API', { sections: [{ fields: [{ title: 'credential', id: 'credential', value: { concealed: 'sk-1' } }, { title: 'expires', id: 'expires', value: { date: 1735689600 } }] }] }),
      item('114', 'Laptop', { sections: [{ fields: [{ title: 'private key', id: 'private_key', value: { sshKey: { privateKey: 'PRIVATE', metadata: { publicKey: 'ssh-ed25519 AAA' } } } }] }] }),
      item('003', 'Alarm', { notesPlain: '1234' }),
      item('006', 'Scan.pdf', {})
    ]
    const zip = zipSync({ 'export.attributes': strToU8('{}'), 'export.data': strToU8(JSON.stringify({ accounts: [{ attrs: {}, vaults: [{ attrs: {}, items }] }] })), 'files/x__scan.pdf': strToU8('x') })
    const changedAt = Date.parse(AT)
    expect(readExport(zip)).toEqual({
      from: '1Password',
      empty: 1,
      secrets: [
        { name: 'Dropbox', kind: 'login', fields: { username: 'wendy', password: TRICKY, website: 'https://dropbox.com/', notes: 'Website: https://db.tt\nPIN: 4892\nOne-time code: otpauth://totp/x\nBlue folder' }, changedAt },
        { name: 'Router', kind: 'login', fields: { password: 'only-this' }, changedAt },
        { name: 'Payments-API', kind: 'key', fields: { value: 'sk-1', notes: 'expires: 2025-01-01' }, changedAt },
        { name: 'Laptop', kind: 'key', fields: { value: 'PRIVATE', notes: 'Public key: ssh-ed25519 AAA' }, changedAt },
        { name: 'Alarm', kind: 'note', fields: { text: '1234' }, changedAt }
      ]
    })
  })

  it('reads Bitwarden (.json)', () => {
    const { from, secrets } = read({
      encrypted: false,
      folders: [],
      items: [
        { type: 1, name: 'Twitter', notes: null, fields: [{ name: 'PIN', value: '1', type: 0 }], login: { uris: [{ match: null, uri: 'twitter.com' }], username: 'me', password: 'p', totp: null, passwordRevisionDate: AT }, revisionDate: '2026-01-01T00:00:00Z', deletedDate: null },
        { type: 3, name: 'Visa', card: { cardholderName: 'Ada', number: '4111', code: null } },
        { type: 5, name: 'Server', sshKey: { privateKey: 'PRIVATE', publicKey: 'PUBLIC', keyFingerprint: 'F' } },
        { type: 1, name: 'Gone', login: { password: 'x' }, deletedDate: AT }
      ]
    })
    expect(from).toBe('Bitwarden')
    expect(secrets).toEqual([
      { name: 'Twitter', kind: 'login', fields: { username: 'me', password: 'p', website: 'twitter.com', notes: 'PIN: 1' }, changedAt: Date.parse(AT) },
      { name: 'Visa', kind: 'note', fields: { text: 'Cardholder name: Ada\nNumber: 4111' } },
      { name: 'Server', kind: 'key', fields: { value: 'PRIVATE', notes: 'Public key: PUBLIC' } }
    ])
  })

  it('reads KeePass (.xml), without old versions and the recycle bin', () => {
    const entry = (title: string, password: string, more = ''): string =>
      `<Entry><UUID>e</UUID><String><Key>Title</Key><Value>${title}</Value></String><String><Key>Password</Key><Value ProtectInMemory="True">${password}</Value></String>${more}`
    const { from, secrets } = read(`<?xml version="1.0" encoding="utf-8" standalone="yes"?>
<KeePassFile><Meta><RecycleBinUUID>BIN=</RecycleBinUUID></Meta><Root><Group><UUID>ROOT</UUID><Name>x</Name>
  ${entry('Bank &amp; Co', ' a,"b"\\&lt;&amp;&gt;é\'; ', `<String><Key>UserName</Key><Value>ada</Value></String><String><Key>URL</Key><Value /></String><String><Key>TimeOtp-Secret-Base32</Key><Value>ABC</Value></String><Times><LastModificationTime>${AT}</LastModificationTime></Times><History>${entry('Bank', 'older')}</Entry></History>`)}</Entry>
  <Group><UUID>BIN=</UUID><Group><UUID>IN</UUID>${entry('Thrown away', 'x')}</Entry></Group></Group>
  <Group><UUID>OTHER</UUID>${entry('Mail', 'y')}</Entry></Group>
</Group></Root></KeePassFile>`)
    expect(from).toBe('KeePass')
    expect(secrets).toEqual([
      { name: 'Bank-Co', kind: 'login', fields: { username: 'ada', password: TRICKY, notes: 'One-time code: ABC' }, changedAt: Date.parse(AT) },
      { name: 'Mail', kind: 'login', fields: { password: 'y' } }
    ])
  })

  it.each([
    ['1Password', '\uFEFFTitle,Url,Username,Password,OTPAuth,Favorite,Archived,Tags,Notes\nShop,https://shop.com,ada," a,""b""\\<&>é\'; ",otp,false,false,x,"two\nlines"\n', 'https://shop.com'],
    ['Bitwarden', 'folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\nSocial,1,login,Shop,"two\nlines",,0,shop.com,ada," a,""b""\\<&>é\'; ",otp\n', 'shop.com'],
    ['KeePass', '"Account","Login Name","Password","Web Site","Comments"\r\n"Shop","ada"," a,\\"b\\"\\\\<&>é\'; ","shop.com","One-time code: otp\ntwo\nlines"\r\n', 'shop.com'],
    ['KeePass', '"Group","Title","Username","Password","URL","Notes","TOTP","Icon","Last Modified","Created"\n"Root","Shop","ada"," a,""b""\\<&>é\'; ","shop.com","two\nlines","otp","0","","2020-01-01T00:00:00Z"\n', 'shop.com']
  ])('reads the table of %s', (from, csv, website) => {
    expect(read(csv)).toEqual({ from, empty: 0, secrets: [{ name: 'Shop', kind: 'login', fields: { username: 'ada', password: TRICKY, website, notes: 'One-time code: otp\ntwo\nlines' } }] })
  })

  it('reads the table of a browser, and names an entry after its website', () => {
    expect(read('name,url,username,password,note\n,https://shop.com/login,ada,p,\n').secrets[0]).toMatchObject({ name: 'shop.com', kind: 'login' })
  })

  it('keeps a title that can’t be a name', () => {
    expect(read('name,url,password\n東京 Bank,x,p\nÉcole,x,p\n').secrets.map(({ name, fields }) => [name, fields['notes']])).toEqual([['Bank', 'Title: 東京 Bank'], ['Ecole', undefined]])
  })

  it.each([
    ['an encrypted Bitwarden export', '{"encrypted": true, "data": "x"}', 'without a password'],
    ['a KeePass database', new Uint8Array([3, 0xd9, 0xa2, 0x9a, 1]), 'KeePass XML'],
    ['a table without passwords', 'a,b\n1,2\n', 'name the columns'],
    ['half a file', '{"items": [{"name": "TOP-SECRET', 'damaged'],
    ['another JSON file', '{"name": "TOP-SECRET"}', 'not an export of Bitwarden'],
    ['a zip with other files', zipSync({ 'a.txt': strToU8('x') }), 'not an export'],
    ['an XML file that expands itself', '<!DOCTYPE x [<!ENTITY a "aaaa">]><KeePassFile>&a;</KeePassFile>', 'damaged'],
    ['nothing', '', '']
  ])('refuses %s, and says why', (_, file, why) => {
    const act = (): unknown => (typeof file === 'string' ? read(file) : readExport(file))
    expect(act).toThrow(why)
    expect(act).not.toThrow('TOP-SECRET')
  })
})

describe('the vault', () => {
  const PASSWORD = 'correct horse battery'
  let dir: string
  let vault: Vault
  const at = (name: string): string => join(dir, name)
  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'transfer-'))
    vault = new Vault({ problem: async () => 'none', keep: async (t) => t, giveBack: async (t) => t }, undefined, at('vault.json'))
    await vault.create(PASSWORD)
  })
  afterEach(() => {
    forgetImport()
    vault.lock()
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  })
  const importing = async (name: string, text: string): Promise<ImportPreview> => {
    writeFileSync(at(name), text)
    pickPath.mockResolvedValue(at(name))
    return (await readImport(vault)) as ImportPreview
  }

  it('shows what will be added without the values, finds duplicates, and adds what was chosen', async () => {
    await vault.add({ name: 'shop', kind: 'login', fields: { username: 'ada', password: 'one', website: 'https://www.shop.com/' } })
    const preview = await importing('p.csv', 'name,url,username,password\nMy shop,shop.com,ada,one\nShop,shop.com,bob,two\nMail,mail.com,ada,three\nMail again,https://mail.com,ada,three\n')
    expect(preview).toEqual({
      file: 'p.csv',
      from: 'CSV',
      empty: 0,
      items: [
        { name: 'My-shop', kind: 'login', username: 'ada', website: 'shop.com', same: 'shop in the vault' },
        { name: 'Shop-2', kind: 'login', username: 'bob', website: 'shop.com' },
        { name: 'Mail', kind: 'login', username: 'ada', website: 'mail.com' },
        { name: 'Mail-again', kind: 'login', username: 'ada', website: 'https://mail.com', same: 'Mail in this file' }
      ]
    })
    expect(JSON.stringify(preview)).not.toMatch(/one|two|three/)
    expect(await addImported(vault, [1, 2, 2, 9])).toBe(2)
    expect((await vault.list()).map(({ name }) => name)).toEqual(['Mail', 'shop', 'Shop-2'])
    expect(await vault.value('Shop-2')).toBe('two')
    await deleteImported()
    expect(existsSync(at('p.csv'))).toBe(false)
    await expect(addImported(vault, [0])).rejects.toThrow('Choose the file again')
  })

  it('knows how old an imported password is', async () => {
    await importing('p.csv', '"Title","Username","Password","Last Modified"\n"Old","ada","vK7m-Qw2xRt9_Lp4sZb8","2020-01-01T00:00:00Z"\n')
    await addImported(vault, [0])
    expect(await vault.warnings()).toMatchObject([{ kind: 'old' }])
  })

  it('deletes nothing that was not imported', async () => {
    await importing('p.csv', 'name,url,password\nA,x,p\n')
    await expect(deleteImported()).rejects.toThrow()
    expect(existsSync(at('p.csv'))).toBe(true)
  })

  const fill = async (): Promise<void> => {
    await vault.add({ name: 'shop', kind: 'login', fields: { username: 'ada', password: TRICKY, website: 'shop.com', notes: 'two\nlines' } })
    await vault.add({ name: 'api', kind: 'key', fields: { value: 'sk-1' } })
    await vault.add({ name: 'tls', kind: 'certificate', fields: { certificate: 'CERT', 'private-key': 'PRIVATE', passphrase: 'pass' } })
    await vault.add({ name: 'alarm', kind: 'note', fields: { text: '1234' } })
  }

  it('exports encrypted, and reads that back as it was', async () => {
    await fill()
    pickSavePath.mockResolvedValue(at('out'))
    await expect(exportTo(vault, 'encrypted', 'not the password', 'another long password')).rejects.toThrow('not the password')
    await expect(exportTo(vault, 'encrypted', PASSWORD, 'short')).rejects.toThrow('at least')
    expect(await exportTo(vault, 'encrypted', PASSWORD, 'another long password')).toBe(at('out'))
    const text = readFileSync(at('out'), 'utf8')
    for (const secret of ['shop.com', 'sk-1', 'PRIVATE']) expect(text).not.toContain(secret)
    const before = await vault.everything(PASSWORD)
    for (const { id } of before) await vault.remove(id)
    pickPath.mockResolvedValue(at('out'))
    expect(await readImport(vault)).toBe('password')
    await expect(openImport(vault, PASSWORD)).rejects.toThrow('password of the export')
    const { items } = await openImport(vault, 'another long password')
    await addImported(vault, items.map((_, i) => i))
    const bare = (secrets: typeof before): unknown => secrets.map(({ name, kind, fields, secretChangedAt }) => ({ name, kind, fields, secretChangedAt }))
    expect(bare(await vault.everything(PASSWORD))).toEqual(bare(before))
  })

  it.each(['json', 'csv'] as const)('exports %s that others read, and only this person can', async (format) => {
    await fill()
    pickSavePath.mockResolvedValue(at('out'))
    await exportTo(vault, format, PASSWORD)
    if (process.platform !== 'win32') expect(statSync(at('out')).mode & 0o077).toBe(0)
    const { secrets } = readExport(readFileSync(at('out')))
    expect(secrets[0]).toMatchObject({ name: 'shop', kind: 'login', fields: { username: 'ada', password: TRICKY, website: 'shop.com', notes: 'two\nlines' } })
    const all = JSON.stringify(secrets)
    for (const secret of ['sk-1', 'CERT', 'PRIVATE', 'pass', '1234']) expect(all).toContain(secret)
  })
})
