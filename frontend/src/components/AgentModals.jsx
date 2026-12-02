import { useEffect, useMemo, useState } from "react";
import { api } from "../lib/api";
import { diffLines } from "../lib/diff";
import { useToast } from "../lib/live";
import { useT } from "../lib/i18n";
import { home } from "../lib/util";
import { Btn, Field, Modal, inputStyle } from "./Form";
import InfoNote from "./InfoNote";
import {
  AGENT_COLORS,
  AGENT_PRESETS,
  AUTO_DELIVERY_TYPES,
  DELIVERY_FILE_LABEL,
  INSTRUCTIONS_FILE_LABEL,
} from "./Shared";

/** Modal para añadir o editar un agente configurado. */
export function AgentModal({
  agent,
  preset,
  existingNames = [],
  onClose,
  onSaved,
  onOpenHook,
}) {
  const { en, L } = useT();
  const editing = !!agent && agent.configured !== false;
  const toast = useToast();

  const initialPreset =
    preset ??
    AGENT_PRESETS.find(
      (p) => p.name.toLowerCase() === (agent?.name || "").toLowerCase(),
    ) ??
    null;

  const presetRole = (p) =>
    en ? (p?.roleEn ?? p?.role ?? "") : (p?.role ?? "");

  const [selPreset, setSelPreset] = useState(
    initialPreset?.id ?? (agent ? "custom" : "claude"),
  );
  const [name, setName] = useState(
    agent?.name ?? initialPreset?.name ?? "Claude Code",
  );
  const [role, setRole] = useState(
    agent?.role ?? presetRole(initialPreset ?? AGENT_PRESETS[0]),
  );
  const [color, setColor] = useState(
    agent?.color || initialPreset?.color || AGENT_COLORS[0],
  );

  const autoTypeOf = (presetId, curDelivery) => {
    if (AUTO_DELIVERY_TYPES.has(curDelivery)) return curDelivery;
    const pr = AGENT_PRESETS.find((p) => p.id === presetId);
    return pr?.autoDelivery ?? null;
  };
  const autoType = autoTypeOf(selPreset, editing ? agent?.delivery : null);

  const [mode, setMode] = useState(() => {
    if (agent?.delivery === "none") return "none";
    if (agent?.delivery && AUTO_DELIVERY_TYPES.has(agent.delivery))
      return "auto";
    if (agent?.delivery === "manual") return "manual";
    return autoType ? "auto" : "manual";
  });
  const [installNow, setInstallNow] = useState(false);
  const [addInstr, setAddInstr] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState({});

  const pickPreset = (p) => {
    setSelPreset(p.id);
    if (!editing) {
      setName(p.id === "custom" ? "" : p.name);
      setRole(p.id === "custom" ? "" : presetRole(p));
      setColor(p.color || AGENT_COLORS[3]);
    }
    if (p.autoDelivery) setMode("auto");
    else if (mode === "auto") setMode("manual");
    setInstallNow(false);
    setAddInstr(false);
    setErr({});
  };

  const finalDelivery =
    mode === "auto"
      ? (autoType ?? "manual")
      : mode === "none"
        ? "none"
        : "manual";
  const hookFile = AUTO_DELIVERY_TYPES.has(finalDelivery)
    ? DELIVERY_FILE_LABEL[finalDelivery]
    : null;
  const instrFile = INSTRUCTIONS_FILE_LABEL[finalDelivery] ?? null;

  const validate = () => {
    const e = {};
    const n = name.trim();
    if (!n) e.name = L("Escribe un nombre", "Enter a name");
    else if (n.toLowerCase() === "usuario")
      e.name = L(
        "«Usuario» es un nombre reservado",
        "“Usuario” is a reserved name",
      );
    else if (
      !editing &&
      existingNames.some((x) => x.toLowerCase() === n.toLowerCase())
    )
      e.name = L(
        `Ya existe un agente llamado «${n}»`,
        `An agent named “${n}” already exists`,
      );
    setErr(e);
    return Object.keys(e).length === 0;
  };

  const save = async (ev) => {
    ev?.preventDefault();
    if (!validate()) return;
    setBusy(true);
    try {
      let saved;
      if (editing) {
        saved = await api.put(
          `/api/agents/config/${encodeURIComponent(agent.name)}`,
          { role: role.trim(), color, delivery: finalDelivery },
        );
      } else {
        saved = await api.post("/api/agents/config", {
          name: name.trim(),
          role: role.trim(),
          color,
          delivery: finalDelivery,
        });
      }
      if (
        mode === "auto" &&
        installNow &&
        AUTO_DELIVERY_TYPES.has(finalDelivery)
      ) {
        try {
          await api.post(
            `/api/agents/config/${encodeURIComponent(saved.name)}/hook`,
            { action: "install", confirm: true },
          );
          toast(
            L(`${saved.name} guardado`, `${saved.name} saved`),
            L(
              "entrega automática instalada (.orch-bak)",
              "automatic delivery installed (.orch-bak)",
            ),
          );
        } catch (he) {
          toast(
            L(
              `${saved.name} guardado, pero falló el hook`,
              `${saved.name} saved, but hook failed`,
            ),
            he.message,
            true,
          );
        }
      } else {
        toast(
          editing
            ? L(`${saved.name} actualizado`, `${saved.name} updated`)
            : L(`${saved.name} añadido`, `${saved.name} added`),
          finalDelivery === "none" ? L("sin buzón", "no inbox") : finalDelivery,
        );
      }
      if (mode === "auto" && addInstr && instrFile) {
        try {
          await api.post(
            `/api/agents/config/${encodeURIComponent(saved.name)}/instructions`,
            { action: "install", confirm: true },
          );
          toast(L("Indicaciones añadidas", "Instructions added"), instrFile);
        } catch (ie) {
          toast(
            ie.status === 409
              ? L("Indicaciones no añadidas", "Instructions not added")
              : L(
                  "No se pudieron añadir las indicaciones",
                  "Could not add the instructions",
                ),
            ie.status === 409
              ? L(
                  `${instrFile} ya las tiene escritas a mano`,
                  `${instrFile} already has them written by hand`,
                )
              : ie.message,
            ie.status !== 409,
          );
        }
      }
      onSaved?.(saved, {
        hookInstalled: mode === "auto" && (installNow || addInstr),
      });
      onClose();
    } catch (e2) {
      setErr({ form: e2.message });
    } finally {
      setBusy(false);
    }
  };

  const manualCmd = `ORCH_AGENT="${name.trim() || "MyAgent"}" ~/.ai-orchestrator/bin/orch inbox`;

  return (
    <Modal
      title={
        editing
          ? L(`Editar ${agent.name}`, `Edit ${agent.name}`)
          : L("Añadir agente", "Add agent")
      }
      kicker={L("Agentes", "Agents")}
      onClose={onClose}
      width={580}
      footer={
        <>
          <span style={{ marginLeft: "auto" }} />
          <Btn type="button" onClick={onClose}>
            {L("Cancelar", "Cancel")}
          </Btn>
          <Btn primary type="submit" form="agent-modal-form" disabled={busy}>
            {busy
              ? L("Guardando…", "Saving…")
              : editing
                ? L("Guardar cambios", "Save changes")
                : L("Añadir agente", "Add agent")}
          </Btn>
        </>
      }
    >
      <form
        id="agent-modal-form"
        onSubmit={save}
        style={{ display: "flex", flexDirection: "column", gap: 14 }}
      >
        {!editing && (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={{ fontSize: 12, fontWeight: 500 }}>
              {L("Agente", "Agent")}
            </span>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {[
                ...AGENT_PRESETS,
                {
                  id: "custom",
                  name: L("Personalizado", "Custom"),
                  color: "#8B93A1",
                  autoDelivery: null,
                },
              ].map((p) => {
                const on = selPreset === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => pickPreset(p)}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                      padding: "5px 10px",
                      borderRadius: 999,
                      border: `1px solid ${on ? "var(--acc)" : "var(--line)"}`,
                      background: on ? "rgba(124,124,240,.14)" : "var(--bg)",
                      color: on ? "var(--fg)" : "var(--muted)",
                      fontSize: 12,
                    }}
                  >
                    <span
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: "50%",
                        background: p.color,
                      }}
                    />
                    {p.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
            gap: 12,
          }}
        >
          <Field label={L("Nombre", "Name")} error={err.name}>
            <input
              value={name}
              disabled={editing}
              onChange={(e) => setName(e.target.value)}
              placeholder={L("p. ej. Claude Code", "e.g. Claude Code")}
              style={{ ...inputStyle, opacity: editing ? 0.65 : 1 }}
            />
          </Field>
          <Field label={L("Rol · una línea", "Role · one line")}>
            <input
              value={role}
              onChange={(e) => setRole(e.target.value)}
              placeholder={L(
                "Qué suele hacer este agente",
                "What this agent usually handles",
              )}
              style={inputStyle}
            />
          </Field>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span style={{ fontSize: 12, fontWeight: 500 }}>
            {L("Color", "Color")}
          </span>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {AGENT_COLORS.map((c) => {
              const on = color.toLowerCase() === c.toLowerCase();
              return (
                <button
                  key={c}
                  type="button"
                  aria-label={`Color ${c}`}
                  aria-pressed={on}
                  onClick={() => setColor(c)}
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: "50%",
                    background: c,
                    boxShadow: on
                      ? `0 0 0 2px var(--card), 0 0 0 4px ${c}`
                      : "none",
                  }}
                />
              );
            })}
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <span style={{ fontSize: 12, fontWeight: 500 }}>
            {L(
              "¿Cómo le llegan tus mensajes?",
              "How should your messages reach it?",
            )}
          </span>
          {[
            {
              id: "auto",
              title: L("Automático", "Automatic"),
              desc: autoType
                ? L(
                    "Le llegan solos: instalamos un pequeño enlace en su configuración.",
                    "Delivered automatically: we add a small hook to its config.",
                  )
                : L(
                    "Disponible solo para Claude Code, Antigravity y OpenCode",
                    "Available only for Claude Code, Antigravity, and OpenCode",
                  ),
              disabled: !autoType,
            },
            {
              id: "manual",
              title: "Manual",
              desc: L(
                "Le pides que revise su buzón cuando quieras con orch inbox.",
                "Ask it to check its inbox whenever you want with orch inbox.",
              ),
            },
            {
              id: "none",
              title: L("Sin buzón", "No inbox"),
              desc: L(
                "No recibe mensajes. Solo aparece en el tablero y filtros.",
                "Does not receive messages. Only appears on the board and filters.",
              ),
            },
          ].map((opt) => {
            const on = mode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={opt.disabled}
                onClick={() => setMode(opt.id)}
                style={{
                  textAlign: "left",
                  padding: "10px 12px",
                  borderRadius: 9,
                  border: `1px solid ${on ? "var(--acc)" : "var(--line)"}`,
                  background: on ? "rgba(124,124,240,.08)" : "var(--bg)",
                  display: "flex",
                  alignItems: "flex-start",
                  gap: 10,
                }}
              >
                <span
                  style={{
                    width: 16,
                    height: 16,
                    borderRadius: "50%",
                    border: `2px solid ${on ? "var(--acc)" : "var(--subtle)"}`,
                    display: "grid",
                    placeItems: "center",
                    marginTop: 2,
                    flex: "none",
                  }}
                >
                  {on && (
                    <span
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: "50%",
                        background: "var(--acc)",
                      }}
                    />
                  )}
                </span>
                <span
                  style={{ display: "flex", flexDirection: "column", gap: 2 }}
                >
                  <span style={{ fontWeight: 500 }}>{opt.title}</span>
                  <span style={{ fontSize: 12, color: "var(--muted)" }}>
                    {opt.desc}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        {mode === "auto" && hookFile && (
          <div
            style={{
              padding: "10px 12px",
              borderRadius: 9,
              border: "1px solid var(--line)",
              background: "var(--bg)",
              display: "flex",
              flexDirection: "column",
              gap: 8,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                flexWrap: "wrap",
                fontSize: 12,
              }}
            >
              <span style={{ color: "var(--muted)" }}>
                {L("Archivo que se modifica:", "File to modify:")}
              </span>
              <span className="mono">{hookFile}</span>
              {editing && onOpenHook && (
                <button
                  type="button"
                  className="hv"
                  onClick={() => onOpenHook(agent.name, "install")}
                  style={{
                    marginLeft: "auto",
                    padding: "3px 8px",
                    borderRadius: 6,
                    border: "1px solid var(--line)",
                    color: "var(--acc)",
                    fontSize: 11.5,
                  }}
                >
                  {L("Ver qué se añadirá", "Preview changes")}
                </button>
              )}
            </div>
            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                fontSize: 12,
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={installNow}
                onChange={(e) => setInstallNow(e.target.checked)}
                style={{ accentColor: "var(--acc)" }}
              />
              <span>
                {L(
                  "Instalar ahora (doy permiso para modificar este archivo; se guarda copia ",
                  "Install now (I allow modifying this file; a backup is saved as ",
                )}
                <span className="mono">.orch-bak</span>)
              </span>
            </label>
            {instrFile && (
              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  fontSize: 12,
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={addInstr}
                  onChange={(e) => setAddInstr(e.target.checked)}
                  style={{ accentColor: "var(--acc)" }}
                />
                <span>
                  {L(
                    "Añadir también las indicaciones del orquestador en ",
                    "Also add the orchestrator instructions to ",
                  )}
                  <span className="mono">{instrFile}</span>
                  {L(
                    " (dónde están las reglas y cómo informar)",
                    " (where the rules are and how to report)",
                  )}
                </span>
              </label>
            )}
          </div>
        )}

        {mode === "manual" && (
          <div
            style={{
              padding: "9px 12px",
              borderRadius: 9,
              border: "1px solid var(--line)",
              background: "var(--bg)",
              display: "flex",
              alignItems: "center",
              gap: 8,
            }}
          >
            <span
              className="mono trunc"
              style={{ fontSize: 11.5, color: "var(--muted)", flex: 1 }}
            >
              {manualCmd}
            </span>
            <button
              type="button"
              className="hv"
              onClick={() => {
                try {
                  navigator.clipboard.writeText(manualCmd);
                } catch {
                  /* */
                }
                toast(
                  L("Comando copiado", "Command copied"),
                  L("portapapeles", "clipboard"),
                );
              }}
              style={{
                padding: "3px 8px",
                borderRadius: 5,
                border: "1px solid var(--line)",
                fontSize: 11.5,
              }}
            >
              {L("Copiar", "Copy")}
            </button>
          </div>
        )}

        {err.form && (
          <div
            role="alert"
            style={{
              padding: "8px 10px",
              borderRadius: 8,
              border: "1px solid rgba(240,82,82,.45)",
              background: "rgba(240,82,82,.08)",
              color: "#F05252",
              fontSize: 12,
            }}
          >
            {err.form}
          </div>
        )}
      </form>
    </Modal>
  );
}

