import { useEffect, useMemo, useState } from 'react'
import { api } from '../lib/api'
import { useData, useToast } from '../lib/live'
import { ago, home, tint } from '../lib/util'
import { useT } from '../lib/i18n'
import { buildMonthlyDraftPrompt } from '../lib/monthlyPrompt'
import Icon from '../components/Icons'
import Markdown from '../components/Markdown'
import { ErrorLine } from '../components/Shared'
import { ResizeHandle, usePanelWidth } from '../components/Resizable'
import ArtifactEditor from '../components/ArtifactEditor'
import BasecampModal from '../components/BasecampModal'
import { useConfirm } from '../components/Confirm'
import InfoNote from '../components/InfoNote'

const GENERAL = { id: 'general', short: 'General', name: 'General', color: '#8B93A1' }
export const AK = {
  plan: ['Plan técnico', 'Technical plan', '#8B93A1'],
  qa: ['Reporte QA', 'QA report', '#D29922'],
  release: ['Notas de versión', 'Release notes', '#2FB67C'],
  monthly: ['Reporte mensual', 'Monthly report', '#7C7CF0'],
  map: ['Mapa del proyecto', 'Project map', '#4CB8C4'],
  contract: ['Contrato API', 'API contract', '#4C8DFF'],
  adr: ['Decisión (ADR)', 'Decision (ADR)', '#E06C9F'],
}
const kindOf = (t, en) => {
  const hit = AK[t]
  if (hit) return [en ? hit[1] : hit[0], hit[2]]
  return [t ? t[0].toUpperCase() + t.slice(1) : (en ? 'Document' : 'Documento'), '#6A717E']
}
const DownArrow = ({ color = 'currentColor', size = 11 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>
)
const Spin = ({ s = 10 }) => <span className="spin" style={{ width: s, height: s, borderRadius: '50%', border: '2px solid currentColor', borderTopColor: 'transparent', display: 'inline-block' }} />

export default function Artifacts({ project, projects, byId, arg, go, setCrumb }) {
  const { lang, en, L } = useT()
  const toast = useToast()
  const { data, error } = useData('/api/artifacts', ['artifact'])
  const [q, setQ] = useState('')
  const [kind, setKind] = useState('all')
  const [busy, setBusy] = useState(null)
  const [editor, setEditor] = useState(null)
  const [bc, setBc] = useState(null)
  // Vista previa cerrada: la lista ocupa todo el ancho y no se abre ningún artefacto hasta elegir uno.
  const [closed, setClosed] = useState(false)
  useEffect(() => { if (arg) setClosed(false) }, [arg])
  const closePreview = () => { setClosed(true); if (arg) go('artifacts') }
  const confirm = useConfirm()
  const remove = async (a) => {
    const ok = await confirm({
      always: true, danger: true, ok: L('Mover a la papelera', 'Move to trash'),
      title: L(`¿Mover «${a.title}» a la papelera?`, `Move “${a.title}” to trash?`),
      detail: L('Se guardará 30 días. Podrás restaurarlo desde Ajustes › Papelera.', 'It will be kept for 30 days. You can restore it in Settings › Trash.'),
      prefix: '✕', command: a.name,
    })
    if (!ok) return
    try { await api.del(`/api/artifacts/${a.project_id}/${encodeURIComponent(a.name)}`); toast(L('Artefacto eliminado', 'Artifact deleted'), L('movido a la papelera', 'moved to trash')); go('artifacts') } catch (e) { toast(L('No se pudo eliminar', 'Could not delete'), e.message, true) }
  }
  const panel = usePanelWidth('artifact-preview', { initial: 560, min: 360, max: () => window.innerWidth - 240 - 360 })
  useEffect(() => { setCrumb(`artifacts / ${project === 'all' ? L('todos', 'all') : project}`) }, [project, setCrumb, en]) // eslint-disable-line react-hooks/exhaustive-deps

  const projOf = (id) => (id === 'general' ? GENERAL : byId[id] ?? { short: id, name: id, color: '#8B93A1' })
  const pool = useMemo(() => (data ?? []).filter((a) => (a.project_id === 'general' || byId[a.project_id]) && (project === 'all' || a.project_id === project || a.project_id === 'general')), [data, byId, project])
  const kinds = useMemo(() => [...new Set(pool.map((a) => a.type))].sort((a, b) => Object.keys(AK).indexOf(a) - Object.keys(AK).indexOf(b)), [pool])
  const list = pool.filter((a) => (kind === 'all' || a.type === kind) && (!q || `${a.title} ${a.task} ${a.path} ${a.tags.join(' ')}`.toLowerCase().includes(q.trim().toLowerCase())))
  const showPreview = !(closed && !arg)
  const selKey = arg || (showPreview && list[0] ? `${list[0].project_id}/${list[0].name}` : null)
  const sel = showPreview ? (list.find((a) => `${a.project_id}/${a.name}` === selKey) ?? (arg ? null : list[0])) : null
  useEffect(() => {
    if (!showPreview) return undefined
    const onKey = (e) => { if (e.key === 'Escape' && !document.querySelector('[role=dialog][aria-modal=true], [role=alertdialog]')) closePreview() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }) // eslint-disable-line react-hooks/exhaustive-deps
  const examples = pool.filter((a) => a.tags.includes('ejemplo')).length

  const exportArt = async (a, format) => {
    if (busy) return
    setBusy(`${a.project_id}/${a.name}:${format}`)
    try {
      const r = await api.post(`/api/artifacts/${a.project_id}/${encodeURIComponent(a.name)}/export`, { format })
      toast(L(`${r.path.split('/').pop()} descargado`, `${r.path.split('/').pop()} downloaded`), `${format === 'pdf' ? 'PDF' : 'Word · DOCX'} · ${home(r.path)}`)
    } catch (e) { toast(L('No se pudo exportar', 'Export failed'), e.message, true) } finally { setBusy(null) }
  }
  const isBusy = (a, f) => busy === `${a.project_id}/${a.name}:${f}`

  const modals = <>
    {editor && <ArtifactEditor artifact={editor.artifact} projects={projects} defaultProject={project !== 'all' ? project : 'general'} onClose={() => setEditor(null)} onSaved={(a) => go('artifacts', `${a.project_id}/${a.name}`)} />}
    {bc && <BasecampModal artifact={bc} onClose={() => setBc(null)} />}
  </>
  if (data && !pool.length) return <><EmptyArtifacts project={project} byId={byId} go={go} toast={toast} onNew={() => setEditor({})} />{modals}</>

  return (
    <section className="fill-view split-view" style={{ display: 'flex', minHeight: 0 }}>
      <div style={{ flex: '1 1 360px', minWidth: 360, height: '100%', display: 'flex', flexDirection: 'column', borderRight: '1px solid var(--line)', minHeight: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 20px', borderBottom: '1px solid var(--line)', flexWrap: 'wrap' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0 10px', height: 32, borderRadius: 8, border: '1px solid var(--line)', background: 'var(--card)', flex: '1 1 220px', maxWidth: 320 }}>
            <Icon name="search" size={14} stroke={2} style={{ color: 'var(--muted)' }} />
            <span className="sr-only">{L('Buscar artefactos', 'Search artifacts')}</span>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={L('Buscar por título, tarea o ruta…', 'Search by title, task, or path…')} style={{ flex: 1, border: 0, outline: 'none', background: 'transparent', height: '100%' }} />
          </label>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {[['all', L('Todos', 'All')], ...kinds.map((k) => [k, kindOf(k, en)[0]])].map(([k, l]) => (
              <button key={k} className={`pill ${kind === k ? 'on' : ''}`} onClick={() => setKind(k)} style={{ padding: '4px 10px', borderRadius: 999, border: '1px solid var(--line)', color: 'var(--muted)', fontSize: 11.5 }}>{l}</button>
            ))}
          </div>
          <button className="btnp" onClick={() => setEditor({})} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '5px 11px', borderRadius: 7, background: 'var(--acc)', color: 'var(--accfg)', fontWeight: 500, fontSize: 12, marginLeft: 'auto' }}><Icon name="plus" size={12} stroke={2.2} />{L('Nuevo', 'New')}</button>
          {examples > 0 && <button className="hv" onClick={async () => { const r = await api.del('/api/artifacts/seed-examples'); toast(L(`${r.deleted} artefactos de ejemplo eliminados`, `${r.deleted} sample artifacts removed`), 'DELETE /api/artifacts/seed-examples') }} style={{ padding: '3px 9px', borderRadius: 999, border: '1px dashed var(--line)', fontSize: 11, color: 'var(--muted)' }}>{L('Quitar ejemplos', 'Remove samples')}</button>}
          <span className="mono" style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--muted)' }}>{L(`${list.length} de ${pool.length} artefactos`, `${list.length} of ${pool.length} artifacts`)}</span>
        </div>
        <div style={{ flex: 1, overflowY: 'auto' }}>
          {error && <div style={{ padding: 16 }}><ErrorLine text={error} /></div>}
          {!data && Array.from({ length: 8 }).map((_, i) => <div key={i} className="skel" style={{ height: 50, margin: '8px 16px' }} />)}
          {list.map((a) => {
            const p = projOf(a.project_id)
            const k = kindOf(a.type, en)
            const on = sel && `${sel.project_id}/${sel.name}` === `${a.project_id}/${a.name}`
            return (
              <div key={a.path} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0 12px 0 0', borderBottom: '1px solid var(--line)', background: on ? 'var(--elev)' : 'transparent', boxShadow: `inset 2px 0 0 ${on ? 'var(--acc)' : 'transparent'}` }}>
                <button className="hv" onClick={() => go('artifacts', `${a.project_id}/${a.name}`)} aria-current={on || undefined} style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 12, padding: '11px 8px 11px 20px', textAlign: 'left', background: 'transparent' }}>
                  <span aria-hidden="true" style={{ width: 30, height: 36, borderRadius: 5, border: '1px solid var(--line)', background: 'var(--bg)', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', padding: 4, gap: 2, flex: 'none' }}>
                    <span style={{ height: 2, borderRadius: 1, background: 'var(--line)' }} /><span style={{ height: 2, width: '70%', borderRadius: 1, background: 'var(--line)' }} /><span style={{ height: 3, borderRadius: 1, background: k[1] }} />
                  </span>
                  <span style={{ display: 'flex', flexDirection: 'column', gap: 3, flex: 1, minWidth: 0 }}>
                    <span className="trunc" style={{ fontWeight: 500 }}>{a.title}</span>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      <span className="mono" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 10.5, flex: 'none' }}><span style={{ width: 6, height: 6, borderRadius: '50%', background: p.color }} />{p.short}</span>
                      <span className="mono" style={{ fontSize: 10.5, padding: '0 6px', borderRadius: 4, border: '1px solid var(--line)', color: 'var(--muted)', flex: 'none' }}>{k[0]}</span>
                      <span className="mono trunc" style={{ fontSize: 10.5, color: 'var(--muted)' }}>{a.task ? `${a.task} · ` : ''}{ago(a.updated, Date.now(), lang)}</span>
                    </span>
                  </span>
                </button>
                <button className="hv" onClick={() => exportArt(a, 'pdf')} aria-label={L(`Descargar ${a.title} en PDF`, `Download ${a.title} as PDF`)} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '5px 8px', borderRadius: 6, border: '1px solid var(--line)', fontSize: 11, flex: 'none' }}>
                  {isBusy(a, 'pdf') ? <Spin /> : <DownArrow color="#F05252" />}PDF
                </button>
                <button className="hv" onClick={() => exportArt(a, 'docx')} aria-label={L(`Descargar ${a.title} en Word`, `Download ${a.title} as Word`)} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '5px 8px', borderRadius: 6, border: '1px solid var(--line)', fontSize: 11, flex: 'none' }}>
                  {isBusy(a, 'docx') ? <Spin /> : <DownArrow color="#4C8DFF" />}Word
                </button>
              </div>
            )
          })}
          {data && !list.length && (
            <div style={{ padding: '56px 24px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, textAlign: 'center' }}>
              <span style={{ width: 40, height: 40, borderRadius: 10, display: 'grid', placeItems: 'center', background: 'var(--elev)', color: 'var(--muted)' }}><Icon name="search" size={18} stroke={2} /></span>
              <span style={{ fontWeight: 600, fontSize: 14 }}>{L('Ningún artefacto coincide', 'No matching artifacts')}</span>
              <span className="mono" style={{ fontSize: 11.5, color: 'var(--muted)' }}>{q ? `“${q}”` : L('sin texto', 'no query')} · {L('tipo', 'type')}: {kind === 'all' ? L('todos', 'all') : kindOf(kind, en)[0]}</span>
              <button className="hv" onClick={() => { setQ(''); setKind('all') }} style={{ marginTop: 4, padding: '6px 12px', borderRadius: 7, border: '1px solid var(--line)' }}>{L('Limpiar filtros', 'Clear filters')}</button>
            </div>
          )}
        </div>
      </div>

      {showPreview && <div className="resizable-col" style={{ flex: 'none', width: panel.width, minWidth: 0, height: '100%', display: 'flex', flexDirection: 'column', background: 'var(--card)', minHeight: 0, position: 'relative' }}>
        <ResizeHandle panel={panel} label={L('Cambiar el ancho de la vista previa', 'Resize preview panel')} />
        {sel ? <Preview key={sel.path} a={sel} p={projOf(sel.project_id)} go={go} toast={toast} exportArt={exportArt} isBusy={isBusy} onEdit={() => setEditor({ artifact: sel })} onDelete={() => remove(sel)} onBasecamp={() => setBc(sel)} onClose={closePreview} /> : (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, padding: 32, background: 'var(--elev)', textAlign: 'center' }}>
            <div aria-hidden="true" style={{ width: 120, height: 160, borderRadius: 4, border: '1.5px dashed var(--line)', background: 'var(--card)', padding: '18px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <span style={{ height: 5, width: '60%', borderRadius: 3, background: 'var(--line)' }} /><span style={{ height: 3, borderRadius: 2, background: 'var(--line)' }} /><span style={{ height: 3, borderRadius: 2, background: 'var(--line)' }} /><span style={{ height: 3, width: '70%', borderRadius: 2, background: 'var(--line)' }} />
            </div>
            <span style={{ fontWeight: 500 }}>{L('Sin vista previa', 'No preview')}</span>
            <span style={{ fontSize: 12, color: 'var(--muted)', maxWidth: 260 }}>{L('Selecciona un artefacto de la lista para ver cómo quedará al exportarlo.', 'Select an artifact from the list to preview how it will look when exported.')}</span>
          </div>
        )}
      </div>}
      {modals}
    </section>
  )
}

