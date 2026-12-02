import { useEffect, useMemo, useState } from 'react'
import { api, setBaseUrl } from '../lib/api'
import { useData, useLive, useToast } from '../lib/live'
import { useSettings } from '../lib/settings'
import { ago, home } from '../lib/util'
import { useT } from '../lib/i18n'
import AnalyzersSection from '../components/AnalyzersSection'
import { useConfirm } from '../components/Confirm'
import { PairBrowser, usePanelSession } from '../components/PairBrowser'
import Icon from '../components/Icons'
import InfoNote from '../components/InfoNote'
import ConnectorModal from '../components/ConnectorModal'
import { AgentModal, HookPreviewModal } from '../components/AgentModals'
import { Seg, inputStyle } from '../components/Form'
import {
  AUTO_DELIVERY_TYPES, AgentAvatar, Card, CardHead, CardRow, ChipInput,
  DELIVERY_FILE_LABEL, DeliveryBadge, IntegrationItem, Switch,
} from '../components/Shared'

const LOCAL_URL = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/

const TABS = [
  ['general', 'General', 'General', 'gear'],
  ['agents', 'Agentes', 'Agents', 'users'],
  ['integrations', 'Integraciones', 'Integrations', 'plug'],
  ['report', 'Reporte y Basecamp', 'Report & Basecamp', 'fileText'],
  ['analyzers', 'Analizadores', 'Analyzers', 'network'],
  ['system', 'Sistema', 'System', 'monitor'],
  ['trash', 'Papelera', 'Trash', 'trash'],
  ['backup', 'Copias de seguridad', 'Backups', 'archive'],
]

const ARG_TO_TAB = {
  general: 'general',
  notifications: 'general',
  agents: 'agents',
  integrations: 'integrations',
  gitlab: 'integrations',
  github: 'integrations',
  basecamp: 'integrations',
  report: 'report',
  analyzers: 'analyzers',
  system: 'system',
  trash: 'trash',
  backup: 'backup',
}

const CHECK_LABELS_EN = {
  notifications: 'System notifications',
  credentials: 'Secure credential storage',
  pdf: 'Export to PDF',
  git: 'Git',
  node: 'Node.js (dashboard & connectors)',
}

const MESES_ES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const MESES_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

