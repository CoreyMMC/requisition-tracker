
'use client'

import {
  useEffect,
  useMemo,
  useState,
} from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import EditablePoInput from '@/components/EditablePoInput'
import EditableOrderField from '@/components/EditableOrderField'
import EditableOrderTitleSelect from '@/components/EditableOrderTitleSelect'

type OrderItemSummary = {
  id: string
  complete: boolean | null
  follow_up: boolean | null
}

type Order = {
  id: string
  requisition_number: string | null
  po_number: string | null
  order_date: string | null
  order_date_sort?: string | null
  entered_by: string | null
  requisition_amount_aud: number | null
  title: string | null
  order_complete: boolean | null
  level?: number | null
  order_items?: OrderItemSummary[] | null
}

type Props = {
  initialOrders: Order[]
}

const STATUS_TILE_WIDTH = 118
const STATUS_TILE_HEIGHT = 34
const SPLIT_TILE_GAP = 4
const SPLIT_OPEN_WIDTH = 42

const SPLIT_FOLLOW_UP_WIDTH =
  STATUS_TILE_WIDTH -
  SPLIT_OPEN_WIDTH -
  SPLIT_TILE_GAP

function formatCurrency(value: number | null) {
  if (value === null || value === undefined) {
    return '—'
  }

  return new Intl.NumberFormat('en-AU', {
    style: 'currency',
    currency: 'AUD',
  }).format(value)
}

function getSortableTimestamp(order: Order) {
  const raw = (
    order.order_date_sort ||
    order.order_date ||
    ''
  ).trim()

  if (!raw) return 0

  const isoMatch = raw.match(
    /^(\d{4})-(\d{2})-(\d{2})/
  )

  if (isoMatch) {
    return new Date(
      Number(isoMatch[1]),
      Number(isoMatch[2]) - 1,
      Number(isoMatch[3])
    ).getTime()
  }

  const auMatch = raw.match(
    /^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})$/
  )

  if (auMatch) {
    let year = Number(auMatch[3])

    if (auMatch[3].length === 2) {
      year += 2000
    }

    return new Date(
      year,
      Number(auMatch[2]) - 1,
      Number(auMatch[1])
    ).getTime()
  }

  const fallback = new Date(raw).getTime()

  return Number.isNaN(fallback)
    ? 0
    : fallback
}

