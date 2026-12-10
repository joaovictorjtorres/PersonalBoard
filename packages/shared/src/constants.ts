import type { Layer } from './model'

export const DEFAULT_LAYERS: Layer[] = [
  { id: 'map', name: 'Mapa', order: 0, visibility: 'all', locked: false },
  { id: 'tokens', name: 'Tokens', order: 1, visibility: 'all', locked: false },
  { id: 'drawings', name: 'Desenhos', order: 2, visibility: 'all', locked: false },
  { id: 'gm', name: 'Mestre', order: 3, visibility: 'gm', locked: false },
]

export const GM_LAYER_ID = 'gm'
export const DEFAULT_LAYER_NAME = 'Nova camada'

export const MEMBER_COLORS = [
  '#e6194b', '#3cb44b', '#ffe119', '#4363d8', '#f58231', '#911eb4',
  '#46f0f0', '#f032e6', '#bcf60c', '#fabebe', '#008080', '#e6beff',
]

export const LOCK_TTL_MS = 10_000
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024
export const ALLOWED_IMAGE_TYPES = ['image/webp', 'image/png', 'image/jpeg', 'image/gif']
export const ALLOWED_AUDIO_TYPES = ['audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/x-wav', 'audio/mp4']
export const ALLOWED_UPLOAD_TYPES = [...ALLOWED_IMAGE_TYPES, ...ALLOWED_AUDIO_TYPES]
export const TABLE_ID_RE = /^[A-Za-z0-9]{10}$/
export const ASSET_KEY_RE = /^[a-f0-9]{64}$/
export const UNDO_LIMIT = 50
export const APPLIED_OPS_KEEP = 200
export const MAX_IMAGE_SIDE = 4096
export const TOKEN_INITIAL_SIDE = 70

// M2
export const MAX_CONTROL_IDS = 20
export const TITLE_MAX = 40
export const NOTE_MAX = 2000
export const LAYER_NAME_MAX = 40
export const MAX_SEGMENTS = 200
export const MAX_SEGMENT_NUMBERS = 20_000
export const MEMBER_RECENT_MS = 7 * 24 * 60 * 60 * 1000
export const HEARTBEAT_INTERVAL_MS = 25_000
export const HEARTBEAT_TIMEOUT_MS = 10_000
export const ERASER_MIN_SIZE = 8

// M3
export const GRID_MIN = 10
export const GRID_MAX = 500
export const DEFAULT_GRID_SIZE = 70
export const SHAPE_STROKE_MAX = 30
export const CHAT_TEXT_MAX = 500
export const CHAT_HISTORY_LIMIT = 200
export const CHAT_IMAGE_MAX_SIDE = 16_384
export const CHAT_THUMB_MAX = 240
export const CHAT_RATE_PER_SEC = 5
export const PING_RATE_PER_SEC = 3
export const PING_DURATION_MS = 2000
export const CAMERA_GLIDE_MS = 400
export const RULER_THROTTLE_MS = 33
/** Início + dobras + ponta (botão direito adiciona dobras). */
export const RULER_MAX_POINTS = 32
/** Folga sobre o throttle do cliente (~30/s); acima disso o servidor descarta. */
export const RULER_RATE_PER_SEC = 40
export const DICE_MAX_COUNT = 50
export const DICE_MAX_BONUS = 100

// Turnos
export const TURNS_MAX = 50
export const TURN_NAME_MAX = 32
export const INITIATIVE_MIN = -99
export const INITIATIVE_MAX = 999

// Seleção em área
/** Máximo de sub-ações num lote (`batch`). */
export const BATCH_MAX = 200
export const DRAFT_LIMIT = 300
export const TOKEN_LIMIT = 100
export const TOKEN_VARIANT_LIMIT = 9
/** O esquema dos objetos do mapa aceita até 10: tokens antigos (de antes do limite de 9) podem ter 10. */
export const TOKEN_VARIANT_STORED_MAX = 10
export const TOKEN_VARIANT_NAME_MAX = 32
export const TOKEN_FRAME_MAX = 24

// Sons
export const SOUND_LIMIT = 300
export const SOUND_FOLDER_LIMIT = 30
export const SOUND_NAME_MAX = 40
export const SOUND_FOLDER_NAME_MAX = 12
export const SOUNDS_PER_PAGE = 20
export const SOUND_MAX_SECONDS = 30
export const SOUND_BLOCK_MS = 5000
export const SOUND_PLAY_RATE_PER_SEC = 10
export const SOUND_DEFAULT_VOLUME = 100
export const SOUND_MASTER_DEFAULT_VOLUME = 80
