import { expect, test, type Browser, type Page } from '@playwright/test'

/** WAV PCM mono de 0,2 s (cabeçalho de 44 bytes + silêncio). */
function wav(): Buffer {
  const rate = 8000
  const samples = Math.round(rate * 0.2)
  const h = Buffer.alloc(44)
  h.write('RIFF', 0)
  h.writeUInt32LE(36 + samples, 4)
  h.write('WAVEfmt ', 8)
  h.writeUInt32LE(16, 16)
  h.writeUInt16LE(1, 20)
  h.writeUInt16LE(1, 22)
  h.writeUInt32LE(rate, 24)
  h.writeUInt32LE(rate, 28)
  h.writeUInt16LE(1, 32)
  h.writeUInt16LE(8, 34)
  h.write('data', 36)
  h.writeUInt32LE(samples, 40)
  return Buffer.concat([h, Buffer.alloc(samples, 128)])
}
const WAV = wav()

async function newTable(page: Page): Promise<{ tableId: string; gmSecret: string; playerKey: string }> {
  const res = await page.request.post('/api/tables', { data: { name: 'E2E' } })
  expect(res.status()).toBe(201)
  return res.json()
}

const waitOpen = (page: Page) => page.waitForFunction(() => (window as any).__mesa?.getState().status === 'open')

async function open(browser: Browser, path: string, nickname: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage()
  await page.goto(path)
  await page.getByLabel('Seu apelido').fill(nickname)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await waitOpen(page)
  return page
}

const received = (page: Page) =>
  page.getByText(/sons recebidos: \d+/).evaluate((el) => Number(/sons recebidos: (\d+)/.exec(el.textContent ?? '')![1]))
const panel = (page: Page) => page.getByRole('region', { name: 'Sons' })

test('soundboard: mestre organiza, Ana toca e envia na pasta dela, Bia só ajusta o volume; Ctrl+Q bloqueia', async ({ browser }) => {
  test.setTimeout(90_000)
  const { tableId, gmSecret, playerKey } = await newTable((await (await browser.newContext()).newPage()))
  const gm = await open(browser, `/t/${tableId}?debug=1#gm=${gmSecret}`, 'Mestre')
  const ana = await open(browser, `/t/${tableId}?debug=1#j=${playerKey}`, 'Ana')
  const bia = await open(browser, `/t/${tableId}?debug=1#j=${playerKey}`, 'Bia')
  for (const p of [gm, ana, bia]) await p.getByRole('button', { name: 'Sons' }).click()

  // 1. mestre: pasta, envio na Todos, pôr em Combate
  await gm.getByRole('button', { name: '+ pasta' }).click()
  await gm.getByLabel('Nome da pasta').fill('Combate')
  await gm.keyboard.press('Enter')
  await expect(gm.getByRole('tab', { name: 'Combate' })).toBeVisible()
  await gm.getByRole('tab', { name: 'Todos' }).click()
  await gm.getByTestId('sound-input').setInputFiles({ name: 'espadada.wav', mimeType: 'audio/wav', buffer: WAV })
  const pad = gm.getByRole('button', { name: 'Espadada', exact: true })
  await expect(pad).toBeVisible()
  await gm.waitForTimeout(1100)
  await pad.click({ button: 'right' })
  await gm.getByRole('menuitemcheckbox', { name: 'Combate' }).click()
  await gm.keyboard.press('Escape')

  // 2. acesso da Ana
  await gm.waitForTimeout(1100)
  await gm.getByRole('tab', { name: 'Combate' }).click({ button: 'right' })
  await gm.getByRole('menuitemcheckbox', { name: 'Ana' }).click()
  await gm.keyboard.press('Escape')

  // 3. visões
  await expect(ana.getByRole('tab', { name: 'Combate' })).toBeVisible()
  await expect(ana.getByRole('button', { name: 'Espadada', exact: true })).toBeVisible()
  await expect(panel(ana).getByRole('tab', { name: 'Todos' })).toHaveCount(0)
  await expect(bia.getByLabel('Volume dos sons')).toBeVisible()
  await expect(bia.getByText('Nenhuma pasta liberada para você.')).toBeVisible()
  await expect(panel(bia).getByRole('tab')).toHaveCount(0)

  // 4. Ana toca duas vezes
  await ana.getByRole('button', { name: 'Espadada', exact: true }).click()
  await ana.getByRole('button', { name: 'Espadada', exact: true }).click()
  await expect.poll(() => received(gm)).toBe(2)
  await expect.poll(() => received(bia)).toBe(2)

  // 5. Ana envia na pasta dela
  await ana.waitForTimeout(1100)
  await ana.getByTestId('sound-input').setInputFiles({ name: 'porta.wav', mimeType: 'audio/wav', buffer: WAV })
  await expect(ana.getByRole('button', { name: 'Porta', exact: true })).toBeVisible()
  await gm.getByRole('tab', { name: 'Todos' }).click()
  await expect(gm.getByRole('button', { name: 'Porta', exact: true })).toBeVisible()
  await ana.getByRole('button', { name: 'Porta', exact: true }).click({ button: 'right' })
  await expect(ana.getByRole('menuitem', { name: 'Tirar da pasta' })).toBeVisible()
  await ana.keyboard.press('Escape')
  await ana.getByRole('button', { name: 'Espadada', exact: true }).click({ button: 'right' })
  await expect(ana.getByRole('menuitem')).toHaveCount(0)

  // 6. Ctrl+Q bloqueia a Ana por 5 s
  await gm.locator('body').click({ position: { x: 600, y: 400 } })
  await gm.keyboard.press('Control+q')
  const anaPad = ana.getByRole('button', { name: 'Espadada', exact: true })
  await expect(anaPad).toBeDisabled()
  await expect(ana.getByText(/Sons bloqueados/)).toBeVisible()
  await expect(anaPad).toBeEnabled({ timeout: 8000 })
  const before = await received(gm)
  await anaPad.click()
  await expect.poll(() => received(gm)).toBe(before + 1)

  // 7. excluir só da pasta
  await gm.waitForTimeout(1100)
  await gm.getByRole('tab', { name: 'Combate' }).click()
  await gm.getByRole('button', { name: 'Espadada', exact: true }).click({ button: 'right' })
  await gm.getByRole('menuitem', { name: 'Excluir' }).click()
  await gm.getByRole('button', { name: 'Só desta pasta' }).click()
  await expect(gm.getByRole('button', { name: 'Espadada', exact: true })).toHaveCount(0)
  await gm.getByRole('tab', { name: 'Todos' }).click()
  await expect(gm.getByRole('button', { name: 'Espadada', exact: true })).toBeVisible()
  await expect(ana.getByRole('button', { name: 'Espadada', exact: true })).toHaveCount(0)
})

