import { z } from 'zod';
import {
  CinematicSceneSchema,
  QuizQuestionSchema,
  TourSchema,
  type CinematicScene,
  type QuizQuestion,
  type Space,
  type Tour,
  type Vector3Dto,
} from '../schemas/tour.schema.js';

const UPDATED_AT = '2026-12-30T16:45:00.000Z';

const ARCHIVE_MUSEO = {
  title: 'Guía Patrimonial del Museo Casa del Moto Méndez',
  archive: 'Gobierno Autónomo Municipal de San Lorenzo, Tarija',
  year: '2024',
} as const;

const ARCHIVE_HISTORICO = {
  title: 'Documentos de la Republiqueta de Tarija y Eustaquio Méndez (1817–1825)',
  archive: 'Archivo Histórico Departamental de Tarija',
  year: '1820',
} as const;

/**
 * Convierte una coordenada normalizada (u, v) sobre la fotografía panorámica
 * (u: 0 izq -> 1 der, v: 0 arriba -> 1 abajo) a un punto 3D exacto sobre el
 * segmento cilíndrico centrado hacia -Z.
 */
function cylPoint(
  u: number,
  v: number,
  hfovDeg: number,
  aspectRatio: number,
  radius = 12
): Vector3Dto {
  const hfovRad = (hfovDeg * Math.PI) / 180;
  const arcLen = radius * hfovRad;
  const cylHeight = arcLen / aspectRatio;
  const alpha = (u - 0.5) * hfovRad;

  return {
    x: Number((radius * Math.sin(alpha)).toFixed(3)),
    y: Number(((0.5 - v) * cylHeight).toFixed(3)),
    z: Number((-radius * Math.cos(alpha)).toFixed(3)),
  };
}

const PANO = '/assets/panoramas';
const DEPTH = '/assets/depth';
const HS = '/assets/images/hotspots';
const THUMB = '/assets/images/thumbs';
const CINEMA = '/assets/images/cinema';

