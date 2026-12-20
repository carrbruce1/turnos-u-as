import { Injectable } from '@angular/core';
import { createClient, SupabaseClient, RealtimeChannel } from '@supabase/supabase-js';
import { environment } from '../../environments/environment';

@Injectable({
  providedIn: 'root'
})
export class SupabaseService {
  public supabase: SupabaseClient;

  constructor() {
    this.supabase = createClient(
      environment.supabaseUrl,
      environment.supabaseKey
    );
  }

  escucharCambiosReservas(callback: () => void): RealtimeChannel {
    return this.supabase
      .channel('public:reservas')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'reservas' },
        () => {
          callback();
        }
      )
      .subscribe();
  }

  escucharCambiosLocal(localId: number | string, callback: () => void): RealtimeChannel {
    return this.supabase
      .channel(`public:locales:id=eq.${localId}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'locales', filter: `id=eq.${localId}` },
        () => {
          callback();
        }
      )
      .subscribe();
  }

  async removerCanal(channel: RealtimeChannel) {
    if (channel) {
      try {
        await this.supabase.removeChannel(channel);
      } catch (err) {
        console.warn('Error al remover el canal Realtime:', err);
      }
    }
  }

  async removerTodosLosCanales() {
    try {
      await this.supabase.removeAllChannels();
    } catch (err) {
      console.warn('Error al remover todos los canales:', err);
    }
  }

  // --- GESTIÓN DE LOCALES ---

  async obtenerLocales() {
    return await this.supabase
      .from('locales')
      .select('*');
  }

  async obtenerLocalPorSlug(identifier: string | number) {
    // Solo se considera ID si es un número entero puro; cualquier otra cosa es un slug
    const esNumero = /^\d+$/.test(String(identifier).trim());
    const columna = esNumero ? 'id' : 'slug';

    const { data, error } = await this.supabase
      .from('locales')
      .select('*')
      .eq(columna, identifier)
      .maybeSingle();

    if (error) {
      console.error('Error al obtener el local por slug/id:', error);
      return null;
    }

    return data;
  }

  async obtenerLocalPorId(localId: string | number) {
    const { data, error } = await this.supabase
      .from('locales')
      .select('*')
      .eq('id', localId)
      .maybeSingle();

    if (error) {
      console.error('Error al obtener el local:', error);
      return null;
    }

    return data;
  }

  /**
   * ¿El local puede recibir reservas? (activo y con la suscripción al día).
   * Si la consulta falla se devuelve true: de todos modos la base rechaza la reserva
   * si el local no está habilitado, así que nunca queda "colado".
   */
  async localHabilitado(localId: number | string): Promise<boolean> {
    const { data, error } = await this.supabase.rpc('local_habilitado', {
      p_local_id: Number(localId)
    });

    if (error) {
      console.error('Error al verificar si el local está habilitado:', error);
      return true;
    }

    return data === true;
  }

  async actualizarLocal(localId: string | number, datos: Partial<{
    banner_url: string;
    logo_url: string;
    hora_apertura: string;
    hora_cierre: string;
    descanso_inicio: string | null;
    descanso_fin: string | null;
    es_cerrado: number[];
    excepciones_horario: string;
    [key: string]: any;
  }>) {
    return await this.supabase
      .from('locales')
      .update(datos)
      .eq('id', localId)
      .select();
  }

  // --- GESTIÓN DE SERVICIOS ---

  async obtenerServiciosPorLocal(localId: number) {
    return await this.supabase
      .from('servicios')
      .select('*')
      .eq('local_id', localId)
      .order('nombre', { ascending: true });
  }

  async guardarServicio(servicioData: { 
    local_id: number; 
    nombre: string; 
    descripcion?: string; 
    precio: number | null; 
    duracion: number;
    foto_url?: string;
  }) {
    return await this.supabase
      .from('servicios')
      .insert([servicioData])
      .select();
  }

  async actualizarServicio(id: number, datos: { 
    nombre?: string; 
    descripcion?: string; 
    precio?: number | null; 
    duracion?: number;
    foto_url?: string;
  }) {
    return await this.supabase
      .from('servicios')
      .update(datos)
      .eq('id', id)
      .select();
  }

  async eliminarServicio(id: number) {
    return await this.supabase
      .from('servicios')
      .delete()
      .eq('id', id);
  }

  // --- RESERVAS ---

  /**
   * Inserta una reserva directamente en la tabla.
   * La página pública ya NO la usa (usa crearReservaPublica). Queda para uso del
   * personal logueado; cuando se cierre el acceso público a "reservas" dejará de
   * funcionar para clientes sin sesión.
   */
  async crearReserva(reservaData: any) {
    return await this.supabase
      .from('reservas')
      .insert([reservaData]);
  }

  async obtenerReservas() {
    return await this.supabase
      .from('reservas')
      .select('*')
      .order('fecha', { ascending: true });
  }

  async obtenerReservasPorLocal(localId: string | number) {
    return await this.supabase
      .from('reservas')
      .select('*')
      .eq('local_id', localId)
      .order('fecha', { ascending: true });
  }

  async obtenerReservaPorId(id: string | number) {
    return await this.supabase
      .from('reservas')
      .select('*')
      .eq('id', id)
      .maybeSingle();
  }

  async actualizarEstadoReserva(id: string | number, nuevoEstado: string) {
    return await this.supabase
      .from('reservas')
      .update({ estado: nuevoEstado })
      .eq('id', id)
      .select();
  }

  async asignarEmpleadoATurno(idTurno: string | number, idEmpleado: string, nuevoEstado: string) {
    return await this.supabase
      .from('reservas')
      .update({ 
        empleados_id: String(idEmpleado), 
        estado: nuevoEstado 
      })
      .eq('id', idTurno)
      .select();
  }

  async cancelarReserva(id: string | number) {
    return await this.supabase
      .from('reservas')
      .update({ estado: 'cancelado' })
      .eq('id', id);
  }

  // --- PÁGINA PÚBLICA DE RESERVAS ---

  /**
   * Horarios ocupados de un local: devuelve solo { fecha, hora }.
   * No incluye nombres ni teléfonos de clientes.
   */
  async obtenerHorariosOcupados(localId: number) {
    return await this.supabase.rpc('horarios_ocupados', {
      p_local_id: localId
    });
  }

  /**
   * Crea una reserva desde la página pública. La base valida: servicio real del local,
   * fecha futura, local activo y que el horario no esté ocupado (error "HORARIO_OCUPADO").
   * Devuelve el id de la reserva creada.
   */
  async crearReservaPublica(datos: {
    localId: number;
    nombre: string;
    telefono: string;
    servicio: string;
    fecha: string;   // YYYY-MM-DD
    hora: string;    // HH:MM
    notas?: string | null;
  }) {
    return await this.supabase.rpc('crear_reserva_publica', {
      p_local_id: datos.localId,
      p_nombre: datos.nombre,
      p_telefono: datos.telefono,
      p_servicio: datos.servicio,
      p_fecha: datos.fecha,
      p_hora: datos.hora,
      p_notas: datos.notas ?? null
    });
  }

  // --- SESIÓN Y PERFIL ---

  async login(email: string, password: string) {
    return await this.supabase.auth.signInWithPassword({
      email,
      password
    });
  }

  async obtenerSesion() {
    const { data } = await this.supabase.auth.getSession();
    return data.session;
  }

  async obtenerPerfilUsuario() {
    const { data: { user } } = await this.supabase.auth.getUser();
    
    if (!user) return null;

    const { data, error } = await this.supabase
      .from('perfiles')
      .select('*')
      .eq('id', user.id)
      .single();

    if (error) {
      console.error('Error al obtener perfil:', error);
      return null;
    }

    return data; 
  }

  async logout() {
    return await this.supabase.auth.signOut();
  }

  // --- EMPLEADOS ---

  /**
   * Lista empleados. Si pasás localId, trae solo los de ese local
   * (sin el parámetro funciona igual que antes).
   */
  async obtenerEmpleados(localId?: number | string) {
    let consulta = this.supabase
      .from('perfiles')
      .select('id, nombre, rol, local_id')
      .eq('rol', 'empleado');

    if (localId !== undefined && localId !== null) {
      consulta = consulta.eq('local_id', localId);
    }

    return await consulta;
  }

  /**
   * Crea la cuenta de un empleado en el local de quien la pide.
   * Lo hace una función del servidor ("crear-empleado") porque crear usuarios requiere
   * permisos de administración que el navegador no debe tener. El servidor verifica que
   * quien llama sea dueño del local, y el empleado siempre queda con rol "empleado".
   *
   * - password: si no la pasás, el servidor genera una temporal aleatoria y la devuelve
   *   en `passwordTemporal` para que se la muestres al dueño (ya no existe el "123456").
   * - rol: se ignora (se mantiene en la firma para no romper llamadas existentes).
   * - local_id: solo lo respeta el servidor si quien llama es superadmin.
   */
  async crearNuevoEmpleado(datos: {
    nombre: string;
    email: string;
    password?: string;
    rol?: string;
    local_id?: number;
  }): Promise<{ error: any; passwordTemporal?: string; id?: string }> {
    const { data, error } = await this.supabase.functions.invoke('crear-empleado', {
      body: {
        nombre: datos.nombre,
        email: datos.email,
        password: datos.password,
        local_id: datos.local_id
      }
    });

    if (error) {
      // Si el servidor respondió con un error propio, se muestra su mensaje en español
      let mensaje = error.message || 'No se pudo crear el empleado.';
      try {
        const respuesta = (error as any).context;
        if (respuesta && typeof respuesta.json === 'function') {
          const cuerpo = await respuesta.json();
          if (cuerpo?.error) mensaje = cuerpo.error;
        }
      } catch {
        // se usa el mensaje genérico
      }
      return { error: new Error(mensaje) };
    }

    if (data?.error) {
      return { error: new Error(data.error) };
    }

    return { error: null, id: data?.id, passwordTemporal: data?.passwordTemporal };
  }

  // --- ARCHIVOS ---

  async subirImagen(file: File, folder: string = 'banners', bucket: string = 'barberia-media'): Promise<string | null> {
    try {
      const fileExt = file.name.split('.').pop();
      const fileName = `${folder}/${Date.now()}_${Math.random().toString(36).substring(2)}.${fileExt}`;

      const { error } = await this.supabase.storage
        .from(bucket)
        .upload(fileName, file, { upsert: true });

      if (error) {
        console.error('Error al subir imagen:', error);
        return null;
      }

      const { data: publicUrlData } = this.supabase.storage
        .from(bucket)
        .getPublicUrl(fileName);

      return publicUrlData.publicUrl;
    } catch (err) {
      console.error('Error en subirImagen:', err);
      return null;
    }
  }

  async signIn(email: string, password?: string) {
    return await this.login(email, password || '');
  }

  async resetPasswordForEmail(email: string) {
    return await this.supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`
    });
  }

  // --- SUPERADMIN ---

  // Todos los locales con usuarios, reservas y último pago (una sola consulta)
  async superadminResumen() {
    return await this.supabase.rpc('superadmin_resumen');
  }

  // Registra un pago y extiende la suscripción del local
  async superadminRegistrarPago(params: {
    localId: number;
    monto: number;
    dias: number;
    metodo?: string | null;
    notas?: string | null;
    guardarPlan?: boolean;
  }) {
    return await this.supabase.rpc('superadmin_registrar_pago', {
      p_local_id: params.localId,
      p_monto: params.monto,
      p_dias: params.dias,
      p_metodo: params.metodo ?? null,
      p_notas: params.notas ?? null,
      p_guardar_plan: params.guardarPlan ?? false
    });
  }

  // Suspende o reactiva un local
  async superadminSetActivo(localId: number, activo: boolean) {
    return await this.supabase.rpc('superadmin_set_activo', {
      p_local_id: localId,
      p_activo: activo
    });
  }

  // Últimos pagos de un local
  async superadminPagosPorLocal(localId: number) {
    return await this.supabase
      .from('pagos')
      .select('*')
      .eq('local_id', localId)
      .order('fecha_pago', { ascending: false })
      .order('id', { ascending: false })
      .limit(20);
  }

  // Pagos desde una fecha (YYYY-MM-DD), para calcular ingresos del mes
  async superadminPagosDesde(fechaDesde: string) {
    return await this.supabase
      .from('pagos')
      .select('monto, fecha_pago')
      .gte('fecha_pago', fechaDesde);
  }

  // ¿El usuario logueado es superadmin? (se valida en la base, sin depender de RLS en perfiles)
  async esSuperadmin() {
    return await this.supabase.rpc('es_superadmin');
  }

  // --- REGISTRO DE USUARIOS Y LOCALES ---

  async signUpUser(email: string, password: string, options?: { data?: object }) {
    return await this.supabase.auth.signUp({
      email,
      password,
      options
    });
  }

  /**
   * Crea el local del usuario recién registrado y lo vincula a su perfil.
   * Devuelve { id, slug } con el enlace final (la base evita repetidos y palabras reservadas).
   */
  async crearLocalPropio(nombre: string, slugSugerido?: string | null) {
    return await this.supabase.rpc('crear_local_propio', {
      p_nombre: nombre,
      p_slug: slugSugerido ?? null
    });
  }
}