test('janela Sons nasce ao lado do botão, sem Minimizar; abas e pastas têm largura fixa', async ({ browser }) => {
  test.setTimeout(60_000)
  const { tableId, gmSecret, playerKey } = await newTable(await (await browser.newContext()).newPage())
  const gm = await open(browser, `/t/${tableId}?debug=1#gm=${gmSecret}`, 'Mestre')
  const ana = await open(browser, `/t/${tableId}?debug=1#j=${playerKey}`, 'Ana')

  // primeira abertura: colada à direita do botão, 12 px de espaço, topo alinhado
  const button = gm.getByRole('button', { name: 'Sons' })
  const b = (await button.boundingBox())!
  await button.click()
  const w = (await panel(gm).boundingBox())!
  expect(Math.abs(w.x - (b.x + b.width + 12))).toBeLessThanOrEqual(1)
  expect(Math.abs(w.y - b.y)).toBeLessThanOrEqual(1)
  await expect(panel(gm).getByRole('button', { name: 'Minimizar' })).toHaveCount(0)

  // pasta com 12 caracteres: a aba tem a mesma largura da Todos
  await gm.getByRole('button', { name: '+ pasta' }).click()
  await expect(gm.getByLabel('Nome da pasta')).toHaveAttribute('maxlength', '12')
  await gm.getByLabel('Nome da pasta').fill('MMMMMMMMMMMM')
  await gm.keyboard.press('Enter')
  const folder = gm.getByRole('tab', { name: 'MMMMMMMMMMMM' })
  await expect(folder).toBeVisible()
  const todos = (await gm.getByRole('tab', { name: 'Todos' }).boundingBox())!
  const wide = (await folder.boundingBox())!
  expect(wide.width).toBe(todos.width)

  // mensagens não lidas não mudam a largura das abas da conversa
  await ana.getByRole('tab', { name: /^Privado/ }).click()
  const widths = () => ana.getByRole('tab').evaluateAll((els) => els.filter((e) => /^(Mesa|Privado|Rascunho)/.test(e.textContent ?? '')).map((e) => e.getBoundingClientRect().width))
  const before = await widths()
  await gm.getByLabel('Mensagem', { exact: true }).fill('oi')
  await gm.getByLabel('Mensagem', { exact: true }).press('Enter')
  await expect(ana.getByLabel(/não lidas/)).toBeVisible()
  expect(await widths()).toEqual(before)
})