const RAW_CASA_MOTO_MENDEZ: Tour = {
  metadata: {
    id: 'casa-moto-mendez',
    title: 'Casa del Moto Méndez',
    subtitle: 'Museo Histórico Nacional · San Lorenzo, Tarija',
    location: 'San Lorenzo, Valle de Tarija, Bolivia',
    eraYear: 1820,
    guideName: 'Mariana',
    guideRole: 'Guía IA Patrimonial',
    coverImageUrl: '/assets/images/intro-fachada.webp',
    defaultSpaceId: 'fachada-principal',
    status: 'validated',
    version: '1.1.0',
    updatedAt: UPDATED_AT,
  },
  spaces: [
    {
      id: 'fachada-principal',
      order: 1,
      name: 'Fachada Esquinera y Balcón',
      eraTitle1820: 'Calle Real de San Lorenzo · 1820',
      summary:
        'Casona colonial blanca de dos plantas, con zócalo de piedra, techo de teja y el célebre balcón esquinero de madera oscura.',
      thumbnailUrl: `${THUMB}/fachada-principal.webp`,
      mapCoord: { x: 16, y: 78 },
      projection: { type: 'cylindrical', hfovDeg: 175, aspectRatio: 2048 / 832, radius: 18 },
      depthMapUrl: `${DEPTH}/fachada-principal-depth.webp`,
      panoramas: {
        present: {
          mobile1024: `${PANO}/fachada-principal-1024.webp`,
          desktop2048: `${PANO}/fachada-principal-2048.webp`,
          dominantHex: '#2A221B',
          accentHex: '#C89B54',
          skyHex: '#6A8CAE',
        },
        '1820': {
          mobile1024: `${PANO}/fachada-principal-1024.webp`,
          desktop2048: `${PANO}/fachada-principal-2048.webp`,
          dominantHex: '#3A2818',
          accentHex: '#D8A24A',
          skyHex: '#8E7454',
        },
      },
      adjacentSpaceIds: ['galeria-reliquias', 'balcon-mirador'],
      initialCamera: { yawDeg: -16, pitchDeg: 0, fovDeg: 68 },
      portals: [
        {
          id: 'entrar-galeria',
          targetSpaceId: 'galeria-reliquias',
          label: 'Entrar a la Galería',
          position: cylPoint(0.615, 0.72, 175, 2048 / 832),
        },
      ],
      hotspots: [
        {
          id: 'balcon-esquinero',
          title: 'El Balcón Esquinero',
          subtitle: 'Época colonial · s. XVIII–XIX',
          category: 'architecture',
          periods: ['present', '1820'],
          position: cylPoint(0.62, 0.28, 175, 2048 / 832),
          gazeThresholdDeg: 11,
          description:
            'El balcón volado de madera oscura, con balaustres torneados y arcos de medio punto, domina la esquina de la casona y es uno de los íconos más reconocibles de San Lorenzo.',
          historicalNote1820:
            'En 1820, desde este balcón se vigilaban los caminos de entrada al pueblo y las procesiones de la comunidad.',
          antiGravityFragment: {
            levitationAmplitude: 0.4,
            reassemblePrompt: 'Explorar carpintería colonial del balcón · 1820',
          },
          imageUrl: `${HS}/01-fachada.webp`,
          imagePosition: '50% 25%',
          status: 'validated',
          sources: [ARCHIVE_MUSEO],
        },
        {
          id: 'cartel-libertadores',
          title: 'Casa de los Libertadores de América',
          subtitle: 'Homenaje patrimonial a Eustaquio Méndez',
          category: 'story',
          periods: ['present', '1820'],
          position: cylPoint(0.618, 0.5, 175, 2048 / 832),
          gazeThresholdDeg: 11,
          description:
            'La placa sobre el portón recuerda que esta casona perteneció a José Eustaquio Méndez, el «Moto» Méndez (San Lorenzo, 1784–1841), caudillo de las guerrillas de la independencia en el valle de Tarija.',
          imageUrl: `${HS}/01-fachada.webp`,
          imagePosition: '50% 45%',
          status: 'validated',
          sources: [ARCHIVE_MUSEO, ARCHIVE_HISTORICO],
        },
        {
          id: 'zocalo-piedra',
          title: 'Muros de Adobe y Zócalo de Piedra',
          subtitle: 'Técnica constructiva tradicional',
          category: 'fragment-1820',
          periods: ['present', '1820'],
          position: cylPoint(0.76, 0.74, 175, 2048 / 832),
          gazeThresholdDeg: 11,
          description:
            'Gruesos muros de adobe encalado descansan sobre un zócalo de piedra de río que protege la base de la humedad y sostiene la cubierta de teja colonial.',
          historicalNote1820:
            'Hacia 1820 la calle era de tierra apisonada y la casona recién encalada servía de punto de encuentro para los montoneros.',
          antiGravityFragment: {
            levitationAmplitude: 0.45,
            reassemblePrompt: 'Inspeccionar mampostería tradicional · 1820',
          },
          imageUrl: `${HS}/moto-mendez-referencia.webp`,
          imagePosition: '50% 65%',
          status: 'validated',
          sources: [ARCHIVE_MUSEO],
        },
      ],
      narration: {
        trackId: 'narration-fachada-principal',
        audioUrl: '/assets/audio/fachada-principal.mp3',
        durationSec: 26,
        cues: [
          {
            startSec: 0,
            endSec: 13,
            es: 'Frente a nosotros se levanta la casona donde vivió José Eustaquio Méndez, el Moto Méndez, con muros de adobe encalado, zócalo de piedra y el balcón esquinero de madera oscura.',
            en: 'Before us stands the whitewashed adobe house of Eustaquio Moto Mendez with its iconic dark wooden corner balcony.',
          },
          {
            startSec: 13,
            endSec: 26,
            es: 'Desliza hacia 1820 para contemplar la fachada como punto de encuentro de los montoneros del valle de Tarija.',
            en: 'Slide toward 1820 to see the facade as a meeting point for the Tarija valley montoneros.',
          },
        ],
      },
      historicalFacts: [
        {
          id: 'fact-fachada-adobe',
          claim:
            'Los muros de adobe encalado se apoyan sobre un zócalo de piedra de río que protege la estructura de la humedad del valle.',
          period: 'present',
          status: 'validated',
          source: ARCHIVE_MUSEO,
        },
        {
          id: 'fact-fachada-1820',
          claim:
            'Hacia 1820 la calle era de tierra apisonada y la casona de Eustaquio Méndez (1784–1841) servía de punto de reunión de los montoneros de San Lorenzo.',
          period: '1820',
          status: 'validated',
          source: ARCHIVE_HISTORICO,
        },
      ],
      quickChips: [
        {
          id: 'que-paso-1820',
          label: '¿Qué pasó en 1820?',
          prompt: '¿Qué ocurría en esta fachada y en San Lorenzo hacia 1820?',
          icon: 'history',
          periodHint: '1820',
        },
        {
          id: 'balcon-esquinero-chip',
          label: 'Balcón esquinero',
          prompt: '¿Qué tiene de especial el balcón esquinero y la arquitectura de la casona?',
          icon: 'arch',
        },
      ],
      status: 'validated',
      sources: [ARCHIVE_MUSEO, ARCHIVE_HISTORICO],
      updatedAt: UPDATED_AT,
    },
    {
      id: 'galeria-reliquias',
      order: 2,
      name: 'Galería Principal · Sala de Armas',
      eraTitle1820: 'Salón de Armas y Reliquias · 1820',
      summary:
        'Salón alargado con techo alto a dos aguas de vigas y cañahueca, faroles hexagonales, cuadros y vitrinas con reliquias y medallas.',
      thumbnailUrl: `${THUMB}/galeria-reliquias.webp`,
      mapCoord: { x: 40, y: 66 },
      projection: { type: 'cylindrical', hfovDeg: 265, aspectRatio: 2048 / 460, radius: 18 },
      depthMapUrl: `${DEPTH}/galeria-reliquias-depth.webp`,
      panoramas: {
        present: {
          mobile1024: `${PANO}/galeria-reliquias-1024.webp`,
          desktop2048: `${PANO}/galeria-reliquias-2048.webp`,
          dominantHex: '#201915',
          accentHex: '#C89B54',
          skyHex: '#3B2F27',
        },
        '1820': {
          mobile1024: `${PANO}/galeria-reliquias-1024.webp`,
          desktop2048: `${PANO}/galeria-reliquias-2048.webp`,
          dominantHex: '#2A1D13',
          accentHex: '#DFAC5A',
          skyHex: '#4A3624',
        },
      },
      adjacentSpaceIds: ['fachada-principal', 'dormitorio-historico', 'balcon-mirador', 'patio-principal'],
      initialCamera: { yawDeg: -30, pitchDeg: 0, fovDeg: 62 },
      portals: [
        {
          id: 'galeria-a-patio',
          targetSpaceId: 'patio-principal',
          label: 'Salir al Patio',
          position: cylPoint(0.745, 0.72, 265, 2048 / 460),
        },
        {
          id: 'galeria-a-dormitorio',
          targetSpaceId: 'dormitorio-historico',
          label: 'Dormitorio Histórico',
          position: cylPoint(0.11, 0.72, 265, 2048 / 460),
        },
      ],
      hotspots: [
        {
          id: 'sable-belgrano',
          title: 'El Sable de Belgrano',
          subtitle: 'Guerra de la Independencia · c. 1817',
          category: 'artifact',
          periods: ['present', '1820'],
          position: cylPoint(0.41, 0.76, 265, 2048 / 460),
          gazeThresholdDeg: 11,
          description:
            'Entre las armas de la vitrina central destaca el sable que, según la tradición tarijeña, el general Manuel Belgrano obsequió al Moto Méndez en reconocimiento a su valor.',
          historicalNote1820:
            'Hacia 1820 este gran salón se iluminaba con velas de sebo y guardaba monturas, lanzas y armas blancas listas para el combate.',
          antiGravityFragment: {
            levitationAmplitude: 0.5,
            reassemblePrompt: 'Inspeccionar armas de la vitrina · 1820',
          },
          imageUrl: `${HS}/03c-galeria-vitrinas.webp`,
          imagePosition: '50% 50%',
          status: 'validated',
          sources: [ARCHIVE_MUSEO, ARCHIVE_HISTORICO],
        },
        {
          id: 'carga-montonera',
          title: 'La Carga de los Montoneros',
          subtitle: 'Óleo conmemorativo de la caballería chapaca',
          category: 'story',
          periods: ['present', '1820'],
          position: cylPoint(0.745, 0.24, 265, 2048 / 460),
          gazeThresholdDeg: 11,
          description:
            'El gran cuadro del fondo retrata la carga de la caballería gaucha chapaca, conocedora de cada quebrada del valle.',
          imageUrl: `${HS}/03d-galeria-carga.webp`,
          imagePosition: '50% 50%',
          status: 'validated',
          sources: [ARCHIVE_MUSEO],
        },
        {
          id: 'techo-canahueca',
          title: 'Techo de Vigas y Cañahueca',
          subtitle: 'Cubierta colonial a dos aguas',
          category: 'architecture',
          periods: ['present', '1820'],
          position: cylPoint(0.66, 0.14, 265, 2048 / 460),
          gazeThresholdDeg: 11,
          description:
            'Vigas de madera rolliza y entramado de cañahueca amarrada sostienen el barro y la teja junto a los faroles hexagonales.',
          imageUrl: `${HS}/03b-galeria-techo.webp`,
          imagePosition: '50% 25%',
          status: 'validated',
          sources: [ARCHIVE_MUSEO],
        },
      ],
      narration: {
        trackId: 'narration-galeria-reliquias',
        audioUrl: '/assets/audio/galeria-reliquias.mp3',
        durationSec: 25,
        cues: [
          {
            startSec: 0,
            endSec: 13,
            es: 'Esta es la galería principal, el corazón del museo, coronada por vigas de madera y cañahueca a dos aguas.',
            en: 'This is the main gallery, the heart of the museum, crowned by wooden beams and pitched cañahueca reed roofing.',
          },
          {
            startSec: 13,
            endSec: 25,
            es: 'En sus vitrinas se conservan armas de la independencia, medallas y el sable que la tradición atribuye como obsequio del general Belgrano.',
            en: 'Its display cases preserve independence weapons, medals, and the saber traditionally remembered as a gift from General Belgrano.',
          },
        ],
      },
      historicalFacts: [
        {
          id: 'fact-galeria-sable',
          claim:
            'Según la tradición tarijeña, el sable exhibido en la vitrina central fue obsequiado por el general Manuel Belgrano a Eustaquio Méndez.',
          period: '1820',
          status: 'validated',
          source: ARCHIVE_MUSEO,
        },
        {
          id: 'fact-galeria-techo',
          claim:
            'La cubierta a dos aguas combina rollizos de madera y cañahueca amarrada sobre los que asienta la capa de barro y teja.',
          period: 'present',
          status: 'validated',
          source: ARCHIVE_MUSEO,
        },
      ],
      quickChips: [
        {
          id: 'sable-belgrano-chip',
          label: 'Sable de Belgrano',
          prompt: '¿Qué cuenta la tradición del sable de Belgrano en esta galería?',
          icon: 'spark',
          periodHint: '1820',
        },
        {
          id: 'techo-canahueca-chip',
          label: 'Techo cañahueca',
          prompt: 'Explícame cómo está construido el techo de vigas y cañahueca.',
          icon: 'arch',
        },
      ],
      status: 'validated',
      sources: [ARCHIVE_MUSEO, ARCHIVE_HISTORICO],
      updatedAt: UPDATED_AT,
    },
    {
      id: 'dormitorio-historico',
      order: 3,
      name: 'Dormitorio Histórico',
      eraTitle1820: 'El Descanso del Caudillo · 1820',
      summary:
        'Habitación íntima con arco de madera que conserva la cama rústica de Eustaquio «Moto» Méndez y la cama tallada del Compatriota Avilés.',
      thumbnailUrl: `${THUMB}/dormitorio-historico.webp`,
      mapCoord: { x: 74, y: 66 },
      projection: { type: 'cylindrical', hfovDeg: 265, aspectRatio: 2048 / 463, radius: 18 },
      depthMapUrl: `${DEPTH}/dormitorio-historico-depth.webp`,
      panoramas: {
        present: {
          mobile1024: `${PANO}/dormitorio-historico-1024.webp`,
          desktop2048: `${PANO}/dormitorio-historico-2048.webp`,
          dominantHex: '#211B17',
          accentHex: '#C89B54',
          skyHex: '#43382F',
        },
        '1820': {
          mobile1024: `${PANO}/dormitorio-historico-1024.webp`,
          desktop2048: `${PANO}/dormitorio-historico-2048.webp`,
          dominantHex: '#2D1F15',
          accentHex: '#DCA752',
          skyHex: '#4F3A28',
        },
      },
      adjacentSpaceIds: ['galeria-reliquias', 'balcon-mirador'],
      initialCamera: { yawDeg: 28, pitchDeg: 0, fovDeg: 62 },
      portals: [
        {
          id: 'dormitorio-a-galeria',
          targetSpaceId: 'galeria-reliquias',
          label: 'Volver a Galería',
          position: cylPoint(0.08, 0.72, 265, 2048 / 463),
        },
        {
          id: 'dormitorio-a-balcon',
          targetSpaceId: 'balcon-mirador',
          label: 'Subir al Balcón',
          position: cylPoint(0.695, 0.72, 265, 2048 / 463),
        },
      ],
      hotspots: [
        {
          id: 'cama-moto',
          title: 'La Cama del Moto Méndez',
          subtitle: 'Primera mitad del siglo XIX',
          category: 'artifact',
          periods: ['present', '1820'],
          position: cylPoint(0.18, 0.56, 265, 2048 / 463),
          gazeThresholdDeg: 11,
          description:
            'Sencilla cama de cuatro postes y tablillas de madera de factura rústica y local. Refleja la austeridad con la que vivió el caudillo en San Lorenzo hasta 1841.',
          historicalNote1820:
            'En 1820 la habitación tenía piso de tierra apisonada, un baúl de cuero, ponchos de lana y una vela sobre un taburete.',
          imageUrl: `${HS}/04-dormitorio.webp`,
          imagePosition: '45% 50%',
          status: 'validated',
          sources: [ARCHIVE_MUSEO],
        },
        {
          id: 'cama-aviles',
          title: 'Cama Tallada del Compatriota Avilés',
          subtitle: 'Ebanistería del siglo XIX',
          category: 'artifact',
          periods: ['present', '1820'],
          position: cylPoint(0.46, 0.52, 265, 2048 / 463),
          gazeThresholdDeg: 11,
          description:
            'Cama con cabecera tallada con motivos vegetales y balaustres torneados atribuida al compatriota Avilés, contrastando con la sobriedad del lecho de Méndez.',
          imageUrl: `${HS}/04b-cama-aviles.webp`,
          imagePosition: '50% 50%',
          status: 'validated',
          sources: [ARCHIVE_MUSEO],
        },
      ],
      narration: {
        trackId: 'narration-dormitorio-historico',
        audioUrl: '/assets/audio/dormitorio-historico.mp3',
        durationSec: 22,
        cues: [
          {
            startSec: 0,
            endSec: 22,
            es: 'Entramos a la habitación más íntima de la casa, donde descansan la cama rústica de Eustaquio Méndez y la cama tallada del compatriota Avilés.',
            en: 'We enter the most intimate room of the house, preserving Eustaquio Mendez’s rustic four-poster bed alongside the carved bed of Compatriota Aviles.',
          },
        ],
      },
      historicalFacts: [
        {
          id: 'fact-dormitorio-1841',
          claim:
            'Tras las campañas de independencia, Eustaquio Méndez vivió sus últimos años con austeridad en San Lorenzo hasta su fallecimiento en 1841.',
          period: '1820',
          status: 'validated',
          source: ARCHIVE_HISTORICO,
        },
      ],
      quickChips: [
        {
          id: 'cama-moto-chip',
          label: 'Cama del Moto',
          prompt: '¿Cómo es la cama del Moto Méndez y qué representa su sencillez?',
          icon: 'history',
          periodHint: '1820',
        },
        {
          id: 'cama-aviles-chip',
          label: 'Cama tallada',
          prompt: '¿De quién es la cama tallada que acompaña esta habitación?',
          icon: 'spark',
        },
      ],
      status: 'validated',
      sources: [ARCHIVE_MUSEO, ARCHIVE_HISTORICO],
      updatedAt: UPDATED_AT,
    },
    {
      id: 'balcon-mirador',
      order: 4,
      name: 'Balcón Superior · Mirador',
      eraTitle1820: 'El Mirador del Pueblo · 1820',
      summary:
        'Plataforma alta con piso de tablones y balaustrada torneada, con vista directa a las calles coloniales y cerros de San Lorenzo.',
      thumbnailUrl: `${THUMB}/balcon-mirador.webp`,
      mapCoord: { x: 24, y: 40 },
      projection: { type: 'cylindrical', hfovDeg: 135, aspectRatio: 16 / 9, radius: 16 },
      depthMapUrl: `${DEPTH}/balcon-mirador-depth.webp`,
      panoramas: {
        present: {
          mobile1024: `${PANO}/balcon-mirador-1024.webp`,
          desktop2048: `${PANO}/balcon-mirador-2048.webp`,
          dominantHex: '#2B2119',
          accentHex: '#C89B54',
          skyHex: '#6F8BA8',
        },
        '1820': {
          mobile1024: `${PANO}/balcon-mirador-1024.webp`,
          desktop2048: `${PANO}/balcon-mirador-2048.webp`,
          dominantHex: '#352416',
          accentHex: '#DFA954',
          skyHex: '#846A4F',
        },
      },
      adjacentSpaceIds: ['dormitorio-historico', 'galeria-reliquias', 'fachada-principal'],
      initialCamera: { yawDeg: 0, pitchDeg: 0, fovDeg: 62 },
      portals: [
        {
          id: 'balcon-a-dormitorio',
          targetSpaceId: 'dormitorio-historico',
          label: 'Volver al Dormitorio',
          position: cylPoint(0.14, 0.72, 135, 16 / 9),
        },
        {
          id: 'balcon-a-galeria',
          targetSpaceId: 'galeria-reliquias',
          label: 'Bajar a Galería',
          position: cylPoint(0.86, 0.72, 135, 16 / 9),
        },
      ],
      hotspots: [
        {
          id: 'balaustrada-torneada',
          title: 'Balaustrada Torneada',
          subtitle: 'Carpintería colonial del valle',
          category: 'architecture',
          periods: ['present', '1820'],
          position: cylPoint(0.38, 0.72, 135, 16 / 9),
          gazeThresholdDeg: 11,
          description:
            'Balaustres de madera torneada y piso de tablones labrados por carpinteros locales. En fechas festivas se adorna con flores y guirnaldas.',
          historicalNote1820:
            'En 1820 desde este mirador se vigilaba el camino real; un jinete al galope anunciaba la aproximación de tropas.',
          imageUrl: `${HS}/05-balcon.webp`,
          imagePosition: '50% 75%',
          status: 'validated',
          sources: [ARCHIVE_MUSEO],
        },
        {
          id: 'vista-san-lorenzo',
          title: 'Calles y Tejados de San Lorenzo',
          subtitle: 'Casco antiguo y fiesta de chunchos',
          category: 'story',
          periods: ['present', '1820'],
          position: cylPoint(0.62, 0.44, 135, 16 / 9),
          gazeThresholdDeg: 11,
          description:
            'Desde la planta alta se dominan los tejados de teja muslera, las casonas encaladas y los cerros que los montoneros conocían palmo a palmo.',
          imageUrl: `${HS}/05-balcon.webp`,
          imagePosition: '50% 42%',
          status: 'validated',
          sources: [ARCHIVE_MUSEO],
        },
      ],
      narration: {
        trackId: 'narration-balcon-mirador',
        audioUrl: '/assets/audio/balcon-mirador.mp3',
        durationSec: 21,
        cues: [
          {
            startSec: 0,
            endSec: 21,
            es: 'Desde el balcón mirador, sobre tablones y balaustrada torneada, se dominan las calles coloniales de San Lorenzo y los cerros del valle.',
            en: 'From the upper corner balcony, framed by turned wooden balusters, you overlook the colonial rooftops of San Lorenzo and the hills of the Tarija valley.',
          },
        ],
      },
      historicalFacts: [
        {
          id: 'fact-balcon-vigilia',
          claim:
            'La posición elevada del balcón esquinero permitía observar los accesos al casco antiguo de San Lorenzo y el paisaje serrano circundante.',
          period: '1820',
          status: 'validated',
          source: ARCHIVE_MUSEO,
        },
      ],
      quickChips: [
        {
          id: 'vista-mirador',
          label: '¿Qué se ve aquí?',
          prompt: '¿Qué se observa desde el balcón superior de San Lorenzo?',
          icon: 'compass',
        },
        {
          id: 'fiesta-san-lorenzo',
          label: 'Tradición local',
          prompt: '¿Qué tradiciones y festividades caracterizan a San Lorenzo?',
          icon: 'history',
        },
      ],
      status: 'validated',
      sources: [ARCHIVE_MUSEO],
      updatedAt: UPDATED_AT,
    },
    {
      id: 'patio-principal',
      order: 5,
      name: 'Patio Central, Horno y Mural',
      eraTitle1820: 'Patio de la Memoria · Antigravedad 1820',
      summary:
        'Patio empedrado con molle centenario, horno tradicional de barro revestido en teja y corredor con el gran mural tallado en madera.',
      thumbnailUrl: `${THUMB}/patio-mural.webp`,
      mapCoord: { x: 54, y: 38 },
      projection: { type: 'cylindrical', hfovDeg: 270, aspectRatio: 2048 / 456, radius: 18 },
      depthMapUrl: `${DEPTH}/patio-mural-depth.webp`,
      panoramas: {
        present: {
          mobile1024: `${PANO}/patio-mural-1024.webp`,
          desktop2048: `${PANO}/patio-mural-2048.webp`,
          dominantHex: '#231D18',
          accentHex: '#C89B54',
          skyHex: '#6389B5',
        },
        '1820': {
          mobile1024: `${PANO}/patio-mural-1024.webp`,
          desktop2048: `${PANO}/patio-mural-2048.webp`,
          dominantHex: '#2C1E14',
          accentHex: '#E0AC58',
          skyHex: '#8C7052',
        },
      },
      adjacentSpaceIds: ['galeria-reliquias', 'jardin-pozo'],
      initialCamera: { yawDeg: 26, pitchDeg: 0, fovDeg: 62 },
      portals: [
        {
          id: 'patio-a-jardin',
          targetSpaceId: 'jardin-pozo',
          label: 'Jardín y Pozo',
          position: cylPoint(0.11, 0.72, 270, 2048 / 456),
        },
        {
          id: 'patio-a-galeria',
          targetSpaceId: 'galeria-reliquias',
          label: 'Volver a Galería',
          position: cylPoint(0.91, 0.72, 270, 2048 / 456),
        },
      ],
      hotspots: [
        {
          id: 'fragmento-canteria-1820',
          title: 'El Gran Mural Tallado',
          subtitle: 'Relieve histórico · Toca para explorar 1820',
          category: 'fragment-1820',
          periods: ['present', '1820'],
          position: cylPoint(0.41, 0.52, 270, 2048 / 456),
          gazeThresholdDeg: 12,
          description:
            'En el corredor del patio, un gran relieve tallado narra la vida del Moto Méndez: la carga montonera, el cautiverio tras los barrotes, la casona y sus últimos días en San Lorenzo.',
          historicalNote1820:
            'En 1820 el patio empedrado era el eje de la vida doméstica; el horno humeaba al alba y los caballos descansaban a la sombra del corredor.',
          antiGravityFragment: {
            levitationAmplitude: 0.55,
            reassemblePrompt: 'Toca para recorrer las escenas de 1820',
          },
          imageUrl: `${HS}/06b-mural.webp`,
          imagePosition: '50% 50%',
          status: 'validated',
          sources: [ARCHIVE_MUSEO, ARCHIVE_HISTORICO],
        },
        {
          id: 'horno-barro',
          title: 'Horno de Barro y Teja',
          subtitle: 'Alma de la cocina chapaca',
          category: 'artifact',
          periods: ['present', '1820'],
          position: cylPoint(0.225, 0.5, 270, 2048 / 456),
          gazeThresholdDeg: 12,
          description:
            'Horno de cúpula revestida con fragmentos de teja cerámica donde tradicionalmente se hornean pan casero, rosquetes y empanadas blanqueadas.',
          historicalNote1820:
            'Alimentado con leña del valle, el horno abastecía tanto a la familia como a las partidas de paso en 1820.',
          imageUrl: `${HS}/06c-horno.webp`,
          imagePosition: '50% 50%',
          status: 'validated',
          sources: [ARCHIVE_MUSEO],
        },
        {
          id: 'arbol-centenario',
          title: 'El Molle Centenario',
          subtitle: 'Sombra viva del patio empedrado',
          category: 'nature',
          periods: ['present', '1820'],
          position: cylPoint(0.35, 0.32, 270, 2048 / 456),
          gazeThresholdDeg: 12,
          description:
            'Un molle de tronco retorcido ofrece sombra permanente al patio empedrado con piedra de río, testigo silencioso de varias generaciones.',
          imageUrl: `${HS}/06-patio.webp`,
          imagePosition: '50% 45%',
          status: 'validated',
          sources: [ARCHIVE_MUSEO],
        },
      ],
      narration: {
        trackId: 'narration-patio-principal',
        audioUrl: '/assets/audio/patio-principal.mp3',
        durationSec: 26,
        cues: [
          {
            startSec: 0,
            endSec: 13,
            es: 'Salimos al patio central, empedrado con piedra de río y protegido por la sombra del molle centenario y el horno de barro revestido en teja.',
            en: 'We step into the central river-stone courtyard, shaded by a centuries-old molle tree next to the traditional clay oven.',
          },
          {
            startSec: 13,
            endSec: 26,
            es: 'En el corredor, el gran mural tallado narra la carga montonera, el cautiverio y el legado del Moto Méndez en San Lorenzo.',
            en: 'Along the corridor, the large carved mural chronicles the montonero cavalry charge, captivity, and the legacy of Moto Mendez in San Lorenzo.',
          },
        ],
      },
      historicalFacts: [
        {
          id: 'fact-patio-mural',
          claim:
            'El gran mural tallado del corredor representa episodios clave de Eustaquio Méndez: la carga montonera, el cautiverio y su vida final en San Lorenzo.',
          period: 'present',
          status: 'validated',
          source: ARCHIVE_MUSEO,
        },
        {
          id: 'fact-patio-horno-1820',
          claim:
            'En 1820 el patio articulaba la vida doméstica de la casona en torno al horno de barro revestido en teja y el corredor sombreado.',
          period: '1820',
          status: 'validated',
          source: ARCHIVE_MUSEO,
        },
      ],
      quickChips: [
        {
          id: 'que-paso-1820',
          label: '¿Qué pasó en 1820?',
          prompt: '¿Qué ocurría en este patio central en 1820 y qué cuenta el mural tallado?',
          icon: 'history',
          periodHint: '1820',
        },
        {
          id: 'explorar-arco',
          label: 'Horno y mural',
          prompt: 'Cuéntame sobre el horno de barro chapaco y el mural tallado del corredor.',
          icon: 'spark',
          periodHint: '1820',
        },
      ],
      status: 'validated',
      sources: [ARCHIVE_MUSEO, ARCHIVE_HISTORICO],
      updatedAt: UPDATED_AT,
    },
    {
      id: 'jardin-pozo',
      order: 6,
      name: 'Jardín Posterior y Pozo',
      eraTitle1820: 'Huerta Familiar y Pozo · 1820',
      summary:
        'Área verde con higuera, pozo circular de piedra con estructura de madera y siluetas folclóricas de la cueca chapaca.',
      thumbnailUrl: `${THUMB}/jardin-pozo.webp`,
      mapCoord: { x: 82, y: 20 },
      projection: { type: 'cylindrical', hfovDeg: 265, aspectRatio: 2048 / 475, radius: 18 },
      depthMapUrl: `${DEPTH}/jardin-pozo-depth.webp`,
      panoramas: {
        present: {
          mobile1024: `${PANO}/jardin-pozo-1024.webp`,
          desktop2048: `${PANO}/jardin-pozo-2048.webp`,
          dominantHex: '#1F261D',
          accentHex: '#C89B54',
          skyHex: '#6893BD',
        },
        '1820': {
          mobile1024: `${PANO}/jardin-pozo-1024.webp`,
          desktop2048: `${PANO}/jardin-pozo-2048.webp`,
          dominantHex: '#2B2518',
          accentHex: '#E0AC58',
          skyHex: '#8E7858',
        },
      },
      adjacentSpaceIds: ['patio-principal', 'fachada-principal'],
      initialCamera: { yawDeg: 24, pitchDeg: 0, fovDeg: 62 },
      portals: [
        {
          id: 'jardin-a-patio',
          targetSpaceId: 'patio-principal',
          label: 'Volver al Patio',
          position: cylPoint(0.78, 0.72, 265, 2048 / 475),
        },
        {
          id: 'jardin-a-fachada',
          targetSpaceId: 'fachada-principal',
          label: 'Ir a la Fachada',
          position: cylPoint(0.92, 0.72, 265, 2048 / 475),
        },
      ],
      hotspots: [
        {
          id: 'pozo-piedra',
          title: 'El Pozo de Piedra',
          subtitle: 'Época colonial · Fuente de agua',
          category: 'architecture',
          periods: ['present', '1820'],
          position: cylPoint(0.355, 0.5, 265, 2048 / 475),
          gazeThresholdDeg: 12,
          description:
            'Pozo circular de piedra con estructura de madera para la roldana. Antes del agua potable proveía a la casa para beber, cocinar y regar la huerta.',
          historicalNote1820:
            'En 1820 este espacio era la huerta familiar con maíz, higueras y el pozo como fuente principal de agua.',
          imageUrl: `${HS}/07b-pozo.webp`,
          imagePosition: '50% 50%',
          status: 'validated',
          sources: [ARCHIVE_MUSEO],
        },
        {
          id: 'higuera-valle',
          title: 'La Higuera Chapaca',
          subtitle: 'Huerta tradicional del valle',
          category: 'nature',
          periods: ['present', '1820'],
          position: cylPoint(0.425, 0.24, 265, 2048 / 475),
          gazeThresholdDeg: 12,
          description:
            'Árbol infaltable en las casonas tarijeñas, apreciado por sus higos frescos, dulces caseros y arropes tradicionales.',
          imageUrl: `${HS}/07-jardin-pozo.webp`,
          imagePosition: '50% 35%',
          status: 'validated',
          sources: [ARCHIVE_MUSEO],
        },
        {
          id: 'siluetas-chapacas',
          title: 'Siluetas Folclóricas Chapacas',
          subtitle: 'Cueca y copla tarijeña',
          category: 'story',
          periods: ['present', '1820'],
          position: cylPoint(0.385, 0.68, 265, 2048 / 475),
          gazeThresholdDeg: 11,
          description:
            'Representan al chapaco con sombrero y poncho y a la chapaca con pollera bailando la cueca tarijeña, homenaje a la identidad musical de San Lorenzo.',
          imageUrl: `${HS}/07c-silueta.webp`,
          imagePosition: '50% 45%',
          status: 'validated',
          sources: [ARCHIVE_MUSEO],
        },
      ],
      narration: {
        trackId: 'narration-jardin-pozo',
        audioUrl: '/assets/audio/jardin-pozo.mp3',
        durationSec: 23,
        cues: [
          {
            startSec: 0,
            endSec: 23,
            es: 'El recorrido culmina en el jardín posterior, entre la higuera, el antiguo pozo de piedra y las siluetas que celebran la cueca chapaca.',
            en: 'Our tour concludes in the back garden, among the fig tree, the old stone well, and the folkloric silhouettes celebrating the Chapaco cueca.',
          },
        ],
      },
      historicalFacts: [
        {
          id: 'fact-jardin-pozo-1820',
          claim:
            'En 1820 el jardín posterior operaba como huerta familiar con higueras, maíz y un pozo circular de piedra con roldana de madera.',
          period: '1820',
          status: 'validated',
          source: ARCHIVE_MUSEO,
        },
      ],
      quickChips: [
        {
          id: 'pozo-piedra-chip',
          label: 'El pozo colonial',
          prompt: '¿Para qué servía el pozo de piedra y cómo era la huerta en 1820?',
          icon: 'history',
          periodHint: '1820',
        },
        {
          id: 'siluetas-chip',
          label: 'Cueca chapaca',
          prompt: '¿Qué representan las siluetas folclóricas pintadas en este jardín?',
          icon: 'spark',
        },
      ],
      status: 'validated',
      sources: [ARCHIVE_MUSEO],
      updatedAt: UPDATED_AT,
    },
  ],
};

