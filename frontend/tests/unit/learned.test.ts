import { expect, test } from 'vitest'

import { learnedHint } from '@/features/settings/learnedHint'

const few = {
  accepted: 3,
  dismissed: 2,
  needed: 30,
  needed_of_each: 8,
  active: false,
  score: null,
  baseline: null,
}

test('claims learning only when it is used, with the measured numbers', () => {
  expect(learnedHint(few)).toContain('Ranking by likeness until there are 30')
  const many = { ...few, accepted: 20, dismissed: 20, score: 0.81, baseline: 0.64 }
  expect(learnedHint(many)).toContain('Still ranking by likeness')
  const used = learnedHint({ ...many, active: true })
  expect(used).toContain('They now decide the order')
  expect(used).toContain('81% in the right order, and likeness 64%')
})
