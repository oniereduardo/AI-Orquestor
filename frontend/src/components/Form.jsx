import { useEffect, useRef } from 'react'
import { useScrollLock } from '../lib/scroll'
import { useT } from '../lib/i18n'
import Icon, { Spinner } from './Icons'

// Piezas de formulario compartidas: ventana modal, campo con etiqueta, selector segmentado y estilos de entrada.

export const inputStyle = {
  width: '100%', padding: '7px 10px', borderRadius: 7, border: '1px solid var(--line)', background: 'var(--bg)',
  color: 'var(--fg)', outline: 'none', fontSize: 13, lineHeight: 1.45,
}

export function Modal({ title, kicker, onClose, children, footer, width = 620, label }) {
  const { L } = useT()
  const box = useRef(null)
  useScrollLock()
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    window.addEventListener('keydown', onKey, true)
    // Enfoca el primer campo al abrir.
    setTimeout(() => box.current?.querySelector('input:not([type=checkbox]), textarea, select')?.focus(), 30)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])
  return (
    <div className="fade" data-panel onMouseDown={(e) => e.target === e.currentTarget && onClose()} style={{ position: 'fixed', inset: 0, background: 'rgba(5,6,9,.55)', zIndex: 70, display: 'grid', placeItems: 'center', padding: 16 }}>
      <div ref={box} className="pop" role="dialog" aria-modal="true" aria-label={label ?? title} style={{ width: `min(${width}px, 100%)`, maxHeight: 'calc(100vh - 32px)', display: 'flex', flexDirection: 'column', background: 'var(--card)', border: '1px solid var(--line)', borderRadius: 14, overflow: 'hidden', boxShadow: '0 30px 80px rgba(0,0,0,.45)' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '14px 18px', borderBottom: '1px solid var(--line)' }}>
          <span style={{ display: 'flex', flexDirection: 'column', gap: 3, flex: 1, minWidth: 0 }}>
            {kicker && <span className="mono" style={{ fontSize: 10.5, color: 'var(--muted)', letterSpacing: '.06em', textTransform: 'uppercase' }}>{kicker}</span>}
            <span style={{ fontSize: 15, fontWeight: 600 }}>{title}</span>
          </span>
          <button type="button" className="hv" onClick={onClose} aria-label={L('Cerrar', 'Close')} style={{ width: 28, height: 28, borderRadius: 7, display: 'grid', placeItems: 'center', flex: 'none' }}><Icon name="close" size={14} stroke={2} /></button>
        </div>
        <div style={{ padding: 18, overflowY: 'auto', overscrollBehavior: 'contain', display: 'flex', flexDirection: 'column', gap: 14 }}>{children}</div>
        {footer && <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 18px', borderTop: '1px solid var(--line)', background: 'var(--elev)' }}>{footer}</div>}
      </div>
    </div>
  )
}

export function Field({ label, hint, children, error, style, group = false }) {
  const Tag = group ? 'div' : 'label'
  return (
    <Tag style={{ display: 'flex', flexDirection: 'column', gap: 5, minWidth: 0, ...style }}>
      <span style={{ fontSize: 12, fontWeight: 500 }}>{label}</span>
      {children}
      {error ? <span style={{ fontSize: 11.5, color: '#F05252' }}>{error}</span> : hint && <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>{hint}</span>}
    </Tag>
  )
}

export function Seg({ value, options, onChange, label }) {
  return (
    <div role="radiogroup" aria-label={label} style={{ display: 'flex', flexWrap: 'wrap', padding: 3, borderRadius: 8, background: 'var(--elev)', gap: 2 }}>
      {options.map(([v, l, c]) => (
        <button type="button" key={v} role="radio" aria-checked={value === v} className={`seg ${value === v ? 'on' : ''}`} onClick={() => onChange(v)}
          style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderRadius: 6, fontSize: 12, color: value === v ? 'var(--fg)' : 'var(--muted)' }}>
          {c && <span style={{ width: 7, height: 7, borderRadius: '50%', background: c }} />}{l}
        </button>
      ))}
    </div>
  )
}

export function Btn({ primary, danger, loading = false, disabled, className = '', children, style, ...rest }) {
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
  const variantStyle = primary
    ? { background: 'var(--acc)', color: 'var(--accfg)' }
    : danger
      ? { border: '1px solid rgba(240,82,82,.45)', color: '#F05252' }
      : { border: '1px solid var(--line)' }
  const cls = [primary ? 'btnp' : 'hv', loading ? 'is-loading' : '', className].filter(Boolean).join(' ')
  return (
    <button
      className={cls}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      style={{ ...base, ...variantStyle, ...style }}
      {...rest}
    >
      <span style={{ visibility: loading ? 'hidden' : 'visible', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
        {children}
      </span>
      {loading && (
        <span style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none' }}>
          <Spinner size={13} />
        </span>
      )}
    </button>
  )
}

export const tagsToList = (s) => [...new Set(String(s).split(',').map((x) => x.trim()).filter(Boolean))]
