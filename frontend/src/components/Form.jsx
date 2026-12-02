import { useCallback, useEffect, useRef, useState } from 'react'
import { useScrollLock } from '../lib/scroll'
import { usePresence, useReducedMotion, useShake } from '../lib/motion'
import { useT } from '../lib/i18n'
import Icon, { Spinner } from './Icons'

// Piezas de formulario compartidas: ventana modal, campo con etiqueta, selector segmentado y estilos de entrada.

export const inputStyle = {
  width: '100%', padding: '7px 10px', borderRadius: 7, border: '1px solid var(--line)', background: 'var(--bg)',
  color: 'var(--fg)', outline: 'none', fontSize: 13, lineHeight: 1.45,
}

export function Modal({ title, kicker, onClose, children, footer, width = 620, label }) {
  const { L } = useT()
  const reduced = useReducedMotion()
  const [alive, setAlive] = useState(true)
  const { state } = usePresence(alive, 200)
  const box = useRef(null)
  const prevFocus = useRef(typeof document !== 'undefined' ? document.activeElement : null)
  const closingRef = useRef(false)
  const timerRef = useRef(null)
  useScrollLock()

  const requestClose = useCallback(() => {
    if (closingRef.current) return
    closingRef.current = true
    if (reduced) {
      onClose?.()
      return
    }
    setAlive(false)
    timerRef.current = setTimeout(() => onClose?.(), 200)
  }, [onClose, reduced])

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); requestClose() } }
    window.addEventListener('keydown', onKey, true)
    // Enfoca el primer campo al abrir y devuelve el foco al elemento previo al cerrar.
    const focusTimer = setTimeout(() => box.current?.querySelector('input:not([type=checkbox]), textarea, select')?.focus(), 30)
    const prev = prevFocus.current
    return () => {
      window.removeEventListener('keydown', onKey, true)
      clearTimeout(focusTimer)
      clearTimeout(timerRef.current)
      if (prev && typeof prev.focus === 'function' && document.contains(prev)) {
        try { prev.focus() } catch { /* ignore */ }
      }
    }
  }, [requestClose])

  return (
    <div
      className="modal-backdrop"
      data-panel
      data-state={state}
      onMouseDown={(e) => e.target === e.currentTarget && requestClose()}
      style={{ position: 'fixed', inset: 0, background: 'rgba(5,6,9,.52)', zIndex: 70, display: 'grid', placeItems: 'center', padding: 16 }}
    >
      <div
        ref={box}
        className="modal-panel glass-strong"
        data-state={state}
        role="dialog"
        aria-modal="true"
        aria-label={label ?? title}
        style={{ width: `min(${width}px, 100%)`, maxHeight: 'calc(100vh - 32px)', display: 'flex', flexDirection: 'column', borderRadius: 14, overflow: 'hidden' }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '14px 18px', borderBottom: '1px solid var(--line)' }}>
          <span style={{ display: 'flex', flexDirection: 'column', gap: 3, flex: 1, minWidth: 0 }}>
            {kicker && <span className="mono" style={{ fontSize: 10.5, color: 'var(--muted)', letterSpacing: '.06em', textTransform: 'uppercase' }}>{kicker}</span>}
            <span style={{ fontSize: 15, fontWeight: 600 }}>{title}</span>
          </span>
          <button type="button" className="hv" onClick={requestClose} aria-label={L('Cerrar', 'Close')} style={{ width: 28, height: 28, borderRadius: 7, display: 'grid', placeItems: 'center', flex: 'none' }}><Icon name="close" size={14} stroke={2} /></button>
        </div>
        <div className="scroll-shadows" style={{ padding: 18, overflowY: 'auto', overscrollBehavior: 'contain', display: 'flex', flexDirection: 'column', gap: 14 }}>{children}</div>
        {footer && <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 18px', borderTop: '1px solid var(--line)', background: 'color-mix(in srgb, var(--elev) 65%, transparent)' }}>{footer}</div>}
      </div>
    </div>
  )
}

