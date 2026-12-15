export const EMOJI_CATEGORIES: { name: string; emoji: string[] }[] = [
  {
    name: 'Smileys',
    emoji: '😀 😃 😄 😁 😆 😅 🤣 😂 🙂 🙃 😉 😊 😇 🥰 😍 🤩 😘 😋 😛 😜 🤪 😝 🤑 🤗 🤭 🤫 🤔 🤐 🤨 😐 😑 😶 😏 😒 🙄 😬 😮‍💨 🤥 😌 😔 😪 🤤 😴 😷 🤒 🤕 🤢 🤮 🥵 🥶 🥴 😵 🤯 🤠 🥳 🥸 😎 🤓 🧐 😕 😟 🙁 😮 😯 😲 😳 🥺 🥹 😦 😧 😨 😰 😥 😢 😭 😱 😖 😣 😞 😓 😩 😫 🥱 😤 😡 😠 🤬 😈 💀 ☠️ 💩 🤡 👻 👽 🤖'.split(' '),
  },
  {
    name: 'People',
    emoji: '👋 🤚 ✋ 🖖 👌 🤌 🤏 ✌️ 🤞 🫰 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ 👍 👎 ✊ 👊 🤛 🤜 👏 🙌 🫶 👐 🤲 🤝 🙏 💪 🦾 🧠 👀 👁️ 👅 👄 🫡 🫠 🫣'.split(' '),
  },
  {
    name: 'Hearts',
    emoji: '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 ❤️‍🔥 💕 💞 💓 💗 💖 💘 💝 💯 💢 💥 💫 💦 💨 🕳️ 💬 💭 💤'.split(' '),
  },
  {
    name: 'Nature',
    emoji: '🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🐔 🐧 🐦 🦆 🦉 🐺 🐝 🦋 🐌 🐞 🐢 🐍 🐙 🦑 🦀 🐠 🐬 🐳 🦈 🌵 🌲 🌴 🌱 🌿 🍀 🍁 🍄 🌸 🌺 🌻 🌹 🌷 🌙 ⭐ 🌟 ✨ ⚡ 🔥 🌈 ☀️ ☁️ ❄️ 🌊'.split(' '),
  },
  {
    name: 'Food',
    emoji: '🍏 🍎 🍐 🍊 🍋 🍌 🍉 🍇 🍓 🫐 🍒 🍑 🥭 🍍 🥥 🥝 🍅 🥑 🌶️ 🌽 🥕 🥐 🍞 🧀 🥚 🥓 🍔 🍟 🍕 🌭 🥪 🌮 🌯 🍜 🍣 🍱 🍩 🍪 🎂 🍰 🧁 🍫 🍬 🍭 🍿 ☕ 🍵 🧋 🥤 🍺 🍷 🥂'.split(' '),
  },
  {
    name: 'Activities',
    emoji: '⚽ 🏀 🏈 ⚾ 🎾 🏐 🎱 🏓 🏸 🥊 🎯 🎮 🕹️ 🎲 🧩 ♟️ 🎨 🎬 🎤 🎧 🎼 🎹 🥁 🎷 🎺 🎸 🎻 🏆 🥇 🎉 🎊 🎈 🎁 🎃 🎄'.split(' '),
  },
  {
    name: 'Objects',
    emoji: '💻 🖥️ ⌨️ 🖱️ 📱 📷 📸 🎥 📺 📻 💡 🔦 📚 📖 ✏️ 📝 📌 📎 🔗 🔒 🔑 🛠️ ⚙️ 🧪 🔭 💊 💰 💎 🚀 ✈️ 🚗 🏎️ 🚲 🏠 🏝️ 🗺️ ⏰ ⌛ 📅 🔔 🔕 📣'.split(' '),
  },
  {
    name: 'Symbols',
    emoji: '✅ ❌ ❗ ❓ ‼️ ⁉️ ⚠️ 🚫 ⛔ 🔴 🟠 🟡 🟢 🔵 🟣 ⚫ ⚪ 🟥 🟩 🟦 ➕ ➖ ✖️ ➗ ♾️ 🔁 🔀 ▶️ ⏸️ ⏹️ ⏺️ 🆗 🆕 🆒 🆙 🔝 🏳️‍🌈 🏴‍☠️'.split(' '),
  },
];