export default function Settings({ allProjects, setCrumb, openOnboarding, theme, setTheme, arg, go }) {
  const { en, L } = useT()
  const [tab, setTab] = useState(() => ARG_TO_TAB[arg] ?? 'general')
  useEffect(() => {
    if (arg && ARG_TO_TAB[arg]) setTab(ARG_TO_TAB[arg])
    if (arg === 'notifications') {
      setTimeout(() => document.getElementById('set-notifications')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 150)
    }
  }, [arg])
  useEffect(() => {
    const hit = TABS.find((x) => x[0] === tab)
    setCrumb(`${L('ajustes', 'settings')} / ${(hit ? (en ? hit[2] : hit[1]) : tab).toLowerCase()}`)
  }, [tab, setCrumb, en]) // eslint-disable-line react-hooks/exhaustive-deps

  const { data: trash } = useData('/api/trash', ['task', 'artifact', 'trash'])
  const { data: ints } = useData('/api/integrations', ['integration'])
  const trashCount = (trash?.tasks?.length ?? 0) + (trash?.artifacts?.length ?? 0)
  const intErrorCount = (ints?.integrations ?? []).filter((i) => i.status === 'error').length

  const pickTab = (id) => {
    setTab(id)
    go?.('settings', id === 'general' ? '' : id)
  }

  return (
    <section style={{ padding: '20px 20px 56px', display: 'flex', justifyContent: 'center' }}>
      <div style={{ width: '100%', maxWidth: 1080, display: 'flex', gap: 22, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <nav aria-label={L('Secciones de ajustes', 'Settings sections')} style={{ flex: '0 0 216px', width: 216, display: 'flex', flexDirection: 'column', gap: 3, position: 'sticky', top: 18 }}>
          {TABS.map(([id, esL, enL, icon]) => {
            const on = tab === id
            return (
              <button key={id} type="button" className={`nav hv ${on ? 'on' : ''}`} onClick={() => pickTab(id)} aria-current={on ? 'page' : undefined}
                style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '8px 11px', borderRadius: 7, color: on ? 'var(--fg)' : 'var(--muted)', textAlign: 'left', fontSize: 13 }}>
                <Icon name={icon} size={15} />
                <span style={{ flex: 1 }}>{en ? enL : esL}</span>
                {id === 'integrations' && intErrorCount > 0 && (
                  <span className="mono" style={{ fontSize: 10, padding: '1px 6px', borderRadius: 999, background: 'rgba(240,82,82,.16)', color: '#F05252' }}>{intErrorCount}</span>
                )}
                {id === 'trash' && trashCount > 0 && (
                  <span className="mono" style={{ fontSize: 10.5, color: 'var(--muted)' }}>{trashCount}</span>
                )}
              </button>
            )
          })}
        </nav>

        <div style={{ flex: '1 1 540px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 18 }}>
          {tab === 'general' && <GeneralSection allProjects={allProjects} openOnboarding={openOnboarding} theme={theme} setTheme={setTheme} />}
          {tab === 'agents' && <AgentsSection />}
          {tab === 'integrations' && <IntegrationsSection />}
          {tab === 'report' && <ReportBasecampSection />}
          {tab === 'analyzers' && <AnalyzersSection />}
          {tab === 'system' && <SystemSection />}
          {tab === 'trash' && <TrashCard allProjects={allProjects} />}
          {tab === 'backup' && <BackupCard />}
        </div>
      </div>
    </section>
  )
}

// ── 1. General ──────────────────────────────────────────────────────────────

function GeneralSection({ allProjects, openOnboarding, theme, setTheme }) {
  const { L } = useT()
  const { settings: s, update, regenToken, reload } = useSettings()
  const session = usePanelSession()
  const live = useLive()
  const toast = useToast()
  const confirm = useConfirm()
  const [url, setUrl] = useState(s.backend_url ?? '')
  const [showToken, setShowToken] = useState(false)
  useEffect(() => { setUrl(s.backend_url ?? '') }, [s.backend_url])

  const notif = { enabled: false, questions: true, reviews: true, tests: true, done: false, ...(s.notifications ?? {}) }
  const [perm, setPerm] = useState(() => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission))
  const toggleNotif = async () => {
    if (!notif.enabled && perm !== 'granted' && perm !== 'unsupported') {
      const r = await Notification.requestPermission(); setPerm(r)
    }
    save({ notifications: { enabled: !notif.enabled } }, notif.enabled ? L('Avisos desactivados', 'Notifications disabled') : L('Avisos activados', 'Notifications enabled'))
  }

  const save = async (patch, msg) => {
    try { await update(patch); toast(msg || L('Ajuste guardado', 'Setting saved'), 'config.json') } catch (e) { toast(L('No se pudo guardar', 'Could not save'), e.message, true) }
  }
  const saveUrl = async () => {
    const v = url.trim().replace(/\/$/, '')
    if (v === s.backend_url) return
    if (!LOCAL_URL.test(v)) { toast(L('Solo direcciones locales', 'Local addresses only'), 'localhost / 127.0.0.1', true); setUrl(s.backend_url); return }
    await save({ backend_url: v }, L('URL del backend guardada', 'Backend URL saved'))
    setBaseUrl(v)
  }
  const onRegen = async () => {
    const ok = await confirm({
      always: true, danger: true, ok: L('Regenerar clave', 'Regenerate key'),
      title: L('¿Regenerar la clave de acceso?', 'Regenerate access key?'),
      detail: L('Los agentes que usen una variable ORCH_TOKEN fijada a mano deberán actualizarla. Los que leen config.json se actualizan solos.', 'Agents using a hardcoded ORCH_TOKEN env var will need to update it. Those reading config.json update automatically.'),
      prefix: 'POST', command: '/api/settings/token',
    })
    if (!ok) return
    try { await regenToken(); setShowToken(true); toast(L('Clave regenerada', 'Access key regenerated'), L('actualizada en config.json', 'updated in config.json')) } catch (e) { toast(L('No se pudo regenerar', 'Could not regenerate'), e.message, true) }
  }

  const token = s.token ?? ''
  const tokenShown = showToken ? token : token ? `${token.slice(0, 9)}••••••••••••${token.slice(-4)}` : session.sessions ? L('oculta · empareja este navegador o léela en config.json', 'hidden · pair this browser or read it in config.json') : '—'
  const unpair = async () => {
    try { await api.del('/api/panel/session'); session.reload(); reload?.(); toast(L('Navegador desemparejado', 'Browser unpaired'), L('ya no puede confirmar acciones', 'it can no longer confirm actions')) } catch (e) { toast(L('No se pudo desemparejar', 'Could not unpair'), e.message, true) }
  }
  const revokeAll = async () => {
    const ok = await confirm({
      always: true, danger: true, ok: L('Cerrar sesiones', 'Revoke sessions'),
      title: L('¿Cerrar todas las sesiones del panel?', 'Revoke all panel sessions?'),
      detail: L('Todos los navegadores, también este, tendrán que emparejarse otra vez para confirmar acciones.', 'Every browser, this one included, will have to pair again to confirm actions.'),
      prefix: 'POST', command: '/api/panel/sessions/revoke',
    })
    if (!ok) return
    try { const r = await api.post('/api/panel/sessions/revoke'); session.reload(); reload?.(); toast(L('Sesiones cerradas', 'Sessions revoked'), String(r.revoked)) } catch (e) { toast(L('No se pudieron cerrar', 'Could not revoke'), e.message, true) }
  }
  const hidden = new Set(s.hidden_projects ?? [])
  const offline = !!live.offline
  const transportLabel = live.transport === 'sse' ? 'SSE' : `polling ${live.pollS} s`
  const permLabels = {
    granted: L('navegador con permiso', 'browser allowed'),
    denied: L('solo sistema (bloqueado en navegador)', 'OS only (blocked in browser)'),
    default: L('sin permiso en navegador', 'browser permission not set'),
    unsupported: L('solo sistema', 'OS only'),
  }

  return (
    <>
      <Card>
        <CardHead title={L('Conexión', 'Connection')} sub={L('Cómo habla el panel con el backend local del orquestador.', 'How the dashboard connects to the local orchestrator backend.')}
          right={<span className="mono" style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 11, padding: '4px 9px', borderRadius: 999, border: '1px solid var(--line)', background: 'var(--bg)' }}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: offline ? '#F05252' : '#2FB67C' }} />
            {offline ? L('Sin conexión · ECONNREFUSED', 'Offline · ECONNREFUSED') : `${L('Conectado', 'Connected')} · ${live.latency ?? '–'} ms · ${transportLabel}`}
          </span>} />
        <CardRow title={<label htmlFor="set-url">{L('URL del backend', 'Backend URL')}</label>} sub={L('Solo direcciones locales. El panel no acepta hosts remotos.', 'Local addresses only. Remote hosts are rejected.')}>
          <input id="set-url" className="mono" value={url} onChange={(e) => setUrl(e.target.value)} onBlur={saveUrl} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            style={{ width: 280, maxWidth: '100%', padding: '7px 10px', borderRadius: 7, border: '1px solid var(--line)', background: 'var(--bg)', fontSize: 12, outline: 'none' }} />
        </CardRow>
        <CardRow title={L('Clave de acceso', 'Access key')} sub={<>{L('Se envía como ', 'Sent as ')}<span className="mono">Authorization: Bearer</span>{L(' en cada escritura. ', ' on every write. ')}<span className="mono">orch</span>{L(' la lee de config.json.', ' reads it from config.json.')}</>}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span className="mono" style={{ fontSize: 12, padding: '7px 10px', borderRadius: 7, border: '1px solid var(--line)', background: 'var(--bg)', minWidth: 220 }}>{tokenShown}</span>
            <button type="button" className="hv" onClick={() => setShowToken((v) => !v)} style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid var(--line)', fontSize: 12 }}>{showToken ? L('Ocultar', 'Hide') : L('Mostrar', 'Show')}</button>
            <button type="button" className="hv" onClick={() => { try { navigator.clipboard.writeText(token) } catch { /* */ } toast(L('Clave copiada', 'Key copied'), L('portapapeles', 'clipboard')) }} style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid var(--line)', fontSize: 12 }}>{L('Copiar', 'Copy')}</button>
            <button type="button" className="hv" onClick={onRegen} style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid rgba(240,82,82,.4)', color: '#F05252', fontSize: 12 }}>{L('Regenerar', 'Regenerate')}</button>
          </div>
        </CardRow>
        <CardRow title={L('Este navegador', 'This browser')} sub={session.paired
          ? L(`Emparejado: puede confirmar acciones externas y del repositorio. La sesión dura ${session.days} días.`, `Paired: it can confirm external and repository actions. The session lasts ${session.days} days.`)
          : L('Sin emparejar: no puede confirmar acciones externas ni del repositorio. Los agentes nunca pueden.', 'Not paired: it cannot confirm external or repository actions. Agents never can.')}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            {session.paired ? (
              <>
                <span className="mono" style={{ fontSize: 11, padding: '4px 9px', borderRadius: 999, border: '1px solid rgba(47,182,124,.4)', color: '#2FB67C' }}>✓ {L('Emparejado', 'Paired')}</span>
                <button type="button" className="hv" onClick={unpair} style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid var(--line)', fontSize: 12 }}>{L('Desemparejar', 'Unpair')}</button>
              </>
            ) : <PairBrowser intro={false} onPaired={session.reload} />}
            {session.sessions > 0 && <button type="button" className="hv" onClick={revokeAll} style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid rgba(240,82,82,.4)', color: '#F05252', fontSize: 12 }}>{L(`Cerrar todas (${session.sessions})`, `Revoke all (${session.sessions})`)}</button>}
          </div>
        </CardRow>
        <CardRow title={L('Actualización en vivo', 'Live updates')} sub={L('Al instante (SSE) recibe los cambios sin esperar; periódico es el respaldo.', 'Instant (SSE) receives changes immediately; periodic polling is the fallback.')}>
          <Seg label={L('Transporte', 'Transport')} value={s.transport ?? 'sse'} options={[['sse', L('Al instante (SSE)', 'Instant (SSE)')], ['poll', L('Periódica', 'Periodic')]]} onChange={(v) => save({ transport: v }, `${L('Transporte', 'Transport')}: ${v === 'sse' ? 'SSE' : 'polling'}`)} />
        </CardRow>
        <CardRow title={L('Intervalo periódico', 'Polling interval')} sub={s.transport === 'poll' ? L('Activo', 'Active') : L('Solo se usa si SSE falla', 'Used only if SSE falls back')} last>
          <Seg label={L('Intervalo', 'Interval')} value={String(s.poll_s ?? 3)} options={[['2', '2 s'], ['3', '3 s'], ['5', '5 s']]} onChange={(v) => save({ poll_s: Number(v) }, `${L('Intervalo', 'Interval')}: ${v} s`)} />
        </CardRow>
      </Card>

      <Card>
        <CardHead title={L('Proyectos', 'Projects')} sub={L('Ocultar un proyecto lo saca del tablero y de los filtros, no lo borra.', 'Hiding a project removes it from the board and filters without deleting it.')}
          right={<button type="button" className="hv" onClick={openOnboarding} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 11px', borderRadius: 7, border: '1px solid var(--line)', fontSize: 12 }}><Icon name="plus" size={12} stroke={2.2} />{L('Añadir proyecto', 'Add project')}</button>} />
        {allProjects.map((p, i) => {
          const visible = !hidden.has(p.id)
          return (
            <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '11px 18px', borderBottom: i === allProjects.length - 1 ? 0 : '1px solid var(--line)', flexWrap: 'wrap' }}>
              <span style={{ width: 10, height: 10, borderRadius: 3, background: p.color, flex: 'none' }} />
              <span style={{ fontWeight: 500, minWidth: 130 }}>{p.name}</span>
              <span className="mono trunc" style={{ fontSize: 11.5, color: 'var(--muted)', flex: 1, minWidth: 160 }} title={p.path}>{home(p.path)}</span>
              <span className="mono" style={{ fontSize: 11, color: 'var(--muted)', minWidth: 110 }}>{p.stack || '—'}</span>
              <Switch on={visible} label={L(`Mostrar ${p.name} en el panel`, `Show ${p.name} in dashboard`)} onToggle={() => {
                const next = visible ? [...hidden, p.id] : [...hidden].filter((x) => x !== p.id)
                save({ hidden_projects: next }, visible ? L(`${p.short} oculto del panel`, `${p.short} hidden from dashboard`) : L(`${p.short} visible en el panel`, `${p.short} visible in dashboard`))
              }} />
            </div>
          )
        })}
        {!allProjects.length && <div style={{ padding: 18, color: 'var(--muted)' }}>{L('Aún no hay proyectos registrados.', 'No projects registered yet.')}</div>}
      </Card>

      <Card>
        <CardHead title={L('Flujo con los agentes', 'Agent workflow')} sub={L('Cuándo debe esperar el agente tu visto bueno antes de implementar.', 'When an agent must wait for your plan approval before implementing.')} />
        <CardRow title={L('Requerir aprobación del plan', 'Require plan approval')} last sub={
          s.plan_review === 'never' ? L('Los agentes implementan sin esperar.', 'Agents implement without waiting.')
            : s.plan_review === 'always' ? L('Todas las tareas esperan tu aprobación (orch claim queda bloqueado hasta entonces).', 'All tasks wait for your approval (orch claim is blocked until approved).')
              : L('Solo las tareas de prioridad alta y crítica esperan tu aprobación.', 'Only high and urgent priority tasks wait for approval.')
        }>
          <Seg label={L('Aprobación', 'Approval')} value={s.plan_review ?? 'high'} options={[['never', L('Nunca', 'Never')], ['high', L('Alta y crítica', 'High & urgent')], ['always', L('Siempre', 'Always')]]} onChange={(v) => save({ plan_review: v }, L('Aprobación del plan actualizada', 'Plan approval updated'))} />
        </CardRow>
      </Card>

      <div id="set-notifications" style={{ scrollMarginTop: 16 }}><Card>
        <CardHead title={L('Avisos', 'Notifications')} sub={L('En el navegador si el panel está en otra pestaña, y en el sistema cuando el panel está cerrado.', 'In the browser when the dashboard is in another tab, and via OS when closed.')}
          right={<span className="mono" style={{ fontSize: 11, color: perm === 'granted' ? '#2FB67C' : perm === 'denied' ? '#F05252' : 'var(--muted)' }}>{permLabels[perm]}</span>} />
        <CardRow title={L('Activar avisos', 'Enable notifications')} sub={perm === 'denied' ? L('El navegador bloqueó los suyos, pero seguirás recibiendo avisos del sistema con el panel cerrado.', 'Browser notifications are blocked, but OS notifications still work when closed.') : L('Se envían en el navegador con el panel abierto y en el sistema cuando está cerrado.', 'Sent in the browser while open and via OS when closed.')}>
          <Switch on={notif.enabled} label={L('Activar avisos', 'Enable notifications')} onToggle={toggleNotif} />
        </CardRow>
        {[
          ['questions', L('Un agente te escribe o te pregunta algo', 'An agent messages or asks you a question')],
          ['reviews', L('Un plan espera tu aprobación', 'A plan is waiting for your approval')],
          ['tests', L('Fallan los tests de una tarea', 'Task tests fail')],
          ['done', L('Una tarea se completa', 'A task is completed')],
        ].map(([k, l]) => (
          <CardRow key={k} title={l}>
            <Switch on={notif[k]} locked={!notif.enabled} label={l} onToggle={() => notif.enabled && save({ notifications: { [k]: !notif[k] } })} />
          </CardRow>
        ))}
        <CardRow title={L('Probar', 'Test')} last sub={L('Envía un aviso de prueba.', 'Send a test notification.')}>
          <button type="button" className="hv" disabled={perm !== 'granted'} onClick={() => new Notification('Orchestrator', { body: L('Así se verán los avisos.', 'This is how notifications will appear.'), tag: 'orch-test' })} style={{ padding: '6px 10px', borderRadius: 7, border: '1px solid var(--line)', fontSize: 12 }}>{L('Enviar aviso de prueba', 'Send test notification')}</button>
        </CardRow>
      </Card></div>

      <Card>
        <CardHead title={L('Seguridad de ejecución', 'Run safety')} sub={L('El panel puede lanzar comandos en tu máquina. Estos límites evitan que otra web los dispare.', 'The dashboard can run local commands. These guardrails prevent other websites from triggering them.')} />
        <CardRow title={L('Confirmar antes de ejecutar conectores y acciones', 'Confirm before running connectors and actions')} sub={L('Muestra el comando exacto y pide confirmación antes de lanzarlo.', 'Shows the exact command and asks for confirmation before running.')}>
          <Switch on={s.confirm_run !== false} label={L('Confirmar antes de ejecutar', 'Confirm before running')} onToggle={() => save({ confirm_run: s.confirm_run === false }, s.confirm_run === false ? L('Confirmación activada', 'Confirmation enabled') : L('Confirmación desactivada', 'Confirmation disabled'))} />
        </CardRow>
        <CardRow title={L('Escuchar solo en 127.0.0.1', 'Listen on 127.0.0.1 only')} badge={L('BLOQUEADO', 'LOCKED')} sub={L('Exponer el backend a la red permitiría ejecutar comandos desde otros equipos.', 'Exposing the backend to the network would allow remote command execution.')}>
          <Switch on locked label={L('Escuchar solo en localhost', 'Listen on localhost only')} onToggle={() => toast(L('Este ajuste está bloqueado', 'This setting is locked'), L('protege la ejecución local', 'protects local execution'))} />
        </CardRow>
        <CardRow title={L('Rechazar peticiones de otros orígenes', 'Block requests from other origins')} badge={L('BLOQUEADO', 'LOCKED')} last sub={<>{L('Valida ', 'Validates ')}<span className="mono">Origin</span>{L(' y ', ' and ')}<span className="mono">Host</span>{L(', y exige la cabecera ', ', and requires the ')}<span className="mono">X-Orchestrator-Client</span>{L('.', ' header.')}</>}>
          <Switch on locked label={L('Rechazar otros orígenes', 'Block other origins')} onToggle={() => toast(L('Este ajuste está bloqueado', 'This setting is locked'), L('protege la ejecución local', 'protects local execution'))} />
        </CardRow>
      </Card>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: 18 }}>
        <Card>
          <CardHead title={L('Idioma y apariencia', 'Language & appearance')} />
          <CardRow title={L('Idioma', 'Language')}>
            <Seg label={L('Idioma', 'Language')} value={s.language === 'en' ? 'en' : 'es'} options={[['es', 'Español'], ['en', 'English']]} onChange={(v) => save({ language: v }, v === 'en' ? 'Language set to English' : 'Idioma cambiado a Español')} />
          </CardRow>
          <CardRow title={L('Tema', 'Theme')}>
            <Seg label={L('Tema', 'Theme')} value={theme} options={[['dark', L('Oscuro', 'Dark')], ['light', L('Claro', 'Light')]]} onChange={(v) => { setTheme(v); update({ theme: v }).catch(() => {}) }} />
          </CardRow>
          <CardRow title={L('Densidad', 'Density')} sub={L('Afecta a tarjetas y tablas', 'Applies to cards and tables')} last>
            <Seg label={L('Densidad', 'Density')} value={s.density ?? 'comfy'} options={[['comfy', L('Cómoda', 'Comfortable')], ['compact', L('Compacta', 'Compact')]]} onChange={(v) => save({ density: v }, v === 'compact' ? L('Densidad compacta', 'Compact density') : L('Densidad cómoda', 'Comfortable density'))} />
          </CardRow>
        </Card>
        <Card>
          <CardHead title={L('Atajos de teclado', 'Keyboard shortcuts')} />
          <div style={{ padding: '8px 18px 12px', display: 'flex', flexDirection: 'column' }}>
            {[
              ['Command palette', '⌘K'],
              [L('Nueva tarea (en el tablero)', 'New task (on board)'), 'n'],
              [L('Guardar documento', 'Save document'), '⌘S'],
              [L('Cerrar panel o modal', 'Close panel or modal'), 'esc'],
              [L('Navegar resultados', 'Navigate results'), '↑ ↓ ↵'],
            ].map(([l, k], i, a) => (
              <div key={l} style={{ display: 'flex', alignItems: 'center', padding: '7px 0', borderBottom: i < a.length - 1 ? '1px solid var(--line)' : 0 }}>
                <span style={{ flex: 1 }}>{l}</span><span className="mono" style={{ fontSize: 11, padding: '1px 7px', borderRadius: 4, border: '1px solid var(--line)' }}>{k}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>
      <InfoNote compact items={[{ label: L('Dónde se guardan los ajustes', 'Where settings are saved'), text: <span className="mono">{home(s.config_file ?? '~/.ai-orchestrator/config.json')}</span> }]} />
    </>
  )
}

// ── 2. Agentes ──────────────────────────────────────────────────────────────

function AgentsSection() {
  const { L } = useT()
  const { data, reload } = useData('/api/agents', ['agent', 'settings'])
  const toast = useToast()
  const confirm = useConfirm()
  const [modal, setModal] = useState(null)
  const [hookModal, setHookModal] = useState(null)

  const configured = (data?.agents ?? []).filter((a) => a.configured !== false)

  const toggle = async (a) => {
    try {
      await api.patch(`/api/agents/${encodeURIComponent(a.name)}`, { enabled: !a.enabled })
      toast(`${a.name} ${a.enabled ? L('desactivado', 'disabled') : L('activado', 'enabled')}`)
      reload()
    } catch (e) { toast(L('No se pudo cambiar', 'Could not update'), e.message, true) }
  }

  const remove = async (a) => {
    const ok = await confirm({
      always: true, danger: true, ok: L('Quitar agente', 'Remove agent'),
      title: L(`¿Quitar a ${a.name}?`, `Remove ${a.name}?`),
      detail: L('Su historial de tareas y mensajes se conserva, pero dejará de aparecer en tus agentes configurados.', 'Its task and message history is kept, but it will no longer appear in your configured agents.'),
      prefix: 'DELETE', command: `/api/agents/config/${a.name}`,
    })
    if (!ok) return
    try {
      await api.del(`/api/agents/config/${encodeURIComponent(a.name)}`)
      toast(L(`${a.name} quitado`, `${a.name} removed`), L('su historial se conserva', 'history preserved'))
      reload()
    } catch (e) { toast(L('No se pudo quitar', 'Could not remove'), e.message, true) }
  }

  return (
    <>
      <Card>
        <CardHead title={L('Tus agentes', 'Your agents')} sub={L('Define qué agentes aparecen en el tablero, su color y cómo reciben tus mensajes.', 'Choose which agents appear on the board, their color, and how they receive messages.')}
          right={
            <button type="button" className="btnp" onClick={() => setModal({})} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 7, background: 'var(--acc)', color: 'var(--accfg)', fontWeight: 500, fontSize: 12 }}>
              <Icon name="plus" size={12} stroke={2.2} />{L('Añadir agente', 'Add agent')}
            </button>
          } />
        {!data && <div style={{ padding: 18 }}><div className="skel" style={{ height: 54 }} /></div>}
        {data && !configured.length && <div style={{ padding: 18, color: 'var(--muted)', fontSize: 12.5 }}>{L('Aún no has configurado agentes.', 'No agents configured yet.')}</div>}
        {configured.map((a, i) => {
          const isAuto = AUTO_DELIVERY_TYPES.has(a.delivery)
          return (
            <div key={a.name} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '13px 18px', borderBottom: i === configured.length - 1 ? 0 : '1px solid var(--line)', flexWrap: 'wrap', opacity: a.enabled ? 1 : 0.65 }}>
              <AgentAvatar name={a.name} color={a.color || '#8B93A1'} presence={a.presence} size={34} />
              <div style={{ flex: 1, minWidth: 180 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 600 }}>{a.name}</span>
                  <DeliveryBadge delivery={a.delivery} installed={a.auto_delivery} />
                </div>
                <div className="trunc" style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>{a.role || L('Sin rol definido', 'No role set')}</div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                {isAuto && (
                  <button type="button" className="hv" onClick={() => setHookModal({ name: a.name, action: 'install' })} style={{ padding: '5px 9px', borderRadius: 6, border: '1px solid var(--line)', fontSize: 12 }}>
                    {a.auto_delivery ? L('Reparar enlace', 'Repair hook') : L('Instalar enlace', 'Install hook')}
                  </button>
                )}
                <button type="button" className="hv" onClick={() => setModal({ agent: a })} style={{ padding: '5px 9px', borderRadius: 6, border: '1px solid var(--line)', fontSize: 12 }}>{L('Editar', 'Edit')}</button>
                <button type="button" className="hv" onClick={() => toggle(a)} style={{ padding: '5px 9px', borderRadius: 6, border: '1px solid var(--line)', fontSize: 12, color: 'var(--muted)' }}>{a.enabled ? L('Desactivar', 'Disable') : L('Activar', 'Enable')}</button>
                <button type="button" className="hv" onClick={() => remove(a)} style={{ padding: '5px 9px', borderRadius: 6, border: '1px solid rgba(240,82,82,.4)', color: '#F05252', fontSize: 12 }}>{L('Quitar', 'Remove')}</button>
              </div>
            </div>
          )
        })}
      </Card>

      {modal && <AgentModal agent={modal.agent} existingNames={configured.map((a) => a.name)} onClose={() => setModal(null)} onSaved={reload} onOpenHook={(n, act) => setHookModal({ name: n, action: act })} />}
      {hookModal && <HookPreviewModal agentName={hookModal.name} action={hookModal.action} onClose={() => setHookModal(null)} onApplied={reload} />}
    </>
  )
}

