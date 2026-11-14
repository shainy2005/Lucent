import assert from 'node:assert/strict'
import test from 'node:test'

import { isValidQuizSelection, scoreQuiz } from '../src/lib/study.ts'

const quiz = [
  {
    question: 'What follows the catch block?',
    options: [
      { id: 'a', text: 'finally' },
      { id: 'b', text: 'constructor' },
      { id: 'c', text: 'package' },
      { id: 'd', text: 'import' },
    ],
    correct_option_id: 'a',
    page_number: 7,
  },
  {
    question: 'Which block handles the exception?',
    options: [
      { id: 'a', text: 'try' },
      { id: 'b', text: 'catch' },
      { id: 'c', text: 'finally' },
      { id: 'd', text: 'class' },
    ],
    correct_option_id: 'b',
    page_number: 7,
  },
]

test('quiz answer selection accepts only options belonging to that question', () => {
  assert.equal(isValidQuizSelection(quiz[0], 'a'), true)
  assert.equal(isValidQuizSelection(quiz[0], 'unknown'), false)
  assert.equal(isValidQuizSelection(quiz[0], ''), false)
})

test('quiz scoring counts correct, wrong, and unanswered selections safely', () => {
  assert.deepEqual(scoreQuiz(quiz, { 0: 'a', 1: 'c' }), {
    correct: 1,
    total: 2,
    answered: 2,
  })
  assert.deepEqual(scoreQuiz(quiz, { 0: 'missing' }), {
    correct: 0,
    total: 2,
    answered: 0,
  })
})

test('empty quizzes produce a zero score without inventing answered items', () => {
  assert.deepEqual(scoreQuiz([], {}), { correct: 0, total: 0, answered: 0 })
})
