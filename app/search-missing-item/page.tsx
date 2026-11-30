
'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'

type LevelFilter = 3 | 5 | 'both'

type ItemSuggestion = {
  item_no: string
  item_name: string
}

type SearchRow = {
  item_no: string | null
  item_name: string | null
}

type OrderSummary = {
  id: string
  requisition_number: string | null
  po_number: string | null
  order_date: string | null
  level: number | null
}

type RawHistoryRow = {
  id: string
  order_id: string
  line_no: number | string
  item_no: string | null
  item_name: string | null
  qty_ordered: number | string | null
  qty_received: number | string | null
  complete: boolean | null
  follow_up: boolean | null
  back_order: boolean | null
  comments: string | null
  order: OrderSummary | OrderSummary[] | null
}

type HistoryRow = {
  id: string
  order_id: string
  line_no: number
  item_no: string
  item_name: string
  qty_ordered: number
  qty_received: number
  complete: boolean
  follow_up: boolean
  back_order: boolean
  comments: string
  order: OrderSummary | null
}

const PAGE_SIZE = 1000

function clean(value: string | null | undefined) {
  return (value ?? '').replace(/\s+/g, ' ').trim()
}

function formatDate(value: string | null | undefined) {
  if (!value) return '—'

  const text = value.trim()

  const iso = text.match(
    /^(\d{4})-(\d{2})-(\d{2})/
  )

  if (iso) {
    return `${iso[3]}/${iso[2]}/${iso[1]}`
  }

  const au = text.match(
    /^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})$/
  )

  if (au) {
    const day = au[1].padStart(2, '0')
    const month = au[2].padStart(2, '0')
    const year =
      au[3].length === 2
        ? `20${au[3]}`
        : au[3]

    return `${day}/${month}/${year}`
  }

  return text
}

function timestamp(value: string | null | undefined) {
  if (!value) return 0

  const text = value.trim()

  const iso = text.match(
    /^(\d{4})-(\d{2})-(\d{2})/
  )

  if (iso) {
    return new Date(
      Number(iso[1]),
      Number(iso[2]) - 1,
      Number(iso[3])
    ).getTime()
  }

  const au = text.match(
    /^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})$/
  )

  if (au) {
    let year = Number(au[3])
    if (au[3].length === 2) year += 2000

    return new Date(
      year,
      Number(au[2]) - 1,
      Number(au[1])
    ).getTime()
  }

  const result = new Date(text).getTime()

  return Number.isNaN(result) ? 0 : result
}

function formatQty(value: number) {
  return String(value)
}

// Escape SQL LIKE wildcards so a code containing
// an underscore or percent symbol can be searched
// as literal text.
function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, '\\$&')
}

function matchesAllWords(
  itemName: string,
  searchText: string
) {
  const name = clean(itemName).toLowerCase()
  const words = clean(searchText)
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)

  return words.every((word) => {
    if (name.includes(word)) return true

    // Also match common singular/plural differences:
    // "bin liners" should match "bin liner".
    if (
      word.endsWith('s') &&
      name.includes(word.slice(0, -1))
    ) {
      return true
    }

    if (
      word.endsWith('es') &&
      name.includes(word.slice(0, -2))
    ) {
      return true
    }

    return false
  })
}

function chooseBestName(
  names: string[]
): string {
  const unique = Array.from(
    new Set(
      names.map(clean).filter(Boolean)
    )
  )

  if (!unique.length) return ''

  // Prefer the more descriptive saved name.
  // Do not merge items with different codes.
  unique.sort((a, b) => {
    const score = (value: string) => {
      const lower = value.toLowerCase()
      let result = value.length

      if (lower.includes('approved')) {
        result += 100
      }

      if (lower.includes('liquidated')) {
        result += 100
      }

      return result
    }

    return score(b) - score(a)
  })

  return unique[0]
}

