export type NivelMapa = "PROVINCIA" | "CANTON" | "PARROQUIA";

export type Dignidad = {
  cod_dignidad: number;
  dignidad: string;
  nivel_mapa: NivelMapa;
  descripcion: string | null;
  orden: number;
};

export type Kpi = {
  cod_dignidad: number;
  dignidad: string;
  nivel_mapa: NivelMapa;
  territorios: number;
  votos_validos: number;
  sufragantes: number;
  electores: number;
  participacion: number | null;
  actas_pendientes: number;
  actas_total: number;
  territorios_completos: number;
  corte_cne: string | null;
};

export type PropiedadTerritorio = {
  id: string;
  nombre: string;
  provincia: string | null;
  canton: string | null;
  nivel: NivelMapa;
  candidato_1: string | null;
  organizacion_1: string | null;
  color: string | null;
  votos_1: number | null;
  porc_1: number | null;
  candidato_2: string | null;
  organizacion_2: string | null;
  votos_2: number | null;
  porc_2: number | null;
  diferencia: number | null;
  n_opciones: number | null;
  votos_validos: number | null;
  sufragantes: number | null;
  electores: number | null;
  participacion: number | null;
  actas_validas: number | null;
  actas_novedad: number | null;
  actas_pendientes: number | null;
  actas_total: number | null;
  corte_cne: string | null;
};

export type Organizacion = {
  organizacion: string;
  color: string | null;
  votos: number;
  territorios_primero: number;
  territorios_top3: number;
  territorios_presente: number;
  pct: number;
};

export type Candidato = {
  puesto: number;
  candidato: string;
  organizacion: string;
  listas: string | null;
  votos: number;
  porcentaje: number;
};

export type Detalle = {
  territorio: PropiedadTerritorio | null;
  candidatos: Candidato[];
};

export type CandidatoNacional = {
  candidato: string;
  organizacion: string;
  votos: number;
  territorios: number;
  puesto_medio: number;
};

export type EstadoValidacion = "VALIDADO" | "IMPUGNADO";

export type TelegramInfo = {
  configurado: boolean;
  usuario: string | null;
  enlace: string | null;
  suscriptores: number;
};

export type Validacion = {
  cod_dignidad: number;
  territorio_id: string;
  territorio: string;
  provincia: string | null;
  canton: string | null;
  estado: EstadoValidacion;
  observacion: string;
  responsable: string;
  creado_en: string;
  actualizado_en: string;
};

export type UsuarioPublico = {
  usuario: string;
  nombre: string;
  dignidades: number[];
  origen: "sistema" | "registro";
  es_admin: boolean;
};

export type UsuarioAdmin = {
  id: number;
  usuario: string;
  nombre: string;
  dignidades: number[];
  origen: "sistema" | "registro";
  activo: boolean;
  es_admin: boolean;
  sesiones_activas: number;
  bloqueado: boolean;
  creado_en: string;
  actualizado_en: string;
};

export type ValidacionAdmin = Validacion & {
  dignidad: string;
  candidato_1: string | null;
  organizacion_1: string | null;
};

export type SuscriptorTelegram = {
  chat_id: string;
  nombre: string;
  usuario: string | null;
  activo: boolean;
  creado_en: string;
  actualizado_en: string;
};

export type EntradaBitacora = {
  id: number;
  actor_usuario: string;
  accion: string;
  objetivo: string;
  detalle: string;
  creado_en: string;
};

export type CapaEstado = {
  capa: string;
  total: number;
  publicados: number;
  ocultos: number;
  actualizado_en: string | null;
};

export type DignidadResumenAdmin = {
  cod_dignidad: number;
  dignidad: string;
  nivel_mapa: NivelMapa;
  territorios: number;
  votos_validos: number;
  participacion: number | null;
  actas_pendientes: number;
  actas_total: number;
  territorios_completos: number;
  usuarios_habilitados: number;
  corte_cne: string | null;
};

export type ResumenAdmin = {
  usuarios: {
    total: number;
    activos: number;
    inactivos: number;
    sistema: number;
    registro: number;
    admins: number;
    sesiones_activas: number;
    bloqueos_activos: number;
  };
  datos: {
    territorios: number;
    resultados: number;
    organizaciones: number;
    huella: string | null;
    capas: CapaEstado[];
  };
  validaciones: {
    total: number;
    validadas: number;
    impugnadas: number;
    validables: number;
  };
  telegram: {
    configurado: boolean;
    usuario: string | null;
    enlace: string | null;
    activos: number;
    inactivos: number;
  };
  dignidades: DignidadResumenAdmin[];
  bitacora: EntradaBitacora[];
};