function melbourneTodayUtcDay() {
  const parts = new Intl.DateTimeFormat('en-AU', {
    timeZone: 'Australia/Melbourne',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())

  const read = (name: string) =>
    Number(
      parts.find(
        (part) => part.type === name
      )?.value ?? '0'
    )

  return Date.UTC(
    read('year'),
    read('month') - 1,
    read('day')
  )
}

// Warning begins on day 15, not day 7.
// Uses the requisition date and Melbourne calendar days.
function isOrderMoreThan14DaysOld(order: Order) {
  const timestamp = getSortableTimestamp(order)

  if (!timestamp || !Number.isFinite(timestamp)) {
    return false
  }

  const date = new Date(timestamp)

  const orderDay = Date.UTC(
    date.getFullYear(),
    date.getMonth(),
    date.getDate()
  )

  const days =
    (melbourneTodayUtcDay() - orderDay) /
    (1000 * 60 * 60 * 24)

  return days > 14
}

function compareNullableStringsAsc(
  a: string | null | undefined,
  b: string | null | undefined
) {
  const aValue = (a || '').trim()
  const bValue = (b || '').trim()

  if (!aValue && !bValue) return 0
  if (!aValue) return 1
  if (!bValue) return -1

  return aValue.localeCompare(bValue, undefined, {
    numeric: true,
    sensitivity: 'base',
  })
}

function compareOrders(a: Order, b: Order) {
  const dateDifference =
    getSortableTimestamp(b) -
    getSortableTimestamp(a)

  if (dateDifference !== 0) {
    return dateDifference
  }

  const reqDifference = compareNullableStringsAsc(
    a.requisition_number,
    b.requisition_number
  )

  if (reqDifference !== 0) {
    return reqDifference
  }

  return a.id.localeCompare(b.id)
}

function getOrderStatusSummary(order: Order) {
  const items = Array.isArray(order.order_items)
    ? order.order_items
    : []

  const totalItems = items.length

  const completeCount = items.filter(
    (item) => item.complete === true
  ).length

  const allComplete =
    totalItems > 0 &&
    items.every(
      (item) => item.complete === true
    )

  const allAddressed =
    totalItems > 0 &&
    items.every(
      (item) =>
        item.complete === true ||
        item.follow_up === true
    )

  const showFollowUp =
    !allComplete && allAddressed

  // An old order only shows the warning if at least
  // one unfinished line is not marked Follow Up.
  const showOverdueWarning =
    isOrderMoreThan14DaysOld(order) &&
    items.some(
      (item) =>
        item.complete !== true &&
        item.follow_up !== true
    )

  return {
    totalItems,
    completeCount,
    allComplete,
    showFollowUp,
    showOverdueWarning,
  }
}

function baseStatusTileStyle(
  backgroundColor: string,
  borderColor: string
) {
  return {
    display: 'inline-flex',
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    width: `${STATUS_TILE_WIDTH}px`,
    height: `${STATUS_TILE_HEIGHT}px`,
    textAlign: 'center' as const,
    borderRadius: '8px',
    fontSize: '14px',
    fontWeight: 700,
    color: '#ffffff',
    backgroundColor,
    border: `1px solid ${borderColor}`,
    boxSizing: 'border-box' as const,
    flexShrink: 0,
    whiteSpace: 'nowrap' as const,
    padding: '0 10px',
  }
}

function renderStatusBadge(
  allComplete: boolean,
  showFollowUp: boolean
) {
  if (allComplete) {
    return (
      <span
        style={baseStatusTileStyle(
          '#16a34a',
          '#166534'
        )}
      >
        Complete
      </span>
    )
  }

  if (showFollowUp) {
    return (
      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          width: STATUS_TILE_WIDTH,
          gap: SPLIT_TILE_GAP,
          flexShrink: 0,
        }}
      >
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: SPLIT_OPEN_WIDTH,
            height: STATUS_TILE_HEIGHT,
            borderRadius: 8,
            fontSize: 12,
            fontWeight: 700,
            color: '#fff',
            backgroundColor: '#dc2626',
            border: '1px solid #991b1b',
            boxSizing: 'border-box',
            flexShrink: 0,
          }}
        >
          Open
        </span>

        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: SPLIT_FOLLOW_UP_WIDTH,
            height: STATUS_TILE_HEIGHT,
            borderRadius: 8,
            fontSize: 9,
            fontWeight: 800,
            color: '#fff',
            backgroundColor: '#2563eb',
            border: '1px solid #1d4ed8',
            boxSizing: 'border-box',
            flexShrink: 0,
            whiteSpace: 'nowrap',
            letterSpacing: '0.1px',
          }}
        >
          Follow Up ✓
        </span>
      </div>
    )
  }

  return (
    <span
      style={baseStatusTileStyle(
        '#dc2626',
        '#991b1b'
      )}
    >
      Open
    </span>
  )
}

function LevelBadge({
  level,
}: {
  level: number | null | undefined
}) {
  const isLevel5 = level === 5

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        minWidth: 43,
        height: 30,
        padding: '4px 9px',
        borderRadius: 7,
        border: isLevel5
          ? '1px solid #a16207'
          : '1px solid #1d4ed8',
        backgroundColor: isLevel5
          ? '#facc15'
          : '#2563eb',
        color: isLevel5
          ? '#111111'
          : '#ffffff',
        fontWeight: 800,
        fontSize: 14,
      }}
    >
      L{isLevel5 ? 5 : 3}
    </span>
  )
}

