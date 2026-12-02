import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { useSettings } from "../lib/settings";
import { useT } from "../lib/i18n";
import { PlayIcon } from "./Icons";
import { useScrollLock } from "../lib/scroll";

// Confirmación previa a ejecutar conectores y acciones (ajuste «confirm_run»).
const ConfirmContext = createContext(async () => true);

export function ConfirmProvider({ children }) {
  const { settings } = useSettings();
  const { L } = useT();
  const [req, setReq] = useState(null);
  const resolver = useRef(null);
  const okBtn = useRef(null);
  useScrollLock(!!req);

  const confirm = useCallback(
    (opts) => {
      if (settings.confirm_run === false && !opts.always)
        return Promise.resolve(true);
      return new Promise((resolve) => {
        resolver.current = resolve;
        setReq(opts);
      });
    },
    [settings.confirm_run],
  );
  const close = (v) => {
    resolver.current?.(v);
    resolver.current = null;
    setReq(null);
  };

  useEffect(() => {
    if (!req) return undefined;
    okBtn.current?.focus();
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [req]);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {req && (
        <div
          className="fade"
          onClick={() => close(false)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(5,6,9,.55)",
            zIndex: 80,
            display: "grid",
            placeItems: "center",
            padding: 24,
          }}
        >
          <div
            className="pop"
            role="alertdialog"
            aria-label={L("Confirmar ejecución", "Confirm execution")}
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "min(560px, 100%)",
              background: "var(--card)",
              border: "1px solid var(--line)",
              borderRadius: 14,
              overflow: "hidden",
              boxShadow: "0 30px 80px rgba(0,0,0,.45)",
            }}
          >
            <div
              style={{
                padding: "16px 18px",
                display: "flex",
                flexDirection: "column",
                gap: 6,
              }}
            >
              <span
                className="mono"
                style={{
                  fontSize: 10.5,
                  color: "var(--muted)",
                  letterSpacing: ".06em",
                  textTransform: "uppercase",
                }}
              >
                {L("Confirmar ejecución", "Confirm execution")}
              </span>
              <span style={{ fontSize: 15, fontWeight: 600 }}>{req.title}</span>
              {req.detail && (
                <span
                  style={{
                    fontSize: 12.5,
                    color: "var(--muted)",
                    lineHeight: 1.55,
                  }}
                >
                  {req.detail}
                </span>
              )}
            </div>
            <div
              className="mono"
              style={{
                margin: "0 18px",
                padding: "10px 12px",
                borderRadius: 8,
                border: "1px solid var(--line)",
                background: "var(--bg)",
                fontSize: 12,
                overflowX: "auto",
                whiteSpace: "pre",
              }}
            >
              <span style={{ color: "var(--muted)" }}>
                {req.prefix ?? "$"}{" "}
              </span>
              {req.command}
            </div>
            {req.warning && (
              <div
                style={{
                  margin: "10px 18px 0",
                  fontSize: 12,
                  color: "#D29922",
                }}
              >
                {req.warning}
              </div>
            )}
            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                gap: 8,
                padding: "16px 18px",
              }}
            >
              <button
                className="hv"
                onClick={() => close(false)}
                style={{
                  padding: "7px 14px",
                  borderRadius: 7,
                  border: "1px solid var(--line)",
                }}
              >
                {L("Cancelar", "Cancel")}
              </button>
              <button
                ref={okBtn}
                className="btnp"
                onClick={() => close(true)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "7px 14px",
                  borderRadius: 7,
                  background: req.danger ? "#F05252" : "var(--acc)",
                  color: req.danger ? "#0B0D11" : "var(--accfg)",
                  fontWeight: 500,
                }}
              >
                <PlayIcon />
                {req.ok ?? L("Ejecutar", "Run")}
              </button>
            </div>
            <div
              className="mono"
              style={{
                padding: "8px 18px",
                borderTop: "1px solid var(--line)",
                background: "var(--elev)",
                fontSize: 10.5,
                color: "var(--muted)",
              }}
            >
              {L(
                "Puedes desactivar esta confirmación en Ajustes · Seguridad de ejecución",
                "You can disable this confirmation in Settings · Run safety",
              )}
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  );
}

export const useConfirm = () => useContext(ConfirmContext);
