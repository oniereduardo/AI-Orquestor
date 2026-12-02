import { useState } from "react";
import { api } from "../lib/api";
import { useToast } from "../lib/live";
import { useT } from "../lib/i18n";
import { useConfirm } from "./Confirm";
import { Btn, Field, Modal, inputStyle } from "./Form";
import InfoNote from "./InfoNote";

const HELP = {
  gitlab: [
    "Usa un token personal con permiso read_api (Preferencias › Tokens de acceso).",
    "Use a personal access token with read_api scope (Preferences › Access Tokens).",
  ],
  github: [
    "Usa un Personal Access Token con permiso de lectura de repositorios y Actions.",
    "Use a Personal Access Token with read access to repositories and Actions.",
  ],
  basecamp: [
    "Credenciales OAuth de tu aplicación en 37signals Launchpad + ID de cuenta.",
    "OAuth credentials for your 37signals Launchpad app + Account ID.",
  ],
};

/** Modal compartido para configurar, probar y quitar integraciones (GitLab, GitHub, Basecamp).
 *  Para GitLab/GitHub, `item` es una conexión: la principal, una adicional o una nueva (`item.id` vacío + `item.provider`). */
export default function ConnectorModal({
  item: initialItem,
  onClose,
  onSaved,
}) {
  const { en, L } = useT();
  const toast = useToast();
  const confirm = useConfirm();
  const [item, setItem] = useState(initialItem);
  const [removeLegacy, setRemoveLegacy] = useState(false);
  const isBc = item.id === "basecamp";
  const kind = item.provider ?? item.id;
  const isNew = !item.id;
  const named = !!item.provider && !item.primary; // las conexiones adicionales llevan nombre propio
  const providerName =
    kind === "github" ? "GitHub" : kind === "gitlab" ? "GitLab" : item.name;
  const [name, setName] = useState(named ? item.name || "" : "");
  const [url, setUrl] = useState(item.url || item.url_example || "");
  const [token, setToken] = useState("");
  const [accountId, setAccountId] = useState(
    item.account_id ? String(item.account_id) : "",
  );
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [refreshToken, setRefreshToken] = useState("");
  const [err, setErr] = useState({});
  const [busy, setBusy] = useState("");
  const [testState, setTestState] = useState(item.last_test ?? null);

  const storeLabel =
    item.store === "keyring"
      ? L("llavero del sistema", "system keychain")
      : item.store === "file"
        ? L(
            "config.json (solo este equipo, permisos 600)",
            "config.json (this machine only, mode 600)",
          )
        : (item.store ?? L("este equipo", "this machine"));

  const validate = () => {
    const e = {};
    if (!isBc) {
      if (named && !name.trim())
        e.name = L(
          "Ponle un nombre para reconocerla (p. ej. «GitLab de la empresa»)",
          "Give it a name you will recognise (e.g. “Company GitLab”)",
        );
      const u = url.trim();
      if (!u)
        e.url = L("Indica la dirección del servidor", "Enter the server URL");
      else if (!u.startsWith("https://"))
        e.url = L(
          "La dirección debe empezar por https://",
          "URL must start with https://",
        );
      if (!item.configured && !token.trim())
        e.token = L("Introduce una clave de acceso", "Enter an access token");
    } else {
      if (!accountId.trim() || !/^\d+$/.test(accountId.trim()))
        e.account_id = L(
          "Indica el ID numérico de la cuenta",
          "Enter the numeric Account ID",
        );
      if (!item.configured) {
        if (!clientId.trim()) e.client_id = L("Requerido", "Required");
        if (!clientSecret.trim()) e.client_secret = L("Requerido", "Required");
        if (!refreshToken.trim()) e.refresh_token = L("Requerido", "Required");
      }
    }
    setErr(e);
    return Object.keys(e).length === 0;
  };

  const buildPayload = () => {
    if (!isBc) {
      const p = { url: url.trim().replace(/\/$/, "") };
      if (token.trim()) p.token = token.trim();
      if (named) p.name = name.trim();
      return p;
    }
    const p = { account_id: Number(accountId.trim()) };
    if (clientId.trim()) p.client_id = clientId.trim();
    if (clientSecret.trim()) p.client_secret = clientSecret.trim();
    if (refreshToken.trim()) p.refresh_token = refreshToken.trim();
    return p;
  };

  // Crea la conexión la primera vez (POST) y después la actualiza (PUT).
  const persist = async () => {
    if (!item.id) {
      const created = await api.post("/api/integrations", {
        provider: item.provider,
        token: "",
        ...buildPayload(),
      });
      setItem(created);
      return created;
    }
    return api.put(`/api/integrations/${item.id}`, buildPayload());
  };

  const save = async (e) => {
    e?.preventDefault();
    if (!validate()) return;
    setBusy("save");
    try {
      const saved = await persist();
      toast(
        L(`${saved.name} guardada`, `${saved.name} saved`),
        saved.configured
          ? L(
              "credenciales almacenadas en este equipo",
              "credentials stored on this machine",
            )
          : "",
      );
      onSaved?.(saved);
      onClose();
    } catch (e2) {
      setErr({ form: e2.message });
    } finally {
      setBusy("");
    }
  };

  const saveAndTest = async () => {
    if (!validate()) return;
    setBusy("test");
    setTestState(null);
    try {
      const saved = await persist();
      const tested = await api.post(`/api/integrations/${saved.id}/test`, {});
      setItem(tested);
      setTestState(tested.last_test);
      onSaved?.(tested);
      if (tested.last_test?.ok)
        toast(
          L(`${item.name} conectada`, `${item.name} connected`),
          tested.last_test.detail,
        );
    } catch (e2) {
      setTestState({ ok: false, detail: e2.message });
    } finally {
      setBusy("");
    }
  };

  const remove = async () => {
    const ok = await confirm({
      always: true,
      danger: true,
      ok: L("Quitar integración", "Remove integration"),
      title: L(`¿Quitar ${item.name}?`, `Remove ${item.name}?`),
      detail: named
        ? L(
            "Se borran la conexión y su clave de este equipo. Los proyectos que la usaban vuelven a la conexión automática.",
            "The connection and its key are deleted from this machine. Projects that used it go back to the automatic connection.",
          )
        : L(
            `Las claves se borrarán de este equipo.${hasLegacy ? " También se borran las credenciales antiguas del llavero (cuenta «basecamp»)." : ""} Tus proyectos y tareas no se ven afectados.`,
            `Keys will be deleted from this machine.${hasLegacy ? " The old keychain credentials (account “basecamp”) are deleted too." : ""} Your projects and tasks are unaffected.`,
          ),
      prefix: "✕",
      command: `DELETE /api/integrations/${item.id}`,
    });
    if (!ok) return;
    setBusy("remove");
    try {
      const r = await api.del(`/api/integrations/${item.id}`);
      toast(
        L(`${item.name} eliminada`, `${item.name} removed`),
        L(
          "Las claves se borraron de este equipo.",
          "Keys were deleted from this machine.",
        ),
      );
      onSaved?.(r);
      onClose();
    } catch (e2) {
      toast(L("No se pudo quitar", "Could not remove"), e2.message, true);
    } finally {
      setBusy("");
    }
  };

  const helpText = HELP[kind]
    ? en
      ? HELP[kind][1]
      : HELP[kind][0]
    : item.desc;
  const keys = item.keys ?? [];
  const keyOf = (field) => keys.find((k) => k.field === field);
  const FIELD_LABEL = {
    token: L("Clave de acceso", "Access token"),
    client_id: "Client ID",
    client_secret: "Client Secret",
    refresh_token: "Refresh token",
  };
  const WHERE = {
    keyring: [L("Guardada en el llavero", "Saved in the keychain"), "#2FB67C"],
    legacy: [
      L("En el llavero antiguo", "In the old keychain entry"),
      "#D29922",
    ],
    file: [L("Guardada en config.json", "Saved in config.json"), "#D29922"],
  };
  const hasLegacy = keys.some((k) => k.where === "legacy");
  const savedPh = (field) => {
    const w = keyOf(field)?.where;
    return w === "keyring"
      ? L("•••••••• (guardada en el llavero)", "•••••••• (saved in keychain)")
      : w
        ? L("•••••••• (guardada)", "•••••••• (saved)")
        : "";
  };
  const adopt = async () => {
    setBusy("adopt");
    try {
      const r = await api.post("/api/integrations/basecamp/adopt-legacy", {
        remove_legacy: removeLegacy,
      });
      setItem(r);
      onSaved?.(r);
      toast(
        L(
          "Credenciales de Basecamp guardadas en el llavero",
          "Basecamp credentials saved in the keychain",
        ),
        r.legacy_removed?.length
          ? L("se borraron las entradas antiguas", "old entries were deleted")
          : L("las entradas antiguas se conservan", "old entries were kept"),
      );
    } catch (e2) {
      toast(L("No se pudieron pasar", "Could not move them"), e2.message, true);
    } finally {
      setBusy("");
    }
  };

  return (
    <Modal
      title={
        isNew
          ? L(
              `Nueva conexión de ${providerName}`,
              `New ${providerName} connection`,
            )
          : L(`Configurar ${item.name}`, `Configure ${item.name}`)
      }
      kicker={L("Integraciones", "Integrations")}
      onClose={onClose}
      width={540}
      footer={
        <>
          {(item.configured || (named && item.id)) && (
            <Btn danger type="button" disabled={!!busy} onClick={remove}>
              {named
                ? L("Eliminar conexión", "Delete connection")
                : L("Quitar", "Remove")}
            </Btn>
          )}
          <span style={{ marginLeft: "auto" }} />
          <Btn type="button" onClick={onClose}>
            {L("Cancelar", "Cancel")}
          </Btn>
          <Btn type="button" disabled={!!busy} onClick={saveAndTest}>
            {busy === "test"
              ? L("Probando…", "Testing…")
              : L("Probar conexión", "Test connection")}
          </Btn>
          <Btn primary type="submit" form="connector-form" disabled={!!busy}>
            {busy === "save"
              ? L("Guardando…", "Saving…")
              : L("Guardar", "Save")}
          </Btn>
        </>
      }
    >
      <p
        style={{
          margin: 0,
          fontSize: 12.5,
          color: "var(--muted)",
          lineHeight: 1.5,
        }}
      >
        {helpText}
      </p>

      <form
        id="connector-form"
        onSubmit={save}
        style={{ display: "flex", flexDirection: "column", gap: 12 }}
      >
        {!isBc ? (
          <>
            {named && (
              <Field
                label={L("Nombre", "Name")}
                error={err.name}
                hint={L(
                  "Para elegirla en cada proyecto.",
                  "Used to pick it for each project.",
                )}
              >
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={
                    kind === "github"
                      ? L("GitHub de otra cuenta", "GitHub, another account")
                      : L("GitLab de la empresa", "Company GitLab")
                  }
                  style={inputStyle}
                />
              </Field>
            )}
            <Field
              label={L("Dirección", "Server URL")}
              error={err.url}
              hint={L(
                `Solo https. Ejemplo: ${item.url_example}`,
                `HTTPS only. Example: ${item.url_example}`,
              )}
            >
              <input
                className="mono"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder={item.url_example}
                style={inputStyle}
              />
            </Field>
            <Field
              label={L("Clave de acceso (token)", "Access token")}
              error={err.token}
              hint={
                item.configured
                  ? L(
                      "Déjala vacía si no quieres cambiar la clave actual.",
                      "Leave blank to keep the current token.",
                    )
                  : undefined
              }
            >
              <input
                className="mono"
                type="password"
                autoComplete="off"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder={
                  savedPh("token") ||
                  (kind === "gitlab" ? "glpat-…" : "github_pat_…")
                }
                style={inputStyle}
              />
            </Field>
          </>
        ) : (
          <>
            <Field
              label="Account ID"
              error={err.account_id}
              hint={L(
                "Número que aparece en la URL de Basecamp (3.basecamp.com/<account_id>/…).",
                "Number shown in your Basecamp URL (3.basecamp.com/<account_id>/…).",
              )}
            >
              <input
                className="mono"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                placeholder="1234567"
                style={inputStyle}
              />
            </Field>
            <Field label="Client ID" error={err.client_id}>
              <input
                className="mono"
                autoComplete="off"
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                placeholder={savedPh("client_id")}
                style={inputStyle}
              />
            </Field>
            <Field label="Client Secret" error={err.client_secret}>
              <input
                className="mono"
                type="password"
                autoComplete="off"
                value={clientSecret}
                onChange={(e) => setClientSecret(e.target.value)}
                placeholder={savedPh("client_secret")}
                style={inputStyle}
              />
            </Field>
            <Field label="Refresh token" error={err.refresh_token}>
              <input
                className="mono"
                type="password"
                autoComplete="off"
                value={refreshToken}
                onChange={(e) => setRefreshToken(e.target.value)}
                placeholder={savedPh("refresh_token")}
                style={inputStyle}
              />
            </Field>
          </>
        )}
      </form>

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

      {testState && (
        <div
          role={testState.ok ? "status" : "alert"}
          style={{
            padding: "9px 12px",
            borderRadius: 8,
            border: `1px solid ${testState.ok ? "rgba(47,182,124,.4)" : "rgba(240,82,82,.45)"}`,
            background: testState.ok
              ? "rgba(47,182,124,.08)"
              : "rgba(240,82,82,.08)",
            color: testState.ok ? "#2FB67C" : "#F05252",
            fontSize: 12.5,
          }}
        >
          {testState.ok ? "✓ " : "✕ "}
          {testState.detail}
        </div>
      )}

      {hasLegacy && (
        <InfoNote
          tone="warn"
          title={L(
            "Credenciales en el llavero antiguo",
            "Credentials in the old keychain entry",
          )}
        >
          <span style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <span>
              {L(
                "Estas claves se guardaron a mano en el llavero (cuenta «basecamp»). Funcionan, pero no se gestionan desde aquí. Pásalas al llavero del orquestador para poder cambiarlas o quitarlas desde el panel.",
                "These keys were saved by hand in the keychain (account “basecamp”). They work, but are not managed here. Move them to the orchestrator keychain entry to change or remove them from the dashboard.",
              )}
            </span>
            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                color: "var(--fg)",
              }}
            >
              <input
                type="checkbox"
                checked={removeLegacy}
                onChange={(e) => setRemoveLegacy(e.target.checked)}
                style={{ accentColor: "var(--acc)" }}
              />
              {L(
                "Borrar las entradas antiguas después de copiarlas",
                "Delete the old entries after copying them",
              )}
            </label>
            <span>
              <Btn
                type="button"
                disabled={!!busy}
                onClick={adopt}
                style={{ padding: "5px 11px", fontSize: 12 }}
              >
                {busy === "adopt"
                  ? L("Pasando…", "Moving…")
                  : L(
                      "Pasar al llavero del orquestador",
                      "Move to the orchestrator keychain",
                    )}
              </Btn>
            </span>
          </span>
        </InfoNote>
      )}

      <InfoNote
        compact
        tone={item.store === "keyring" ? "info" : "warn"}
        title={L("Claves de este equipo", "Keys on this machine")}
        items={[
          ...keys.map((k) => {
            const w = WHERE[k.where];
            return {
              label: FIELD_LABEL[k.field] ?? k.field,
              color: w ? w[1] : "var(--muted)",
              text: (
                <>
                  {w ? w[0] : L("Sin guardar", "Not saved")}
                  {k.entry && (
                    <span className="mono" style={{ fontSize: 11 }}>
                      {" "}
                      · {k.entry}
                    </span>
                  )}
                </>
              ),
            };
          }),
          {
            label: L("Dónde", "Where"),
            color: "var(--muted)",
            text:
              item.store === "keyring"
                ? L(
                    `En el ${storeLabel} de este equipo (servicio «ai-orchestrator»). Nunca salen de tu máquina ni se muestran en el panel.`,
                    `In this machine’s ${storeLabel} (service “ai-orchestrator”). They never leave your machine and are never shown in the dashboard.`,
                  )
                : L(
                    "Este equipo no tiene llavero disponible: se guardan en config.json (permisos 600). En Linux instala secret-tool (GNOME Keyring o KWallet) para usar el llavero.",
                    "No keychain is available on this machine: keys are stored in config.json (mode 600). On Linux, install secret-tool (GNOME Keyring or KWallet) to use the keychain.",
                  ),
          },
        ]}
      />
    </Modal>
  );
}
