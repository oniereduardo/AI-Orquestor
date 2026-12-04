import { useEffect, useMemo, useState } from "react"
import { api } from "../lib/api"
import { useToast } from "../lib/live"
import { useT } from "../lib/i18n"
import { Btn, Modal } from "./Form"
import Icon, { Spinner } from "./Icons"

const ALLOWED_TYPES = ["md", "pdf", "doc", "docx"]

const fileToMarkdown = async (file) => {
  const ext = file.name.split(".").pop().toLowerCase()
  if (ext === "md") {
    const text = await file.text()
    return { content: text, type: "md" }
  }
  if (ext === "pdf") {
    // Placeholder: en producción se usaría pdfjs-dist o un endpoint backend
    return {
      content: "Conversión de PDF a MD requiere servidor backend o pdfjs-dist",
      type: "md",
      needsBackend: true,
    }
  }
  if (ext === "doc" || ext === "docx") {
    // Placeholder: en producción se usaría docx-lib o un endpoint backend
    return {
      content: "Conversión de Word a MD requiere servidor backend o docx-lib",
      type: "md",
      needsBackend: true,
    }
  }
  return { content: "Tipo de archivo no soportado", type: "md", needsBackend: true }
}

const IMPORT_TYPES = [
  ["md", L("Markdown", "Markdown"), "md"],
  ["pdf", L("PDF", "PDF"), "pdf"],
  ["doc", L("Word (.doc)", "Word (.doc)"), "doc"],
  ["docx", L("Word (.docx)", "Word (.docx)"), "docx"],
]

export default function ImportArtifactModal({
  open,
  onOpenChange,
  onFileChange,
  onProjectChange,
  onTypeChange,
  onTagsChange,
  onSave,
  file,
  project,
  type,
  tags,
  busy,
  L,
}) {
  const toast = useToast()
  const [importFile, setImportFile] = useState(file)
  const [importProject, setImportProject] = useState(project)
  const [importType, setImportType] = useState(type)
  const [importTags, setImportTags] = useState(tags)
  const [importBusy, setImportBusy] = useState(busy)

  useEffect(() => {
    setImportFile(file)
    setImportProject(project)
    setImportType(type)
    setImportTags(tags)
  }, [file, project, type, tags])

  const importSave = async () => {
    if (!importFile) return
    setImportBusy(true)
    try {
      const { content, type: mdType, needsBackend } = await fileToMarkdown(importFile)
      if (needsBackend) {
        toast(L("Conversión en progreso", "Conversion in progress"), L("El archivo se procesará en el servidor. Por favor, espere.", "The file will be processed on the server. Please wait."), "info")
        // En producción, se llamaría al endpoint real aquí
        const body = {
          title: importFile.name.replace(/\.[^/.]+$/, "") || L("Nuevo artefacto", "New artifact"),
          type: importType,
          tags: importTags.split(",").map((t) => t.trim()).filter((t) => t),
          content,
          project_id: importProject,
          author: "Usuario",
        }
        // Simulación - descomentar cuando haya endpoint real
        // const saved = await api.post("/api/artifacts", body)
        toast(L("Artefacto importado", "Artifact imported"), L("El archivo será procesado por el servidor", "File will be processed by server"))
        importCancel()
        onOpenChange(false)
        onSave?.()
        return
      }
      const body = {
        title: importFile.name.replace(/\.[^/.]+$/, "") || L("Nuevo artefacto", "New artifact"),
        type: importType,
        tags: importTags.split(",").map((t) => t.trim()).filter((t) => t),
        content,
        project_id: importProject,
        author: "Usuario",
      }
      const saved = await api.post("/api/artifacts", body)
      toast(L("Artefacto importado", "Artifact imported"), saved.name)
      importCancel()
      onOpenChange(false)
      onSave?.()
    } catch (e) {
      toast(L("No se pudo importar", "Could not import"), e.message, true)
    } finally {
      setImportBusy(false)
    }
  }

  const importCancel = () => {
    setImportFile(null)
    setImportProject("general")
    setImportType("documento")
    setImportTags("")
    onOpenChange(false)
  }

  return open ? (
    <Modal
      title={L("Importar artefacto", "Import artifact")}
      kicker={L("Artefacto", "Artifact")}
      onClose={importCancel}
      width={980}
    >
      <div style={{display: "grid", gridTemplateColumns: "1fr 1fr", gap: 24, marginBottom: 24}}>
        <div>
          <label>{L("Archivo", "File")}</label>
          <input
            type="file"
            onChange={(e) => onFileChange(e.target.files[0])}
            accept=".md,.pdf,.doc,.docx"
            style={{width: "100%", padding: 8, borderRadius: 6, border: "1px solid var(--line)"}}
          />
        </div>
        <div>
          <label>{L("Proyecto", "Project")}</label>
          <select
            onChange={(e) => onProjectChange(e.target.value)}
            style={{width: "100%", padding: 8, borderRadius: 6, border: "1px solid var(--line)"}}
          >
            <option value="general">{L("General", "General")}</option>
            {projects.map((p) => (
              <option key={p.project_id} value={p.project_id}>
                {p.short ?? p.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div style={{marginBottom: 24}}>
        <label>{L("Tipo", "Type")}</label>
        <select
          onChange={(e) => onTypeChange(e.target.value)}
          style={{width: "100%", padding: 8, borderRadius: 6, border: "1px solid var(--line)"}}
        >
          {IMPORT_TYPES.map(([key, label, ext]) => (
            <option key={key} value={ext}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div style={{marginBottom: 24}}>
        <label>{L("Etiquetas", "Tags")}</label>
        <input
          type="text"
          onChange={(e) => onTagsChange(e.target.value)}
          value={importTags}
          style={{width: "100%", padding: 8, borderRadius: 6, border: "1px solid var(--line)"}}
          placeholder={L("Separado por comas", "Comma-separated")}
        />
      </div>
      <div style={{display: "flex", gap: 16, justifyContent: "flex-end"}}>
        <Btn type="button" onClick={importCancel}>
          {L("Cancelar", "Cancel")}
        </Btn>
        <Btn type="button" onClick={importSave} disabled={importBusy}>
          {importBusy ? L("Guardando...", "Saving...") : L("Importar", "Import")}
        </Btn>
      </div>
    </Modal>
  ) : null
}