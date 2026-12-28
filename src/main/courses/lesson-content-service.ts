import type Database from 'better-sqlite3'
import { gradeRun } from '../game/grading-engine'
import type { DimensionGrade } from '../../shared/ipc-types'

// ---------------------------------------------------------------------------
// Lesson-content-block editor (M6-06, developer-confirmed scope addition —
// see .context/current/handoffs/backend-engineer-m6-phase2.md). Storage for
// the three block types a single lesson's content is built from (text /
// code-task / quiz), per CourseBuilder.stories.tsx's block-list UI.
// Backed by GLOBAL_MIGRATIONS v8 (`lesson_content_blocks` + `quiz_questions`,
// src/main/db/database.ts).
//
// `saveLessonBlocks` is a full replace of a lesson's block list (delete all,
// reinsert) — unlike the lesson-unlock graph (`lesson-graph-service.ts`),
// nothing elsewhere references a block or question by id (no progress table
// keyed on block_id exists at this phase), so there's no preserved state a
// full replace could clobber. This matches the block-list UI's own
// interaction model (add/reorder/delete blocks, then save the whole list).
// ---------------------------------------------------------------------------

export type BlockKind = 'text' | 'code-task' | 'quiz'
export type QuestionType = 'multiple-choice' | 'open-ended'

export interface QuizOption {
  id: string
  text: string
}

export interface QuizQuestionInput {
  questionType: QuestionType
  prompt: string
  /** multiple-choice only. */
  options?: QuizOption[]
  /** multiple-choice only — must match one of `options[].id`. */
  correctOptionId?: string
  /** open-ended only — the rubric/expected-answer field authors fill in;
   *  grading itself is M6-13's integration seam, see `gradeOpenEndedAnswer`. */
  expectedAnswer?: string
}

export interface QuizQuestion extends QuizQuestionInput {
  id: string
}

export interface LessonBlockInput {
  kind: BlockKind
  /** 'text' only. */
  textBody?: string
  /** 'code-task' only — the integration seam M6-09 wires a real editor
   *  into. Defaults to the owning lesson's own id (see database.ts v8's
   *  comment on why that's the only meaningful value today). */
  codeTaskLessonId?: string
  /** 'quiz' only. */
  questions?: QuizQuestionInput[]
}

export interface LessonBlock extends LessonBlockInput {
  id: string
  questions?: QuizQuestion[]
}

interface BlockRow {
  id: string
  lesson_id: string
  block_order: number
  kind: BlockKind
  text_body: string | null
  code_task_lesson_id: string | null
  created_at: number
  updated_at: number
}

interface QuestionRow {
  id: string
  block_id: string
  question_order: number
  question_type: QuestionType
  prompt: string
  options_json: string | null
  correct_option_id: string | null
  expected_answer: string | null
  created_at: number
  updated_at: number
}

function rowToQuestion(row: QuestionRow): QuizQuestion {
  return {
    id: row.id,
    questionType: row.question_type,
    prompt: row.prompt,
    options: row.options_json != null ? (JSON.parse(row.options_json) as QuizOption[]) : undefined,
    correctOptionId: row.correct_option_id ?? undefined,
    expectedAnswer: row.expected_answer ?? undefined
  }
}

/** A lesson's content blocks, in order, with quiz blocks' questions nested. */
export function listLessonBlocks(db: Database.Database, lessonId: string): LessonBlock[] {
  const blockRows = db
    .prepare(`SELECT * FROM lesson_content_blocks WHERE lesson_id = ? ORDER BY block_order ASC`)
    .all(lessonId) as BlockRow[]

  return blockRows.map((row) => {
    const block: LessonBlock = {
      id: row.id,
      kind: row.kind,
      textBody: row.text_body ?? undefined,
      codeTaskLessonId: row.code_task_lesson_id ?? undefined
    }
    if (row.kind === 'quiz') {
      const questionRows = db
        .prepare(`SELECT * FROM quiz_questions WHERE block_id = ? ORDER BY question_order ASC`)
        .all(row.id) as QuestionRow[]
      block.questions = questionRows.map(rowToQuestion)
    }
    return block
  })
}