// ── 3. Integraciones ────────────────────────────────────────────────────────

function IntegrationsSection() {
  const { L } = useT()
  const { data, reload } = useData('/api/integrations', ['integration'])
  const toast = useToast()
  const confirm = useConfirm()
  const [modal, setModal] = useState(null)
  const [testing, setTesting] = useState('')

  const list = data?.integrations ?? []
  const broken = list.filter((i) => i.status === 'error')

  const testOne = async (item) => {
    setTesting(item.id)
    try {
      const r = await api.post(`/api/integrations/${item.id}/test`, {})
      toast(r.last_test?.ok ? L(`${item.name} conectada`, `${item.name} connected`) : L(`${item.name} falló`, `${item.name} failed`), r.last_test?.detail, !r.last_test?.ok)
      reload()
    } catch (e) { toast(L('No se pudo probar', 'Test failed'), e.message, true) } finally { setTesting('') }
  }

  const removeOne = async (item) => {
    const ok = await confirm({
      always: true, danger: true, ok: L('Quitar integración', 'Remove integration'),
      title: L(`¿Quitar ${item.name}?`, `Remove ${item.name}?`),
      detail: L(`Las claves se borrarán de este equipo.${item.legacy_keychain ? ' También se borran las credenciales antiguas del llavero (cuenta «basecamp»).' : ''}`, `Keys will be deleted from this machine.${item.legacy_keychain ? ' The old keychain credentials (account “basecamp”) are deleted too.' : ''}`),
      prefix: 'DELETE', command: `/api/integrations/${item.id}`,
    })
    if (!ok) return
    try {
      await api.del(`/api/integrations/${item.id}`)
      toast(L(`${item.name} quitada`, `${item.name} removed`), L('claves eliminadas de este equipo', 'keys deleted from this machine'))
      reload()
    } catch (e) { toast(L('No se pudo quitar', 'Could not remove'), e.message, true) }
  }

  const storeTxt = data?.store === 'keyring' ? L('el llavero del sistema', 'the system keychain') : L('config.json (solo este equipo)', 'config.json (this machine only)')

  return (
    <>
      {broken.map((b) => (
        <div key={b.id} role="alert" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderRadius: 10, border: '1px solid rgba(210,153,34,.45)', background: 'rgba(210,153,34,.09)', flexWrap: 'wrap' }}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#D29922', flex: 'none' }} />
          <span style={{ flex: 1, fontSize: 12.5 }}>{b.last_test?.detail || L(`No se pudo conectar con ${b.name}.`, `Could not connect to ${b.name}.`)}</span>
          <button type="button" className="btnp" disabled={testing === b.id} onClick={() => testOne(b)} style={{ padding: '5px 11px', borderRadius: 7, background: '#D29922', color: '#0B0D11', fontWeight: 500, fontSize: 12 }}>
            {testing === b.id ? L('Probando…', 'Testing…') : L('Reintentar', 'Retry')}
          </button>
        </div>
      ))}

      <Card>
        <CardHead title={L('Integraciones', 'Integrations')} sub={L(`Conecta GitLab, GitHub o Basecamp. Las claves se guardan en ${storeTxt}.`, `Connect GitLab, GitHub, or Basecamp. Keys are stored in ${storeTxt}.`)} />
        {!data && <div style={{ padding: 18 }}><div className="skel" style={{ height: 140 }} /></div>}
        {list.map((item, i) => (
          <IntegrationItem
            key={item.id}
            item={item}
            variant="row"
            last={i === list.length - 1}
            testing={testing === item.id}
            onConfigure={setModal}
            onTest={testOne}
            onRemove={removeOne}
          />
        ))}
        {data && (
          <div style={{ padding: '12px 18px', borderTop: '1px solid var(--line)', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, color: 'var(--muted)', flex: 1, minWidth: 240, lineHeight: 1.5 }}>
              {L('¿Proyectos en otro servidor o con otra cuenta? Añade otra conexión. Cada proyecto usa la que coincide con su remoto, o la que elijas en Repositorio.',
                'Projects on another server or account? Add another connection. Each project uses the one matching its remote, or the one you pick in Repository.')}
            </span>
            {[['gitlab', 'GitLab', 'https://gitlab.ejemplo.com'], ['github', 'GitHub', 'https://api.github.com']].map(([provider, label, example]) => (
              <button key={provider} type="button" className="hv"
                onClick={() => setModal({ id: '', provider, primary: false, name: '', url: '', url_example: example, configured: false, store: data.store, keys: [], fields: ['name', 'url', 'token'] })}
                style={{ padding: '6px 11px', borderRadius: 7, border: '1px solid var(--line)', fontSize: 12 }}>
                + {L(`Otra conexión de ${label}`, `Another ${label} connection`)}
              </button>
            ))}
          </div>
        )}
      </Card>

      {modal && <ConnectorModal item={modal} onClose={() => setModal(null)} onSaved={reload} />}
    </>
  )
}

