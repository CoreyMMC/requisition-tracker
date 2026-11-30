
'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import OrderItemsTable from '@/components/OrderItemsTable'
import OrderSummaryCard from '@/components/OrderSummaryCard'

type Order = {
  id: string
  requisition_number: string
  po_number: string | null
  order_date: string | null
  entered_by: string | null
  requisition_amount_aud: number | null
  title: string | null
  order_complete: boolean
  level?: number | null
}

type OrderItem = {
  id: string
  order_id: string
  line_no: number
  item_no: string
  item_name: string
  qty_ordered: number
  amount_aud: number | null
  qty_received: number
  complete: boolean
  follow_up: boolean
  back_order?: boolean | null
  comments: string | null
}

type Props = {
  order: Order
  initialItems: OrderItem[]
}

export default function OrderDetailContent({
  order,
  initialItems,
}: Props) {
  const router = useRouter()
  const [editMode, setEditMode] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const [level, setLevel] = useState<3 | 5>(
    order.level === 5 ? 5 : 3
  )
  const [savingLevel, setSavingLevel] = useState(false)
  const [levelMessage, setLevelMessage] = useState('')

  useEffect(() => {
    setLevel(order.level === 5 ? 5 : 3)
  }, [order.level])

  async function handleLevelChange(next: 3 | 5) {
    if (savingLevel || next === level) return

    setSavingLevel(true)
    setLevelMessage('Saving level...')

    try {
      const supabase = createClient()

      const { data, error } = await supabase
        .from('orders')
        .update({ level: next })
        .eq('id', order.id)
        .select('level')
        .single()

      if (error) throw error

      if (data?.level !== next) {
        throw new Error('The saved level could not be verified.')
      }

      setLevel(next)
      setLevelMessage(`Saved as L${next}`)
      router.refresh()
    } catch (error) {
      setLevelMessage(
        `Unable to change level: ${
          error instanceof Error
            ? error.message
            : 'Unknown error'
        }`
      )
    } finally {
      setSavingLevel(false)
    }
  }

  async function handleDelete() {
    const confirmed = window.confirm(
      'Are you sure you want to delete whole order?'
    )

    if (!confirmed) return

    setDeleting(true)

    try {
      const res = await fetch(`/api/orders/${order.id}`, {
        method: 'DELETE',
      })

      const text = await res.text()
      const data = text ? JSON.parse(text) : null

      if (!res.ok) {
        throw new Error(
          data?.error || 'Failed to delete order.'
        )
      }

      router.push('/orders')
      router.refresh()
    } catch (error) {
      alert(
        error instanceof Error
          ? error.message
          : 'Delete failed.'
      )
      setDeleting(false)
    }
  }

  return (
    <main className="min-h-screen bg-white p-8 text-black">
      <div
        style={{
          border: '4px solid blue',
          padding: '12px',
          marginBottom: '16px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '12px',
          backgroundColor: '#f3f4f6',
        }}
      >
        <Link
          href="/orders"
          style={{
            backgroundColor: 'black',
            color: 'white',
            border: '2px solid black',
            borderRadius: '8px',
            padding: '10px 16px',
            fontWeight: 700,
            textDecoration: 'none',
            display: 'inline-block',
          }}
        >
          Back to Orders
        </Link>

        <button
          type="button"
          onClick={() => void handleDelete()}
          disabled={deleting}
          style={{
            backgroundColor: 'red',
            color: 'white',
            border: '4px solid black',
            borderRadius: '8px',
            padding: '14px 20px',
            fontWeight: 900,
            fontSize: '16px',
            display: 'inline-block',
            minWidth: '220px',
            cursor: deleting ? 'not-allowed' : 'pointer',
          }}
        >
          {deleting
            ? 'Deleting...'
            : 'DELETE WHOLE ORDER'}
        </button>
      </div>

      <h1 className="mb-6 text-2xl font-bold">
        Requisition {order.requisition_number}
        {order.title ? ` — ${order.title}` : ''}
      </h1>

      <OrderSummaryCard
        order={order}
        editMode={editMode}
        setEditMode={setEditMode}
      />

      <section
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 14,
          padding: '14px 18px',
          marginBottom: 18,
          backgroundColor: '#f8fafc',
          border: '2px solid #cbd5e1',
          borderRadius: 10,
        }}
      >
        <label
          htmlFor="order-level"
          style={{
            fontWeight: 800,
            fontSize: 16,
          }}
        >
          Level:
        </label>

        <select
          id="order-level"
          value={level}
          disabled={savingLevel || deleting}
          onChange={(event) => {
            const next =
              Number(event.target.value) === 5 ? 5 : 3

            void handleLevelChange(next)
          }}
          style={{
            backgroundColor:
              level === 5 ? '#facc15' : '#2563eb',
            color: level === 5 ? '#111111' : '#ffffff',
            border:
              level === 5
                ? '2px solid #a16207'
                : '2px solid #1d4ed8',
            borderRadius: 8,
            padding: '10px 16px',
            fontWeight: 800,
            fontSize: 16,
            cursor: savingLevel
              ? 'not-allowed'
              : 'pointer',
          }}
        >
          <option value={3}>L3</option>
          <option value={5}>L5</option>
        </select>

        <span
          role="status"
          style={{
            fontSize: 13,
            color: levelMessage.startsWith('Unable')
              ? '#b91c1c'
              : '#166534',
            fontWeight: 600,
          }}
        >
          {levelMessage ||
            'Select L3 or L5 to update this requisition.'}
        </span>
      </section>

      <OrderItemsTable
        orderId={order.id}
        initialItems={initialItems}
        editMode={editMode}
      />
    </main>
  )
}
