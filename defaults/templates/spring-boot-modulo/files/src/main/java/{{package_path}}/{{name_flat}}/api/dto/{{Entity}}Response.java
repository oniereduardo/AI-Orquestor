package {{package}}.{{name_flat}}.api.dto;

import {{package}}.{{name_flat}}.infraestructura.persistencia.{{Entity}};
import java.util.UUID;

public record {{Entity}}Response(UUID id, String nombre) {

    public static {{Entity}}Response de({{Entity}} entidad) {
        return new {{Entity}}Response(entidad.getId(), entidad.getNombre());
    }
}
