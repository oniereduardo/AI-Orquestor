import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { useData, useToast } from '../lib/live'
import { useConfirm } from '../components/Confirm'
import { ago, tint } from '../lib/util'
import { useT } from '../lib/i18n'
import Icon, { PlayIcon, Spinner } from '../components/Icons'
import { Btn, Field, Modal, Seg, inputStyle } from '../components/Form'
import { ResultConsole, Switch } from '../components/Shared'

const GRID = '72px minmax(220px, 1.2fr) minmax(200px, 1.1fr) minmax(140px, .8fr) 132px 112px'
const BAD_CMD = /[\s;|&$`<>(){}]/

// [id, método, descEs, descEn, replEs, replEn, params, external, endpoint, bodyFn]
const BUILTIN_ACTIONS = [
  ['workflow-status', 'GET', 'Tareas activas por proyecto y agente, y último relevo', 'Active tasks by project and agent, plus latest handoff', 'sync_agents.sh status', 'sync_agents.sh status', [], false, '/api/actions/workflow-status'],
  ['project-map', 'POST', 'Regenera PROJECT_MAP.md del proyecto en el orquestador', 'Regenerates the project PROJECT_MAP.md inside the orchestrator', 'update_project_map.py', 'update_project_map.py', ['PROJECT'], false, '/api/actions/project-map', (c) => ({ project_id: c.project })],
  ['import-workflow', 'POST', 'Importa el TEAM_WORKFLOW.md archivado como tareas y relevos', 'Imports archived TEAM_WORKFLOW.md as tasks and handoffs', 'TEAM_WORKFLOW.md', 'TEAM_WORKFLOW.md', ['PROJECT'], false, '/api/actions/import-workflow', (c) => ({ project_id: c.project })],
  ['sync-swagger', 'POST', 'Descarga el contrato OpenAPI y planifica endpoints sin implementar', 'Downloads the OpenAPI spec and plans unimplemented endpoints', 'sync_agents.sh sync-swagger', 'sync_agents.sh sync-swagger', ['PROJECT'], true, '/api/actions/sync-swagger', (c) => ({ project_id: c.project })],
  ['monthly-report', 'POST', 'Reúne tareas cerradas y commits del mes para el reporte', 'Collects closed tasks and commits for the monthly report', 'reporte manual', 'manual report', ['MONTH'], false, '/api/actions/monthly-report', (c) => ({ month: c.month })],
  ['migrate', 'POST', 'Vuelve a copiar reglas, skills y contexto desde los repos (no borra)', 'Re-copies rules, skills, and context from repos (non-destructive)', 'copia manual', 'manual copy', [], false, '/api/actions/migrate'],
  ['graph-sync', 'POST', 'Regenera los módulos y dependencias de la red desde el código', 'Rebuilds use-case network modules and dependencies from code', 'manual', 'manual', ['PROJECT'], false, '/api/graph/sync', (c) => ({ project_id: c.project })],
  ['selftest', 'POST', 'Ejecuta las pruebas automáticas del orquestador sobre una copia temporal (no toca tus datos)', 'Runs automated orchestrator tests on a temporary copy (untouched real data)', 'bin/orch-test', 'bin/orch-test', [], false, '/api/actions/selftest'],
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

  const { data: customData, reload: reloadCustom } = useData('/api/custom-actions', ['action'])
  const [customModal, setCustomModal] = useState(null)
  const [pickProjModal, setPickProjModal] = useState(null)
  const [customOpen, setCustomOpen] = useState(null)
  const [customRunning, setCustomRunning] = useState(null)
  const [customResults, setCustomResults] = useState({})

  const { data: cleanup, reload: reloadCleanup } = useData('/api/actions/cleanup-plan', ['migration'])

  useEffect(() => {
    if (globalProject !== 'all') setProject(globalProject)
    else if (!project && projects[0]?.id) setProject(projects[0].id)
  }, [globalProject, projects, project])
  useEffect(() => { setCrumb(`${L('acciones', 'actions')} / ${project || L('todas', 'all')}`) }, [project, setCrumb, en]) // eslint-disable-line react-hooks/exhaustive-deps

  const openArtifact = (pathStr) => go('artifacts', parseArtifactArg(pathStr))

  const runBuiltin = async (a) => {
    if (running || customRunning) return
    const [id, method, descEs, descEn, , , params, isExt, endpoint, bodyFn] = a
    const desc = en ? descEn : descEs
    setOpen(id)
    if (isExt && !confirmExt) { toast(L('Confirma la llamada a la red externa', 'Confirm external network call'), id, true); return }
    if (params.includes('PROJECT') && !project) { toast(L('Elige un proyecto antes de ejecutar', 'Select a project first'), id, true); return }
    const body = bodyFn?.({ project, month })
    const ok = method === 'GET' || await confirm({
      title: L(`Ejecutar ${id}`, `Run ${id}`), detail: desc, prefix: method,
      command: `${endpoint}${body ? '  ' + JSON.stringify(body) : ''}`,
      warning: isExt ? L('Se conecta a WSO2 con las credenciales de app.env del repo.', 'Connects to WSO2 using credentials from repo app.env.') : null,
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
      if (id === 'migrate') reloadCleanup()
    } catch (e) {
      setResults((r) => ({ ...r, [id]: { ok: false, exit_code: 1, stderr: e.message, at: new Date().toISOString(), duration_ms: Math.round(performance.now() - started) } }))
      toast(L(`${id} falló`, `${id} failed`), e.message, true)
    } finally { setRunning(null); setConfirmExt(false) }
  }

  const executeCustom = async (action, chosenProjectId) => {
    if (action.external) {
      const ok = await confirm({
        always: true, danger: true, ok: L('Ejecutar acción externa', 'Run external action'),
        title: L(`¿Ejecutar «${action.name}»?`, `Run “${action.name}”?`),
        detail: L('Esta acción está marcada como servicio externo y puede producir cambios fuera de tu equipo.', 'This action touches external services and may make changes outside your machine.'),
        prefix: '$', command: `${action.command} ${(action.args ?? []).join(' ')}`.trim(),
      })
      if (!ok) return
    }
    setCustomOpen(action.id)
    setCustomRunning(action.id)
    try {
      const r = await api.post(`/api/custom-actions/${encodeURIComponent(action.id)}/run`, {
        project_id: chosenProjectId || action.project_id || undefined,
        confirm: !!action.external,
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
    if (action.needs_project || (action.requires_project && !action.project_id)) {
      setPickProjModal({ action })
      return
    }
    executeCustom(action, action.project_id || null)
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

  const customActions = customData?.actions ?? []
  const pending = (cleanup?.items ?? []).filter((i) => i.exists)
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
          {L(`${BUILTIN_ACTIONS.length + customActions.length} acciones · ${totalExecuted} ejecutadas en esta sesión`, `${BUILTIN_ACTIONS.length + customActions.length} actions · ${totalExecuted} run this session`)}
        </span>
      </div>

      <div style={{ overflowX: 'auto', border: '1px solid var(--line)', borderRadius: 10, background: 'var(--card)' }}>
        <div style={{ minWidth: 980 }}>
          <div className="mono" style={{ display: 'grid', gridTemplateColumns: GRID, gap: 14, padding: '9px 16px', fontSize: 10.5, letterSpacing: '.05em', textTransform: 'uppercase', color: 'var(--muted)', borderBottom: '1px solid var(--line)' }}>
            <span>{L('Método', 'Method')}</span><span>{L('Acción', 'Action')}</span><span>{L('Sustituye a', 'Replaces')}</span><span>{L('Parámetros', 'Parameters')}</span><span>{L('Último resultado', 'Last result')}</span><span />
          </div>
          {BUILTIN_ACTIONS.map((a, idx) => {
            const [id, method, descEs, descEn, replEs, replEn, paramsDef, isExt, endpoint] = a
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
                  <span className="mono trunc" style={{ fontSize: 11.5, padding: '4px 8px', borderRadius: 5, background: 'var(--bg)', border: '1px solid var(--line)', color: 'var(--muted)', textDecoration: 'line-through', textDecorationColor: 'var(--subtle)' }}>{en ? replEn : replEs}</span>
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
                        {L('Confirmo: se conecta a WSO2 con las credenciales de app.env del repo y puede registrar un cliente (DCR)', 'I confirm: connects to WSO2 with repo app.env credentials and may register a DCR client')}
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

      {/* Acciones propias */}
      <div style={{ border: '1px solid var(--line)', borderRadius: 10, background: 'var(--card)', overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', borderBottom: '1px solid var(--line)', flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 220 }}>
            <div style={{ fontWeight: 600, fontSize: 14 }}>{L('Acciones propias', 'Custom actions')} <span className="mono" style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 400 }}>{customActions.length}</span></div>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>{L('Comandos tuyos que puedes lanzar desde aquí o pedir al agente. Sin intérprete de shell.', 'Your own commands to run from here or via agents. Executed without a shell.')}</div>
          </div>
          <button type="button" className="btnp" onClick={() => setCustomModal({})} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 7, background: 'var(--acc)', color: 'var(--accfg)', fontWeight: 500, fontSize: 12 }}>
            <Icon name="plus" size={12} stroke={2.2} />{L('Nueva acción', 'New action')}
          </button>
        </div>

        {!customData && <div className="skel" style={{ height: 52, margin: 14 }} />}
        {customData && !customActions.length && (
          <div style={{ padding: '24px 18px', textAlign: 'center', color: 'var(--muted)', fontSize: 12.5 }}>
            {L('Aún no tienes acciones propias. Crea una para lanzar deploys, changelogs, linters o scripts repetitivos con un clic.', 'No custom actions yet. Create one to trigger deploys, changelogs, linters, or recurring scripts in one click.')}
          </div>
        )}

        {customActions.map((act, idx) => {
          const isRunning = customRunning === act.id
          const r = customResults[act.id]
          const cmdStr = `${act.command} ${(act.args ?? []).join(' ')}`.trim()
          const scopeLabel = act.project_mode === 'ask'
            ? L('Pregunta el proyecto', 'Ask project on run')
            : act.project_mode === 'fixed'
              ? L(`Siempre ${byId[act.project_id]?.short ?? act.project_id}`, `Always ${byId[act.project_id]?.short ?? act.project_id}`)
              : L('Sin proyecto', 'No project')
          const scopeColor = act.project_mode === 'fixed' ? (byId[act.project_id]?.color ?? 'var(--acc)') : act.project_mode === 'ask' ? '#4C8DFF' : '#8B93A1'

          return (
            <div key={act.id} style={{ borderBottom: idx === customActions.length - 1 ? 0 : '1px solid var(--line)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', flexWrap: 'wrap' }}>
                <button type="button" onClick={() => setCustomOpen(customOpen === act.id ? null : act.id)} style={{ flex: '1 1 200px', minWidth: 180, textAlign: 'left', display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span className="mono" style={{ fontWeight: 600, fontSize: 12.5 }}>{act.name}</span>
                  {act.description && <span className="trunc" style={{ fontSize: 12, color: 'var(--muted)' }}>{act.description}</span>}
                </button>
                <span className="mono trunc" style={{ flex: '1.2 1 220px', maxWidth: 380, fontSize: 11.5, padding: '4px 8px', borderRadius: 5, background: 'var(--bg)', border: '1px solid var(--line)', color: 'var(--muted)' }} title={cmdStr}>
                  {cmdStr}
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span className="mono" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 10.5, padding: '2px 8px', borderRadius: 999, background: tint(scopeColor, 0.14), color: 'var(--fg)' }}>
                    <span style={{ width: 6, height: 6, borderRadius: '50%', background: scopeColor }} />{scopeLabel}
                  </span>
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
                  <button type="button" className="hv" onClick={() => setCustomModal({ action: act })} style={{ padding: '6px 9px', borderRadius: 7, border: '1px solid var(--line)', fontSize: 12 }}>{L('Editar', 'Edit')}</button>
                  <button type="button" className="hv" onClick={() => deleteCustom(act)} style={{ padding: '6px 9px', borderRadius: 7, border: '1px solid rgba(240,82,82,.35)', color: '#F05252', fontSize: 12 }}>{L('Eliminar', 'Delete')}</button>
                </div>
              </div>
              {customOpen === act.id && (
                <div className="fade" style={{ padding: '0 16px 14px' }}>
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

      {/* Limpieza de archivos heredados */}
      <div style={{ border: '1px solid var(--line)', borderRadius: 10, background: 'var(--card)', overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px', borderBottom: '1px solid var(--line)' }}>
          <span style={{ fontWeight: 600 }}>{L('Archivos del orquestador que siguen en los repos', 'Orchestrator files still inside repos')}</span>
          <span className="mono" style={{ fontSize: 11, padding: '0 6px', borderRadius: 4, background: 'var(--elev)', color: 'var(--muted)' }}>{cleanup ? pending.length : '–'}</span>
          <span className="mono" style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--muted)' }}>GET /api/actions/cleanup-plan</span>
        </div>
        {!cleanup && <div className="skel" style={{ height: 40, margin: 12 }} />}
        {cleanup && !pending.length && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 16 }}>
            <span style={{ width: 20, height: 20, borderRadius: '50%', display: 'grid', placeItems: 'center', background: 'rgba(47,182,124,.18)', color: '#2FB67C', flex: 'none' }}>
              <Icon name="check" size={11} stroke={3} />
            </span>
            <span>{L('Repos limpios: las reglas, skills y scripts viven en ', 'Clean repos: rules, skills, and scripts live in ')}<span className="mono">~/.ai-orchestrator</span>.</span>
          </div>
        )}
        {pending.map((c) => (
          <div key={c.path} style={{ display: 'grid', gridTemplateColumns: '110px minmax(220px, 1fr) 100px minmax(200px, 1fr)', gap: 14, padding: '9px 16px', borderBottom: '1px solid var(--line)', alignItems: 'center' }}>
            <span className="mono" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11 }}><span style={{ width: 6, height: 6, borderRadius: '50%', background: byId[c.project]?.color }} />{byId[c.project]?.short ?? c.project}</span>
            <span className="mono trunc" style={{ fontSize: 12 }}>{c.path.split('/Proyectos/')[1] ?? c.path}</span>
            <span className="mono" style={{ fontSize: 10.5, width: 'fit-content', padding: '2px 6px', borderRadius: 4, border: `1px solid ${c.git_tracked ? 'rgba(210,153,34,.4)' : 'var(--line)'}`, color: c.git_tracked ? '#D29922' : 'var(--muted)' }}>{c.git_tracked ? L('versionado', 'tracked') : 'local'}</span>
            <span className="trunc" style={{ fontSize: 12, color: 'var(--muted)' }}>{c.reason}</span>
          </div>
        ))}
      </div>

      {customModal && (
        <CustomActionModal
          action={customModal.action}
          projects={projects}
          onClose={() => setCustomModal(null)}
          onSaved={reloadCustom}
        />
      )}
      {pickProjModal && (
        <RunProjectModal
          action={pickProjModal.action}
          projects={projects}
          defaultProject={project}
          onClose={() => setPickProjModal(null)}
          onRun={(pid) => { const a = pickProjModal.action; setPickProjModal(null); executeCustom(a, pid) }}
        />
      )}
    </section>
  )
}

export function CustomActionModal({ action, projects, onClose, onSaved }) {
  const { L } = useT()
  const editing = !!action
  const toast = useToast()
  const [name, setName] = useState(action?.name ?? '')
  const [description, setDescription] = useState(action?.description ?? '')
  const [command, setCommand] = useState(action?.command ?? '')
  const [argsText, setArgsText] = useState((action?.args ?? []).join(' '))
  const [projMode, setProjMode] = useState(() => (action?.needs_project ? 'ask' : action?.project_id ? 'fixed' : 'none'))
  const [projectId, setProjectId] = useState(action?.project_id ?? projects[0]?.id ?? '')
  const [cwd, setCwd] = useState(action?.cwd ?? 'project')
  const [timeout, setTimeoutVal] = useState(String(action?.timeout ?? 120))
  const [external, setExternal] = useState(!!action?.external)
  const [saveArtifact, setSaveArtifact] = useState(!!action?.save_artifact)
  const [err, setErr] = useState({})
  const [busy, setBusy] = useState(false)

  const insertVar = (token) => setArgsText((t) => (t ? `${t.trim()} ${token}` : token))

  const save = async (e) => {
    e?.preventDefault()
    const er = {}
    if (!name.trim()) er.name = L('Escribe un nombre', 'Enter a name')
    if (!command.trim()) er.command = L('Indica el programa ejecutable', 'Enter an executable program')
    else if (BAD_CMD.test(command.trim())) er.command = L('Debe ser un único ejecutable (los argumentos van en el campo siguiente, sin ; | & $ …)', 'Must be a single executable (put arguments in the next field, no ; | & $ …)')
    const tNum = Number(timeout)
    if (Number.isNaN(tNum) || tNum < 5 || tNum > 600) er.timeout = L('Entre 5 y 600 segundos', 'Between 5 and 600 seconds')
    if (projMode === 'fixed' && !projectId) er.project = L('Elige un proyecto', 'Select a project')
    setErr(er)
    if (Object.keys(er).length) return

    const args = argsText.trim() ? argsText.trim().split(/\s+/) : []
    const payload = {
      name: name.trim(),
      description: description.trim(),
      command: command.trim(),
      args,
      needs_project: projMode === 'ask',
      project_id: projMode === 'fixed' ? projectId : null,
      cwd,
      external,
      save_artifact: saveArtifact,
      timeout: Math.round(tNum),
    }

    setBusy(true)
    try {
      if (editing) await api.put(`/api/custom-actions/${encodeURIComponent(action.id)}`, payload)
      else await api.post('/api/custom-actions', payload)
      toast(editing ? L('Acción actualizada', 'Action updated') : L('Acción creada', 'Action created'), payload.name)
      onSaved?.()
      onClose()
    } catch (e2) {
      setErr({ form: e2.message })
    } finally { setBusy(false) }
  }

  return (
    <Modal title={editing ? L(`Editar ${action.name}`, `Edit ${action.name}`) : L('Nueva acción', 'New action')} kicker={L('Acciones propias', 'Custom actions')} onClose={onClose} width={640}
      footer={<>
        <span style={{ marginLeft: 'auto' }} />
        <Btn type="button" onClick={onClose}>{L('Cancelar', 'Cancel')}</Btn>
        <Btn primary type="submit" form="custom-action-form" disabled={busy}>{busy ? L('Guardando…', 'Saving…') : editing ? L('Guardar cambios', 'Save changes') : L('Crear acción', 'Create action')}</Btn>
      </>}>
      <form id="custom-action-form" onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
          <Field label={L('Nombre', 'Name')} error={err.name}>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder={L('publicar-pruebas', 'deploy-staging')} style={inputStyle} />
          </Field>
          <Field label={L('Descripción', 'Description')}>
            <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder={L('Qué hace, en una frase', 'What it does, in one line')} style={inputStyle} />
          </Field>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(150px, .7fr) minmax(220px, 1.3fr)', gap: 12 }}>
          <Field label={L('Programa', 'Program')} error={err.command}>
            <input className="mono" value={command} onChange={(e) => setCommand(e.target.value)} placeholder="python3" style={inputStyle} />
          </Field>
          <Field label={L('Argumentos', 'Arguments')}>
            <input className="mono" value={argsText} onChange={(e) => setArgsText(e.target.value)} placeholder="scripts/deploy.py --env staging" style={inputStyle} />
          </Field>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 11.5 }}>
          <span style={{ color: 'var(--muted)' }}>{L('Insertar:', 'Insert:')}</span>
          {['{PROJECT_ROOT}', '{PROJECT_ID}', '{ORCH_ROOT}'].map((tok) => (
            <button key={tok} type="button" className="hv mono" onClick={() => insertVar(tok)} style={{ padding: '2px 7px', borderRadius: 5, border: '1px solid rgba(124,124,240,.4)', color: 'var(--acc)', fontSize: 11 }}>
              {tok}
            </button>
          ))}
        </div>

        <div className="mono" style={{ padding: '8px 11px', borderRadius: 8, border: '1px solid var(--line)', background: 'var(--bg)', fontSize: 11.5, color: 'var(--muted)' }}>
          $ {command.trim() || L('programa', 'program')} {argsText.trim()}
        </div>

        <Field group label={L('Proyecto', 'Project')} error={err.project}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <Seg label={L('Proyecto', 'Project')} value={projMode} onChange={setProjMode} options={[['none', L('Ninguno', 'None')], ['ask', L('Preguntar al ejecutar', 'Ask on run')], ['fixed', L('Siempre este', 'Always this')]]} />
            {projMode === 'fixed' && (
              <select aria-label={L('Proyecto fijo', 'Fixed project')} value={projectId} onChange={(e) => setProjectId(e.target.value)} style={{ ...inputStyle, width: 'auto', minWidth: 180 }}>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            )}
          </div>
        </Field>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 160px', gap: 12, alignItems: 'start' }}>
          <Field group label={L('Carpeta de trabajo', 'Working directory')}>
            <Seg label={L('Carpeta de trabajo', 'Working directory')} value={cwd} onChange={setCwd} options={[['project', L('Carpeta del proyecto', 'Project folder')], ['orch', L('Carpeta del orquestador', 'Orchestrator folder')]]} />
          </Field>
          <Field label={L('Tiempo límite (s)', 'Timeout (s)')} error={err.timeout}>
            <input type="number" min={5} max={600} value={timeout} onChange={(e) => setTimeoutVal(e.target.value)} style={inputStyle} />
          </Field>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 4 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}>
            <Switch on={external} label={L('Usa servicios externos', 'Uses external services')} onToggle={() => setExternal((v) => !v)} />
            <span style={{ fontSize: 12.5 }}>{L('Usa servicios externos (pide confirmación al ejecutar)', 'Uses external services (asks confirmation before running)')}</span>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}>
            <Switch on={saveArtifact} label={L('Guardar salida como artefacto', 'Save output as artifact')} onToggle={() => setSaveArtifact((v) => !v)} />
            <span style={{ fontSize: 12.5 }}>{L('Guardar la salida como artefacto', 'Save output as artifact')}</span>
          </label>
        </div>

        {err.form && <div role="alert" style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid rgba(240,82,82,.45)', background: 'rgba(240,82,82,.08)', color: '#F05252', fontSize: 12 }}>{err.form}</div>}
      </form>
    </Modal>
  )
}

function RunProjectModal({ action, projects, defaultProject, onClose, onRun }) {
  const { L } = useT()
  const [pid, setPid] = useState(defaultProject || projects[0]?.id || '')
  return (
    <Modal title={L(`Ejecutar ${action.name}`, `Run ${action.name}`)} kicker={L('Elegir proyecto', 'Choose project')} onClose={onClose} width={440}
      footer={<>
        <span style={{ marginLeft: 'auto' }} />
        <Btn type="button" onClick={onClose}>{L('Cancelar', 'Cancel')}</Btn>
        <Btn primary type="button" disabled={!pid} onClick={() => onRun(pid)}><PlayIcon />{L('Ejecutar', 'Run')}</Btn>
      </>}>
      <Field label={L('¿En qué proyecto quieres lanzar esta acción?', 'Which project should this action run on?')}>
        <select value={pid} onChange={(e) => setPid(e.target.value)} style={inputStyle}>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </Field>
    </Modal>
  )
}
