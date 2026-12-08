import { Fragment, useState } from 'react'

export function ListPagination({ total, size, page, label, onPageChange }) {
  const last = Math.ceil(total / size)
  if (last <= 1) return null
  const start = (page - 1) * size
  const buttons = [...new Set([1, page - 1, page, page + 1, last])]
    .filter(n => n >= 1 && n <= last).sort((a, b) => a - b)
  return <nav className="list-pager" aria-label={label + ' 페이지'}>
    <span className="list-pager-range" aria-live="polite">{start + 1}–{Math.min(start + size, total)} / {total}건</span>
    <div className="list-pager-controls">
      <button type="button" onClick={() => onPageChange(page - 1)} disabled={page === 1}>이전</button>
      {buttons.map((n, i) => <Fragment key={n}>
        {i > 0 && n - buttons[i - 1] > 1 && <span aria-hidden="true">…</span>}
        <button type="button" aria-label={n + '페이지'} aria-current={page === n ? 'page' : undefined} onClick={() => onPageChange(n)}>{n}</button>
      </Fragment>)}
      <button type="button" onClick={() => onPageChange(page + 1)} disabled={page === last}>다음</button>
    </div>
  </nav>
}

export default function PagedList({ items = [], label, size = 8, selectedIndex = -1, children }) {
  const last = Math.max(1, Math.ceil(items.length / size))
  const selectedPage = Math.max(1, Math.floor(selectedIndex / size) + 1)
  const [choice, setChoice] = useState(null)
  const page = Math.min(last, choice?.anchor === selectedPage ? choice.page : selectedPage)
  const start = (page - 1) * size
  return <>
    {children(items.slice(start, start + size), start)}
    <ListPagination total={items.length} size={size} page={page} label={label}
      onPageChange={n => setChoice({ anchor: selectedPage, page: n })} />
  </>
}
