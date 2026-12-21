// Cliente ligero de Supabase para TruckWay (sin dependencias externas)
// 1. Crea tu proyecto gratuito en https://supabase.com
// 2. Pega el contenido de supabase_schema.sql en el SQL Editor
// 3. Rellena aquí tu Project URL y tu anon public key

const SUPABASE_URL = 'https://oeyocygllfpccbuojzqg.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_sGcTS__ihKBlfPBbzes1EA_14hObVn3';

const TruckWayCloud = {
  isConfigured() {
    return (
      SUPABASE_URL.startsWith('https://') &&
      SUPABASE_ANON_KEY.length > 20 &&
      !SUPABASE_URL.includes('TU_SUPABASE')
    );
  },

  headers() {
    return {
      'Content-Type': 'application/json',
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      Prefer: 'return=representation'
    };
  },

  // Obtener alertas activas (que no hayan caducado)
  async fetchAlertas() {
    if (!this.isConfigured()) return null;
    try {
      const nowIso = new Date().toISOString();
      const url = `${SUPABASE_URL}/rest/v1/alertas_ruta?select=*&or=(expira_en.is.null,expira_en.gt.${nowIso})&order=created_at.desc&limit=100`;
      const res = await fetch(url, { headers: this.headers() });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      console.warn('TruckWayCloud.fetchAlertas error:', err);
      return null;
    }
  },

  // Publicar una nueva alerta de carretera en la nube
  async addAlerta({ tipo_alerta, titulo, sentido = 'Ambos', descripcion = '', lat, lng, minutos_caducidad = 120 }) {
    if (!this.isConfigured()) return null;
    try {
      const expira_en = minutos_caducidad
        ? new Date(Date.now() + minutos_caducidad * 60000).toISOString()
        : null;
      const res = await fetch(`${SUPABASE_URL}/rest/v1/alertas_ruta`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify({ tipo_alerta, titulo, sentido, descripcion, lat, lng, expira_en })
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      console.warn('TruckWayCloud.addAlerta error:', err);
      return null;
    }
  },

  // Obtener áreas de descanso y parkings reales
  async fetchAreas() {
    if (!this.isConfigured()) return null;
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/areas_descanso?select=*&order=updated_at.desc&limit=200`, {
        headers: this.headers()
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      console.warn('TruckWayCloud.fetchAreas error:', err);
      return null;
    }
  },

  // Obtener cargas activas de la bolsa de retornos
  async fetchCargasRetorno(origen = '') {
    if (!this.isConfigured()) return null;
    try {
      const nowIso = new Date().toISOString();
      let url = `${SUPABASE_URL}/rest/v1/bolsa_cargas?select=*&expira_en=gt.${nowIso}&order=created_at.desc&limit=50`;
      if (origen) {
        url += `&origen=ilike.*${encodeURIComponent(origen)}*`;
      }
      const res = await fetch(url, { headers: this.headers() });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      console.warn('TruckWayCloud.fetchCargasRetorno error:', err);
      return null;
    }
  }
};

window.TruckWayCloud = TruckWayCloud;
