import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { useData, useToast } from '../lib/live'
import { useConfirm } from '../components/Confirm'
import { ago, tint } from '../lib/util'
import { useT } from '../lib/i18n'
import Icon, { PlayIcon, Spinner } from '../components/Icons'
import { ResultConsole } from '../components/Shared'
import InfoNote from '../components/InfoNote'
import { CustomActionModal, ImportExportModal, PresetsModal, RunActionModal, ShareToRepoModal, joinArgs } from '../components/ActionModals'

export { CustomActionModal, ImportExportModal, PresetsModal, RunActionModal, ShareToRepoModal }

const GRID = '72px minmax(260px, 1.8fr) minmax(150px, .9fr) 132px 112px'

// [id, método, descEs, descEn, params, external, endpoint, bodyFn]
const BUILTIN_ACTIONS = [
  ['workflow-status', 'GET', 'Tareas activas por proyecto y agente, y último relevo', 'Active tasks by project and agent, plus latest handoff', [], false, '/api/actions/workflow-status'],
  ['project-map', 'POST', 'Regenera PROJECT_MAP.md del proyecto en el orquestador', 'Regenerates the project PROJECT_MAP.md inside the orchestrator', ['PROJECT'], false, '/api/actions/project-map', (c) => ({ project_id: c.project })],
  ['monthly-report', 'POST', 'Reúne tareas cerradas y commits del mes para el reporte', 'Collects closed tasks and commits for the monthly report', ['MONTH'], false, '/api/actions/monthly-report', (c) => ({ month: c.month })],
  ['graph-sync', 'POST', 'Regenera los módulos y dependencias de la red desde el código', 'Rebuilds use-case network modules and dependencies from code', ['PROJECT'], false, '/api/graph/sync', (c) => ({ project_id: c.project })],
  ['selftest', 'POST', 'Ejecuta las pruebas automáticas del orquestador sobre una copia temporal (no toca tus datos)', 'Runs automated orchestrator tests on a temporary copy (untouched real data)', [], false, '/api/actions/selftest'],
]

function parseArtifactArg(pathStr) {
  if (!pathStr) return ''
  const m1 = String(pathStr).match(/projects\/([^/]+)\/artifacts\/(.+)$/)
  if (m1) return `${m1[1]}/${m1[2]}`
  const m2 = String(pathStr).match(/artifacts\/([^/]+)\/(.+)$/)
  if (m2) return `${m2[1]}/${m2[2]}`
  return ''
}