/**
 * Fuente Única de Verdad validada al cargar con Zod.
 */
export const CASA_MOTO_MENDEZ_TOUR: Tour = TourSchema.parse(RAW_CASA_MOTO_MENDEZ);

export const TOURS_CATALOG: Readonly<Record<string, Tour>> = {
  [CASA_MOTO_MENDEZ_TOUR.metadata.id]: CASA_MOTO_MENDEZ_TOUR,
};

export interface EcosystemSiteCard {
  id: string;
  title: string;
  location: string;
  tagline: string;
  status: 'active' | 'upcoming';
  badge: string;
  spacesCount?: number;
}

/**
 * Visión Multi-Sitio: Red Patrimonial y Turística de Tarija.
 * La arquitectura `tours/:tourId` permite añadir estos sitios solo cargando su manifiesto JSON/Zod.
 */
export const TARIJA_ECOSYSTEM_SITES: readonly EcosystemSiteCard[] = [
  {
    id: 'casa-moto-mendez',
    title: 'Casa del Moto Méndez',
    location: 'San Lorenzo, Tarija',
    tagline: '6 ambientes 360° HD · Viaje temporal 1820 · Guía IA bilingüe',
    status: 'active',
    badge: 'ACTIVO AHORA',
    spacesCount: CASA_MOTO_MENDEZ_TOUR.spaces.length,
  },
  {
    id: 'iglesia-san-lorenzo',
    title: 'Iglesia de San Lorenzo',
    location: 'Plaza Principal · San Lorenzo',
    tagline: 'Templo histórico, fiesta de los Chunchos y música chapaca',
    status: 'upcoming',
    badge: 'ETAPA 2 · ARQUITECTURA LISTA',
  },
  {
    id: 'casa-dorada-tarija',
    title: 'Casa Dorada y Casco Viejo',
    location: 'Centro Histórico · Tarija',
    tagline: 'Patrimonio republicano, vitrales art nouveau y galería cultural',
    status: 'upcoming',
    badge: 'ETAPA 3 · ARQUITECTURA LISTA',
  },
  {
    id: 'ruta-vino-singani',
    title: 'Ruta del Vino y Singani de Altura',
    location: 'Valle Central de Tarija',
    tagline: 'Bodegas patrimoniales, viñedos de altura y gastronomía local',
    status: 'upcoming',
    badge: 'ETAPA 4 · ARQUITECTURA LISTA',
  },
];

