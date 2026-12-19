import { Component, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { SupabaseService } from '../../services/supabase.service';

// Ruta a la que se manda a quien no tiene acceso o cierra sesión
const RUTA_LOGIN = '/login';

// Días para considerar que una suscripción está "por vencer"
const DIAS_AVISO = 7;

type EstadoSuscripcion = 'al_dia' | 'por_vencer' | 'vencida' | 'sin_suscripcion' | 'suspendido';
type FiltroEstado = 'todos' | 'al_dia' | 'por_vencer' | 'impagos' | 'suspendido';

interface FilaLocal {
  id: number;
  nombre: string;
  slug: string;
  urlPublica: string;
  creado: string | null;
  vence: string | null;
  activo: boolean;
  precio: number | null;
  usuarios: number;
  reservasTotal: number;
  reservasMes: number;
  ultimoPagoFecha: string | null;
  ultimoPagoMonto: number | null;
  diasRestantes: number | null;
  porcentaje: number;
  estado: EstadoSuscripcion;
}

@Component({
  selector: 'app-super-admin',
  standalone: true,
  imports: [DatePipe, FormsModule],
  templateUrl: './super-admin.component.html',
  styleUrls: ['./super-admin.component.css']
})
export class SuperAdminComponent implements OnInit {

  private supabaseService = inject(SupabaseService);
  private router = inject(Router);
  private cdr = inject(ChangeDetectorRef);

  // Estado general
  cargando = true;
  actualizando = false;
  error = '';
  usuarioEmail = '';
  sinAcceso = false;
  mensajeAcceso = '';

  // Datos
  filas: FilaLocal[] = [];
  estadisticas = {
    totalLocales: 0,
    localesActivos: 0,
    totalUsuarios: 0,
    totalReservas: 0,
    reservasMes: 0,
    porVencer: 0,
    impagos: 0,
    ingresosMes: 0
  };

  // Filtros
  filtro: FiltroEstado = 'todos';
  busqueda = '';

  // Modal: registrar pago
  localPago: FilaLocal | null = null;
  formPago = { monto: 0, dias: 30, metodo: 'Transferencia', notas: '', guardarPlan: false };
  historialPagos: any[] = [];
  cargandoHistorial = false;
  guardando = false;
  errorPago = '';
  readonly metodosPago = ['Transferencia', 'Efectivo', 'Mercado Pago', 'Tarjeta', 'Cortesía', 'Otro'];

  // Modal: suspender / reactivar
  localEstado: FilaLocal | null = null;

  // Aviso flotante
  mensaje = '';
  mensajeEsError = false;
  private timerMensaje: any = null;

  // ==========================================
  // CICLO DE VIDA
  // ==========================================
  async ngOnInit() {
    const permitido = await this.verificarAcceso();

    if (!permitido) {
      this.cargando = false;
      this.cdr.detectChanges();
      return;
    }

    await this.cargarDatos();
    this.cargando = false;
    this.cdr.detectChanges();
  }

  private async verificarAcceso(): Promise<boolean> {
    try {
      const sesion = await this.supabaseService.obtenerSesion();
      if (!sesion) {
        this.router.navigate([RUTA_LOGIN]);
        return false;
      }

      this.usuarioEmail = sesion.user.email ?? '';

      // La base decide si sos superadmin (función es_superadmin del SQL)
      const { data, error } = await this.supabaseService.esSuperadmin();

      if (error) {
        console.error('Error al verificar superadmin:', error);
        this.sinAcceso = true;
        this.mensajeAcceso =
          'No se pudo verificar tu permiso. Revisá que hayas ejecutado el SQL (01-superadmin.sql). Detalle: ' +
          (error.message || 'sin detalle');
        return false;
      }

      if (data !== true) {
        this.sinAcceso = true;
        this.mensajeAcceso =
          'Tu usuario (' + this.usuarioEmail + ') no figura como superadmin en la tabla perfiles.';
        return false;
      }

      return true;

    } catch (err: any) {
      console.error('Error al verificar acceso de superadmin:', err);
      this.sinAcceso = true;
      this.mensajeAcceso = 'Ocurrió un error de conexión al verificar tu acceso.';
      return false;
    }
  }

  // ==========================================
  // CARGA DE DATOS
  // ==========================================
  async cargarDatos() {
    this.error = '';

    try {
      const inicioMes = this.inicioDeMes();

      const [resumen, pagosMes] = await Promise.all([
        this.supabaseService.superadminResumen(),
        this.supabaseService.superadminPagosDesde(inicioMes)
      ]);

      if (resumen.error) {
        console.error('Error en superadmin_resumen:', resumen.error);
        this.error = 'No se pudieron cargar los locales. Revisá que hayas ejecutado el SQL y que tu usuario tenga el rol de superadmin.';
        this.filas = [];
        this.calcularEstadisticas(0);
        return;
      }

      this.filas = ((resumen.data as any[]) ?? []).map(r => this.armarFila(r));

      const ingresosMes = ((pagosMes.data as any[]) ?? [])
        .reduce((acc, p) => acc + Number(p.monto || 0), 0);

      this.calcularEstadisticas(ingresosMes);

    } catch (err) {
      console.error('Error al cargar datos del superadmin:', err);
      this.error = 'Ocurrió un error de conexión al cargar los datos.';
    }
  }

  async actualizar() {
    this.actualizando = true;
    this.cdr.detectChanges();
    await this.cargarDatos();
    this.actualizando = false;
    this.cdr.detectChanges();
  }

  private armarFila(r: any): FilaLocal {
    const l = r.datos ?? {};
    const vence: string | null = l.suscripcion_vence ?? null;
    const activo = l.activo !== false;

    const diasRestantes = vence ? this.diasHasta(vence) : null;

    let estado: EstadoSuscripcion;
    if (!activo) {
      estado = 'suspendido';
    } else if (diasRestantes === null) {
      estado = 'sin_suscripcion';
    } else if (diasRestantes < 0) {
      estado = 'vencida';
    } else if (diasRestantes <= DIAS_AVISO) {
      estado = 'por_vencer';
    } else {
      estado = 'al_dia';
    }

    const porcentaje = diasRestantes === null || diasRestantes <= 0
      ? 0
      : Math.min(100, Math.round((diasRestantes / 30) * 100));

    // Enlace a la página pública: usa el slug si es válido; si no, el id (siempre funciona)
    const slugLimpio = String(l.slug ?? '').trim();
    const urlPublica = slugLimpio && /^[a-z0-9][a-z0-9_-]*$/i.test(slugLimpio)
      ? `/${slugLimpio}`
      : `/home/${Number(l.id)}`;

    return {
      id: Number(l.id),
      nombre: l.nombre ?? l.Nombre ?? 'Sin nombre',
      slug: slugLimpio,
      urlPublica,
      creado: l.created_at ?? null,
      vence,
      activo,
      precio: l.plan_precio !== null && l.plan_precio !== undefined ? Number(l.plan_precio) : null,
      usuarios: Number(r.usuarios ?? 0),
      reservasTotal: Number(r.reservas_total ?? 0),
      reservasMes: Number(r.reservas_mes ?? 0),
      ultimoPagoFecha: r.ultimo_pago_fecha ?? null,
      ultimoPagoMonto: r.ultimo_pago_monto !== null && r.ultimo_pago_monto !== undefined
        ? Number(r.ultimo_pago_monto)
        : null,
      diasRestantes,
      porcentaje,
      estado
    };
  }

  private calcularEstadisticas(ingresosMes: number) {
    const f = this.filas;
    this.estadisticas = {
      totalLocales: f.length,
      localesActivos: f.filter(x => x.activo).length,
      totalUsuarios: f.reduce((a, x) => a + x.usuarios, 0),
      totalReservas: f.reduce((a, x) => a + x.reservasTotal, 0),
      reservasMes: f.reduce((a, x) => a + x.reservasMes, 0),
      porVencer: f.filter(x => x.estado === 'por_vencer').length,
      impagos: f.filter(x => x.estado === 'vencida' || x.estado === 'sin_suscripcion').length,
      ingresosMes
    };
  }

  // ==========================================
  // LISTA FILTRADA
  // ==========================================
  get localesFiltrados(): FilaLocal[] {
    const texto = this.busqueda.trim().toLowerCase();

    const orden: Record<EstadoSuscripcion, number> = {
      vencida: 0,
      sin_suscripcion: 1,
      por_vencer: 2,
      al_dia: 3,
      suspendido: 4
    };

    return this.filas
      .filter(f => this.coincideFiltro(f))
      .filter(f => !texto || f.nombre.toLowerCase().includes(texto) || f.slug.toLowerCase().includes(texto))
      .sort((a, b) => {
        if (orden[a.estado] !== orden[b.estado]) return orden[a.estado] - orden[b.estado];
        return (a.diasRestantes ?? -9999) - (b.diasRestantes ?? -9999);
      });
  }

  private coincideFiltro(f: FilaLocal): boolean {
    switch (this.filtro) {
      case 'al_dia': return f.estado === 'al_dia';
      case 'por_vencer': return f.estado === 'por_vencer';
      case 'impagos': return f.estado === 'vencida' || f.estado === 'sin_suscripcion';
      case 'suspendido': return f.estado === 'suspendido';
      default: return true;
    }
  }

  contar(filtro: FiltroEstado): number {
    switch (filtro) {
      case 'al_dia': return this.filas.filter(f => f.estado === 'al_dia').length;
      case 'por_vencer': return this.filas.filter(f => f.estado === 'por_vencer').length;
      case 'impagos': return this.filas.filter(f => f.estado === 'vencida' || f.estado === 'sin_suscripcion').length;
      case 'suspendido': return this.filas.filter(f => f.estado === 'suspendido').length;
      default: return this.filas.length;
    }
  }

  setFiltro(f: FiltroEstado) {
    this.filtro = f;
  }

  // ==========================================
  // REGISTRAR PAGO
  // ==========================================
  async abrirPago(f: FilaLocal) {
    this.localPago = f;
    this.errorPago = '';
    this.formPago = {
      monto: f.precio ?? 0,
      dias: 30,
      metodo: 'Transferencia',
      notas: '',
      guardarPlan: false
    };

    this.historialPagos = [];
    this.cargandoHistorial = true;
    this.cdr.detectChanges();

    try {
      const { data } = await this.supabaseService.superadminPagosPorLocal(f.id);
      this.historialPagos = data ?? [];
    } catch (err) {
      console.error('Error al cargar historial de pagos:', err);
    } finally {
      this.cargandoHistorial = false;
      this.cdr.detectChanges();
    }
  }

  cerrarPago() {
    if (this.guardando) return;
    this.localPago = null;
  }

  // Vencimiento estimado que quedaría si se confirma el pago (vista previa)
  get nuevoVencimiento(): Date | null {
    if (!this.localPago) return null;
    const dias = Number(this.formPago.dias);
    if (!Number.isFinite(dias) || dias < 1) return null;

    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);

    let base = hoy;
    if (this.localPago.vence) {
      const [y, m, d] = this.localPago.vence.substring(0, 10).split('-').map(Number);
      const actual = new Date(y, m - 1, d);
      if (actual > hoy) base = actual;
    }

    const nuevo = new Date(base);
    nuevo.setDate(nuevo.getDate() + Math.floor(dias));
    return nuevo;
  }

  async confirmarPago() {
    if (!this.localPago || this.guardando) return;

    const monto = Number(this.formPago.monto);
    const dias = Math.floor(Number(this.formPago.dias));

    if (!Number.isFinite(monto) || monto < 0) {
      this.errorPago = 'Ingresá un monto válido (0 o más).';
      return;
    }
    if (!Number.isFinite(dias) || dias < 1) {
      this.errorPago = 'Los días tienen que ser al menos 1.';
      return;
    }

    this.errorPago = '';
    this.guardando = true;
    this.cdr.detectChanges();

    try {
      const { error } = await this.supabaseService.superadminRegistrarPago({
        localId: this.localPago.id,
        monto,
        dias,
        metodo: this.formPago.metodo || null,
        notas: this.formPago.notas.trim() || null,
        guardarPlan: this.formPago.guardarPlan
      });

      if (error) throw error;

      const nombre = this.localPago.nombre;
      this.localPago = null;
      this.mostrarMensaje(`Pago registrado: ${nombre} +${dias} días.`);
      await this.cargarDatos();

    } catch (err: any) {
      console.error('Error al registrar pago:', err);
      this.errorPago = err?.message || 'No se pudo registrar el pago.';
    } finally {
      this.guardando = false;
      this.cdr.detectChanges();
    }
  }

  // ==========================================
  // SUSPENDER / REACTIVAR
  // ==========================================
  pedirCambioActivo(f: FilaLocal) {
    this.localEstado = f;
  }

  cerrarCambioActivo() {
    if (this.guardando) return;
    this.localEstado = null;
  }

  async confirmarCambioActivo() {
    if (!this.localEstado || this.guardando) return;

    const f = this.localEstado;
    const nuevoActivo = !f.activo;

    this.guardando = true;
    this.cdr.detectChanges();

    try {
      const { error } = await this.supabaseService.superadminSetActivo(f.id, nuevoActivo);
      if (error) throw error;

      this.localEstado = null;
      this.mostrarMensaje(nuevoActivo ? `${f.nombre} reactivado.` : `${f.nombre} suspendido.`);
      await this.cargarDatos();

    } catch (err: any) {
      console.error('Error al cambiar estado del local:', err);
      this.localEstado = null;
      this.mostrarMensaje(err?.message || 'No se pudo cambiar el estado.', true);
    } finally {
      this.guardando = false;
      this.cdr.detectChanges();
    }
  }

  // ==========================================
  // SESIÓN
  // ==========================================
  async cerrarSesion() {
    try {
      await this.supabaseService.logout();
    } finally {
      this.router.navigate([RUTA_LOGIN]);
    }
  }

  // ==========================================
  // AYUDAS DE PRESENTACIÓN
  // ==========================================
  etiquetaEstado(e: EstadoSuscripcion): string {
    switch (e) {
      case 'al_dia': return 'Al día';
      case 'por_vencer': return 'Por vencer';
      case 'vencida': return 'Vencida';
      case 'sin_suscripcion': return 'Sin suscripción';
      case 'suspendido': return 'Suspendido';
    }
  }

  textoDias(f: FilaLocal): string {
    const d = f.diasRestantes;
    if (d === null) return 'Sin fecha de vencimiento';
    if (d < 0) return `Venció hace ${-d} ${-d === 1 ? 'día' : 'días'}`;
    if (d === 0) return 'Vence hoy';
    if (d === 1) return 'Queda 1 día';
    return `Quedan ${d} días`;
  }

  moneda(valor: number | null | undefined): string {
    return new Intl.NumberFormat('es-AR', {
      style: 'currency',
      currency: 'ARS',
      maximumFractionDigits: 0
    }).format(valor ?? 0);
  }

  inicial(nombre: string): string {
    return (nombre || '?').trim().charAt(0).toUpperCase();
  }

  private mostrarMensaje(texto: string, esError = false) {
    this.mensaje = texto;
    this.mensajeEsError = esError;
    if (this.timerMensaje) clearTimeout(this.timerMensaje);
    this.timerMensaje = setTimeout(() => {
      this.mensaje = '';
      this.cdr.detectChanges();
    }, 3800);
    this.cdr.detectChanges();
  }

  private diasHasta(fecha: string): number {
    const [y, m, d] = fecha.substring(0, 10).split('-').map(Number);
    const vence = new Date(y, m - 1, d);
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    return Math.round((vence.getTime() - hoy.getTime()) / 86400000);
  }

  private inicioDeMes(): string {
    const hoy = new Date();
    const mm = String(hoy.getMonth() + 1).padStart(2, '0');
    return `${hoy.getFullYear()}-${mm}-01`;
  }
}