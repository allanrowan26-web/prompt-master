import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { PmView } from '../types'

// Prompt Master never sends anything. It only reads the prompt box and, when
// you press "Use this" (or finish editing), puts text back into it.

const IDLE: PmView = {
  phase: 'idle',
  status: '',
  original: '',
  improved: '',
  note: '',
  draft: '',
  error: '',
}

const view = atom({ plugin: 'prompt-master', key: 'view' } as const, IDLE, {
  shape: 'view-1',
})

type Question = { question: string; header: string; options: string[] }
type Analysis = { goal: string; questions: Question[] }
type Rewrite = { prompt: string; note: string }

const ANALYZE = `You help a person improve a rough prompt they are about to send to Claude.
Read their rough prompt and work out what they are actually trying to get done.
Then decide which of these three things are MISSING and genuinely matter for a great answer:
  1. audience: who it is for, or where they will use it
  2. success: what a great result looks like (an example, a tone, a goal)
  3. format: what format and length they want
If the prompt already answers one, or it clearly does not matter for this task, do not ask about it.
Ask at most 3 questions, in the order above, each short (under 15 words) and in plain words.
For each, give 2 or 3 likely answers as short option labels (under 6 words each), tailored to this prompt.
Give each a header of at most 12 characters (e.g. "Audience", "Goal", "Format").
Reply with ONLY JSON, no prose, in this shape:
{"goal":"one sentence","questions":[{"question":"...?","header":"...","options":["...","..."]}]}`

const OPTIMIZE = `You rewrite a person's rough prompt into a better prompt for Claude. You do NOT answer it.
Use exactly these five labelled sections, in this order:
Role: who Claude should act as for this task
Task: exactly what to do, in one or two clear sentences
Context: who it is for, the details that matter, and the person's answers below
Format: length, structure (list, table, steps, paragraphs) and tone
Quality check: what Claude should double-check before answering
Rules:
- Keep the person's meaning, and keep their own words wherever they already work.
- Never invent facts about the person, their business, their numbers, names or dates.
- Anything important that is still unknown, write as [fill this in: ...] so they can see it.
- Write the prompt in the person's voice, addressed to Claude ("You are...", "I need...").
- Keep it tight: no filler, no headings beyond the five labels.
Then write one short line (under 25 words) saying what you changed and why.
Reply with ONLY JSON, no prose, in this shape:
{"prompt":"Role: ...\\nTask: ...\\nContext: ...\\nFormat: ...\\nQuality check: ...","note":"..."}`

function parseJson<T>(text: string): T | undefined {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return undefined
  try {
    return JSON.parse(text.slice(start, end + 1)) as T
  } catch {
    return undefined
  }
}

let running = false

// One model call. Uses a fresh completion; if this session refuses those,
// falls back to a quick side question over the session.
async function askModel(
  $: EngineInterface,
  model: string,
  prompt: string,
): Promise<string> {
  try {
    const r = await $.model.complete({ model, prompt, maxTokens: 2048 })
    if (r.isAnswered) return r.text
  } catch {
    // fall through to the fork
  }
  const f = await $.model.fork({
    prompt: `${prompt}\n\n(You have no tools. Answer straight away.)`,
    effort: 'low',
  })
  if (f.isAnswered) return f.text
  throw new Error('Claude did not answer')
}