/**
 * Desafío Educativo 1820 (para colegios y turismo familiar).
 * 100% respaldado por las fuentes documentales del manifiesto.
 */
export const HERITAGE_QUIZ_QUESTIONS: readonly QuizQuestion[] = z
  .array(QuizQuestionSchema)
  .parse([
    {
      id: 'quiz-apodo-moto',
      prompt: '¿Qué significa el apodo «Moto» en el habla chapaca que recibió Eustaquio Méndez?',
      options: [
        'Mano mutilada a raíz de una herida de combate',
        'Jinete veloz de los valles del sur',
        'Creador del balcón de madera torneada',
      ],
      correctIndex: 0,
      explanation:
        'En el habla tradicional del valle chapaco, «moto» significa mutilado; Eustaquio Méndez recibió ese apodo afectuoso tras perder parte de la mano derecha en batalla.',
      source: ARCHIVE_HISTORICO,
    },
    {
      id: 'quiz-sable-belgrano',
      prompt: '¿Qué reliquia de la Galería Principal recuerda la tradición como obsequio del general Manuel Belgrano?',
      options: [
        'Un estandarte bordado en oro',
        'Un sable de caballería exhibido en la vitrina central',
        'Un cañón de bronce de la Batalla de La Tablada',
      ],
      correctIndex: 1,
      explanation:
        'La tradición tarijeña señala que el sable conservado en la vitrina central de la Sala de Armas fue obsequiado por Manuel Belgrano a Méndez en reconocimiento a su valor.',
      source: ARCHIVE_MUSEO,
    },
    {
      id: 'quiz-patio-chapaco',
      prompt: '¿Qué tres elementos emblemáticos conviven en el Patio Central de la casona?',
      options: [
        'Molle centenario, horno de barro con teja y gran mural tallado',
        'Torre de campanas, fuente de mármol y reloj solar',
        'Puente de piedra, invernadero y biblioteca colonial',
      ],
      correctIndex: 0,
      explanation:
        'El patio empedrado reúne el molle centenario que da sombra, el horno chapaco revestido en teja y el gran relieve tallado que narra la vida del Moto Méndez.',
      source: ARCHIVE_MUSEO,
    },
  ]);