function Preview({ a, p, go, toast, exportArt, isBusy, onEdit, onDelete, onBasecamp, onClose }) {
  const { lang, en, L } = useT()
  const { data: full } = useData(`/api/artifacts/${a.project_id}/${encodeURIComponent(a.name)}`, ['artifact.updated'])
  const [asking, setAsking] = useState(false)
  const k = kindOf(a.type, en)
  const content = full?.content ?? ''
  const pages = Math.max(1, Math.round(content.length / 1600))
  const requestDraft = async () => {
    if (asking) return
    setAsking(true)
    try {
      await api.post('/api/messages', {
        recipient: 'Claude Code',
        sender: 'Usuario',
        kind: 'comment',
        project_id: a.project_id === 'general' ? null : a.project_id,
        body: buildMonthlyDraftPrompt(a),
      })
      toast(L('Redacción pedida a Claude Code', 'Draft requested from Claude Code'), L('enviado a su buzón', 'sent to its inbox'))
    } catch (e) { toast(L('No se pudo enviar la petición', 'Could not send request'), e.message, true) } finally { setAsking(false) }
  }
  return (
    <>
      <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--line)', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>{a.name}</span>
          <span className="mono" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 10.5, padding: '2px 7px', borderRadius: 5, background: tint(p.color, 0.14) }}><span style={{ width: 6, height: 6, borderRadius: '50%', background: p.color }} />{p.short}</span>
          <span className="mono" style={{ fontSize: 10.5, padding: '2px 7px', borderRadius: 5, border: '1px solid var(--line)', color: k[1] }}>{k[0]}</span>
          {a.task && <button className="hv mono" onClick={() => (a.task_id ? go('tasks', String(a.task_id)) : null)} style={{ fontSize: 10.5, padding: '2px 7px', borderRadius: 5, border: '1px solid var(--line)', color: 'var(--acc)' }}>{a.task} ↗</button>}
          <button type="button" className="hv" onClick={onClose} aria-label={L('Cerrar la vista previa', 'Close preview')} title={L('Cerrar (Esc)', 'Close (Esc)')}
            style={{ marginLeft: 'auto', width: 30, height: 30, borderRadius: 7, display: 'grid', placeItems: 'center', flex: 'none' }}><Icon name="close" size={15} stroke={2} /></button>
        </div>
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, lineHeight: 1.35 }}>{a.title}</h2>
        <div className="mono" style={{ display: 'flex', gap: 14, fontSize: 11, color: 'var(--muted)', flexWrap: 'wrap', minWidth: 0 }}>
          <span>{L('generado', 'generated')} {ago(a.created, Date.now(), lang)}{a.author ? ` · ${a.author}` : ''}</span><span>≈ {pages} {L('pág. A4', 'A4 pg.')}</span><span className="trunc" title={a.path}>{home(a.path)}</span>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btnp" onClick={() => exportArt(a, 'pdf')} style={{ display: 'inline-flex', alignItems: 'center', gap: 7, padding: '7px 13px', borderRadius: 7, background: 'var(--acc)', color: 'var(--accfg)', fontWeight: 500 }}>
            {isBusy(a, 'pdf') ? <Spin s={11} /> : <DownArrow size={13} />}{L('Descargar PDF', 'Download PDF')}
          </button>
          <button className="hv" onClick={() => exportArt(a, 'docx')} style={{ display: 'inline-flex', alignItems: 'center', gap: 7, padding: '7px 13px', borderRadius: 7, border: '1px solid var(--line)', fontWeight: 500 }}>
            {isBusy(a, 'docx') ? <Spin s={11} /> : <DownArrow size={13} />}{L('Descargar Word', 'Download Word')}
          </button>
          <button className="hv" onClick={onEdit} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 11px', borderRadius: 7, border: '1px solid var(--line)' }}><Icon name="edit" size={13} />{L('Editar', 'Edit')}</button>
          {a.type === 'monthly' && (
            <button className="hv" onClick={requestDraft} disabled={asking} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 11px', borderRadius: 7, border: '1px solid var(--line)' }}>
              {asking ? <Spin s={11} /> : <Icon name="spark" size={13} />}{asking ? L('Enviando…', 'Sending…') : L('Pedir redacción a Claude Code', 'Ask Claude Code to draft')}
            </button>
          )}
          {a.type === 'monthly' && <button className="hv" onClick={onBasecamp} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 11px', borderRadius: 7, border: '1px solid var(--line)' }}><Icon name="send" size={13} />{L('Publicar en Basecamp', 'Publish to Basecamp')}</button>}
          <button className="hv" onClick={() => { try { navigator.clipboard.writeText(full?.raw ?? content) } catch { /* */ } toast(L('Markdown copiado', 'Markdown copied'), a.name) }} style={{ padding: '7px 11px', borderRadius: 7, color: 'var(--muted)' }}>{L('Copiar .md', 'Copy .md')}</button>
          <button className="hv" onClick={onDelete} aria-label={L('Eliminar artefacto', 'Delete artifact')} title={L('Eliminar', 'Delete')} style={{ marginLeft: 'auto', padding: '7px 9px', borderRadius: 7, color: '#F05252' }}><Icon name="trash" size={14} /></button>
        </div>
      </div>
      <div style={{ flex: 1, overflowY: 'auto', padding: 22, background: 'var(--elev)' }}>
        <div className="paper" style={{ maxWidth: 560, margin: '0 auto', background: '#FFFFFF', borderRadius: 4, boxShadow: '0 1px 2px rgba(0,0,0,.2), 0 12px 40px rgba(0,0,0,.25)', padding: '44px 48px 56px' }}>
          <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 9.5, color: '#6A717E', borderBottom: '1px solid #E3E6EB', paddingBottom: 10, marginBottom: 22 }}>
            <span>{p.short} · {k[0]}</span><span className="trunc">{a.name}</span>
          </div>
          {full ? <Markdown source={content} onCopy={() => toast(L('Bloque copiado', 'Snippet copied'), L('portapapeles', 'clipboard'))} />
            : Array.from({ length: 8 }).map((_, i) => <div key={i} style={{ height: 12, marginBottom: 12, width: `${95 - (i % 4) * 12}%`, background: '#F1F3F6', borderRadius: 4 }} />)}
        </div>
        <p className="mono" style={{ margin: '14px 0 0', textAlign: 'center', fontSize: 10.5, color: 'var(--muted)' }}>{L('Vista previa del documento exportado · A4 · márgenes 2,5 cm', 'Exported document preview · A4 · 2.5 cm margins')}</p>
      </div>
    </>
  )
}

