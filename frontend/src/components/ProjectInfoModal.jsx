import { useEffect, useMemo, useState } from "react";
import { api, baseUrl } from "../lib/api";
import { useToast } from "../lib/live";
import { useT } from "../lib/i18n";
import { tint } from "../lib/util";
import { Btn, Modal, inputStyle } from "./Form";
import Icon, { Spinner } from "./Icons";
import { ProjectIcon, StackBadges } from "./Shared";

/** Modal con la información de un proyecto y selector de imagen desde las carpetas de imágenes del repo. */
export default function ProjectInfoModal({ project, onClose, onUpdated }) {
  const { L } = useT();
  const toast = useToast();
  const [info, setInfo] = useState(project);
  const [images, setImages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedRel, setSelectedRel] = useState("");
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setSelectedRel("");
    setQuery("");
    setInfo(project);
    Promise.all([
      api.get(`/api/projects/${encodeURIComponent(project.id)}`).catch(() => project),
      api.get(`/api/projects/${encodeURIComponent(project.id)}/images`).catch(() => ({ images: [] })),
    ]).then(([projData, imgData]) => {
      if (!alive) return;
      if (projData) setInfo(projData);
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

  const applyIcon = async () => {
    if (!selectedRel) return;
    setSaving(true);
    try {
      const r = await api.put(`/api/projects/${encodeURIComponent(info.id)}/icon`, {
        rel_path: selectedRel,
      });
      setInfo((cur) => ({
        ...cur,
        has_icon: r.has_icon,
        icon_version: r.icon_version,
        custom_icon: r.custom_icon,
      }));
      setSelectedRel("");
      toast(L("Imagen del proyecto actualizada", "Project image updated"), info.name);
      onUpdated?.();
    } catch (e) {
      toast(L("No se pudo actualizar la imagen", "Could not update image"), e.message, true);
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
          <Btn primary onClick={applyIcon} disabled={!selectedRel || saving}>
            {saving ? L("Guardando…", "Saving…") : L("Guardar imagen", "Save image")}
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
        <ProjectIcon project={info} size={52} />
        <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span style={{ fontWeight: 600, fontSize: 15 }}>{info?.name}</span>
            <span
              className="mono"
              style={{
                fontSize: 10.5,
                padding: "2px 7px",
                borderRadius: 99,
                background: tint(info?.color || "#7C7CF0", 0.16),
                color: info?.color || "#7C7CF0",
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
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5 }}>
            <span
              style={{
                width: 12,
                height: 12,
                borderRadius: "50%",
                background: info?.color || "#7C7CF0",
                flex: "none",
              }}
            />
            <span className="mono">{info?.color || "—"}</span>
          </span>
        </div>
      </div>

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
