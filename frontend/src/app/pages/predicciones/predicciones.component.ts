import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { HttpClientModule, HttpClient, HttpHeaders } from '@angular/common/http';
import { forkJoin } from 'rxjs';
import { SidebarComponent } from '../../guards/components/sidebar/sidebar.component';
import { AuthService } from '../../services/auth.service';
import { EmpleadosService } from '../../services/empleados.service';
import { jsPDF } from 'jspdf';

interface cargoGrowth {
  cargo: string;
  share: number;
  growth: number;
  employeesCount: number;
  avgSalary: number;
}

interface SemestreData {
  label: string;
  año: number;
  semestre: 1 | 2;
  costoMillones: number;
}

interface PrediccionHistorial {
  fecha: string;
  parametros: string;
  resultado: string;
}

interface Consejo {
  tipo: 'info' | 'warning' | 'success' | 'danger';
  titulo: string;
  mensaje: string;
  cargo?: string;
}

// Semestre seleccionado para comparar en la gráfica
interface SemestreComparado {
  año: number;
  semestre: 1 | 2;
  label: string;
  costoMillones: number;
  esProyeccion: boolean;
  color: string;
}

@Component({
  selector: 'app-predicciones',
  standalone: true,
  imports: [CommonModule, RouterModule, SidebarComponent, HttpClientModule, FormsModule],
  templateUrl: './predicciones.component.html',
  styleUrls: ['./predicciones.component.scss']
})
export class PrediccionesComponent implements OnInit {
  years = [2024, 2025, 2026, 2027, 2028];
  selectedYear = 2027;
  selectedSemester: 1 | 2 = 1;

  // ── FIX: ultimoSemestreReal se asigna SOLO cuando el backend responde correctamente
  ultimoSemestreReal = '2S2026';
  costoBaseSemestre = 18250;
  empleadosBase = 420;

  cargosCrecimiento: cargoGrowth[] = [];

  historicoSemestral: SemestreData[] = [
    { label: '1S2024', año: 2024, semestre: 1, costoMillones: 13500 },
    { label: '2S2024', año: 2024, semestre: 2, costoMillones: 14600 },
    { label: '1S2025', año: 2025, semestre: 1, costoMillones: 15050 },
    { label: '2S2025', año: 2025, semestre: 2, costoMillones: 16200 },
    { label: '1S2026', año: 2026, semestre: 1, costoMillones: 16800 },
    { label: '2S2026', año: 2026, semestre: 2, costoMillones: 18250 }
  ];

  prediccionActual: { label: string; costoMillones: number; crecimiento: number } | null = null;
  prediccionesAnuales: Array<{ mes: string; semestre: string; costoMillones: number }> = [];
  historial: PrediccionHistorial[] = [];

  loading = false;
  error: string | null = null;

  // ── Gráfica de línea (histórico + proyección seleccionada) ──
  linePathReal = '';
  linePathProjected = '';
  lineChartLabels: string[] = [];
  chartPointsReal: Array<{ x: number; y: number; label: string; value: number }> = [];
  chartPointsProjected: Array<{ x: number; y: number; label: string; value: number }> = [];

  // ── Comparador multi-semestre ──
  semestresComparados: SemestreComparado[] = [];
  comparadorAnio = 2026;
  comparadorSemestre: 1 | 2 = 1;
  coloresComparador = ['#e74c3c', '#27ae60', '#2980b9', '#f39c12', '#8e44ad', '#16a085'];

  // ── Gráfica de barras por año ──
  yearGroups: Array<{
    year: number;
    sem1: number;
    sem2: number;
    sem1Height: number;
    sem2Height: number;
    sem1Label: string;
    sem2Label: string;
  }> = [];

  backendPrediccionMetodo: string | null = null;
  consejos: Consejo[] = [];

  private apiUrl = 'http://localhost:8080/api';

  constructor(
    private authService: AuthService,
    private empleadosService: EmpleadosService,
    private http: HttpClient
  ) { }

  ngOnInit(): void {
    if (!this.authService.isLoggedIn()) {
      this.authService.logout();
      return;
    }
    this.cargarCargosYEmpleados();
    this.cargarCostoBase();
    this.cargarHistorial();
    this.actualizarGraficas();
    this.generarConsejos();
  }

  // ── Al cambiar año o semestre desde el template, llamar esto ──
  onSelectorChange(): void {
    this.actualizarGraficas();
  }

  // ────────────────────────────────────────────────────────────
  // COMPARADOR
  // ────────────────────────────────────────────────────────────

