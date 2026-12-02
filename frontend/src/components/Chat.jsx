import { useEffect, useRef, useState } from "react";
import { ago } from "../lib/util";
import { useData, useToast } from "../lib/live";
import { useT } from "../lib/i18n";
import { Btn } from "./Form";
import { AgentLogo } from "./Shared";

export const KIND = {
  changes: { label: "Cambios pedidos", en: "Changes requested", c: "#D29922" },
  approval: { label: "Plan aprobado", en: "Plan approved", c: "#2FB67C" },
  question: { label: "Pregunta", en: "Question", c: "#4C8DFF" },
  answer: { label: "Respuesta", en: "Answer", c: "#8B93A1" },
  comment: { label: "Comentario", en: "Comment", c: "#8B93A1" },
};
const TONE = {
  ok: { c: "#2FB67C", bg: "rgba(47,182,124,.08)" },
  info: { c: "var(--muted)", bg: "var(--elev)" },
  warn: { c: "#D29922", bg: "rgba(210,153,34,.08)" },
};

/** Explica cuándo leerá el agente el mensaje y, si hace falta, cómo pedírselo. */
function DeliveryHint({ to, pending }) {
  const { lang, L } = useT();
  const { data } = useData("/api/agents", ["agent", "message"]);
  const toast = useToast();
  if (!data || !to || to === "Usuario") return null;
  const copy = (text, what) => {
    try {
      navigator.clipboard.writeText(text);
    } catch {
      /* sin portapapeles */
    }
    toast(
      L(`${what} copiado`, `${what} copied`),
      L("pégalo en el chat del agente", "paste it in the agent chat"),
    );
  };
  const box = (tone, children) => (
    <div
      role="note"
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 8,
        padding: "7px 10px",
        borderRadius: 8,
        border: `1px solid ${tone === "info" ? "var(--line)" : TONE[tone].c}`,
        background: TONE[tone].bg,
        fontSize: 12,
        lineHeight: 1.45,
      }}
    >
      <span
        style={{
          flex: "1 1 240px",
          color: tone === "info" ? "var(--muted)" : "var(--fg)",
        }}
      >
        {children}
      </span>
    </div>
  );
  const waiting = pending
    ? L(` Tienes ${pending} sin leer.`, ` ${pending} unread.`)
    : "";
  if (to === "*")
    return box(
      pending ? "warn" : "info",
      <>
        {L(
          "Lo leerá el primer agente que revise sus mensajes.",
          "The first agent to check its inbox will read this.",
        )}
        {waiting}
      </>,
    );
  const a = data.agents.find((x) => x.name === to);
  if (!a) return null;
  if (a.delivery === "none") {
    return box(
      "info",
      <>
        {L(
          `${to} está configurado sin buzón. Lo que escribas aquí se guarda solo como nota local.`,
          `${to} is configured without an inbox. Anything you write here is saved only as a local note.`,
        )}
      </>,
    );
  }
  if (a.auto_delivery) {
    return box(
      "ok",
      <>
        {L(
          `● Entrega automática · ${to} recibe tus mensajes al instante en su siguiente turno.`,
          `● Automatic delivery · ${to} receives your messages automatically on its next turn.`,
        )}
        {waiting}
      </>,
    );
  }
  const seen =
    a.presence === "never"
      ? L("nunca se ha conectado", "never connected")
      : L(
          `última vez ${ago(a.last_seen, Date.now(), lang)}`,
          `last seen ${ago(a.last_seen, Date.now(), lang)}`,
        );
  const phrase = L(
    "Revisa tu buzón del orquestador y responde a los mensajes pendientes.",
    "Check your orchestrator inbox and reply to pending messages.",
  );
  const cmd = `ORCH_AGENT="${to}" ~/.ai-orchestrator/bin/orch inbox`;
  const btn = {
    padding: "3px 8px",
    borderRadius: 6,
    border: "1px solid var(--line)",
    background: "var(--card)",
    fontSize: 11.5,
    flex: "none",
  };
  return (
    <div
      role="note"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 6,
        padding: "8px 10px",
        borderRadius: 8,
        border: `1px solid ${pending ? TONE.warn.c : "var(--line)"}`,
        background: pending ? TONE.warn.bg : "var(--elev)",
        fontSize: 12,
        lineHeight: 1.45,
      }}
    >
      <span>
        {a.presence === "online" ? (
          <>
            {L(
              `${to} está conectado, pero solo ve los mensajes cuando revisa su buzón.`,
              `${to} is online, but only sees messages when it checks its inbox.`,
            )}
          </>
        ) : (
          <>
            {L(
              `${to} no está conectado (${seen}). El mensaje esperará a su próxima sesión.`,
              `${to} is offline (${seen}). Your message will wait for its next session.`,
            )}
          </>
        )}
        {waiting} {L("Para que lo lea, escríbele:", "To prompt it, send:")}{" "}
        <b>«{phrase}»</b>
      </span>
      <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <button
          type="button"
          className="hv"
          style={btn}
          onClick={() => copy(phrase, L("Frase", "Prompt"))}
        >
          {L("Copiar frase", "Copy prompt")}
        </button>
        <button
          type="button"
          className="hv mono"
          style={btn}
          onClick={() => copy(cmd, L("Comando", "Command"))}
          title={cmd}
        >
          {L("Copiar comando", "Copy command")}
        </button>
      </span>
    </div>
  );
}