function NavigationButton({
  href,
  label,
  background,
  border,
  color = '#ffffff',
}: {
  href: string
  label: string
  background: string
  border: string
  color?: string
}) {
  return (
    <Link
      href={href}
      style={{
        backgroundColor: background,
        color,
        border: `2px solid ${border}`,
        borderRadius: 8,
        padding: '10px 16px',
        fontWeight: 700,
        fontSize: 14,
        lineHeight: 1.2,
        display: 'inline-block',
        textAlign: 'center',
        textDecoration: 'none',
        boxShadow:
          '0 1px 2px rgba(0,0,0,0.15)',
      }}
    >
      {label}
    </Link>
  )
}

export default function OrdersTableClient({
  initialOrders,
}: Props) {
  const router = useRouter()

  const [orders, setOrders] = useState(
    initialOrders
  )
  const [editMode, setEditMode] = useState(false)
  const [deletingOrderId, setDeletingOrderId] =
    useState<string | null>(null)

  const [selectedLevels, setSelectedLevels] =
    useState<number[]>([3, 5])

  useEffect(() => {
    setOrders(initialOrders)
  }, [initialOrders])

  // Refresh saved order/item statuses when returning.
  useEffect(() => {
    router.refresh()
  }, [router])

  // Preserve L3/L5 filtering between pages.
  useEffect(() => {
    const saved = window.localStorage.getItem(
      'requisition-tracker-visible-levels'
    )

    if (saved === '3') {
      setSelectedLevels([3])
    }

    if (saved === '5') {
      setSelectedLevels([5])
    }

    if (saved === '3,5' || saved === '5,3') {
      setSelectedLevels([3, 5])
    }
  }, [])

  function selectLevels(levels: number[]) {
    setSelectedLevels(levels)

    window.localStorage.setItem(
      'requisition-tracker-visible-levels',
      levels.join(',')
    )
  }

  const sortedOrders = useMemo(
    () => [...orders].sort(compareOrders),
    [orders]
  )

  const visibleOrders = useMemo(
    () =>
      sortedOrders.filter((order) =>
        selectedLevels.includes(
          order.level === 5 ? 5 : 3
        )
      ),
    [sortedOrders, selectedLevels]
  )

  function handleBackToTop() {
    window.scrollTo({
      top: 0,
      behavior: 'smooth',
    })
  }

  async function handleDeleteOrder(order: Order) {
    const label = order.requisition_number
      ? `requisition ${order.requisition_number}`
      : 'this order'

    if (!window.confirm(
      `Are you sure you want to delete ${label}?`
    )) {
      return
    }

    setDeletingOrderId(order.id)

    try {
      const res = await fetch(
        `/api/orders/${order.id}`,
        { method: 'DELETE' }
      )

      const raw = await res.text()

      let data: { error?: string } | null = null

      try {
        data = raw ? JSON.parse(raw) : null
      } catch {
        data = null
      }

      if (!res.ok) {
        throw new Error(
          data?.error || 'Failed to delete order.'
        )
      }

      setOrders((current) =>
        current.filter(
          (row) => row.id !== order.id
        )
      )
    } catch (error) {
      alert(
        error instanceof Error
          ? error.message
          : 'Delete failed.'
      )
    } finally {
      setDeletingOrderId(null)
    }
  }

  return (
    <main className="min-h-screen bg-white p-8 text-black">
      <div className="mb-6 flex flex-col gap-4">
        <div>
          <h1 className="text-4xl font-black tracking-tight">
            Requisition Tracker V3
          </h1>

          <h2 className="mt-2 text-2xl font-bold">
            Orders / Requisitions
          </h2>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() =>
              setEditMode((previous) => !previous)
            }
            className="rounded border bg-white px-4 py-2 text-black"
          >
            {editMode ? 'Done Editing' : 'Edit'}
          </button>

          <Link
            href="/orders/new"
            className="rounded bg-black px-4 py-2 text-white"
          >
            Manual Order Entry
          </Link>

          <Link
            href="/upload"
            style={{
              backgroundColor: '#22c55e',
              color: '#111111',
              border: '4px solid #166534',
              borderRadius: 10,
              padding: '14px 22px',
              fontWeight: 900,
              fontSize: 16,
              lineHeight: 1.1,
              display: 'inline-block',
              textAlign: 'center',
              textDecoration: 'none',
              boxShadow:
                '0 2px 4px rgba(0,0,0,0.2)',
              letterSpacing: '0.4px',
            }}
          >
            UPLOAD FILES
          </Link>

          <NavigationButton
            href="/recent-items"
            label="Recent Items"
            background="#0f766e"
            border="#115e59"
          />

          <NavigationButton
            href="/outstanding-items"
            label="Outstanding Items"
            background="#ea580c"
            border="#c2410c"
          />

          <NavigationButton
            href="/search-missing-item"
            label="Search Missing Item"
            background="#2563eb"
            border="#1d4ed8"
          />

          <NavigationButton
            href="/mks-stock-list-search-v2"
            label="MKs Stock List Search V2"
            background="#7c3aed"
            border="#6d28d9"
          />

          <NavigationButton
            href="/non-catalogue-items-list"
            label="Non-Catalogue Items List"
            background="#dc2626"
            border="#991b1b"
          />
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3 rounded border-2 border-gray-300 bg-white p-4">
        <span className="text-base font-bold text-black">
          Show orders:
        </span>

        {[
          { label: 'L3', levels: [3] },
          { label: 'L5', levels: [5] },
          { label: 'Both Levels', levels: [3, 5] },
        ].map((option) => {
          const active =
            selectedLevels.length ===
              option.levels.length &&
            option.levels.every(
              (level) =>
                selectedLevels.includes(level)
            )

          return (
            <button
              key={option.label}
              type="button"
              aria-pressed={active}
              onClick={() =>
                selectLevels(option.levels)
              }
              style={{
                backgroundColor: active
                  ? '#facc15'
                  : '#ffffff',
                color: '#111111',
                border: active
                  ? '3px solid #a16207'
                  : '3px solid #111111',
                borderRadius: 10,
                padding: '12px 20px',
                fontSize: 16,
                fontWeight: 800,
                cursor: 'pointer',
                boxShadow: active
                  ? '0 3px 7px rgba(0,0,0,0.22)'
                  : 'none',
              }}
            >
              {active ? '✓ ' : ''}
              {option.label}
            </button>
          )
        })}
      </div>

      <div className="overflow-x-auto rounded border bg-white">
        <table className="min-w-full border-collapse">
          <thead>
            <tr className="border-b bg-gray-100 text-left text-black">
              <th className="p-3 font-semibold">Status</th>
              <th className="p-3 font-semibold">Level</th>
              <th className="p-3 font-semibold">Req No.</th>
              <th className="p-3 font-semibold">Order Type</th>
              <th className="p-3 font-semibold">PO No.</th>
              <th className="p-3 font-semibold">Date</th>
              <th className="p-3 font-semibold">Entered By</th>
              <th className="p-3 font-semibold">Req Amount</th>
              <th className="p-3 font-semibold">Open</th>
            </tr>
          </thead>

          <tbody>
            {visibleOrders.map((order) => {
              const isDeleting =
                deletingOrderId === order.id

              const {
                totalItems,
                completeCount,
                allComplete,
                showFollowUp,
                showOverdueWarning,
              } = getOrderStatusSummary(order)

              return (
                <tr
                  key={order.id}
                  className="border-b bg-white text-black even:bg-gray-50"
                >
                  <td className="p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex items-center gap-2">
                        {renderStatusBadge(
                          allComplete,
                          showFollowUp
                        )}

                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 2,
                            flexShrink: 0,
                            fontWeight: 700,
                            fontSize: 14,
                            color: '#111111',
                          }}
                        >
                          <span
                            style={{
                              width: '5ch',
                              flexShrink: 0,
                              whiteSpace: 'nowrap',
                              fontVariantNumeric:
                                'tabular-nums',
                              textAlign: 'left',
                            }}
                          >
                            {completeCount}/{totalItems}
                          </span>

                          {showOverdueWarning && (
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                width: 24,
                                height: 24,
                                flexShrink: 0,
                              }}
                            >
                              <svg
                                width="24"
                                height="24"
                                viewBox="0 0 24 24"
                                role="img"
                                aria-label="Overdue: an open item is more than 14 days old and is not marked Follow Up"
                              >
                                <title>
                                  More than 14 days old:
                                  an open item needs
                                  follow-up
                                </title>

                                <path
                                  d="M12 2.5 22.2 20.5H1.8L12 2.5Z"
                                  fill="#facc15"
                                  stroke="#111111"
                                  strokeWidth="2"
                                  strokeLinejoin="round"
                                />

                                <path
                                  d="M12 8v5.8"
                                  fill="none"
                                  stroke="#111111"
                                  strokeWidth="2.4"
                                  strokeLinecap="round"
                                />

                                <circle
                                  cx="12"
                                  cy="17.4"
                                  r="1.25"
                                  fill="#111111"
                                />
                              </svg>
                            </span>
                          )}
                        </span>
                      </div>

                      {editMode && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleDeleteOrder(order)
                          }
                          disabled={isDeleting}
                          style={{
                            backgroundColor: '#facc15',
                            color: '#111111',
                            border: '2px solid #ca8a04',
                            borderRadius: 8,
                            padding: '8px 12px',
                            fontWeight: 700,
                            fontSize: 13,
                            lineHeight: 1.2,
                            minWidth: 86,
                            cursor: isDeleting
                              ? 'not-allowed'
                              : 'pointer',
                            opacity: isDeleting
                              ? 0.6
                              : 1,
                          }}
                        >
                          {isDeleting
                            ? 'Deleting...'
                            : 'Delete'}
                        </button>
                      )}
                    </div>
                  </td>

                  <td className="whitespace-nowrap p-3">
                    <LevelBadge level={order.level} />
                  </td>

                  <td className="p-3">
                    <EditableOrderField
                      orderId={order.id}
                      field="requisition_number"
                      initialValue={
                        order.requisition_number
                      }
                      editMode={editMode}
                    />
                  </td>

                  <td className="min-w-[220px] p-3">
                    <EditableOrderTitleSelect
                      orderId={order.id}
                      initialValue={order.title}
                    />
                  </td>

                  <td className="p-3">
                    <EditablePoInput
                      orderId={order.id}
                      initialValue={order.po_number}
                      placeholder="Enter PO(s)"
                      className="w-72 rounded border bg-white p-2 text-black"
                    />
                  </td>

                  <td className="p-3">
                    <EditableOrderField
                      orderId={order.id}
                      field="order_date"
                      initialValue={order.order_date}
                      editMode={editMode}
                    />
                  </td>

                  <td className="p-3">
                    {order.entered_by || '—'}
                  </td>

                  <td className="p-3">
                    {formatCurrency(
                      order.requisition_amount_aud
                    )}
                  </td>

                  <td className="p-3">
                    <Link
                      href={`/orders/${order.id}`}
                      className="underline"
                    >
                      Open
                    </Link>
                  </td>
                </tr>
              )
            })}

            {visibleOrders.length === 0 && (
              <tr>
                <td
                  colSpan={9}
                  className="p-6 text-center text-gray-500"
                >
                  No orders found for the selected level(s).
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <button
        type="button"
        onClick={handleBackToTop}
        aria-label="Back to top"
        style={{
          position: 'fixed',
          right: 24,
          bottom: 24,
          zIndex: 9999,
          backgroundColor: '#111111',
          color: '#ffffff',
          border: '2px solid #000000',
          borderRadius: '9999px',
          padding: '12px 18px',
          fontWeight: 800,
          fontSize: 14,
          cursor: 'pointer',
          boxShadow:
            '0 4px 12px rgba(0,0,0,0.25)',
        }}
      >
        ↑ Back to top
      </button>
    </main>
  )
}