  agregarSemestreComparado(): void {
    const label = this.getSemestreLabel(this.comparadorAnio, this.comparadorSemestre);
    // Evitar duplicados
    if (this.semestresComparados.find(s => s.label === label)) return;
    // Máximo 6
    if (this.semestresComparados.length >= 6) {
      this.semestresComparados.shift();
    }
    const idx = this.getIndexFromYearSemester(this.comparadorAnio, this.comparadorSemestre);
    const esHistorico = idx <= this.getBaseIndex();
    const costo = esHistorico
      ? (this.historicoSemestral[idx]?.costoMillones ?? this.calcularCostoPorSemestre(this.comparadorAnio, this.comparadorSemestre))
      : this.calcularCostoPorSemestre(this.comparadorAnio, this.comparadorSemestre);

    const color = this.coloresComparador[this.semestresComparados.length % this.coloresComparador.length];
    this.semestresComparados.push({
      año: this.comparadorAnio,
      semestre: this.comparadorSemestre,
      label,
      costoMillones: Math.round(costo * 100) / 100,
      esProyeccion: !esHistorico,
      color
    });
    this.actualizarGraficas();
  }

  eliminarSemestreComparado(label: string): void {
    this.semestresComparados = this.semestresComparados.filter(s => s.label !== label);
    this.actualizarGraficas();
  }

  limpiarComparador(): void {
    this.semestresComparados = [];
    this.actualizarGraficas();
  }

  // Reemplaza el pipe maxCosto en el template (evita errores con caracteres especiales)
  getComparadorBarHeight(costo: number): number {
    const max = Math.max(...this.semestresComparados.map(s => s.costoMillones), 1);
    return (costo / max) * 100;
  }

  // ────────────────────────────────────────────────────────────
  // IA CONSEJOS
  // ────────────────────────────────────────────────────────────