function EmptyArtifacts({ project, byId, go, toast, onNew }) {
  const { L } = useT()
  const [busy, setBusy] = useState(false)
  const name = project === 'all' ? null : byId[project]?.name
  const sources = [
    { when: L('AL REGISTRAR UN PLAN', 'WHEN SAVING A PLAN'), kind: L('Plan técnico', 'Technical plan'), c: AK.plan[2], desc: L('El plan que el agente envía con orch plan queda guardado como documento.', 'Plans submitted via orch plan are saved here as documents.'), go: () => go('tasks') },
    { when: L('AL ENVIAR TESTS', 'WHEN REPORTING TESTS'), kind: L('Reporte QA', 'QA report'), c: AK.qa[2], desc: L('Resultado de los tests, ejecuciones y salida de la última, con orch test.', 'Test run results and latest output sent with orch test.'), go: () => go('tasks') },
    { when: L('DESDE ACCIONES', 'FROM ACTIONS'), kind: L('Reporte mensual · PROJECT_MAP', 'Monthly report · PROJECT_MAP'), c: AK.monthly[2], desc: L('Ejecuta monthly-report o project-map y el resultado aparece aquí.', 'Run monthly-report or project-map and the output appears here.'), go: () => go('actions') },
  ]
  const seed = async () => {
    setBusy(true)
    try { const r = await api.post('/api/artifacts/seed-examples', { project_id: project === 'all' ? 'general' : project }); toast(L(`${r.created.length} artefactos cargados`, `${r.created.length} sample artifacts loaded`), L('datos de ejemplo · etiqueta «ejemplo»', 'sample data · tag “ejemplo”')) }
    catch (e) { toast(L('No se pudieron cargar', 'Could not load samples'), e.message, true) } finally { setBusy(false) }
  }
  return (
    <section className="fill-view" style={{ padding: '20px 20px 48px', display: 'flex', justifyContent: 'center', overflowY: 'auto' }}>
      <div style={{ width: '100%', maxWidth: 820, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 26, paddingTop: 40, textAlign: 'center' }}>
        <div aria-hidden="true" style={{ position: 'relative', width: 150, height: 128 }}>
          <div style={{ position: 'absolute', left: 6, top: 18, width: 86, height: 108, borderRadius: 6, border: '1.5px dashed var(--line)', background: 'var(--card)', transform: 'rotate(-8deg)' }} />
          <div style={{ position: 'absolute', left: 58, top: 16, width: 86, height: 108, borderRadius: 6, border: '1.5px dashed var(--line)', background: 'var(--card)', transform: 'rotate(7deg)' }} />
          <div style={{ position: 'absolute', left: 32, top: 4, width: 86, height: 112, borderRadius: 6, border: '1px solid var(--line)', background: 'var(--card)', padding: '14px 12px', display: 'flex', flexDirection: 'column', gap: 7, boxShadow: '0 14px 30px rgba(0,0,0,.25)' }}>
            <span style={{ height: 5, width: '70%', borderRadius: 3, background: 'var(--subtle)', opacity: 0.6 }} />
            <span style={{ height: 3, borderRadius: 2, background: 'var(--line)' }} /><span style={{ height: 3, borderRadius: 2, background: 'var(--line)' }} /><span style={{ height: 3, width: '80%', borderRadius: 2, background: 'var(--line)' }} />
            <span style={{ marginTop: 'auto', display: 'flex', gap: 4 }}><span style={{ flex: 1, height: 4, borderRadius: 2, background: '#8B93A1' }} /><span style={{ flex: 1, height: 4, borderRadius: 2, background: '#D29922' }} /><span style={{ flex: 1, height: 4, borderRadius: 2, background: '#2FB67C' }} /></span>
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxWidth: 560 }}>
          <h2 style={{ margin: 0, fontSize: 20, fontWeight: 600, letterSpacing: '-.015em' }}>{name ? L(`${name} aún no tiene artefactos`, `${name} has no artifacts yet`) : L('Aún no hay artefactos', 'No artifacts yet')}</h2>
          <p style={{ margin: 0, color: 'var(--muted)', lineHeight: 1.6 }}>{L('Los artefactos son los documentos que produce el agente: planes técnicos, reportes de QA, notas de versión, mapas del proyecto. Aparecen aquí en cuanto una tarea cierra una fase o ejecutas una acción, listos para descargar en PDF o Word.', 'Artifacts are documents produced by agents: technical plans, QA reports, release notes, and project maps. They appear here automatically, ready to export to PDF or Word.')}</p>
        </div>
        <div style={{ width: '100%', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10, textAlign: 'left' }}>
          {sources.map((s) => (
            <button key={s.kind} className="card hv" onClick={s.go} style={{ background: 'var(--card)', border: '1px solid var(--line)', borderRadius: 10, padding: 14, display: 'flex', flexDirection: 'column', gap: 8, textAlign: 'left' }}>
              <span className="mono" style={{ fontSize: 10.5, color: 'var(--muted)', letterSpacing: '.04em' }}>{s.when}</span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}><span style={{ width: 8, height: 8, borderRadius: 2, background: s.c }} />{s.kind}</span>
              <span style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.5 }}>{s.desc}</span>
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
          <button className="btnp" onClick={() => go('actions')} style={{ display: 'inline-flex', alignItems: 'center', gap: 7, padding: '8px 15px', borderRadius: 8, background: 'var(--acc)', color: 'var(--accfg)', fontWeight: 500 }}><Icon name="bolt" size={13} stroke={2.2} />{L('Generar desde Acciones', 'Generate from Actions')}</button>
          <button className="hv" onClick={onNew} style={{ padding: '8px 15px', borderRadius: 8, border: '1px solid var(--line)' }}>{L('Escribir uno', 'Write one')}</button>
          <button className="hv" onClick={seed} disabled={busy} style={{ padding: '8px 15px', borderRadius: 8, border: '1px solid var(--line)', opacity: 1 }}>{busy ? L('Cargando…', 'Loading…') : L('Cargar artefactos de ejemplo', 'Load sample artifacts')}</button>
        </div>
        <InfoNote compact style={{ textAlign: 'left' }}
          items={[{ label: L('Dónde se guardan', 'Where they are saved'), text: <span className="mono">~/.ai-orchestrator/projects/&lt;{L('proyecto', 'project')}&gt;/artifacts/</span> }]} />
      </div>
    </section>
  )
}
