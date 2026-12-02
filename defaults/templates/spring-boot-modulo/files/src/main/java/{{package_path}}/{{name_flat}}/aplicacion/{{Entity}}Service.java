package {{package}}.{{name_flat}}.aplicacion;

import {{package}}.{{name_flat}}.api.dto.{{Entity}}Request;
import {{package}}.{{name_flat}}.api.dto.{{Entity}}Response;
import {{package}}.{{name_flat}}.dominio.{{Entity}}NoEncontrado;
import {{package}}.{{name_flat}}.infraestructura.persistencia.{{Entity}};
import {{package}}.{{name_flat}}.infraestructura.persistencia.{{Entity}}Repository;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class {{Entity}}Service {

    private final {{Entity}}Repository repository;

    public {{Entity}}Service({{Entity}}Repository repository) {
        this.repository = repository;
    }

    public List<{{Entity}}Response> listar() {
        return repository.findAll().stream().map({{Entity}}Response::de).toList();
    }

    public {{Entity}}Response obtener(UUID id) {
        return {{Entity}}Response.de(buscar(id));
    }

    @Transactional
    public {{Entity}}Response crear({{Entity}}Request request) {
        {{Entity}} entidad = new {{Entity}}();
        entidad.setNombre(request.nombre());
        return {{Entity}}Response.de(repository.save(entidad));
    }

    @Transactional
    public {{Entity}}Response actualizar(UUID id, {{Entity}}Request request) {
        {{Entity}} entidad = buscar(id);
        entidad.setNombre(request.nombre());
        return {{Entity}}Response.de(entidad);
    }

    @Transactional
    public void eliminar(UUID id) {
        repository.delete(buscar(id));
    }

    private {{Entity}} buscar(UUID id) {
        return repository.findById(id).orElseThrow(() -> new {{Entity}}NoEncontrado(id));
    }
}