  async generarConsejos(): Promise<void> {
    this.consejos = [];

    const contexto = {
      crecimientoPonderado: this.crecimientoPonderado,
      diferenciaSemestral: this.diferenciaSemestral,
      empleadosEstimados: this.empleadosEstimados,
      empleadosBase: this.empleadosBase,
      costoBaseSemestre: this.costoBaseSemestre,
      proyeccionSemestral: this.proyeccionSemestralActual,
      semestreSeleccionado: this.getSemestreLabel(this.selectedYear, this.selectedSemester),
      cargosCrecimiento: this.cargosCrecimiento.map(c => ({
        cargo: c.cargo,
        crecimiento: c.growth,
        empleados: c.employeesCount,
        salarioPromedio: c.avgSalary
      })),
      historicoSemestral: this.historicoSemestral.map(h => ({
        label: h.label,
        costoMillones: h.costoMillones
      }))
    };

    try {
      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'claude-sonnet-4-20250514',
          max_tokens: 1000,
          messages: [{
            role: 'user',
            content: `Eres un experto en gestión de nómina y finanzas empresariales colombianas.
Analiza estos datos de predicción de nómina y genera entre 3 y 5 consejos accionables y específicos.

Datos:
${JSON.stringify(contexto, null, 2)}

Responde SOLO con un JSON array con este formato exacto, sin texto adicional ni backticks:
[
  {
    "tipo": "warning|success|info|danger",
    "titulo": "título corto del consejo",
    "mensaje": "explicación detallada y accionable basada en los datos reales"
  }
]

Reglas para el tipo:
- "danger": problema crítico (crecimiento >10%, costos desbocados, riesgo presupuestal alto)
- "warning": algo a vigilar de cerca
- "success": algo que va bien y debe mantenerse
- "info": recomendación estratégica general

Reglas para el contenido:
- Usa los números exactos del contexto (cargos, porcentajes, costos)
- Cada consejo debe decir QUÉ hacer exactamente, no solo describir el problema
- Menciona cargos específicos cuando sea relevante
- Compara con el histórico semestral cuando aporte valor`
          }]
        })
      });

      const data = await response.json();
      const text = data.content?.map((i: any) => i.text || '').join('') || '';
      const clean = text.replace(/```json|```/g, '').trim();
      this.consejos = JSON.parse(clean);

    } catch (error) {
      console.error('Error generando consejos con IA:', error);
      this.consejos = [{
        tipo: 'info',
        titulo: 'Resumen de predicción',
        mensaje: `Crecimiento ponderado del ${this.crecimientoPonderado.toFixed(1)}% con ${this.empleadosEstimados} empleados estimados para ${this.getSemestreLabel(this.selectedYear, this.selectedSemester)}.`
      }];
    }
  }

  // ────────────────────────────────────────────────────────────
  // GETTERS
  // ────────────────────────────────────────────────────────────

  get crecimientoPonderado(): number {
    const totalShare = this.cargosCrecimiento.reduce((acc, cargo) => acc + cargo.share, 0) || 100;
    return this.cargosCrecimiento.reduce((acc, cargo) => acc + cargo.share * cargo.growth, 0) / totalShare;
  }

  get empleadosEstimados(): number {
    return Math.round(this.empleadosBase * (1 + this.crecimientoPonderado / 100));
  }

  get proyeccionSemestralActual(): number {
    return this.calcularCostoPorSemestre(this.selectedYear, this.selectedSemester);
  }

  get proyeccionAnualTotal(): number {
    return this.prediccionesAnuales.reduce((acc, item) => acc + item.costoMillones, 0);
  }

  // ── FIX: Diferencia vs semestre anterior ──
  get diferenciaSemestral(): { valor: number; porcentaje: number } {
    const actual = this.proyeccionSemestralActual;

    // Semestre anterior: si es 1S → el 2S del año anterior; si es 2S → el 1S del mismo año
    let añoAnterior = this.selectedYear;
    let semestreAnterior: 1 | 2;

    if (this.selectedSemester === 1) {
      añoAnterior = this.selectedYear - 1;
      semestreAnterior = 2;
    } else {
      semestreAnterior = 1;
    }

    const idxAnterior = this.getIndexFromYearSemester(añoAnterior, semestreAnterior);
    const prev = this.obtenerCostoSemestrePorIndice(idxAnterior);

    const diferencia = actual - prev;
    const porcentaje = prev ? (diferencia / prev) * 100 : 0;
    return { valor: diferencia, porcentaje };
  }

  // ────────────────────────────────────────────────────────────
  // HELPERS DE ÍNDICE Y COSTO
  // ────────────────────────────────────────────────────────────

  private getBaseIndex(): number {
    return this.historicoSemestral.length - 1;
  }

  private getIndexFromYearSemester(year: number, sem: number): number {
    const baseYear = this.historicoSemestral[0].año;
    return (year - baseYear) * 2 + (sem - 1);
  }

  private obtenerCostoSemestrePorIndice(index: number): number {
    if (index < 0) {
      return this.costoBaseSemestre;
    }
    if (index <= this.getBaseIndex()) {
      return this.historicoSemestral[index].costoMillones;
    }
    const distanceFromBase = index - this.getBaseIndex();
    return this.costoBaseSemestre * Math.pow(1 + this.crecimientoPonderado / 100, distanceFromBase);
  }

  private calcularCostoPorSemestre(year: number, semestre: number): number {
    const targetIndex = this.getIndexFromYearSemester(year, semestre);
    const distance = Math.max(targetIndex - this.getBaseIndex(), 0);
    return this.costoBaseSemestre * Math.pow(1 + this.crecimientoPonderado / 100, distance);
  }

  // ────────────────────────────────────────────────────────────
  // CARGA DE DATOS
  // ────────────────────────────────────────────────────────────

  cargarCargosYEmpleados() {
    forkJoin({
      empleados: this.empleadosService.getEmpleados(),
      cargos: this.empleadosService.getCargos()
    }).subscribe({
      next: ({ empleados, cargos }) => {
        this.cargosCrecimiento = this.construirCrecimientoPorCargo(empleados, cargos);
        this.actualizarGraficas();
      },
      error: () => {
        this.error = 'No se pudieron cargar los datos de cargos y empleados. Se usarán valores de ejemplo.';
        this.cargosCrecimiento = [
          { cargo: 'Ventas', share: 35, growth: 2.5, employeesCount: 120, avgSalary: 3200000 },
          { cargo: 'Cajeros', share: 25, growth: 1.8, employeesCount: 85, avgSalary: 2800000 },
          { cargo: 'Supervisores', share: 20, growth: 2.2, employeesCount: 55, avgSalary: 3500000 },
          { cargo: 'Administrativo', share: 20, growth: 1.5, employeesCount: 60, avgSalary: 3000000 }
        ];
        setTimeout(() => this.error = null, 3000);
      }
    });
  }

  private construirCrecimientoPorCargo(empleados: any[], cargos: any[]): cargoGrowth[] {
    const activos = empleados.filter(emp => emp.estado?.toUpperCase() === 'ACTIVO');
    const totalEmpleados = activos.length || empleados.length || 1;

    const conteoPorCargo = new Map<string, { count: number; salaries: number[] }>();

    cargos.forEach((cargo: any) => {
      if (cargo?.cargo) {
        conteoPorCargo.set(cargo.cargo, { count: 0, salaries: [] });
      }
    });

    activos.forEach(empleado => {
      const nombreCargo = empleado.cargo || 'Sin cargo';
      const estadoCargo = conteoPorCargo.get(nombreCargo) || { count: 0, salaries: [] };
      estadoCargo.count += 1;
      if (empleado.salarioBase) {
        estadoCargo.salaries.push(empleado.salarioBase);
      }
      conteoPorCargo.set(nombreCargo, estadoCargo);
    });

    const salarioPromedioGeneral = cargos.reduce((sum, cargo) => sum + (cargo.salario || 0), 0) / Math.max(cargos.length, 1);

    return Array.from(conteoPorCargo.entries()).map(([cargoNombre, data]) => {
      const cargoInfo = cargos.find((cargo: any) => cargo.cargo === cargoNombre);
      const salarioCargo = cargoInfo?.salario ?? (data.salaries.length ? data.salaries.reduce((sum, s) => sum + s, 0) / data.salaries.length : salarioPromedioGeneral);
      const growth = Math.min(8, Math.max(1.2, 2 + ((salarioCargo - salarioPromedioGeneral) / salarioPromedioGeneral) * 1.5));
      return {
        cargo: cargoNombre,
        employeesCount: data.count,
        share: Math.round((data.count / totalEmpleados) * 100),
        avgSalary: Math.round(salarioCargo),
        growth: Number(growth.toFixed(1))
      };
    }).sort((a, b) => b.share - a.share);
  }

  cargarCostoBase() {
    const token = localStorage.getItem('token');
    const headers = new HttpHeaders({
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json'
    });

    this.http.get<any>(`${this.apiUrl}/periodo-nomina/actual-con-costo`, { headers })
      .subscribe({
        next: (response) => {
          if (response && response.costoMillones) {
            this.costoBaseSemestre = response.costoMillones;
            // ── FIX: construir el label solo si año está definido ──
            if (response.año) {
              const sem: 1 | 2 = response.quincena?.toString().toLowerCase().includes('1') ? 1 : 2;
              this.ultimoSemestreReal = `${sem}S${response.año}`;
            }
            this.actualizarGraficas();
          } else {
            this.usarValorDefecto();
          }
        },
        error: () => {
          this.error = 'No se pudo cargar el costo base. Se usarán valores de ejemplo.';
          this.usarValorDefecto();
        }
      });
  }

  usarValorDefecto() {
    this.costoBaseSemestre = 18250;
    this.ultimoSemestreReal = '2S2026';
    setTimeout(() => { this.error = null; }, 3000);
  }

  // ────────────────────────────────────────────────────────────
  // PREDICCIÓN
  // ────────────────────────────────────────────────────────────

  predecir() {
    this.loading = true;
    this.error = null;
    this.backendPrediccionMetodo = null;

    if (this.selectedYear === 2026 && this.selectedSemester === 2) {
      this.http.get<any>(`${this.apiUrl}/prediccion/weka-prediccion`).subscribe({
        next: (response) => {
          if (response?.quincenas?.length) {
            this.mapearPrediccionBackend(response);
          } else {
            this.calcularPrediccionLocal();
          }
          this.generarConsejos();
          this.loading = false;
        },
        error: () => {
          this.error = 'No se pudo cargar la predicción del backend. Usando estimación local.';
          this.calcularPrediccionLocal();
          this.generarConsejos();
          this.loading = false;
        }
      });
    } else {
      this.calcularPrediccionLocal();
      this.generarConsejos();
      this.loading = false;
    }
  }

  private calcularPrediccionLocal() {
    const costo = this.proyeccionSemestralActual;
    const dif = this.diferenciaSemestral;

    this.prediccionActual = {
      label: this.getSemestreLabel(this.selectedYear, this.selectedSemester),
      costoMillones: Math.round(costo * 100) / 100,
      crecimiento: Math.round(dif.porcentaje * 100) / 100
    };

    this.guardarHistorial(
      `Semestre ${this.selectedSemester}S${this.selectedYear}`,
      `Costo ${this.formatearMillones(this.prediccionActual.costoMillones)} · Crecimiento ${this.prediccionActual.crecimiento.toFixed(1)}%`
    );

    this.actualizarGraficas();
  }

  private mapearPrediccionBackend(response: any) {
    const quincenas = Array.isArray(response.quincenas) ? response.quincenas : [];
    const mensual = new Map<string, number>();

    quincenas.forEach((item: any) => {
      const mes = item.mes || 'Mes';
      const valor = item.costoMillonesWeka ?? item.costoMillones ?? 0;
      mensual.set(mes, (mensual.get(mes) || 0) + valor);
    });

    this.prediccionesAnuales = Array.from(mensual.entries()).map(([mes, costo]) => ({
      mes,
      semestre: '2S',
      costoMillones: Math.round(costo * 100) / 100
    }));

    const totalSemestre = this.prediccionesAnuales.reduce((acc, item) => acc + item.costoMillones, 0);
    const dif = this.diferenciaSemestral;

    this.prediccionActual = {
      label: this.getSemestreLabel(this.selectedYear, this.selectedSemester),
      costoMillones: Math.round(totalSemestre * 100) / 100,
      crecimiento: Math.round(dif.porcentaje * 100) / 100
    };

    this.backendPrediccionMetodo = response.metodo || 'Predicción Weka';
    this.guardarHistorial(
      `Semestre ${this.selectedSemester}S${this.selectedYear}`,
      `Backend ${this.backendPrediccionMetodo} · ${this.formatearMillones(this.prediccionActual.costoMillones)}`
    );
    this.actualizarGraficas();
  }

  predecirTodo() {
    this.loading = true;
    this.error = null;
    this.prediccionesAnuales = [];

    const meses = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

    const sem1Index = this.getIndexFromYearSemester(this.selectedYear, 1);
    const sem2Index = this.getIndexFromYearSemester(this.selectedYear, 2);

    const sem1Cost = this.obtenerCostoSemestrePorIndice(sem1Index);
    const sem2Cost = this.obtenerCostoSemestrePorIndice(sem2Index);
    const mensual1 = sem1Cost / 6;
    const mensual2 = sem2Cost / 6;

    meses.forEach((mes, index) => {
      const semestre = index < 6 ? '1S' : '2S';
      const costo = index < 6 ? mensual1 : mensual2;
      this.prediccionesAnuales.push({
        mes,
        semestre,
        costoMillones: Math.round(costo * 100) / 100
      });
    });

    this.guardarHistorial(
      `Año ${this.selectedYear}`,
      `Anual ${this.formatearMillones(this.proyeccionAnualTotal)} · ${this.cargosCrecimiento.map(a => `${a.cargo} ${a.growth.toFixed(1)}%`).join(', ')}`
    );

    this.actualizarGraficas();
    this.generarConsejos();
    this.loading = false;
  }

  // ────────────────────────────────────────────────────────────
  // EXPORTAR
  // ────────────────────────────────────────────────────────────

  descargarExcel() {
    const headers = ['Mes', 'Semestre', 'Costo estimado (millones)'];
    const rows = this.prediccionesAnuales.map(row => [row.mes, row.semestre, row.costoMillones.toFixed(2)]);
    const csv = [headers, ...rows].map(r => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `prediccion_${this.selectedYear}.csv`);
    link.click();
    URL.revokeObjectURL(url);
  }

  descargarPDF() {
    const doc = new jsPDF('p', 'mm', 'a4');
    doc.setFontSize(16);
    doc.text(`Proyección anual ${this.selectedYear}`, 14, 20);
    doc.setFontSize(11);
    doc.text(`Semestre seleccionado: ${this.getSemestreLabel(this.selectedYear, this.selectedSemester)}`, 14, 28);
    doc.text(`Crecimiento ponderado: ${this.crecimientoPonderado.toFixed(1)}%`, 14, 34);

    let y = 44;
    doc.setFontSize(10);
    doc.text('Mes', 14, y);
    doc.text('Semestre', 80, y);
    doc.text('Costo estimado', 140, y);
    y += 6;

    this.prediccionesAnuales.forEach(row => {
      doc.text(row.mes, 14, y);
      doc.text(row.semestre, 80, y);
      doc.text(this.formatearMillones(row.costoMillones), 140, y);
      y += 6;
      if (y > 270) { doc.addPage(); y = 20; }
    });

    doc.save(`prediccion_${this.selectedYear}.pdf`);
  }

  // ────────────────────────────────────────────────────────────
  // HISTORIAL
  // ────────────────────────────────────────────────────────────

  cargarHistorial() {
    const raw = localStorage.getItem('prediccionesHistorial');
    if (!raw) { this.historial = []; return; }
    try { this.historial = JSON.parse(raw) as PrediccionHistorial[]; }
    catch { this.historial = []; }
  }

  guardarHistorial(parametros: string, resultado: string) {
    const item: PrediccionHistorial = {
      fecha: new Date().toLocaleString('es-CO', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }),
      parametros,
      resultado
    };
    this.historial.unshift(item);
    this.historial = this.historial.slice(0, 5);
    localStorage.setItem('prediccionesHistorial', JSON.stringify(this.historial));
  }

  // ────────────────────────────────────────────────────────────
  // GRÁFICAS — se recalculan SIEMPRE al cambiar año/semestre
  // ────────────────────────────────────────────────────────────

  actualizarGraficas() {
    // ── Labels del histórico ──
    this.lineChartLabels = this.historicoSemestral.map(r => r.label);

    // ── Punto proyectado según selectedYear/selectedSemester ──
    const proyeccionValor = this.proyeccionSemestralActual;
    const proyeccionLabel = this.getSemestreLabel(this.selectedYear, this.selectedSemester);

    // Si el semestre seleccionado ya está en el histórico, no duplicar
    const yaEnHistorico = this.historicoSemestral.some(h => h.label === proyeccionLabel);

    const allValues = [
      ...this.historicoSemestral.map(r => r.costoMillones),
      ...(yaEnHistorico ? [] : [proyeccionValor]),
      ...this.semestresComparados.map(s => s.costoMillones)
    ];

    const maxValue = Math.max(...allValues, 1);
    const canvasHeight = 280;
    const canvasWidth = 700;

    // Total de puntos en eje X = histórico + (proyección si no está en histórico)
    const totalLabels = yaEnHistorico ? this.historicoSemestral.length : this.historicoSemestral.length + 1;
    const pointGap = canvasWidth / Math.max(totalLabels - 1, 1);

    const scale = (value: number) => canvasHeight - (value / maxValue) * (canvasHeight - 40);

    // Puntos reales
    this.chartPointsReal = this.historicoSemestral.map((record, index) => ({
      x: index * pointGap,
      y: scale(record.costoMillones),
      label: record.label,
      value: record.costoMillones
    }));
    this.linePathReal = this.chartPointsReal.map(p => `${p.x},${p.y}`).join(' ');

    // Punto proyectado (reactivo al selector)
    if (!yaEnHistorico) {
      const projX = (this.historicoSemestral.length) * pointGap;
      const projY = scale(proyeccionValor);
      const lastReal = this.chartPointsReal[this.chartPointsReal.length - 1];
      this.chartPointsProjected = [
        { x: lastReal.x, y: lastReal.y, label: lastReal.label, value: lastReal.value },
        { x: projX, y: projY, label: proyeccionLabel, value: proyeccionValor }
      ];
      this.linePathProjected = this.chartPointsProjected.map(p => `${p.x},${p.y}`).join(' ');
    } else {
      this.chartPointsProjected = [];
      this.linePathProjected = '';
    }

    // Barras por año
    const maxYearValue = Math.max(...this.historicoSemestral.map(item => item.costoMillones), proyeccionValor, 1);
    this.yearGroups = this.years.map(year => {
      const sem1 = this.historicoSemestral.find(item => item.año === year && item.semestre === 1)?.costoMillones || 0;
      const sem2 = this.historicoSemestral.find(item => item.año === year && item.semestre === 2)?.costoMillones || 0;
      return {
        year,
        sem1,
        sem2,
        sem1Height: maxYearValue ? Math.round((sem1 / maxYearValue) * 100) : 0,
        sem2Height: maxYearValue ? Math.round((sem2 / maxYearValue) * 100) : 0,
        sem1Label: `${sem1.toFixed(0)} M`,
        sem2Label: `${sem2.toFixed(0)} M`
      };
    });
  }

  // ────────────────────────────────────────────────────────────
  // UTILIDADES
  // ────────────────────────────────────────────────────────────

  getSemestreLabel(year: number, semestre: number): string {
    return `${semestre}S${year}`;
  }

  formatearCOP(valor: number): string {
    return new Intl.NumberFormat('es-CO', {
      style: 'currency',
      currency: 'COP',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0
    }).format(valor * 1_000_000);
  }

  formatearMillones(valor: number): string {
    return `${valor.toFixed(2)} M`;
  }

  cerrarSesion() {
    this.authService.logout();
  }
}