export function Field({ label, hint, children, error, errorKey = 0, style, group = false }) {
  const Tag = group ? 'div' : 'label'
  const shake = useShake(error, errorKey)
  const cls = [error ? 'field-invalid' : '', shake].filter(Boolean).join(' ')
  return (
    <Tag className={cls || undefined} style={{ display: 'flex', flexDirection: 'column', gap: 5, minWidth: 0, ...style }}>
      <span style={{ fontSize: 12, fontWeight: 500 }}>{label}</span>
      {children}
      {error ? <span className="field-err" role="alert" style={{ fontSize: 11.5, color: 'var(--bad)' }}>{error}</span> : hint && <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>{hint}</span>}
    </Tag>
  )
}

export function Seg({ value, options, onChange, label }) {
  const groupRef = useRef(null)
  const btnRefs = useRef({})
  const [pill, setPill] = useState(null)

  const measure = useCallback(() => {
    const el = btnRefs.current[value]
    if (!el || !groupRef.current) return
    setPill({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight })
  }, [value])

  useEffect(() => {
    measure()
    if (typeof ResizeObserver === 'undefined' || !groupRef.current) return undefined
    const ro = new ResizeObserver(measure)
    ro.observe(groupRef.current)
    return () => ro.disconnect()
  }, [measure, options.length])

  return (
    <div
      ref={groupRef}
      role="radiogroup"
      aria-label={label}
      className={`seg-group ${pill ? 'has-pill' : ''}`}
      style={{ display: 'flex', flexWrap: 'wrap', padding: 3, borderRadius: 8, background: 'var(--elev)', gap: 2 }}
    >
      {pill && (
        <span
          className="seg-pill glass-pill"
          aria-hidden="true"
          style={{ width: pill.w, height: pill.h, transform: `translate3d(${pill.x}px, ${pill.y}px, 0)` }}
        />
      )}
      {options.map(([v, l, c]) => (
        <button
          ref={(el) => { if (el) btnRefs.current[v] = el; else delete btnRefs.current[v] }}
          type="button"
          key={v}
          role="radio"
          aria-checked={value === v}
          className={`seg ${value === v ? 'on' : ''}`}
          onClick={() => onChange(v)}
          style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderRadius: 6, fontSize: 12, color: value === v ? 'var(--fg)' : 'var(--muted)' }}
        >
          {c && <span style={{ width: 7, height: 7, borderRadius: '50%', background: c }} />}{l}
        </button>
      ))}
    </div>
  )
}

export function Btn({ primary, danger, loading = false, success = false, disabled, className = '', children, style, ...rest }) {
  const base = {
    position: 'relative',
    padding: '7px 14px',
    borderRadius: 7,
    fontWeight: 500,
    fontSize: 13,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  }
  const variantStyle = success
    ? { background: 'var(--ok)', color: '#0B0D11', border: '1px solid transparent' }
    : primary
      ? { background: 'var(--acc)', color: 'var(--accfg)' }
      : danger
        ? { border: '1px solid rgba(240,82,82,.45)', color: '#F05252' }
        : { border: '1px solid var(--line)' }
  const hideLabel = loading || success
  const cls = [primary || success ? 'btnp' : 'hv', loading ? 'is-loading' : '', className].filter(Boolean).join(' ')
  return (
    <button
      className={cls}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      style={{ ...base, ...variantStyle, ...style }}
      {...rest}
    >
      <span style={{ visibility: hideLabel ? 'hidden' : 'visible', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
        {children}
      </span>
      {loading && (
        <span style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none' }}>
          <Spinner size={13} />
        </span>
      )}
      {!loading && success && (
        <span className="btn-check-morph" aria-hidden="true" style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none' }}>
          <Icon name="check" size={14} stroke={2.4} />
        </span>
      )}
    </button>
  )
}

export const tagsToList = (s) => [...new Set(String(s).split(',').map((x) => x.trim()).filter(Boolean))]
