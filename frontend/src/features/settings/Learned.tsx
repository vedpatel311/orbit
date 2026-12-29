import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { Button, Dialog } from '@/components/ui'
import { api } from '@/services/api'
import { useUi } from '@/stores/ui'
import type { Learning } from '@/types'

import { learnedHint } from './learnedHint'
import { Row } from './parts'

/** What the answers to suggested connections taught, in measured numbers, and a way to forget it. */
export function Learned() {
  const client = useQueryClient()
  const toast = useUi((s) => s.toast)
  const [asking, setAsking] = useState(false)
  const { data } = useQuery({ queryKey: ['learning'], queryFn: api.learning, staleTime: 0 })
  const forget = useMutation({
    mutationFn: api.forgetLearning,
    onSuccess: () => {
      setAsking(false)
      client.setQueryData<Learning>(['learning'], undefined)
      void client.invalidateQueries({ queryKey: ['learning'] })
      void client.invalidateQueries({ queryKey: ['connections'] })
    },
    onError: (e) => toast(e.message, { tone: 'error' }),
  })
  if (!data) return null
  return (
    <Row label="Learn from my answers" hint={learnedHint(data)}>
      {data.accepted + data.dismissed > 0 && (
        <Button onClick={() => setAsking(true)}>Forget</Button>
      )}
      <Dialog open={asking} title="Forget your answers?" onClose={() => setAsking(false)}>
        <p className="text-[13px] text-soft">
          Orbit goes back to ranking suggestions by likeness and starts learning again. Your
          connections stay, and what you dismissed stays dismissed. This can’t be undone.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button onClick={() => setAsking(false)}>Cancel</Button>
          <Button variant="danger" disabled={forget.isPending} onClick={() => forget.mutate()}>
            Forget
          </Button>
        </div>
      </Dialog>
    </Row>
  )
}
