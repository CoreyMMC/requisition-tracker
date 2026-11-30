
'use client'

import Link from 'next/link'
import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'

type OrderRow = {
  id: string
  order_date: string | null
  order_date_sort: string | null
  level: number | null
}

type ItemRow = {
  id: string
  order_id: string
  item_no: string | null
  item_name: string | null
  qty_ordered: number | string | null
  amount_aud: number | string | null
}

type UsageRow = {
  code: string
  name: string
  l3: number
  l5: number
  weekly: number[]
  totalCost: number
  pricedQuantity: number
}

type Report = {
  rows: UsageRow[]
  weeks: string[]
  start: string
  end: string
  ordersIncluded: number
  linesIncluded: number
  undatedLines: number
  unpricedLines: number
}

const DAY_MS = 24 * 60 * 60 * 1000
const WEEK_MS = 7 * DAY_MS
const PAGE_SIZE = 1000

function clean(value: string | null | undefined) {
  return (value ?? '').replace(/\s+/g, ' ').trim()
}

function parseIso(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null
  }

  const timestamp = Date.parse(
    `${value}T00:00:00.000Z`
  )

  if (!Number.isFinite(timestamp)) {
    return null
  }

  const date = new Date(timestamp)
    .toISOString()
    .slice(0, 10)

  return date === value ? timestamp : null
}

function parseOrderDate(
  value: string | null | undefined
): number | null {
  if (!value) return null

  const input = value.trim()

  const iso = input.match(
    /^(\d{4}-\d{2}-\d{2})/
  )

  if (iso) {
    return parseIso(iso[1])
  }

  const au = input.match(
    /^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})$/
  )

  if (!au) return null

  const year =
    au[3].length === 2
      ? `20${au[3]}`
      : au[3]

  return parseIso(
    `${year}-${au[2].padStart(2, '0')}-${au[1].padStart(2, '0')}`
  )
}

function dateString(timestamp: number) {
  return new Date(timestamp)
    .toISOString()
    .slice(0, 10)
}

function displayDate(value: string) {
  const [year, month, day] = value.split('-')

  return `${day}/${month}/${year}`
}

