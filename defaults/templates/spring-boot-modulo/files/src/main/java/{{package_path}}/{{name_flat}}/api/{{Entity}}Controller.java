package {{package}}.{{name_flat}}.api;

import {{package}}.{{name_flat}}.api.dto.{{Entity}}Request;
import {{package}}.{{name_flat}}.api.dto.{{Entity}}Response;
import {{package}}.{{name_flat}}.aplicacion.{{Entity}}Service;
import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("{{route}}")
public class {{Entity}}Controller {

    private final {{Entity}}Service service;

    public {{Entity}}Controller({{Entity}}Service service) {
        this.service = service;
    }

    @GetMapping
    public List<{{Entity}}Response> listar() {
        return service.listar();
    }

    @GetMapping("/{id}")
    public {{Entity}}Response obtener(@PathVariable UUID id) {
        return service.obtener(id);
    }

    @PostMapping
    public ResponseEntity<{{Entity}}Response> crear(@Valid @RequestBody {{Entity}}Request request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(service.crear(request));
    }

    @PutMapping("/{id}")
    public {{Entity}}Response actualizar(@PathVariable UUID id, @Valid @RequestBody {{Entity}}Request request) {
        return service.actualizar(id, request);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> eliminar(@PathVariable UUID id) {
        service.eliminar(id);
        return ResponseEntity.noContent().build();
    }
}
