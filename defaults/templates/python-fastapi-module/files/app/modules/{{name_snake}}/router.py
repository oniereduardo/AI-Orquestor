from fastapi import APIRouter

from . import service
from .schemas import {{Name}}Item

router = APIRouter(prefix="/api/{{name_kebab}}", tags=["{{name_kebab}}"])


@router.get("", response_model=list[{{Name}}Item])
def list_{{name_snake}}():
    return service.list_items()