async function run(
  $: EngineInterface,
  given?: string,
): Promise<string> {
  if (running) return 'Prompt Master is already working.'
  const rough = (given ?? (await $.prompt.read()).text).trim()
  if (!rough) {
    $.ui.toast('Type a rough prompt first, then press ✦ Prompt Master.')
    return 'Type a rough prompt first.'
  }

  running = true
  const set = (patch: Partial<PmView>) => update($, view, v => ({ ...v, ...patch }))
  try {
    await set({ ...IDLE, phase: 'working', status: 'Reading your prompt…', original: rough })

    // 1. READ
    const analysisText = await askModel($, 'haiku', `${ANALYZE}\n\nRough prompt:\n"""\n${rough}\n"""`)
    const analysis = parseJson<Analysis>(analysisText) ?? { goal: '', questions: [] }
    const questions = (analysis.questions ?? [])
      .filter(q => q && typeof q.question === 'string')
      .slice(0, 3)

    // 2. ASK, one at a time
    const answers: string[] = []
    for (const [i, q] of questions.entries()) {
      await set({ status: `Question ${i + 1} of ${questions.length}…` })
      const options = [...(q.options ?? []).filter(o => typeof o === 'string' && o.trim()).slice(0, 3), 'Skip']
      let answer: string
      try {
        answer = await $.ui.ask(q.question.endsWith('?') ? q.question : `${q.question}?`, {
          options,
          header: (q.header || 'Prompt').slice(0, 12),
        })
      } catch {
        break // dismissed: stop asking, optimize with what we have
      }
      if (answer.trim() && answer !== 'Skip') answers.push(`Q: ${q.question}\nA: ${answer.trim()}`)
    }

    // 3. OPTIMIZE
    await set({ status: 'Writing your better prompt…' })
    const rewriteText = await askModel(
      $,
      'sonnet',
      `${OPTIMIZE}\n\nWhat they are trying to do: ${analysis.goal || '(work it out from the prompt)'}\n\n` +
        `Rough prompt:\n"""\n${rough}\n"""\n\n` +
        `Their answers to clarifying questions:\n${answers.length ? answers.join('\n\n') : '(none given)'}`,
    )
    const rewrite = parseJson<Rewrite>(rewriteText)
    if (!rewrite?.prompt) throw new Error('Could not read the rewritten prompt')

    // 4. SHOW
    await set({
      phase: 'result',
      status: '',
      improved: rewrite.prompt.trim(),
      note: (rewrite.note ?? '').trim(),
      draft: rewrite.prompt.trim(),
    })
    return 'Your better prompt is ready, just above the prompt box.'
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Something went wrong'
    await set({ phase: 'error', status: '', error: message })
    return `Prompt Master could not finish: ${message}`
  } finally {
    running = false
  }
}

async function putInBox($: EngineInterface, text: string) {
  await $.prompt.fill({ text, mode: 'replace' })
  await update($, view, () => IDLE)
  $.ui.toast('In your prompt box. Press send when ready.')
}


export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'prompt-master',
      description: 'Improve a prompt before you send it: /prompt-master <your rough prompt>',
    })
    return next(e)
  })

  // /prompt-master <rough prompt>  (or with nothing after it: uses the prompt box)
  on('command.run', { command: 'prompt-master' }, async ($, e) => {
    const text = await run($, e.args.trim() || undefined)
    return { text }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const { Box, Text, Button, Input } = $.ui.resolve(e)
    const v = await read($, view)

    if (v.phase === 'idle') {
      return (
        <Box gap="sm">
          <Button key="pm-go" label="✦ Prompt Master" onPress={() => void run($)} />
        </Box>
      )
    }

    if (v.phase === 'working') {
      return (
        <Box gap="sm">
          <Text bold>✦ Prompt Master</Text>
          <Text dimColor>{v.status}</Text>
        </Box>
      )
    }

    if (v.phase === 'error') {
      return (
        <Box gap="sm">
          <Text bold>✦ Prompt Master</Text>
          <Text color="error">{v.error}</Text>
          <Button key="pm-retry" label="Try again" onPress={() => void run($, v.original)} />
          <Button key="pm-close" label="Close" onPress={() => void update($, view, () => IDLE)} />
        </Box>
      )
    }

    if (v.phase === 'editing') {
      return (
        <Box flexDirection="column" gap="sm">
          <Text bold>✦ Prompt Master · edit, then put it in your prompt box</Text>
          <Input
            key="pm-edit"
            rows={Math.min(14, Math.max(6, v.draft.split('\n').length + 1))}
            value={v.draft}
            autoFocus
            submitLabel="use this"
            onInput={value => void update($, view, x => ({ ...x, draft: value }))}
            onSubmit={value => void putInBox($, value)}
          />
          <Box gap="sm">
            <Button key="pm-use-edit" label="Use this" onPress={async () => putInBox($, (await read($, view)).draft)} />
            <Button key="pm-keep-edit" label="Keep mine" onPress={() => void update($, view, () => IDLE)} />
          </Box>
        </Box>
      )
    }

    // result
    return (
      <Box flexDirection="column" gap="sm">
        <Box gap="sm">
          <Text bold>✦ Better prompt</Text>
          {v.note ? <Text dimColor>{v.note}</Text> : null}
        </Box>
        <Text wrap="wrap">{v.improved}</Text>
        <Text dimColor wrap="truncate-end" maxLines={3}>
          Your original: {v.original}
        </Text>
        <Box gap="sm">
          <Button key="pm-use" label="Use this" onPress={() => void putInBox($, v.improved)} />
          <Button key="pm-edit-btn" label="Edit" onPress={() => void update($, view, (x): PmView => ({ ...x, phase: 'editing', draft: x.improved }))} />
          <Button key="pm-keep" label="Keep mine" onPress={() => void update($, view, () => IDLE)} />
        </Box>
      </Box>
    )
  })
}