/**
 * Cinemática Histórica «Tiempos del Moto Méndez (1817–1820)».
 * Guion de 4 escenas bilingües validadas con Zod para el prólogo del Modo Presentación.
 */
export const MOTO_MENDEZ_CINEMATIC_SCENES: readonly CinematicScene[] = z
  .array(CinematicSceneSchema)
  .parse([
    {
      id: 'casona-alba-1817',
      yearLabel: 'ABRIL · 1817',
      title: 'La Casona al Alba',
      subtitle: 'Calle Real de San Lorenzo · Valle de Tarija',
      imageUrl: `${CINEMA}/1817-casona-alba.webp`,
      ambientType: 'wind',
      durationSec: 9,
      kenBurns: { fromScale: 1.02, toScale: 1.11, fromX: -1.5, toX: 1.8 },
      narrationEs:
        'Abril de mil ochocientos diecisiete. En las calles de tierra de San Lorenzo, la casona de Eustaquio Méndez despierta al alba como punto de encuentro de los jinetes del valle.',
      narrationEn:
        'April eighteen seventeen. Along the earthen streets of San Lorenzo, the house of Eustaquio Mendez awakens at dawn as the gathering place for the valley riders.',
      disclaimer: 'RECREACIÓN HISTÓRICA · c. 1817',
    },
    {
      id: 'vigilia-velas-1817',
      yearLabel: 'VIGILIA · 1817',
      title: 'Consejo a la Luz de Velas',
      subtitle: 'Salón de Armas · Techo de Vigas y Cañahueca',
      imageUrl: `${CINEMA}/1817-sala-velas.webp`,
      ambientType: 'candle',
      durationSec: 9.5,
      kenBurns: { fromScale: 1.08, toScale: 1.01, fromX: 1.5, toX: -1.5 },
      narrationEs:
        'Bajo el techo de vigas y cañahueca, a la luz de velas de sebo, los montoneros preparan monturas, mapas y rutas por las quebradas que conocen palmo a palmo.',
      narrationEn:
        'Beneath timber beams and woven reed ceilings, lit only by tallow candles, the montoneros prepare saddles, maps, and mountain trails they know by heart.',
      disclaimer: 'RECREACIÓN HISTÓRICA · c. 1817',
    },
    {
      id: 'caballeria-tablada-1817',
      yearLabel: '15 DE ABRIL · 1817',
      title: 'Rumbo a La Tablada',
      subtitle: 'La Caballería Chapaca de Eustaquio «Moto» Méndez',
      imageUrl: `${CINEMA}/1817-caballeria-tablada.webp`,
      ambientType: 'cavalry',
      durationSec: 9.5,
      kenBurns: { fromScale: 1.0, toScale: 1.12, fromX: -2.2, toX: 2.2 },
      narrationEs:
        'El quince de abril de mil ochocientos diecisiete, la caballería chapaca del Moto Méndez cabalga hacia La Tablada. Su valentía selló la libertad de Tarija.',
      narrationEn:
        'On April fifteenth, eighteen seventeen, the Chapaco cavalry of Moto Mendez rides toward La Tablada. Their courage sealed the freedom of Tarija.',
      disclaimer: 'RECREACIÓN HISTÓRICA · 15 · IV · 1817',
    },
    {
      id: 'patio-legado-1820',
      yearLabel: '1820 – 1841 ➔ HOY',
      title: 'El Patio y su Legado Vivo',
      subtitle: 'El regreso del caudillo a San Lorenzo',
      imageUrl: `${CINEMA}/1820-patio-legado.webp`,
      ambientType: 'courtyard',
      durationSec: 9.5,
      kenBurns: { fromScale: 1.09, toScale: 1.02, fromX: 1.2, toX: -1.0 },
      narrationEs:
        'Tras las campañas, Méndez volvió con sencillez a esta casa en San Lorenzo. Hoy sus muros guardan esa memoria… y ahora puedes recorrerla en trescientos sesenta grados.',
      narrationEn:
        'After the campaigns, Mendez returned simply to this home in San Lorenzo. Today its walls preserve that memory, and now you can explore it in 360 degrees.',
      disclaimer: 'RECREACIÓN HISTÓRICA · c. 1820',
    },
  ]);

export function getTourById(tourId: string): Tour | undefined {
  return TOURS_CATALOG[tourId];
}

export function getSpaceById(tour: Tour, spaceId: string): Space | undefined {
  return tour.spaces.find((s) => s.id === spaceId);
}
