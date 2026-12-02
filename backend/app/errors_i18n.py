"""Mensajes de error de la API en el idioma del panel.

El código lanza los errores en español; si la petición pide inglés (cabecera X-Orchestrator-Lang: en, o el ajuste
«language» del orquestador cuando falta la cabecera), el manejador de excepciones los traduce con este catálogo.
Los mensajes con valores variables se escriben con {} en español y {0}, {1}… en inglés.
tests/test_errors_i18n.py comprueba que todos los mensajes del código tienen traducción.
"""
import re

from . import settings

EXACT = {
    "Archivo de papelera no reconocible": "Unrecognised trash file",
    "Arista no existe": "Edge does not exist",
    "Basecamp no está configurado: añade sus credenciales en Ajustes › Integraciones":
        "Basecamp is not configured: add its credentials in Settings › Integrations",
    "Basecamp no respondió en 3 minutos": "Basecamp did not respond within 3 minutes",
    "Cambiar el arranque automático exige confirmación explícita": "Changing start at login requires explicit confirmation",
    "El artefacto no está en la papelera": "The artifact is not in the trash",
    "El comando debe ser un único ejecutable (los argumentos van aparte)":
        "The command must be a single executable (arguments go separately)",
    "El comando debe ser un único ejecutable (los argumentos van aparte, sin ; | & $ …)":
        "The command must be a single executable (arguments go separately, no ; | & $ …)",
    "El id no se puede cambiar; crea un analizador nuevo": "The id cannot be changed; create a new analyzer",
    "El plan espera la aprobación del usuario. Revisa `orch inbox` y espera el visto bueno.":
        "The plan is waiting for the user's approval. Check `orch inbox` and wait for the go-ahead.",
    "El usuario pidió cambios en el plan: léelos con `orch inbox`, actualiza el plan con `orch plan` y espera la aprobación.":
        "The user asked for changes to the plan: read them with `orch inbox`, update the plan with `orch plan` and wait for approval.",
    "Elige el proyecto en el que ejecutar la acción": "Choose the project to run the action in",
    "En los scripts externos solo se editan nombre, descripción y etiquetas":
        "For external scripts only the name, description and tags can be edited",
    "Esa dependencia crearía un ciclo": "That dependency would create a cycle",
    "Esta acción necesita un proyecto": "This action needs a project",
    "Esta acción toca servicios externos; reenvía con confirm=true": "This action touches external services; resend with confirm=true",
    "Este archivo ya tiene indicaciones del orquestador escritas a mano; no se añade otra copia":
        "This file already has orchestrator instructions written by hand; no second copy is added",
    "Este artefacto no tiene el formato del reporte mensual redactado (secciones «### 🔹 Proyecto» con viñetas «* **Tarea (N h):** …»). "
    "Pide al agente que redacte el reporte a partir de esta materia prima.":
        "This artifact is not a written monthly report (sections «### 🔹 Project» with bullets «* **Task (N h):** …»). "
        "Ask the agent to write the report from this raw material.",
    "Explica qué cambios pides": "Explain what changes you want",
    "Falta configurar la dirección o las claves": "The address or the keys are not configured",
    "Falta el id de la tarea": "The task id is missing",
    "GitLab no respondió en 45 s (¿estás conectado a la VPN?)": "GitLab did not respond within 45 s (are you connected to the VPN?)",
    "Indica qué cambio aplicar": "Say which change to apply",
    "La URL de este servidor viene de su configuración con credenciales; edítala allí":
        "This server's URL comes from its credentials configuration; edit it there",
    "La URL debe empezar por http:// o https://": "The URL must start with http:// or https://",
    "La dirección debe empezar por https://": "The address must start with https://",
    "La tarea no está en la papelera": "The task is not in the trash",
    "La tarea no tiene plan que revisar": "The task has no plan to review",
    "Las pruebas tardaron más de 10 minutos": "The tests took more than 10 minutes",
    "MCP deshabilitado": "MCP disabled",
    "Modificar la configuración del agente exige confirmación explícita": "Changing the agent's configuration requires explicit confirmation",
    "Modificar las instrucciones del agente exige confirmación explícita": "Changing the agent's instructions requires explicit confirmation",
    "No existe": "Does not exist",
    "No hay tareas que publicar": "There are no tasks to publish",
    "No se encontraron las credenciales antiguas de Basecamp en el llavero": "The old Basecamp credentials were not found in the keychain",
    "Nodo no existe": "Node does not exist",
    "Nombre de archivo no válido": "Invalid file name",
    "Nombre de archivo no válido (minúsculas, números, - _ .)": "Invalid file name (lowercase, numbers, - _ .)",
    "Nombre de artefacto no válido": "Invalid artifact name",
    "Nombre no válido": "Invalid name",
    "Publicar exige confirmación explícita": "Publishing requires explicit confirmation",
    "Registra antes un proyecto": "Register a project first",
    "Restaura primero la tarea principal": "Restore the parent task first",
    "Ruta excluida": "Excluded path",
    "Ruta fuera de ~/.ai-orchestrator": "Path outside ~/.ai-orchestrator",
    "Selecciona al menos una tarea": "Select at least one task",
    "Sin proyectos que sincronizar": "No projects to sync",
    "Skill no encontrada": "Skill not found",
    "Solo archivos .md": "Only .md files",
    "Solo archivos dentro de ~/Downloads": "Only files inside ~/Downloads",
    "Solo direcciones locales (localhost / 127.0.0.1)": "Only local addresses (localhost / 127.0.0.1)",
    "Solo se pueden borrar tus analizadores (los incluidos no se borran)": "Only your own analyzers can be deleted (built-in ones cannot)",
    "Un servidor HTTP necesita una URL": "An HTTP server needs a URL",
    "Un servidor stdio necesita un comando": "A stdio server needs a command",
    "Un use_case necesita project_id": "A use_case needs project_id",
    "Una tarea no puede depender de sí misma": "A task cannot depend on itself",
    "Ya existe un proyecto con ese id o ruta": "A project with that id or path already exists",
    "cross_project_link exige nodos de proyectos distintos": "cross_project_link requires nodes from different projects",
    "depends_on/triggers son internas; usa cross_project_link": "depends_on/triggers are internal; use cross_project_link",
    "source o target no existe (crea antes los nodos)": "source or target does not exist (create the nodes first)",
    # Middleware de seguridad
    "Falta la cabecera X-Orchestrator-Client": "The X-Orchestrator-Client header is missing",
    "Token inválido o ausente (Authorization: Bearer …). Ver ~/.ai-orchestrator/config.json":
        "Invalid or missing token (Authorization: Bearer …). See ~/.ai-orchestrator/config.json",
}