/** Modal «Ver qué se añadirá / Retirar» con diff real + backup .orch-bak.
 *  kind='hook': entrega automática del buzón · kind='instructions': indicaciones en el archivo global del agente. */
export function HookPreviewModal({
  agentName,
  action = "install",
  kind = "hook",
  onClose,
  onApplied,
  initialPlan = null,
}) {
  const { L } = useT();
  const toast = useToast();
  const [plan, setPlan] = useState(initialPlan);
  const [err, setErr] = useState("");
  const [allowed, setAllowed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [force, setForce] = useState(false);
  const isInstr = kind === "instructions";
  const url = `/api/agents/config/${encodeURIComponent(agentName)}/${isInstr ? "instructions" : "hook"}`;
  const what = isInstr
    ? L("Indicaciones del orquestador", "Orchestrator instructions")
    : L("Entrega automática", "Automatic delivery");
  const removeLabel = isInstr
    ? L(
        "Retirar indicaciones del orquestador",
        "Remove orchestrator instructions",
      )
    : L("Retirar entrega automática", "Remove automatic delivery");

  useEffect(() => {
    if (initialPlan) return undefined;
    let alive = true;
    api
      .get(`${url}?action=${action}`)
      .then((d) => {
        if (alive) setPlan(d);
      })
      .catch((e) => {
        if (alive) setErr(e.message);
      });
    return () => {
      alive = false;
    };
  }, [url, action, initialPlan]);

  const lines = useMemo(
    () => (plan ? diffLines(plan.old_content ?? "", plan.content ?? "") : []),
    [plan],
  );
  const isRemove = action === "uninstall";
  const manual = isInstr && !isRemove && plan?.status === "manual";

  const apply = async () => {
    if (!allowed || busy || (manual && !force)) return;
    setBusy(true);
    try {
      const r = await api.post(url, {
        action,
        confirm: true,
        ...(isInstr ? { force } : {}),
      });
      setDone(true);
      const msg = isInstr
        ? isRemove
          ? L("Indicaciones retiradas", "Instructions removed")
          : L("Indicaciones añadidas", "Instructions added")
        : isRemove
          ? L("Entrega automática retirada", "Automatic delivery removed")
          : L("Entrega automática instalada", "Automatic delivery installed");
      toast(msg, home(r.file));
      onApplied?.(r);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`${isRemove ? removeLabel : what} · ${agentName}`}
      kicker={
        isRemove ? removeLabel : L("Vista previa del archivo", "File preview")
      }
      onClose={onClose}
      width={680}
      footer={
        done ? (
          <>
            <span style={{ color: "#2FB67C", fontWeight: 500 }}>
              ✓ {isRemove ? L("Retirado", "Removed") : L("Hecho", "Done")}
            </span>
            <span style={{ marginLeft: "auto" }} />
            <Btn primary type="button" onClick={onClose}>
              {L("Listo", "Done")}
            </Btn>
          </>
        ) : (
          <>
            <span style={{ marginLeft: "auto" }} />
            <Btn type="button" onClick={onClose}>
              {L("Cancelar", "Cancel")}
            </Btn>
            {isRemove ? (
              <Btn
                danger
                type="button"
                disabled={!allowed || busy || !plan}
                onClick={apply}
              >
                {busy ? L("Retirando…", "Removing…") : removeLabel}
              </Btn>
            ) : (
              <Btn
                primary
                type="button"
                disabled={!allowed || busy || !plan || (manual && !force)}
                onClick={apply}
              >
                {busy
                  ? L("Instalando…", "Installing…")
                  : plan?.changes === false
                    ? L("Ya está (volver a aplicar)", "Already there (reapply)")
                    : isInstr
                      ? L("Añadir", "Add")
                      : L("Instalar", "Install")}
              </Btn>
            )}
          </>
        )
      }
    >
      {err && (
        <div
          role="alert"
          style={{
            padding: "9px 12px",
            borderRadius: 8,
            border: "1px solid rgba(240,82,82,.45)",
            background: "rgba(240,82,82,.08)",
            color: "#F05252",
            fontSize: 12,
          }}
        >
          {err}
        </div>
      )}
      {!plan && !err && <div className="skel" style={{ height: 180 }} />}
      {plan && (
        <>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <div style={{ fontSize: 12.5 }}>
              {L("Archivo", "File")}{" "}
              <span
                className="mono"
                style={{
                  padding: "2px 6px",
                  borderRadius: 5,
                  background: "var(--elev)",
                }}
              >
                {home(plan.file)}
              </span>
            </div>
            <div style={{ fontSize: 12, color: "var(--muted)" }}>
              {isRemove
                ? L(
                    "Así quedará el archivo sin lo que añadió el orquestador:",
                    "Here is the file without what the orchestrator added:",
                  )
                : L(
                    "Así quedará el archivo. Las líneas nuevas están resaltadas:",
                    "Here is the resulting file. New lines are highlighted:",
                  )}
            </div>
          </div>

          {isInstr && !isRemove && (
            <InfoNote compact tone={manual ? "warn" : "info"}>
              {manual
                ? L(
                    "Este archivo ya tiene indicaciones del orquestador escritas a mano, así que no hace falta añadirlas. Añádelas solo si quieres sustituirlas por las del orquestador (después borra las tuyas).",
                    "This file already has orchestrator instructions written by hand, so you do not need to add them. Add them only if you want to replace yours (then delete your own).",
                  )
                : L(
                    "Le dice al agente dónde están las reglas, las skills y cómo informar al orquestador. El resto del archivo no se toca.",
                    "Tells the agent where the rules and skills are and how to report to the orchestrator. The rest of the file is not touched.",
                  )}
            </InfoNote>
          )}

          <div
            className="mono"
            style={{
              border: "1px solid var(--line)",
              borderRadius: 9,
              background: "var(--bg)",
              maxHeight: 280,
              overflow: "auto",
              fontSize: 11.5,
              lineHeight: 1.65,
            }}
          >
            {lines.map((ln, idx) => (
              <div
                key={idx}
                style={{
                  padding: "0 12px",
                  whiteSpace: "pre",
                  background:
                    ln.kind === "add"
                      ? "rgba(47,182,124,.12)"
                      : ln.kind === "del"
                        ? "rgba(240,82,82,.12)"
                        : "transparent",
                  color:
                    ln.kind === "add"
                      ? "#2FB67C"
                      : ln.kind === "del"
                        ? "#F05252"
                        : "var(--muted)",
                }}
              >
                {ln.kind === "add" ? "+ " : ln.kind === "del" ? "− " : "  "}
                {ln.text}
              </div>
            ))}
          </div>

          <div
            style={{
              padding: "9px 12px",
              borderRadius: 8,
              border: "1px solid var(--line)",
              background: "var(--elev)",
              fontSize: 12,
              color: "var(--muted)",
            }}
          >
            {L(
              "Antes de cambiar nada se guarda una copia:",
              "Before changing anything, a backup is saved:",
            )}{" "}
            <span className="mono" style={{ color: "var(--fg)" }}>
              {home(plan.backup || `${plan.file}.orch-bak`)}
            </span>
            .{" "}
            {L(
              "Tus otros ajustes se conservan.",
              "Your other settings are preserved.",
            )}
          </div>

          {!done && (
            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                fontSize: 12.5,
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={allowed}
                onChange={(e) => setAllowed(e.target.checked)}
                style={{ accentColor: "var(--acc)", width: 15, height: 15 }}
              />
              <span>
                {L(
                  "Doy permiso para modificar este archivo",
                  "I allow modifying this file",
                )}
              </span>
            </label>
          )}
          {!done && manual && (
            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                fontSize: 12.5,
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={force}
                onChange={(e) => setForce(e.target.checked)}
                style={{ accentColor: "var(--acc)", width: 15, height: 15 }}
              />
              <span>{L("Añadirlas igualmente", "Add them anyway")}</span>
            </label>
          )}
        </>
      )}
    </Modal>
  );
}