function dedupeSuggestions(
  rows: SearchRow[]
): ItemSuggestion[] {
  const coded = new Map<
    string,
    {
      code: string
      names: string[]
    }
  >()

  const uncoded = new Map<
    string,
    ItemSuggestion
  >()

  for (const row of rows) {
    const code = clean(row.item_no)
    const name = clean(row.item_name)

    if (!code && !name) continue

    if (code) {
      const key = code.toLowerCase()
      const existing = coded.get(key)

      if (existing) {
        if (name) existing.names.push(name)
      } else {
        coded.set(key, {
          code,
          names: name ? [name] : [],
        })
      }

      continue
    }

    const key = name.toLowerCase()

    if (!uncoded.has(key)) {
      uncoded.set(key, {
        item_no: '',
        item_name: name,
      })
    }
  }

  const result: ItemSuggestion[] = [
    ...Array.from(coded.values()).map(
      ({ code, names }) => ({
        item_no: code,
        item_name: chooseBestName(names),
      })
    ),
    ...Array.from(uncoded.values()),
  ]

  return result.sort((a, b) => {
    const compareName = a.item_name.localeCompare(
      b.item_name,
      undefined,
      {
        sensitivity: 'base',
        numeric: true,
      }
    )

    if (compareName !== 0) {
      return compareName
    }

    return a.item_no.localeCompare(
      b.item_no,
      undefined,
      {
        sensitivity: 'base',
        numeric: true,
      }
    )
  })
}

function normaliseHistoryRows(
  rows: RawHistoryRow[]
): HistoryRow[] {
  return rows
    .map((row) => {
      const order = Array.isArray(row.order)
        ? row.order[0] ?? null
        : row.order ?? null

      return {
        id: row.id,
        order_id: row.order_id,
        line_no: Number(row.line_no ?? 0),
        item_no: row.item_no ?? '',
        item_name: row.item_name ?? '',
        qty_ordered: Number(
          row.qty_ordered ?? 0
        ),
        qty_received: Number(
          row.qty_received ?? 0
        ),
        complete: row.complete === true,
        follow_up: row.follow_up === true,
        back_order: row.back_order === true,
        comments: row.comments ?? '',
        order,
      }
    })
    .sort((a, b) => {
      const difference =
        timestamp(b.order?.order_date) -
        timestamp(a.order?.order_date)

      if (difference !== 0) return difference

      return b.line_no - a.line_no
    })
}

function CheckButton({
  checked,
  label,
  color,
  border,
  onClick,
}: {
  checked: boolean
  label: string
  color: string
  border: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      aria-pressed={checked}
      style={{
        width: 20,
        height: 20,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 4,
        border: checked
          ? `2px solid ${border}`
          : '2px solid #9ca3af',
        backgroundColor: checked
          ? color
          : '#ffffff',
        color: checked
          ? '#ffffff'
          : 'transparent',
        fontWeight: 700,
        fontSize: 12,
        cursor: 'pointer',
        padding: 0,
      }}
    >
      ✓
    </button>
  )
}