// ── 4. Reporte y Basecamp ───────────────────────────────────────────────────

function ReportBasecampSection() {
  const { en, L } = useT()
  const { settings: s, update } = useSettings()
  const { data: bc, reload: reloadBc } = useData('/api/basecamp/status', ['settings'])
  const toast = useToast()

  const defaultRepLang = en ? 'en' : 'es'
  const defaultRepTitle = en ? 'Monthly report · {mes}' : 'Reporte mensual · {mes}'
  const rep = s.report ?? { hours: 160, language: defaultRepLang, title: defaultRepTitle }
  const [hours, setHours] = useState(String(rep.hours ?? 160))
  const [repLang, setRepLang] = useState(rep.language ?? defaultRepLang)
  const [title, setTitle] = useState(rep.title ?? defaultRepTitle)
  const [savingRep, setSavingRep] = useState(false)

  const [rules, setRules] = useState([])
  const [exclude, setExclude] = useState([])
  const [projectId, setProjectId] = useState('')
  const [listaId, setListaId] = useState('')
  const [defaultTodoset, setDefaultTodoset] = useState('')
  const [sprints, setSprints] = useState([])
  const [showAdv, setShowAdv] = useState(false)
  const [accountId, setAccountId] = useState('')
  const [userAgent, setUserAgent] = useState('')
  const [savingBc, setSavingBc] = useState(false)

  useEffect(() => {
    setHours(String(rep.hours ?? 160))
    setRepLang(rep.language ?? defaultRepLang)
    setTitle(rep.title ?? defaultRepTitle)
  }, [rep.hours, rep.language, rep.title, defaultRepLang, defaultRepTitle])

  useEffect(() => {
    if (!bc) return
    setRules((bc.rules ?? []).map((r) => ({ match: [...(r.match ?? [])], group: r.group ?? '' })))
    setExclude([...(bc.exclude ?? [])])
    setProjectId(bc.project_id ? String(bc.project_id) : '')
    setListaId(bc.lista_id ? String(bc.lista_id) : '')
    setDefaultTodoset(bc.todoset_id ? String(bc.todoset_id) : '')
    setAccountId(bc.account_id ? String(bc.account_id) : '')
    setUserAgent(s.basecamp?.user_agent ?? '')
    const map = bc.sprint_todosets ?? {}
    setSprints(Object.entries(map).map(([name, id]) => ({ name, id: String(id) })))
  }, [bc, s.basecamp?.user_agent])

  const numHours = Number(hours)
  const hoursInvalid = !hours.trim() || Number.isNaN(numHours) || numHours < 1 || numHours > 744

  const previewTitle = useMemo(() => {
    const now = new Date()
    const m = repLang === 'en' ? `${MESES_EN[now.getMonth()]} ${now.getFullYear()}` : `${MESES_ES[now.getMonth()]} ${now.getFullYear()}`
    return (title || defaultRepTitle).replace(/\{mes\}/gi, m)
  }, [title, repLang, defaultRepTitle])

  const saveReport = async () => {
    if (hoursInvalid || !title.trim()) return
    setSavingRep(true)
    try {
      await update({ report: { hours: Math.round(numHours), language: repLang, title: title.trim() } })
      toast(L('Plantilla del reporte guardada', 'Report template saved'), 'config.json')
    } catch (e) { toast(L('No se pudo guardar', 'Could not save'), e.message, true) } finally { setSavingRep(false) }
  }

  const saveBasecamp = async () => {
    setSavingBc(true)
    try {
      const cleanRules = rules.map((r) => ({ match: r.match.filter(Boolean), group: r.group.trim() })).filter((r) => r.match.length && r.group)
      const sprintMap = {}
      sprints.forEach((sp) => { if (sp.name.trim() && /^\d+$/.test(sp.id.trim())) sprintMap[sp.name.trim()] = Number(sp.id.trim()) })
      const body = { rules: cleanRules, exclude: exclude.filter(Boolean), sprint_todosets: sprintMap }
      if (/^\d+$/.test(projectId.trim())) body.project_id = Number(projectId.trim())
      if (/^\d+$/.test(listaId.trim())) body.lista_id = Number(listaId.trim())
      if (/^\d+$/.test(defaultTodoset.trim())) body.todoset_id = Number(defaultTodoset.trim())
      if (/^\d+$/.test(accountId.trim())) body.account_id = Number(accountId.trim())
      if (userAgent.trim()) body.user_agent = userAgent.trim()
      await api.patch('/api/basecamp/config', body)
      toast(L('Reglas de Basecamp guardadas', 'Basecamp rules saved'), L(`${cleanRules.length} reglas · ${exclude.length} exclusiones`, `${cleanRules.length} rules · ${exclude.length} exclusions`))
      reloadBc()
    } catch (e) { toast(L('No se pudo guardar', 'Could not save'), e.message, true) } finally { setSavingBc(false) }
  }

  const sampleSections = en
    ? ['Mobile app', 'Web app', 'Payments API', 'Internal team notes']
    : ['App móvil', 'App web', 'API de pagos', 'Notas internas del equipo']
  const classify = (sec) => {
    const low = sec.toLowerCase()
    if (exclude.some((k) => k && low.includes(k.toLowerCase()))) return { group: null, excluded: true }
    for (const r of rules) {
      if (r.group.trim() && r.match.some((k) => k && low.includes(k.toLowerCase()))) return { group: r.group.trim(), excluded: false }
    }
    return { group: null, excluded: false }
  }

  return (
    <>
      <Card>
        <CardHead title={L('Plantilla del reporte mensual', 'Monthly report template')} sub={L('Se usa en la acción monthly-report y al redactar el reporte mensual.', 'Used by monthly-report and when publishing to Basecamp.')}
          right={<button type="button" className="btnp" disabled={savingRep || hoursInvalid || !title.trim()} onClick={saveReport} style={{ padding: '6px 12px', borderRadius: 7, background: 'var(--acc)', color: 'var(--accfg)', fontWeight: 500, fontSize: 12 }}>{savingRep ? L('Guardando…', 'Saving…') : L('Guardar', 'Save')}</button>} />
        <div style={{ padding: 18, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 18, alignItems: 'start' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <span style={{ fontSize: 12, fontWeight: 500 }}>{L('Horas del mes', 'Monthly hours')}</span>
              <input type="number" min={1} max={744} value={hours} onChange={(e) => setHours(e.target.value)}
                style={{ ...inputStyle, maxWidth: 140, borderColor: hoursInvalid ? '#F05252' : 'var(--line)' }} />
              {hoursInvalid && <span style={{ fontSize: 11.5, color: '#F05252' }}>{L('Debe estar entre 1 y 744 horas.', 'Must be between 1 and 744 hours.')}</span>}
            </label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <span style={{ fontSize: 12, fontWeight: 500 }}>{L('Idioma del reporte', 'Report language')}</span>
              <div style={{ alignSelf: 'flex-start' }}>
                <Seg label={L('Idioma del reporte', 'Report language')} value={repLang} options={[['es', 'Español'], ['en', 'English']]} onChange={setRepLang} />
              </div>
            </div>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <span style={{ fontSize: 12, fontWeight: 500 }}>{L('Título', 'Title')}</span>
              <input value={title} onChange={(e) => setTitle(e.target.value)} style={inputStyle} />
              <span style={{ fontSize: 11.5, color: 'var(--muted)' }}><span className="mono">{'{mes}'}</span> {L('se sustituye por el mes del reporte.', 'is replaced by the report month.')}</span>
            </label>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>{L('Vista previa del título', 'Title preview')}</span>
            <div className="paper" style={{ padding: '16px 18px', borderRadius: 8, background: '#FFFFFF', border: '1px solid var(--line)', boxShadow: '0 4px 16px rgba(0,0,0,.18)' }}>
              <div style={{ fontSize: 16, fontWeight: 700, color: '#14171C' }}>{previewTitle}</div>
              <div className="mono" style={{ fontSize: 11, color: '#555C68', marginTop: 6 }}>{hoursInvalid ? '—' : `${Math.round(numHours)} ${L('h estimadas', 'h planned')}`} · {repLang === 'en' ? 'English' : 'Español'}</div>
            </div>
          </div>
        </div>
      </Card>

      <Card>
        <CardHead title={L('Publicación en Basecamp', 'Basecamp publishing')} sub={L('Cada sección del reporte va al grupo cuya regla coincide con su título.', 'Each report section maps to the Basecamp group whose rule matches its heading.')}
          right={<button type="button" className="btnp" disabled={savingBc} onClick={saveBasecamp} style={{ padding: '6px 12px', borderRadius: 7, background: 'var(--acc)', color: 'var(--accfg)', fontWeight: 500, fontSize: 12 }}>{savingBc ? L('Guardando…', 'Saving…') : L('Guardar reglas', 'Save rules')}</button>} />
        <div style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontWeight: 600, fontSize: 13 }}>{L('Qué sección va a qué grupo', 'Section-to-group mapping')}</div>
            <div className="mono" style={{ display: 'grid', gridTemplateColumns: '1fr 220px 32px', gap: 8, fontSize: 10.5, color: 'var(--muted)', letterSpacing: '.04em', textTransform: 'uppercase' }}>
              <span>{L('Si el título contiene…', 'If heading contains…')}</span><span>{L('Grupo de Basecamp', 'Basecamp group')}</span><span />
            </div>
            {rules.map((r, i) => (
              <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 220px 32px', gap: 8, alignItems: 'start' }}>
                <ChipInput chips={r.match} onChange={(m) => setRules((list) => list.map((x, k) => (k === i ? { ...x, match: m } : x)))} />
                <input value={r.group} onChange={(e) => setRules((list) => list.map((x, k) => (k === i ? { ...x, group: e.target.value } : x)))} placeholder={L('Nombre del grupo', 'Group name')} style={{ ...inputStyle, padding: '6px 9px', fontSize: 12.5 }} />
                <button type="button" className="hv" aria-label={L('Quitar regla', 'Remove rule')} onClick={() => setRules((list) => list.filter((_, k) => k !== i))} style={{ width: 32, height: 34, borderRadius: 7, border: '1px solid rgba(240,82,82,.35)', color: '#F05252', display: 'grid', placeItems: 'center' }}>×</button>
              </div>
            ))}
            <button type="button" className="hv" onClick={() => setRules((l) => [...l, { match: [], group: '' }])} style={{ alignSelf: 'flex-start', padding: '5px 10px', borderRadius: 7, border: '1px solid var(--line)', fontSize: 12 }}>
              {L('+ Añadir regla', '+ Add rule')}
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontWeight: 600, fontSize: 13 }}>{L('No publicar secciones que contengan…', 'Skip sections containing…')}</span>
            <ChipInput chips={exclude} onChange={setExclude} placeholder={L('Añadir palabra excluida + Enter', 'Add excluded word + Enter')} danger />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 12, borderTop: '1px solid var(--line)' }}>
            <span style={{ fontWeight: 600, fontSize: 13 }}>{L('Destino', 'Destination')}</span>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <span style={{ fontSize: 12, fontWeight: 500 }}>{L('Proyecto (ID)', 'Project (ID)')}</span>
                <input className="mono" value={projectId} onChange={(e) => setProjectId(e.target.value)} placeholder="41029384" style={inputStyle} />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <span style={{ fontSize: 12, fontWeight: 500 }}>{L('Lista (ID, opcional)', 'List (ID, optional)')}</span>
                <input className="mono" value={listaId} onChange={(e) => setListaId(e.target.value)} placeholder={L('opcional', 'optional')} style={inputStyle} />
                <span style={{ fontSize: 11, color: 'var(--muted)' }}>{L('Si la indicas, cada regla crea un grupo dentro de esa lista.', 'If set, each rule creates a group inside this list.')}</span>
              </label>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="mono" style={{ display: 'grid', gridTemplateColumns: '1fr 160px 124px 32px', gap: 8, fontSize: 10.5, color: 'var(--muted)', letterSpacing: '.04em', textTransform: 'uppercase' }}>
              <span>Sprint</span><span>{L('ID del sprint (todoset)', 'Sprint ID (todoset)')}</span><span /><span />
            </div>
            {sprints.map((sp, i) => {
              const isDef = defaultTodoset && sp.id && defaultTodoset === sp.id
              return (
                <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 160px 124px 32px', gap: 8, alignItems: 'center' }}>
                  <input value={sp.name} onChange={(e) => setSprints((l) => l.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)))} placeholder="Sprint 48" style={{ ...inputStyle, padding: '6px 9px', fontSize: 12.5 }} />
                  <input className="mono" value={sp.id} onChange={(e) => setSprints((l) => l.map((x, k) => (k === i ? { ...x, id: e.target.value } : x)))} placeholder="7745120" style={{ ...inputStyle, padding: '6px 9px', fontSize: 12 }} />
                  <button type="button" className="hv" onClick={() => sp.id && setDefaultTodoset(sp.id)}
                    style={{ padding: '5px 8px', borderRadius: 6, border: `1px solid ${isDef ? 'var(--acc)' : 'var(--line)'}`, background: isDef ? 'rgba(124,124,240,.14)' : 'transparent', color: isDef ? 'var(--acc)' : 'var(--muted)', fontSize: 11.5 }}>
                    {isDef ? L('Por defecto', 'Default') : L('Usar por defecto', 'Set default')}
                  </button>
                  <button type="button" className="hv" aria-label={L('Quitar sprint', 'Remove sprint')} onClick={() => setSprints((l) => l.filter((_, k) => k !== i))} style={{ width: 32, height: 32, borderRadius: 7, border: '1px solid var(--line)', color: 'var(--muted)', display: 'grid', placeItems: 'center' }}>×</button>
                </div>
              )
            })}
            <button type="button" className="hv" onClick={() => setSprints((l) => [...l, { name: '', id: '' }])} style={{ alignSelf: 'flex-start', padding: '5px 10px', borderRadius: 7, border: '1px solid var(--line)', fontSize: 12 }}>
              {L('+ Añadir sprint', '+ Add sprint')}
            </button>
          </div>

          <div>
            <button type="button" className="hv" onClick={() => setShowAdv((v) => !v)} style={{ padding: '4px 8px', borderRadius: 6, fontSize: 12, color: 'var(--muted)' }}>
              {showAdv ? '▾' : '▸'} {L('Avanzado', 'Advanced')}
            </button>
            {showAdv && (
              <div style={{ marginTop: 10, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12, padding: 12, borderRadius: 9, background: 'var(--bg)', border: '1px solid var(--line)' }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <span style={{ fontSize: 12, fontWeight: 500 }}>Account ID</span>
                  <input className="mono" value={accountId} onChange={(e) => setAccountId(e.target.value)} style={inputStyle} />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <span style={{ fontSize: 12, fontWeight: 500 }}>User-Agent</span>
                  <input className="mono" value={userAgent} onChange={(e) => setUserAgent(e.target.value)} placeholder="App (email@domain)" style={inputStyle} />
                </label>
              </div>
            )}
          </div>

          <div style={{ padding: '11px 13px', borderRadius: 9, border: '1px solid var(--line)', background: 'var(--bg)', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--muted)' }}>{L('Con estas reglas, las secciones del reporte se clasificarían así:', 'With these rules, report sections would map like this:')}</span>
            {sampleSections.map((sec) => {
              const res = classify(sec)
              return (
                <div key={sec} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
                  <span>{sec}</span>
                  <span style={{ color: 'var(--muted)' }}>→</span>
                  {res.excluded ? <span className="mono" style={{ color: '#F05252' }}>{L('no se publica (excluida)', 'skipped (excluded)')}</span>
                    : res.group ? <span className="mono" style={{ color: '#2FB67C' }}>{res.group}</span>
                      : <span className="mono" style={{ color: 'var(--muted)' }}>{L('sin regla (desmarcada)', 'unmatched (unchecked)')}</span>}
                </div>
              )
            })}
          </div>
        </div>
      </Card>
    </>
  )
}

