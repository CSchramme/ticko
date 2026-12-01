import fs from 'node:fs';

const DIR = new URL('../data/', import.meta.url);
const file = (guildId) => {
  if (!/^\d{17,20}$/.test(guildId)) throw new Error('bad guild id');
  return new URL(`${guildId}.json`, DIR);
};

const DEFAULT = {
  panel: {
    channelId: '',
    title: 'Support & Bewerbung',
    description: 'Brauchst du Hilfe oder willst du ins Team? Klick auf einen Button.',
    color: '#8b5cf6',
  },
  categoryId: '',
  staffRoleId: '',
  support: {
    buttonLabel: 'Support',
    questions: [
      { label: 'Was ist dein Anliegen?', style: 'short', required: true },
      { label: 'Wie können wir dir helfen?', style: 'paragraph', required: true },
    ],
  },
  application: {
    buttonLabel: 'Bewerbung',
    message: 'Danke für dein Interesse! Bitte lade deine Bewerbung hier als **PDF** hoch.',
  },
};

export function loadConfig(guildId) {
  try {
    return { ...DEFAULT, ...JSON.parse(fs.readFileSync(file(guildId), 'utf8')) };
  } catch {
    return structuredClone(DEFAULT);
  }
}

export function saveConfig(guildId, cfg) {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(file(guildId), JSON.stringify(cfg, null, 2));
}

const str = (v, max) => String(v ?? '').slice(0, max);
const id = (v) => (/^\d{17,20}$/.test(v) ? v : '');

// Trust boundary: everything from the dashboard goes through here.
export function sanitize(input) {
  const q = Array.isArray(input?.support?.questions) ? input.support.questions : [];
  return {
    panel: {
      channelId: id(input?.panel?.channelId),
      title: str(input?.panel?.title, 256) || DEFAULT.panel.title,
      description: str(input?.panel?.description, 4000),
      color: /^#[0-9a-f]{6}$/i.test(input?.panel?.color) ? input.panel.color : DEFAULT.panel.color,
    },
    categoryId: id(input?.categoryId),
    staffRoleId: id(input?.staffRoleId),
    support: {
      buttonLabel: str(input?.support?.buttonLabel, 80) || 'Support',
      // Discord modals allow max 5 inputs, labels max 45 chars
      questions: q.slice(0, 5).map((x) => ({
        label: str(x?.label, 45) || 'Frage',
        style: x?.style === 'paragraph' ? 'paragraph' : 'short',
        required: !!x?.required,
      })),
    },
    application: {
      buttonLabel: str(input?.application?.buttonLabel, 80) || 'Bewerbung',
      message: str(input?.application?.message, 2000),
    },
  };
}