/** Shortcodes usable as :name: in messages and searchable in the picker. */
export const SHORTCODES: Record<string, string> = {
  smile: '😄', grin: '😁', joy: '😂', rofl: '🤣', wink: '😉', blush: '😊', heart_eyes: '😍', star_struck: '🤩',
  kiss: '😘', yum: '😋', stuck_out_tongue: '😛', thinking: '🤔', neutral: '😐', expressionless: '😑',
  smirk: '😏', unamused: '😒', eye_roll: '🙄', grimace: '😬', relieved: '😌', pensive: '😔', sleepy: '😪',
  sleeping: '😴', mask: '😷', nauseated: '🤢', vomit: '🤮', hot: '🥵', cold: '🥶', woozy: '🥴', exploding_head: '🤯',
  cowboy: '🤠', party: '🥳', sunglasses: '😎', nerd: '🤓', monocle: '🧐', confused: '😕', frown: '🙁',
  open_mouth: '😮', flushed: '😳', pleading: '🥺', cry: '😢', sob: '😭', scream: '😱', weary: '😩', yawn: '🥱',
  triumph: '😤', angry: '😠', rage: '😡', smiling_imp: '😈', skull: '💀', poop: '💩', clown: '🤡', ghost: '👻',
  alien: '👽', robot: '🤖', wave: '👋', ok_hand: '👌', pinch: '🤌', v: '✌️', crossed_fingers: '🤞',
  metal: '🤘', call_me: '🤙', point_up: '☝️', thumbsup: '👍', '+1': '👍', thumbsdown: '👎', '-1': '👎',
  fist: '✊', punch: '👊', clap: '👏', raised_hands: '🙌', pray: '🙏', muscle: '💪', brain: '🧠', eyes: '👀',
  salute: '🫡', melting: '🫠', heart: '❤️', orange_heart: '🧡', yellow_heart: '💛', green_heart: '💚',
  blue_heart: '💙', purple_heart: '💜', black_heart: '🖤', white_heart: '🤍', broken_heart: '💔',
  sparkling_heart: '💖', '100': '💯', boom: '💥', dizzy: '💫', zzz: '💤', dog: '🐶', cat: '🐱', fox: '🦊',
  bear: '🐻', panda: '🐼', frog: '🐸', monkey: '🐵', penguin: '🐧', bee: '🐝', butterfly: '🦋', snake: '🐍',
  octopus: '🐙', shark: '🦈', cactus: '🌵', seedling: '🌱', herb: '🌿', four_leaf_clover: '🍀', mushroom: '🍄',
  cherry_blossom: '🌸', sunflower: '🌻', rose: '🌹', moon: '🌙', star: '⭐', sparkles: '✨', zap: '⚡',
  fire: '🔥', rainbow: '🌈', sunny: '☀️', snowflake: '❄️', wave_water: '🌊', apple: '🍎', banana: '🍌',
  strawberry: '🍓', avocado: '🥑', pizza: '🍕', burger: '🍔', fries: '🍟', taco: '🌮', ramen: '🍜',
  sushi: '🍣', doughnut: '🍩', cookie: '🍪', cake: '🎂', popcorn: '🍿', coffee: '☕', tea: '🍵',
  boba: '🧋', beer: '🍺', wine: '🍷', champagne: '🥂', soccer: '⚽', basketball: '🏀', video_game: '🎮',
  joystick: '🕹️', game_die: '🎲', puzzle: '🧩', art: '🎨', clapper: '🎬', microphone: '🎤',
  headphones: '🎧', guitar: '🎸', trophy: '🏆', medal: '🥇', tada: '🎉', confetti: '🎊', balloon: '🎈',
  gift: '🎁', jack_o_lantern: '🎃', computer: '💻', keyboard: '⌨️', phone: '📱', camera: '📷', tv: '📺',
  bulb: '💡', books: '📚', pencil: '✏️', memo: '📝', pushpin: '📌', link: '🔗', lock: '🔒', key: '🔑',
  tools: '🛠️', gear: '⚙️', gem: '💎', rocket: '🚀', airplane: '✈️', car: '🚗', house: '🏠', alarm: '⏰',
  bell: '🔔', loudspeaker: '📣', check: '✅', x: '❌', exclamation: '❗', question: '❓', warning: '⚠️',
  no_entry: '⛔', red_circle: '🔴', green_circle: '🟢', blue_circle: '🔵', infinity: '♾️', new: '🆕',
  cool: '🆒', up: '🆙', top: '🔝', pirate_flag: '🏴‍☠️', rainbow_flag: '🏳️‍🌈',
};

const NAME_BY_EMOJI = new Map<string, string>();
for (const [name, e] of Object.entries(SHORTCODES)) if (!NAME_BY_EMOJI.has(e)) NAME_BY_EMOJI.set(e, name);

export function emojiName(e: string): string | undefined {
  return NAME_BY_EMOJI.get(e);
}

export function searchEmoji(q: string): string[] {
  const query = q.toLowerCase().replace(/:/g, '');
  const out = new Set<string>();
  for (const [name, e] of Object.entries(SHORTCODES)) if (name.includes(query)) out.add(e);
  return [...out];
}

export function replaceShortcodes(text: string): string {
  return text.replace(/:([a-z0-9_+-]{1,32}):/g, (m, name: string) => SHORTCODES[name] ?? m);
}

const EMOJI_ONLY = /^(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|‍|️|\s)+$/u;

/** True for short emoji-only messages, which render big. */
export function isJumbo(text: string): boolean {
  const t = text.trim();
  if (!t || t.length > 40 || !EMOJI_ONLY.test(t)) return false;
  const count = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(t)].filter((s) => s.segment.trim()).length;
  return count <= 6;
}

const RECENT_KEY = 'pulse.recentEmoji';
export function recentEmoji(): string[] {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
  } catch {
    return [];
  }
}
export function pushRecentEmoji(e: string) {
  const list = [e, ...recentEmoji().filter((x) => x !== e)].slice(0, 16);
  localStorage.setItem(RECENT_KEY, JSON.stringify(list));
}