TEMPLATES = [
    ("Acción '{}' no existe", "Action '{0}' does not exist"),
    ("Analizador '{}' no existe", "Analyzer '{0}' does not exist"),
    ("Campo no válido para un servidor {}", "Invalid field for a {0} server"),
    ("El agente {} no está configurado", "Agent {0} is not configured"),
    ("El arranque automático no está disponible en {}", "Start at login is not available on {0}"),
    ("El tipo de entrega «{}» no se instala automáticamente", "Delivery type «{0}» cannot be installed automatically"),
    ("El tipo de entrega «{}» no tiene archivo de instrucciones conocido; añádelas a mano",
     "Delivery type «{0}» has no known instructions file; add them by hand"),
    ("Este conector necesita project_id ({})", "This connector needs project_id ({0})"),
    ("Integración '{}' no existe", "Integration '{0}' does not exist"),
    ("Los argumentos {} producen efectos externos; reenvía con confirm=true", "Arguments {0} have external effects; resend with confirm=true"),
    ("MCP '{}' no registrado", "MCP '{0}' is not registered"),
    ("No existe el artefacto {}/{}", "Artifact {0}/{1} does not exist"),
    ("No existe el paquete «{}»", "Pack «{0}» does not exist"),
    ("No existe el script {}", "Script {0} does not exist"),
    ("No existe la carpeta del proyecto: {}", "The project folder does not exist: {0}"),
    ("No existe la carpeta {}", "Folder {0} does not exist"),
    ("No existe la ruta {}", "Path {0} does not exist"),
    ("No existe {} en {}", "{0} does not exist in {1}"),
    ("No se encuentra '{}' en este equipo", "'{0}' was not found on this computer"),
    ("No se pudo exportar: {}", "Could not export: {0}"),
    ("Proyecto '{}' no existe", "Project '{0}' does not exist"),
    ("Tarea {} no existe", "Task {0} does not exist"),
    ("Tipo no ejecutable: {}", "Type cannot be run: {0}"),
    ("Ya existe el agente {}", "Agent {0} already exists"),
    ("Ya existe la tarea {} en {}", "Task {0} already exists in {1}"),
    ("Ya existe un conector con id '{}'", "A connector with id '{0}' already exists"),
    ("Ya existe una acción con id '{}'", "An action with id '{0}' already exists"),
    ("Ya existe una tarea activa con el código {}", "There is already an active task with code {0}"),
    ("Ya tienes un analizador «{}»", "You already have an analyzer «{0}»"),
    ("Zona no permitida: {}", "Area not allowed: {0}"),
    ("{} estará disponible próximamente", "{0} will be available soon"),
    ("{} está deshabilitado: no se le pueden asignar relevos (Agentes → activar).",
     "{0} is disabled: handoffs cannot be assigned to it (Agents → enable)."),
    ("{} no es un repositorio git", "{0} is not a git repository"),
    ("{} no es JSON válido; corrígelo antes de instalar ({})", "{0} is not valid JSON; fix it before installing ({1})"),
    ("«{}» está reservado", "«{0}» is reserved"),
    # Middleware de seguridad
    ("Host no local rechazado: {}", "Non-local host rejected: {0}"),
    ("Origen no permitido: {}", "Origin not allowed: {0}"),
]

_COMPILED = [(re.compile("^" + "(.+?)".join(re.escape(p) for p in es.split("{}")) + "$", re.S), en) for es, en in TEMPLATES]


def to_en(msg: str) -> str:
    """Traducción al inglés; si el mensaje no está en el catálogo se devuelve tal cual."""
    if msg in EXACT:
        return EXACT[msg]
    for rx, en in _COMPILED:
        m = rx.match(msg)
        if m:
            return en.format(*m.groups())
    return msg


def lang_of(headers) -> str:
    """Idioma pedido: cabecera X-Orchestrator-Lang o, si falta, el ajuste «language»."""
    h = (headers.get("x-orchestrator-lang") or "").lower()[:2]
    if h in ("es", "en"):
        return h
    try:
        return settings.load().get("language", "es")
    except Exception:  # noqa: BLE001 - nunca romper una respuesta de error por esto
        return "es"


def localize(msg, headers):
    return to_en(msg) if isinstance(msg, str) and lang_of(headers) == "en" else msg