const initials = (n, en) =>
  n === "Usuario"
    ? en
      ? "YOU"
      : "TÚ"
    : n
        .split(/\s+/)
        .map((w) => w[0])
        .join("")
        .slice(0, 2)
        .toUpperCase();

/** Hilo de mensajes entre el usuario y los agentes, con caja de envío. */
export default function Chat({
  messages,
  onSend,
  recipients,
  defaultRecipient,
  emptyText,
  compact = false,
  fill = false,
  submitLabel,
  placeholder,
  showTask = false,
}) {
  const { lang, en, L } = useT();
  const [text, setText] = useState("");
  const [to, setTo] = useState(defaultRecipient);
  const [busy, setBusy] = useState(false);
  const end = useRef(null);
  const listRef = useRef(null);
  useEffect(() => {
    setTo(defaultRecipient);
  }, [defaultRecipient]);
  // Pegado al final: mientras no subas a leer algo anterior, el chat muestra siempre el último mensaje,
  // también cuando el panel cambia de ancho o el contenido crece después de pintarse.
  const stick = useRef(true);
  const onScroll = () => {
    const el = listRef.current;
    if (el)
      stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
  };
  useEffect(() => {
    const el = listRef.current;
    if (!fill || !el) {
      end.current?.scrollIntoView({ block: "nearest" });
      return;
    }
    const toBottom = () => {
      if (stick.current) el.scrollTop = el.scrollHeight;
    };
    toBottom();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(toBottom);
    ro.observe(el);
    for (const c of el.children) ro.observe(c);
    return () => ro.disconnect();
  }, [messages?.length, fill, defaultRecipient]);

  const send = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    stick.current = true; // al enviar, ve a tu mensaje y a la respuesta
    try {
      await onSend(text.trim(), to);
      setText("");
    } finally {
      setBusy(false);
    }
  };

  const pending = (messages ?? []).filter(
    (m) =>
      m.sender === "Usuario" &&
      !m.read_at &&
      (to === "*" || m.recipient === to),
  ).length;
  const effectiveSubmit = submitLabel ?? L("Enviar", "Send");
  const effectivePlaceholder =
    placeholder ??
    L(
      "Escribe una instrucción o respuesta para el agente…",
      "Write an instruction or reply for the agent…",
    );

  const thread = (
    <div
      ref={listRef}
      onScroll={onScroll}
      style={
        fill
          ? {
              flex: 1,
              minHeight: 0,
              overflowY: "auto",
              overscrollBehavior: "contain",
              padding: "16px 18px",
              display: "flex",
              flexDirection: "column",
              gap: 10,
            }
          : { display: "flex", flexDirection: "column", gap: 10 }
      }
    >
      {!messages?.length && (
        <div
          style={{
            padding: compact ? 10 : 24,
            textAlign: "center",
            color: "var(--muted)",
            fontSize: 12.5,
            border: "1px dashed var(--line)",
            borderRadius: 8,
          }}
        >
          {emptyText}
        </div>
      )}
      {(messages ?? []).map((m) => {
        const mine = m.sender === "Usuario";
        const k = KIND[m.kind] ?? KIND.comment;
        return (
          <div
            key={m.id}
            style={{
              display: "flex",
              gap: 8,
              flexDirection: mine ? "row-reverse" : "row",
              alignItems: "flex-start",
            }}
          >
            <span
              className="mono"
              aria-hidden="true"
              style={{
                width: 26,
                height: 26,
                borderRadius: "50%",
                display: "grid",
                placeItems: "center",
                fontSize: 9.5,
                fontWeight: 600,
                flex: "none",
                background: mine ? "var(--acc)" : "var(--elev)",
                color: mine ? "var(--accfg)" : "var(--fg)",
                border: "1px solid var(--line)",
                overflow: "hidden",
              }}
            >
              {mine ? initials(m.sender, en) : <AgentLogo name={m.sender} size={24} radius="50%" fallback={initials(m.sender, en)} />}
            </span>
            <div
              style={{
                maxWidth: "85%",
                display: "flex",
                flexDirection: "column",
                gap: 4,
                alignItems: mine ? "flex-end" : "flex-start",
              }}
            >
              <div
                className="mono"
                style={{
                  display: "flex",
                  gap: 6,
                  alignItems: "center",
                  fontSize: 10.5,
                  color: "var(--muted)",
                  flexWrap: "wrap",
                  justifyContent: mine ? "flex-end" : "flex-start",
                }}
              >
                <span style={{ color: "var(--fg)" }}>
                  {mine ? L("Tú", "You") : m.sender}
                </span>
                {mine && m.recipient && (
                  <span>
                    →{" "}
                    {m.recipient === "*"
                      ? L("cualquier agente", "any agent")
                      : m.recipient}
                  </span>
                )}
                {m.kind !== "comment" && (
                  <span
                    style={{
                      padding: "0 5px",
                      borderRadius: 4,
                      border: `1px solid ${k.c}`,
                      color: k.c,
                    }}
                  >
                    {en ? k.en : k.label}
                  </span>
                )}
                {showTask && (m.task_code || m.task_id) && (
                  <span
                    title={m.task_title || ""}
                    style={{
                      padding: "0 5px",
                      borderRadius: 4,
                      background: "var(--elev)",
                      border: "1px solid var(--line)",
                      color: "var(--fg)",
                    }}
                  >
                    {m.task_code || `#${m.task_id}`}
                  </span>
                )}
                <span title={new Date(m.created_at).toLocaleString(lang)}>
                  {ago(m.created_at, Date.now(), lang)}
                </span>
                {mine && (
                  <span
                    style={{ color: m.read_at ? "#2FB67C" : "var(--muted)" }}
                  >
                    {m.read_at
                      ? L(`✓ leído por ${m.read_by}`, `✓ read by ${m.read_by}`)
                      : L("· sin leer", "· unread")}
                  </span>
                )}
                {!mine && !m.read_at && m.recipient === "Usuario" && (
                  <span style={{ color: "#4C8DFF" }}>
                    {L("● nuevo", "● new")}
                  </span>
                )}
              </div>
              <div
                style={{
                  padding: "8px 11px",
                  borderRadius: mine
                    ? "10px 2px 10px 10px"
                    : "2px 10px 10px 10px",
                  background: mine ? "rgba(124,124,240,.14)" : "var(--elev)",
                  border: "1px solid var(--line)",
                  whiteSpace: "pre-wrap",
                  lineHeight: 1.5,
                  overflowWrap: "anywhere",
                }}
              >
                {m.body}
              </div>
            </div>
          </div>
        );
      })}
      <div ref={end} />
    </div>
  );

  const composer = (
    <div
      style={
        fill
          ? {
              flex: "none",
              padding: "12px 18px 16px",
              borderTop: "1px solid var(--line)",
              display: "flex",
              flexDirection: "column",
              gap: 10,
              background: "var(--card)",
            }
          : { display: "flex", flexDirection: "column", gap: 12 }
      }
    >
      <DeliveryHint to={to} pending={pending} />
      <div
        style={{
          border: "1px solid var(--line)",
          borderRadius: 9,
          background: "var(--bg)",
          overflow: "hidden",
        }}
      >
        <label className="sr-only" htmlFor={`chat-${defaultRecipient}`}>
          {L("Mensaje", "Message")}
        </label>
        <textarea
          id={`chat-${defaultRecipient}`}
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={compact ? 2 : 3}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              e.preventDefault();
              send();
            }
          }}
          placeholder={effectivePlaceholder}
          style={{
            width: "100%",
            resize: "vertical",
            border: 0,
            outline: "none",
            background: "transparent",
            padding: "9px 11px",
            lineHeight: 1.5,
            minHeight: compact ? 52 : 70,
          }}
        />
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "6px 8px",
            borderTop: "1px solid var(--line)",
            background: "var(--elev)",
          }}
        >
          {recipients && (
            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                fontSize: 11.5,
                color: "var(--muted)",
              }}
            >
              {L("Para", "To")}
              <select
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="mono"
                style={{
                  fontSize: 11.5,
                  padding: "3px 6px",
                  borderRadius: 5,
                  border: "1px solid var(--line)",
                  background: "var(--card)",
                }}
              >
                {recipients.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
          )}
          <span
            className="mono"
            style={{
              fontSize: 10.5,
              color: "var(--muted)",
              marginLeft: "auto",
            }}
          >
            {L("⌘↵ para enviar", "⌘↵ to send")}
          </span>
          <Btn
            primary
            type="button"
            onClick={send}
            disabled={!text.trim()}
            loading={busy}
            style={{ padding: "5px 12px", borderRadius: 6, fontSize: 12 }}
          >
            {effectiveSubmit}
          </Btn>
        </div>
      </div>
    </div>
  );

  return (
    <div
      style={
        fill
          ? { flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }
          : { display: "flex", flexDirection: "column", gap: 12 }
      }
    >
      {thread}
      {composer}
    </div>
  );
}
