import { useEffect, useMemo, useState } from "react";
import { api, baseUrl } from "../lib/api";
import { useToast } from "../lib/live";
import { useT } from "../lib/i18n";
import { PROJECT_PALETTE, tint } from "../lib/util";
import { Btn, Modal, inputStyle } from "./Form";
import Icon, { Spinner } from "./Icons";
import { ProjectIcon, StackBadges } from "./Shared";

const COLOR_SWATCHES = [
  ...PROJECT_PALETTE,
  "#4C8DFF",
  "#F05252",
  "#D29922",
  "#A855F7",
  "#14B8A6",
  "#F97316",
  "#EC4899",
  "#22C55E",
];

function normalizeHex(raw = "") {
  const s = String(raw).trim();
  if (!s) return null;
  const h = s.startsWith("#") ? s : `#${s}`;
  if (/^#[0-9a-fA-F]{6}$/.test(h)) return h.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(h)) {
    return `#${h[1]}${h[1]}${h[2]}${h[2]}${h[3]}${h[3]}`.toUpperCase();
  }
  return null;
}

/** Modal con la información de un proyecto y selector de imagen desde las carpetas de imágenes del repo. */
export default function ProjectInfoModal({ project, onClose, onUpdated }) {
  const { L } = useT();
  const toast = useToast();
  const [info, setInfo] = useState(project);
  const [images, setImages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedRel, setSelectedRel] = useState("");
  const [colorInput, setColorInput] = useState((project?.color || "#7C7CF0").toUpperCase());
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setSelectedRel("");
    setPaletteOpen(false);
    setQuery("");
    setInfo(project);
    setColorInput((project?.color || "#7C7CF0").toUpperCase());
    Promise.all([
      api.get(`/api/projects/${encodeURIComponent(project.id)}`).catch(() => project),
      api.get(`/api/projects/${encodeURIComponent(project.id)}/images`).catch(() => ({ images: [] })),
    ]).then(([projData, imgData]) => {
      if (!alive) return;
      if (projData) {
        setInfo(projData);
        setColorInput((projData.color || "#7C7CF0").toUpperCase());
      }
      setImages(Array.isArray(imgData?.images) ? imgData.images : []);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [project]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return images;
    return images.filter(
      (img) =>
        img.name.toLowerCase().includes(q) ||
        img.folder.toLowerCase().includes(q) ||
        img.rel_path.toLowerCase().includes(q),
    );
  }, [images, query]);

  const counts = info?.task_counts ?? {};
  const totalTasks = Object.values(counts).reduce((a, b) => a + Number(b || 0), 0);
  const doneTasks = Number(counts.done || 0);
  const activeTasks = Math.max(0, totalTasks - doneTasks);

  const normalizedColor = normalizeHex(colorInput);
  const currentColor = (info?.color || "#7C7CF0").toUpperCase();
  const previewColor = normalizedColor || currentColor;
  const colorChanged = Boolean(normalizedColor && normalizedColor !== currentColor);
  const colorInvalid = colorInput.trim() !== "" && !normalizedColor;
  const hasChanges = Boolean(selectedRel) || colorChanged;

  const saveChanges = async () => {
    if (!hasChanges || colorInvalid) return;
    setSaving(true);
    try {
      let nextInfo = info;
      if (colorChanged) {
        const updated = await api.patch(`/api/projects/${encodeURIComponent(info.id)}`, {
          color: normalizedColor,
        });
        nextInfo = { ...nextInfo, ...updated, color: normalizedColor };
        setColorInput(normalizedColor);
      }
      if (selectedRel) {
        const r = await api.put(`/api/projects/${encodeURIComponent(info.id)}/icon`, {
          rel_path: selectedRel,
        });
        nextInfo = {
          ...nextInfo,
          has_icon: r.has_icon,
          icon_version: r.icon_version,
          custom_icon: r.custom_icon,
        };
        setSelectedRel("");
      }
      setInfo(nextInfo);
      setPaletteOpen(false);
      toast(
        colorChanged && selectedRel
          ? L("Proyecto actualizado", "Project updated")
          : colorChanged
            ? L("Color del proyecto actualizado", "Project color updated")
            : L("Imagen del proyecto actualizada", "Project image updated"),
        info.name,
      );
      onUpdated?.();
    } catch (e) {
      toast(L("No se pudieron guardar los cambios", "Could not save changes"), e.message, true);
    } finally {
      setSaving(false);
    }
  };

  const resetIcon = async () => {
    setSaving(true);
    try {
      const r = await api.del(`/api/projects/${encodeURIComponent(info.id)}/icon`);
      setInfo((cur) => ({
        ...cur,
        has_icon: r.has_icon,
        icon_version: r.icon_version,
        custom_icon: false,
      }));
      setSelectedRel("");
      toast(L("Imagen automática restaurada", "Automatic image restored"), info.name);
      onUpdated?.();
    } catch (e) {
      toast(L("No se pudo restaurar la imagen", "Could not restore image"), e.message, true);
    } finally {
      setSaving(false);
    }
  };

  const infoItemStyle = {
    padding: "9px 11px",
    borderRadius: 8,
    border: "1px solid var(--line)",
    background: "var(--bg)",
    display: "flex",
    flexDirection: "column",
    gap: 3,
    minWidth: 0,
  };

  return (
    <Modal
      title={info?.name || project.name}
      kicker={L("Información del proyecto", "Project information")}
      width={660}
      onClose={onClose}
      footer={
        <>
          {info?.custom_icon && (
            <Btn onClick={resetIcon} disabled={saving}>
              {L("Restaurar automática", "Restore automatic")}
            </Btn>
          )}
          <span style={{ flex: 1 }} />
          <Btn onClick={onClose}>{L("Cerrar", "Close")}</Btn>
          <Btn primary onClick={saveChanges} disabled={!hasChanges || colorInvalid || saving}>
            {saving ? L("Guardando…", "Saving…") : L("Guardar cambios", "Save changes")}
          </Btn>
        </>
      }
    >
      {/* Cabecera del proyecto */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 14,
          padding: 14,
          borderRadius: 11,
          border: "1px solid var(--line)",
          background: "var(--bg)",
        }}
      >
        <ProjectIcon project={{ ...info, color: previewColor }} size={52} />
        <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span style={{ fontWeight: 600, fontSize: 15 }}>{info?.name}</span>
            <span
              className="mono"
              style={{
                fontSize: 10.5,
                padding: "2px 7px",
                borderRadius: 99,
                background: tint(previewColor, 0.16),
                color: previewColor,
              }}
            >
              {info?.id}
            </span>
          </div>
          {info?.description && (
            <span style={{ fontSize: 12.5, color: "var(--muted)", lineHeight: 1.45 }}>
              {info.description}
            </span>
          )}
          <StackBadges stack={info?.stack} size={16} />
        </div>
      </div>

      {/* Metadatos del proyecto */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 8 }}>
        <div style={infoItemStyle}>
          <span style={{ fontSize: 11, color: "var(--muted)" }}>{L("Analizador", "Analyzer")}</span>
          <span className="mono" style={{ fontSize: 12.5, fontWeight: 500 }}>
            {info?.detected_analyzer || info?.analyzer || "auto"}
          </span>
        </div>
        <div style={infoItemStyle}>
          <span style={{ fontSize: 11, color: "var(--muted)" }}>{L("Tareas", "Tasks")}</span>
          <span style={{ fontSize: 12.5, fontWeight: 500 }}>
            {totalTasks}{" "}
            <span style={{ color: "var(--muted)", fontWeight: 400 }}>
              ({activeTasks} {L("activas", "active")} · {doneTasks} {L("completadas", "done")})
            </span>
          </span>
        </div>
        <div style={infoItemStyle}>
          <span style={{ fontSize: 11, color: "var(--muted)" }}>{L("Color", "Color")}</span>
          <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
            <button
              type="button"
              onClick={() => setPaletteOpen((o) => !o)}
              aria-label={L("Abrir paleta de colores", "Open color palette")}
              title={L("Elegir color de la paleta", "Pick color from palette")}
              style={{
                width: 22,
                height: 22,
                borderRadius: "50%",
                background: previewColor,
                border: `2px solid ${paletteOpen ? "var(--fg)" : "var(--line)"}`,
                boxShadow: paletteOpen ? `0 0 0 2px ${tint(previewColor, 0.35)}` : "none",
                cursor: "pointer",
                flex: "none",
              }}
            />
            <input
              className="mono"
              value={colorInput}
              onChange={(e) => setColorInput(e.target.value)}
              onBlur={() => {
                const norm = normalizeHex(colorInput);
                if (norm) setColorInput(norm);
              }}
              placeholder="#7C7CF0"
              aria-label={L("Código hexadecimal del color", "Hex color code")}
              style={{
                width: "100%",
                minWidth: 0,
                padding: "3px 7px",
                borderRadius: 6,
                border: `1px solid ${colorInvalid ? "#F05252" : "var(--line)"}`,
                background: "var(--elev)",
                color: "var(--fg)",
                fontSize: 12,
                outline: "none",
              }}
            />
          </div>
          {colorInvalid && (
            <span style={{ fontSize: 10.5, color: "#F05252" }}>
              {L("Usa formato #RRGGBB", "Use #RRGGBB format")}
            </span>
          )}
        </div>
      </div>

      {paletteOpen && (
        <div
          style={{
            padding: "10px 12px",
            borderRadius: 10,
            border: "1px solid var(--line)",
            background: "var(--bg)",
            display: "flex",
            flexDirection: "column",
            gap: 8,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <span style={{ fontSize: 11.5, color: "var(--muted)", fontWeight: 500 }}>
              {L("Paleta de colores", "Color palette")}
            </span>
            <label
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                fontSize: 11.5,
                color: "var(--muted)",
                cursor: "pointer",
              }}
            >
              <span>{L("Personalizado", "Custom")}</span>
              <input
                type="color"
                value={previewColor}
                onChange={(e) => setColorInput(e.target.value.toUpperCase())}
                aria-label={L("Selector de color personalizado", "Custom color picker")}
                style={{
                  width: 24,
                  height: 20,
                  padding: 0,
                  border: "1px solid var(--line)",
                  borderRadius: 4,
                  background: "transparent",
                  cursor: "pointer",
                }}
              />
            </label>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap" }}>
            {COLOR_SWATCHES.map((c) => {
              const active = previewColor.toUpperCase() === c.toUpperCase();
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => {
                    setColorInput(c.toUpperCase());
                    setPaletteOpen(false);
                  }}
                  title={c}
                  aria-label={c}
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: "50%",
                    background: c,
                    border: active ? "2px solid var(--fg)" : "1px solid rgba(255,255,255,.18)",
                    boxShadow: active ? `0 0 0 2px ${tint(c, 0.35)}` : "none",
                    cursor: "pointer",
                    display: "grid",
                    placeItems: "center",
                    color: "#fff",
                    flex: "none",
                  }}
                >
                  {active && <Icon name="check" size={11} stroke={2.8} />}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Selector de imagen desde el repositorio del proyecto */}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <span style={{ fontSize: 13, fontWeight: 600 }}>
              {L("Imagen del proyecto", "Project image")}
            </span>
            <span style={{ fontSize: 12, color: "var(--muted)" }}>
              {L(
                "Selecciona una imagen encontrada en las carpetas del proyecto para usarla como icono.",
                "Select an image found in the project folders to use as its icon.",
              )}
            </span>
          </div>
          {images.length > 0 && (
            <span className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
              {filtered.length}/{images.length}
            </span>
          )}
        </div>

        {images.length > 8 && (
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={L("Filtrar imágenes por nombre o carpeta…", "Filter images by name or folder…")}
            style={inputStyle}
          />
        )}

        {loading ? (
          <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "22px 12px", justifyContent: "center", color: "var(--muted)", fontSize: 12.5 }}>
            <Spinner size={15} />
            {L("Buscando imágenes en el proyecto…", "Scanning images in project…")}
          </div>
        ) : filtered.length === 0 ? (
          <div
            style={{
              padding: "20px 14px",
              borderRadius: 10,
              border: "1px dashed var(--line)",
              textAlign: "center",
              color: "var(--muted)",
              fontSize: 12.5,
            }}
          >
            {images.length === 0
              ? L(
                  "No se encontraron imágenes en las carpetas del proyecto. Se mostrará el círculo de color con sus iniciales.",
                  "No images were found in the project folders. A colored circle with its initials will be shown.",
                )
              : L("Ninguna imagen coincide con el filtro.", "No images match the filter.")}
          </div>
        ) : (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(112px, 1fr))",
              gap: 8,
              maxHeight: 260,
              overflowY: "auto",
              padding: 2,
            }}
          >
            {filtered.map((img) => {
              const active = selectedRel === img.rel_path;
              const src = `${baseUrl()}/api/projects/${encodeURIComponent(info.id)}/image?rel=${encodeURIComponent(img.rel_path)}`;
              return (
                <button
                  key={img.rel_path}
                  type="button"
                  onClick={() => setSelectedRel(active ? "" : img.rel_path)}
                  title={img.rel_path}
                  className="hv"
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: 6,
                    padding: "10px 8px",
                    borderRadius: 10,
                    border: `1.5px solid ${active ? "var(--acc)" : "var(--line)"}`,
                    background: active ? "var(--acc-soft)" : "var(--bg)",
                    minWidth: 0,
                    position: "relative",
                  }}
                >
                  {active && (
                    <span
                      style={{
                        position: "absolute",
                        top: 5,
                        right: 5,
                        width: 16,
                        height: 16,
                        borderRadius: "50%",
                        background: "var(--acc)",
                        color: "#fff",
                        display: "grid",
                        placeItems: "center",
                      }}
                    >
                      <Icon name="check" size={10} stroke={2.6} />
                    </span>
                  )}
                  <span
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 8,
                      display: "grid",
                      placeItems: "center",
                      background: "var(--elev)",
                      overflow: "hidden",
                      flex: "none",
                    }}
                  >
                    <img
                      src={src}
                      alt={img.name}
                      loading="lazy"
                      draggable={false}
                      style={{ width: 38, height: 38, objectFit: "contain", display: "block" }}
                    />
                  </span>
                  <span className="trunc" style={{ fontSize: 11.5, fontWeight: 500, maxWidth: "100%" }}>
                    {img.name}
                  </span>
                  {img.folder && (
                    <span className="mono trunc" style={{ fontSize: 9.5, color: "var(--muted)", maxWidth: "100%" }}>
                      {img.folder}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}
