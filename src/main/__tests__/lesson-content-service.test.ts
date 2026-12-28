import { describe, it, expect, vi, beforeEach } from 'vitest'

// Mock providerRegistry — same pattern as pipeline-generator.test.ts, since
// `gradeOpenEndedQuizResponse` goes through `grading-engine.ts`'s `gradeRun`,
// which calls this same registry.
vi.mock('../providers/registry', () => ({
  providerRegistry: {
    getStatuses: vi.fn(),
    get: vi.fn()
  }
}))

import { providerRegistry } from '../providers/registry'
import { getDatabase } from '../db/database'
import {
  listLessonBlocks,
  saveLessonBlocks,
  gradeMultipleChoiceAnswer,
  gradeOpenEndedQuizResponse
} from '../courses/lesson-content-service'

const mockGetProvider = vi.mocked(providerRegistry.get)

function makeProvider(response: string) {
  return {
    name: 'mock',
    execute: vi.fn(async function* () {
      yield { type: 'token' as const, content: response, timestamp: Date.now() }
    })
  } as unknown as ReturnType<typeof providerRegistry.get>
}

function makeDb() {
  return getDatabase(':memory:', 'global')
}

function makeLesson(db: ReturnType<typeof makeDb>): string {
  const courseId = crypto.randomUUID()
  const lessonId = crypto.randomUUID()
  const now = Date.now()
  db.prepare(
    `INSERT INTO courses (id, title, description, version_stamp, sandbox_mode, created_at, updated_at)
     VALUES (?, 'Course', NULL, 'v1', 'sandbox', ?, ?)`
  ).run(courseId, now, now)
  db.prepare(
    `INSERT INTO lessons (id, course_id, title, created_at, updated_at) VALUES (?, ?, 'Lesson', ?, ?)`
  ).run(lessonId, courseId, now, now)
  return lessonId
}

describe('saveLessonBlocks / listLessonBlocks', () => {
  it('saves text, code-task, and quiz blocks in order and reads them back', () => {
    const db = makeDb()
    const lessonId = makeLesson(db)

    saveLessonBlocks(db, lessonId, [
      { kind: 'text', textBody: 'What is a variable?' },
      { kind: 'code-task' },
      {
        kind: 'quiz',
        questions: [
          {
            questionType: 'multiple-choice',
            prompt: 'Pick the right one',
            options: [
              { id: 'a', text: 'Wrong' },
              { id: 'b', text: 'Right' }
            ],
            correctOptionId: 'b'
          },
          {
            questionType: 'open-ended',
            prompt: 'Explain loops',
            expectedAnswer: 'Repeats a block of code'
          }
        ]
      }
    ])

    const blocks = listLessonBlocks(db, lessonId)
    expect(blocks.map((b) => b.kind)).toEqual(['text', 'code-task', 'quiz'])
    expect(blocks[0].textBody).toBe('What is a variable?')
    expect(blocks[1].codeTaskLessonId).toBe(lessonId)
    expect(blocks[2].questions).toHaveLength(2)
    expect(blocks[2].questions?.[0].questionType).toBe('multiple-choice')
    expect(blocks[2].questions?.[0].correctOptionId).toBe('b')
    expect(blocks[2].questions?.[1].questionType).toBe('open-ended')
    expect(blocks[2].questions?.[1].expectedAnswer).toBe('Repeats a block of code')

    db.close()
  })

  it('is a full replace — a second save drops anything not in the new list', () => {
    const db = makeDb()
    const lessonId = makeLesson(db)
    saveLessonBlocks(db, lessonId, [{ kind: 'text', textBody: 'First' }])
    saveLessonBlocks(db, lessonId, [{ kind: 'text', textBody: 'Second' }])

    const blocks = listLessonBlocks(db, lessonId)
    expect(blocks).toHaveLength(1)
    expect(blocks[0].textBody).toBe('Second')
    db.close()
  })
})

function firstQuestion(db: Parameters<typeof listLessonBlocks>[0], lessonId: string): NonNullable<ReturnType<typeof listLessonBlocks>[number]['questions']>[number] {
  const question = listLessonBlocks(db, lessonId)[0].questions?.[0]
  if (question == null) throw new Error('the lesson has no question')
  return question
}

describe('gradeMultipleChoiceAnswer — local correctness check, no AI', () => {
  it('grades correct and incorrect answers by plain comparison', () => {
    const db = makeDb()
    const lessonId = makeLesson(db)
    saveLessonBlocks(db, lessonId, [
      {
        kind: 'quiz',
        questions: [
          {
            questionType: 'multiple-choice',
            prompt: 'Q',
            options: [
              { id: 'a', text: 'A' },
              { id: 'b', text: 'B' }
            ],
            correctOptionId: 'b'
          }
        ]
      }
    ])
    const question = firstQuestion(db, lessonId)

    expect(gradeMultipleChoiceAnswer(question, 'b')).toBe(true)
    expect(gradeMultipleChoiceAnswer(question, 'a')).toBe(false)
    db.close()
  })
})

describe('gradeOpenEndedQuizResponse — M6-13 (DimensionGrade via gradeRun)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('calls gradeRun (traced via the provider registry) and returns its DimensionGrade', async () => {
    const db = makeDb()
    const lessonId = makeLesson(db)
    saveLessonBlocks(db, lessonId, [
      {
        kind: 'quiz',
        questions: [{ questionType: 'open-ended', prompt: 'Explain loops', expectedAnswer: 'Repeats a block of code' }]
      }
    ])
    const question = firstQuestion(db, lessonId)

    const provider = makeProvider(
      JSON.stringify([{ dimension: 'correctness', grade: 'B', rationale: 'Mostly right' }])
    )
    mockGetProvider.mockReturnValue(provider)

    const grade = await gradeOpenEndedQuizResponse(db, question.id, 'A loop runs code repeatedly', 'anthropic/claude-sonnet-5-5')

    expect(grade).toEqual({ dimension: 'correctness', grade: 'B', rationale: 'Mostly right' })
    // Proves the actual call path: `gradeRun`'s own invoke-model call
    // (name: 'grading') went through the provider, not a parallel/
    // reimplemented grading path.
    expect(provider?.execute).toHaveBeenCalledTimes(1)
    const [step, context] = (provider?.execute as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(step).toMatchObject({ type: 'invoke-model', name: 'grading' })
    expect(context.taskDescription).toContain('Explain loops')
    expect(context.taskDescription).toContain('Repeats a block of code')
    expect(context.taskDescription).toContain('A loop runs code repeatedly')

    db.close()
  })

  it('throws for a question that is not open-ended rather than fabricating a grade', async () => {
    const db = makeDb()
    const lessonId = makeLesson(db)
    saveLessonBlocks(db, lessonId, [
      {
        kind: 'quiz',
        questions: [
          {
            questionType: 'multiple-choice',
            prompt: 'Pick one',
            options: [{ id: 'a', text: 'A' }],
            correctOptionId: 'a'
          }
        ]
      }
    ])
    const question = firstQuestion(db, lessonId)

    await expect(gradeOpenEndedQuizResponse(db, question.id, 'anything', 'anthropic/claude-sonnet-5-5')).rejects.toThrow(
      /not an open-ended question/
    )
    db.close()
  })

  it('throws for an unknown questionId', async () => {
    const db = makeDb()
    await expect(
      gradeOpenEndedQuizResponse(db, 'does-not-exist', 'anything', 'anthropic/claude-sonnet-5-5')
    ).rejects.toThrow(/not found/)
    db.close()
  })
})
