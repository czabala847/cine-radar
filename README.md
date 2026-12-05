# CineRadar — Qué ver hoy en Colombia

Aplicación web *responsive* de uso personal para elegir qué película o serie ver hoy entre **Netflix, Amazon Prime Video, Max (HBO) y Disney+ en Colombia**, cruzando tu historial de **Letterboxd** con un catálogo unificado de películas y series, tu **ADN Cinematográfico** y el modo anti-parálisis **«Decide por mí»**.

## Características Principales

- **Modo «Decide por mí» (`/`)**: Tres toques (formato, tiempo disponible, plataformas activas y antojo opcional) para recibir **3 apuestas ganadoras** disponibles hoy en Colombia, excluyendo estrictamente todo lo que ya viste o descartaste.
- **Cruce Watchlist → Streaming Colombia**: Detecta al instante qué películas y series de tu *Watchlist* (Letterboxd + app) están incluidas hoy mismo en tus 4 suscripciones en Colombia.
- **Catálogo Unificado Colombia (`/explore`)**: Explorador combinado de Netflix (`8`), Prime Video (`119`), Max (`1899`) y Disney+ (`337`) en `watch_region=CO` ordenado por `% de afinidad contigo`, con filtros rápidos de género/duración y buscador universal de películas y series.
- **Para Volver a Ver (`/rewatch`)**: Carril separado exclusivamente para obras que ya viste (`4.5★–5.0★` o marcadas *Para repetir*) disponibles hoy en tus plataformas de Colombia.
- **Puente con Letterboxd (`/library`)**: Importador de archivo `.zip` completo (`watched.csv`, `ratings.csv`, `diary.csv`, `reviews.csv`, `likes/films.csv`, `watchlist.csv`) con barra de progreso en vivo + sincronización rápida por RSS (`letterboxd.com/<usuario>/rss/`).
- **Mi ADN de Gustos (`/taste`)**: Radiografía matemática de tus *keywords* de TMDB, directores/creadores fetiche, países, décadas y duración ideal, junto a reglas personales en lenguaje natural y bloqueo de géneros/etiquetas.
- **Ficha de Cine Enriquecida**: Modal con reproductor de tráiler de YouTube integrado, comparativa visual `Nota Global TMDB vs Tu Afinidad ADN`, sinopsis oficial sin spoilers, carrusel de reparto y enlaces de búsqueda directa en cada app.

## Variables de Entorno (`.env.local`)

Copia `.env.example` a `.env.local` y configura:

```env
DATABASE_URL="postgresql://..."
TMDB_API_KEY="tu_token_o_api_key_de_tmdb"
GEMINI_API_KEY="opcional_para_curaduria_ia_en_lenguaje_natural"
APP_PIN="opcional_pin_para_proteger_despliegue_en_vercel"
```

## Comandos de Desarrollo y Producción

```bash
# Instalar dependencias
npm install

# Sincronizar esquema con Neon PostgreSQL
npm run db:push

# Servidor de desarrollo
npm run dev

# Verificación de código y compilación de producción
npm run lint
npm run build
npm run start
```