// ── 5. Sistema ──────────────────────────────────────────────────────────────

function SystemSection() {
  const { en, L } = useT()
  const { data, reload } = useData('/api/system', ['agent', 'settings'])
  const { data: auto, reload: reloadAuto } = useData('/api/system/autostart', [])
  const [hookModal, setHookModal] = useState(null)
  const confirm = useConfirm()
  const toast = useToast()

  const toggleAutostart = async () => {
    if (!auto?.supported) return
    const enabling = !auto.enabled
    const ok = await confirm({
      always: true, danger: !enabling,
      ok: enabling ? L('Activar', 'Turn on') : L('Desactivar', 'Turn off'),
      title: enabling ? L('¿Arrancar el orquestador al iniciar sesión?', 'Start the orchestrator when you log in?') : L('¿Dejar de arrancarlo al iniciar sesión?', 'Stop starting it when you log in?'),
      detail: enabling
        ? L(`Se crea este archivo en tu carpeta de usuario: ${home(auto.file)}. Surte efecto la próxima vez que inicies sesión.`, `This file is created in your user folder: ${home(auto.file)}. It takes effect the next time you log in.`)
        : L(`Se borra ${home(auto.file)}. El orquestador sigue abierto ahora; solo deja de arrancar solo.`, `${home(auto.file)} is deleted. The orchestrator keeps running now; it just will not start by itself.`),
      prefix: 'POST', command: '/api/system/autostart',
    })
    if (!ok) return
    try {
      await api.post('/api/system/autostart', { enabled: enabling, confirm: true })
      toast(enabling ? L('Arranque automático activado', 'Start at login turned on') : L('Arranque automático desactivado', 'Start at login turned off'), home(auto.file))
      reloadAuto()
    } catch (e) { toast(L('No se pudo cambiar', 'Could not update'), e.message, true) }
  }

  const storeLabel = en && data?.secrets_store === 'keyring'
    ? (data.os === 'macOS' ? 'macOS Keychain' : data.os === 'Windows' ? 'Windows Credential Manager' : 'System Keyring')
    : en && data?.secrets_store === 'file'
      ? 'config.json (this machine)'
      : data?.secrets_label

  return (
    <>
      <Card>
        <CardHead title={L('Comprobaciones', 'System checks')} sub={L('Lo que el orquestador necesita de tu equipo. El panel no instala programas: si falta algo, aquí se explica qué.', 'What the orchestrator needs on your machine. The dashboard does not install software: if anything is missing, it is explained here.')}
          right={data && <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>{data.os} · Python {data.python}</span>} />
        {!data && <div style={{ padding: 18 }}><div className="skel" style={{ height: 180 }} /></div>}
        {(data?.checks ?? []).map((c, i, arr) => (
          <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 18px', borderBottom: i === arr.length - 1 ? 0 : '1px solid var(--line)', flexWrap: 'wrap' }}>
            <span style={{ width: 20, height: 20, borderRadius: '50%', display: 'grid', placeItems: 'center', background: c.ok ? 'rgba(47,182,124,.16)' : 'rgba(210,153,34,.16)', color: c.ok ? '#2FB67C' : '#D29922', fontSize: 11, fontWeight: 700, flex: 'none' }}>
              {c.ok ? '✓' : '!'}
            </span>
            <span style={{ fontWeight: 500, flex: 1, minWidth: 180 }}>{en ? (CHECK_LABELS_EN[c.id] ?? c.label) : c.label}</span>
            <span className="mono trunc" style={{ fontSize: 11.5, color: c.ok ? 'var(--muted)' : '#D29922', maxWidth: 360 }} title={c.detail}>
              {en && c.id === 'credentials' && c.ok ? (storeLabel || c.detail) : c.detail}
            </span>
          </div>
        ))}
        {data && (
          <div className="mono" style={{ padding: '10px 18px', borderTop: '1px solid var(--line)', background: 'var(--elev)', fontSize: 11, color: 'var(--muted)' }}>
            {L('Las claves se guardan en:', 'Keys are stored in:')} {storeLabel}
          </div>
        )}
      </Card>

      <Card>
        <CardHead title={L('Arranque y versión', 'Startup and version')}
          right={data && <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>Spec2Ship AI Assistant {data.version}</span>} />
        <CardRow title={L('Arrancar al iniciar sesión', 'Start when I log in')}
          sub={auto && !auto.supported
            ? L(`No disponible en ${auto.os}.`, `Not available on ${auto.os}.`)
            : L('Abre el orquestador en segundo plano cada vez que entras en tu equipo, sin tener que ejecutar start.sh.', 'Opens the orchestrator in the background every time you log in, without running start.sh.')}>
          <Switch on={!!auto?.enabled} locked={!auto?.supported} label={L('Arrancar al iniciar sesión', 'Start when I log in')} onToggle={toggleAutostart} />
        </CardRow>
        {data && (
          <div className="mono" style={{ padding: '10px 18px', borderTop: '1px solid var(--line)', background: 'var(--elev)', fontSize: 11, color: 'var(--muted)', display: 'flex', gap: 14, flexWrap: 'wrap' }}>
            <span>{L('Programa:', 'Program:')} {home(data.app)}</span>
            <span>{L('Tus datos:', 'Your data:')} {home(data.root)}</span>
            <span>{L('Actualizar:', 'Update:')} orch update</span>
          </div>
        )}
      </Card>

      <Card>
        <CardHead title={L('Entrega automática por agente', 'Automatic delivery per agent')} sub={L('Antes de tocar un archivo se guarda una copia .orch-bak.', 'A .orch-bak backup is saved before modifying any file.')} />
        <div style={{ overflowX: 'auto', overscrollBehaviorY: 'auto' }}>
          <div style={{ minWidth: 680 }}>
            <div className="mono" style={{ display: 'grid', gridTemplateColumns: '140px 100px minmax(170px, 1fr) 105px 210px', gap: 12, padding: '9px 18px', fontSize: 10.5, letterSpacing: '.05em', textTransform: 'uppercase', color: 'var(--muted)', borderBottom: '1px solid var(--line)' }}>
              <span>{L('Agente', 'Agent')}</span><span>{L('Entrega', 'Delivery')}</span><span>{L('Archivo', 'File')}</span><span>{L('Estado', 'Status')}</span><span />
            </div>
            {!data && <div style={{ padding: 18 }}><div className="skel" style={{ height: 90 }} /></div>}
            {data && !(data.agents ?? []).length && <div style={{ padding: 18, color: 'var(--muted)', fontSize: 12.5 }}>{L('No hay agentes configurados.', 'No agents configured.')}</div>}
            {(data?.agents ?? []).map((a, i, arr) => {
              const isAuto = AUTO_DELIVERY_TYPES.has(a.delivery)
              const fileLabel = isAuto ? (DELIVERY_FILE_LABEL[a.delivery] ?? home(a.files?.[0] ?? '')) : '—'
              return (
                <div key={a.name} style={{ display: 'grid', gridTemplateColumns: '140px 100px minmax(170px, 1fr) 105px 210px', gap: 12, padding: '11px 18px', alignItems: 'center', borderBottom: i === arr.length - 1 ? 0 : '1px solid var(--line)' }}>
                  <span style={{ fontWeight: 500 }}>{a.name}</span>
                  <span style={{ fontSize: 12, color: 'var(--muted)' }}>{isAuto ? L('Automático', 'Automatic') : a.delivery === 'none' ? L('Sin buzón', 'No inbox') : 'Manual'}</span>
                  <span className="mono trunc" style={{ fontSize: 11.5, color: 'var(--muted)' }} title={fileLabel}>{fileLabel}</span>
                  <span className="mono" style={{ fontSize: 11, color: !isAuto ? 'var(--muted)' : a.installed ? '#2FB67C' : '#D29922' }}>
                    {!isAuto ? '—' : a.installed ? L('Instalada', 'Installed') : L('No instalada', 'Not installed')}
                  </span>
                  <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                    {isAuto && a.installed && (
                      <>
                        <button type="button" className="hv" onClick={() => setHookModal({ name: a.name, action: 'install' })} style={{ padding: '4px 9px', borderRadius: 6, border: '1px solid var(--line)', fontSize: 11.5 }}>{L('Reparar', 'Repair')}</button>
                        <button type="button" className="hv" onClick={() => setHookModal({ name: a.name, action: 'uninstall' })} style={{ padding: '4px 9px', borderRadius: 6, border: '1px solid rgba(240,82,82,.4)', color: '#F05252', fontSize: 11.5 }}>{L('Retirar entrega automática', 'Remove automatic delivery')}</button>
                      </>
                    )}
                    {isAuto && !a.installed && (
                      <button type="button" className="btnp" onClick={() => setHookModal({ name: a.name, action: 'install' })} style={{ padding: '5px 11px', borderRadius: 6, background: 'var(--acc)', color: 'var(--accfg)', fontWeight: 500, fontSize: 11.5 }}>{L('Instalar', 'Install')}</button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </Card>

      <Card>
        <CardHead title={L('Indicaciones del orquestador por agente', 'Orchestrator instructions per agent')}
          sub={L('Un bloque en el archivo global de instrucciones de cada agente que le dice dónde están las reglas y cómo informar. El resto del archivo no se toca y antes se guarda una copia .orch-bak.',
            'A block in each agent\'s global instructions file telling it where the rules are and how to report. The rest of the file is not touched and a .orch-bak backup is saved first.')} />
        <div style={{ overflowX: 'auto', overscrollBehaviorY: 'auto' }}>
          <div style={{ minWidth: 620 }}>
            {(data?.agents ?? []).map((a, i, arr) => {
              const st = a.instructions
              const label = { installed: L('Añadidas', 'Added'), manual: L('Escritas a mano', 'Written by hand'), missing: L('Sin añadir', 'Not added'), unsupported: '—' }[st] ?? '—'
              const color = st === 'installed' || st === 'manual' ? '#2FB67C' : st === 'missing' ? '#D29922' : 'var(--muted)'
              return (
                <div key={a.name} style={{ display: 'grid', gridTemplateColumns: '140px minmax(170px, 1fr) 120px 190px', gap: 12, padding: '11px 18px', alignItems: 'center', borderBottom: i === arr.length - 1 ? 0 : '1px solid var(--line)' }}>
                  <span style={{ fontWeight: 500 }}>{a.name}</span>
                  <span className="mono trunc" style={{ fontSize: 11.5, color: 'var(--muted)' }} title={a.instructions_file || ''}>{a.instructions_file ? home(a.instructions_file) : L('Añádelas a mano', 'Add them by hand')}</span>
                  <span className="mono" style={{ fontSize: 11, color }}>{label}</span>
                  <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                    {st === 'installed' && (
                      <button type="button" className="hv" onClick={() => setHookModal({ name: a.name, action: 'uninstall', kind: 'instructions' })} style={{ padding: '4px 9px', borderRadius: 6, border: '1px solid rgba(240,82,82,.4)', color: '#F05252', fontSize: 11.5 }}>{L('Retirar', 'Remove')}</button>
                    )}
                    {(st === 'missing' || st === 'manual') && (
                      <button type="button" className={st === 'missing' ? 'btnp' : 'hv'} onClick={() => setHookModal({ name: a.name, action: 'install', kind: 'instructions' })}
                        style={st === 'missing' ? { padding: '5px 11px', borderRadius: 6, background: 'var(--acc)', color: 'var(--accfg)', fontWeight: 500, fontSize: 11.5 } : { padding: '4px 9px', borderRadius: 6, border: '1px solid var(--line)', fontSize: 11.5 }}>
                        {st === 'missing' ? L('Añadir', 'Add') : L('Ver', 'View')}
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </Card>

      {hookModal && <HookPreviewModal agentName={hookModal.name} action={hookModal.action} kind={hookModal.kind} onClose={() => setHookModal(null)} onApplied={reload} />}
    </>
  )
}

// ── 6. Papelera ─────────────────────────────────────────────────────────────

function TrashCard({ allProjects }) {
  const { lang, L } = useT()
  const { data: trash, reload } = useData('/api/trash', ['task', 'artifact', 'trash'])
  const toast = useToast()
  const confirm = useConfirm()
  const [busy, setBusy] = useState('')
  const projNames = Object.fromEntries((allProjects ?? []).map((p) => [p.id, p.name]))
  const tasks = trash?.tasks ?? []
  const artifacts = trash?.artifacts ?? []
  const total = tasks.length + artifacts.length

  const restore = async (kind, payload, label) => {
    const key = `${kind}:${payload.id ?? payload.trash_name}`
    setBusy(key)
    try {
      await api.post('/api/trash/restore', { kind, ...payload })
      toast(L('Elemento restaurado', 'Item restored'), label)
      reload()
    } catch (e) { toast(L('No se pudo restaurar', 'Could not restore'), e.message, true) } finally { setBusy('') }
  }

  const purgeOne = async (kind, idOrName, label) => {
    const ok = await confirm({
      always: true, danger: true, ok: L('Eliminar definitivamente', 'Delete permanently'),
      title: L('¿Eliminar definitivamente?', 'Delete permanently?'),
      detail: L('No se podrá recuperar después.', 'This cannot be undone.'),
      prefix: '✕', command: label,
    })
    if (!ok) return
    setBusy(`del:${idOrName}`)
    try {
      const path = kind === 'task' ? `/api/trash/task/${idOrName}` : `/api/trash/artifact/${encodeURIComponent(idOrName)}`
      await api.del(path)
      toast(L('Eliminado definitivamente', 'Deleted permanently'), label)
      reload()
    } catch (e) { toast(L('No se pudo eliminar', 'Could not delete'), e.message, true) } finally { setBusy('') }
  }

  const emptyAll = async () => {
    const ok = await confirm({
      always: true, danger: true, ok: L('Vaciar papelera', 'Empty trash'),
      title: L(`¿Vaciar la papelera (${total} ${total === 1 ? 'elemento' : 'elementos'})?`, `Empty trash (${total} ${total === 1 ? 'item' : 'items'})?`),
      detail: L('Todas las tareas y artefactos borrados se eliminarán para siempre.', 'All deleted tasks and artifacts will be permanently removed.'),
      prefix: '✕', command: L(`${tasks.length} tareas · ${artifacts.length} artefactos`, `${tasks.length} tasks · ${artifacts.length} artifacts`),
    })
    if (!ok) return
    setBusy('empty')
    try {
      await api.del('/api/trash')
      toast(L('Papelera vaciada', 'Trash emptied'), L(`${total} ${total === 1 ? 'elemento eliminado' : 'elementos eliminados'}`, `${total} ${total === 1 ? 'item removed' : 'items removed'}`))
      reload()
    } catch (e) { toast(L('No se pudo vaciar', 'Could not empty trash'), e.message, true) } finally { setBusy('') }
  }

  return (
    <div id="set-trash" style={{ scrollMarginTop: 16 }}><Card>
      <CardHead
        title={L('Papelera', 'Trash')}
        sub={L(`Las tareas y artefactos borrados se guardan ${trash?.retention_days ?? 30} días antes de desaparecer.`, `Deleted tasks and artifacts are kept for ${trash?.retention_days ?? 30} days before being purged.`)}
        right={
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>{total} {L(total === 1 ? 'elemento' : 'elementos', total === 1 ? 'item' : 'items')}</span>
            {total > 0 && (
              <button type="button" className="hv" disabled={busy === 'empty'} onClick={emptyAll} style={{ padding: '5px 10px', borderRadius: 7, border: '1px solid rgba(240,82,82,.4)', color: '#F05252', fontSize: 12 }}>
                {L('Vaciar papelera', 'Empty trash')}
              </button>
            )}
          </div>
        }
      />
      {!trash ? (
        <div style={{ padding: 18 }}><div className="skel" style={{ height: 42 }} /></div>
      ) : total === 0 ? (
        <div style={{ padding: 28, textAlign: 'center', fontSize: 12.5, color: 'var(--muted)' }}>{L('La papelera está vacía.', 'Trash is empty.')}</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {tasks.map((t, i) => {
            const ref = t.code || `#${t.id}`
            const last = i === tasks.length - 1 && artifacts.length === 0
            const soon = (t.days_left ?? 30) <= 5
            return (
              <div key={`t-${t.id}`} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '11px 18px', borderBottom: last ? 0 : '1px solid var(--line)', flexWrap: 'wrap' }}>
                <span className="mono" style={{ fontSize: 10, padding: '2px 6px', borderRadius: 4, background: 'var(--elev)', color: 'var(--muted)' }}>{L('TAREA', 'TASK')}</span>
                <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>{ref}</span>
                <span className="trunc" style={{ flex: 1, minWidth: 160, fontWeight: 500 }}>{t.title}</span>
                <span className="mono" style={{ fontSize: 10.5, color: 'var(--muted)' }}>
                  {projNames[t.project_id] ?? t.project_id}{t.subtask_count ? ` · +${t.subtask_count} ${L('subt.', 'sub.')}` : ''} · {ago(t.deleted_at, Date.now(), lang)}
                </span>
                <span className="mono" style={{ fontSize: 10.5, padding: '2px 7px', borderRadius: 999, background: soon ? 'rgba(210,153,34,.14)' : 'var(--elev)', color: soon ? '#D29922' : 'var(--muted)' }}>
                  {L(`${t.days_left} d restantes`, `${t.days_left}d left`)}
                </span>
                <button type="button" className="hv" disabled={busy === `task:${t.id}`} onClick={() => restore('task', { id: t.id }, `${ref} · ${t.title}`)} style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid var(--line)', fontSize: 12 }}>{L('Restaurar', 'Restore')}</button>
                <button type="button" className="hv" disabled={busy === `del:${t.id}`} onClick={() => purgeOne('task', t.id, `${ref} · ${t.title}`)} style={{ padding: '4px 9px', borderRadius: 6, border: '1px solid rgba(240,82,82,.35)', color: '#F05252', fontSize: 12 }}>{L('Eliminar', 'Delete')}</button>
              </div>
            )
          })}
          {artifacts.map((a, i) => {
            const last = i === artifacts.length - 1
            const soon = (a.days_left ?? 30) <= 5
            return (
              <div key={`a-${a.trash_name}`} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '11px 18px', borderBottom: last ? 0 : '1px solid var(--line)', flexWrap: 'wrap' }}>
                <span className="mono" style={{ fontSize: 10, padding: '2px 6px', borderRadius: 4, background: 'var(--elev)', color: 'var(--muted)' }}>{L('ARTEFACTO', 'ARTIFACT')}</span>
                <span className="trunc" style={{ flex: 1, minWidth: 160, fontWeight: 500 }}>{a.title}</span>
                <span className="mono" style={{ fontSize: 10.5, color: 'var(--muted)' }}>
                  {a.project_id === 'general' ? 'General' : (projNames[a.project_id] ?? a.project_id)} · {ago(a.deleted_at, Date.now(), lang)}
                </span>
                <span className="mono" style={{ fontSize: 10.5, padding: '2px 7px', borderRadius: 999, background: soon ? 'rgba(210,153,34,.14)' : 'var(--elev)', color: soon ? '#D29922' : 'var(--muted)' }}>
                  {L(`${a.days_left} d restantes`, `${a.days_left}d left`)}
                </span>
                <button type="button" className="hv" disabled={busy === `artifact:${a.trash_name}`} onClick={() => restore('artifact', { trash_name: a.trash_name }, a.title)} style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid var(--line)', fontSize: 12 }}>{L('Restaurar', 'Restore')}</button>
                <button type="button" className="hv" disabled={busy === `del:${a.trash_name}`} onClick={() => purgeOne('artifact', a.trash_name, a.title)} style={{ padding: '4px 9px', borderRadius: 6, border: '1px solid rgba(240,82,82,.35)', color: '#F05252', fontSize: 12 }}>{L('Eliminar', 'Delete')}</button>
              </div>
            )
          })}
        </div>
      )}
    </Card></div>
  )
}

// ── 7. Copias de seguridad ──────────────────────────────────────────────────

function BackupCard() {
  const { lang, L } = useT()
  const { data, reload } = useData('/api/backup', ['backup'])
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const list = data?.backups ?? []
  const retention = data?.retention ?? 14
  const fmtSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

  const run = async () => {
    if (busy) return
    setBusy(true)
    try {
      const r = await api.post('/api/backup')
      toast(L('Copia de seguridad creada', 'Backup created'), `${r.name} · ${fmtSize(r.size)}`)
      reload()
    } catch (e) { toast(L('No se pudo crear la copia', 'Could not create backup'), e.message, true) } finally { setBusy(false) }
  }

  return (
    <div id="set-backup" style={{ scrollMarginTop: 16 }}><Card>
      <CardHead
        title={L('Copias de seguridad', 'Backups')}
        sub={L(`Se hace una copia automática al día y se guardan las ${retention} últimas en ${home(data?.dir ?? '~/.ai-orchestrator/backups')}.`, `An automatic backup is made once a day and the last ${retention} are kept in ${home(data?.dir ?? '~/.ai-orchestrator/backups')}.`)}
        right={
          <button type="button" className="btnp" disabled={busy} onClick={run} style={{ padding: '6px 12px', borderRadius: 7, background: 'var(--acc)', color: 'var(--accfg)', fontWeight: 500, fontSize: 12 }}>
            {busy ? L('Creando…', 'Creating…') : L('Crear copia ahora', 'Create backup now')}
          </button>
        }
      />
      {!data ? (
        <div style={{ padding: 18 }}><div className="skel" style={{ height: 36 }} /></div>
      ) : list.length === 0 ? (
        <div style={{ padding: 24, textAlign: 'center', fontSize: 12.5, color: 'var(--muted)' }}>{L('Aún no hay copias guardadas.', 'No backups saved yet.')}</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {list.slice(0, 10).map((b, i, arr) => (
            <div key={b.name} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 18px', borderBottom: i === arr.length - 1 ? 0 : '1px solid var(--line)', flexWrap: 'wrap' }}>
              <span className="mono" style={{ fontSize: 12, fontWeight: 500 }}>{b.name}</span>
              <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>{ago(b.created_at, Date.now(), lang)}</span>
              <span className="mono" style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--muted)' }}>{fmtSize(b.size)}</span>
            </div>
          ))}
          {list.length > 10 && (
            <div className="mono" style={{ padding: '8px 18px', fontSize: 11, color: 'var(--muted)', borderTop: '1px solid var(--line)' }}>
              {L(`y ${list.length - 10} copia${list.length - 10 === 1 ? '' : 's'} más (${list.length} de ${retention})`, `and ${list.length - 10} more backup${list.length - 10 === 1 ? '' : 's'} (${list.length} of ${retention})`)}
            </div>
          )}
        </div>
      )}
    </Card></div>
  )
}