function lastCompleteSundayMelbourne() {
  const parts = new Intl.DateTimeFormat('en-AU', {
    timeZone: 'Australia/Melbourne',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())

  const part = (name: string) =>
    Number(
      parts.find((p) => p.type === name)?.value ?? 0
    )

  const today = Date.UTC(
    part('year'),
    part('month') - 1,
    part('day')
  )

  const day = new Date(today).getUTCDay()

  // Include complete Monday-Sunday weeks only.
  // On Sunday, use the previous Sunday because
  // the current Sunday may not be finished.
  const daysBack = day === 0 ? 7 : day

  return dateString(today - daysBack * DAY_MS)
}

function formatNumber(
  value: number,
  digits = 2
) {
  return new Intl.NumberFormat('en-AU', {
    maximumFractionDigits: digits,
  }).format(value)
}

function formatMoney(value: number) {
  return new Intl.NumberFormat('en-AU', {
    style: 'currency',
    currency: 'AUD',
  }).format(value)
}

function csvCell(value: string | number) {
  const raw = String(value)

  // Protect spreadsheet applications from
  // interpreting imported item names as formulas.
  const safe =
    typeof value === 'string' &&
    /^\s*[=+\-@]/.test(raw)
      ? `'${raw}`
      : raw

  return `"${safe.replace(/"/g, '""')}"`
}

async function fetchRequisitionData() {
  const supabase = createClient()

  const orders: OrderRow[] = []
  const items: ItemRow[] = []

  // Read all orders, including beyond Supabase's
  // usual 1,000-row response limit.
  for (
    let offset = 0;
    ;
    offset += PAGE_SIZE
  ) {
    const { data, error } = await supabase
      .from('orders')
      .select(
        'id,order_date,order_date_sort,level'
      )
      .order('id', { ascending: true })
      .range(
        offset,
        offset + PAGE_SIZE - 1
      )

    if (error) {
      throw new Error(error.message)
    }

    const page = (data ?? []) as OrderRow[]

    orders.push(...page)

    if (page.length < PAGE_SIZE) {
      break
    }
  }

  // Read all requisition item lines.
  for (
    let offset = 0;
    ;
    offset += PAGE_SIZE
  ) {
    const { data, error } = await supabase
      .from('order_items')
      .select(
        'id,order_id,item_no,item_name,qty_ordered,amount_aud'
      )
      .order('id', { ascending: true })
      .range(
        offset,
        offset + PAGE_SIZE - 1
      )

    if (error) {
      throw new Error(error.message)
    }

    const page = (data ?? []) as ItemRow[]

    items.push(...page)

    if (page.length < PAGE_SIZE) {
      break
    }
  }

  return { orders, items }
}

function buildReport(
  orders: OrderRow[],
  items: ItemRow[],
  startText: string,
  endText: string
): Report {
  const start = parseIso(startText)
  const end = parseIso(endText)

  if (start === null || end === null) {
    throw new Error('Choose valid dates.')
  }

  if (start > end) {
    throw new Error(
      'The start date must come before the end date.'
    )
  }

  if (new Date(start).getUTCDay() !== 1) {
    throw new Error(
      'The first date must be a Monday.'
    )
  }

  if (new Date(end).getUTCDay() !== 0) {
    throw new Error(
      'The final date must be a Sunday.'
    )
  }

  const weeks: string[] = []

  for (
    let current = start;
    current <= end;
    current += WEEK_MS
  ) {
    weeks.push(dateString(current))
  }

  if (weeks.length > 260) {
    throw new Error(
      'Choose a reporting period of five years or less.'
    )
  }

  const ordersById = new Map(
    orders.map((order) => [
      order.id,
      order,
    ])
  )

  const ordersIncluded = orders.filter((order) => {
    const date =
      parseOrderDate(order.order_date_sort) ??
      parseOrderDate(order.order_date)

    return (
      date !== null &&
      date >= start &&
      date <= end
    )
  }).length

  const grouped = new Map<string, UsageRow>()

  let linesIncluded = 0
  let undatedLines = 0
  let unpricedLines = 0

  for (const item of items) {
    const order = ordersById.get(item.order_id)

    if (!order) {
      undatedLines++
      continue
    }

    const date =
      parseOrderDate(order.order_date_sort) ??
      parseOrderDate(order.order_date)

    if (date === null) {
      undatedLines++
      continue
    }

    if (date < start || date > end) {
      continue
    }

    const qty = Number(item.qty_ordered)

    if (!Number.isFinite(qty) || qty <= 0) {
      continue
    }

    const code = clean(item.item_no)

    const name =
      clean(item.item_name) ||
      'Unnamed item'

    // Item codes remain separate.
    // Missing codes are grouped by description.
    const groupKey = code
      ? `code:${code.toLowerCase()}`
      : `name:${name.toLowerCase()}`

    let group = grouped.get(groupKey)

    if (!group) {
      group = {
        code,
        name,
        l3: 0,
        l5: 0,
        weekly: Array(weeks.length).fill(0),
        totalCost: 0,
        pricedQuantity: 0,
      }

      grouped.set(groupKey, group)
    }

    // Use the most descriptive item name.
    if (name.length > group.name.length) {
      group.name = name
    }

    const weekIndex = Math.floor(
      (date - start) / WEEK_MS
    )

    if (
      weekIndex < 0 ||
      weekIndex >= weeks.length
    ) {
      continue
    }

    group.weekly[weekIndex] += qty

    if (order.level === 5) {
      group.l5 += qty
    } else {
      // Match existing tracker behaviour:
      // historic orders without a level = L3.
      group.l3 += qty
    }

    const cost = Number(item.amount_aud)

    if (
      item.amount_aud !== null &&
      item.amount_aud !== undefined &&
      item.amount_aud !== '' &&
      Number.isFinite(cost) &&
      cost > 0
    ) {
      group.totalCost += cost
      group.pricedQuantity += qty
    } else {
      unpricedLines++
    }

    linesIncluded++
  }

  const rows = Array.from(grouped.values())
    .sort((a, b) => {
      const nameCompare = a.name.localeCompare(
        b.name,
        undefined,
        {
          sensitivity: 'base',
          numeric: true,
        }
      )

      if (nameCompare !== 0) {
        return nameCompare
      }

      return a.code.localeCompare(
        b.code,
        undefined,
        {
          numeric: true,
        }
      )
    })

  return {
    rows,
    weeks,
    start: startText,
    end: endText,
    ordersIncluded,
    linesIncluded,
    undatedLines,
    unpricedLines,
  }
}

function downloadReport(report: Report) {
  const weekCount = report.weeks.length

  const headings = [
    'Item Code',
    'Item Name',
    'Weeks Analysed',
    'L3 Total Qty',
    'L5 Total Qty',
    'Combined Total Qty',
    'L3 Weekly Average',
    'L5 Weekly Average',
    'Combined Weekly Average',
    '2 Week Estimate',
    '3 Week Estimate',
    '4 Week Estimate',
    'Recorded Total Cost AUD',
    'Average Recorded Cost Per Qty AUD',
    ...report.weeks.map(
      (week, index) =>
        `Week ${index + 1} - Monday ${displayDate(week)}`
    ),
  ]

  const round = (value: number) =>
    Number(value.toFixed(2))

  const data = report.rows.map((row) => {
    const total = row.l3 + row.l5

    const average = total / weekCount

    return [
      row.code,
      row.name,
      weekCount,
      round(row.l3),
      round(row.l5),
      round(total),
      round(row.l3 / weekCount),
      round(row.l5 / weekCount),
      round(average),
      Math.ceil(average * 2),
      Math.ceil(average * 3),
      Math.ceil(average * 4),
      row.pricedQuantity > 0
        ? round(row.totalCost)
        : '',
      row.pricedQuantity > 0
        ? round(
            row.totalCost /
              row.pricedQuantity
          )
        : '',
      ...row.weekly.map(round),
    ]
  })

  const csv = [
    headings,
    ...data,
  ]
    .map((row) =>
      row.map((cell) =>
        csvCell(cell)
      ).join(',')
    )
    .join('\r\n')

  // UTF-8 BOM makes Excel handle symbols correctly.
  const blob = new Blob(
    ['\uFEFF', csv],
    {
      type: 'text/csv;charset=utf-8',
    }
  )

  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')

  anchor.href = url

  anchor.download =
    `Christmas_Stock_Usage_${report.start}_to_${report.end}.csv`

  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()

  window.setTimeout(() => {
    URL.revokeObjectURL(url)
  }, 1000)
}

export default function StockUsagePage() {
  const [startDate, setStartDate] =
    useState('2026-03-30')

  const [endDate, setEndDate] = useState(
    lastCompleteSundayMelbourne
  )

  const [report, setReport] =
    useState<Report | null>(null)

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function runAnalysis() {
    if (busy) return

    setBusy(true)
    setError('')
    setReport(null)

    try {
      const { orders, items } =
        await fetchRequisitionData()

      const result = buildReport(
        orders,
        items,
        startDate,
        endDate
      )

      setReport(result)
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'Unable to calculate stock usage.'
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="min-h-screen bg-white p-8 text-black">
      <Link
        href="/orders"
        className="inline-block rounded border-2 border-black px-4 py-2 font-bold"
      >
        Back to Orders
      </Link>

      <h1 className="mb-3 mt-7 text-3xl font-black">
        Christmas Stock Usage
      </h1>

      <p className="mb-5 text-gray-700">
        Calculate weekly quantities ordered across
        every saved requisition. Weeks begin on Monday
        and finish on Sunday. Weeks with zero orders
        are included in every average.
      </p>

      <section className="mb-6 rounded-xl border-2 border-gray-300 bg-gray-50 p-5">
        <div className="flex flex-wrap items-end gap-4">
          <label className="font-bold">
            First Monday

            <input
              type="date"
              value={startDate}
              onChange={(event) => {
                setStartDate(event.target.value)
                setReport(null)
              }}
              className="mt-2 block rounded border bg-white p-3 text-black"
            />
          </label>

          <label className="font-bold">
            Final Sunday

            <input
              type="date"
              value={endDate}
              onChange={(event) => {
                setEndDate(event.target.value)
                setReport(null)
              }}
              className="mt-2 block rounded border bg-white p-3 text-black"
            />
          </label>

          <button
            type="button"
            onClick={() => void runAnalysis()}
            disabled={busy}
            className="rounded-lg bg-blue-700 px-5 py-3 font-bold text-white disabled:opacity-50"
          >
            {busy
              ? 'Reading requisitions...'
              : 'Calculate All Items'}
          </button>
        </div>

        <p className="mt-4 text-sm text-gray-600">
          Uses saved requisition dates, item codes,
          quantities and recorded line costs.
          Does not modify database records.
        </p>
      </section>

      {error && (
        <div
          role="alert"
          className="mb-5 rounded border border-red-300 bg-red-50 p-4 text-red-800"
        >
          {error}
        </div>
      )}

      {report && (
        <>
          <div className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-gray-50 p-5">
            <div>
              <h2 className="text-xl font-bold">
                Analysis Complete
              </h2>

              <p className="mt-2">
                <strong>
                  {report.weeks.length} complete weeks
                </strong>
                {' · '}
                {report.ordersIncluded} requisitions
                {' · '}
                {report.linesIncluded} item lines
                {' · '}
                {report.rows.length} distinct items
              </p>

              <p className="mt-2 text-sm text-gray-600">
                {displayDate(report.start)}
                {' to '}
                {displayDate(report.end)}
              </p>
            </div>

            <button
              type="button"
              onClick={() =>
                downloadReport(report)
              }
              className="rounded-lg border-2 border-green-900 bg-green-600 px-5 py-3 font-extrabold text-white"
            >
              Export Spreadsheet
            </button>
          </div>

          {(report.undatedLines > 0 ||
            report.unpricedLines > 0) && (
            <p className="mb-4 rounded border bg-yellow-50 p-3 text-sm">
              {report.undatedLines} lines have
              no usable requisition date or parent
              order.
              {' '}
              {report.unpricedLines} lines have no
              positive recorded cost; their quantities
              still contribute to averages.
            </p>
          )}

          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full min-w-[1100px] border-collapse text-sm">
              <thead className="bg-gray-100">
                <tr>
                  {[
                    'Item Code',
                    'Item Name',
                    'L3 Total',
                    'L5 Total',
                    'Total Qty',
                    'Avg / Week',
                    '2 Weeks',
                    '3 Weeks',
                    '4 Weeks',
                    'Recorded Cost',
                    'Avg Cost / Qty',
                  ].map((title) => (
                    <th
                      key={title}
                      className="border-b p-3 text-left"
                    >
                      {title}
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {report.rows.map((row) => {
                  const total = row.l3 + row.l5

                  const avg =
                    total / report.weeks.length

                  return (
                    <tr
                      key={
                        row.code ||
                        `name:${row.name}`
                      }
                      className="border-b even:bg-gray-50"
                    >
                      <td className="p-3 font-semibold">
                        {row.code || '—'}
                      </td>

                      <td className="p-3">
                        {row.name}
                      </td>

                      <td className="p-3">
                        {formatNumber(row.l3)}
                      </td>

                      <td className="p-3">
                        {formatNumber(row.l5)}
                      </td>

                      <td className="p-3">
                        {formatNumber(total)}
                      </td>

                      <td className="p-3 font-bold">
                        {formatNumber(avg)}
                      </td>

                      <td className="p-3">
                        {Math.ceil(avg * 2)}
                      </td>

                      <td className="p-3">
                        {Math.ceil(avg * 3)}
                      </td>

                      <td className="p-3">
                        {Math.ceil(avg * 4)}
                      </td>

                      <td className="p-3">
                        {row.pricedQuantity > 0
                          ? formatMoney(
                              row.totalCost
                            )
                          : '—'}
                      </td>

                      <td className="p-3">
                        {row.pricedQuantity > 0
                          ? formatMoney(
                              row.totalCost /
                                row.pricedQuantity
                            )
                          : '—'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <p className="mt-4 text-sm text-gray-600">
            The exported spreadsheet contains a
            separate column for every Monday-Sunday
            week. Changed item codes remain separate
            until equivalent products are verified
            and grouped.
          </p>
        </>
      )}
    </main>
  )
}
