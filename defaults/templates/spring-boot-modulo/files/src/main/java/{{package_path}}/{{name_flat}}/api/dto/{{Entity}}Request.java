package {{package}}.{{name_flat}}.api.dto;

import jakarta.validation.constraints.NotBlank;

public record {{Entity}}Request(@NotBlank String nombre) {}
