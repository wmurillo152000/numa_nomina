package com.nomina.numa.controller;

import com.nomina.numa.model.postgres.Empleado;
import com.nomina.numa.service.EmpleadoService;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.HashMap;
import java.util.Map;

@RestController
@RequestMapping("/api/empleados")
@RequiredArgsConstructor
public class EmpleadoController {

    private final EmpleadoService empleadoService;

    @GetMapping
    public ResponseEntity<Page<Empleado>> getEmpleados(
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "10") int size) {
        
        Pageable pageable = PageRequest.of(page, size);
        Page<Empleado> empleadosPage = empleadoService.findAll(pageable);
        
        return ResponseEntity.ok(empleadosPage);
    }

    // ✅ NUEVO: Endpoint para devolver los totales globales reales al Dashboard
    @GetMapping("/estadisticas")
    public ResponseEntity<Map<String, Long>> getEstadisticas() {
        Map<String, Long> stats = new HashMap<>();
        
        // Sumamos ambas formas (mayúsculas y minúsculas) por si hay variaciones en BD
        long activos = empleadoService.countByEstado("Activo") + empleadoService.countByEstado("ACTIVO");
        long inactivos = empleadoService.countByEstado("Inactivo") + empleadoService.countByEstado("INACTIVO");
        
        stats.put("activos", activos);
        stats.put("inactivos", inactivos);
        
        return ResponseEntity.ok(stats);
    }
}
