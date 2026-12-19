import { expect, test } from 'claude-code/testing'

const BAND = {
  plugin: 'prompt-master',
  component: 'AbovePrompt',
  surface: 'desktop',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 30,
    bodyColumns: 80,
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

const USAGE = { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }

test('button rewrites the draft, Use this fills the box, nothing is sent', async ($, on) => {
  const filled: string[] = []
  let submitted = 0
  on('prompt.read', () => ({ value: { text: 'write a newsletter for my bakery customers, short, friendly', cursor: 0 } }))
  on('prompt.fill', (_, e) => {
    filled.push(e.text)
    return { isFilled: true, text: e.text, cursor: e.text.length }
  })
  on('prompt.submit', () => { submitted += 1; return {} as never })
  let calls = 0
  on('model.complete', () => {
    calls += 1
    const text = calls === 1
      ? '{"goal":"bakery newsletter","questions":[]}'
      : '{"prompt":"Role: a copywriter\\nTask: Write a short newsletter.\\nContext: [fill this in: this month\'s news]\\nFormat: 150 words, friendly\\nQuality check: no invented prices","note":"Added structure and a gap for your news."}'
    return { value: { isAnswered: true, text, usage: USAGE, model: 'x' } } as never
  })

  const ui = await $.ui.mount(BAND)
  await ui.press({ key: 'pm-go' })
  for (let i = 0; i < 50 && !(await ui.find({ type: 'Button', key: 'pm-use' })); i++) {
    await Promise.resolve()
  }
  expect((await ui.find({ type: 'Text', text: /Added structure/ }))?.text).toBe('Added structure and a gap for your news.')
  expect(await ui.find({ type: 'Text', text: /Your original/ })).toBeDefined()
  await ui.press({ key: 'pm-use' })
  expect(filled[0]).toMatch(/^Role: a copywriter/)
  expect(submitted).toBe(0)
  expect(await ui.find({ type: 'Button', key: 'pm-go' })).toBeDefined()
  await ui.unmount()
})