export default function Actions({ projects, project: globalProject, go, setCrumb }) {
  const { lang, en, L } = useT()
  const toast = useToast()
  const confirm = useConfirm()
  const [project, setProject] = useState(() => (globalProject !== 'all' ? globalProject : projects[0]?.id ?? ''))
  const [month, setMonth] = useState(() => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return d.toISOString().slice(0, 7) })
  const [open, setOpen] = useState(null)
  const [running, setRunning] = useState(null)
  const [results, setResults] = useState({})
  const [confirmExt, setConfirmExt] = useState(false)

  const { data: customData, reload: reloadCustom } = useData('/api/custom-actions', ['action', 'project'])
  const [sourceTab, setSourceTab] = useState('all')
  const [customModal, setCustomModal] = useState(null)
  const [presetsOpen, setPresetsOpen] = useState(false)
  const [ioOpen, setIoOpen] = useState(false)
  const [shareModal, setShareModal] = useState(null)
  const [runModal, setRunModal] = useState(null)
  const [customOpen, setCustomOpen] = useState(null)
  const [customRunning, setCustomRunning] = useState(null)
  const [customResults, setCustomResults] = useState({})

  useEffect(() => {
    if (globalProject !== 'all') setProject(globalProject)
    else if (!project && projects[0]?.id) setProject(projects[0].id)
  }, [globalProject, projects, project])
  useEffect(() => { setCrumb(`${L('acciones', 'actions')} / ${project || L('todas', 'all')}`) }, [project, setCrumb, en]) // eslint-disable-line react-hooks/exhaustive-deps

  const openArtifact = (pathStr) => go('artifacts', parseArtifactArg(pathStr))

  const runBuiltin = async (a) => {
    if (running || customRunning) return
    const [id, method, descEs, descEn, params, isExt, endpoint, bodyFn] = a
    const desc = en ? descEn : descEs
    setOpen(id)
    if (isExt && !confirmExt) { toast(L('Confirma la llamada a la red externa', 'Confirm external network call'), id, true); return }
    if (params.includes('PROJECT') && !project) { toast(L('Elige un proyecto antes de ejecutar', 'Select a project first'), id, true); return }
    const body = bodyFn?.({ project, month })
    const ok = method === 'GET' || await confirm({
      title: L(`Ejecutar ${id}`, `Run ${id}`), detail: desc, prefix: method,
      command: `${endpoint}${body ? '  ' + JSON.stringify(body) : ''}`,
      warning: isExt ? L('Se conecta a un servicio externo.', 'Connects to an external service.') : null,
      danger: isExt,
    })
    if (!ok) return
    setRunning(id)
    const started = performance.now()
    try {
      const data = method === 'GET' ? await api.get(endpoint) : await api.post(endpoint, body)
      const artPath = data?.artifact?.path ?? data?.artifact ?? null
      setResults((r) => ({ ...r, [id]: { ok: true, exit_code: 0, ...data, artifact: artPath, at: new Date().toISOString(), duration_ms: Math.round(performance.now() - started) } }))
      toast(L(`${id} completada`, `${id} completed`), `${method} ${endpoint} · 200`)
    } catch (e) {
      setResults((r) => ({ ...r, [id]: { ok: false, exit_code: 1, stderr: e.message, at: new Date().toISOString(), duration_ms: Math.round(performance.now() - started) } }))
      toast(L(`${id} falló`, `${id} failed`), e.message, true)
    } finally { setRunning(null); setConfirmExt(false) }
  }

  const executeCustom = async (action, { project_id, params = {}, confirm: confirmed = false, fingerprint } = {}) => {
    setCustomOpen(action.id)
    setCustomRunning(action.id)
    try {
      const r = await api.post(`/api/custom-actions/${encodeURIComponent(action.id)}/run`, {
        project_id: project_id || action.project_id || undefined,
        confirm: confirmed,
        params,
        fingerprint: fingerprint ?? action.fingerprint,
      })
      setCustomResults((prev) => ({ ...prev, [action.id]: { ...r, at: new Date().toISOString() } }))
      toast(r.ok ? L(`${action.name} completada`, `${action.name} completed`) : L(`${action.name} falló`, `${action.name} failed`), r.ok ? `${L('código', 'exit')} 0 · ${r.duration_ms} ms` : `${L('código', 'exit')} ${r.exit_code ?? 'timeout'}`, !r.ok)
    } catch (e) {
      setCustomResults((prev) => ({ ...prev, [action.id]: { ok: false, exit_code: 1, stderr: e.message, duration_ms: 0, at: new Date().toISOString() } }))
      toast(L(`${action.name} falló`, `${action.name} failed`), e.message, true)
    } finally { setCustomRunning(null) }
  }

  const triggerCustom = (action) => {
    if (running || customRunning) return
    const needsModal =
      action.source === 'repo' ||
      action.external ||
      action.needs_project ||
      (action.requires_project && !action.project_id) ||
      (action.params?.length ?? 0) > 0
    if (needsModal) {
      setRunModal(action)
      return
    }
    executeCustom(action, { project_id: action.project_id || null, params: {}, confirm: false })
  }

  const cloneRepoAction = async (act) => {
    try {
      const payload = {
        name: act.name,
        description: act.description ?? '',
        command: act.command,
        args: act.args ?? [],
        needs_project: false,
        project_id: act.repo_project_id ?? null,
        cwd: act.cwd ?? 'project',
        subdir: act.subdir ?? '',
        params: act.params ?? [],
        env: act.env ?? {},
        external: !!act.external,
        save_artifact: !!act.save_artifact,
        timeout: act.timeout ?? 120,
      }
      const r = await api.post('/api/custom-actions/import', { actions: [payload], overwrite: false })
      if (r.skipped?.length) {
        toast(L('Ya existe en tus acciones propias', 'Already exists in your local actions'), act.name, true)
      } else {
        toast(L('Copiada a tus acciones propias', 'Copied to your local actions'), act.name)
        reloadCustom()
      }
    } catch (e) {
      toast(L('No se pudo copiar', 'Could not copy'), e.message, true)
    }
  }

  const deleteCustom = async (action) => {
    const ok = await confirm({
      always: true, danger: true, ok: L('Eliminar acción', 'Delete action'),
      title: L(`¿Eliminar la acción «${action.name}»?`, `Delete action “${action.name}”?`),
      detail: L('Se quitará de actions.json (se guarda copia .bak).', 'It will be removed from actions.json (backup saved as .bak).'),
      prefix: 'DELETE', command: `/api/custom-actions/${action.id}`,
    })
    if (!ok) return
    try {
      await api.del(`/api/custom-actions/${encodeURIComponent(action.id)}`)
      toast(L('Acción eliminada', 'Action deleted'), action.name)
      reloadCustom()
    } catch (e) { toast(L('No se pudo eliminar', 'Could not delete'), e.message, true) }
  }

  const allCustom = customData?.actions ?? []
  const warnings = customData?.warnings ?? []
  const localActions = allCustom.filter((a) => a.source !== 'repo')
  const repoActions = allCustom.filter((a) => a.source === 'repo')
  const visibleActions = sourceTab === 'local' ? localActions : sourceTab === 'repo' ? repoActions : allCustom
  const existingLocalIds = new Set(localActions.map((a) => a.id))

  const byId = Object.fromEntries(projects.map((p) => [p.id, p]))
  const proj = byId[project]
  const totalExecuted = Object.keys(results).length + Object.keys(customResults).length

  return (
    <section style={{ padding: '16px 20px 36px', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12, color: 'var(--muted)' }}>{L('Proyecto', 'Project')}</span>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {projects.map((p) => (
            <button key={p.id} type="button" className={`pill ${project === p.id ? 'on' : ''}`} onClick={() => setProject(p.id)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 11px', borderRadius: 999, border: '1px solid var(--line)', color: 'var(--muted)', fontSize: 12 }}>
              <span style={{ width: 7, height: 7, borderRadius: '50%', background: p.color }} />{p.short}
            </button>
          ))}
        </div>
        <label style={{ display: 'flex', alignItems: 'center', border: '1px solid var(--line)', borderRadius: 7, overflow: 'hidden', background: 'var(--card)' }}>
          <span className="mono" style={{ fontSize: 11, padding: '6px 8px', background: 'var(--elev)', color: 'var(--muted)', borderRight: '1px solid var(--line)' }}>{L('MES', 'MONTH')}</span>
          <input type="month" className="mono" value={month} onChange={(e) => setMonth(e.target.value)} style={{ border: 0, outline: 'none', background: 'transparent', padding: '5px 8px', fontSize: 11.5 }} />
        </label>
        <span className="mono" style={{ marginLeft: 'auto', fontSize: 11.5, color: 'var(--muted)' }}>
          {L(`${BUILTIN_ACTIONS.length + allCustom.length} acciones · ${totalExecuted} ejecutadas en esta sesión`, `${BUILTIN_ACTIONS.length + allCustom.length} actions · ${totalExecuted} run this session`)}
        </span>
      </div>

      {/* Acciones integradas */}
      <div style={{ overflowX: 'auto', overscrollBehaviorY: 'auto', border: '1px solid var(--line)', borderRadius: 10, background: 'var(--card)' }}>
        <div style={{ minWidth: 860 }}>
          <div className="mono" style={{ display: 'grid', gridTemplateColumns: GRID, gap: 14, padding: '9px 16px', fontSize: 10.5, letterSpacing: '.05em', textTransform: 'uppercase', color: 'var(--muted)', borderBottom: '1px solid var(--line)' }}>
            <span>{L('Método', 'Method')}</span><span>{L('Acción integrada', 'Built-in action')}</span><span>{L('Parámetros', 'Parameters')}</span><span>{L('Último resultado', 'Last result')}</span><span />
          </div>
          {BUILTIN_ACTIONS.map((a, idx) => {
            const [id, method, descEs, descEn, paramsDef, isExt, endpoint] = a
            const isGet = method === 'GET'
            const r = results[id]
            const isRunning = running === id
            const params = paramsDef.map((x) => (x === 'PROJECT' ? proj?.short ?? (project || '—') : x === 'MONTH' ? month : x))
            return (
              <div key={id} style={{ borderBottom: idx === BUILTIN_ACTIONS.length - 1 ? 0 : '1px solid var(--line)' }}>
                <div style={{ display: 'grid', gridTemplateColumns: GRID, gap: 14, padding: '12px 16px', alignItems: 'center' }}>
                  <span className="mono" style={{ fontSize: 10.5, padding: '3px 8px', borderRadius: 5, width: 'fit-content', background: isGet ? 'rgba(76,141,255,.12)' : 'rgba(124,124,240,.12)', color: isGet ? '#4C8DFF' : '#A5A5F5', border: `1px solid ${isGet ? 'rgba(76,141,255,.3)' : 'rgba(124,124,240,.3)'}` }}>{method}</span>
                  <button type="button" onClick={() => setOpen(open === id ? null : id)} aria-expanded={open === id} style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, textAlign: 'left' }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span className="mono" style={{ fontWeight: 600, fontSize: 12.5 }}>{id}</span>
                      {isExt && <span className="mono" style={{ fontSize: 10, padding: '1px 6px', borderRadius: 4, background: 'rgba(229,160,75,.12)', color: '#E5A04B', border: '1px solid rgba(229,160,75,.3)' }}>{L('red externa', 'external network')}</span>}
                    </span>
                    <span className="trunc" style={{ fontSize: 12, color: 'var(--muted)', maxWidth: '100%' }}>{en ? descEn : descEs}</span>
                  </button>
                  <span style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                    {params.map((p) => <span key={p} className="mono" style={{ fontSize: 10.5, padding: '2px 6px', borderRadius: 4, background: 'var(--elev)' }}>{p}</span>)}
                    {!params.length && <span style={{ fontSize: 12, color: 'var(--muted)' }}>—</span>}
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                    <span style={{ width: 7, height: 7, borderRadius: '50%', background: r ? (r.ok ? '#2FB67C' : '#F05252') : 'var(--line)' }} />
                    <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>{r ? `${r.ok ? '200' : 'error'} · ${ago(r.at, Date.now(), lang)}` : L('sin ejecutar', 'not run')}</span>
                  </span>
                  <button type="button" className="btnp" onClick={() => runBuiltin(a)} disabled={!!running || !!customRunning} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '6px 10px', borderRadius: 7, background: isRunning ? 'var(--elev)' : 'var(--acc)', color: isRunning ? 'var(--muted)' : 'var(--accfg)', border: '1px solid var(--line)', fontWeight: 500, fontSize: 12 }}>
                    {isRunning ? <Spinner /> : <PlayIcon />}{isRunning ? L('Ejecutando', 'Running') : L('Ejecutar', 'Run')}
                  </button>
                </div>
                {open === id && (
                  <div className="fade" style={{ padding: '0 16px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {isExt && (
                      <label style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', borderRadius: 7, border: '1px solid rgba(210,153,34,.4)', background: 'rgba(210,153,34,.08)', color: '#D29922', fontSize: 12, width: 'fit-content' }}>
                        <input type="checkbox" checked={confirmExt} onChange={(e) => setConfirmExt(e.target.checked)} style={{ accentColor: '#D29922' }} />
                        {L('Confirmo: esta acción se conecta a un servicio externo', 'I confirm: this action connects to an external service')}
                      </label>
                    )}
                    <ResultConsole
                      prefix={method}
                      cmd={endpoint}
                      running={isRunning}
                      result={r}
                      onClose={() => setOpen(null)}
                      onOpenArtifact={openArtifact}
                      onCopy={(text) => { try { navigator.clipboard.writeText(text) } catch { /* */ } toast(L('Salida copiada', 'Output copied'), id) }}
                    />
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* Acciones configurables (propias + .spec2ship/actions.json) */}
      <div style={{ border: '1px solid var(--line)', borderRadius: 10, background: 'var(--card)', overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', borderBottom: '1px solid var(--line)', flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 260px', minWidth: 220 }}>
            <div style={{ fontWeight: 600, fontSize: 14 }}>{L('Acciones propias y del repositorio', 'Custom & repository actions')} <span className="mono" style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 400 }}>{allCustom.length}</span></div>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>{L('Comandos reutilizables sin shell, lanzables desde aquí o con orch action run <id>.', 'Reusable shell-free commands, runnable from here or via orch action run <id>.')}</div>
          </div>
          <div style={{ display: 'flex', padding: 3, borderRadius: 8, background: 'var(--elev)', gap: 2 }} role="tablist">
            {[['all', L('Todas', 'All'), allCustom.length], ['local', L('Propias', 'Local'), localActions.length], ['repo', L('Del repo', 'From repo'), repoActions.length]].map(([k, l, n]) => (
              <button key={k} type="button" role="tab" aria-selected={sourceTab === k} className={`seg ${sourceTab === k ? 'on' : ''}`} onClick={() => setSourceTab(k)} style={{ padding: '4px 9px', borderRadius: 6, color: 'var(--muted)', fontSize: 12 }}>
                {l} <span className="mono" style={{ fontSize: 10.5, opacity: 0.7 }}>{n}</span>
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <button type="button" className="hv" onClick={() => setPresetsOpen(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 10px', borderRadius: 7, border: '1px solid var(--line)', fontSize: 12 }}>
              <Icon name="spark" size={12} stroke={2} />{L('Añadir desde plantilla', 'Add from template')}
            </button>
            <button type="button" className="hv" onClick={() => setIoOpen(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 10px', borderRadius: 7, border: '1px solid var(--line)', fontSize: 12 }}>
              {L('Importar / Exportar', 'Import / Export')}
            </button>
            <button type="button" className="btnp" onClick={() => setCustomModal({})} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 7, background: 'var(--acc)', color: 'var(--accfg)', fontWeight: 500, fontSize: 12 }}>
              <Icon name="plus" size={12} stroke={2.2} />{L('Nueva acción', 'New action')}
            </button>
          </div>
        </div>

        {warnings.length > 0 && (
          <div style={{ padding: '10px 16px', borderBottom: '1px solid var(--line)' }}>
            <InfoNote compact tone="warn" title={L('Avisos al leer .spec2ship/actions.json', 'Warnings reading .spec2ship/actions.json')}
              items={warnings.map((w) => ({ label: `${w.project_id} · ${w.file}`, text: w.message }))} />
          </div>
        )}

        {!customData && <div className="skel" style={{ height: 52, margin: 14 }} />}
        {customData && !visibleActions.length && (
          <div style={{ padding: '32px 20px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
            <span style={{ width: 38, height: 38, borderRadius: 10, display: 'grid', placeItems: 'center', background: 'var(--elev)', color: 'var(--muted)' }}>
              <Icon name={sourceTab === 'repo' ? 'git' : 'bolt'} size={17} stroke={1.9} />
            </span>
            <span style={{ fontWeight: 600, fontSize: 13.5 }}>
              {sourceTab === 'repo'
                ? L('Ningún repositorio declara .spec2ship/actions.json', 'No repository declares .spec2ship/actions.json')
                : L('Aún no tienes acciones configuradas', 'No custom actions configured yet')}
            </span>
            <span style={{ color: 'var(--muted)', fontSize: 12.5, maxWidth: 460, lineHeight: 1.5 }}>
              {sourceTab === 'repo'
                ? L('Puedes crear una acción propia y pulsar «Compartir» para guardarla en .spec2ship/actions.json y versionarla con tu equipo.', 'Create a local action and click “Share” to write it to .spec2ship/actions.json for your team.')
                : L('Añade plantillas listas para tu stack (tests, linters, builds) o crea comandos reutilizables con parámetros.', 'Add ready-made presets for your stack (tests, linters, builds) or create parameterized commands.')}
            </span>
            <div style={{ display: 'flex', gap: 8, marginTop: 4, flexWrap: 'wrap', justifyContent: 'center' }}>
              <button type="button" className="btnp" onClick={() => setPresetsOpen(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 7, background: 'var(--acc)', color: 'var(--accfg)', fontWeight: 500, fontSize: 12 }}>
                <Icon name="spark" size={12} stroke={2} />{L('Añadir desde plantilla', 'Add from template')}
              </button>
              <button type="button" className="hv" onClick={() => setCustomModal({})} style={{ padding: '6px 12px', borderRadius: 7, border: '1px solid var(--line)', fontSize: 12 }}>
                {L('Crear desde cero', 'Create from scratch')}
              </button>
            </div>
          </div>
        )}

        {visibleActions.map((act, idx) => {
          const isRepo = act.source === 'repo'
          const isRunning = customRunning === act.id
          const r = customResults[act.id]
          const cmdStr = `${act.command} ${joinArgs(act.args)}`.trim()
          const scopeLabel = isRepo
            ? (byId[act.repo_project_id]?.short ?? act.repo_project_id)
            : act.project_mode === 'ask'
              ? L('Pregunta el proyecto', 'Ask project on run')
              : act.project_mode === 'fixed'
                ? L(`Siempre ${byId[act.project_id]?.short ?? act.project_id}`, `Always ${byId[act.project_id]?.short ?? act.project_id}`)
                : L('Sin proyecto', 'No project')
          const scopeColor = isRepo
            ? (byId[act.repo_project_id]?.color ?? '#2FB67C')
            : act.project_mode === 'fixed' ? (byId[act.project_id]?.color ?? 'var(--acc)') : act.project_mode === 'ask' ? '#4C8DFF' : '#8B93A1'
          const paramCount = act.params?.length ?? 0
          const envCount = Object.keys(act.env ?? {}).length

          return (
            <div key={act.id} style={{ borderBottom: idx === visibleActions.length - 1 ? 0 : '1px solid var(--line)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', flexWrap: 'wrap' }}>
                <button type="button" onClick={() => setCustomOpen(customOpen === act.id ? null : act.id)} style={{ flex: '1 1 200px', minWidth: 180, textAlign: 'left', display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span className="mono" style={{ fontWeight: 600, fontSize: 12.5 }}>{act.name}</span>
                    <span className="mono" style={{ fontSize: 10, padding: '1px 6px', borderRadius: 4, background: isRepo ? 'rgba(47,182,124,.14)' : 'var(--elev)', color: isRepo ? '#2FB67C' : 'var(--muted)' }}>
                      {isRepo ? 'repo' : L('propia', 'local')}
                    </span>
                  </span>
                  {act.description && <span className="trunc" style={{ fontSize: 12, color: 'var(--muted)' }}>{act.description}</span>}
                </button>
                <span className="mono trunc" style={{ flex: '1.2 1 220px', maxWidth: 380, fontSize: 11.5, padding: '4px 8px', borderRadius: 5, background: 'var(--bg)', border: '1px solid var(--line)', color: 'var(--muted)' }} title={cmdStr}>
                  {cmdStr}
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span className="mono" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 10.5, padding: '2px 8px', borderRadius: 999, background: tint(scopeColor, 0.14), color: 'var(--fg)' }}>
                    <span style={{ width: 6, height: 6, borderRadius: '50%', background: scopeColor }} />{scopeLabel}
                  </span>
                  {act.subdir && <span className="mono" style={{ fontSize: 10, padding: '2px 6px', borderRadius: 4, background: 'var(--elev)', color: 'var(--muted)' }}>/{act.subdir}</span>}
                  {paramCount > 0 && <span className="mono" style={{ fontSize: 10, padding: '2px 6px', borderRadius: 4, background: 'rgba(76,141,255,.14)', color: '#4C8DFF' }}>{paramCount} {paramCount === 1 ? 'param' : 'params'}</span>}
                  {envCount > 0 && <span className="mono" style={{ fontSize: 10, padding: '2px 6px', borderRadius: 4, background: 'var(--elev)', color: 'var(--muted)' }}>{envCount} env</span>}
                  {act.external && <span className="mono" style={{ fontSize: 10, padding: '2px 6px', borderRadius: 4, background: 'rgba(210,153,34,.14)', color: '#D29922' }}>{L('externo', 'external')}</span>}
                  {act.save_artifact && <span className="mono" style={{ fontSize: 10, padding: '2px 6px', borderRadius: 4, background: 'rgba(124,124,240,.14)', color: 'var(--acc)' }}>{L('artefacto', 'artifact')}</span>}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginLeft: 'auto' }}>
                  {act.available ? (
                    <button type="button" className="btnp" disabled={!!running || !!customRunning} onClick={() => triggerCustom(act)}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 11px', borderRadius: 7, background: isRunning ? 'var(--elev)' : 'var(--acc)', color: isRunning ? 'var(--muted)' : 'var(--accfg)', fontWeight: 500, fontSize: 12 }}>
                      {isRunning ? <Spinner /> : <PlayIcon />}{isRunning ? L('Ejecutando', 'Running') : L('Ejecutar', 'Run')}
                    </button>
                  ) : (
                    <span className="mono" style={{ fontSize: 11, padding: '5px 9px', borderRadius: 6, background: 'var(--elev)', color: 'var(--muted)' }}>{L('No disponible en este equipo', 'Not available on this machine')}</span>
                  )}
                  {isRepo ? (
                    <button type="button" className="hv" onClick={() => cloneRepoAction(act)} style={{ padding: '6px 9px', borderRadius: 7, border: '1px solid var(--line)', fontSize: 12 }}>
                      {L('Copiar a propias', 'Copy locally')}
                    </button>
                  ) : (
                    <>
                      {projects.length > 0 && (
                        <button type="button" className="hv" onClick={() => setShareModal(act)} style={{ padding: '6px 9px', borderRadius: 7, border: '1px solid var(--line)', fontSize: 12 }} title={L('Guardar en .spec2ship/actions.json del proyecto', 'Save to project .spec2ship/actions.json')}>
                          {L('Compartir', 'Share')}
                        </button>
                      )}
                      <button type="button" className="hv" onClick={() => setCustomModal({ action: act })} style={{ padding: '6px 9px', borderRadius: 7, border: '1px solid var(--line)', fontSize: 12 }}>{L('Editar', 'Edit')}</button>
                      <button type="button" className="hv" onClick={() => deleteCustom(act)} style={{ padding: '6px 9px', borderRadius: 7, border: '1px solid rgba(240,82,82,.35)', color: '#F05252', fontSize: 12 }}>{L('Eliminar', 'Delete')}</button>
                    </>
                  )}
                </div>
              </div>
              {customOpen === act.id && (
                <div className="fade" style={{ padding: '0 16px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                    CLI: orch action run {act.id}{act.requires_confirm ? ' --confirm' : ''}
                  </div>
                  <ResultConsole
                    cmd={cmdStr}
                    running={isRunning}
                    result={r}
                    onClose={() => setCustomOpen(null)}
                    onOpenArtifact={openArtifact}
                    onCopy={(text) => { try { navigator.clipboard.writeText(text) } catch { /* */ } toast(L('Salida copiada', 'Output copied'), act.name) }}
                  />
                </div>
              )}
            </div>
          )
        })}
      </div>

      {customModal && (
        <CustomActionModal
          action={customModal.action}
          projects={projects}
          onClose={() => setCustomModal(null)}
          onSaved={reloadCustom}
        />
      )}
      {presetsOpen && (
        <PresetsModal
          projects={projects}
          defaultProject={project}
          existingIds={existingLocalIds}
          onClose={() => setPresetsOpen(false)}
          onAdded={reloadCustom}
          onCustomize={(preset) => { setPresetsOpen(false); setCustomModal({ action: preset }) }}
        />
      )}
      {ioOpen && (
        <ImportExportModal
          actions={allCustom}
          onClose={() => setIoOpen(false)}
          onImported={reloadCustom}
        />
      )}
      {shareModal && (
        <ShareToRepoModal
          action={shareModal}
          projects={projects}
          defaultProject={project}
          onClose={() => setShareModal(null)}
          onShared={reloadCustom}
        />
      )}
      {runModal && (
        <RunActionModal
          action={runModal}
          projects={projects}
          defaultProject={project}
          onClose={() => setRunModal(null)}
          onRun={(opts) => { const a = runModal; setRunModal(null); executeCustom(a, opts) }}
        />
      )}
    </section>
  )
}