export default function SearchMissingItemPage() {
  const supabase = createClient()

  const [query, setQuery] = useState('')
  const [activeLevel, setActiveLevel] =
    useState<LevelFilter>('both')

  const [suggestions, setSuggestions] =
    useState<ItemSuggestion[]>([])

  const [selectedItem, setSelectedItem] =
    useState<ItemSuggestion | null>(null)

  const [historyRows, setHistoryRows] =
    useState<HistoryRow[]>([])

  const historyRef = useRef<HistoryRow[]>([])

  const [searching, setSearching] = useState(false)
  const [loadingHistory, setLoadingHistory] =
    useState(false)

  const [statusMessage, setStatusMessage] = useState(
    'Type an item name or item code, then click Search'
  )

  const searchRequest = useRef(0)
  const historyRequest = useRef(0)

  const autosaveTimers = useRef<
    Record<string, ReturnType<typeof setTimeout>>
  >({})

  const statusClearTimer = useRef<
    ReturnType<typeof setTimeout> | null
  >(null)

  useEffect(() => {
    return () => {
      searchRequest.current++
      historyRequest.current++

      Object.values(autosaveTimers.current).forEach(
        clearTimeout
      )

      if (statusClearTimer.current) {
        clearTimeout(statusClearTimer.current)
      }
    }
  }, [])

  function replaceHistory(rows: HistoryRow[]) {
    historyRef.current = rows
    setHistoryRows(rows)
  }

  function temporaryStatus(message: string) {
    setStatusMessage(message)

    if (statusClearTimer.current) {
      clearTimeout(statusClearTimer.current)
    }

    statusClearTimer.current = setTimeout(() => {
      setStatusMessage('Ready')
    }, 1800)
  }

  // Retrieve every matching page instead of just 25 rows.
  // The ordered pagination also avoids Supabase's
  // default 1,000-row response limit.
  async function fetchMatches(
    field: 'item_no' | 'item_name',
    term: string,
    level: LevelFilter
  ): Promise<SearchRow[]> {
    const result: SearchRow[] = []

    for (let offset = 0; ; offset += PAGE_SIZE) {
      let request = supabase
        .from('order_items')
        .select(
          'item_no,item_name,order:orders!inner(level)'
        )
        .ilike(field, `%${escapeLike(term)}%`)
        .order('id', { ascending: true })
        .range(
          offset,
          offset + PAGE_SIZE - 1
        )

      if (level !== 'both') {
        request = request.eq(
          'order.level',
          level
        )
      }

      const { data, error } = await request

      if (error) {
        throw new Error(error.message)
      }

      const page = (
        data ?? []
      ) as unknown as SearchRow[]

      result.push(...page)

      if (page.length < PAGE_SIZE) {
        break
      }
    }

    return result
  }

  async function handleSearch(
    level: LevelFilter = activeLevel
  ) {
    const text = query.trim()
    const requestId = ++searchRequest.current

    ++historyRequest.current
    replaceHistory([])
    setSelectedItem(null)
    setSuggestions([])

    if (!text) {
      setSearching(false)
      setStatusMessage(
        'Enter an item code or item name first'
      )
      return
    }

    setSearching(true)
    setLoadingHistory(false)
    setStatusMessage('Searching matching items...')

    try {
      const words = text.split(/\s+/)

      // Exact code lookup uses the full search text.
      // A multiword name search starts with its first
      // word, then checks every word locally.
      const nameSearchTerm =
        words.length > 1 ? words[0] : text

      const [codeRows, nameRows] = await Promise.all([
        fetchMatches('item_no', text, level),
        fetchMatches(
          'item_name',
          nameSearchTerm,
          level
        ),
      ])

      if (requestId !== searchRequest.current) {
        return
      }

      const matchingNames =
        words.length > 1
          ? nameRows.filter((row) =>
              matchesAllWords(
                row.item_name ?? '',
                text
              )
            )
          : nameRows

      const combined = dedupeSuggestions([
        ...codeRows,
        ...matchingNames,
      ])

      setSuggestions(combined)

      if (combined.length === 0) {
        setStatusMessage(
          'No matching items found in saved requisitions. ' +
          'A new stock-list code will only appear here ' +
          'after it exists in at least one saved order.'
        )
      } else {
        setStatusMessage(
          `Found ${combined.length} matching ` +
          `item${combined.length === 1 ? '' : 's'} — ` +
          'click the exact code to view its history.'
        )
      }
    } catch (error) {
      if (requestId !== searchRequest.current) {
        return
      }

      setStatusMessage(
        `Search failed: ${
          error instanceof Error
            ? error.message
            : String(error)
        }`
      )
    } finally {
      if (requestId === searchRequest.current) {
        setSearching(false)
      }
    }
  }

  async function loadHistoryForSuggestion(
    suggestion: ItemSuggestion,
    level: LevelFilter = activeLevel
  ) {
    const requestId = ++historyRequest.current

    setSelectedItem(suggestion)
    setLoadingHistory(true)
    replaceHistory([])
    setStatusMessage('Loading order history...')

    try {
      const all: RawHistoryRow[] = []

      for (
        let offset = 0;
        ;
        offset += PAGE_SIZE
      ) {
        let request = supabase
          .from('order_items')
          .select(`
            id,
            order_id,
            line_no,
            item_no,
            item_name,
            qty_ordered,
            qty_received,
            complete,
            follow_up,
            back_order,
            comments,
            order:orders!inner (
              id,
              requisition_number,
              po_number,
              order_date,
              level
            )
          `)
          .order('id', { ascending: true })
          .range(
            offset,
            offset + PAGE_SIZE - 1
          )

        if (suggestion.item_no.trim()) {
          // Exact, case-insensitive code match.
          request = request.ilike(
            'item_no',
            escapeLike(suggestion.item_no.trim())
          )
        } else {
          request = request.ilike(
            'item_name',
            escapeLike(suggestion.item_name.trim())
          )
        }

        if (level !== 'both') {
          request = request.eq(
            'order.level',
            level
          )
        }

        const { data, error } = await request

        if (error) {
          throw new Error(error.message)
        }

        const page = (
          data ?? []
        ) as unknown as RawHistoryRow[]

        all.push(...page)

        if (page.length < PAGE_SIZE) {
          break
        }
      }

      if (requestId !== historyRequest.current) {
        return
      }

      const normalised =
        normaliseHistoryRows(all)

      replaceHistory(normalised)

      setStatusMessage(
        normalised.length
          ? `Showing ${normalised.length} order ` +
            `row${normalised.length === 1 ? '' : 's'}`
          : 'No requisition history for this code.'
      )
    } catch (error) {
      if (requestId !== historyRequest.current) {
        return
      }

      setStatusMessage(
        `Failed to load order history: ${
          error instanceof Error
            ? error.message
            : String(error)
        }`
      )
    } finally {
      if (requestId === historyRequest.current) {
        setLoadingHistory(false)
      }
    }
  }

  async function syncParentOrderComplete(
    orderId: string
  ) {
    const { data, error } = await supabase
      .from('order_items')
      .select('complete')
      .eq('order_id', orderId)

    if (error) throw new Error(error.message)

    const orderComplete =
      (data ?? []).length > 0 &&
      (data ?? []).every(
        (row) => row.complete === true
      )

    const { error: updateError } = await supabase
      .from('orders')
      .update({
        order_complete: orderComplete,
      })
      .eq('id', orderId)

    if (updateError) {
      throw new Error(updateError.message)
    }
  }

  async function saveSingleHistoryRow(
    row: HistoryRow
  ) {
    setStatusMessage(
      `Saving requisition ${
        row.order?.requisition_number ?? 'row'
      }...`
    )

    const { error } = await supabase
      .from('order_items')
      .update({
        qty_received: row.qty_received,
        complete: row.complete,
        follow_up: row.follow_up,
        back_order: row.back_order,
        comments: row.comments,
      })
      .eq('id', row.id)

    if (error) {
      setStatusMessage(
        `Save failed: ${error.message}`
      )
      return
    }

    try {
      await syncParentOrderComplete(row.order_id)
      temporaryStatus(
        `Saved ${row.item_name}`
      )
    } catch (error) {
      setStatusMessage(
        error instanceof Error
          ? `Item saved, but order status failed: ${error.message}`
          : 'Item saved, but order status failed'
      )
    }
  }

  function scheduleSave(
    row: HistoryRow,
    delay: number
  ) {
    if (autosaveTimers.current[row.id]) {
      clearTimeout(
        autosaveTimers.current[row.id]
      )
    }

    autosaveTimers.current[row.id] = setTimeout(
      () => {
        void saveSingleHistoryRow(row)
        delete autosaveTimers.current[row.id]
      },
      delay
    )
  }

  function updateHistory(
    rowId: string,
    update: (row: HistoryRow) => HistoryRow,
    delay: number
  ) {
    const next = historyRef.current.map(
      (row) =>
        row.id === rowId
          ? update(row)
          : row
    )

    replaceHistory(next)

    const changed = next.find(
      (row) => row.id === rowId
    )

    if (changed) {
      scheduleSave(changed, delay)
    }
  }

  function handleQtyReceivedChange(
    rowId: string,
    value: string
  ) {
    const parsed = Number(value)

    updateHistory(
      rowId,
      (row) => {
        const qty = Number.isFinite(parsed)
          ? parsed
          : 0

        const complete =
          qty >= row.qty_ordered

        return {
          ...row,
          qty_received: qty,
          complete,
          follow_up: complete
            ? false
            : row.follow_up,
        }
      },
      700
    )
  }

  function handleCompleteToggle(rowId: string) {
    updateHistory(
      rowId,
      (row) =>
        row.complete
          ? {
              ...row,
              complete: false,
            }
          : {
              ...row,
              qty_received: row.qty_ordered,
              complete: true,
              follow_up: false,
            },
      150
    )
  }

  function handleFollowUpToggle(rowId: string) {
    updateHistory(
      rowId,
      (row) => ({
        ...row,
        follow_up: !row.follow_up,
      }),
      150
    )
  }

  function handleBackOrderToggle(rowId: string) {
    updateHistory(
      rowId,
      (row) => ({
        ...row,
        back_order: !row.back_order,
      }),
      150
    )
  }

  function handleCommentsChange(
    rowId: string,
    value: string
  ) {
    updateHistory(
      rowId,
      (row) => ({
        ...row,
        comments: value,
      }),
      900
    )
  }

  function handleLevelChange(
    level: LevelFilter
  ) {
    setActiveLevel(level)

    if (selectedItem) {
      setSuggestions([])
      void loadHistoryForSuggestion(
        selectedItem,
        level
      )
    } else if (query.trim()) {
      void handleSearch(level)
    } else {
      setStatusMessage(
        'Type an item name or item code, then click Search'
      )
    }
  }

  function clearSearch() {
    ++searchRequest.current
    ++historyRequest.current

    setSearching(false)
    setLoadingHistory(false)

    setQuery('')
    setSuggestions([])
    setSelectedItem(null)
    replaceHistory([])

    setStatusMessage(
      'Type an item name or item code, then click Search'
    )
  }

  return (
    <main className="min-h-screen bg-white p-8 text-black">
      <div
        style={{
          border: '4px solid blue',
          padding: 12,
          marginBottom: 16,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
          backgroundColor: '#f3f4f6',
        }}
      >
        <Link
          href="/orders"
          style={{
            backgroundColor: 'black',
            color: 'white',
            border: '2px solid black',
            borderRadius: 8,
            padding: '10px 16px',
            fontWeight: 700,
            textDecoration: 'none',
            display: 'inline-block',
          }}
        >
          Back to Orders
        </Link>

        <div
          style={{
            fontWeight: 700,
            fontSize: 16,
          }}
        >
          Search Missing Item
        </div>
      </div>

      <h1 className="mb-6 text-2xl font-bold">
        Search Missing Item
      </h1>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <span className="mr-1 font-bold">
          Show level:
        </span>

        {([3, 5, 'both'] as const).map(
          (level) => {
            const isActive =
              activeLevel === level

            return (
              <button
                key={level}
                type="button"
                onClick={() =>
                  handleLevelChange(level)
                }
                aria-pressed={isActive}
                style={{
                  backgroundColor: isActive
                    ? '#facc15'
                    : '#ffffff',
                  color: '#111111',
                  border: '3px solid #111111',
                  borderRadius: 8,
                  padding: '10px 16px',
                  fontWeight: 800,
                  fontSize: 15,
                  cursor: 'pointer',
                  boxShadow: isActive
                    ? '0 2px 5px rgba(0,0,0,0.2)'
                    : 'none',
                }}
              >
                {isActive ? '✓ ' : ''}
                {level === 'both'
                  ? 'Both Levels'
                  : `L${level}`}
              </button>
            )
          }
        )}
      </div>

      <div
        className="mb-4 text-sm text-gray-700"
        role="status"
      >
        {statusMessage}
      </div>

      <form
        onSubmit={(event) => {
          event.preventDefault()
          void handleSearch()
        }}
        className="mb-6 flex flex-wrap items-center gap-3"
      >
        <input
          type="text"
          value={query}
          onChange={(event) =>
            setQuery(event.target.value)
          }
          placeholder="Search by item code or item name"
          className="w-full max-w-xl rounded border bg-white p-3 text-black"
        />

        <button
          type="submit"
          disabled={searching}
          style={{
            backgroundColor: '#2563eb',
            color: '#ffffff',
            border: '2px solid #1d4ed8',
            borderRadius: 8,
            padding: '10px 16px',
            fontWeight: 700,
            fontSize: 14,
            minWidth: 110,
            cursor: searching
              ? 'not-allowed'
              : 'pointer',
            opacity: searching ? 0.6 : 1,
          }}
        >
          {searching
            ? 'Searching...'
            : 'Search'}
        </button>

        <button
          type="button"
          onClick={clearSearch}
          className="rounded border bg-white px-4 py-2 text-black"
        >
          Clear
        </button>
      </form>

      {suggestions.length > 0 && (
        <div className="mb-8 rounded border bg-white p-4">
          <h2 className="mb-3 text-lg font-semibold">
            Matching Items — click the exact one
          </h2>

          <div className="grid gap-3">
            {suggestions.map((item) => {
              const key =
                `${item.item_no}|||${item.item_name}`

              const isSelected =
                selectedItem?.item_no === item.item_no &&
                selectedItem?.item_name === item.item_name

              return (
                <button
                  key={key}
                  type="button"
                  onClick={() =>
                    void loadHistoryForSuggestion(item)
                  }
                  style={{
                    backgroundColor: isSelected
                      ? '#dbeafe'
                      : '#ffffff',
                    border: isSelected
                      ? '2px solid #2563eb'
                      : '1px solid #d1d5db',
                    borderRadius: 8,
                    padding: '12px 14px',
                    fontWeight: 600,
                    textAlign: 'left',
                    color: '#111111',
                    cursor: 'pointer',
                  }}
                >
                  <div>
                    {item.item_name ||
                      'Unnamed item'}
                  </div>

                  <div
                    style={{
                      fontSize: 13,
                      color: '#4b5563',
                      marginTop: 4,
                    }}
                  >
                    Code: {item.item_no || '—'}
                  </div>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {selectedItem && (
        <div className="mb-4 rounded border bg-gray-50 p-4">
          <div className="font-semibold">
            Selected Item
          </div>

          <div className="mt-1">
            {selectedItem.item_name ||
              'Unnamed item'}
          </div>

          <div className="text-sm text-gray-600">
            Code: {selectedItem.item_no || '—'}
          </div>
        </div>
      )}

      {loadingHistory && (
        <div className="rounded border bg-white p-4">
          Loading order history...
        </div>
      )}

      {!loadingHistory && selectedItem && (
        <div className="overflow-x-auto rounded border bg-white">
          <table className="min-w-full border-collapse">
            <thead>
              <tr className="border-b bg-gray-100 text-left text-black">
                {[
                  'Req No.',
                  'Level',
                  'PO No.',
                  'Item',
                  'Code',
                  'Qty Ordered',
                  'Qty Received',
                  'Date Ordered',
                  'Complete',
                  'Follow Up',
                  'Back Order',
                  'Comments',
                  'Open Order',
                ].map((heading) => (
                  <th
                    key={heading}
                    className="p-3 font-semibold"
                  >
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody>
              {historyRows.map((row) => (
                <tr
                  key={row.id}
                  className="border-b align-top bg-white text-black even:bg-gray-50"
                >
                  <td className="p-3">
                    {row.order?.requisition_number ||
                      '—'}
                  </td>

                  <td className="p-3">
                    {row.order?.level === 3 ||
                    row.order?.level === 5
                      ? `L${row.order.level}`
                      : '—'}
                  </td>

                  <td className="p-3">
                    {row.order?.po_number || '—'}
                  </td>

                  <td className="p-3">
                    {row.item_name || '—'}
                  </td>

                  <td className="p-3">
                    {row.item_no || '—'}
                  </td>

                  <td className="p-3">
                    {formatQty(row.qty_ordered)}
                  </td>

                  <td className="p-3">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      className="w-24 rounded border bg-white p-2 text-black"
                      value={row.qty_received}
                      onChange={(event) =>
                        handleQtyReceivedChange(
                          row.id,
                          event.target.value
                        )
                      }
                    />
                  </td>

                  <td className="p-3">
                    {formatDate(
                      row.order?.order_date
                    )}
                  </td>

                  <td className="p-3">
                    <CheckButton
                      checked={row.complete}
                      label="Complete"
                      color="#16a34a"
                      border="#166534"
                      onClick={() =>
                        handleCompleteToggle(row.id)
                      }
                    />
                  </td>

                  <td className="p-3">
                    <CheckButton
                      checked={row.follow_up}
                      label="Follow Up"
                      color="#dc2626"
                      border="#991b1b"
                      onClick={() =>
                        handleFollowUpToggle(row.id)
                      }
                    />
                  </td>

                  <td className="p-3">
                    <CheckButton
                      checked={row.back_order}
                      label="Back Order"
                      color="#f97316"
                      border="#c2410c"
                      onClick={() =>
                        handleBackOrderToggle(row.id)
                      }
                    />
                  </td>

                  <td className="p-3">
                    <input
                      type="text"
                      className="w-72 rounded border bg-white p-2 text-black"
                      value={row.comments}
                      onChange={(event) =>
                        handleCommentsChange(
                          row.id,
                          event.target.value
                        )
                      }
                    />
                  </td>

                  <td className="p-3">
                    <Link
                      href={`/orders/${row.order_id}`}
                      className="underline"
                    >
                      Open
                    </Link>
                  </td>
                </tr>
              ))}

              {historyRows.length === 0 && (
                <tr>
                  <td
                    colSpan={13}
                    className="p-6 text-center text-gray-500"
                  >
                    No order history found for this item.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </main>
  )
}