/** Full-replace write of a lesson's block list — see this module's header comment. */
export function saveLessonBlocks(db: Database.Database, lessonId: string, blocks: LessonBlockInput[]): void {
  const save = db.transaction(() => {
    const now = Date.now()

    // Cascades to quiz_questions via ON DELETE CASCADE.
    db.prepare(
      `DELETE FROM lesson_content_blocks WHERE lesson_id = ?`
    ).run(lessonId)

    const insertBlock = db.prepare(
      `INSERT INTO lesson_content_blocks
         (id, lesson_id, block_order, kind, text_body, code_task_lesson_id, created_at, updated_at)
       VALUES (@id, @lesson_id, @block_order, @kind, @text_body, @code_task_lesson_id, @created_at, @updated_at)`
    )
    const insertQuestion = db.prepare(
      `INSERT INTO quiz_questions
         (id, block_id, question_order, question_type, prompt, options_json, correct_option_id, expected_answer, created_at, updated_at)
       VALUES (@id, @block_id, @question_order, @question_type, @prompt, @options_json, @correct_option_id, @expected_answer, @created_at, @updated_at)`
    )

    blocks.forEach((block, index) => {
      const blockId = crypto.randomUUID()
      insertBlock.run({
        id: blockId,
        lesson_id: lessonId,
        block_order: index,
        kind: block.kind,
        text_body: block.kind === 'text' ? (block.textBody ?? '') : null,
        code_task_lesson_id: block.kind === 'code-task' ? (block.codeTaskLessonId ?? lessonId) : null,
        created_at: now,
        updated_at: now
      })

      if (block.kind === 'quiz') {
        ;(block.questions ?? []).forEach((question, qIndex) => {
          insertQuestion.run({
            id: crypto.randomUUID(),
            block_id: blockId,
            question_order: qIndex,
            question_type: question.questionType,
            prompt: question.prompt,
            options_json: question.options != null ? JSON.stringify(question.options) : null,
            correct_option_id: question.correctOptionId ?? null,
            expected_answer: question.expectedAnswer ?? null,
            created_at: now,
            updated_at: now
          })
        })
      }
    })
  })
  save()
}

/**
 * Local correctness check for a multiple-choice/exact-answer question — no
 * AI, no worktree execution, just a direct comparison against the stored
 * correct option, per the M6-06 handoff.
 */
export function gradeMultipleChoiceAnswer(question: QuizQuestion, selectedOptionId: string): boolean {
  if (question.questionType !== 'multiple-choice') {
    throw new Error(`Question ${question.id} is not a multiple-choice question`)
  }
  return question.correctOptionId === selectedOptionId
}

/**
 * M6-13: grades a learner's open-ended quiz response by calling
 * `grading-engine.ts`'s `gradeRun` directly — not a reimplementation of its
 * invoke-model/JSON-parsing logic, and not a parallel grading path.
 * `gradeRun` is written in terms of a pipeline-run transcript and a
 * dimension list; a quiz question has no run transcript, so one is composed
 * here: a short synthetic transcript containing the question prompt, the
 * question's `expectedAnswer` (grading context/rubric — never shown to the
 * learner), and the learner's actual response. A single `'correctness'`
 * dimension is passed, and the first/only `DimensionGrade` `gradeRun`
 * returns is the question's grade.
 *
 * Persistence is deliberately NOT built here: a quiz response has no
 * pipeline run, so `saveGradeResults`/`getGradesForRun` (keyed by `run_id`)
 * don't apply, and no schema exists yet for storing a learner's quiz
 * response/grade. This is left as an explicit integration seam for M6-14
 * (the player, where a learner actually submits a quiz response) to wire up
 * if/when it needs to store results.
 */
export async function gradeOpenEndedQuizResponse(
  db: Database.Database,
  questionId: string,
  learnerResponse: string,
  model: string
): Promise<DimensionGrade> {
  const row = db.prepare(`SELECT * FROM quiz_questions WHERE id = ?`).get(questionId) as QuestionRow | undefined
  if (!row) {
    throw new Error(`Quiz question not found: ${questionId}`)
  }
  if (row.question_type !== 'open-ended') {
    throw new Error(`Question ${questionId} is not an open-ended question`)
  }

  const transcript = [
    `Question: ${row.prompt}`,
    `Expected answer / rubric (grading context only, not shown to the learner): ${row.expected_answer ?? ''}`,
    `Learner's response: ${learnerResponse}`
  ].join('\n\n')

  const grades = await gradeRun(transcript, ['correctness'], model)
  const grade = grades.at(0)
  if (grade == null) {
    throw new Error('Grading returned no result for this question')
  }
  return grade
}
